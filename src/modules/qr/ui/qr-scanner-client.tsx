"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import jsQR from "jsqr";
import { Camera, Keyboard, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

function extractTokenFromScan(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^[0-9A-Za-z]{16,64}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const match = url.pathname.match(/\/q\/([0-9A-Za-z]{16,64})$/);
    if (match) return match[1];
  } catch {
    const match = trimmed.match(/\/q\/([0-9A-Za-z]{16,64})/);
    if (match) return match[1];
  }
  return null;
}

export function QrScannerClient() {
  const t = useTranslations("scan");
  const router = useRouter();

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(true);

  useEffect(() => {
    if (!scanning) return;

    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(t("cameraUnsupported"));
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (!active || !videoRef.current) return;

        videoRef.current.srcObject = stream;
        await videoRef.current.play();

        const tick = () => {
          if (!active || !videoRef.current || !canvasRef.current) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;

          if (video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const decoded = jsQR(imageData.data, imageData.width, imageData.height);
              if (decoded?.data) {
                const token = extractTokenFromScan(decoded.data);
                if (token) {
                  setScanning(false);
                  router.push(`/q/${token}`);
                  return;
                }
              }
            }
          }
          rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
      } catch {
        if (active) {
          setCameraError(t("cameraDenied"));
        }
      }
    }

    startCamera();

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [scanning, router, t]);

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    setManualError(null);
    const token = extractTokenFromScan(manualInput);
    if (!token) {
      setManualError(t("invalidToken"));
      return;
    }
    router.push(`/q/${token}`);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <QrCode className="h-5 w-5 text-primary" />
            {t("title")}
          </CardTitle>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="overflow-hidden rounded-lg border border-border bg-black">
            {cameraError ? (
              <div className="flex h-56 flex-col items-center justify-center gap-2 p-4 text-center text-xs text-white/80">
                <Camera className="h-6 w-6" />
                <p>{cameraError}</p>
              </div>
            ) : (
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-64 w-full object-cover"
              />
            )}
            <canvas ref={canvasRef} className="hidden" />
          </div>

          <form onSubmit={handleManualSubmit} className="space-y-2 border-t border-border pt-3">
            <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Keyboard className="h-3.5 w-3.5" />
              {t("manualLabel")}
            </label>
            {manualError ? <p className="text-xs text-destructive">{manualError}</p> : null}
            <div className="flex gap-2">
              <input
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder={t("manualPlaceholder")}
                className="h-9 flex-1 rounded-md border border-input bg-background px-3 text-sm"
              />
              <Button type="submit" size="sm">
                {t("openButton")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
