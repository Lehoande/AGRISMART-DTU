import { Alert, Linking, Pressable, Share, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { agriTheme } from './theme';

export type TrackingDetails = {
  carrier?: string | null;
  tracking_number?: string | null;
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
  const carrier = details.carrier?.trim().toLowerCase();
  const carrierName = details.carrier?.trim() || 'Đơn vị vận chuyển';
  const isGhn = carrier === 'ghn' || carrier === 'giao hàng nhanh' || carrier === 'giao hang nhanh';
  const code = details.tracking_number?.trim();
  const trackingUrl = code && isGhn
    ? 'https://donhang.ghn.vn/?order_code=' + encodeURIComponent(code)
    : null;
  const lastSync = details.carrier_synced_at ? Date.parse(details.carrier_synced_at) : NaN;
  const syncIsStale = Number.isFinite(lastSync) && Date.now() - lastSync > 6 * 60 * 60 * 1000;

  if (!details.carrier_status && !trackingUrl && !details.carrier_history?.length && !details.carrier_synced_at) return null;
  return <View style={{ gap: 5 }}>
    {!!details.carrier_status && <Text style={textStyle}>{carrierName} · {isGhn ? label(details.carrier_status) : details.carrier_status}</Text>}
    {!!details.estimated_delivery_at && activeUntilDelivery.has(details.carrier_status ?? '') &&
      <Text style={textStyle}>Dự kiến giao · {date(details.estimated_delivery_at)}</Text>}
    {!!details.carrier_synced_at && <Text style={textStyle}>Cập nhật từ {carrierName} · {date(details.carrier_synced_at)}</Text>}
    {showHistory && syncIsStale && <Text accessibilityRole="alert" style={styles.staleNotice}>
      Chưa có cập nhật mới trong hơn 6 giờ. Tải lại trạng thái để kiểm tra lần đồng bộ gần nhất.
    </Text>}
    {showHistory && (details.carrier_history?.length ?? 0) > 0 && <>
      <Text style={textStyle}>Các mốc GHN đã ghi nhận</Text>
      <View style={styles.timeline}>
        {[...(details.carrier_history ?? [])].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map((event, index) => (
          <View key={`${event.status}-${event.at}-${index}`} style={styles.event}>
            <View style={styles.dot} />
            <Text style={[textStyle, styles.eventTitle]}>{label(event.status)}</Text>
            <Text style={textStyle}>{date(event.at)}</Text>
          </View>
        ))}
      </View>
    </>}
    {!!code && <Pressable accessibilityRole="button" accessibilityLabel={`Chia sẻ mã vận đơn ${code}`} onPress={() => {
      void Share.share({ message: `${carrierName} · ${code}` }).catch(() =>
        Alert.alert('Chưa chia sẻ được mã vận đơn', 'Bạn vẫn có thể nhấn giữ mã để sao chép.'));
    }} style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}>
      <Text style={[textStyle, styles.link]}>Chia sẻ mã vận đơn</Text>
    </Pressable>}
    {trackingUrl && <Pressable accessibilityRole="link" accessibilityLabel="Theo dõi đơn hàng trên GHN" onPress={() => {
      void Linking.openURL(trackingUrl).catch(() => Alert.alert('Chưa mở được trang GHN. Bạn có thể sao chép mã vận đơn để tra cứu.'));
    }} style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}>
      <Text style={[textStyle, styles.link]}>Theo dõi trên GHN</Text>
    </Pressable>}
  </View>;
}

const styles = StyleSheet.create({
  timeline: { marginLeft: 4, borderLeftWidth: 2, borderLeftColor: '#cde4d1', paddingLeft: 12, gap: 10 },
  event: { gap: 2 },
  dot: { position: 'absolute', left: -17, top: 4, width: 8, height: 8, borderRadius: 4, backgroundColor: agriTheme.color.primary },
  eventTitle: { color: agriTheme.color.forest, fontWeight: '700' },
  staleNotice: { color: '#9a3412', backgroundColor: '#fff7ed', borderRadius: 8, padding: 8 },
  link: { color: agriTheme.color.forest, fontWeight: '700', textDecorationLine: 'underline' },
});
