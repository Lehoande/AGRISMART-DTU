"use client";
import { deferEffect } from "@/lib/defer-effect";
import { useEffect, useState } from "react";
import { BarChart3, Download, Eye, PackageCheck, ShoppingBag, Wallet } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SellerLayout } from "@/components/agri/seller-layout";
import { formatPrice } from "@/lib/agri-data";
import {
  getSellerWebOrders,
  getSellerSummary,
  getSellerTraffic,
  getSellerSales,
  getSellerPayouts,
  getSellerVouchers,
  createSellerVoucher,
  setSellerVoucherActive,
  getSellerRevenueAnalytics,
  getSellerVisitAnalytics,
  type SellerRevenueAnalytics,
  type SellerVisitAnalytics,
  type SellerVoucher,
  type AdminSellerPayout,
  type SellerWebOrder,
} from "@/lib/api-client";
import { ORDER_STATUS_LABELS, statusLabel } from "@/lib/status-labels";

type Summary = { revenue: number; orders: number; units_sold?: number; total_visits?: number };

export function SellerRevenuePage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [orders, setOrders] = useState<SellerWebOrder[]>([]);
  const [error, setError] = useState("");
  const [revPeriod, setRevPeriod] = useState<"month" | "quarter" | "year">("month");
  const [revData, setRevData] = useState<SellerRevenueAnalytics | null>(null);
  const [revError, setRevError] = useState("");
  const [visitPeriod, setVisitPeriod] = useState<"day" | "month">("day");
  const [visitData, setVisitData] = useState<SellerVisitAnalytics | null>(null);
  const [visitError, setVisitError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([getSellerSummary(), getSellerWebOrders()]).then(([data, rows]) => {
      if (active) { setSummary(data); setOrders(rows); }
    }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Không tải được doanh thu"); });
    return () => { active = false; };
  }, []);

  useEffect(() => deferEffect(() => {
    let active = true;
    setRevError("");
    void getSellerRevenueAnalytics(revPeriod)
      .then((data) => { if (active) setRevData(data); })
      .catch((reason) => { if (active) setRevError(reason instanceof Error ? reason.message : "Không tải được thống kê doanh thu."); });
    return () => { active = false; };
  }), [revPeriod]);

  useEffect(() => deferEffect(() => {
    let active = true;
    setVisitError("");
    void getSellerVisitAnalytics(visitPeriod)
      .then((data) => { if (active) setVisitData(data); })
      .catch((reason) => { if (active) setVisitError(reason instanceof Error ? reason.message : "Không tải được thống kê lượt truy cập."); });
    return () => { active = false; };
  }), [visitPeriod]);
  const [days, setDays] = useState(30);
  const [sales, setSales] = useState<Awaited<ReturnType<typeof getSellerSales>>>([]);
  const [traffic, setTraffic] = useState<Awaited<ReturnType<typeof getSellerTraffic>> | null>(null);
  const [reportError, setReportError] = useState("");
  const [payouts, setPayouts] = useState<AdminSellerPayout[]>([]);
  const [payoutError, setPayoutError] = useState("");
  useEffect(() => deferEffect(() => {
    let active = true;
    setSales([]); setTraffic(null); setReportError("");
    void Promise.all([getSellerSales(days), getSellerTraffic(days)]).then(([rows, metrics]) => {
      if (active) { setSales(rows); setTraffic(metrics); }
    }).catch(reason => { if (active) setReportError(reason instanceof Error ? reason.message : "Không tải được báo cáo."); });
    return () => { active = false; };
  }), [days]);
  useEffect(() => {
    let active = true;
    void getSellerPayouts().then(rows => { if (active) setPayouts(rows); })
      .catch(reason => { if (active) setPayoutError(reason instanceof Error ? reason.message : "Không tải được chi trả."); });
    return () => { active = false; };
  }, []);
  const exportCsv = () => {
    const lines = [["Mã đơn", "Ngày tạo", "Trạng thái", "Tổng đơn"], ...orders.map((order) => [order.id, new Date(order.created_at).toLocaleDateString("vi-VN"), order.status, order.seller_subtotal])];
    const csv = "\uFEFF" + lines.map((line) => line.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "doanh-thu-agrismart.csv"; link.click(); URL.revokeObjectURL(url);
  };
  return <SellerLayout><div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Doanh thu & đơn hàng</h1><p className="text-sm text-stone-500">Số liệu từ đơn hàng có sản phẩm của cửa hàng.</p></div><Button variant="outline" onClick={exportCsv}><Download className="mr-2 size-4"/>Xuất CSV</Button></div>
    {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <div className="mb-5 grid gap-3 sm:grid-cols-3">
      <Card className="p-5">
        <div className="mb-2 flex items-center gap-2 text-sm text-stone-500"><Wallet className="size-4 text-green-700"/>Tổng doanh thu</div>
        <b className="text-2xl text-green-700">{summary ? formatPrice(Number(revData?.totals.revenue ?? summary.revenue)) : "Đang tải…"}</b>
        <p className="mt-1 text-xs text-stone-500">Đơn đã xác nhận, đang giao hoặc hoàn thành.</p>
      </Card>
      <Card className="p-5">
        <div className="mb-2 flex items-center gap-2 text-sm text-stone-500"><ShoppingBag className="size-4 text-green-700"/>Tổng đơn hàng</div>
        <b className="text-2xl">{revData?.totals.orders ?? summary?.orders ?? "Đang tải…"}</b>
        <p className="mt-1 text-xs text-stone-500">Đơn chứa ít nhất một sản phẩm của cửa hàng.</p>
      </Card>
      <Card className="p-5">
        <div className="mb-2 flex items-center gap-2 text-sm text-stone-500"><PackageCheck className="size-4 text-green-700"/>Sản phẩm đã bán</div>
        <b className="text-2xl">{revData?.totals.units_sold ?? summary?.units_sold ?? "Đang tải…"}</b>
        <p className="mt-1 text-xs text-stone-500">Tổng số lượng sản phẩm từ các đơn hợp lệ.</p>
      </Card>
    </div>

    <Card className="mb-5 space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="size-5 text-green-700" />
          <h2 className="font-bold">Biểu đồ thống kê doanh thu</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {([["month", "Theo tháng"], ["quarter", "Theo quý"], ["year", "Theo năm"]] as const).map(([key, label]) => (
            <Button key={key} size="sm" variant={revPeriod === key ? "default" : "outline"} onClick={() => setRevPeriod(key)}>
              {label}
            </Button>
          ))}
        </div>
      </div>
      {!!revError && <p role="alert" className="text-sm text-red-700">{revError}</p>}
      {!revData && !revError && <p className="text-sm text-stone-500">Đang tải biểu đồ doanh thu…</p>}
      {!!revData && revData.series.length === 0 && (
        <p className="rounded-lg bg-stone-50 p-6 text-center text-sm text-stone-500">Chưa có dữ liệu doanh thu trong kỳ này.</p>
      )}
      {!!revData && revData.series.length > 0 && (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={revData.series} margin={{ top: 10, right: 16, left: 8, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`} />
              <Tooltip
                formatter={(value: number, name: string) =>
                  name === "revenue" ? [formatPrice(Number(value)), "Doanh thu"] : [value, name]
                }
                labelFormatter={(label) => `Kỳ: ${label}`}
              />
              <Bar dataKey="revenue" name="revenue" fill="#15803d" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>

    <Card className="mb-5 space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Eye className="size-5 text-emerald-700" />
          <h2 className="font-bold">Thống kê lượt truy cập gian hàng</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {([["day", "Theo ngày"], ["month", "Theo tháng"]] as const).map(([key, label]) => (
            <Button key={key} size="sm" variant={visitPeriod === key ? "default" : "outline"} onClick={() => setVisitPeriod(key)}>
              {label}
            </Button>
          ))}
        </div>
      </div>
      {!!visitError && <p role="alert" className="text-sm text-red-700">{visitError}</p>}
      {!visitData && !visitError && <p className="text-sm text-stone-500">Đang tải lượt truy cập…</p>}
      {!!visitData && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Tổng lượt truy cập</div>
              <div className="text-xl font-bold text-stone-900">{visitData.total_visits}</div>
            </div>
            <div className="rounded-xl border bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Lượt truy cập hôm nay</div>
              <div className="text-xl font-bold text-emerald-700">{visitData.today_visits}</div>
            </div>
            <div className="rounded-xl border bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Lượt truy cập tháng này</div>
              <div className="text-xl font-bold text-emerald-700">{visitData.month_visits}</div>
            </div>
          </div>
          {visitData.series.length === 0 ? (
            <p className="rounded-lg bg-stone-50 p-6 text-center text-sm text-stone-500">
              Chưa có lượt truy cập gian hàng được ghi nhận.
            </p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={visitData.series} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip
                    formatter={(value: number, name: string) => [
                      value,
                      name === "visits" ? "Lượt truy cập" : "Khách truy cập",
                    ]}
                    labelFormatter={(label) => `Thời gian: ${label}`}
                  />
                  <Area type="monotone" dataKey="visits" name="visits" stroke="#059669" fill="#a7f3d0" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </>
      )}
    </Card>
    <Card className="mb-5 space-y-3 p-5">
      <h2 className="font-bold">Doanh số và lượt xem</h2>
      <div className="flex flex-wrap gap-2">{[7, 30, 90].map(period =>
        <Button key={period} size="sm" variant={period === days ? "default" : "outline"} onClick={() => setDays(period)}>{period} ngày</Button>)}</div>
      {!!reportError && <p role="alert" className="text-sm text-red-700">{reportError}</p>}
      {!traffic && !reportError && <p className="text-sm">Đang tải báo cáo…</p>}
      {!!traffic && <>
        <p className="font-semibold">Giá trị hàng · {formatPrice(sales.reduce((sum, row) => sum + Number(row.subtotal), 0))}</p>
        <p className="text-sm">{traffic.product_views} lượt xem sản phẩm · {traffic.shop_views} lượt xem gian hàng · {traffic.purchasers}/{traffic.viewers} khách xem có đơn được xác nhận</p>
        <p className="text-xs text-stone-500">Lượt xem chỉ tính khách đã đăng nhập và bật cá nhân hóa.</p>
        <ul className="divide-y text-sm">{sales.map(line => <li key={line.day} className="flex justify-between gap-2 py-2">
          <span>{line.day} · {line.orders} đơn</span><b>{formatPrice(Number(line.subtotal))}</b>
        </li>)}</ul>
      </>}
    </Card>
    <Card className="mb-5 space-y-4 p-5">
      <div>
        <h2 className="font-bold">Đối soát &amp; Lịch sử thanh toán</h2>
        <p className="text-xs text-stone-500">
          Tiền hàng từ đơn đã hoàn tất &amp; thanh toán được Admin giữ trung gian, trừ phí nền tảng và chuyển về tài khoản ngân hàng của gian hàng.
        </p>
      </div>
      {!!payoutError && <p role="alert" className="text-sm text-red-700">{payoutError}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-amber-50/70 p-3">
          <div className="text-xs text-stone-600">Đang chờ thanh toán</div>
          <div className="text-lg font-bold text-amber-800">
            {formatPrice(payouts.reduce((sum, r) => sum + Math.max(0, r.balance), 0))}
          </div>
        </div>
        <div className="rounded-xl border bg-green-50/70 p-3">
          <div className="text-xs text-stone-600">Số tiền đã nhận</div>
          <div className="text-lg font-bold text-green-700">
            {formatPrice(payouts.reduce((sum, r) => sum + r.paid_amount, 0))}
          </div>
        </div>
        <div className="rounded-xl border bg-stone-50 p-3">
          <div className="text-xs text-stone-600">Phí nền tảng đã khấu trừ</div>
          <div className="text-lg font-bold text-stone-800">
            {formatPrice(payouts.reduce((sum, r) => sum + r.fee, 0))}
          </div>
        </div>
      </div>
      {!payouts.length && !payoutError && <p className="text-sm text-stone-500">Chưa có đơn đủ điều kiện đối soát (đơn hoàn tất &amp; đã thanh toán).</p>}
      {payouts.map(row => (
        <div key={row.order_id} className="space-y-1.5 rounded-xl border p-3.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b>Đơn #{row.order_id}</b>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              row.payout_status === "paid"
                ? "bg-green-100 text-green-700"
                : row.payout_status === "prepared"
                  ? "bg-blue-100 text-blue-700"
                  : "bg-amber-100 text-amber-800"
            }`}>
              {row.payout_status === "paid" ? "Đã chuyển tiền" : row.payout_status === "prepared" ? "Đã chuẩn bị chi" : "Chờ Admin đối soát"}
            </span>
          </div>
          <p className="text-stone-700">
            Doanh thu {formatPrice(row.gross)} · Phí nền tảng {formatPrice(row.fee)} · Đã nhận {formatPrice(row.paid_amount)}
          </p>
          <p className="text-xs text-stone-500">
            Giảm do shop tài trợ {formatPrice(row.seller_discount)} · Hàng đã hoàn {formatPrice(row.returned_net)} · {row.balance < 0 ? "Chênh lệch đã chi vượt" : "Còn chờ nhận"} {formatPrice(Math.abs(row.balance))}
          </p>
          {!!row.transfer_reference && (
            <p className="text-xs text-green-700 font-medium">
              Mã giao dịch: {row.transfer_reference}{row.paid_at ? ` · ${new Date(row.paid_at).toLocaleString("vi-VN")}` : ""}
            </p>
          )}
        </div>
      ))}
    </Card>
    <SellerVouchers />
    <Card className="p-5"><h2 className="mb-3 font-bold">Đơn gần đây</h2>{orders.length === 0 ? <p className="text-sm text-stone-500">Chưa có đơn hàng.</p> : <div className="divide-y">{orders.map((order) => <div key={order.id} className="flex justify-between gap-3 py-3 text-sm"><span>#{order.id} · {new Date(order.created_at).toLocaleDateString("vi-VN")} · {statusLabel(ORDER_STATUS_LABELS, order.status)}</span><b>{formatPrice(Number(order.seller_subtotal))}</b></div>)}</div>}</Card>
  </SellerLayout>;
}


const voucherFields = [
  ["code", "Mã voucher", "text"], ["discount_percent", "Giảm (%)", "number"],
  ["starts_on", "Bắt đầu", "date"], ["ends_on", "Kết thúc", "date"], ["max_uses", "Giới hạn lượt dùng", "number"],
] as const;
const emptyVoucher = { code: "", discount_percent: "", starts_on: "", ends_on: "", max_uses: "" };

function SellerVouchers() {
  const [vouchers, setVouchers] = useState<SellerVoucher[]>([]);
  const [draft, setDraft] = useState(emptyVoucher);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load(action?: () => Promise<unknown>) {
    setBusy(true); setError("");
    try { if (action) await action(); setVouchers(await getSellerVouchers()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không tải được mã giảm giá."); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  return <Card className="mb-5 space-y-3 p-5">
    <h2 className="font-bold">Mã giảm giá của gian hàng</h2>
    {!!error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={event => {
      event.preventDefault();
      void load(async () => {
        await createSellerVoucher({ code: draft.code, starts_on: draft.starts_on, ends_on: draft.ends_on,
          discount_percent: Number(draft.discount_percent), max_uses: Number(draft.max_uses) });
        setDraft(emptyVoucher);
      });
    }}>
      {voucherFields.map(([key, label, type]) => <label key={key} className="space-y-1 text-sm">
        <span>{label}</span><input type={type} required disabled={busy} value={draft[key]}
          min={type === "number" ? 1 : undefined} max={key === "discount_percent" ? 100 : undefined}
          className="block w-full rounded-lg border px-3 py-2" onChange={event => setDraft(value => ({ ...value, [key]: event.target.value }))} />
      </label>)}
      <Button type="submit" disabled={busy} className="self-end">Phát hành</Button>
    </form>
    {vouchers.map(item => <div key={item.code} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
      <div><b>{item.code} · {item.discount_percent}%</b><p>{item.starts_on} đến {item.ends_on} · Đã dùng {item.use_count}/{item.max_uses}</p></div>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void load(() => setSellerVoucherActive(item.code, !item.active))}>
        {item.active ? "Tắt mã" : "Bật mã"}
      </Button>
    </div>)}
  </Card>;
}
