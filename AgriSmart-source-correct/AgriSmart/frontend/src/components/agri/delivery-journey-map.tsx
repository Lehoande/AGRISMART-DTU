"use client";

import { useState } from "react";
import { MapPin, Store } from "lucide-react";

export type DeliveryOrigin = { id: number; name: string; address: string };

export function DeliveryJourneyMap({ address, origins = [] }: { address: string; origins?: DeliveryOrigin[] }) {
  const [selectedId, setSelectedId] = useState<number>();
  const origin = origins.find(item => item.id === selectedId) ?? origins[0];
  const destination = `${address.trim()}, Việt Nam`;
  const start = origin ? `${origin.address.trim()}, Việt Nam` : "";
  const preview = new URLSearchParams(start ? { saddr: start, daddr: destination } : { q: destination });
  preview.set("output", "embed");
  const external = new URLSearchParams(start
    ? { api: "1", origin: start, destination, travelmode: "driving" }
    : { api: "1", query: destination });

  return <section className="space-y-4 rounded-2xl border border-green-100 bg-white p-4 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-lg font-bold text-green-950">Bản đồ hành trình</h2>
        <p className="text-sm text-stone-600">{origin ? "Tuyến dự kiến từ gian hàng đến điểm nhận" : "Điểm nhận hàng · Chưa có địa chỉ gửi"}</p>
      </div>
      <a className="text-sm font-semibold text-green-800 underline underline-offset-4" href={`https://www.google.com/maps/${start ? "dir" : "search"}/?${external}`} target="_blank" rel="noreferrer">Mở Google Maps</a>
    </div>
    {origins.length > 1 && <label className="block text-sm font-semibold">Gian hàng gửi
      <select className="mt-1 block w-full rounded-lg border bg-white p-2" value={origin?.id} onChange={event => setSelectedId(Number(event.target.value))}>
        {origins.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>}
    <div className="space-y-2 rounded-xl bg-green-50 p-3 text-sm text-green-950">
      {origin && <div className="flex gap-2"><Store className="size-4 shrink-0" aria-hidden="true"/><span><b>Điểm gửi</b> · {origin.name} · {origin.address}</span></div>}
      <div className="flex gap-2"><MapPin className="size-4 shrink-0" aria-hidden="true"/><span><b>Điểm nhận</b> · {address}</span></div>
    </div>
    <iframe title={origin ? "Tuyến giao dự kiến" : "Bản đồ điểm nhận"} className="h-72 w-full rounded-xl border bg-green-50" src={`https://www.google.com/maps?${preview}`} loading="lazy" referrerPolicy="no-referrer" />
  </section>;
}
