"use client";
import { useEffect, useState } from "react";
import { DollarSign, Package, ShoppingCart, Warehouse, AlertCircle, Clock, Eye, PackageCheck, Star } from "lucide-react";
import { SellerLayout } from "@/components/agri/seller-layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useNav } from "@/lib/nav-store";
import { getMyOrders, getMyProfile, getSellerSummary } from "@/lib/api-client";
import { formatPrice } from "@/lib/agri-data";
import { ORDER_STATUS_LABELS, statusLabel } from "@/lib/status-labels";
import { ResubmitCccdModal } from "@/components/agri/resubmit-cccd-modal";

type Summary = {
  products: number;
  inventory_units: number;
  orders: number;
  revenue: number;
  units_sold?: number;
  total_visits?: number;
  total_views?: number;
  completed_paid_orders?: number;
  pending_orders?: number;
  processing_orders?: number;
  review_count?: number;
  average_rating?: number;
  complaint_count?: number;
  seller: {
    farm_name: string;
    status: string;
    review_note: string | null;
    citizen_id?: string | null;
    citizen_card_date?: string | null;
    id_card_front_url?: string | null;
    id_card_back_url?: string | null;
  } | null;
};
type SellerOrder = { id: number; customer_name: string; status: string; total: number; created_at: string };

