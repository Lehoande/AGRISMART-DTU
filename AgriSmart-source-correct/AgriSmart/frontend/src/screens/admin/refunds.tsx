"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { getAdminRefunds, getCancelledOrderRefunds, getLatePaymentRefunds, linkManualBankPayment, queueAdminSepayRefund, recordAdminRefund,
  recordCancelledOrderRefund, recordLatePaymentRefund, type AdminRefund, type CancelledOrderRefund, type LatePaymentRefund } from "@/lib/api-client";

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 2 });
const exceptionLabels: Record<string, string> = { late_payment: "Chuyển đến muộn", already_paid: "Chuyển thêm sau khi đã thanh toán", amount_mismatch: "Chuyển sai số tiền", manual_review: "Đơn đã được xác nhận tiền thủ công" };

function CancelledOrderRefunds() {
  const [orders, setOrders] = useState<CancelledOrderRefund[]>([]);
  const [latePayments, setLatePayments] = useState<LatePaymentRefund[]>([]);
  const [reference, setReference] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  async function load() {
    setError("");
    try {
      const [cancelled, late] = await Promise.all([getCancelledOrderRefunds(), getLatePaymentRefunds()]);
      setOrders(cancelled);
      setLatePayments(late);
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không tải được đơn chờ hoàn tiền."); }
  }
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function record(order: CancelledOrderRefund | LatePaymentRefund) {
    const late = "incoming_reference" in order;
    const amount = late ? order.amount : order.total;
    const orderId = late ? order.order_id : order.id;
    if (lock.current || !reference.trim() || !window.confirm(`Xác nhận đã chuyển ${money.format(Number(amount))} cho đơn #${orderId}?`)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (late) await recordLatePaymentRefund(order.id, reference.trim());
      else await recordCancelledOrderRefund(order.id, reference.trim());
      setSelected(null);
      setReference("");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không ghi nhận được hoàn tiền.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function linkPayment(payment: LatePaymentRefund) {
    if (lock.current || !window.confirm(`Đã đối chiếu và xác nhận đây là khoản thanh toán gốc của đơn #${payment.order_id}?`)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try { await linkManualBankPayment(payment.id); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không thể liên kết thanh toán."); }
    finally { lock.current = false; setBusy(false); }
  }

  return <section className="space-y-3 rounded-xl border bg-white p-4">
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-semibold">Hoàn tiền đơn online đã hủy</h2>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void load()}>Tải lại</Button>
    </div>
    <p className="text-sm text-stone-600">Sau khi chuyển khoản với nội dung AGRISMART kèm mã đơn, nhập mã giao dịch để SePay xác minh tiền ra.</p>
    {!!error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!orders.length && !latePayments.length && !error && <p className="text-sm text-stone-600">Chưa có khoản hoàn tiền đơn hủy.</p>}
    {orders.map(order => <div key={order.id} className="space-y-2 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div>
          <strong>Đơn #{order.id} · {money.format(Number(order.total))}</strong>
          <p className="text-stone-600">{order.cancellation_reason || "Chưa ghi lý do"} · {order.payment_status === "refunded" ? `Đã hoàn · ${order.transfer_reference}` : "Chờ hoàn tiền"}</p>
          {order.payment_status === "paid" && order.cancellation_due_at && <p className={Date.parse(order.cancellation_due_at) < Date.now() ? "font-semibold text-red-700" : "text-stone-600"}>
            {Date.parse(order.cancellation_due_at) < Date.now() ? "Quá hạn · " : "Hạn xử lý · "}
            {new Date(order.cancellation_due_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
          </p>}
        </div>
        {order.payment_status === "paid" && selected !== order.id &&
          <Button size="sm" variant="outline" disabled={busy} onClick={() => { setSelected(order.id); setReference(""); }}>Ghi nhận hoàn tiền</Button>}
      </div>
      {selected === order.id && <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); void record(order); }}>
        <input aria-label="Mã giao dịch hoàn tiền" placeholder="Mã giao dịch hoàn tiền" required maxLength={120} value={reference}
          disabled={busy} className="min-w-0 flex-1 rounded-md border px-3 py-2 text-sm" onChange={event => setReference(event.target.value)} />
        <Button size="sm" disabled={busy || !reference.trim()}>Xác nhận đã chuyển</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setSelected(null)}>Quay lại</Button>
      </form>}
    </div>)}
    {!!latePayments.length && <h3 className="border-t pt-3 font-semibold">Giao dịch chuyển khoản cần đối soát</h3>}
    {latePayments.map(payment => <div key={payment.id} className="space-y-2 border-t pt-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <strong>Đơn #{payment.order_id} · {money.format(Number(payment.amount))}</strong>
          <p className="text-stone-600">Mã tiền vào · {payment.incoming_reference}</p>
          <p className="text-stone-600">{exceptionLabels[payment.exception_status] || "Cần đối soát"}</p>
          {!payment.refund_reference && <p className={Date.parse(payment.due_at) < Date.now() ? "font-semibold text-red-700" : "text-stone-600"}>
            {Date.parse(payment.due_at) < Date.now() ? "Quá hạn · " : "Hạn xử lý · "}
            {new Date(payment.due_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
          </p>}
          {payment.refund_reference && <p className="text-green-800">Đã hoàn · {payment.refund_reference}</p>}
        </div>
        {payment.exception_status === "manual_review" && <Button type="button" size="sm" variant="outline"
          disabled={busy} onClick={() => void linkPayment(payment)}>Xác nhận là thanh toán gốc</Button>}
        {payment.exception_status !== "manual_review" && !payment.refund_reference && selected !== -payment.id &&
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setSelected(-payment.id); setReference(""); }}>Ghi nhận hoàn tiền</Button>}
      </div>
      {selected === -payment.id && <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); void record(payment); }}>
        <input aria-label="Mã giao dịch hoàn khoản chuyển muộn" placeholder="Mã giao dịch hoàn tiền" required maxLength={120}
          className="min-w-0 flex-1 rounded-md border px-3 py-2" value={reference} onChange={event => setReference(event.target.value)} disabled={busy} />
        <Button size="sm" disabled={busy || !reference.trim()}>Xác nhận đã chuyển</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setSelected(null)}>Quay lại</Button>
      </form>}
    </div>)}
  </section>;
}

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

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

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
    <CancelledOrderRefunds />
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
