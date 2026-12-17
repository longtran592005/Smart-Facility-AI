import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import { DateTime } from "luxon";
import type { Prisma } from "@prisma/client";
import { recordAuditLog } from "@/lib/audit";
import { ALLOCATION_STATUS, ASSET_STATUS } from "@/lib/constants";
import { prisma } from "@/lib/db";
import {
  can,
  createPrismaScopeStore,
  scopedAssetFilter,
  scopedLocationFilter,
  type AuthUserContext,
} from "@/modules/auth/service";
import {
  APP_TIMEZONE,
  expandWeeklyOccurrences,
} from "@/modules/allocations/service";
import { generatePublicToken } from "@/modules/qr/service";
import {
  applyImportBatchSchema,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  type ApplyImportBatchInput,
  type ExportKindValue,
  type ImportBatchTypeValue,
} from "./schema";

export class ImportServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = "IMPORT_ERROR") {
    super(message);
    this.name = "ImportServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ParsedRowError {
  rowNumber: number;
  message: string;
}

export interface TimetablePreviewRow {
  rowNumber: number;
  partyCode: string;
  partyName: string;
  roomCode: string;
  locationId: string;
  title: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  startDate: string;
  weekCount: number;
  headcount: number | null;
  hasConflict: boolean;
  conflictDetail: string | null;
}

export interface AssetPreviewRow {
  rowNumber: number;
  assetCode: string;
  name: string;
  categoryRaw: string;
  categoryId: string | null;
  roomRaw: string;
  locationId: string | null;
  status: string;
  serialNumber: string | null;
  attributes: Record<string, unknown>;
  isDuplicate: boolean;
  ambiguous: boolean;
}

function normalizeCellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if ("result" in value && value.result !== undefined) {
      return String(value.result).trim();
    }
    if ("text" in value && typeof value.text === "string") {
      return value.text.trim();
    }
    if (value instanceof Date) {
      return DateTime.fromJSDate(value, { zone: APP_TIMEZONE }).toFormat(
        "yyyy-MM-dd"
      );
    }
  }
  return String(value).trim();
}

export async function parseSpreadsheetBuffer(
  buffer: Buffer,
  filename: string
): Promise<{ headers: string[]; rows: Array<Record<string, string>> }> {
  if (buffer.byteLength > MAX_IMPORT_BYTES) {
    throw new ImportServiceError(
      "Tệp vượt quá giới hạn 2 MB.",
      400,
      "FILE_TOO_LARGE"
    );
  }

  const lower = filename.toLowerCase();
  if (!lower.endsWith(".xlsx") && !lower.endsWith(".csv")) {
    throw new ImportServiceError(
      "Chỉ hỗ trợ định dạng .xlsx hoặc .csv.",
      400,
      "INVALID_FILE_TYPE"
    );
  }

  const workbook = new ExcelJS.Workbook();
  if (lower.endsWith(".csv")) {
    await workbook.csv.read(Readable.from(buffer));
  } else {
    // Node 22 Buffer typing vs exceljs Buffer typing
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  }

  const sheet = workbook.worksheets[0];
  if (!sheet) {
    throw new ImportServiceError("Tệp không có trang tính nào.", 400);
  }

  const headers: string[] = [];
  const rows: Array<Record<string, string>> = [];

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) {
      row.eachCell((cell, colNumber) => {
        headers[colNumber - 1] = normalizeCellText(cell.value);
      });
      return;
    }

    if (rows.length >= MAX_IMPORT_ROWS) {
      throw new ImportServiceError(
        `Tệp vượt quá giới hạn ${MAX_IMPORT_ROWS} dòng.`,
        400,
        "TOO_MANY_ROWS"
      );
    }

    const record: Record<string, string> = {};
    let hasValue = false;
    for (let i = 0; i < headers.length; i += 1) {
      const h = headers[i];
      if (!h) continue;
      const val = normalizeCellText(row.getCell(i + 1).value);
      if (val) hasValue = true;
      record[h] = val;
    }
    if (hasValue) {
      rows.push(record);
    }
  });

  return { headers: headers.filter(Boolean), rows };
}

