import { Text, View, type StyleProp, type TextStyle } from 'react-native';

export const returnIssue = 'Yêu cầu đổi trả / hoàn tiền';
export type ReturnDetails = {
  status?: string;
  return_status?: 'approved' | 'declined' | 'sent' | 'received' | null;
  return_address?: string | null;
  return_note?: string | null;
  return_carrier?: string | null;
  return_tracking?: string | null;
  return_updated_at?: string | null;
  automatic_refund_status?: 'queued' | 'pending' | 'completed' | 'failed' | null;
  refund_amount?: number | null;
  refund_recorded_at?: string | null;
  refund_reference?: string | null;
  refund_points_restored?: number | null;
  refund_points_reversed?: number | null;
};

const money = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 2 });

const labels = {
  approved: 'Đã duyệt gửi trả',
  declined: 'Gian hàng từ chối nhận trả',
  sent: 'Người mua đã gửi hàng trả',
  received: 'Gian hàng đã nhận hàng trả',
};

export function ReturnProgress({ details, textStyle }: { details: ReturnDetails; textStyle: StyleProp<TextStyle> }) {
  return <View style={{ gap: 5 }}>
    <Text style={textStyle}>{details.return_status ? labels[details.return_status] : 'Đang chờ gian hàng xem xét yêu cầu gửi trả'}</Text>
    {!!details.return_updated_at && <Text style={textStyle}>{new Date(details.return_updated_at).toLocaleString('vi-VN')}</Text>}
    {!!details.return_address && <Text selectable style={textStyle}>Địa chỉ gửi trả · {details.return_address}</Text>}
    {!!details.return_note && <Text style={textStyle}>Lý do · {details.return_note}</Text>}
    {details.return_status === 'received' && !details.refund_recorded_at && ['submitted', 'investigating'].includes(details.status ?? '') && <Text style={textStyle}>{['queued', 'pending'].includes(details.automatic_refund_status ?? '')
      ? 'AgriSmart đang đối soát lệnh hoàn qua SePay.' : 'Đang chờ AgriSmart ghi nhận hoàn tiền.'}</Text>}
    {!!details.refund_recorded_at && <>
      <Text style={textStyle}>{Number(details.refund_amount) > 0 ? `Đã hoàn ${money.format(Number(details.refund_amount))}` : 'Đã xử lý, số tiền hoàn 0 ₫'}</Text>
      <Text style={textStyle}>{new Date(details.refund_recorded_at).toLocaleString('vi-VN')}</Text>
      {!!details.refund_reference && <Text selectable style={textStyle}>Mã giao dịch · {details.refund_reference}</Text>}
      {!!details.refund_points_restored && <Text style={textStyle}>Điểm được trả lại · {details.refund_points_restored}</Text>}
      {!!details.refund_points_reversed && <Text style={textStyle}>Điểm tích từ đơn được điều chỉnh · −{details.refund_points_reversed}</Text>}
    </>}
    {!!details.return_tracking && <Text selectable style={textStyle}>Vận đơn trả hàng · {details.return_carrier} · {details.return_tracking}</Text>}
  </View>;
}
