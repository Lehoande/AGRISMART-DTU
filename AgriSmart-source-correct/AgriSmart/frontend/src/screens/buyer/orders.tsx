"use client";
import { deferEffect } from "@/lib/defer-effect";
import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, ChevronRight, Clock, CreditCard, Home as HomeIcon, Package, Star, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { BuyerHeader } from "@/components/agri/buyer-header";
import { BuyerSellerChatButton } from "@/components/agri/buyer-seller-chat";
import { DeliveryJourneyMap, type DeliveryOrigin } from "@/components/agri/delivery-journey-map";
import { useToast } from "@/hooks/use-toast";
import { useNav } from "@/lib/nav-store";
import { formatPrice } from "@/lib/agri-data";
import { useCart } from "@/lib/cart-store";
import { mapApiProduct } from "@/lib/product-mapper";
import { cancelOrder, getApiProduct, getBuyerPoints, getBuyerStats, getBuyerShipments, type BuyerPoints, type BuyerShipment, type BuyerStats, deleteMyReview, getMyOrders, getMyProductReview, getOrderDetail, startPayment, submitReview } from "@/lib/api-client";
import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, statusLabel } from "@/lib/status-labels";

type OrderItem = { product_id: number; product_name: string; unit_price: number; quantity: number; image_url?: string | null; seller_id?: number | null; seller_name?: string | null; batches?: Array<{ batch_code: string; harvest_date?: string; expiry_date?: string | null; quantity: number }> };
type Order = { id: number; status: string; total: number; payment_method: string; payment_status: string; bank_transfer_claimed_at?: string | null; cancellation_reason?: string | null; created_at: string; shipping_address?: string | null; delivery_origins?: DeliveryOrigin[]; items: OrderItem[]; history?: Array<{ from_status: string | null; to_status: string; created_at: string }> };
const STATUS_LABELS = ORDER_STATUS_LABELS;
const money = (value: number | string) => formatPrice(Number(value || 0));
const date = (value: string) => new Date(value).toLocaleString("vi-VN");

