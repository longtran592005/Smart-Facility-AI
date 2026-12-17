import { NextResponse } from "next/server";
import { getServerSessionUser } from "@/modules/auth/session";
import { exportKindSchema } from "@/modules/imports/schema";
import { exportScopedCsv, ImportServiceError } from "@/modules/imports/service";

export async function GET(request: Request) {
  try {
    const user = await getServerSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const parsed = exportKindSchema.safeParse(searchParams.get("kind"));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Loại dữ liệu xuất không hợp lệ." },
        { status: 400 }
      );
    }

    const { filename, csv } = await exportScopedCsv(user, parsed.data);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    if (error instanceof ImportServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Không thể xuất dữ liệu lúc này." },
      { status: 500 }
    );
  }
}