function getMappedValue(
  row: Record<string, string>,
  mapping: Record<string, string> | undefined,
  canonicalKey: string,
  fallbacks: string[]
): string {
  const mappedCol = mapping?.[canonicalKey];
  if (mappedCol && row[mappedCol] !== undefined) {
    return row[mappedCol].trim();
  }
  for (const fb of [canonicalKey, ...fallbacks]) {
    if (row[fb] !== undefined) return row[fb].trim();
    const matchedKey = Object.keys(row).find(
      (k) => k.toLowerCase() === fb.toLowerCase()
    );
    if (matchedKey) return row[matchedKey].trim();
  }
  return "";
}

export async function createImportPreview(params: {
  user: AuthUserContext;
  type: ImportBatchTypeValue;
  filename: string;
  buffer: Buffer;
  columnMapping?: Record<string, string>;
}) {
  const { user, type, filename, buffer, columnMapping } = params;

  const canImport = await can(
    user,
    type === "TIMETABLE" ? "timetable.import" : "asset.manage",
    null
  );
  if (!canImport) {
    throw new ImportServiceError(
      "Bạn không có quyền import dữ liệu này.",
      403,
      "FORBIDDEN"
    );
  }

  const contentHash = createHash("sha256").update(buffer).digest("hex");

  const existingApplied = await prisma.importBatch.findUnique({
    where: {
      organizationId_type_contentHash: {
        organizationId: user.organizationId,
        type,
        contentHash,
      },
    },
  });
  if (existingApplied && existingApplied.status === "APPLIED") {
    return {
      alreadyApplied: true,
      batchId: existingApplied.id,
      status: existingApplied.status,
      stats: existingApplied.stats,
      errors: [] as ParsedRowError[],
      validRows: [] as Array<TimetablePreviewRow | AssetPreviewRow>,
    };
  }

  const { headers, rows } = await parseSpreadsheetBuffer(buffer, filename);
  const locationFilter = await scopedLocationFilter(user);
  const accessibleRooms = await prisma.location.findMany({
    where: {
      organizationId: user.organizationId,
      AND: [locationFilter],
      locationType: { code: "ROOM" },
    },
    select: { id: true, code: true, name: true },
  });
  const roomByCode = new Map(
    accessibleRooms.map((r) => [r.code.toLowerCase(), r])
  );
  const roomByName = new Map(
    accessibleRooms.map((r) => [r.name.toLowerCase(), r])
  );

  const errors: ParsedRowError[] = [];

  if (type === "TIMETABLE") {
    const classPeriods = await prisma.classPeriod.findMany({
      where: { organizationId: user.organizationId, isActive: true },
    });
    const periodMap = new Map(classPeriods.map((p) => [p.periodNumber, p]));

    const validRows: TimetablePreviewRow[] = [];

    for (let idx = 0; idx < rows.length; idx += 1) {
      const row = rows[idx];
      const rowNumber = idx + 2;

      const partyName = getMappedValue(row, columnMapping, "party", [
        "lop",
        "lớp",
        "class",
        "don_vi",
      ]);
      const roomRaw = getMappedValue(row, columnMapping, "room", [
        "phong",
        "phòng",
        "room_code",
      ]);
      const title =
        getMappedValue(row, columnMapping, "title", [
          "mon_hoc",
          "môn học",
          "subject",
        ]) || partyName;
      const dayRaw = getMappedValue(row, columnMapping, "dayOfWeek", [
        "thu",
        "thứ",
        "day",
      ]);
      const startDate = getMappedValue(row, columnMapping, "startDate", [
        "ngay_bat_dau",
        "ngày bắt đầu",
        "start_date",
      ]);
      const weekCountRaw = getMappedValue(row, columnMapping, "weekCount", [
        "so_tuan",
        "số tuần",
        "weeks",
      ]);
      let startTime = getMappedValue(row, columnMapping, "startTime", [
        "gio_bat_dau",
        "giờ bắt đầu",
        "start_time",
      ]);
      let endTime = getMappedValue(row, columnMapping, "endTime", [
        "gio_ket_thuc",
        "giờ kết thúc",
        "end_time",
      ]);
      const periodStartRaw = getMappedValue(
        row,
        columnMapping,
        "startPeriod",
        ["tiet_bat_dau", "tiết bắt đầu"]
      );
      const periodEndRaw = getMappedValue(row, columnMapping, "endPeriod", [
        "tiet_ket_thuc",
        "tiết kết thúc",
      ]);
      const headcountRaw = getMappedValue(row, columnMapping, "headcount", [
        "si_so",
        "sĩ số",
      ]);

      if (!partyName || !roomRaw || !dayRaw || !startDate || !weekCountRaw) {
        errors.push({
          rowNumber,
          message: "Thiếu thông tin bắt buộc (lớp, phòng, thứ, ngày bắt đầu, số tuần).",
        });
        continue;
      }

      const room =
        roomByCode.get(roomRaw.toLowerCase()) ??
        roomByName.get(roomRaw.toLowerCase());
      if (!room) {
        errors.push({
          rowNumber,
          message: `Phòng "${roomRaw}" không tồn tại hoặc nằm ngoài phạm vi.`,
        });
        continue;
      }

      if ((!startTime || !endTime) && periodStartRaw && periodEndRaw) {
        const p1 = periodMap.get(Number(periodStartRaw));
        const p2 = periodMap.get(Number(periodEndRaw));
        if (p1 && p2) {
          startTime = p1.startTime;
          endTime = p2.endTime;
        }
      }

      if (!startTime || !endTime || endTime <= startTime) {
        errors.push({
          rowNumber,
          message: "Thiếu giờ bắt đầu/kết thúc hợp lệ (HH:mm).",
        });
        continue;
      }

      const dayNum = Number(dayRaw);
      // Hỗ trợ cả kiểu VN (2..8) lẫn ISO (1..7)
      const isoDay = dayNum === 8 ? 7 : dayNum >= 2 && dayNum <= 7 ? dayNum - 1 : dayNum;
      const weekCount = Math.min(60, Math.max(1, Number(weekCountRaw) || 1));

      if (isoDay < 1 || isoDay > 7) {
        errors.push({ rowNumber, message: `Thứ không hợp lệ: ${dayRaw}.` });
        continue;
      }

      const slots = expandWeeklyOccurrences({
        dayOfWeek: isoDay,
        startDate,
        startTime,
        endTime,
        weekCount,
      });

      const minS = slots[0].startsAt;
      const maxE = slots[slots.length - 1].endsAt;
      const overlaps = await prisma.roomAllocation.findMany({
        where: {
          locationId: room.id,
          status: ALLOCATION_STATUS.CONFIRMED,
          startsAt: { lt: maxE },
          endsAt: { gt: minS },
        },
        select: { startsAt: true, endsAt: true, title: true },
      });

      const firstConflict = slots.find((sl) =>
        overlaps.some((ov) => ov.startsAt < sl.endsAt && ov.endsAt > sl.startsAt)
      );

      validRows.push({
        rowNumber,
        partyCode: partyName.toUpperCase().replace(/\s+/g, "-").slice(0, 50),
        partyName,
        roomCode: room.code,
        locationId: room.id,
        title,
        dayOfWeek: isoDay,
        startTime,
        endTime,
        startDate,
        weekCount,
        headcount: headcountRaw ? Number(headcountRaw) || null : null,
        hasConflict: Boolean(firstConflict),
        conflictDetail: firstConflict
          ? `Trùng ngày ${firstConflict.localDateLabel}`
          : null,
      });
    }

    const stats = {
      totalRows: rows.length,
      validCount: validRows.length,
      errorCount: errors.length,
      conflictCount: validRows.filter((r) => r.hasConflict).length,
    };

    const batch = await prisma.importBatch.upsert({
      where: {
        organizationId_type_contentHash: {
          organizationId: user.organizationId,
          type,
          contentHash,
        },
      },
      create: {
        organizationId: user.organizationId,
        type,
        status: "PREVIEW",
        createdById: user.id,
        filename,
        contentHash,
        stats,
        columnMapping: (columnMapping ?? { headers }) as Prisma.InputJsonValue,
        previewData: validRows as unknown as Prisma.InputJsonValue,
      },
      update: {
        filename,
        stats,
        columnMapping: (columnMapping ?? { headers }) as Prisma.InputJsonValue,
        previewData: validRows as unknown as Prisma.InputJsonValue,
      },
    });

    return {
      alreadyApplied: false,
      batchId: batch.id,
      status: batch.status,
      stats,
      errors,
      validRows,
    };
  }

  // ASSETS import preview
  const categories = await prisma.assetCategory.findMany({
    where: { organizationId: user.organizationId, isActive: true },
    select: { id: true, code: true, name: true },
  });
  const catByCode = new Map(categories.map((c) => [c.code.toLowerCase(), c]));
  const catByName = new Map(categories.map((c) => [c.name.toLowerCase(), c]));

  const codesInFile = rows
    .map((r) =>
      getMappedValue(r, columnMapping, "assetCode", ["ma_tai_san", "mã tài sản", "code"])
    )
    .filter(Boolean);
  const existingAssets = await prisma.asset.findMany({
    where: {
      organizationId: user.organizationId,
      assetCode: { in: codesInFile },
    },
    select: { assetCode: true },
  });
  const existingCodeSet = new Set(existingAssets.map((a) => a.assetCode));

  const validRows: AssetPreviewRow[] = [];
  for (let idx = 0; idx < rows.length; idx += 1) {
    const row = rows[idx];
    const rowNumber = idx + 2;

    const assetCode = getMappedValue(row, columnMapping, "assetCode", [
      "ma_tai_san",
      "mã tài sản",
      "code",
    ]);
    const name = getMappedValue(row, columnMapping, "name", ["ten", "tên"]);
    const categoryRaw = getMappedValue(row, columnMapping, "category", [
      "loai",
      "loại",
    ]);
    const roomRaw = getMappedValue(row, columnMapping, "room", [
      "phong",
      "phòng",
    ]);
    const status =
      getMappedValue(row, columnMapping, "status", ["trang_thai", "trạng thái"]) ||
      ASSET_STATUS.ACTIVE;
    const serialNumber =
      getMappedValue(row, columnMapping, "serial", ["serial_number"]) || null;

    if (!assetCode || !name || !categoryRaw || !roomRaw) {
      errors.push({
        rowNumber,
        message: "Thiếu mã tài sản, tên, loại tài sản hoặc phòng.",
      });
      continue;
    }

    const cat =
      catByCode.get(categoryRaw.toLowerCase()) ??
      catByName.get(categoryRaw.toLowerCase()) ??
      null;
    const room =
      roomByCode.get(roomRaw.toLowerCase()) ??
      roomByName.get(roomRaw.toLowerCase()) ??
      null;

    validRows.push({
      rowNumber,
      assetCode,
      name,
      categoryRaw,
      categoryId: cat?.id ?? null,
      roomRaw,
      locationId: room?.id ?? null,
      status,
      serialNumber,
      attributes: {},
      isDuplicate: existingCodeSet.has(assetCode),
      ambiguous: !cat || !room,
    });
  }

  const stats = {
    totalRows: rows.length,
    validCount: validRows.length,
    errorCount: errors.length,
    ambiguousCount: validRows.filter((r) => r.ambiguous).length,
    duplicateCount: validRows.filter((r) => r.isDuplicate).length,
  };

  const batch = await prisma.importBatch.upsert({
    where: {
      organizationId_type_contentHash: {
        organizationId: user.organizationId,
        type,
        contentHash,
      },
    },
    create: {
      organizationId: user.organizationId,
      type,
      status: "PREVIEW",
      createdById: user.id,
      filename,
      contentHash,
      stats,
      columnMapping: (columnMapping ?? { headers }) as Prisma.InputJsonValue,
      previewData: validRows as unknown as Prisma.InputJsonValue,
    },
    update: {
      filename,
      stats,
      columnMapping: (columnMapping ?? { headers }) as Prisma.InputJsonValue,
      previewData: validRows as unknown as Prisma.InputJsonValue,
    },
  });

  return {
    alreadyApplied: false,
    batchId: batch.id,
    status: batch.status,
    stats,
    errors,
    validRows,
  };
}

