import { NextResponse } from "next/server";
import { getServerSessionUser } from "@/modules/auth/session";
import { IMPORT_BATCH_TYPES, type ImportBatchTypeValue } from "@/modules/imports/schema";
import { createImportPreview, ImportServiceError } from "@/modules/imports/service";

export async function POST(request: Request) {
  try {
    const user = await getServerSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const formData = await request.formData();
    const type = String(formData.get("type") ?? "");
    if (!IMPORT_BATCH_TYPES.includes(type as ImportBatchTypeValue)) {
      return NextResponse.json(
        { error: "Loại import không hợp lệ." },
        { status: 400 }
      );
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Vui lòng chọn tệp Excel hoặc CSV." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await createImportPreview({
      user,
      type: type as ImportBatchTypeValue,
      filename: file.name,
      buffer,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof ImportServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    console.error("[api/imports/parse] unexpected error:", error);
    return NextResponse.json(
      { error: "Không thể đọc tệp import." },
      { status: 500 }
    );
  }
}
