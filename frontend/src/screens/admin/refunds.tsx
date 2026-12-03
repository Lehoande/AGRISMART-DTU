"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { getAdminRefunds, queueAdminSepayRefund, recordAdminRefund, type AdminRefund } from "@/lib/api-client";

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 2 });

export function AdminRefunds() {
  const [records, setRecords] = useState<AdminRefund[]>([]);
  const [reference, setReference] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState("");

  async function load() {
    setBusy(true);
    setError("");
    try {
      setRecords(await getAdminRefunds());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được danh sách hoàn tiền.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function save(record: AdminRefund, automatic = false) {
    if (locked.current || record.amount == null) return;
    const amount = Number(record.amount);
    const message = automatic
      ? `Gửi lệnh hoàn ${money.format(amount)} qua SePay (${record.automatic_environment}) về giao dịch thanh toán gốc?`
      : `Xác nhận khoản ${money.format(amount)} đã được chuyển cho người mua?`;
    if (amount > 0 && !window.confirm(message)) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      if (automatic) await queueAdminSepayRefund(record.id, amount);
      else await recordAdminRefund(record.id, amount, reference.trim());
      setEditing(null);
      setReference("");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không ghi nhận được khoản hoàn.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return <section className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="font-semibold">Hoàn tiền sau khi nhận hàng trả</h2>
        <p className="text-sm text-stone-600">Số tiền tính trên toàn bộ dòng hàng, sau giảm giá và điểm đã dùng. Có thể hoàn qua SePay nếu đơn đủ điều kiện. Khi xử lý thủ công, hãy chuyển tiền trước rồi nhập mã giao dịch.</p>
      </div>
      <Button type="button" variant="outline" disabled={busy} onClick={() => void load()}>Tải lại</Button>
    </header>
    {!!error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {!busy && !error && !records.length && <p className="text-sm text-stone-500">Chưa có yêu cầu đủ điều kiện hoàn tiền.</p>}
    {records.map(record => <article key={record.id} className="space-y-3 rounded-xl border bg-white p-4">
      <h3 className="font-semibold">Đơn #{record.order_id} · {record.product_name || "Sản phẩm"} · Yêu cầu #{record.id}</h3>
      <p className="text-sm text-stone-600">Người mua · {record.buyer_name}</p>
      {record.duplicate ? <p className="text-sm">Dòng hàng đã được ghi nhận từ yêu cầu khác.</p> : <>
        {!!record.recorded_at ? <p className="text-sm text-green-800">Đã xử lý · {money.format(Number(record.amount))}{record.transfer_reference ? ` · ${record.transfer_reference}` : ""}</p>
        : record.amount == null ? <p className="text-sm text-red-700">Cần kiểm tra dữ liệu đơn trước khi chuyển tiền.</p> : <>
          <p className="text-sm">Tiền hoàn · <strong>{money.format(Number(record.amount))}</strong></p>
          {record.last_error && <p className="text-sm text-stone-600">SePay · {record.last_error}</p>}
          {["queued", "pending"].includes(record.automatic_status ?? "") ? (
            <p className="text-sm text-green-800">Đang đối soát SePay{record.provider_refund_id ? ` · ${record.provider_refund_id}` : ""}.</p>
          ) : editing === record.id ? <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
            event.preventDefault();
            void save(record);
          }}>
            {Number(record.amount) > 0 && <label className="text-sm">Mã giao dịch đã chuyển
              <input required minLength={4} maxLength={100} disabled={busy} value={reference}
                onChange={event => setReference(event.target.value)} className="mt-1 block rounded-md border px-3 py-2" />
            </label>}
            <Button type="submit" disabled={busy}>{Number(record.amount) > 0 ? "Ghi nhận đã chuyển tiền" : "Xác nhận xử lý"}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setEditing(null)}>Đóng</Button>
          </form> : <div className="flex flex-wrap gap-2">
            {record.automatic_available && !record.automatic_status && <Button type="button" disabled={busy} onClick={() => void save(record, true)}>
              Hoàn qua SePay{record.automatic_environment === "sandbox" ? " (thử nghiệm)" : ""}
            </Button>}
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setReference(""); setEditing(record.id); }}>Ghi nhận khoản hoàn thủ công</Button>
          </div>}
        </>}
      </>}
    </article>)}
  </section>;
}
