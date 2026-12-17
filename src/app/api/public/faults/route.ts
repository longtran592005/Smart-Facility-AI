import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { hashWithSalt } from "@/lib/rate-limit";
import { getServerSessionUser } from "@/modules/auth/session";
import {
  MaintenanceServiceError,
  submitFaultReport,
} from "@/modules/maintenance/service";

const DEVICE_COOKIE_NAME = "sf_device_id";

export async function POST(request: Request) {
  try {
    const [headersList, cookieStore, user] = await Promise.all([
      headers(),
      cookies(),
      getServerSessionUser(),
    ]);

    let rawDeviceId = cookieStore.get(DEVICE_COOKIE_NAME)?.value;
    let shouldSetDeviceCookie = false;
    if (!rawDeviceId || rawDeviceId.length < 16) {
      rawDeviceId = crypto.randomUUID();
      shouldSetDeviceCookie = true;
    }

    const deviceHash = hashWithSalt("dev", rawDeviceId);
    const body = await request.json();

    const result = await submitFaultReport(body, {
      user,
      deviceHash,
      headersList,
    });

    const response = NextResponse.json(result, { status: 201 });
    if (shouldSetDeviceCookie) {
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
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Dữ liệu báo hỏng không hợp lệ." },
        { status: 400 }
      );
    }
    if (error instanceof MaintenanceServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    console.error("[api/public/faults] unexpected error:", error);
    return NextResponse.json(
      { error: "Không thể gửi báo cáo sự cố lúc này. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}
