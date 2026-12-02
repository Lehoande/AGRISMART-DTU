import { formatPrice } from "@/lib/agri-data";
import type { WebReturnDetails } from "@/lib/api-client";

export const returnIssue = "Yêu cầu đổi trả / hoàn tiền";
const labels = { approved: "Đã duyệt gửi trả", declined: "Gian hàng từ chối nhận trả",
  sent: "Người mua đã gửi hàng trả", received: "Gian hàng đã nhận hàng trả" };

export function ReturnStatus({ details }: { details: WebReturnDetails }) {
  return <div className="space-y-1 rounded-lg bg-stone-50 p-3 text-sm">
    <p className="font-semibold">{details.return_status ? labels[details.return_status] : "Đang chờ gian hàng xem xét"}</p>
    {!!details.return_address && <p>Địa chỉ gửi trả · {details.return_address}</p>}
    {!!details.return_note && <p>Lý do · {details.return_note}</p>}
    {!!details.return_tracking && <p>Vận đơn trả hàng · {details.return_carrier} · {details.return_tracking}</p>}
    {["queued", "pending"].includes(details.automatic_refund_status ?? "") && <p>Đang đối soát hoàn tiền qua SePay</p>}
    {!!details.refund_recorded_at && <p>Đã xử lý hoàn · {formatPrice(Number(details.refund_amount ?? 0))} · {new Date(details.refund_recorded_at).toLocaleString("vi-VN")}</p>}
    {!!details.refund_reference && <p>Mã giao dịch · {details.refund_reference}</p>}
  </div>;
}