function useSelectedOrder(refresh = 0) {
  const orderId = useNav((state) => state.selectedOrderId);
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(Boolean(orderId));
  const [error, setError] = useState("");
  useEffect(() => {
    if (!orderId) return;
    let active = true;
    getOrderDetail(orderId).then((value) => { if (active) { setOrder(value as Order); setError(""); } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Không tải được đơn hàng"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [orderId, refresh]);
  return { order, loading, error };
}

const cancellationReasons = ["Muốn đổi sản phẩm", "Không còn nhu cầu", "Đặt nhầm đơn", "Lý do khác"];
const cancellationWindow = "Thời gian xử lý yêu cầu hủy tối đa 1 ngày làm việc.";

export function BuyerOrdersPage() {
  const navigate = useNav((state) => state.navigate);
  const { toast } = useToast();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reordering, setReordering] = useState<number | null>(null);
  const [points, setPoints] = useState<BuyerPoints | null>(null);
  const [buyerStats, setBuyerStats] = useState<BuyerStats | null>(null);
  const [pointsOpen, setPointsOpen] = useState(false);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelChoice, setCancelChoice] = useState("");
  const [cancelDetails, setCancelDetails] = useState("");
  const cancelReason = cancelChoice === "Lý do khác" ? cancelDetails.trim() : cancelChoice;
  useEffect(() => {
    let active = true;
    void getBuyerPoints().then(row => { if (active) setPoints(row); }).catch(() => {});
    void getBuyerStats().then(row => { if (active) setBuyerStats(row); }).catch(() => {});
    getMyOrders("buyer").then((rows) => { if (active) setOrders(rows as Order[]); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Không tải được đơn hàng"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const reorder = async (order: Order) => {
    if (reordering !== null) return;
    setReordering(order.id);
    try {
      const latest = await Promise.allSettled(order.items.map(item => getApiProduct(item.product_id)));
      let added = 0;
      for (const [index, result] of latest.entries()) {
        if (result.status !== "fulfilled") continue;
        const product = mapApiProduct(result.value);
        const cart = useCart.getState();
        const inCart = cart.items.find(item => item.product.id === product.id)?.quantity ?? 0;
        const quantity = Math.min(Number(order.items[index].quantity), Math.max(0, Number(product.stock) - inCart));
        if (quantity > 0) { cart.addItem(product, quantity); added += quantity; }
      }
      if (!added) throw new Error("Các mặt hàng trong đơn hiện không đủ tồn kho để thêm vào giỏ.");
      const wanted = order.items.reduce((total, item) => total + Number(item.quantity), 0);
      if (added < wanted) toast({ title: "Đã thêm phần còn hàng", description: "Một số mặt hàng đã hết hoặc thiếu số lượng." });
      navigate("buyer-cart");
    } catch (reason) {
      toast({ title: "Chưa thể mua lại", description: reason instanceof Error ? reason.message : "Hãy thử lại.", variant: "destructive" });
    } finally { setReordering(null); }
  };
  const retryPayment = async (order: Order) => {
    try {
      const result = await startPayment(order.id, order.payment_method as "vnpay" | "momo");
      window.location.assign(result.payment_url);
    } catch (reason) {
      toast({ title: "Chưa thể khởi tạo thanh toán", description: reason instanceof Error ? reason.message : "Kiểm tra cấu hình cổng thanh toán rồi thử lại.", variant: "destructive" });
    }
  };
  const cancel = async (order: Order) => {
    if (!cancelReason || cancellingId !== null) return;
    setCancellingId(order.id);
    try {
      const result = await cancelOrder(order.id, cancelReason);
      setOrders(current => current.map(row => row.id === order.id ? { ...row, status: "cancelled", payment_status: result.payment_status, cancellation_reason: cancelReason } : row));
      setCancelTarget(null);
      toast({ title: `Đã hủy đơn #${order.id}`, description: cancellationWindow });
      void getBuyerPoints().then(setPoints).catch(() => {});
    }
    catch (reason) { toast({ title: "Không thể hủy đơn", description: reason instanceof Error ? reason.message : "Đơn có thể đã được xử lý.", variant: "destructive" }); }
    finally { setCancellingId(null); }
  };
  return <div className="min-h-screen bg-stone-50 pb-20"><BuyerHeader /><main className="mx-auto max-w-5xl px-4 py-8">
    <Dialog open={!!cancelTarget} onOpenChange={open => { if (!open && cancellingId === null) setCancelTarget(null); }}>
      <DialogContent>
        <DialogTitle>Hủy đơn #{cancelTarget?.id}</DialogTitle>
        <DialogDescription>{cancellationWindow}</DialogDescription>
        <label className="grid gap-2 text-sm font-medium">Lý do hủy đơn
          <select value={cancelChoice} disabled={cancellingId !== null} className="rounded-md border bg-white p-2"
            onChange={event => setCancelChoice(event.target.value)}>
            <option value="">Chọn lý do</option>
            {cancellationReasons.map(reason => <option key={reason}>{reason}</option>)}
          </select>
        </label>
        {cancelChoice === "Lý do khác" && <Textarea aria-label="Lý do khác" placeholder="Nhập lý do"
          value={cancelDetails} maxLength={500} disabled={cancellingId !== null} onChange={event => setCancelDetails(event.target.value)} />}
        {cancelTarget?.payment_status === "paid" && <p className="text-sm text-stone-600">Khoản thanh toán sẽ chờ AgriSmart xử lý hoàn tiền.</p>}
        <DialogFooter>
          <Button variant="outline" disabled={cancellingId !== null} onClick={() => setCancelTarget(null)}>Quay lại</Button>
          <Button variant="destructive" disabled={!cancelReason || cancellingId !== null}
            onClick={() => { if (cancelTarget) void cancel(cancelTarget); }}>Xác nhận hủy đơn</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <div className="mb-6 flex items-center gap-2 text-xs text-stone-500"><button onClick={() => navigate("buyer-home")}><HomeIcon className="mr-1 inline size-3.5" />Trang chủ</button><ChevronRight className="size-3" /><span className="font-semibold text-stone-900">Đơn hàng</span></div>
    <h1 className="mb-1 text-3xl font-bold">Đơn hàng của tôi</h1><p className="mb-6 text-sm text-stone-500">Dữ liệu và trạng thái lấy từ hệ thống đơn hàng.</p>
    {buyerStats && <section className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Thống kê mua hàng">
      {[['Tổng đơn', buyerStats.orders], ['Đã hoàn tất', buyerStats.completed_orders], ['Đang giao', buyerStats.shipping_orders], ['Đã chi (đơn đã giao và thanh toán)', money(buyerStats.total_spent)]].map(([label, value]) => <div key={String(label)} className="rounded-xl border bg-white p-4"><p className="text-xs text-stone-500">{label}</p><b className="mt-1 block text-lg text-green-800">{value}</b></div>)}
      <div className="rounded-xl border bg-white p-4 sm:col-span-2 lg:col-span-4"><h2 className="mb-3 font-semibold">Chi tiêu theo tháng</h2>{buyerStats.monthly.length ? <div className="space-y-2">{buyerStats.monthly.slice(-6).map(row => { const max = Math.max(...buyerStats.monthly.map(item => item.spent), 1); return <div key={row.label} className="grid grid-cols-[5rem_1fr_auto] items-center gap-3 text-xs"><span>{row.label}</span><div className="h-2 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-green-600" style={{ width: `${Math.max(0, Math.min(100, row.spent / max * 100))}%` }} /></div><b>{money(row.spent)}</b></div>; })}</div> : <p className="text-sm text-stone-500">Chưa có đơn hàng đã giao và thanh toán để thống kê.</p>}</div>
      <div className="rounded-xl border bg-white p-4 sm:col-span-2 lg:col-span-4"><h2 className="mb-2 font-semibold">Danh mục đã mua</h2>{buyerStats.top_categories.length ? <div className="flex flex-wrap gap-2">{buyerStats.top_categories.map(row => <Badge key={row.category_name} variant="outline">{row.category_name} · {row.units} sản phẩm</Badge>)}</div> : <p className="text-sm text-stone-500">Chưa có đơn hoàn tất để thống kê danh mục.</p>}</div>
    </section>}
    {!!points && <section className="mb-5 rounded-xl border bg-white p-4">
      <div className="flex items-center justify-between gap-3"><b>Điểm AgriSmart · {points.balance} điểm</b>
        <Button variant="outline" size="sm" onClick={() => setPointsOpen(value => !value)}>{pointsOpen ? "Đóng lịch sử" : "Lịch sử điểm"}</Button>
      </div>
      {pointsOpen && <ul className="mt-3 divide-y text-sm">
        {!points.history.length && <li>Chưa có giao dịch điểm.</li>}
        {points.history.map(row => <li key={row.id} className="flex justify-between gap-2 py-2">
          <button type="button" className="text-green-800" onClick={() => navigate("buyer-order-tracking", { orderId: String(row.order_id) })}>
            Đơn #{row.order_id} · {date(row.created_at)}
          </button><span>{row.points > 0 ? "+" : ""}{row.points} điểm</span>
        </li>)}
      </ul>}
    </section>}
    {loading && <p className="text-sm text-stone-500">Đang tải đơn hàng…</p>}{error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {!loading && !error && orders.length === 0 && <p className="rounded-xl bg-white p-6 text-stone-500">Bạn chưa có đơn hàng.</p>}
    <div className="space-y-4">{orders.map((order) => <article key={order.id} className="rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="font-bold">Đơn #{order.id} <Badge className="ml-2">{statusLabel(STATUS_LABELS, order.status)}</Badge></div><div className="mt-1 text-xs text-stone-500">{date(order.created_at)} · {statusLabel(PAYMENT_METHOD_LABELS, order.payment_method)} · {order.status === "cancelled" && order.payment_status === "paid" ? "Chờ hoàn tiền" : statusLabel(PAYMENT_STATUS_LABELS, order.payment_status)}</div>{order.status === "cancelled" && order.cancellation_reason && <p className="mt-1 text-xs text-stone-600">Lý do hủy · {order.cancellation_reason}</p>}{order.status !== "cancelled" && order.payment_method === "banking" && order.payment_status === "unpaid" && order.bank_transfer_claimed_at && <p className="mt-1 text-xs font-medium text-amber-700">Bạn đã báo chuyển khoản · Đang chờ đối soát</p>}</div><div className="text-right font-bold text-green-700">{money(order.total)}</div></div>
      <div className="my-4 space-y-2">{(order.items || []).map((item) => <div key={item.product_id} className="flex items-center gap-3 rounded-lg bg-stone-50 p-2"><img className="size-12 rounded object-cover" src={item.image_url || "/logo.svg"} alt=""/><div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{item.product_name}</div><div className="text-xs text-stone-500">{item.quantity} × {money(item.unit_price)}</div>{!!item.batches?.length && <div className="mt-1 text-xs text-green-800">Lô truy xuất · {item.batches.map(batch => `${batch.batch_code} (${batch.quantity})`).join(", ")}</div>}</div></div>)}</div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => navigate("buyer-order-tracking", { orderId: String(order.id) })}><Truck className="mr-1 size-4"/>Theo dõi</Button>{Array.from(new Map((order.items || []).filter(item => item.seller_id).map(item => [Number(item.seller_id), { id: Number(item.seller_id), name: item.seller_name || "người bán" }])).values()).map(seller => <BuyerSellerChatButton key={seller.id} size="sm" variant="outline" orderId={order.id} sellerId={seller.id}>Nhắn {seller.name}</BuyerSellerChatButton>)}{order.payment_status !== "paid" && order.status === "pending" && ["vnpay", "momo"].includes(order.payment_method) && <Button size="sm" onClick={() => void retryPayment(order)}><CreditCard className="mr-1 size-4"/>Thanh toán lại</Button>}{order.status === "completed" && <Button variant="outline" size="sm" onClick={() => navigate("buyer-review", { orderId: String(order.id) })}><Star className="mr-1 size-4"/>Đánh giá</Button>}{order.status === "pending" && <Button variant="outline" size="sm" disabled={cancellingId !== null} onClick={() => { setCancelChoice(""); setCancelDetails(""); setCancelTarget(order); }}>{cancellingId === order.id ? "Đang hủy…" : "Hủy đơn"}</Button>}{["completed", "cancelled"].includes(order.status) && <Button variant="outline" size="sm"
        disabled={reordering !== null} onClick={() => void reorder(order)}>{reordering === order.id ? "Đang kiểm tra…" : "Mua lại"}</Button>}<Button variant="outline" size="sm" onClick={() => navigate("buyer-complaint", { orderId: String(order.id) })}>Hỗ trợ đơn hàng</Button></div>
    </article>)}</div>
  </main></div>;
}

const carrierLabels: Record<string, string> = {
  ready_to_pick: "Chờ lấy hàng", picking: "Đang đến lấy hàng", picked: "Đã lấy hàng", storing: "Đang ở kho",
  sorting: "Đang phân loại", transporting: "Đang vận chuyển", delivering: "Đang giao", delivered: "Đã giao",
  delivery_fail: "Giao chưa thành công", waiting_to_return: "Chờ trả về", returning: "Đang trả về",
  returned: "Đã trả về", cancel: "Vận đơn đã hủy", exception: "Hãng giao hàng báo sự cố",
};

export function BuyerOrderTrackingPage() {
  const navigate = useNav((state) => state.navigate);
  const [refresh, setRefresh] = useState(0);
  const { order, loading, error } = useSelectedOrder(refresh);
  const [shipments, setShipments] = useState<BuyerShipment[]>([]);
  const [shipmentError, setShipmentError] = useState("");
  const orderId = order?.id;
  const orderStatus = order?.status;
  useEffect(() => {
    if (!orderId || orderStatus === "completed" || orderStatus === "cancelled") return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") setRefresh(value => value + 1);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [orderId, orderStatus]);
  useEffect(() => deferEffect(() => {
    if (!orderId) return;
    let active = true;
    setShipmentError("");
    void getBuyerShipments(orderId).then(rows => { if (active) setShipments(rows); })
      .catch(reason => { if (active) setShipmentError(reason instanceof Error ? reason.message : "Chưa tải được thông tin vận chuyển."); });
    return () => { active = false; };
  }), [orderId, refresh]);
  return <div className="min-h-screen bg-stone-50 pb-20"><BuyerHeader/><main className="mx-auto max-w-4xl space-y-5 px-4 py-8">
    <Button variant="ghost" onClick={() => navigate("buyer-orders")}><ArrowLeft className="mr-2 size-4"/>Quay lại đơn hàng</Button>
    {loading && <p className="text-sm text-stone-500">Đang tải…</p>}{error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {order && <><section className="rounded-2xl border bg-white p-6"><div className="flex flex-wrap justify-between gap-3"><div><h1 className="text-2xl font-bold">Theo dõi đơn #{order.id}</h1><p className="mt-1 text-sm text-stone-500">Đặt lúc {date(order.created_at)}</p></div><Badge>{statusLabel(STATUS_LABELS, order.status)}</Badge></div><p className="mt-4 font-bold text-green-700">Tổng tiền: {money(order.total)}</p></section>
      {order.status === "shipping" && order.shipping_address?.trim() &&
        <DeliveryJourneyMap key={order.id} address={order.shipping_address} origins={order.delivery_origins}/>}
      <section className="space-y-3 rounded-2xl border bg-white p-6">
        <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-bold">Hành trình vận chuyển</h2>
          <Button size="sm" variant="outline" onClick={() => setRefresh(value => value + 1)}>Tải lại</Button></div>
        {!!shipmentError && <p role="alert" className="text-sm text-red-700">{shipmentError}</p>}
        {!shipments.length && !shipmentError && <p className="text-sm text-stone-500">Chưa có vận đơn cập nhật.</p>}
        {shipments.map((row, index) => <div key={index} className="space-y-2 rounded-xl border p-4 text-sm">
          <b>{row.seller_name}</b>
          {!!row.tracking_number && <p>{row.carrier} · {row.tracking_number}</p>}
          {!!row.carrier_status && <p className="font-semibold text-green-800"><Truck className="mr-2 inline size-4"/>{carrierLabels[row.carrier_status] ?? "Hãng giao hàng đã cập nhật"}</p>}
          {!!row.estimated_delivery_at && row.carrier_status !== "delivered" && <p>Dự kiến giao · {date(row.estimated_delivery_at)}</p>}
          {!!row.carrier_history?.length && <ol className="ml-1 space-y-3 border-l-2 border-green-200 pl-4">{[...row.carrier_history].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map((event, i) =>
            <li className="relative before:absolute before:-left-[22px] before:top-1.5 before:size-2.5 before:rounded-full before:bg-green-600" key={i}><div className="font-medium">{carrierLabels[event.status] ?? "Hãng giao hàng đã cập nhật"}</div><time className="text-xs text-stone-500" dateTime={event.at}>{date(event.at)}</time></li>)}</ol>}
        </div>)}
      </section>
      <section className="rounded-2xl border bg-white p-6"><h2 className="mb-4 text-lg font-bold">Lịch sử trạng thái</h2>{order.history?.length ? <ol className="space-y-4">{order.history.map((entry, i) => <li key={`${entry.to_status}-${i}`} className="flex items-start gap-3"><div className="mt-1 rounded-full bg-green-100 p-2"><CheckCircle2 className="size-4 text-green-700"/></div><div><div className="font-semibold">{STATUS_LABELS[entry.to_status] || entry.to_status}</div><div className="text-xs text-stone-500">{date(entry.created_at)}</div></div></li>)}</ol> : <p className="text-sm text-stone-500"><Clock className="mr-2 inline size-4"/>Chưa có lịch sử cập nhật.</p>}</section>
      <section className="rounded-2xl border bg-white p-6"><h2 className="mb-4 text-lg font-bold">Sản phẩm</h2>{order.items?.map((item) => <div key={item.product_id} className="flex items-start gap-3 border-b py-3 last:border-0"><Package className="mt-1 size-5 text-stone-400"/><div className="flex-1"><div>{item.product_name} × {item.quantity}</div>{!!item.batches?.length && <div className="mt-1 text-xs text-green-800">Lô truy xuất · {item.batches.map(batch => `${batch.batch_code} (${batch.quantity})${batch.harvest_date ? ` · thu hoạch ${String(batch.harvest_date).slice(0, 10)}` : ""}${batch.expiry_date ? ` · hạn ${String(batch.expiry_date).slice(0, 10)}` : ""}`).join("; ")}</div>}</div><b>{money(item.unit_price * item.quantity)}</b></div>)}</section></>}
  </main></div>;
}

export function BuyerReviewPage() {
  const navigate = useNav((state) => state.navigate);
  const { toast } = useToast();
  const { order, loading, error } = useSelectedOrder();
  const [productId, setProductId] = useState("");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [existingReview, setExistingReview] = useState<{id:number;rating:number;comment:string|null}|null>(null);
  const selectedProductId = productId || (order?.items?.[0] ? String(order.items[0].product_id) : "");
  useEffect(() => {
    if (!selectedProductId) return;
    let active = true;
    getMyProductReview(selectedProductId).then((review) => { if (active) { setExistingReview(review); setRating(review?.rating || 5); setComment(review?.comment || ""); } }).catch(() => undefined);
    return () => { active = false; };
  }, [selectedProductId]);
  const send = async () => {
    if (!selectedProductId) return;
    setSaving(true);
    try { await submitReview(selectedProductId, { rating, comment }); setSubmitted(true); }
    catch (reason) { toast({ title: "Không gửi được đánh giá", description: reason instanceof Error ? reason.message : "Chỉ đánh giá được sản phẩm trong đơn đã hoàn tất.", variant: "destructive" }); }
    finally { setSaving(false); }
  };
  const removeReview = async () => {
    if (!existingReview || !window.confirm("Xóa đánh giá của bạn?")) return;
    setSaving(true);
    try { await deleteMyReview(existingReview.id); setExistingReview(null); setRating(5); setComment(""); toast({ title: "Đã xóa đánh giá" }); }
    catch (reason) { toast({ title: "Không xóa được đánh giá", description: reason instanceof Error ? reason.message : "Thử lại sau.", variant: "destructive" }); }
    finally { setSaving(false); }
  };
  return <div className="min-h-screen bg-stone-50 pb-20"><BuyerHeader/><main className="mx-auto max-w-2xl px-4 py-8">
    <Button variant="ghost" onClick={() => navigate("buyer-orders")}><ArrowLeft className="mr-2 size-4"/>Đơn hàng</Button>
    <section className="mt-4 rounded-2xl border bg-white p-6"><h1 className="text-2xl font-bold">Đánh giá sản phẩm</h1>{loading && <p className="py-4">Đang tải…</p>}{error && <p role="alert" className="py-4 text-red-700">{error}</p>}
      {order && !submitted && <div className="mt-5 space-y-5"><p className="text-sm text-stone-500">Đơn #{order.id} · {statusLabel(STATUS_LABELS, order.status)}</p><label className="block text-sm font-semibold">Sản phẩm<select className="mt-1 w-full rounded-lg border p-2" value={selectedProductId} onChange={(e) => setProductId(e.target.value)}>{order.items?.map((item) => <option key={item.product_id} value={item.product_id}>{item.product_name}</option>)}</select></label>{existingReview&&<p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">Bạn đã đánh giá sản phẩm này. Có thể cập nhật hoặc xóa đánh giá.</p>}<div><div className="mb-2 text-sm font-semibold">Đánh giá sao</div><div className="flex gap-2">{[1,2,3,4,5].map((star) => <button key={star} type="button" aria-label={`${star} sao`} onClick={() => setRating(star)}><Star className={`size-8 ${star <= rating ? "fill-amber-400 text-amber-400" : "text-stone-300"}`}/></button>)}</div></div><Textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Nhận xét (không bắt buộc)"/><div className="flex gap-2"><Button disabled={saving || order.status !== "completed"} onClick={send}>{saving ? "Đang lưu…" : existingReview ? "Cập nhật đánh giá" : "Gửi đánh giá"}</Button>{existingReview&&<Button variant="outline" disabled={saving} onClick={()=>void removeReview()}>Xóa đánh giá</Button>}</div>{order.status !== "completed" && <p className="text-xs text-amber-700">Chỉ đánh giá được đơn đã hoàn tất.</p>}</div>}
      {submitted && <p className="mt-5 rounded-lg bg-green-50 p-4 text-green-800"><CheckCircle2 className="mr-2 inline size-5"/>Đánh giá đã được lưu.</p>}
    </section>
  </main></div>;
}
