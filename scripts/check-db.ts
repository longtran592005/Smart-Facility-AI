import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";

// Nạp .env.local trước khi khởi tạo PrismaClient
const envLocalPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
}
dotenv.config();

class RollbackSentinel extends Error {
  constructor() {
    super("ROLLBACK_TEST_TRANSACTION");
  }
}

type TxClient = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

async function expectDbError(
  tx: TxClient,
  savepoint: string,
  fn: () => Promise<unknown>,
  label: string
) {
  await tx.$executeRawUnsafe(`SAVEPOINT ${savepoint}`);
  let failed = false;
  try {
    await fn();
  } catch {
    failed = true;
    await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${savepoint}`);
  }
  if (!failed) {
    await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepoint}`);
  }
  assert.equal(failed, true, `Kỳ vọng lỗi DB nhưng lại thành công: ${label}`);
}

async function main() {
  const { prisma } = await import("../src/lib/db");
  console.log("Bắt đầu kiểm tra ràng buộc database trong transaction (sẽ ROLLBACK)...");

  try {
    await prisma.$transaction(
      async (tx) => {
      // Dữ liệu nền tạm thời trong transaction
      const org1 = await tx.organization.create({
        data: { code: "__CHK_ORG_1", name: "Tổ chức kiểm tra 1" },
      });
      const org2 = await tx.organization.create({
        data: { code: "__CHK_ORG_2", name: "Tổ chức kiểm tra 2" },
      });

      const locType1 = await tx.locationType.create({
        data: { organizationId: org1.id, code: "BUILDING", name: "Tòa nhà", levelOrder: 1 },
      });
      const locType2 = await tx.locationType.create({
        data: { organizationId: org2.id, code: "BUILDING", name: "Tòa nhà", levelOrder: 1 },
      });

      // (a) Kiểm tra locations.path CHECK constraint
      const validLoc = await tx.location.create({
        data: {
          id: "id1",
          organizationId: org1.id,
          typeId: locType1.id,
          path: "/id1/",
          code: "LOC_ID1",
          name: "Node id1",
          status: "ACTIVE",
        },
      });
      assert.equal(validLoc.path, "/id1/");

      for (const badPath of ["id1/", "/id1", "id1", "//", "/"]) {
        await expectDbError(
          tx,
          "sp_bad_path",
          () =>
            tx.location.create({
              data: {
                organizationId: org1.id,
                typeId: locType1.id,
                path: badPath,
                code: `BAD_${Math.random()}`,
                name: "Invalid path",
                status: "ACTIVE",
              },
            }),
          `locations.path không hợp lệ: "${badPath}"`
        );
      }
      console.log("✓ (a) locations.path hợp lệ được chèn, path thiếu '/' ở đầu/cuối bị từ chối.");

      // (b) Truy vấn tiền tố "/id1/" khớp con nhưng KHÔNG khớp "/id10/"
      await tx.location.create({
        data: {
          id: "id1_child",
          organizationId: org1.id,
          parentId: "id1",
          typeId: locType1.id,
          path: "/id1/id1_child/",
          code: "LOC_ID1_CHILD",
          name: "Con của id1",
          status: "ACTIVE",
        },
      });
      await tx.location.create({
        data: {
          id: "id10",
          organizationId: org1.id,
          typeId: locType1.id,
          path: "/id10/",
          code: "LOC_ID10",
          name: "Node id10 (tiền tố trùng id1)",
          status: "ACTIVE",
        },
      });

      const matched = await tx.location.findMany({
        where: {
          organizationId: org1.id,
          path: { startsWith: "/id1/" },
        },
        orderBy: { path: "asc" },
      });
      assert.deepEqual(
        matched.map((m) => m.id),
        ["id1", "id1_child"]
      );
      console.log("✓ (b) Truy vấn tiền tố '/id1/' chỉ khớp id1 & con, KHÔNG khớp '/id10/'.");

      // (c) Kiểm tra user_scopes trùng (có location_id và location_id IS NULL)
      const user = await tx.user.create({
        data: {
          organizationId: org1.id,
          email: "__check_db@example.local",
          name: "Check User",
        },
      });
      const role = await tx.role.create({
        data: { organizationId: org1.id, code: "VIEWER", name: "Viewer" },
      });

      await tx.userScope.create({
        data: {
          organizationId: org1.id,
          userId: user.id,
          roleId: role.id,
          locationId: validLoc.id,
        },
      });
      await expectDbError(
        tx,
        "sp_dup_scope_loc",
        () =>
          tx.userScope.create({
            data: {
              organizationId: org1.id,
              userId: user.id,
              roleId: role.id,
              locationId: validLoc.id,
            },
          }),
        "user_scopes trùng với location_id khác NULL"
      );

      await tx.userScope.create({
        data: {
          organizationId: org1.id,
          userId: user.id,
          roleId: role.id,
          locationId: null,
        },
      });
      await expectDbError(
        tx,
        "sp_dup_scope_null",
        () =>
          tx.userScope.create({
            data: {
              organizationId: org1.id,
              userId: user.id,
              roleId: role.id,
              locationId: null,
            },
          }),
        "user_scopes trùng với location_id IS NULL"
      );
      console.log("✓ (c) user_scopes trùng (cả có location_id và NULL) đều bị từ chối.");

      // (d) asset_stocks với broken_quantity > quantity bị từ chối
      const bulkCat = await tx.assetCategory.create({
        data: {
          organizationId: org1.id,
          code: "CHAIR",
          name: "Ghế",
          trackingMode: "BULK",
        },
      });
      await expectDbError(
        tx,
        "sp_bad_stock",
        () =>
          tx.assetStock.create({
            data: {
              organizationId: org1.id,
              categoryId: bulkCat.id,
              locationId: validLoc.id,
              quantity: 10,
              brokenQuantity: 11,
            },
          }),
        "asset_stocks có broken_quantity > quantity"
      );
      console.log("✓ (d) asset_stocks có broken_quantity > quantity bị từ chối.");

      // (e) asset_code trùng trong cùng organization bị từ chối, khác organization thì được
      const serCat1 = await tx.assetCategory.create({
        data: {
          organizationId: org1.id,
          code: "PC",
          name: "Máy tính",
          trackingMode: "SERIALIZED",
        },
      });
      const serCat2 = await tx.assetCategory.create({
        data: {
          organizationId: org2.id,
          code: "PC",
          name: "Máy tính",
          trackingMode: "SERIALIZED",
        },
      });
      const locOrg2 = await tx.location.create({
        data: {
          organizationId: org2.id,
          typeId: locType2.id,
          path: "/org2_loc/",
          code: "ORG2_LOC",
          name: "Phòng Org 2",
          status: "ACTIVE",
        },
      });

      await tx.asset.create({
        data: {
          organizationId: org1.id,
          categoryId: serCat1.id,
          locationId: validLoc.id,
          assetCode: "F209-M1",
          name: "Máy 1",
          status: "ACTIVE",
        },
      });
      await expectDbError(
        tx,
        "sp_dup_asset_same_org",
        () =>
          tx.asset.create({
            data: {
              organizationId: org1.id,
              categoryId: serCat1.id,
              locationId: validLoc.id,
              assetCode: "F209-M1",
              name: "Máy 1 trùng",
              status: "ACTIVE",
            },
          }),
        "asset_code trùng trong cùng organization"
      );

      const assetOrg2 = await tx.asset.create({
        data: {
          organizationId: org2.id,
          categoryId: serCat2.id,
          locationId: locOrg2.id,
          assetCode: "F209-M1",
          name: "Máy 1 ở tổ chức khác",
          status: "ACTIVE",
        },
      });
      assert.equal(assetOrg2.assetCode, "F209-M1");
      console.log("✓ (e) asset_code trùng cùng organization bị từ chối, khác organization được phép.");

      // (f) user_scopes khác tổ chức giữa user / role / location bị từ chối
      const userOrg2 = await tx.user.create({
        data: {
          organizationId: org2.id,
          email: "__check_org2@example.local",
          name: "User Org 2",
        },
      });
      const roleOrg2 = await tx.role.create({
        data: { organizationId: org2.id, code: "VIEWER", name: "Viewer Org 2" },
      });

      await expectDbError(
        tx,
        "sp_scope_cross_org_user",
        () =>
          tx.userScope.create({
            data: {
              organizationId: org1.id,
              userId: userOrg2.id,
              roleId: role.id,
              locationId: validLoc.id,
            },
          }),
        "user_scopes khác organization giữa user và scope"
      );
      await expectDbError(
        tx,
        "sp_scope_cross_org_role",
        () =>
          tx.userScope.create({
            data: {
              organizationId: org1.id,
              userId: user.id,
              roleId: roleOrg2.id,
              locationId: validLoc.id,
            },
          }),
        "user_scopes khác organization giữa role và scope"
      );
      await expectDbError(
        tx,
        "sp_scope_cross_org_loc",
        () =>
          tx.userScope.create({
            data: {
              organizationId: org1.id,
              userId: user.id,
              roleId: role.id,
              locationId: locOrg2.id,
            },
          }),
        "user_scopes khác organization giữa location và scope"
      );
      console.log("✓ (f) user_scopes khác tổ chức giữa user/role/location đều bị từ chối.");

      // (g) Hai phòng cùng code khác cha được phép, cùng cha bị từ chối
      const floor1 = await tx.location.create({
        data: {
          id: "floor_1",
          organizationId: org1.id,
          parentId: validLoc.id,
          typeId: locType1.id,
          path: "/id1/floor_1/",
          code: "T1",
          name: "Tầng 1",
          status: "ACTIVE",
        },
      });
      const floor2 = await tx.location.create({
        data: {
          id: "floor_2",
          organizationId: org1.id,
          parentId: validLoc.id,
          typeId: locType1.id,
          path: "/id1/floor_2/",
          code: "T2",
          name: "Tầng 2",
          status: "ACTIVE",
        },
      });
      await tx.location.create({
        data: {
          id: "room_a_f1",
          organizationId: org1.id,
          parentId: floor1.id,
          typeId: locType1.id,
          path: "/id1/floor_1/room_a_f1/",
          code: "P01",
          name: "Phòng 01 Tầng 1",
          status: "ACTIVE",
        },
      });
      await tx.location.create({
        data: {
          id: "room_a_f2",
          organizationId: org1.id,
          parentId: floor2.id,
          typeId: locType1.id,
          path: "/id1/floor_2/room_a_f2/",
          code: "P01",
          name: "Phòng 01 Tầng 2 (cùng code khác cha)",
          status: "ACTIVE",
        },
      });
      await expectDbError(
        tx,
        "sp_dup_loc_same_parent",
        () =>
          tx.location.create({
            data: {
              id: "room_a_f1_dup",
              organizationId: org1.id,
              parentId: floor1.id,
              typeId: locType1.id,
              path: "/id1/floor_1/room_a_f1_dup/",
              code: "P01",
              name: "Phòng 01 Tầng 1 trùng",
              status: "ACTIVE",
            },
          }),
        "hai phòng cùng code cùng cha trong một tổ chức"
      );
      console.log("✓ (g) Hai phòng cùng code khác cha được phép, cùng cha bị từ chối.");

      // (h) Hai node gốc (parent_id IS NULL) cùng code trong một tổ chức bị từ chối
      await expectDbError(
        tx,
        "sp_dup_root_code",
        () =>
          tx.location.create({
            data: {
              id: "root_dup",
              organizationId: org1.id,
              parentId: null,
              typeId: locType1.id,
              path: "/root_dup/",
              code: "LOC_ID1",
              name: "Node gốc trùng code",
              status: "ACTIVE",
            },
          }),
        "hai node gốc cùng code trong một tổ chức"
      );
      console.log("✓ (h) Hai node gốc (parent_id IS NULL) cùng code trong một tổ chức bị từ chối.");

      // (i) Các quan hệ khóa ngoại phức hợp còn lại không được trỏ chéo tổ chức
      const deptOrg2 = await tx.department.create({
        data: { organizationId: org2.id, code: "DEPT2", name: "Phòng ban Org 2" },
      });
      const roomTypeOrg1 = await tx.roomType.create({
        data: { organizationId: org1.id, code: "CLASS", name: "Phòng học Org 1" },
      });
      const roomTypeOrg2 = await tx.roomType.create({
        data: { organizationId: org2.id, code: "CLASS", name: "Phòng học Org 2" },
      });
      const templateOrg1 = await tx.roomTemplate.create({
        data: {
          organizationId: org1.id,
          roomTypeId: roomTypeOrg1.id,
          code: "TPL1",
          name: "Mẫu phòng Org 1",
        },
      });
      const templateOrg2 = await tx.roomTemplate.create({
        data: {
          organizationId: org2.id,
          roomTypeId: roomTypeOrg2.id,
          code: "TPL2",
          name: "Mẫu phòng Org 2",
        },
      });
      const perm = await tx.permission.create({
        data: { code: "__chk_perm", module: "auth", name: "Check Perm" },
      });

      await expectDbError(
        tx,
        "sp_cross_loc_parent",
        () =>
          tx.location.create({
            data: {
              organizationId: org1.id,
              parentId: locOrg2.id,
              typeId: locType1.id,
              path: "/cross_p/",
              code: "CROSS_P",
              name: "Cross parent",
              status: "ACTIVE",
            },
          }),
        "locations.parent_id khác tổ chức"
      );
      await expectDbError(
        tx,
        "sp_cross_loc_type",
        () =>
          tx.location.create({
            data: {
              organizationId: org1.id,
              typeId: locType2.id,
              path: "/cross_t/",
              code: "CROSS_T",
              name: "Cross type",
              status: "ACTIVE",
            },
          }),
        "locations.type_id khác tổ chức"
      );
      await expectDbError(
        tx,
        "sp_cross_loc_room_type",
        () =>
          tx.location.create({
            data: {
              organizationId: org1.id,
              typeId: locType1.id,
              roomTypeId: roomTypeOrg2.id,
              path: "/cross_rt/",
              code: "CROSS_RT",
              name: "Cross roomType",
              status: "ACTIVE",
            },
          }),
        "locations.room_type_id khác tổ chức"
      );
      await expectDbError(
        tx,
        "sp_cross_tpl_rt",
        () =>
          tx.roomTemplate.create({
            data: {
              organizationId: org1.id,
              roomTypeId: roomTypeOrg2.id,
              code: "CROSS_TPL_RT",
              name: "Cross tpl roomType",
            },
          }),
        "room_templates.room_type_id khác tổ chức"
      );
      await expectDbError(
        tx,
        "sp_cross_tpli_tpl",
        () =>
          tx.roomTemplateItem.create({
            data: {
              organizationId: org1.id,
              templateId: templateOrg2.id,
              categoryId: bulkCat.id,
              defaultQuantity: 1,
            },
          }),
        "room_template_items.template_id khác tổ chức"
      );
      await expectDbError(
        tx,
        "sp_cross_tpli_cat",
        () =>
          tx.roomTemplateItem.create({
            data: {
              organizationId: org1.id,
              templateId: templateOrg1.id,
              categoryId: serCat2.id,
              defaultQuantity: 1,
            },
          }),
        "room_template_items.category_id khác tổ chức"
      );
      await expectDbError(
        tx,
        "sp_cross_rp_role",
        () =>
          tx.rolePermission.create({
            data: {
              organizationId: org1.id,
              roleId: roleOrg2.id,
              permissionId: perm.id,
            },
          }),
        "role_permissions.role_id khác tổ chức"
      );
      await expectDbError(
        tx,
        "sp_cross_user_dept",
        () =>
          tx.user.create({
            data: {
              organizationId: org1.id,
              departmentId: deptOrg2.id,
              email: "__cross_dept@example.local",
              name: "Cross Dept User",
            },
          }),
        "users.department_id khác tổ chức"
      );
      console.log("✓ (i) 8 quan hệ khóa ngoại phức hợp mới đều chặn chèn chéo tổ chức.");

      // Chủ động rollback để không lưu dữ liệu kiểm tra
      throw new RollbackSentinel();
    },
    { maxWait: 15000, timeout: 30000 }
  );
  } catch (err) {
    if (!(err instanceof RollbackSentinel)) {
      throw err;
    }
  } finally {
    await prisma.$disconnect();
  }

  console.log("Hoàn tất kiểm tra DB: mọi ràng buộc đều đạt và transaction đã ROLLBACK sạch.");
}

main().catch((err) => {
  console.error("Kiểm tra DB thất bại:", err);
  process.exit(1);
});
