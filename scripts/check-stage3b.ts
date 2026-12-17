import "dotenv/config";
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

import { prisma } from "../src/lib/db";
import {
  cancelAllocationOrSeries,
  createAllocationOrSeries,
  suggestRooms,
} from "../src/modules/allocations/service";
import type { AuthUserContext } from "../src/modules/auth/service";

async function main() {
  console.log("=== KIỂM TRA STAGE 3B TRÊN NEON THẬT ===");

  const org = await prisma.organization.findFirst({
    where: { code: "tdhtb" },
    select: { id: true },
  });
  if (!org) throw new Error("Chưa có tdhtb.");

  const f209 = await prisma.location.findFirst({
    where: { organizationId: org.id, code: "F2.09" },
    select: { id: true },
  });
  if (!f209) throw new Error("Chưa có F2.09.");

  const adminRow = await prisma.user.findFirst({
    where: { organizationId: org.id, isActive: true },
    select: { id: true, organizationId: true, isActive: true },
  });
  if (!adminRow) throw new Error("Không tìm thấy user active.");
  const admin: AuthUserContext = adminRow;

  const partyType = await prisma.partyType.findFirst({
    where: { organizationId: org.id },
    select: { id: true },
  });
  const purpose = await prisma.allocationPurpose.findFirst({
    where: { organizationId: org.id },
    select: { id: true },
  });
  if (!partyType || !purpose) {
    throw new Error("Chưa chạy seed nền 3B (partyType/purpose).");
  }

  const party = await prisma.party.upsert({
    where: {
      organizationId_code: { organizationId: org.id, code: "TEST-3B" },
    },
    create: {
      organizationId: org.id,
      partyTypeId: partyType.id,
      code: "TEST-3B",
      name: "Lớp kiểm thử 3B",
    },
    update: {},
    select: { id: true },
  });

  // 1. Kiểm tra EXCLUDE USING gist khi hai giao dịch chèn trùng giờ song song trực tiếp ở tầng DB
  const startsAt = new Date("2027-03-10T00:00:00.000Z");
  const endsAt = new Date("2027-03-10T02:30:00.000Z");

  const exclResults = await Promise.allSettled([
    prisma.roomAllocation.create({
      data: {
        organizationId: org.id,
        locationId: f209.id,
        partyId: party.id,
        purposeId: purpose.id,
        title: "Parallel 1",
        startsAt,
        endsAt,
        status: "CONFIRMED",
        createdById: admin.id,
      },
    }),
    prisma.roomAllocation.create({
      data: {
        organizationId: org.id,
        locationId: f209.id,
        partyId: party.id,
        purposeId: purpose.id,
        title: "Parallel 2",
        startsAt,
        endsAt,
        status: "CONFIRMED",
        createdById: admin.id,
      },
    }),
  ]);
  const fulfilled = exclResults.filter((r) => r.status === "fulfilled");
  const rejected = exclResults.filter((r) => r.status === "rejected");
  console.log(
    `1. EXCLUDE USING gist song song trên Neon: fulfilled=${fulfilled.length}, rejected=${rejected.length}`
  );
  if (fulfilled.length !== 1 || rejected.length !== 1) {
    throw new Error("EXCLUDE USING gist không chặn trùng song song!");
  }
  const createdParallelId = (
    fulfilled[0] as PromiseFulfilledResult<{ id: string }>
  ).value.id;
  await prisma.roomAllocation.delete({ where: { id: createdParallelId } });

  // 2. Đo thời gian sinh 60 buổi lặp
  const t0 = performance.now();
  const seriesRes = await createAllocationOrSeries(admin, {
    locationId: f209.id,
    partyId: party.id,
    purposeId: purpose.id,
    title: "Chuỗi 60 buổi test 3B",
    recurrence: {
      dayOfWeek: 3,
      startDate: "2027-04-07",
      startTime: "13:00",
      endTime: "15:30",
      weekCount: 60,
    },
    skipConflicts: false,
    previewOnly: false,
    portableAssetIds: [],
  });
  const seriesMs = Math.round(performance.now() - t0);
  console.log(
    `2. Sinh 60 buổi lặp: ${seriesMs} ms | createdCount=${seriesRes.createdCount}`
  );
  if (seriesRes.createdCount !== 60 || !seriesRes.seriesId) {
    throw new Error("Sinh 60 buổi lặp không đủ số lượng!");
  }

  // 3. Kiểm tra suggestRooms loại phòng đang bận
  const suggestions = await suggestRooms(admin, {
    startsAt: "2027-04-07T13:00:00+07:00",
    endsAt: "2027-04-07T15:30:00+07:00",
    requiredCategories: [],
  });
  const includesBusyF209 = suggestions.some((s) => s.locationId === f209.id);
  console.log(
    `3. suggestRooms loại phòng bận F2.09: includesBusyF209=${includesBusyF209}`
  );
  if (includesBusyF209) {
    throw new Error("suggestRooms không loại phòng đang bận!");
  }

  // Dọn dữ liệu test
  await cancelAllocationOrSeries(admin, { seriesId: seriesRes.seriesId });
  await prisma.roomAllocation.deleteMany({
    where: { seriesId: seriesRes.seriesId },
  });
  await prisma.allocationSeries.delete({ where: { id: seriesRes.seriesId } });
  await prisma.party.delete({ where: { id: party.id } });

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
