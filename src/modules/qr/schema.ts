import { z } from "zod";

export const rotateTokenSchema = z.object({
  targetType: z.enum(["ASSET", "LOCATION"]),
  targetId: z.string().trim().min(1, "Thiếu mã đối tượng"),
});

export type RotateTokenInput = z.infer<typeof rotateTokenSchema>;
