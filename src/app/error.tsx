"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5" />
            <CardTitle>Không thể tải trang</CardTitle>
          </div>
          <CardDescription>
            Đã xảy ra lỗi hệ thống hoặc thiếu cấu hình môi trường.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="rounded-md border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
            {error.message || "Lỗi không xác định"}
          </p>
          <Button onClick={reset} className="w-full">
            Thử lại
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
