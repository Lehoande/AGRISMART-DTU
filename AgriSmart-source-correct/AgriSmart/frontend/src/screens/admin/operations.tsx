"use client";
import { deferEffect } from "@/lib/defer-effect";
import { useEffect, useState } from "react";
import { AdminProduct, AdminReview, AdminUser, adjustInventory, decideAdminChatReport, deleteAdminReview, getAdminChatReports, getAdminProducts, getAdminReviews, getAdminUsers, getInventory, setAdminProductVisibility, setAdminUserRole, updateAdminChatReport, type AdminChatReport } from "@/lib/api-client";
import { createAdminShippingVoucher, getAdminShippingVouchers, setAdminShippingVoucherActive, type AdminShippingVoucher } from "@/lib/api-client";
import { AdminDisputes } from "./disputes";
import { useNav } from "@/lib/nav-store";
import { getProductModeration } from "@/lib/api-client";
import { AdminPayouts } from "./payouts";
import { AdminRefunds } from "./refunds";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

type Tab = "users" | "products" | "inventory" | "reviews" | "shipping" | "refunds" | "payouts" | "disputes" | "chatReports";
export function AdminOperationsPage({ isAdmin = false }: { isAdmin?: boolean }) {
  const { toast } = useToast();
  const shortcut = useNav(state => state.selectedSearchQuery);
  const [tab,setTab]=useState<Tab>("users");
  const [lowOnly,setLowOnly]=useState(false);
  useEffect(() => deferEffect(() => {
    if (shortcut === "payouts" || shortcut === "refunds") { if (isAdmin) setTab(shortcut); }
    if (shortcut === "disputes" || shortcut === "products" || shortcut === "inventory") setTab(shortcut);
    if (shortcut === "inventory") setLowOnly(true);
  }), [shortcut, isAdmin]);
  const [productQuery, setProductQuery] = useState("");
  const [productVisibility, setProductVisibility] = useState("all");
  const [users,setUsers]=useState<AdminUser[]>([]);
  const [publicIdQuery, setPublicIdQuery] = useState("");
  const [products,setProducts]=useState<AdminProduct[]>([]);
  const [inventory,setInventory]=useState<Awaited<ReturnType<typeof getInventory>>["items"]>([]);
  const [reviews,setReviews]=useState<AdminReview[]>([]);
  const [loading,setLoading]=useState(false);
  const [search,setSearch]=useState("");
  const load=async()=>{setLoading(true);try{if(tab==="users")setUsers(await getAdminUsers(publicIdQuery));if(tab==="products")setProducts(await getAdminProducts());if(tab==="inventory")setInventory((await getInventory({search,lowStockOnly:lowOnly})).items);if(tab==="reviews")setReviews(await getAdminReviews());}catch(e){toast({title:"Không tải được dữ liệu",description:e instanceof Error?e.message:"Thử lại sau.",variant:"destructive"});}finally{setLoading(false);}};
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [tab,lowOnly]);
  const roleChange=async(id:number,role:string)=>{try{await setAdminUserRole(id,role);setUsers(v=>v.map(u=>u.id===id?{...u,role}:u));toast({title:"Đã cập nhật vai trò"});}catch(e){toast({title:"Không đổi được vai trò",description:e instanceof Error?e.message:"Thử lại sau.",variant:"destructive"});}};
  const visibility=async(p:AdminProduct, reason: string)=>{try{const next=await setAdminProductVisibility(p.id,!p.is_active, reason);setProducts(v=>v.map(x=>x.id===p.id?{...x,is_active:next.is_active}:x));toast({title:next.is_active?"Đã mở bán sản phẩm":"Đã ẩn sản phẩm"});}catch(e){toast({title:"Không cập nhật được sản phẩm",description:e instanceof Error?e.message:"Thử lại sau.",variant:"destructive"}); throw e;}};
  const stockChange=async(id:number)=>{const amount=Number(window.prompt("Nhập số lượng thay đổi (số dương để nhập kho, số âm để xuất kho):"));if(!Number.isInteger(amount)||amount===0)return;const reason=window.prompt("Lý do điều chỉnh kho",amount>0?"Nhập kho":"Xuất kho");if(reason===null)return;try{await adjustInventory(id,{delta:amount,reason});toast({title:"Đã cập nhật tồn kho"});await load();}catch(e){toast({title:"Không cập nhật được kho",description:e instanceof Error?e.message:"Thử lại sau.",variant:"destructive"});}};
  const removeReview=async(id:number)=>{if(!window.confirm("Xóa đánh giá này?"))return;try{await deleteAdminReview(id);setReviews(v=>v.filter(x=>x.id!==id));toast({title:"Đã xóa đánh giá"});}catch(e){toast({title:"Không xóa được đánh giá",description:e instanceof Error?e.message:"Thử lại sau.",variant:"destructive"});}};
  const tabs:[Tab,string][]=[["users","Người dùng"],["products","Sản phẩm"],["inventory","Kho hàng"],["reviews","Đánh giá"],["disputes","Khiếu nại & đổi trả"],["chatReports","Báo cáo chat"]];
  if (isAdmin) tabs.push(["shipping", "Voucher vận chuyển"], ["refunds", "Hoàn tiền"], ["payouts", "Chi trả Seller"]);
  return <main className="space-y-5 p-4 lg:p-8"><header className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-bold">Quản lý hệ thống</h1><p className="text-sm text-stone-500">Danh sách lấy trực tiếp từ cơ sở dữ liệu; thay đổi được ghi nhận ngay.</p></div><Button variant="outline" disabled={loading} onClick={()=>void load()}>{loading?"Đang tải…":"Tải lại"}</Button></header><nav className="flex flex-wrap gap-2">{tabs.map(([id,label])=><Button key={id} variant={tab===id?"default":"outline"} onClick={()=>setTab(id)}>{label}</Button>)}</nav>
    {tab==="users"&&<section className="overflow-x-auto rounded-xl border bg-white"><form className="flex flex-wrap gap-2 border-b p-3" onSubmit={event => { event.preventDefault(); void load(); }}><input aria-label="Mã tài khoản" placeholder="Tìm theo mã tài khoản" className="rounded-md border px-3 py-2" value={publicIdQuery} onChange={event => setPublicIdQuery(event.target.value)} /><Button type="submit" variant="outline" disabled={loading}>Tìm</Button></form><table className="w-full text-left text-sm"><thead className="bg-stone-50"><tr><th className="p-3">Tài khoản</th><th className="p-3">Liên hệ</th><th className="p-3">Vai trò</th><th className="p-3">Ngày tạo</th></tr></thead><tbody className="divide-y">{users.map(u=><tr key={u.id}><td className="p-3"><b>{u.name}</b><div className="text-xs text-stone-500">{u.email}</div><div className="text-xs font-semibold text-green-800">{u.public_id}</div></td><td className="p-3">{u.phone||"—"}</td><td className="p-3"><select aria-label={`Vai trò ${u.name}`} disabled={!isAdmin} value={u.role} onChange={e=>void roleChange(u.id,e.target.value)} className="rounded-md border p-2">{["customer","seller","staff","manager","admin"].map(r=><option key={r} value={r}>{r}</option>)}</select></td><td className="p-3">{new Date(u.created_at).toLocaleDateString("vi-VN")}</td></tr>)}</tbody></table></section>}
    {tab==="products" && <section className="space-y-3">
      <div className="flex flex-wrap gap-3">
        <input aria-label="Tìm sản phẩm" value={productQuery} onChange={event => setProductQuery(event.target.value)}
          placeholder="Tên sản phẩm, danh mục hoặc gian hàng" className="h-10 min-w-56 rounded-lg border px-3" />
        <select aria-label="Trạng thái hiển thị" value={productVisibility} onChange={event => setProductVisibility(event.target.value)}
          className="h-10 rounded-lg border bg-white px-3">
          <option value="all">Tất cả</option><option value="active">Đang bán</option><option value="hidden">Đã ẩn</option>
        </select>
      </div>
      <div className="divide-y rounded-xl border bg-white px-4">
        {products.filter(p => (productVisibility === "all" || p.is_active === (productVisibility === "active"))
          && [p.name, p.category_name, p.seller_name].some(value =>
            value?.toLocaleLowerCase("vi-VN").includes(productQuery.trim().toLocaleLowerCase("vi-VN"))))
          .map(p => <ProductModeration key={p.id} product={p} isAdmin={isAdmin} onUpdate={reason => visibility(p, reason)} />)}
      </div>
    </section>}
    {tab==="disputes" && <AdminDisputes />}
    {tab==="chatReports" && <AdminChatReports />}
    {tab==="inventory"&&<><div className="flex flex-wrap items-center gap-3"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Tìm tên sản phẩm" className="h-10 rounded-lg border px-3"/><Button variant="outline" onClick={()=>void load()}>Tìm</Button><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={lowOnly} onChange={e=>setLowOnly(e.target.checked)}/>Chỉ hàng sắp hết</label></div><section className="divide-y rounded-xl border bg-white px-4">{inventory.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div><b>{p.name}</b><p className={`text-xs ${p.is_low_stock?"font-semibold text-red-700":"text-stone-500"}`}>Tồn: {p.stock} {p.unit} · Ngưỡng cảnh báo: {p.low_stock_threshold} · {p.category_name||"Chưa phân loại"}</p></div><Button size="sm" variant="outline" onClick={()=>void stockChange(p.id)}>Nhập / xuất kho</Button></div>)}</section></>}
    {tab==="payouts" && isAdmin && <AdminPayouts />}
    {tab==="refunds" && isAdmin && <AdminRefunds />}
    {tab==="shipping" && isAdmin && <AdminShippingVouchers />}
    {tab==="reviews"&&<section className="divide-y rounded-xl border bg-white px-4">{reviews.map(r=><div key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-4"><div><b>{r.product_name}</b><p className="text-xs text-stone-500">{r.customer_name} · {r.rating}/5 sao · {new Date(r.created_at).toLocaleDateString("vi-VN")}</p><p className="mt-1 text-sm">{r.comment||"(Không có nhận xét)"}</p></div><Button size="sm" variant="outline" disabled={!isAdmin} className="text-red-700" onClick={()=>void removeReview(r.id)}>Xóa đánh giá</Button></div>)}</section>}
    {!loading&&((tab==="users"&&!users.length)||(tab==="products"&&!products.length)||(tab==="inventory"&&!inventory.length)||(tab==="reviews"&&!reviews.length))&&<p className="rounded-xl border bg-white p-6 text-sm text-stone-500">Chưa có dữ liệu ở mục này.</p>}
  </main>;
}

function AdminChatReports() {
  const { toast } = useToast();
  const [items, setItems] = useState<AdminChatReport[]>([]);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [priorities, setPriorities] = useState<Record<number, string>>({});
  const [assignees, setAssignees] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true); setError("");
    try { setItems(await getAdminChatReports()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không tải được báo cáo chat."); }
    finally { setLoading(false); }
  }
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, []);

  async function update(report: AdminChatReport, status: "reviewing" | "resolved" | "dismissed") {
    const note = (notes[report.id] ?? report.staff_note ?? "").trim();
    if (!note) { toast({ title: "Cần ghi chú xử lý", description: "Nhập ghi chú nội bộ trước khi cập nhật.", variant: "destructive" }); return; }
    setBusyId(report.id);
    try {
      await updateAdminChatReport(report.id, { status, staff_note: note, priority: priorities[report.id] || report.priority || "normal", assigned_to: (assignees[report.id] ?? (report.assigned_to ? String(report.assigned_to) : "")).trim() ? Number(assignees[report.id] ?? report.assigned_to) : null });
      toast({ title: "Đã cập nhật báo cáo chat" });
      await load();
    } catch (reason) {
      toast({ title: "Không cập nhật được báo cáo", description: reason instanceof Error ? reason.message : "Thử lại sau.", variant: "destructive" });
    } finally { setBusyId(null); }
  }

  return <section className="space-y-3">
    <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold">Báo cáo tin nhắn và người dùng</h2><p className="text-sm text-stone-500">Chỉ nhân viên, quản lý và quản trị viên được xem và xử lý.</p></div><Button variant="outline" disabled={loading} onClick={() => void load()}>{loading ? "Đang tải…" : "Tải lại"}</Button></div>
    {!!error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {items.map(report => <article key={report.id} className="space-y-3 rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><strong>Báo cáo #{report.id} · {chatReportReason(report.reason)}</strong><p className="text-sm text-stone-600">{report.reporter_name} ({report.reporter_public_id}) báo cáo {report.reported_name} ({report.reported_public_id})</p></div><span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900">{chatReportStatus(report.status)}</span></div>
      <p className="text-sm text-stone-700">{report.details || "Không có mô tả bổ sung."}</p>
      <p className="text-xs text-stone-500">Cuộc trò chuyện #{report.conversation_id}{report.message_id ? ` · Tin nhắn #${report.message_id}` : ""} · {new Date(report.created_at).toLocaleString("vi-VN")}</p>
      <div className="flex flex-wrap items-end gap-2 rounded-lg bg-stone-50 p-3"><label className="text-xs">Mức ưu tiên<select className="mt-1 block rounded-md border bg-white px-2 py-2" value={priorities[report.id] || report.priority || "normal"} onChange={event => setPriorities(current => ({ ...current, [report.id]: event.target.value }))}><option value="urgent">Khẩn cấp</option><option value="high">Cao</option><option value="normal">Bình thường</option><option value="low">Thấp</option></select></label><label className="text-xs">ID người phụ trách<input inputMode="numeric" className="mt-1 block w-36 rounded-md border px-2 py-2" placeholder="ID nhân viên" value={assignees[report.id] ?? (report.assigned_to ? String(report.assigned_to) : "")} onChange={event => setAssignees(current => ({ ...current, [report.id]: event.target.value }))} /></label><Button size="sm" variant="outline" disabled={busyId === report.id} onClick={async () => { const raw = (assignees[report.id] ?? (report.assigned_to ? String(report.assigned_to) : "")).trim(); setBusyId(report.id); try { await updateAdminChatReport(report.id, { priority: priorities[report.id] || report.priority || "normal", assigned_to: raw ? Number(raw) : null }); await load(); } catch (reason) { toast({ title: "Không cập nhật được báo cáo", description: reason instanceof Error ? reason.message : "Thử lại sau.", variant: "destructive" }); } finally { setBusyId(null); } }}>Lưu phân công</Button><span className="text-xs text-stone-500">Đang phụ trách: {report.assignee_name || (report.assigned_to ? `#${report.assigned_to}` : "Chưa giao")}</span></div>
      {!!report.events?.length && <div className="space-y-1 border-l-2 border-orange-200 pl-3">{report.events.map(event => <p key={event.id} className="text-xs text-stone-600">{new Date(event.created_at).toLocaleString("vi-VN")} · {event.actor_name || "Nhân viên"} · {event.staff_note || chatReportStatus(event.new_status)}</p>)}</div>}
      <label className="block text-sm">Ghi chú nội bộ<textarea value={notes[report.id] ?? report.staff_note ?? ""} maxLength={1000} rows={2} onChange={event => setNotes(current => ({ ...current, [report.id]: event.target.value }))} placeholder="Ghi lại việc đã xem xét và hướng xử lý" className="mt-1 w-full rounded-md border px-3 py-2" /></label>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busyId === report.id} onClick={() => void update(report, "reviewing")}>Đang xem xét</Button><Button size="sm" disabled={busyId === report.id} onClick={() => void update(report, "resolved")}>Đã xử lý</Button><Button size="sm" variant="outline" disabled={busyId === report.id} onClick={() => void update(report, "dismissed")}>Không vi phạm</Button></div>
    </article>)}
    {!loading && !error && !items.length && <p className="rounded-xl border bg-white p-5 text-sm text-stone-500">Chưa có báo cáo chat.</p>}
  </section>;
}

function chatReportReason(reason: string) {
  return ({ spam: "Spam hoặc quảng cáo", harassment: "Quấy rối hoặc xúc phạm", fraud: "Lừa đảo", unsafe: "Nội dung không an toàn", other: "Lý do khác" } as Record<string, string>)[reason] || reason;
}
function chatReportStatus(status: string) {
  return ({ submitted: "Mới gửi", reviewing: "Đang xem xét", resolved: "Đã xử lý", dismissed: "Không vi phạm" } as Record<string, string>)[status] || status;
}


const emptyShippingVoucher = { code: "", discount_percent: "", days: "", max_uses: "" };
const shippingVoucherFields = [
  { key: "code", label: "Mã voucher", maxLength: 40 },
  { key: "discount_percent", label: "Mức giảm phí giao (%)", min: 1, max: 100 },
  { key: "days", label: "Số ngày hiệu lực", min: 1, max: 365 },
  { key: "max_uses", label: "Giới hạn lượt dùng", min: 1, max: 1_000_000 },
] as const;

function AdminShippingVouchers() {
  const [vouchers, setVouchers] = useState<AdminShippingVoucher[]>([]);
  const [draft, setDraft] = useState(emptyShippingVoucher);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function update(action?: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      if (action) await action();
      setVouchers(await getAdminShippingVouchers());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được voucher vận chuyển.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void update(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  return <section className="space-y-4">
    <form className="space-y-4 rounded-xl border bg-white p-5" onSubmit={event => {
      event.preventDefault();
      if (busy) return;
      void update(async () => {
        await createAdminShippingVoucher({ code: draft.code.trim(), discount_percent: Number(draft.discount_percent),
          days: Number(draft.days), max_uses: Number(draft.max_uses) });
        setDraft(emptyShippingVoucher);
      });
    }}>
      <h2 className="font-semibold">Phát hành voucher vận chuyển</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {shippingVoucherFields.map(field => <label key={field.key} className="space-y-1 text-sm">
          <span>{field.label}</span>
          <input required disabled={busy} value={draft[field.key]} className="block w-full rounded-lg border px-3 py-2"
            {...("maxLength" in field ? { maxLength: field.maxLength, type: "text" }
              : { type: "number", min: field.min, max: field.max, step: 1 })}
            onChange={event => setDraft(current => ({ ...current, [field.key]: event.target.value }))} />
        </label>)}
      </div>
      <Button type="submit" disabled={busy}>Phát hành</Button>
    </form>
    {!!error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-semibold">Voucher đã phát hành</h2>
      <Button type="button" variant="outline" disabled={busy} onClick={() => void update()}>{busy ? "Đang xử lý…" : "Tải lại voucher"}</Button>
    </div>
    {!busy && !error && !vouchers.length && <p className="text-sm text-stone-500">Chưa có voucher vận chuyển.</p>}
    {vouchers.map(voucher => <div key={voucher.code} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
      <div>
        <p><strong>{voucher.code}</strong> · Giảm {voucher.discount_percent}% phí giao</p>
        <p className="text-sm text-stone-500">Đã dùng {voucher.use_count}/{voucher.max_uses} · Hết hạn {new Date(voucher.ends_at).toLocaleString("vi-VN")}</p>
      </div>
      <Button type="button" variant="outline" disabled={busy}
        onClick={() => void update(() => setAdminShippingVoucherActive(voucher.code, !voucher.active))}>
        {voucher.active ? "Tắt mã" : "Bật mã"}
      </Button>
    </div>)}
  </section>;
}


function ProductModeration({ product, isAdmin, onUpdate }: {
  product: AdminProduct; isAdmin: boolean; onUpdate: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [editing, setEditing] = useState(false);
  const [history, setHistory] = useState<Awaited<ReturnType<typeof getProductModeration>> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function action(update: boolean) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      if (update) { await onUpdate(reason.trim()); setEditing(false); setReason(""); }
      setHistory(await getProductModeration(product.id));
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Không cập nhật được kiểm duyệt."); }
    finally { setBusy(false); }
  }

  return <article className="space-y-2 py-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><b>{product.name}</b><p className="text-xs text-stone-500">{product.category_name || "Chưa phân loại"} · {product.seller_name || "Quản trị hệ thống"} · {product.stock} {product.unit}</p></div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={product.is_active ? "text-green-800" : "text-stone-600"}>{product.is_active ? "Đang hiển thị" : "Đã ẩn"}</span>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => history ? setHistory(null) : void action(false)}>
          {history ? "Đóng lịch sử" : "Lịch sử kiểm duyệt"}
        </Button>
        {isAdmin && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setEditing(value => !value); setReason(""); }}>
          {product.is_active ? "Tạm ẩn" : "Mở bán lại"}
        </Button>}
      </div>
    </div>
    {!!error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {editing && <form className="flex flex-wrap items-end gap-2 rounded-lg bg-stone-50 p-3" onSubmit={event => {
      event.preventDefault();
      if (reason.trim().length >= 5) void action(true);
    }}>
      <label className="min-w-52 flex-1 text-sm">Lý do {product.is_active ? "tạm ẩn" : "mở bán lại"}
        <input value={reason} disabled={busy} minLength={5} maxLength={500} required
          className="mt-1 block w-full rounded-lg border bg-white px-3 py-2" onChange={event => setReason(event.target.value)} />
      </label>
      <Button type="submit" size="sm" disabled={busy || reason.trim().length < 5}>Xác nhận</Button>
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>Hủy</Button>
    </form>}
    {!!history && <ul className="divide-y rounded-lg bg-stone-50 px-3 text-sm">
      {!history.length && <li className="py-2">Chưa có lịch sử kiểm duyệt.</li>}
      {history.map(event => <li key={event.id} className="py-2">
        <b>{event.is_active ? "Mở bán lại" : "Tạm ẩn"} · {event.actor_name}</b>
        <p>{event.reason} · {new Date(event.created_at).toLocaleString("vi-VN")}</p>
      </li>)}
    </ul>}
  </article>;
}
