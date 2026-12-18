import { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import WebView from 'react-native-webview';
import { agriTheme } from './theme';

function isMapPage(value: string) {
  if (value === 'about:blank') return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['www.google.com', 'maps.google.com'].includes(url.hostname)
      && (url.pathname === '/maps' || url.pathname.startsWith('/maps/embed'));
  } catch {
    return false;
  }
}

export type DeliveryOrigin = { id: number; name: string; address: string };

export function DeliveryMap({ address, province, origins = [] }: {
  address: string; province?: string | null; origins?: DeliveryOrigin[];
}) {
  const [exact, setExact] = useState(false);
  const [originId, setOriginId] = useState<number>();
  const [failed, setFailed] = useState(false);
  const origin = origins.find(item => item.id === originId) ?? origins[0];
  const area = province?.trim();
  const destination = encodeURIComponent(address.trim() + ', Việt Nam');
  const query = exact ? destination : encodeURIComponent([area, 'Việt Nam'].filter(Boolean).join(', '));
  const start = origin ? encodeURIComponent(origin.address + ', Việt Nam') : null;
  const mapUrl = start
    ? `https://www.google.com/maps?saddr=${start}&daddr=${destination}&output=embed`
    : `https://www.google.com/maps?q=${query}&output=embed`;
  const mapHtml = `<!doctype html><html lang="vi">
    <head><meta name="viewport" content="width=device-width, initial-scale=1">
      <meta name="referrer" content="no-referrer">
      <style>html,body,iframe{margin:0;width:100%;height:100%;border:0;overflow:hidden}iframe{display:block}</style>
    </head>
    <body><iframe title="Bản đồ điểm giao hàng" src="${mapUrl.replace(/&/g, '&amp;')}"></iframe></body>
    </html>`;
  const externalUrl = start
    ? `https://www.google.com/maps/dir/?api=1&origin=${start}&destination=${destination}&travelmode=driving`
    : `https://www.google.com/maps/search/?api=1&query=${destination}`;

  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.title}>{origin ? 'Tuyến giao hàng dự kiến' : 'Bản đồ điểm giao'}</Text>
    {origin ? <>
      {origins.length > 1 && <View style={styles.origins}>
        {origins.map(item => <Pressable key={item.id} accessibilityRole="button"
          accessibilityState={{ selected: item.id === origin.id }} style={[styles.origin, item.id === origin.id && styles.activeOrigin]}
          onPress={() => { setFailed(false); setOriginId(item.id); }}>
          <Text style={styles.link}>{item.name}</Text>
        </Pressable>)}
      </View>}
      <Text style={styles.caption}>Điểm gửi · {origin.name} · {origin.address}</Text>
      <Text style={styles.caption}>Điểm nhận · {address}</Text>
    </> : <>
      <Text style={styles.caption}>Chưa có địa chỉ điểm gửi của gian hàng.</Text>
      <Text style={styles.caption}>{exact ? 'Địa chỉ nhận hàng' : area ? 'Khu vực giao · ' + area : 'Khu vực giao · Việt Nam'}</Text>
    </>}
    {Platform.OS !== 'web' && <View style={styles.map}>
      {failed ? <Text accessibilityRole="alert" style={styles.status}>Chưa tải được bản đồ. Bạn có thể thử lại hoặc mở trong Google Maps.</Text> : <WebView
        key={mapUrl}
        accessibilityLabel="Bản đồ điểm giao hàng"
        source={{ html: mapHtml }}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={request => isMapPage(request.url)}
        onError={() => setFailed(true)}
        onHttpError={event => {
          if (isMapPage(event.nativeEvent.url)) setFailed(true);
        }}
        setSupportMultipleWindows={false}
        startInLoadingState
        renderLoading={() => <ActivityIndicator accessibilityLabel="Đang mở bản đồ" color={agriTheme.color.primary} style={styles.loader} />}
      />}
    </View>}
    {failed && <Pressable accessibilityRole="button" style={styles.button} onPress={() => setFailed(false)}>
      <Text style={styles.link}>Thử tải lại bản đồ</Text>
    </Pressable>}
    {!origin && !exact && Platform.OS !== 'web' && <Pressable accessibilityRole="button" style={styles.button} onPress={() => {
      setFailed(false);
      setExact(true);
    }}><Text style={styles.link}>Hiện địa chỉ trên bản đồ Google</Text></Pressable>}
    <Pressable accessibilityRole="link" style={styles.button} onPress={() => {
      void Linking.openURL(externalUrl).catch(() => Alert.alert('Chưa mở được Google Maps. Bạn có thể sao chép địa chỉ nhận hàng.'));
    }}><Text style={styles.link}>Mở trong Google Maps</Text></Pressable>
    {origin && <Text style={styles.caption}>
      Google Maps gợi ý tuyến đường tham khảo từ người bán đến người mua; bản đồ không theo dõi vị trí xe trực tiếp.
    </Text>}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 8, paddingTop: 10 },
  title: { color: agriTheme.color.text, fontSize: 16, fontWeight: '800' },
  caption: { color: agriTheme.color.muted, fontSize: 13 },
  map: { height: 255, borderRadius: 14, overflow: 'hidden', backgroundColor: '#edf5ed', borderWidth: 1, borderColor: '#dce8dd' },
  loader: { ...StyleSheet.absoluteFill, backgroundColor: '#edf5ed' },
  status: { margin: 16, color: agriTheme.color.muted },
  origins: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  origin: { minHeight: 44, borderRadius: 10, paddingHorizontal: 10, justifyContent: 'center', backgroundColor: '#f0f5ef' },
  activeOrigin: { backgroundColor: '#d7ecdc' },
  button: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { color: agriTheme.color.primaryHover, fontWeight: '700' },
});
