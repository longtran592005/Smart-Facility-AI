"use client";

import { useEffect, useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  listNotificationsAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/modules/notifications/actions";

interface NotificationRow {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  count: number;
  readAt: string | null;
  updatedAt: string;
}

export function NotificationBell() {
  const t = useTranslations("notifications");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  async function refresh(page = 1) {
    setLoading(true);
    try {
      const res = await listNotificationsAction(page);
      setItems(res.items);
      setUnreadCount(res.unreadCount);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void listNotificationsAction(1).then((res) => {
      if (!active) return;
      setItems(res.items);
      setUnreadCount(res.unreadCount);
    });
    return () => {
      active = false;
    };
  }, []);

  function formatTitle(n: NotificationRow): string {
    const p = n.payload;
    switch (n.type) {
      case "FAULT_NEW":
        return t("types.FAULT_NEW", {
          locationCode: String(p.locationCode ?? ""),
          count: n.count,
        });
      case "FAULT_CORROBORATED":
        return t("types.FAULT_CORROBORATED", {
          locationCode: String(p.locationCode ?? ""),
        });
      case "ROOM_THRESHOLD":
        return t("types.ROOM_THRESHOLD", {
          locationCode: String(p.locationCode ?? ""),
          available: Number(p.availableCount ?? 0),
        });
      case "INVENTORY_SUBMITTED":
        return t("types.INVENTORY_SUBMITTED", {
          locationCode: String(p.locationCode ?? ""),
        });
      case "TICKET_ASSIGNED":
        return t("types.TICKET_ASSIGNED", {
          code: String(p.ticketCode ?? ""),
        });
      case "TICKET_STATUS":
        return t("types.TICKET_STATUS", {
          code: String(p.ticketCode ?? ""),
          status: String(p.ticketStatus ?? ""),
        });
      case "ALLOCATION_REQUEST_NEW":
        return t("types.ALLOCATION_REQUEST_NEW");
      case "ALLOCATION_REQUEST_DECIDED":
        return t("types.ALLOCATION_REQUEST_DECIDED");
      default:
        return n.type;
    }
  }

  async function handleMarkRead(id: string) {
    await markNotificationReadAction(id);
    await refresh(1);
  }

  async function handleMarkAllRead() {
    await markAllNotificationsReadAction();
    await refresh(1);
  }

  return (
    <div className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t("title")}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void refresh(1);
        }}
        className="relative h-8 w-8"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </Button>

      {open ? (
        <div className="absolute right-0 top-10 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-card p-3 shadow-lg">
          <div className="mb-2 flex items-center justify-between border-b border-border pb-2">
            <span className="text-xs font-semibold">
              {t("title")} ({t("unreadCount", { count: unreadCount })})
            </span>
            {unreadCount > 0 ? (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                <CheckCheck className="h-3 w-3" />
                {t("markAllRead")}
              </button>
            ) : null}
          </div>

          <div className="max-h-80 space-y-2 overflow-y-auto">
            {loading && items.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">...</p>
            ) : items.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                {t("empty")}
              </p>
            ) : (
              items.map((n) => (
                <div
                  key={n.id}
                  className={`rounded-md border p-2 text-xs ${
                    n.readAt
                      ? "border-border bg-background text-muted-foreground"
                      : "border-primary/30 bg-primary/5 text-foreground"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium leading-snug">{formatTitle(n)}</p>
                    {!n.readAt ? (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(n.id)}
                        className="shrink-0 text-[10px] text-primary hover:underline"
                      >
                        {t("markRead")}
                      </button>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[10px] opacity-75">
                    {new Date(n.updatedAt).toLocaleString("vi-VN")}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
