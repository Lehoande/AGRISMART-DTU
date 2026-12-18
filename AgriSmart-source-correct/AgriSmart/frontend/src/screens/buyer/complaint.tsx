"use client";
import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, FileText, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BuyerHeader } from "@/components/agri/buyer-header";
import { useToast } from "@/hooks/use-toast";
import { useNav } from "@/lib/nav-store";
import { ReturnStatus, returnIssue } from "@/components/agri/return-status";
import { addComplaintEvidence, createComplaint, getComplaintAttachment, getComplaints, getMyOrders, saveBuyerReturnTracking, sendComplaintMessage, type WebReturnDetails } from "@/lib/api-client";
import { COMPLAINT_STATUS_LABELS, statusLabel } from "@/lib/status-labels";
import { BuyerSellerChatButton } from "@/components/agri/buyer-seller-chat";

type OrderChoice = { id: number; status: string; items: Array<{ product_id: number; product_name: string }> };
type EvidenceFile = { name: string; mimeType: string; file: File; size: number };
type Complaint = WebReturnDetails & { seller_responses?: { seller_name: string; response: string }[]; staff_note?: string; id: number; order_id: number; product_id?: number | null; product_name: string | null; issue_type: string; description: string; status: string; created_at: string; due_at?: string | null; conversation_id?: number | null; timeline?: Array<{ id: number; event_type: string; status_from?: string | null; status_to?: string | null; note?: string | null; created_at: string }>; messages?: Array<{ id: number; sender_name: string; body: string; created_at: string }>; attachments?: Array<{ id: number; file_name: string; mime_type: string; file_size: number }> };
const statusLabels = COMPLAINT_STATUS_LABELS;
const issueTypes = ["Sản phẩm bị hỏng", "Sản phẩm không đúng mô tả", "Thiếu sản phẩm", "Bao bì bị hư hỏng", "Vấn đề giao hàng", "Khác"];

