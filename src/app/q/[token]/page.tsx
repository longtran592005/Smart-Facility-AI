import Link from "next/link";
import { headers } from "next/headers";
import { AlertCircle, ArrowRight, Building2, ClipboardCheck, Grid3X3, Monitor, QrCode } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { prisma } from "@/lib/db";
import { checkRequiredRuntimeEnv } from "@/lib/env";
import {
  buildIpRateLimitKey,
  checkRateLimit,
  getRateLimitConfig,
} from "@/lib/rate-limit";
import { can } from "@/modules/auth/service";
import { getServerSessionUser } from "@/modules/auth/session";
import { findOpenInventorySessionForLocation } from "@/modules/inventory/service";
import { getCurrentRoomUsage } from "@/modules/allocations/service";
import { listIssueTypes } from "@/modules/maintenance/service";
import { PublicFaultForm } from "@/modules/maintenance/ui/public-fault-form";
import { resolvePublicToken } from "@/modules/qr/service";

export const dynamic = "force-dynamic";

export default async function PublicQrPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const t = await getTranslations("publicQr");

  const envCheck = checkRequiredRuntimeEnv();
  if (!envCheck.ok) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="text-destructive">{t("configErrorTitle")}</CardTitle>
            <CardDescription>{envCheck.missing.join(", ")}</CardDescription>
          </CardHeader>
        </Card>
      </main>
    );
  }

  const headerList = await headers();
  const ipKeyInfo = buildIpRateLimitKey(headerList);
  const rlConfig = await getRateLimitConfig().catch(() => null);
  const qrLimit = ipKeyInfo.isFallback
    ? Math.max(10, Math.floor((rlConfig?.qrViewLimit ?? 60) / 3))
    : (rlConfig?.qrViewLimit ?? 60);
  const qrWindow = rlConfig?.qrViewWindowSeconds ?? 60;

  // Kiểm tra rate limit theo IP băm trước khi truy vấn tra token trong DB
  const rl = await checkRateLimit(`qr-view:${ipKeyInfo.key}`, qrLimit, qrWindow);
  if (!rl.allowed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <CardTitle>{t("rateLimitedTitle")}</CardTitle>
            <CardDescription>{t("rateLimitedDescription")}</CardDescription>
          </CardHeader>
        </Card>
      </main>
    );
  }

  const resolved = await resolvePublicToken(token);
  if (!resolved) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <QrCode className="h-5 w-5" />
            </div>
            <CardTitle>{t("notFoundTitle")}</CardTitle>
            <CardDescription>{t("notFoundDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center">
            <Link
              href="/scan"
              className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-card px-4 text-sm font-medium hover:bg-accent"
            >
              {t("scanAgain")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  // Nếu người dùng đã đăng nhập và có quyền quản lý thì hiển thị thêm liên kết tới trang quản trị
  const sessionUser = await getServerSessionUser().catch(() => null);
  let manageHref: string | null = null;
  let seatLayoutHref: string | null = null;
  let inventoryHref: string | null = null;
  let currentUsageText: string | null = null;
  const targetLocationId = resolved.kind === "ASSET" ? resolved.locationId : resolved.id;

  if (sessionUser && sessionUser.organizationId === resolved.organizationId) {
    if (resolved.kind === "ASSET") {
      const canAsset = await can(sessionUser, "asset.read", null);
      if (canAsset) {
        manageHref = `/assets?search=${encodeURIComponent(resolved.assetCode)}`;
      }
    } else {
      const canLoc = await can(sessionUser, "location.read", resolved.id);
      if (canLoc) {
        manageHref = "/locations";
      }
    }

    const [canLocRead, canReportHere, canPerformInv] = await Promise.all([
      can(sessionUser, "location.read", targetLocationId),
      can(sessionUser, "fault.report", targetLocationId),
      can(sessionUser, "inventory.perform", targetLocationId),
    ]);
    if ((canLocRead || canReportHere) && targetLocationId) {
      seatLayoutHref = `/rooms/${targetLocationId}/seats`;
    }
    if (canPerformInv && targetLocationId) {
      const openInv = await findOpenInventorySessionForLocation(
        resolved.organizationId,
        targetLocationId
      );
      if (openInv) {
        inventoryHref = `/inventory/${openInv.id}`;
      }
    }
    if (targetLocationId) {
      const usage = await getCurrentRoomUsage(resolved.organizationId, targetLocationId);
      if (usage) {
        currentUsageText = `${usage.party.name} (${usage.endsAt.toLocaleTimeString("vi-VN")})`;
      }
    }
  }

  const [issueTypes, roomAssets] = await Promise.all([
    listIssueTypes(resolved.organizationId),
    resolved.kind === "LOCATION"
      ? prisma.asset.findMany({
          where: {
            organizationId: resolved.organizationId,
            locationId: resolved.id,
          },
          orderBy: { assetCode: "asc" },
          take: 120,
          select: { id: true, assetCode: true, name: true, status: true },
        })
      : Promise.resolve([]),
  ]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-primary">
              {resolved.kind === "ASSET" ? (
                <Monitor className="h-5 w-5" />
              ) : (
                <Building2 className="h-5 w-5" />
              )}
              <span className="text-xs font-semibold uppercase tracking-wider">
                {resolved.kind === "ASSET" ? t("assetLabel") : t("locationLabel")}
              </span>
            </div>
            <Badge
              variant="outline"
              style={{ borderColor: resolved.statusColor, color: resolved.statusColor }}
            >
              {resolved.statusName}
            </Badge>
          </div>

          {resolved.kind === "ASSET" ? (
            <>
              <CardTitle className="font-mono text-2xl">{resolved.assetCode}</CardTitle>
              <CardDescription>
                {resolved.name} • {resolved.roomCode} ({resolved.roomName})
              </CardDescription>
            </>
          ) : (
            <>
              <CardTitle className="text-2xl">{resolved.name}</CardTitle>
              <CardDescription className="font-mono">{resolved.code}</CardDescription>
            </>
          )}
        </CardHeader>

        <CardContent className="space-y-4">
          {resolved.kind === "LOCATION" && resolved.categories.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">{t("selectCategoryHint")}</p>
              <div className="flex flex-wrap gap-1.5">
                {resolved.categories.map((cat) => (
                  <Badge key={cat.id} variant="secondary">
                    {cat.name}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          <div className="rounded-md border border-border bg-secondary/40 p-3 text-xs text-muted-foreground">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <p>{t("faultReportNotice")}</p>
            </div>
          </div>

          {currentUsageText ? (
            <div className="rounded-md border border-primary/30 bg-primary/5 p-2.5 text-xs font-medium text-primary">
              Đang được dùng bởi {currentUsageText}
            </div>
          ) : null}

          <PublicFaultForm
            kind={resolved.kind}
            locationId={targetLocationId}
            asset={
              resolved.kind === "ASSET"
                ? {
                    id: resolved.id,
                    assetCode: resolved.assetCode,
                    name: resolved.name,
                  }
                : undefined
            }
            categories={resolved.kind === "LOCATION" ? resolved.categories : []}
            roomAssets={roomAssets}
            issueTypes={issueTypes}
            isAuthenticated={Boolean(sessionUser)}
          />

          {inventoryHref ? (
            <Link
              href={inventoryHref}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-input bg-card px-4 text-sm font-medium hover:bg-accent"
            >
              <ClipboardCheck className="h-4 w-4" />
              {t("openInventoryFromQr")}
            </Link>
          ) : null}

          {seatLayoutHref ? (
            <Link
              href={seatLayoutHref}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-input bg-card px-4 text-sm font-medium hover:bg-accent"
            >
              <Grid3X3 className="h-4 w-4" />
              {t("openSeatLayout")}
            </Link>
          ) : null}

          {manageHref ? (
            <Link
              href={manageHref}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-input bg-card px-4 text-sm font-medium hover:bg-accent"
            >
              {t("openManagePage")}
              <ArrowRight className="h-4 w-4" />
            </Link>
          ) : null}
        </CardContent>
      </Card>
    </main>
  );
}
