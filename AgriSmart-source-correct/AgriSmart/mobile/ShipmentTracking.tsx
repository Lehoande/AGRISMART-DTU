import { Text, View, type StyleProp, type TextStyle } from 'react-native';

export type TrackingDetails = {
  carrier_status?: string | null;
  carrier_synced_at?: string | null;
  estimated_delivery_at?: string | null;
  carrier_history?: { status: string; at: string }[];
};

const statusLabels: Record<string, string> = {
  ready_to_pick: 'Chờ GHN lấy hàng',
  picking: 'Tài xế đang đến lấy hàng',
  money_collect_picking: 'Đang thu tiền khi lấy hàng',
  picked: 'GHN đã lấy hàng',
  storing: 'Đang ở kho GHN',
  sorting: 'Đang phân loại',
  transporting: 'Đang vận chuyển giữa các kho',
  delivering: 'Đang giao cho người nhận',
  money_collect_delivering: 'Đang thu tiền khi giao hàng',
  delivered: 'Đã giao hàng',
  delivery_fail: 'Giao hàng chưa thành công',
  waiting_to_return: 'Chờ trả hàng về người gửi',
  return: 'Đã yêu cầu trả về người gửi',
  return_transporting: 'Đang vận chuyển hàng trả',
  return_sorting: 'Đang phân loại hàng trả',
  returning: 'Đang trả về người gửi',
  return_fail: 'Trả hàng chưa thành công',
  returned: 'Đã trả về người gửi',
  cancel: 'Vận đơn đã hủy',
  exception: 'GHN báo sự cố',
  lost: 'GHN báo thất lạc',
  damage: 'GHN báo hư hỏng',
  scrap: 'GHN báo đã tiêu hủy',
};
const activeUntilDelivery = new Set(['ready_to_pick', 'picking', 'money_collect_picking', 'picked',
  'storing', 'sorting', 'transporting', 'delivering', 'money_collect_delivering', 'delivery_fail']);

function label(code: string) {
  return Object.hasOwn(statusLabels, code) ? statusLabels[code] : 'GHN cập nhật trạng thái';
}

function date(value: string) {
  return new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

export function ShipmentTracking({ details, textStyle, showHistory = false }: {
  details: TrackingDetails; textStyle: StyleProp<TextStyle>; showHistory?: boolean;
}) {
  if (!details.carrier_status) return null;
  return <View style={{ gap: 5 }}>
    <Text style={textStyle}>GHN · {label(details.carrier_status)}</Text>
    {!!details.estimated_delivery_at && activeUntilDelivery.has(details.carrier_status) &&
      <Text style={textStyle}>Dự kiến giao · {date(details.estimated_delivery_at)}</Text>}
    {!!details.carrier_synced_at && <Text style={textStyle}>Đồng bộ · {date(details.carrier_synced_at)}</Text>}
    {showHistory && (details.carrier_history?.length ?? 0) > 0 && <>
      <Text style={textStyle}>Các mốc GHN đã ghi nhận</Text>
      {details.carrier_history?.map((event, index) => <Text key={`${event.status}-${event.at}-${index}`} style={textStyle}>
        {date(event.at)} · {label(event.status)}
      </Text>)}
    </>}
  </View>;
}