export function BuyerComplaintPage() {
  const navigate = useNav((state) => state.navigate);
  const selectedOrderId = useNav((state) => state.selectedOrderId);
  const { toast } = useToast();
  const [orders, setOrders] = useState<OrderChoice[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [orderId, setOrderId] = useState(selectedOrderId || "");
  const [changingOrder, setChangingOrder] = useState(!selectedOrderId);
  const [productId, setProductId] = useState("");
  const [issueType, setIssueType] = useState("");
  const [description, setDescription] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [evidenceFiles, setEvidenceFiles] = useState<EvidenceFile[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [replyBusy, setReplyBusy] = useState<number | null>(null);
  const [evidenceBusy, setEvidenceBusy] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [validationError, setValidationError] = useState("");

  const loadData = async () => {
    try {
      const [orderRows, complaintRows] = await Promise.all([getMyOrders("buyer"), getComplaints("buyer")]);
      setOrders(orderRows as OrderChoice[]);
      setComplaints(complaintRows as Complaint[]);
      setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không tải được thông tin khiếu nại"); }
    finally { setLoading(false); }
  };
  useEffect(() => { const timer = window.setTimeout(() => { void loadData(); }, 0); return () => window.clearTimeout(timer); }, []);

  useEffect(() => {
    const key = `agrismart.complaint.draft.${orderId || "new"}`;
    try {
      const saved = window.sessionStorage.getItem(key);
      if (!saved) return;
      const draft = JSON.parse(saved) as { productId?: string; issueType?: string; description?: string; evidenceUrl?: string };
      setProductId(draft.productId || ""); setIssueType(draft.issueType || ""); setDescription(draft.description || ""); setEvidenceUrl(draft.evidenceUrl || "");
    } catch { /* Ignore an invalid local draft. */ }
  }, [orderId]);
  useEffect(() => {
    if (!orderId) return;
    try { window.sessionStorage.setItem(`agrismart.complaint.draft.${orderId}`, JSON.stringify({ productId, issueType, description, evidenceUrl })); } catch { /* Storage may be unavailable. */ }
  }, [orderId, productId, issueType, description, evidenceUrl]);

  const selectedOrder = orders.find((order) => String(order.id) === orderId);
  const submit = async () => {
    if (!orderId) { setValidationError("Vui lòng chọn đơn hàng cần hỗ trợ."); return; }
    if (issueType === returnIssue && (!productId || selectedOrder?.status !== "completed")) {
      setValidationError("Chọn mặt hàng trong đơn đã hoàn thành để yêu cầu đổi trả."); return;
    }
    if (!issueType) { setValidationError("Vui lòng chọn loại vấn đề."); return; }
    if (description.trim().length < 10) { setValidationError("Mô tả cần có ít nhất 10 ký tự để nhân viên hiểu vấn đề."); return; }
    if (evidenceUrl && !/^https?:\/\//i.test(evidenceUrl.trim())) { setValidationError("Đường dẫn bằng chứng cần bắt đầu bằng http:// hoặc https://."); return; }
    if (evidenceFiles.length > 6 || evidenceFiles.reduce((sum, file) => sum + file.size, 0) > 20 * 1024 * 1024) { setValidationError("Tối đa 6 tệp và tổng dung lượng 20 MB."); return; }
    setValidationError("");
    setSaving(true);
    try {
      await createComplaint({ order_id: Number(orderId), product_id: productId ? Number(productId) : null, issue_type: issueType, description, evidence_url: evidenceUrl || undefined, attachments: evidenceFiles.map(({ name, mimeType, file, size }) => ({ name, mimeType, file, size })) });
      setSubmitted(true);
      setEvidenceFiles([]);
      try { window.sessionStorage.removeItem(`agrismart.complaint.draft.${orderId}`); } catch { /* Ignore storage cleanup failures. */ }
      await loadData();
    } catch (reason) { toast({ title: "Không gửi được khiếu nại", description: reason instanceof Error ? reason.message : "Vui lòng kiểm tra lại thông tin.", variant: "destructive" }); }
    finally { setSaving(false); }
  };

  async function readEvidence(files: FileList | null) {
    if (!files?.length) return [] as EvidenceFile[];
    const accepted = new Set(["image/jpeg", "image/png", "image/webp", "video/mp4", "application/pdf", "text/plain", "text/csv", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]);
    const picked = Array.from(files);
    if (picked.length > 6) throw new Error("Có thể đính kèm tối đa 6 tệp.");
    return Promise.all(picked.map(async file => {
      if (!accepted.has(file.type) || file.size > 10 * 1024 * 1024) throw new Error("Tệp phải thuộc định dạng ảnh, MP4, PDF, văn bản hoặc Office và nhỏ hơn 10 MB.");
      return { name: file.name, mimeType: file.type, file, size: file.size };
    }));
  }
  async function sendReply(complaint: Complaint) {
    const body = (replyDrafts[complaint.id] || "").trim(); if (body.length < 2 || replyBusy) return;
    setReplyBusy(complaint.id);
    try { await sendComplaintMessage(complaint.id, body); setReplyDrafts(current => ({ ...current, [complaint.id]: "" })); await loadData(); }
    catch (reason) { toast({ title: "Chưa gửi được trao đổi", description: reason instanceof Error ? reason.message : "Vui lòng thử lại.", variant: "destructive" }); }
    finally { setReplyBusy(null); }
  }
  async function uploadEvidence(complaint: Complaint, files: FileList | null) {
    if (!files?.length || evidenceBusy) return;
    setEvidenceBusy(complaint.id);
    try { const prepared = await readEvidence(files); if (prepared.reduce((sum, file) => sum + file.size, 0) > 20 * 1024 * 1024) throw new Error("Tổng dung lượng bằng chứng tối đa 20 MB."); await addComplaintEvidence(complaint.id, prepared.map(({ name, mimeType, file, size }) => ({ name, mimeType, file, size }))); await loadData(); }
    catch (reason) { toast({ title: "Không thêm được bằng chứng", description: reason instanceof Error ? reason.message : "Vui lòng thử lại.", variant: "destructive" }); }
    finally { setEvidenceBusy(null); }
  }
  async function openEvidence(complaintId: number, fileId: number) {
    try { const blob = await getComplaintAttachment(complaintId, fileId); const url = URL.createObjectURL(blob); window.open(url, "_blank", "noopener,noreferrer"); window.setTimeout(() => URL.revokeObjectURL(url), 60_000); }
    catch (reason) { toast({ title: "Không mở được bằng chứng", description: reason instanceof Error ? reason.message : "Thử lại sau.", variant: "destructive" }); }
  }

  return <div className="min-h-screen bg-stone-50 pb-20"><BuyerHeader/><main className="mx-auto max-w-5xl px-4 py-8">
    <Button variant="ghost" onClick={() => navigate("buyer-orders")}><ArrowLeft className="mr-2 size-4"/>Đơn hàng</Button>
    <h1 className="mt-3 text-3xl font-bold">Hỗ trợ & khiếu nại</h1><p className="mb-6 text-sm text-stone-500">Gửi khiếu nại trực tiếp cho nhân viên hỗ trợ. Bạn không cần xác nhận đơn hàng trước.</p>
    {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {submitted && <p className="mb-4 rounded-lg bg-green-50 p-3 text-sm text-green-800"><CheckCircle2 className="mr-2 inline size-4"/>Khiếu nại đã được ghi nhận.</p>}
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-4 rounded-2xl border bg-white p-6">
        <h2 className="text-lg font-bold">Gửi khiếu nại</h2>
        {loading ? <p className="text-sm text-stone-500">Đang tải đơn hàng…</p> : <>
          {changingOrder ? <div><Label>Đơn hàng cần hỗ trợ *</Label><select className="mt-1 w-full rounded-lg border p-2" value={orderId} onChange={(event) => { setOrderId(event.target.value); setProductId(""); setIssueType(""); }}><option value="">Chọn đơn hàng</option>{orders.filter((order) => order.status !== "cancelled").map((order) => <option key={order.id} value={order.id}>Đơn hàng #{order.id}</option>)}</select>{orderId && <Button className="mt-2" size="sm" variant="outline" onClick={() => setChangingOrder(false)}>Dùng đơn hàng này</Button>}</div> : <div className="rounded-xl border border-green-200 bg-green-50 p-3"><p className="font-semibold">Khiếu nại cho đơn hàng #{orderId}</p><p className="mt-1 text-xs text-stone-600">Không cần xác nhận đơn trước khi gửi khiếu nại.</p><Button className="mt-2" size="sm" variant="outline" onClick={() => setChangingOrder(true)}>Đổi đơn hàng</Button></div>}
          <div><Label>Sản phẩm liên quan</Label><select className="mt-1 w-full rounded-lg border p-2" value={productId} onChange={(event) => setProductId(event.target.value)}><option value="">Không chọn sản phẩm cụ thể</option>{selectedOrder?.items.map((item) => <option key={item.product_id} value={item.product_id}>{item.product_name}</option>)}</select></div>
          <div><Label>Loại vấn đề *</Label><select className="mt-1 w-full rounded-lg border p-2" value={issueType} onChange={(event) => { setIssueType(event.target.value); setValidationError(""); }}><option value="">Chọn vấn đề</option>{(selectedOrder?.status === "completed" ? [returnIssue, ...issueTypes] : issueTypes).map((issue) => <option key={issue}>{issue}</option>)}</select></div>
          <div><Label>Mô tả chi tiết *</Label><Textarea value={description} onChange={(event) => { setDescription(event.target.value); setValidationError(""); }} minLength={10} placeholder="Mô tả tình trạng và thời điểm phát hiện…"/><p className="mt-1 text-xs text-stone-500">Tối thiểu 10 ký tự.</p></div>
          <div><Label>Ảnh, video hoặc tài liệu bằng chứng</Label><Input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf,text/plain,text/csv,.doc,.docx,.xls,.xlsx" multiple onChange={event => { const input = event.currentTarget; const picked = input.files; input.value = ""; void (async () => { try { const values = await readEvidence(picked); const combined = [...evidenceFiles, ...values]; if (combined.length > 6 || combined.reduce((sum, file) => sum + file.size, 0) > 20 * 1024 * 1024) throw new Error("Tối đa 6 tệp và tổng dung lượng 20 MB."); setEvidenceFiles(combined); setValidationError(""); } catch (reason) { setValidationError(reason instanceof Error ? reason.message : "Không đọc được tệp."); } })(); }}/><p className="mt-1 text-xs text-stone-500">Tối đa 6 tệp, 10 MB mỗi tệp và 20 MB tổng cộng. Chỉ người có quyền trong hồ sơ mới tải được.</p>{!!evidenceFiles.length && <ul className="mt-2 space-y-1 text-xs">{evidenceFiles.map((file, index) => <li key={`${file.name}-${index}`} className="flex justify-between"><span>{file.name} · {(file.size / 1048576).toFixed(1)} MB</span><button type="button" className="text-red-700" onClick={() => setEvidenceFiles(current => current.filter((_, i) => i !== index))}>Xóa</button></li>)}</ul>}</div>
          <div><Label>Liên kết tham khảo (không bắt buộc)</Label><Input type="url" value={evidenceUrl} onChange={(event) => setEvidenceUrl(event.target.value)} placeholder="https://…"/></div>
          {validationError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{validationError}</p>}
          <Button disabled={saving || loading} onClick={() => void submit()}><Send className="mr-2 size-4"/>{saving ? "Đang gửi…" : "Gửi khiếu nại"}</Button>
        </>}
      </section>
      <section className="rounded-2xl border bg-white p-6"><h2 className="mb-4 flex items-center gap-2 text-lg font-bold"><FileText className="size-5 text-green-600"/>Lịch sử</h2>{loading && <p className="text-sm text-stone-500">Đang tải…</p>}{!loading && complaints.length === 0 && <p className="text-sm text-stone-500">Chưa có khiếu nại.</p>}<div className="space-y-3">{complaints.map((complaint) => <article key={complaint.id} className="rounded-xl border p-3"><div className="flex justify-between gap-2"><b>#{complaint.id} · Đơn #{complaint.order_id}</b><Badge>{statusLabel(statusLabels, complaint.status)}</Badge></div><p className="mt-2 text-sm">{complaint.issue_type}{complaint.product_name ? ` · ${complaint.product_name}` : ""}</p><p className="mt-1 text-xs text-stone-600">{complaint.description}</p>{complaint.seller_responses?.map(entry => <p key={entry.seller_name} className="mt-2 text-sm">{entry.seller_name} · {entry.response}</p>)}
      {!!complaint.staff_note && <p className="mt-2 text-sm">AgriSmart · {complaint.staff_note}</p>}
      {!!complaint.due_at && <p className={`mt-2 text-xs ${new Date(complaint.due_at).getTime() < Date.now() && !["resolved", "rejected"].includes(complaint.status) ? "font-semibold text-red-700" : "text-stone-600"}`}>{new Date(complaint.due_at).getTime() < Date.now() && !["resolved", "rejected"].includes(complaint.status) ? (complaint.status === "needs_info" ? "Đã quá hạn bổ sung · vui lòng phản hồi sớm" : "Đã quá hạn xử lý · bộ phận phụ trách đã được nhắc") : "Hạn xử lý dự kiến"} · {new Date(complaint.due_at).toLocaleString("vi-VN")}</p>}
      {!!complaint.timeline?.length && <div className="mt-3 border-l-2 border-green-200 pl-3"><p className="text-xs font-semibold text-green-900">Tiến trình</p>{complaint.timeline.map(event => <p key={event.id} className="mt-1 text-xs text-stone-600">{new Date(event.created_at).toLocaleString("vi-VN")} · {event.status_to ? statusLabel(statusLabels, event.status_to) : event.note || "Đã cập nhật hồ sơ"}</p>)}</div>}
      {!!complaint.attachments?.length && <div className="mt-3 flex flex-wrap gap-2">{complaint.attachments.map(file => <Button key={file.id} size="sm" variant="outline" onClick={() => void openEvidence(complaint.id, file.id)}>{file.mime_type.startsWith("image/") || file.mime_type.startsWith("video/") ? "Xem" : "Tải"} · {file.file_name}</Button>)}</div>}
      {!!complaint.messages?.length && <div className="mt-3 space-y-2 rounded-lg bg-stone-50 p-3"><p className="text-xs font-semibold">Trao đổi trong hồ sơ</p>{complaint.messages.map(message => <p key={message.id} className="text-sm"><b>{message.sender_name}:</b> {message.body}<span className="ml-2 text-[10px] text-stone-400">{new Date(message.created_at).toLocaleString("vi-VN")}</span></p>)}</div>}
      {!['resolved','rejected'].includes(complaint.status) && <div className="mt-3 flex flex-wrap gap-2"><Textarea aria-label="Trao đổi khiếu nại" value={replyDrafts[complaint.id] || ""} onChange={event => setReplyDrafts(current => ({ ...current, [complaint.id]: event.target.value }))} placeholder="Trao đổi thêm với bộ phận hỗ trợ…"/><Button size="sm" disabled={replyBusy === complaint.id || !(replyDrafts[complaint.id] || "").trim()} onClick={() => void sendReply(complaint)}>{replyBusy === complaint.id ? "Đang gửi…" : "Gửi trao đổi"}</Button><label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm">{evidenceBusy === complaint.id ? "Đang tải…" : "Bổ sung bằng chứng"}<input className="sr-only" type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf,text/plain,text/csv,.doc,.docx,.xls,.xlsx" disabled={evidenceBusy === complaint.id} onChange={event => { void uploadEvidence(complaint, event.target.files); event.currentTarget.value = ""; }}/></label><BuyerSellerChatButton variant="outline" size="sm" orderId={complaint.order_id} productId={complaint.product_id || undefined}>Mở Chat liên quan</BuyerSellerChatButton></div>}
      {complaint.issue_type === returnIssue && <div className="my-2 space-y-2">
        <ReturnStatus details={complaint} />
        {complaint.return_status === "approved" && ["submitted","investigating"].includes(complaint.status) &&
          <BuyerReturnTracking id={complaint.id} reload={loadData} />}
      </div>}
      <p className="mt-2 text-[11px] text-stone-400">{new Date(complaint.created_at).toLocaleString("vi-VN")}</p></article>)}</div></section>
    </div>
  </main></div>;
}


function BuyerReturnTracking({ id, reload }: { id: number; reload: () => Promise<void> }) {
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy) return;
    setBusy(true); setError("");
    try { await saveBuyerReturnTracking(id, carrier, tracking); await reload(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không lưu được vận đơn trả."); }
    finally { setBusy(false); }
  }
  return <form className="space-y-2" onSubmit={event => { event.preventDefault(); void save(); }}>
    <Input aria-label="Hãng vận chuyển" placeholder="Hãng vận chuyển" value={carrier} required maxLength={80}
      onChange={event => setCarrier(event.target.value)} disabled={busy} />
    <Input aria-label="Mã vận đơn trả hàng" placeholder="Mã vận đơn trả hàng" value={tracking} required maxLength={100}
      onChange={event => setTracking(event.target.value)} disabled={busy} />
    {!!error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <Button size="sm" type="submit" disabled={busy}>Xác nhận đã gửi hàng trả</Button>
  </form>;
}