export function SellerDashboardPage() {
  const navigate = useNav((state) => state.navigate);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [error, setError] = useState("");
  const [needsStore, setNeedsStore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showResubmit, setShowResubmit] = useState(false);
  const canOperateStore = summary?.seller?.status === "approved";

  const loadData = async () => {
    try {
      const profile = await getMyProfile();
      if (profile.role !== "seller") { setNeedsStore(true); return; }
      const [stats, recent] = await Promise.all([getSellerSummary(), getMyOrders()]);
      setSummary(stats);
      setOrders((recent as SellerOrder[]).slice(0, 8));
      setError("");
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Không tải được dữ liệu người bán");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadData(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  if (needsStore) return <SellerLayout><main className="mx-auto max-w-2xl rounded-2xl border bg-white p-6"><h1 className="text-2xl font-bold">Bạn chưa có gian hàng</h1><p className="mt-2 text-sm text-stone-600">Tài khoản hiện tại là tài khoản người mua. Hãy tạo gian hàng để kích hoạt quyền người bán và xem bảng điều khiển.</p><Button className="mt-5" onClick={() => navigate("seller-signup")}>Tạo gian hàng</Button></main></SellerLayout>;
  const metrics = [
    { label: "Doanh thu đơn giao xong đã thanh toán", value: formatPrice(Number(summary?.revenue || 0)), icon: DollarSign, tone: "bg-green-50 text-green-700" },
    { label: "Đơn có sản phẩm của bạn", value: String(summary?.orders || 0), icon: ShoppingCart, tone: "bg-amber-50 text-amber-700" },
    { label: "Sản phẩm đã bán", value: String(summary?.units_sold || 0), icon: PackageCheck, tone: "bg-emerald-50 text-emerald-700" },
    { label: "Lượt truy cập gian hàng", value: String(summary?.total_visits || 0), icon: Eye, tone: "bg-sky-50 text-sky-700" },
    { label: "Lượt xem sản phẩm", value: String(summary?.total_views || 0), icon: Eye, tone: "bg-cyan-50 text-cyan-700" },
    { label: "Điểm đánh giá", value: `${Number(summary?.average_rating || 0).toFixed(1)} ★ · ${summary?.review_count || 0}`, icon: Star, tone: "bg-amber-50 text-amber-700" },
    { label: "Khiếu nại liên quan", value: String(summary?.complaint_count || 0), icon: AlertCircle, tone: "bg-red-50 text-red-700" },
    { label: "Sản phẩm đang bán", value: String(summary?.products || 0), icon: Package, tone: "bg-lime-50 text-lime-700" },
    { label: "Tổng tồn kho", value: String(summary?.inventory_units || 0), icon: Warehouse, tone: "bg-stone-100 text-stone-700" },
  ];
  return <SellerLayout><main className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-stone-900">Tổng quan cửa hàng</h1>
        <p className="mt-1 text-sm text-stone-500">{summary?.seller?.farm_name || "Thông tin cửa hàng"} · Dữ liệu thực từ hệ thống</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {canOperateStore && <>
          <Button size="sm" className="bg-green-700 hover:bg-green-800" onClick={() => navigate("seller-add-product")}>Đăng sản phẩm</Button>
          <Button size="sm" variant="outline" onClick={() => navigate("seller-orders")}>Quản lý đơn hàng</Button>
        </>}
        <Button size="sm" variant="outline" onClick={() => navigate("seller-revenue")}>Doanh thu &amp; biểu đồ</Button>
      </div>
    </div>
    {loading && <p className="text-sm text-stone-500">Đang tải…</p>}{error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {summary?.seller?.status === "pending" && (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
        <div className="flex items-center gap-2">
          <Clock className="size-5 text-amber-600" />
          <b className="text-sm text-amber-900">Hồ sơ người bán đang chờ Ban quản trị duyệt</b>
        </div>
        <p className="mt-1 text-xs text-amber-800">
          Bạn có thể xem thông tin cửa hàng. Đăng sản phẩm và xử lý đơn hàng sẽ mở sau khi hồ sơ được phê duyệt.
        </p>
      </div>
    )}
    {summary?.seller?.status === "needs_update" && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4"><b className="text-sm text-amber-900">Hồ sơ cần bổ sung</b><p className="mt-1 text-xs text-amber-800">{summary.seller.review_note || "Vui lòng cập nhật hồ sơ CCCD hoặc giấy tờ ATTP theo yêu cầu."}</p><Button size="sm" variant="outline" className="mt-3" onClick={() => navigate("seller-profile")}>Cập nhật hồ sơ</Button></div>}
    {summary?.seller?.status === "suspended" && <div className="rounded-xl border border-red-300 bg-red-50 p-4"><b className="text-sm text-red-900">Gian hàng đang tạm khóa</b><p className="mt-1 text-xs text-red-800">{summary.seller.review_note || "Liên hệ quản trị viên để biết thêm thông tin."}</p></div>}
    {summary?.seller?.status === "rejected" && (
      <div className="rounded-xl border border-red-300 bg-red-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <AlertCircle className="size-5 text-red-600" />
              <b className="text-sm text-red-900">Hồ sơ Căn cước công dân chưa được duyệt</b>
            </div>
            <p className="mt-1 text-xs text-red-800">
              {summary.seller.review_note ? `Lý do: ${summary.seller.review_note}` : "Vui lòng kiểm tra lại thông tin và ảnh CCCD."}
            </p>
          </div>
          <Button size="sm" onClick={() => setShowResubmit(true)} className="bg-red-600 hover:bg-red-700 text-white">
            Cập nhật lại CCCD
          </Button>
        </div>
      </div>
    )}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{metrics.map((metric) => <section key={metric.label} className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-xs hover:shadow-md transition-shadow"><div className={`mb-3 inline-flex size-10 items-center justify-center rounded-xl ${metric.tone}`}><metric.icon className="size-5"/></div><div className="text-2xl font-bold text-stone-900">{metric.value}</div><div className="mt-0.5 text-xs text-stone-500">{metric.label}</div></section>)}</div>
    <section className="rounded-2xl border bg-white p-5"><h2 className="mb-4 text-lg font-bold">Đơn gần đây</h2>{!loading && orders.length === 0 && <p className="text-sm text-stone-500">Chưa có đơn chứa sản phẩm của cửa hàng.</p>}<div className="divide-y">{orders.map((order) => <div key={order.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><b>Đơn #{order.id}</b><div className="text-xs text-stone-500">{order.customer_name} · {new Date(order.created_at).toLocaleString("vi-VN")}</div></div><div className="flex items-center gap-3"><Badge>{statusLabel(ORDER_STATUS_LABELS, order.status)}</Badge><b>{formatPrice(Number(order.total))}</b></div></div>)}</div></section>

    <ResubmitCccdModal
      isOpen={showResubmit}
      onClose={() => setShowResubmit(false)}
      onSuccess={() => void loadData()}
      initialCitizenId={summary?.seller?.citizen_id}
      initialCitizenCardDate={summary?.seller?.citizen_card_date}
      initialFrontUrl={summary?.seller?.id_card_front_url}
      initialBackUrl={summary?.seller?.id_card_back_url}
      currentReviewNote={summary?.seller?.review_note}
    />
  </main></SellerLayout>;
}
