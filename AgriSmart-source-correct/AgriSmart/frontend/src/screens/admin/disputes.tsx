"use client";

import { useEffect, useState } from "react";
import { ReturnStatus, returnIssue } from "@/components/agri/return-status";
import { Button } from "@/components/ui/button";
import { decideAdminDispute, getAdminDisputes, sendComplaintMessage, updateComplaintAssignment, updateComplaintPriority, type AdminDispute } from "@/lib/api-client";
import { COMPLAINT_STATUS_LABELS, statusLabel } from "@/lib/status-labels";

const activeStates = ["submitted", "investigating", "needs_info", "undetermined"];

export function AdminDisputes() {
  const [rows, setRows] = useState<AdminDispute[]>([]);
  const [status, setStatus] = useState("open");
  const [query, setQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [assignments, setAssignments] = useState<Record<number, string>>({});
  const [internalNotes, setInternalNotes] = useState<Record<number, string>>({});
  const [internalBusy, setInternalBusy] = useState<number | null>(null);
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
    && (priorityFilter === "all" || (row.priority || "normal") === priorityFilter)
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
      <label className="text-sm">Ưu tiên<select value={priorityFilter} onChange={event => setPriorityFilter(event.target.value)} className="mt-1 block rounded-lg border bg-white px-3 py-2"><option value="all">Tất cả</option><option value="urgent">Khẩn cấp</option><option value="high">Cao</option><option value="normal">Bình thường</option><option value="low">Thấp</option></select></label>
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
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-stone-600"><span>Ưu tiên: <b>{({ urgent: "Khẩn cấp", high: "Cao", normal: "Bình thường", low: "Thấp" } as Record<string, string>)[row.priority || "normal"]}</b></span><span>Phụ trách: {row.assignee_name || (row.assigned_to ? `#${row.assigned_to}` : "Chưa phân công")}</span><span className={row.due_at && new Date(row.due_at).getTime() < Date.now() ? "font-semibold text-red-700" : ""}>Hạn: {row.due_at ? new Date(row.due_at).toLocaleString("vi-VN") : "Chưa đặt"}</span></div>
        <div className="flex flex-wrap items-end gap-2 rounded-lg bg-stone-50 p-3">
          <label className="text-xs">Mức ưu tiên<select aria-label={`Mức ưu tiên khiếu nại ${row.id}`} className="mt-1 block rounded-md border bg-white px-2 py-2" value={row.priority || "normal"} onChange={event => void load(() => updateComplaintPriority(row.id, event.target.value))}><option value="urgent">Khẩn cấp</option><option value="high">Cao</option><option value="normal">Bình thường</option><option value="low">Thấp</option></select></label>
          <label className="text-xs">ID nhân viên phụ trách<input aria-label={`ID người phụ trách khiếu nại ${row.id}`} inputMode="numeric" className="mt-1 block w-36 rounded-md border px-2 py-2" placeholder="ID hoặc để trống" value={assignments[row.id] ?? (row.assigned_to ? String(row.assigned_to) : "")} onChange={event => setAssignments(current => ({ ...current, [row.id]: event.target.value }))} /></label>
          <Button size="sm" variant="outline" disabled={loading} onClick={() => { const raw = (assignments[row.id] ?? (row.assigned_to ? String(row.assigned_to) : "")).trim(); void load(() => updateComplaintAssignment(row.id, raw ? Number(raw) : null)); }}>Lưu phân công</Button>
        </div>
        {!!row.timeline?.length && <div className="space-y-1 rounded-lg border-l-2 border-green-200 pl-3"><b className="text-xs">Lịch sử xử lý</b>{row.timeline.map(event => <p key={event.id} className="text-xs text-stone-600">{new Date(event.created_at).toLocaleString("vi-VN")} · {event.status_to ? statusLabel(COMPLAINT_STATUS_LABELS, event.status_to) : event.note || event.event_type}</p>)}</div>}
        {!!row.messages?.length && <div className="space-y-2 rounded-lg bg-stone-50 p-3"><b className="text-xs">Trao đổi và ghi chú trong hồ sơ</b>{row.messages.map(message => <p key={message.id} className={`text-sm ${message.internal_only ? "text-amber-800" : "text-stone-700"}`}><b>{message.internal_only ? "Ghi chú nội bộ · " : ""}{message.sender_name}:</b> {message.body}<span className="ml-2 text-xs text-stone-400">{new Date(message.created_at).toLocaleString("vi-VN")}</span></p>)}</div>}
        <div className="flex flex-wrap gap-2"><label className="min-w-64 flex-1 text-xs">Ghi chú nội bộ<textarea className="mt-1 block w-full rounded-md border px-3 py-2" rows={2} maxLength={4000} placeholder="Chỉ nhân viên hỗ trợ nhìn thấy" value={internalNotes[row.id] || ""} onChange={event => setInternalNotes(current => ({ ...current, [row.id]: event.target.value }))} /></label><Button size="sm" variant="outline" disabled={internalBusy === row.id || (internalNotes[row.id] || "").trim().length < 2} onClick={async () => { const body = internalNotes[row.id].trim(); setInternalBusy(row.id); try { await sendComplaintMessage(row.id, body, true); setInternalNotes(current => ({ ...current, [row.id]: "" })); await load(); } catch (reason) { setError(reason instanceof Error ? reason.message : "Không lưu được ghi chú nội bộ."); } finally { setInternalBusy(null); } }}>{internalBusy === row.id ? "Đang lưu…" : "Lưu ghi chú nội bộ"}</Button></div>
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
