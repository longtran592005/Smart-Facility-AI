import { describe, expect, it } from "vitest";
import type { AuthUserContext } from "@/modules/auth/service";
import {
  batchCreateRooms,
  formatAssetCodeFromPattern,
  type BatchRoomsStore,
} from "../batch-service";
import { batchCreateRoomsSchema, MAX_BATCH_ROOMS } from "../schema";

function createBatchRoomsMemoryStore(allowedParentIds: string[]) {
  const createdLocations: Array<{
    id: string;
    organizationId: string;
    parentId: string;
    path: string;
    code: string;
    name: string;
  }> = [];
  const createdStocks: Array<{
    organizationId: string;
    categoryId: string;
    locationId: string;
    quantity: number;
    isEstimated: boolean;
  }> = [];
  const createdAssets: Array<{ assetCode: string; locationId: string }> = [];

  const store: BatchRoomsStore = {
    async runInTransaction(fn) {
      const txLocations = createdLocations.map((x) => ({ ...x }));
      const txStocks = createdStocks.map((x) => ({ ...x }));
      const txAssets = createdAssets.map((x) => ({ ...x }));

      const res = await fn({
        async acquireOrgLock() {},
        async checkCanManageRoomBatch(_user, parentId) {
          return allowedParentIds.includes(parentId);
        },
        async findParentLocation(_orgId, parentId) {
          if (parentId === "tang_3") {
            return { id: "tang_3", path: "/toa_f/tang_3/", levelOrder: 4 };
          }
          if (parentId === "ktx_a") {
            return { id: "ktx_a", path: "/ktx_a/", levelOrder: 3 };
          }
          return null;
        },
        async findRoomLocationType() {
          return { id: "lt_room", levelOrder: 5 };
        },
        async findDefaultLocationStatus() {
          return "ACTIVE";
        },
        async findDefaultAssetStatus() {
          return "ACTIVE";
        },
        async findTemplate() {
          return {
            id: "tpl_class",
            name: "Phòng học chuẩn",
            roomTypeId: "rt_class",
            items: [
              {
                categoryId: "cat_proj",
                categoryCode: "PROJECTOR",
                categoryShortCode: "MC",
                categoryCodePattern: "{ROOM}-{SHORT}{N}",
                categoryName: "Máy chiếu",
                trackingMode: "SERIALIZED",
                defaultQuantity: 1,
                isEstimated: true,
              },
              {
                categoryId: "cat_fan",
                categoryCode: "FAN",
                categoryShortCode: null,
                categoryCodePattern: null,
                categoryName: "Quạt",
                trackingMode: "BULK",
                defaultQuantity: 4,
                isEstimated: true,
              },
              {
                categoryId: "cat_desk",
                categoryCode: "DESK",
                categoryShortCode: null,
                categoryCodePattern: null,
                categoryName: "Bàn",
                trackingMode: "BULK",
                defaultQuantity: 20,
                isEstimated: true,
              },
            ],
          };
        },
        async findExistingCodesUnderParent(_orgId, parentId, codes) {
          return txLocations
            .filter((l) => l.parentId === parentId && codes.includes(l.code))
            .map((l) => l.code);
        },
        async findExistingAssetCodes(_orgId, assetCodes) {
          return txAssets.filter((a) => assetCodes.includes(a.assetCode)).map((a) => a.assetCode);
        },
        async createLocationsBatch(rows) {
          for (const data of rows) {
            txLocations.push({
              id: data.id,
              organizationId: data.organizationId,
              parentId: data.parentId,
              path: data.path,
              code: data.code,
              name: data.name,
            });
          }
        },
        async createAssetStocks(rows) {
          for (const r of rows) {
            txStocks.push({
              organizationId: r.organizationId,
              categoryId: r.categoryId,
              locationId: r.locationId,
              quantity: r.quantity,
              isEstimated: r.isEstimated,
            });
          }
        },
        async createSerializedAssets(rows) {
          for (const r of rows) {
            txAssets.push({ assetCode: r.assetCode, locationId: r.locationId });
          }
        },
        async createAssetMovements() {},
        async writeAudit() {},
      });

      createdLocations.splice(0, createdLocations.length, ...txLocations);
      createdStocks.splice(0, createdStocks.length, ...txStocks);
      createdAssets.splice(0, createdAssets.length, ...txAssets);
      return res;
    },
  };

  return { store, createdLocations, createdStocks, createdAssets };
}

