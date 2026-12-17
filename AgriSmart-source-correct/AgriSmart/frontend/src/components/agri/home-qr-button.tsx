"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function HomeQrButton() {
  const [open, setOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [homeUrl, setHomeUrl] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const url = new URL("/", window.location.origin);
    url.searchParams.set("view", "buyer");
    setHomeUrl(url.toString());
    setError("");
    void QRCode.toDataURL(url.toString(), {
      width: 720,
      margin: 3,
      errorCorrectionLevel: "H",
      color: { dark: "#14532d", light: "#ffffff" },
    }).then(setQrDataUrl).catch(() => setError("Không tạo được mã QR. Vui lòng thử lại."));
  }, [open]);

  return <>
    <Button size="lg" variant="outline" onClick={() => { setQrDataUrl(""); setOpen(true); }}
      className="border-white/30 bg-white/10 font-semibold text-white backdrop-blur hover:bg-white/20 hover:text-white">
      <QrCode className="mr-2 size-4" />Mã QR trang chủ
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm text-center">
        <DialogTitle>Mã QR trang chủ AgriSmart</DialogTitle>
        <DialogDescription>Quét mã để xem trang chủ và các sản phẩm AgriSmart.</DialogDescription>
        {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : qrDataUrl ?
          <img src={qrDataUrl} alt="Mã QR mở trang chủ AgriSmart" className="mx-auto size-72 rounded-xl border border-stone-200 bg-white p-2" /> :
          <div className="mx-auto grid size-72 place-items-center rounded-xl border border-stone-200 text-sm text-stone-500">Đang tạo mã QR…</div>}
        <p className="break-all text-xs text-stone-500">{homeUrl}</p>
        <p className="text-xs text-amber-800">Khi trình chiếu bằng mạng nội bộ, hãy mở AgriSmart trên máy tính bằng địa chỉ Wi‑Fi của máy, rồi tạo lại mã. Điện thoại cần dùng cùng Wi‑Fi.</p>
        {qrDataUrl && <a href={qrDataUrl} download="AgriSmart-QR-trang-chu.png"
          className="inline-flex h-10 items-center justify-center rounded-md bg-green-700 px-4 text-sm font-semibold text-white hover:bg-green-800">Tải mã QR PNG</a>}
      </DialogContent>
    </Dialog>
  </>;
}
