"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  getAdminSellerPayouts,
  getAdminSellerPayoutSummary,
  updateAdminSellerPayout,
  type AdminSellerBankSummary,
  type AdminSellerPayout,
} from "@/lib/api-client";

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 2 });

export function AdminPayouts() {
  const [records, setRecords] = useState<AdminSellerPayout[]>([]);
  const [sellers, setSellers] = useState<AdminSellerBankSummary[]>([]);
  const [selectedSellerId, setSelectedSellerId] = useState<number | null>(null);
  const [order, setOrder] = useState("");
  const [fee, setFee] = useState("0");
  const [reference, setReference] = useState("");
  const [expanded, setExpanded] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);

  async function load(orderNumber = order.trim(), sellerId = selectedSellerId) {
    setBusy(true);
    setError("");
    try {
      const [payoutRows, sellerRows] = await Promise.all([
        getAdminSellerPayouts(orderNumber || undefined, sellerId),
        getAdminSellerPayoutSummary(),
      ]);
      setRecords(payoutRows);
      setSellers(sellerRows);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được dữ liệu chi trả.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void load("", null); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function update(item: AdminSellerPayout, action: "prepare" | "record" | "cancel") {
    if (lock.current) return;
    const prompt = action === "cancel"
      ? "Xác nhận khoản này chưa được chuyển cho gian hàng?"
      : action === "record"
        ? `Xác nhận đã chuyển ${money.format(item.prepared_amount)} cho gian hàng?`
        : "Xác nhận khoản thu đã được đối soát và gian hàng chưa nhận khoản này?";
    if (!window.confirm(prompt)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await updateAdminSellerPayout(
        item,
        action,
        action === "prepare"
          ? { fee: Number(fee) }
          : action === "record"
            ? { amount: item.prepared_amount, reference: reference.trim() }
            : {},
      );
      setExpanded("");
      setReference("");
      await load(order.trim(), selectedSellerId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không cập nhật được khoản chi trả.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const totalGross = sellers.reduce((sum, s) => sum + s.gross, 0);
  const totalFee = sellers.reduce((sum, s) => sum + s.fee, 0);
  const totalPending = sellers.reduce((sum, s) => sum + s.pending_amount, 0);
  const totalPaid = sellers.reduce((sum, s) => sum + s.paid_amount, 0);

  return (
    <section className="space-y-6">
      <div>
        <h2 className="font-semibold text-lg">Đối soát chi trả trung gian &amp; Thông tin ngân hàng người bán</h2>
        <p className="text-sm text-stone-600">
          Admin quản lý tiền nhận từ đơn hoàn tất &amp; đã thanh toán, khấu trừ phí nền tảng và xác nhận chuyển tiền thực tế bằng mã giao dịch.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-white p-4">
          <div className="text-xs text-stone-500">Tổng doanh thu hàng hóa</div>
          <div className="text-lg font-bold text-stone-900">{money.format(totalGross)}</div>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <div className="text-xs text-stone-500">Phí nền tảng đã ghi nhận</div>
          <div className="text-lg font-bold text-stone-900">{money.format(totalFee)}</div>
        </div>
        <div className="rounded-xl border bg-amber-50 p-4">
          <div className="text-xs text-amber-800">Đang chờ chuyển cho người bán</div>
          <div className="text-lg font-bold text-amber-900">{money.format(totalPending)}</div>
        </div>
        <div className="rounded-xl border bg-green-50 p-4">
          <div className="text-xs text-green-800">Đã chuyển cho người bán</div>
          <div className="text-lg font-bold text-green-800">{money.format(totalPaid)}</div>
        </div>
      </div>

      <div className="rounded-xl border bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-sm">Danh sách người bán &amp; Thông tin ngân hàng / MST</h3>
          {selectedSellerId && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setSelectedSellerId(null);
                void load(order.trim(), null);
              }}
            >
              Xem tất cả gian hàng
            </Button>
          )}
        </div>
        {sellers.length === 0 ? (
          <p className="text-sm text-stone-500">Chưa có hồ sơ người bán.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b text-stone-500">
                  <th className="py-2 pr-3">Gian hàng</th>
                  <th className="py-2 pr-3">Ngân hàng &amp; STK</th>
                  <th className="py-2 pr-3">Mã số thuế</th>
                  <th className="py-2 pr-3 text-right">Cần chi</th>
                  <th className="py-2 pr-3 text-right">Đã chi</th>
                  <th className="py-2 text-right">Lịch sử</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {sellers.map((s) => (
                  <tr key={s.seller_id} className={selectedSellerId === s.seller_id ? "bg-green-50/70" : ""}>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-stone-900">{s.farm_name}</div>
                      <div className="text-stone-500">{s.representative_name} · {s.phone || s.email}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium">{s.bank_name || "Chưa cập nhật"}</div>
                      <div className="font-mono text-stone-600">{s.bank_account_no || "—"} · {s.bank_account_name || "—"}</div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono">{s.tax_id || "—"}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold text-amber-800">{money.format(s.pending_amount)}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold text-green-700">{money.format(s.paid_amount)}</td>
                    <td className="py-2.5 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant={selectedSellerId === s.seller_id ? "default" : "outline"}
                        onClick={() => {
                          const next = selectedSellerId === s.seller_id ? null : s.seller_id;
                          setSelectedSellerId(next);
                          void load(order.trim(), next);
                        }}
                      >
                        {selectedSellerId === s.seller_id ? "Đang lọc" : "Xem"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void load(order.trim(), selectedSellerId);
        }}
      >
        <label className="text-sm">
          Mã đơn
          <input
            value={order}
            inputMode="numeric"
            pattern="[0-9]*"
            onChange={(event) => setOrder(event.target.value)}
            className="ml-2 rounded-lg border px-3 py-2"
          />
        </label>
        <Button type="submit" variant="outline" disabled={busy}>
          Tra cứu
        </Button>
      </form>

      {!!error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!busy && !records.length && !error && <p className="text-sm text-stone-500">Chưa có đơn phù hợp.</p>}

      {records.map((item) => {
        const key = `${item.order_id}-${item.seller_id}`;
        const prepared = item.payout_status === "prepared";
        const paid = item.payout_status === "paid";
        return (
          <article key={key} className="space-y-3 rounded-xl border bg-white p-4">
            <h3 className="font-semibold">
              Đơn #{item.order_id} · {item.seller_name}
            </h3>
            <p className="text-sm text-stone-600">
              {item.payment_method === "cod" ? "Thu hộ COD" : "Thanh toán online"} · Tiền hàng {money.format(item.gross)}
            </p>
            {(item.bank_name || item.bank_account_no) && (
              <p className="text-xs text-stone-600 bg-stone-50 rounded-lg px-3 py-2">
                TK nhận: <b>{item.bank_name || "—"}</b> · <span className="font-mono">{item.bank_account_no || "—"}</span> · Chủ TK: <b>{item.bank_account_name || "—"}</b> · MST: <span className="font-mono">{item.tax_id || "—"}</span>
              </p>
            )}
            <dl className="grid gap-2 text-sm sm:grid-cols-3">
              <div><dt>Giảm do shop tài trợ</dt><dd>{money.format(item.seller_discount)}</dd></div>
              <div><dt>Tiền hàng đã hoàn</dt><dd>{money.format(item.returned_net)}</dd></div>
              <div><dt>Phí nền tảng đã ghi nhận</dt><dd>{money.format(item.fee)}</dd></div>
              <div><dt>Tiền hàng phải chi trước phí</dt><dd>{money.format(item.payable)}</dd></div>
              <div><dt>Đã chi cho người bán</dt><dd>{money.format(item.paid_amount)}</dd></div>
              <div><dt>{item.balance < 0 ? "Chênh lệch đã chi vượt" : "Còn phải chi"}</dt><dd>{money.format(Math.abs(item.balance))}</dd></div>
            </dl>
            {paid && (
              <p className="text-sm text-green-800">
                Đã ghi nhận · {item.transfer_reference}
                {item.paid_at ? ` · ${new Date(item.paid_at).toLocaleString("vi-VN")}` : ""}
              </p>
            )}
            {prepared && (
              <p className="text-sm">
                Đã chuẩn bị {money.format(item.prepared_amount)}.
                {item.prepared_amount !== item.balance && " Số dư hiện đã đổi. Đối soát lại trước khi chuyển tiền."}
              </p>
            )}
            {!paid && (prepared || item.payable > 0) && (
              expanded === key ? (
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void update(item, prepared ? "record" : "prepare");
                  }}
                >
                  {prepared ? (
                    <label className="text-sm">
                      Mã giao dịch đã chuyển
                      <input
                        required
                        minLength={4}
                        maxLength={100}
                        disabled={busy}
                        value={reference}
                        onChange={(event) => setReference(event.target.value)}
                        className="mt-1 block rounded-md border px-3 py-2"
                      />
                    </label>
                  ) : (
                    <label className="text-sm">
                      Phí nền tảng thực tế (đồng)
                      <input
                        required
                        type="number"
                        min={0}
                        step={1}
                        disabled={busy}
                        value={fee}
                        onChange={(event) => setFee(event.target.value)}
                        className="mt-1 block rounded-md border px-3 py-2"
                      />
                    </label>
                  )}
                  <Button type="submit" size="sm" disabled={busy}>
                    {prepared ? "Xác nhận đã chuyển" : "Lưu chuẩn bị"}
                  </Button>
                  {prepared && (
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void update(item, "cancel")}>
                      Hủy chuẩn bị
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setExpanded("")}>
                    Đóng
                  </Button>
                </form>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant={prepared ? "default" : "outline"}
                  disabled={busy}
                  onClick={() => {
                    setExpanded(key);
                    setFee("0");
                    setReference("");
                  }}
                >
                  {prepared ? "Ghi nhận đã chuyển tiền" : "Chuẩn bị chi trả"}
                </Button>
              )
            )}
          </article>
        );
      })}
    </section>
  );
}
