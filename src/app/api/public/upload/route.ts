import crypto from "node:crypto";
import { put } from "@vercel/blob";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  checkPublicFaultRateLimits,
  getRateLimitConfig,
  hashWithSalt,
} from "@/lib/rate-limit";
import { ALLOWED_ATTACHMENT_MIME_TYPES } from "@/modules/maintenance/schema";

const MAX_UPLOAD_BYTES = 262_144; // 256 KB
const DEVICE_COOKIE_NAME = "sf_device_id";

function getExtensionForMime(mime: string): string {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return "bin";
  }
}

export async function POST(request: Request) {
  try {
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return NextResponse.json(
        {
          error:
            "Chức năng tải ảnh chưa được cấu hình (thiếu BLOB_READ_WRITE_TOKEN).",
        },
        { status: 503 }
      );
    }

    const [headersList, cookieStore] = await Promise.all([headers(), cookies()]);
    const rawDeviceId = cookieStore.get(DEVICE_COOKIE_NAME)?.value ?? "anon";
    const deviceHash = hashWithSalt("dev", rawDeviceId);

    const config = await getRateLimitConfig();
    const rateCheck = await checkPublicFaultRateLimits({
      headersList,
      deviceHash,
      targetKey: "upload",
      config,
    });

    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: rateCheck.reason ?? "Tải ảnh quá nhanh, vui lòng thử lại sau." },
        { status: 429 }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Thiếu tệp ảnh tải lên." },
        { status: 400 }
      );
    }

    if (
      !ALLOWED_ATTACHMENT_MIME_TYPES.includes(
        file.type as (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number]
      )
    ) {
      return NextResponse.json(
        { error: "Chỉ chấp nhận ảnh JPEG, PNG hoặc WebP." },
        { status: 400 }
      );
    }

    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "Kích thước ảnh sau nén tối đa 256KB." },
        { status: 400 }
      );
    }

    const ext = getExtensionForMime(file.type);
    const pathname = `faults/${crypto.randomUUID()}.${ext}`;
    const blob = await put(pathname, file, {
      access: "public",
      contentType: file.type,
    });

    return NextResponse.json(
      {
        blobUrl: blob.url,
        sizeBytes: file.size,
        contentType: file.type,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[api/public/upload] unexpected error:", error);
    return NextResponse.json(
      { error: "Không thể tải ảnh lên lúc này." },
      { status: 500 }
    );
  }
}
