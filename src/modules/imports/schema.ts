import { z } from "zod";

export const IMPORT_BATCH_TYPES = ["TIMETABLE", "ASSETS"] as const;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_IMPORT_ROWS = 3000;

export const applyImportBatchSchema = z.object({
  batchId: z.string().trim().min(1, "Thiếu mã lô import"),
  skipConflicts: z.boolean().optional().default(false),
  duplicateAssetPolicy: z
    .enum(["SKIP", "UPDATE"])
    .optional()
    .default("SKIP"),
  overwriteAttributes: z.boolean().optional().default(false),
  resolutions: z
    .record(
      z.string(),
      z.object({
        locationId: z.string().optional(),
        categoryId: z.string().optional(),
      })
    )
    .optional()
    .default({}),
});

export const exportKindSchema = z.enum([
  "ASSETS",
  "FAULTS",
  "TICKETS",
  "ALLOCATIONS",
]);

export type ImportBatchTypeValue = (typeof IMPORT_BATCH_TYPES)[number];
export type ApplyImportBatchInput = z.infer<typeof applyImportBatchSchema>;
export type ExportKindValue = z.infer<typeof exportKindSchema>;
