const REQUIRED_RUNTIME_ENV_VARS = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "RATE_LIMIT_SALT",
] as const;

export interface EnvCheckResult {
  ok: boolean;
  missing: string[];
}

/**
 * Kiểm tra các biến môi trường bắt buộc khi chạy ứng dụng.
 * Tuyệt đối không ghi hoặc trả về giá trị bí mật, chỉ trả về tên biến còn thiếu.
 */
export function checkRequiredRuntimeEnv(): EnvCheckResult {
  const missing = REQUIRED_RUNTIME_ENV_VARS.filter((key) => {
    const value = process.env[key];
    return !value || value.trim().length === 0;
  });

  return {
    ok: missing.length === 0,
    missing: [...missing],
  };
}