describe("Sinh phòng hàng loạt (batchCreateRooms)", () => {
  const userToaF: AuthUserContext = { id: "user_f", organizationId: "org_tb", isActive: true };

  it("sinh mã tài sản ngắn theo code_pattern & short_code (vd: F305-MC1, F209-M15)", () => {
    expect(
      formatAssetCodeFromPattern({
        codePattern: "{ROOM}-{SHORT}{N}",
        roomCode: "F3.05",
        categoryCode: "PROJECTOR",
        shortCode: "MC",
        index: 1,
      })
    ).toBe("F305-MC1");

    expect(
      formatAssetCodeFromPattern({
        codePattern: null,
        roomCode: "F2.09",
        categoryCode: "PC",
        shortCode: "M",
        index: 15,
      })
    ).toBe("F209-M15");
  });

  it("sinh 16 phòng từ mẫu: đúng 16 location, đúng path, đúng asset_stocks và mã tài sản ngắn", async () => {
    const { store, createdLocations, createdStocks, createdAssets } = createBatchRoomsMemoryStore([
      "tang_3",
    ]);

    const res = await batchCreateRooms(
      userToaF,
      {
        parentId: "tang_3",
        templateId: "tpl_class",
        codePrefix: "F3.",
        startNumber: 1,
        endNumber: 16,
        numberPadding: 2,
        skipExisting: false,
        serializedQuantities: {},
      },
      store
    );

    expect(res.createdCount).toBe(16);
    expect(createdLocations).toHaveLength(16);
    expect(createdLocations[0].code).toBe("F3.01");
    expect(createdLocations[15].code).toBe("F3.16");
    expect(
      createdLocations.every((l) => l.path.startsWith("/toa_f/tang_3/") && l.path.endsWith("/"))
    ).toBe(true);
    expect(createdStocks).toHaveLength(32); // 16 phòng × 2 dòng BULK
    expect(createdAssets).toHaveLength(16); // 16 phòng × 1 máy chiếu
    expect(createdAssets[4].assetCode).toBe("F305-MC1");
  });

  it("sinh lại cùng dải bị từ chối; skipExisting = true thì bỏ qua và không sửa phòng cũ", async () => {
    const { store, createdLocations } = createBatchRoomsMemoryStore(["tang_3"]);

    await batchCreateRooms(
      userToaF,
      {
        parentId: "tang_3",
        templateId: "tpl_class",
        codePrefix: "F3.",
        startNumber: 1,
        endNumber: 2,
        numberPadding: 2,
        skipExisting: false,
        serializedQuantities: {},
      },
      store
    );
    const originalId = createdLocations[0].id;

    await expect(
      batchCreateRooms(
        userToaF,
        {
          parentId: "tang_3",
          templateId: "tpl_class",
          codePrefix: "F3.",
          startNumber: 1,
          endNumber: 2,
          numberPadding: 2,
          skipExisting: false,
          serializedQuantities: {},
        },
        store
      )
    ).rejects.toThrow(/trùng mã/);

    const skipRes = await batchCreateRooms(
      userToaF,
      {
        parentId: "tang_3",
        templateId: "tpl_class",
        codePrefix: "F3.",
        startNumber: 1,
        endNumber: 3,
        numberPadding: 2,
        skipExisting: true,
        serializedQuantities: {},
      },
      store
    );
    expect(skipRes.createdCount).toBe(1);
    expect(skipRes.skippedCodes).toEqual(["F3.01", "F3.02"]);
    expect(createdLocations).toHaveLength(3);
    expect(createdLocations[0].id).toBe(originalId);
  });

  it("khi mã tài sản kèm theo bị trùng: skipExisting=false từ chối cả lô, skipExisting=true bỏ qua cả phòng đó", async () => {
    const { store, createdLocations, createdAssets } = createBatchRoomsMemoryStore(["tang_3"]);
    createdAssets.push({ assetCode: "F302-MC1", locationId: "other_room" });

    await expect(
      batchCreateRooms(
        userToaF,
        {
          parentId: "tang_3",
          templateId: "tpl_class",
          codePrefix: "F3.",
          startNumber: 1,
          endNumber: 3,
          numberPadding: 2,
          skipExisting: false,
          serializedQuantities: {},
        },
        store
      )
    ).rejects.toThrow(/F302-MC1/);
    expect(createdLocations).toHaveLength(0);

    const resSkip = await batchCreateRooms(
      userToaF,
      {
        parentId: "tang_3",
        templateId: "tpl_class",
        codePrefix: "F3.",
        startNumber: 1,
        endNumber: 3,
        numberPadding: 2,
        skipExisting: true,
        serializedQuantities: {},
      },
      store
    );
    expect(resSkip.createdCount).toBe(2);
    expect(resSkip.skippedCodes).toEqual(["F3.02 (trùng mã tài sản)"]);
    expect(createdLocations.map((l) => l.code)).toEqual(["F3.01", "F3.03"]);
  });

  it("một phòng trùng giữa lô khiến cả lô rollback (không còn phòng nào được tạo)", async () => {
    const { store, createdLocations } = createBatchRoomsMemoryStore(["tang_3"]);

    await batchCreateRooms(
      userToaF,
      {
        parentId: "tang_3",
        templateId: "tpl_class",
        codePrefix: "F3.",
        startNumber: 5,
        endNumber: 5,
        numberPadding: 2,
        skipExisting: false,
        serializedQuantities: {},
      },
      store
    );
    expect(createdLocations).toHaveLength(1);

    await expect(
      batchCreateRooms(
        userToaF,
        {
          parentId: "tang_3",
          templateId: "tpl_class",
          codePrefix: "F3.",
          startNumber: 1,
          endNumber: 10,
          numberPadding: 2,
          skipExisting: false,
          serializedQuantities: {},
        },
        store
      )
    ).rejects.toThrow(/F3.05/);

    expect(createdLocations).toHaveLength(1);
  });

  it("người chỉ có phạm vi Tòa F không sinh được phòng dưới KTX-A", async () => {
    const { store } = createBatchRoomsMemoryStore(["tang_3"]);

    await expect(
      batchCreateRooms(
        userToaF,
        {
          parentId: "ktx_a",
          templateId: "tpl_class",
          codePrefix: "A",
          startNumber: 1,
          endNumber: 5,
          numberPadding: 2,
          skipExisting: false,
          serializedQuantities: {},
        },
        store
      )
    ).rejects.toThrow(/không có quyền/);
  });

  it("vượt giới hạn 200 phòng bị từ chối bởi schema", () => {
    const parsed = batchCreateRoomsSchema.safeParse({
      parentId: "tang_3",
      templateId: "tpl_class",
      codePrefix: "F3.",
      startNumber: 1,
      endNumber: MAX_BATCH_ROOMS + 1,
      numberPadding: 2,
    });
    expect(parsed.success).toBe(false);
  });
});
