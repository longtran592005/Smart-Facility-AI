import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

const envLocalPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
}
dotenv.config();

async function main() {
  const startTime = performance.now();
  const { prisma } = await import("../src/lib/db");
  const { buildLocationPath } = await import("../src/modules/locations/service");
  const { batchCreateRooms } = await import("../src/modules/locations/batch-service");
  const { batchCreateAssets } = await import("../src/modules/assets/batch-service");

  try {
    // 1. Kiểm tra điều kiện tiên quyết từ seed nền (4A)
    const org = await prisma.organization.findUnique({ where: { code: "tdhtb" } });
    if (!org) {
      throw new Error("Chưa chạy seed nền (không tìm thấy tổ chức 'tdhtb'). Hãy chạy npm run db:seed:base trước.");
    }

    const adminScope = await prisma.userScope.findFirst({
      where: {
        organizationId: org.id,
        locationId: null,
        role: { code: "ADMIN" },
        user: { isActive: true },
      },
      include: { user: { select: { id: true, organizationId: true, isActive: true } } },
    });
    if (!adminScope) {
      throw new Error("Chưa tìm thấy tài khoản ADMIN hoạt động để thực hiện seed. Hãy chạy npm run db:seed:base trước.");
    }
    const actor = adminScope.user;

    const [locTypes, roomTypes, pcCategory, standardClassroomTpl] = await Promise.all([
      prisma.locationType.findMany({ where: { organizationId: org.id, isActive: true } }),
      prisma.roomType.findMany({ where: { organizationId: org.id, isActive: true } }),
      prisma.assetCategory.findFirst({
        where: { organizationId: org.id, code: "PC", isActive: true },
      }),
      prisma.roomTemplate.findFirst({
        where: { organizationId: org.id, code: "STANDARD_CLASSROOM", isActive: true },
      }),
    ]);

    const ltByCode = new Map(locTypes.map((l) => [l.code, l]));
    const rtByCode = new Map(roomTypes.map((r) => [r.code, r]));

    const ltCampus = ltByCode.get("CAMPUS");
    const ltBuilding = ltByCode.get("BUILDING");
    const ltFloor = ltByCode.get("FLOOR");
    const ltRoom = ltByCode.get("ROOM");

    if (!ltCampus || !ltBuilding || !ltFloor || !ltRoom || !pcCategory || !standardClassroomTpl) {
      throw new Error("Thiếu dữ liệu danh mục nền (location_types / PC / STANDARD_CLASSROOM). Hãy chạy npm run db:seed:base trước.");
    }

    // Helper tìm-hoặc-tạo node (idempotent, không ghi đè chỉnh sửa của admin)
    async function ensureLocation(params: {
      parentId: string | null;
      parentPath: string | null;
      typeId: string;
      roomTypeId?: string | null;
      code: string;
      name: string;
      sortOrder: number;
      needsVerification?: boolean;
      attributes?: Record<string, unknown>;
    }) {
      const existing = await prisma.location.findFirst({
        where: {
          organizationId: org!.id,
          parentId: params.parentId,
          code: params.code,
        },
      });
      if (existing) {
        return existing;
      }

      const id = `loc_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
      const locPath = buildLocationPath(params.parentPath, id);
      return prisma.location.create({
        data: {
          id,
          organizationId: org!.id,
          parentId: params.parentId,
          path: locPath,
          typeId: params.typeId,
          roomTypeId: params.roomTypeId ?? null,
          code: params.code,
          name: params.name,
          sortOrder: params.sortOrder,
          status: "ACTIVE",
          needsVerification: params.needsVerification ?? false,
          attributes: (params.attributes ?? {}) as object,
        },
      });
    }

    // 2. Cơ sở chính -> Tòa F -> 5 Tầng
    const campus = await ensureLocation({
      parentId: null,
      parentPath: null,
      typeId: ltCampus.id,
      code: "CS_CHINH",
      name: "Cơ sở chính",
      sortOrder: 1,
    });

    const buildingF = await ensureLocation({
      parentId: campus.id,
      parentPath: campus.path,
      typeId: ltBuilding.id,
      code: "TOA_F",
      name: "Tòa F",
      sortOrder: 1,
    });

    const floors: Record<number, Awaited<ReturnType<typeof ensureLocation>>> = {};
    for (let f = 1; f <= 5; f++) {
      floors[f] = await ensureLocation({
        parentId: buildingF.id,
        parentPath: buildingF.path,
        typeId: ltFloor.id,
        code: `T${f}`,
        name: `Tầng ${f}`,
        sortOrder: f,
      });
    }

    // 3. Tầng 1 (5 phòng, 0 tài sản, ghi chú "chờ khảo sát")
    const floor1Rooms = [
      {
        code: "F1.18",
        name: "Phòng F1.18",
        roomTypeCode: "MEETING_ROOM",
        needsVerification: false,
      },
      {
        code: "TV",
        name: "Thư viện",
        roomTypeCode: "LIBRARY",
        needsVerification: false,
      },
      {
        code: "VP_CNKT",
        name: "Văn phòng Khoa Công nghệ và Kỹ thuật",
        roomTypeCode: "OFFICE",
        needsVerification: false,
      },
      {
        code: "MOT_CUA",
        name: "Bộ phận một cửa",
        roomTypeCode: "OFFICE",
        needsVerification: false,
      },
      {
        code: "PM_T1",
        name: "Phòng máy tầng 1 (chờ xác nhận)",
        roomTypeCode: "COMPUTER_LAB",
        needsVerification: true,
      },
    ];

    for (let idx = 0; idx < floor1Rooms.length; idx++) {
      const r = floor1Rooms[idx];
      await ensureLocation({
        parentId: floors[1].id,
        parentPath: floors[1].path,
        typeId: ltRoom.id,
        roomTypeId: rtByCode.get(r.roomTypeCode)?.id ?? null,
        code: r.code,
        name: r.name,
        sortOrder: idx + 1,
        needsVerification: r.needsVerification,
        attributes: { note: "chờ khảo sát" },
      });
    }

    // 4. Tầng 2 (2 phòng máy F2.05, F2.09 + 3 phòng hành chính/hội thảo)
    const roomF205 = await ensureLocation({
      parentId: floors[2].id,
      parentPath: floors[2].path,
      typeId: ltRoom.id,
      roomTypeId: rtByCode.get("COMPUTER_LAB")?.id ?? null,
      code: "F2.05",
      name: "Phòng F2.05",
      sortOrder: 1,
      needsVerification: false,
    });

    const roomF209 = await ensureLocation({
      parentId: floors[2].id,
      parentPath: floors[2].path,
      typeId: ltRoom.id,
      roomTypeId: rtByCode.get("COMPUTER_LAB")?.id ?? null,
      code: "F2.09",
      name: "Phòng F2.09",
      sortOrder: 2,
      needsVerification: false,
    });

    const floor2OtherRooms = [
      { code: "VP_KT", name: "Văn phòng Kế toán", roomTypeCode: "OFFICE", sortOrder: 3 },
      { code: "VP_TC", name: "Văn phòng Tài chính", roomTypeCode: "OFFICE", sortOrder: 4 },
      {
        code: "HOI_THAO",
        name: "Phòng hội thảo",
        roomTypeCode: "CONFERENCE_HALL",
        sortOrder: 5,
      },
    ];

    for (const r of floor2OtherRooms) {
      await ensureLocation({
        parentId: floors[2].id,
        parentPath: floors[2].path,
        typeId: ltRoom.id,
        roomTypeId: rtByCode.get(r.roomTypeCode)?.id ?? null,
        code: r.code,
        name: r.name,
        sortOrder: r.sortOrder,
        needsVerification: false,
        attributes: { note: "chờ khảo sát" },
      });
    }

    // 5. Tầng 3–5: sinh 48 phòng học (F3.01–F3.16, F4.01–F4.16, F5.01–F5.16) bằng batchCreateRooms
    for (const floorNum of [3, 4, 5] as const) {
      await batchCreateRooms(actor, {
        parentId: floors[floorNum].id,
        templateId: standardClassroomTpl.id,
        codePrefix: `F${floorNum}.`,
        startNumber: 1,
        endNumber: 16,
        numberPadding: 2,
        skipExisting: true,
        serializedQuantities: {},
      });
    }

    // 6. Sinh 240 máy tính cho F2.05 (F205-M1..120) và F2.09 (F209-M1..120) bằng batchCreateAssets
    await batchCreateAssets(actor, {
      locationId: roomF205.id,
      categoryId: pcCategory.id,
      codePrefix: "F205-M",
      startNumber: 1,
      endNumber: 120,
      numberPadding: 1,
      namePrefix: "Máy tính F2.05",
      status: "ACTIVE",
      skipExisting: true,
      attributesJson: {},
    });

    await batchCreateAssets(actor, {
      locationId: roomF209.id,
      categoryId: pcCategory.id,
      codePrefix: "F209-M",
      startNumber: 1,
      endNumber: 120,
      numberPadding: 1,
      namePrefix: "Máy tính F2.09",
      status: "ACTIVE",
      skipExisting: true,
      attributesJson: {},
    });

    // 6b. Seed sơ đồ phòng máy F2.05 và F2.09 (4 dãy × 30 cột, is_estimated = true, không ghi đè nếu đã có)
    async function ensureComputerLabSeatLayout(roomId: string, codePrefix: string) {
      const existingLayout = await prisma.seatLayout.findUnique({
        where: { locationId: roomId },
        select: { id: true },
      });
      if (existingLayout) {
        return;
      }

      const pcs = await prisma.asset.findMany({
        where: { organizationId: org!.id, locationId: roomId, categoryId: pcCategory!.id },
        select: { id: true, assetCode: true },
      });

      const extractNum = (code: string) => {
        const m = code.slice(codePrefix.length).match(/^(\d+)$/);
        return m ? Number(m[1]) : 0;
      };
      const sortedPcs = pcs
        .map((p) => ({ ...p, num: extractNum(p.assetCode) }))
        .filter((p) => p.num >= 1 && p.num <= 120)
        .sort((a, b) => a.num - b.num);

      await prisma.$transaction(async (tx) => {
        const layout = await tx.seatLayout.create({
          data: {
            organizationId: org!.id,
            locationId: roomId,
            rows: 4,
            cols: 30,
            orientation: "FRONT_TO_BACK",
            rowLabels: ["Dãy 1", "Dãy 2", "Dãy 3", "Dãy 4"],
            isEstimated: true,
          },
        });

        await tx.seatPosition.createMany({
          data: sortedPcs.map((pc) => ({
            organizationId: org!.id,
            layoutId: layout.id,
            assetId: pc.id,
            rowIndex: Math.floor((pc.num - 1) / 30) + 1,
            colIndex: ((pc.num - 1) % 30) + 1,
          })),
        });

        // Tạo 4 nhóm máy "Dãy 1..4" tương ứng
        for (let row = 1; row <= 4; row++) {
          const group = await tx.assetGroup.create({
            data: {
              organizationId: org!.id,
              locationId: roomId,
              code: `ROW_${row}`,
              name: `Dãy ${row}`,
              groupType: "ROW",
            },
          });
          const rowAssets = sortedPcs.filter((pc) => Math.floor((pc.num - 1) / 30) + 1 === row);
          if (rowAssets.length > 0) {
            await tx.assetGroupMember.createMany({
              data: rowAssets.map((pc) => ({
                organizationId: org!.id,
                groupId: group.id,
                assetId: pc.id,
              })),
            });
          }
        }
      });
    }

    await ensureComputerLabSeatLayout(roomF205.id, "F205-M");
    await ensureComputerLabSeatLayout(roomF209.id, "F209-M");

    // 7. Thống kê kết quả
    const classroomTypeId = rtByCode.get("CLASSROOM")?.id;
    const labTypeId = rtByCode.get("COMPUTER_LAB")?.id;

    const [
      totalLocations,
      totalRooms,
      totalClassrooms,
      totalLabs,
      totalPcs,
      totalAllAssets,
      totalAssetStocks,
    ] = await Promise.all([
      prisma.location.count({ where: { organizationId: org.id } }),
      prisma.location.count({ where: { organizationId: org.id, typeId: ltRoom.id } }),
      prisma.location.count({
        where: { organizationId: org.id, typeId: ltRoom.id, roomTypeId: classroomTypeId },
      }),
      prisma.location.count({
        where: { organizationId: org.id, typeId: ltRoom.id, roomTypeId: labTypeId },
      }),
      prisma.asset.count({
        where: { organizationId: org.id, categoryId: pcCategory.id },
      }),
      prisma.asset.count({ where: { organizationId: org.id } }),
      prisma.assetStock.count({ where: { organizationId: org.id } }),
    ]);

    const elapsedMs = Math.round(performance.now() - startTime);
    console.log(`Seed Tòa F hoàn tất trong ${elapsedMs} ms.`);
    console.table({
      totalLocations,
      totalRooms,
      totalClassrooms,
      totalLabs,
      totalPcs,
      totalAllAssets,
      totalAssetStocks,
    });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Seed Tòa F thất bại:", err instanceof Error ? err.message : err);
  process.exit(1);
});
