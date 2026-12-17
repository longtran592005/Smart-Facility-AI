/**
 * Chuẩn hóa đường dẫn cây vị trí (materialized path) luôn có "/" ở đầu và cuối.
 */
export function buildLocationPath(parentPath: string | null, nodeId: string): string {
  const cleanId = nodeId.replace(/^\/+|\/+$/g, "");
  if (!parentPath) {
    return `/${cleanId}/`;
  }
  const normalizedParent = parentPath.endsWith("/") ? parentPath : `${parentPath}/`;
  return `${normalizedParent}${cleanId}/`;
}
