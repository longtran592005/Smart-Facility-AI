import { getRequestConfig } from "next-intl/server";

// Mặc định tiếng Việt cho toàn hệ thống; sẵn sàng mở rộng đa ngôn ngữ sau này
export default getRequestConfig(async () => {
  const locale = "vi";

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
