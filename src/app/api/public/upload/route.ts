import crypto from "node:crypto";
import { put } from "@vercel/blob";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  buildIpRateLimitKey,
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
    let rawDeviceId = cookieStore.get(DEVICE_COOKIE_NAME)?.value;
    let shouldSetCookie = false;
    if (!rawDeviceId || rawDeviceId.length < 16) {
      rawDeviceId = crypto.randomUUID();
      shouldSetCookie = true;
    }

    const deviceHash = hashWithSalt("dev", rawDeviceId);
    const ipKeyInfo = buildIpRateLimitKey(headersList);
    const ipHash = ipKeyInfo.isFallback ? null : ipKeyInfo.key;

    const formData = await request.formData();
    const locationId = formData.get("locationId");
    if (typeof locationId !== "string" || !locationId.trim()) {
      return NextResponse.json(
        { error: "Thiếu mã phòng/vị trí cho tệp ảnh." },
        { status: 400 }
      );
    }

    const location = await prisma.location.findUnique({
      where: { id: locationId.trim() },
      select: { id: true, organizationId: true },
    });
    if (!location) {
      return NextResponse.json(
        { error: "Không tìm thấy phòng/vị trí." },
        { status: 404 }
      );
    }

    const config = await getRateLimitConfig(location.organizationId);
    const rateCheck = await checkPublicFaultRateLimits({
      headersList,
      deviceHash,
      targetKey: `upload:${location.id}`,
      config,
    });

    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: rateCheck.reason ?? "Tải ảnh quá nhanh, vui lòng thử lại sau." },
        { status: 429 }
      );
    }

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
    const pathname = `${location.organizationId}/faults/${crypto.randomUUID()}.${ext}`;
    const blob = await put(pathname, file, {
      access: "public",
      contentType: file.type,
    });

    const uploadRecord = await prisma.blobUpload.create({
      data: {
        organizationId: location.organizationId,
        blobUrl: blob.url,
        pathname: blob.pathname,
        sizeBytes: file.size,
        contentType: file.type,
        deviceHash,
        ipHash,
      },
      select: {
        id: true,
        blobUrl: true,
        sizeBytes: true,
        contentType: true,
      },
    });

    const response = NextResponse.json(uploadRecord, { status: 201 });
    if (shouldSetCookie) {
      response.cookies.set(DEVICE_COOKIE_NAME, rawDeviceId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    }
    return response;
  } catch (error) {
    console.error("[api/public/upload] unexpected error:", error);
    return NextResponse.json(
      { error: "Không thể tải ảnh lên lúc này." },
      { status: 500 }
    );
  }
}
