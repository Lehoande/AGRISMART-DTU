"use client";

import { useEffect, useState } from "react";
import { ReturnStatus, returnIssue } from "@/components/agri/return-status";
import { Button } from "@/components/ui/button";
import { decideAdminDispute, getAdminDisputes, type AdminDispute } from "@/lib/api-client";
import { COMPLAINT_STATUS_LABELS, statusLabel } from "@/lib/status-labels";

const activeStates = ["submitted", "investigating", "undetermined"];

export function AdminDisputes() {
  const [rows, setRows] = useState<AdminDispute[]>([]);
  const [status, setStatus] = useState("open");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [decision, setDecision] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function load(action?: () => Promise<unknown>) {
    setError(""); setLoading(true);
    try {
      if (action) await action();
      setRows(await getAdminDisputes());
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không tải được yêu cầu hỗ trợ."); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const term = query.trim().replace(/^#/, "").toLocaleLowerCase("vi-VN");
  const filtered = rows.filter(row => (status === "all" || (status === "open" ? activeStates.includes(row.status) : row.status === status))
    && [String(row.id), String(row.order_id), row.customer_name, row.product_name].some(value => value?.toLocaleLowerCase("vi-VN").includes(term)));

  return <section className="space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-sm">Tìm khiếu nại
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Mã đơn, mã yêu cầu hoặc tên"
          className="mt-1 block rounded-lg border px-3 py-2" />
      </label>
      <label className="text-sm">Trạng thái
        <select value={status} onChange={event => setStatus(event.target.value)} className="mt-1 block rounded-lg border bg-white px-3 py-2">
          <option value="open">Cần xử lý</option><option value="all">Tất cả</option>
          {Object.entries(COMPLAINT_STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <Button type="button" variant="outline" disabled={loading} onClick={() => void load()}>Tải lại</Button>
    </div>
    {!!error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {loading && <p className="text-sm">Đang tải…</p>}
    {!loading && !error && !filtered.length && <p className="rounded-lg border bg-white p-4 text-sm">Chưa có yêu cầu phù hợp.</p>}
    {filtered.map(row => {
      const locked = !!row.refund_recorded_at || ["queued", "pending"].includes(row.automatic_refund_status ?? "");
      return <article key={row.id} className="space-y-3 rounded-xl border bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="font-bold">Yêu cầu #{row.id} · Đơn #{row.order_id}</h2>
          <span className="rounded-lg bg-green-50 px-2 py-1 text-sm text-green-900">{statusLabel(COMPLAINT_STATUS_LABELS, row.status)}</span>
        </div>
        <p className="text-sm">{row.issue_type} · {row.product_name || "Toàn đơn"} · {row.customer_name}</p>
        <p className="text-sm">{row.description}</p>
        {!!row.evidence_url && <a className="text-sm text-green-800 underline" href={row.evidence_url} target="_blank" rel="noreferrer">Mở bằng chứng</a>}
        {row.seller_responses?.map((response, i) => <p key={i} className="text-sm">Gian hàng {response.seller_name} · {response.response}</p>)}
        {!!row.staff_note && <p className="text-sm">Phản hồi AgriSmart · {row.staff_note}</p>}
        {row.issue_type === returnIssue && <ReturnStatus details={row} />}
        {locked ? <p className="text-sm text-stone-600">Xem tiến độ khoản hoàn trong mục Hoàn tiền.</p>
          : editing === row.id ? <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
            event.preventDefault();
            if (loading || !note.trim()) return;
            void load(async () => { await decideAdminDispute(row.id, decision, note.trim()); setEditing(null); });
          }}>
            <label className="text-sm">Kết quả xử lý
              <select className="mt-1 block rounded-lg border bg-white p-2" value={decision} onChange={event => setDecision(event.target.value)}>
                {Object.entries(COMPLAINT_STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="flex-1 basis-56 text-sm">Phản hồi cho người mua
              <textarea className="mt-1 block w-full rounded-lg border p-2" required maxLength={5000}
                value={note} onChange={event => setNote(event.target.value)} />
            </label>
            <Button type="submit" disabled={loading || !note.trim()}>Lưu xử lý</Button>
            <Button type="button" variant="ghost" disabled={loading} onClick={() => setEditing(null)}>Đóng</Button>
          </form> : <Button size="sm" variant="outline" disabled={loading} onClick={() => {
            setEditing(row.id); setDecision(row.status === "submitted" ? "investigating" : row.status); setNote(row.staff_note ?? "");
          }}>Xử lý yêu cầu</Button>}
      </article>;
    })}
  </section>;
}
