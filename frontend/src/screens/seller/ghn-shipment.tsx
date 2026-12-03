"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/lib/agri-data";
import { createSellerGhn, getGhnPickupShifts, previewSellerGhn, type GhnWebQuote, type SellerWebOrder } from "@/lib/api-client";

const fields = [
  ["province", "Tỉnh/thành theo GHN", 0], ["district", "Quận/huyện (nếu dùng địa chỉ cũ)", 0],
  ["ward", "Phường/xã theo GHN", 0], ["weight", "Khối lượng (g)", 19999],
  ["length", "Dài (cm)", 200], ["width", "Rộng (cm)", 200], ["height", "Cao (cm)", 200],
] as const;

export function GhnWebShipment({ order, onCreated, onClose }: { order: SellerWebOrder; onCreated: () => Promise<void>; onClose: () => void }) {
  const [draft, setDraft] = useState({ province: order.shipping_province ?? "", district: order.shipping_district ?? "",
    ward: order.shipping_ward ?? "", weight: "", length: "", width: "", height: "" });
  const [shift, setShift] = useState("");
  const [shifts, setShifts] = useState<Awaited<ReturnType<typeof getGhnPickupShifts>>>([]);
  const [quote, setQuote] = useState<GhnWebQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shiftError, setShiftError] = useState("");
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    void getGhnPickupShifts().then(rows => { if (active) setShifts(rows); }).catch(() => {
      if (active) setShiftError("Chưa tải được danh sách ca. Có thể dùng ca sớm nhất do GHN chọn.");
    });
    return () => { active = false; };
  }, []);

  async function submit(create: boolean) {
    if (lock.current || (create && !quote)) return;
    if (create && quote && !window.confirm(`Tạo vận đơn GHN với phí dự kiến ${formatPrice(quote.fee)}?`)) return;
    const parcel = { ...draft, weight: Number(draft.weight), length: Number(draft.length),
      width: Number(draft.width), height: Number(draft.height), pick_shift: shift ? Number(shift) : null };
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (create && quote) {
        await createSellerGhn(order.id, parcel, quote.quoteToken);
        await onCreated();
      } else {
        setQuote(await previewSellerGhn(order.id, parcel));
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không xử lý được vận đơn GHN."); }
    finally { lock.current = false; setBusy(false); }
  }

  return <form className="space-y-3 border-t pt-3" onSubmit={event => { event.preventDefault(); void submit(false); }}>
    <h3 className="font-semibold">Tạo vận đơn GHN</h3>
    <p className="text-stone-600">Một kiện dưới 20 kg. Phí GHN do gian hàng thanh toán.</p>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {fields.map(([key, label, max]) => <label key={key} className="space-y-1"><span>{label}</span>
        <input className="block w-full rounded-lg border px-2 py-1.5" value={draft[key]}
          required={key !== "district"} type={max ? "number" : "text"} min={max ? 1 : undefined} max={max || undefined}
          maxLength={max ? undefined : 120} disabled={busy}
          onChange={event => { setDraft(current => ({ ...current, [key]: event.target.value })); setQuote(null); }} />
      </label>)}
      <label className="space-y-1"><span>Ca lấy hàng</span>
        <select className="block w-full rounded-lg border bg-white px-2 py-1.5" value={shift} disabled={busy}
          onChange={event => { setShift(event.target.value); setQuote(null); }}>
          <option value="">Ca sớm nhất do GHN chọn</option>
          {shifts.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
        </select>
      </label>
    </div>
    {!!shiftError && <p className="text-stone-600">{shiftError}</p>}
    {!!error && <p role="alert" className="text-red-700">{error}</p>}
    {!!quote && <div className="rounded-lg bg-green-50 p-3">
      <p>Phí dự kiến · <b>{formatPrice(quote.fee)}</b> · Thu hộ {formatPrice(quote.cod)}</p>
      {quote.eta && <p>Dự kiến giao · {new Date(quote.eta).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</p>}
      {quote.environment === "staging" && <p>Môi trường thử nghiệm GHN</p>}
    </div>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" size="sm" variant={quote ? "outline" : "default"} disabled={busy}>{quote ? "Xem trước lại" : "Xem trước phí GHN"}</Button>
      {!!quote && <Button type="button" size="sm" disabled={busy} onClick={() => void submit(true)}>Xác nhận tạo vận đơn</Button>}
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}>Đóng</Button>
    </div>
  </form>;
}