/**
 * Áp dụng lô import thời khóa biểu hoặc tài sản trong một transaction (idempotent theo content_hash).
 */
export async function applyImportBatch(
  user: AuthUserContext,
  rawInput: ApplyImportBatchInput
) {
  const input = applyImportBatchSchema.parse(rawInput);

  return prisma.$transaction(
    async (tx) => {
      const scopeStore = createPrismaScopeStore(tx);
      const batch = await tx.importBatch.findFirst({
        where: { id: input.batchId, organizationId: user.organizationId },
      });
      if (!batch) {
        throw new ImportServiceError("Không tìm thấy lô import.", 404);
      }
      if (batch.status === "APPLIED") {
        return {
          alreadyApplied: true,
          appliedCount: 0,
          batchId: batch.id,
        };
      }

      const permNeeded =
        batch.type === "TIMETABLE" ? "timetable.import" : "asset.manage";
      const hasPerm = await can(user, permNeeded, null, scopeStore);
      if (!hasPerm) {
        throw new ImportServiceError(
          "Bạn không có quyền áp dụng lô import này.",
          403
        );
      }

      if (batch.type === "TIMETABLE") {
        const rows = (batch.previewData ?? []) as unknown as TimetablePreviewRow[];
        const defaultPartyType = await tx.partyType.findFirst({
          where: { organizationId: user.organizationId, isActive: true },
          orderBy: { sortOrder: "asc" },
          select: { id: true },
        });
        const defaultPurpose = await tx.allocationPurpose.findFirst({
          where: { organizationId: user.organizationId, isActive: true },
          orderBy: { sortOrder: "asc" },
          select: { id: true },
        });
        if (!defaultPartyType || !defaultPurpose) {
          throw new ImportServiceError(
            "Thiếu dữ liệu danh mục loại đơn vị hoặc mục đích sử dụng.",
            400
          );
        }

        let createdTotal = 0;
        const allAllocRows: Array<{
          id: string;
          organizationId: string;
          locationId: string;
          partyId: string;
          purposeId: string;
          title: string;
          headcount: number | null;
          startsAt: Date;
          endsAt: Date;
          status: "CONFIRMED";
          seriesId: string;
          createdById: string;
        }> = [];

        const allocPermCache = new Map<string, boolean>();
        for (const r of rows) {
          if (r.hasConflict && input.skipConflicts) continue;
          let allowedLoc = allocPermCache.get(r.locationId);
          if (allowedLoc === undefined) {
            allowedLoc = await can(
              user,
              "allocation.manage",
              r.locationId,
              scopeStore
            );
            allocPermCache.set(r.locationId, allowedLoc);
          }
          if (!allowedLoc) {
            throw new ImportServiceError(
              `Không có quyền phân phòng cho ${r.roomCode}.`,
              403
            );
          }

          const party = await tx.party.upsert({
            where: {
              organizationId_code: {
                organizationId: user.organizationId,
                code: r.partyCode,
              },
            },
            create: {
              organizationId: user.organizationId,
              partyTypeId: defaultPartyType.id,
              code: r.partyCode,
              name: r.partyName,
              headcount: r.headcount,
            },
            update: {},
            select: { id: true },
          });

          const series = await tx.allocationSeries.create({
            data: {
              organizationId: user.organizationId,
              locationId: r.locationId,
              partyId: party.id,
              purposeId: defaultPurpose.id,
              title: r.title,
              headcount: r.headcount,
              dayOfWeek: r.dayOfWeek,
              startTime: r.startTime,
              endTime: r.endTime,
              startDate: r.startDate,
              weekCount: r.weekCount,
              timezone: APP_TIMEZONE,
              createdById: user.id,
            },
          });

          const slots = expandWeeklyOccurrences({
            dayOfWeek: r.dayOfWeek,
            startDate: r.startDate,
            startTime: r.startTime,
            endTime: r.endTime,
            weekCount: r.weekCount,
          });

          for (const sl of slots) {
            allAllocRows.push({
              id: `alloc_${randomUUID().replace(/-/g, "").slice(0, 20)}`,
              organizationId: user.organizationId,
              locationId: r.locationId,
              partyId: party.id,
              purposeId: defaultPurpose.id,
              title: r.title,
              headcount: r.headcount,
              startsAt: sl.startsAt,
              endsAt: sl.endsAt,
              status: "CONFIRMED",
              seriesId: series.id,
              createdById: user.id,
            });
          }
        }

        for (let i = 0; i < allAllocRows.length; i += 500) {
          const chunk = allAllocRows.slice(i, i + 500);
          await tx.roomAllocation.createMany({ data: chunk });
          createdTotal += chunk.length;
        }

        await tx.importBatch.update({
          where: { id: batch.id },
          data: { status: "APPLIED", appliedAt: new Date() },
        });

        await recordAuditLog(
          {
            organizationId: user.organizationId,
            actorId: user.id,
            action: "APPLY_TIMETABLE_IMPORT",
            entityType: "IMPORT_BATCH",
            entityId: batch.id,
            afterData: { createdAllocations: createdTotal },
          },
          tx
        );

        return {
          alreadyApplied: false,
          appliedCount: createdTotal,
          batchId: batch.id,
        };
      }

      // ASSETS import apply
      const assetRows = (batch.previewData ?? []) as unknown as AssetPreviewRow[];
      const toCreate: Array<{
        organizationId: string;
        categoryId: string;
        locationId: string;
        assetCode: string;
        name: string;
        serialNumber: string | null;
        status: string;
        publicToken: string;
      }> = [];
      let updatedCount = 0;

      const assetPermCache = new Map<string, boolean>();
      for (const r of assetRows) {
        const resChoice = input.resolutions[String(r.rowNumber)];
        const finalLocId = resChoice?.locationId || r.locationId;
        const finalCatId = resChoice?.categoryId || r.categoryId;
        if (!finalLocId || !finalCatId) continue;

        let allowedLoc = assetPermCache.get(finalLocId);
        if (allowedLoc === undefined) {
          allowedLoc = await can(user, "asset.manage", finalLocId, scopeStore);
          assetPermCache.set(finalLocId, allowedLoc);
        }
        if (!allowedLoc) {
          throw new ImportServiceError(
            `Không có quyền nhập tài sản vào phòng ${r.roomRaw}.`,
            403
          );
        }

        if (r.isDuplicate) {
          if (input.duplicateAssetPolicy === "UPDATE") {
            await tx.asset.updateMany({
              where: {
                organizationId: user.organizationId,
                assetCode: r.assetCode,
              },
              data: {
                name: r.name,
                locationId: finalLocId,
                categoryId: finalCatId,
                serialNumber: r.serialNumber,
                status: r.status,
              },
            });
            updatedCount += 1;
          }
          continue;
        }

        toCreate.push({
          organizationId: user.organizationId,
          categoryId: finalCatId,
          locationId: finalLocId,
          assetCode: r.assetCode,
          name: r.name,
          serialNumber: r.serialNumber,
          status: r.status,
          publicToken: generatePublicToken(16),
        });
      }

      for (let i = 0; i < toCreate.length; i += 500) {
        await tx.asset.createMany({ data: toCreate.slice(i, i + 500) });
      }

      await tx.importBatch.update({
        where: { id: batch.id },
        data: { status: "APPLIED", appliedAt: new Date() },
      });

      await recordAuditLog(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "APPLY_ASSET_IMPORT",
          entityType: "IMPORT_BATCH",
          entityId: batch.id,
          afterData: { createdCount: toCreate.length, updatedCount },
        },
        tx
      );

      return {
        alreadyApplied: false,
        appliedCount: toCreate.length + updatedCount,
        batchId: batch.id,
      };
    },
    { maxWait: 5000, timeout: 30000 }
  );
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

