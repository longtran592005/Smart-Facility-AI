import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runDailyCleanup } from "@/lib/cron-cleanup";

export const dynamic = "force-dynamic";

export function verifyCronSecret(authHeader: string | null): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !authHeader) return false;
  const expected = `Bearer ${secret}`;
  if (authHeader.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(authHeader), Buffer.from(expected));
}

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!verifyCronSecret(authHeader)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const summary = await runDailyCleanup();
  return NextResponse.json({ ok: true, summary });
}
