import { describe, expect, it } from "vitest";
import type { AuthUserContext } from "@/modules/auth/service";
import { batchCreateAssets, type BatchAssetsStore } from "../batch-service";
import { batchCreateAssetsSchema, MAX_BATCH_ASSETS } from "../schema";

function createBatchAssetsMemoryStore(allowedLocationIds: string[]) {
  const createdAssets: Array<{ assetCode: string; name: string; locationId: string }> = [];

  const store: BatchAssetsStore = {
    async runInTransaction(fn) {
      const txAssets = createdAssets.map((x) => ({ ...x }));
      const res = await fn({
        async acquireOrgLock() {},
        async checkCanManageAsset(_user, locationId) {
          return allowedLocationIds.includes(locationId);
        },
        async findLocation(_orgId, locationId) {
          return locationId === "f209" || locationId === "ktx_a_101" ? { id: locationId } : null;
        },
        async findCategory() {
          return { id: "cat_pc", trackingMode: "SERIALIZED" };
        },
        async hasActiveAssetStatus() {
          return true;
        },
        async findExistingAssetCodes(_orgId, codes) {
          return txAssets.filter((a) => codes.includes(a.assetCode)).map((a) => a.assetCode);
        },
        async insertAssetsInBatches(rows) {
          for (const r of rows) {
            txAssets.push({ assetCode: r.assetCode, name: r.name, locationId: r.locationId });
          }
        },
        async createBatchMovement() {},
        async writeAudit() {},
      });
      createdAssets.splice(0, createdAssets.length, ...txAssets);
      return res;
    },
  };

  return { store, createdAssets };
}

describe("Sinh dải tài sản định danh (batchCreateAssets)", () => {
  const userToaF: AuthUserContext = { id: "user_f", organizationId: "org_tb", isActive: true };

  it("sinh dải F209-M1..F209-M120: đúng 120 tài sản, mã đúng; sinh lại bị từ chối", async () => {
    const { store, createdAssets } = createBatchAssetsMemoryStore(["f209"]);

    const res = await batchCreateAssets(
      userToaF,
      {
        locationId: "f209",
        categoryId: "cat_pc",
        codePrefix: "F209-M",
        startNumber: 1,
        endNumber: 120,
        numberPadding: 1,
        namePrefix: "Máy tính",
        status: "ACTIVE",
        skipExisting: false,
        attributesJson: {},
      },
      store
    );

    expect(res.createdCount).toBe(120);
    expect(createdAssets).toHaveLength(120);
    expect(createdAssets[0].assetCode).toBe("F209-M1");
    expect(createdAssets[119].assetCode).toBe("F209-M120");

    await expect(
      batchCreateAssets(
        userToaF,
        {
          locationId: "f209",
          categoryId: "cat_pc",
          codePrefix: "F209-M",
          startNumber: 1,
          endNumber: 120,
          numberPadding: 1,
          namePrefix: "Máy tính",
          status: "ACTIVE",
          skipExisting: false,
          attributesJson: {},
        },
        store
      )
    ).rejects.toThrow(/trùng/);
  });

  it("skipExisting = true bỏ qua mã đã có và chỉ chèn mã mới", async () => {
    const { store, createdAssets } = createBatchAssetsMemoryStore(["f209"]);

    await batchCreateAssets(
      userToaF,
      {
        locationId: "f209",
        categoryId: "cat_pc",
        codePrefix: "F209-M",
        startNumber: 1,
        endNumber: 2,
        numberPadding: 1,
        namePrefix: "Máy tính",
        status: "ACTIVE",
        skipExisting: false,
        attributesJson: {},
      },
      store
    );

    const res = await batchCreateAssets(
      userToaF,
      {
        locationId: "f209",
        categoryId: "cat_pc",
        codePrefix: "F209-M",
        startNumber: 1,
        endNumber: 4,
        numberPadding: 1,
        namePrefix: "Máy tính",
        status: "ACTIVE",
        skipExisting: true,
        attributesJson: {},
      },
      store
    );

    expect(res.createdCount).toBe(2);
    expect(res.skippedCodes).toEqual(["F209-M1", "F209-M2"]);
    expect(createdAssets).toHaveLength(4);
  });

  it("người chỉ có phạm vi Tòa F không sinh được tài sản dưới KTX-A", async () => {
    const { store } = createBatchAssetsMemoryStore(["f209"]);

    await expect(
      batchCreateAssets(
        userToaF,
        {
          locationId: "ktx_a_101",
          categoryId: "cat_pc",
          codePrefix: "KTX-M",
          startNumber: 1,
          endNumber: 10,
          numberPadding: 1,
          namePrefix: "Máy tính",
          status: "ACTIVE",
          skipExisting: false,
          attributesJson: {},
        },
        store
      )
    ).rejects.toThrow(/không có quyền/);
  });

  it("vượt giới hạn 500 mã bị từ chối bởi schema", () => {
    const parsed = batchCreateAssetsSchema.safeParse({
      locationId: "f209",
      categoryId: "cat_pc",
      codePrefix: "F209-M",
      startNumber: 1,
      endNumber: MAX_BATCH_ASSETS + 1,
      namePrefix: "Máy tính",
      status: "ACTIVE",
    });
    expect(parsed.success).toBe(false);
  });
});