export async function exportScopedCsv(
  user: AuthUserContext,
  kind: ExportKindValue
): Promise<{ filename: string; csv: string }> {
  const locationFilter = await scopedLocationFilter(user);
  let headers: string[] = [];
  let rows: Array<Array<unknown>> = [];

  if (kind === "ASSETS") {
    const allowed = await can(user, "asset.read", null);
    if (!allowed) throw new ImportServiceError("Không có quyền xuất tài sản.", 403);
    const assetFilter = await scopedAssetFilter(user);
    const assets = await prisma.asset.findMany({
      where: { organizationId: user.organizationId, AND: [assetFilter] },
      orderBy: { assetCode: "asc" },
      take: 3000,
      include: {
        location: { select: { code: true, name: true } },
        category: { select: { name: true } },
      },
    });
    headers = ["Mã tài sản", "Tên", "Loại", "Phòng", "Trạng thái", "Serial"];
    rows = assets.map((a) => [
      a.assetCode,
      a.name,
      a.category.name,
      a.location.code,
      a.status,
      a.serialNumber ?? "",
    ]);
  } else if (kind === "FAULTS") {
    const allowed = await can(user, "fault.read", null);
    if (!allowed) throw new ImportServiceError("Không có quyền xuất báo hỏng.", 403);
    const faults = await prisma.faultReport.findMany({
      where: { organizationId: user.organizationId, location: locationFilter },
      orderBy: { createdAt: "desc" },
      take: 3000,
      include: {
        location: { select: { code: true } },
        issueType: { select: { name: true } },
      },
    });
    headers = ["Mã báo cáo", "Phòng", "Loại lỗi", "Độ tin cậy", "Trạng thái", "Mô tả", "Ngày tạo"];
    rows = faults.map((f) => [
      f.id,
      f.location.code,
      f.issueType.name,
      f.trust,
      f.status,
      f.description,
      f.createdAt.toISOString(),
    ]);
  } else if (kind === "TICKETS") {
    const allowed = await can(user, "ticket.read", null);
    if (!allowed) throw new ImportServiceError("Không có quyền xuất phiếu sửa.", 403);
    const tickets = await prisma.maintenanceTicket.findMany({
      where: { organizationId: user.organizationId, location: locationFilter },
      orderBy: { createdAt: "desc" },
      take: 3000,
      include: {
        location: { select: { code: true } },
        costs: { select: { amount: true } },
      },
    });
    headers = ["Mã phiếu", "Phòng", "Tiêu đề", "Ưu tiên", "Trạng thái", "Tổng chi phí (VND)", "Ngày tạo"];
    rows = tickets.map((t) => [
      t.code,
      t.location.code,
      t.title,
      t.priority,
      t.status,
      t.costs.reduce((s, c) => s + c.amount, BigInt(0)).toString(),
      t.createdAt.toISOString(),
    ]);
  } else {
    const allowed = await can(user, "allocation.read", null);
    if (!allowed) throw new ImportServiceError("Không có quyền xuất lịch phân phòng.", 403);
    const allocs = await prisma.roomAllocation.findMany({
      where: {
        organizationId: user.organizationId,
        location: locationFilter,
        status: ALLOCATION_STATUS.CONFIRMED,
      },
      orderBy: { startsAt: "asc" },
      take: 3000,
      include: {
        location: { select: { code: true } },
        party: { select: { name: true } },
        purpose: { select: { name: true } },
      },
    });
    headers = ["Phòng", "Đơn vị/Lớp", "Mục đích", "Tiêu đề", "Bắt đầu (VN)", "Kết thúc (VN)"];
    rows = allocs.map((a) => [
      a.location.code,
      a.party.name,
      a.purpose.name,
      a.title,
      DateTime.fromJSDate(a.startsAt, { zone: APP_TIMEZONE }).toFormat("yyyy-MM-dd HH:mm"),
      DateTime.fromJSDate(a.endsAt, { zone: APP_TIMEZONE }).toFormat("yyyy-MM-dd HH:mm"),
    ]);
  }

  await recordAuditLog({
    organizationId: user.organizationId,
    actorId: user.id,
    action: "EXPORT_CSV",
    entityType: kind,
    entityId: user.organizationId,
    afterData: { rowCount: rows.length },
  });

  const csv =
    "\uFEFF" +
    [headers, ...rows]
      .map((r) => r.map(escapeCsvCell).join(","))
      .join("\r\n");

  return {
    filename: `export-${kind.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`,
    csv,
  };
}
