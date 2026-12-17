"use server";

/**
 * Server Actions cho phân hệ xác thực & phân quyền (triển khai ở Bước 3).
 */
export async function getAuthModuleStatus() {
  return { ready: true };
}
