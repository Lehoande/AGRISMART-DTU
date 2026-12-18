import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, scanFromURLAsync, useCameraPermissions, type CameraType } from 'expo-camera';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { agriTheme } from './theme';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, BackHandler, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';

export type Trace = {
  product_name?: string; description?: string; category_name?: string; farmer_name?: string;
  origin?: string; region?: string; product_harvest_date?: string; harvest_date?: string;
  certification?: string; storage_condition?: string; batch_code?: string; traceability_code?: string;
  batch_region?: string | null; batch_storage_condition?: string | null; expiry_date?: string | null;
  quality_standard?: string | null; batch_status?: 'pending' | 'approved' | 'rejected' | 'recalled' | 'expired' | null;
  batch_review_note?: string | null; batch_remaining_quantity?: number | null;
};
type ScanRecord = { code: string; name: string };

function extractCode(raw: string) {
  const value = raw.trim();
  if (!/^https?:\/\//i.test(value)) return value;
  try {
    const match = new URL(value).pathname.match(/\/trace\/([^/]+)\/?$/);
    return match ? decodeURIComponent(match[1]).trim() : '';
  } catch {
    return '';
  }
}

export function TraceScanner({ lookup, onBack, historyKey }: {
  lookup: (code: string) => Promise<Trace>; onBack: () => void; historyKey: string;
}) {
  const [, requestPermission] = useCameraPermissions();
  const { height } = useWindowDimensions();
  const previewHeight = Math.max(360, height * 0.67);
  const camera = useRef<CameraView>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const busy = useRef(false);
  const started = useRef(false);
  const [code, setCode] = useState('');
  const [trace, setTrace] = useState<Trace | null>(null);
  const [error, setError] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [working, setWorking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [ready, setReady] = useState(false);
  const [facing, setFacing] = useState<CameraType>('back');
  const [torch, setTorch] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<ScanRecord[]>([]);
  const historyRef = useRef<ScanRecord[]>([]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(historyKey).then(raw => {
      const saved: unknown = raw ? JSON.parse(raw) : [];
      if (!active || !Array.isArray(saved)) return;
      historyRef.current = saved.filter(item => typeof item?.code === 'string' && typeof item?.name === 'string').slice(0, 8);
      setHistory(historyRef.current);
    }).catch(() => {});
    return () => { active = false; };
  }, [historyKey]);

  const startCamera = useCallback(async () => {
    setCameraError('');
    setError('');
    setTrace(null);
    setPhotoUri(null);
    setReady(false);
    try {
      const permission = await requestPermission();
      if (!permission.granted) {
        setCameraError('Cấp quyền camera trong Cài đặt hoặc chọn ảnh để quét mã.');
        return;
      }
      setScanning(true);
    } catch {
      setCameraError('Không mở được camera. Bạn vẫn có thể chọn ảnh hoặc nhập mã.');
    }
  }, [requestPermission]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void startCamera();
  }, [startCamera]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; });
    return () => subscription.remove();
  }, [onBack]);

  async function resolveTrace(raw: string) {
    const parsed = extractCode(raw);
    setTrace(null);
    if (!parsed || parsed.length > 180 || /[\/\x00-\x1f]/.test(parsed)) {
      setError('Hãy nhập mã truy xuất hoặc quét mã QR AgriSmart.');
      return;
    }
    setCode(parsed);
    const result = await lookup(parsed);
    setTrace(result);
    const nextHistory = [{ code: parsed, name: result.product_name || parsed },
      ...historyRef.current.filter(item => item.code !== parsed)].slice(0, 8);
    historyRef.current = nextHistory;
    setHistory(nextHistory);
    void AsyncStorage.setItem(historyKey, JSON.stringify(nextHistory)).catch(() => {});
  }

  async function run(action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setError('');
    setHistoryOpen(false);
    setWorking(true);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không tra được mã QR.');
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  async function scanImage(uri: string) {
    setPhotoUri(uri);
    setScanning(false);
    setTrace(null);
    const result = await scanFromURLAsync(uri, ['qr']);
    if (result[0]?.data) await resolveTrace(result[0].data);
    else setError('Không tìm thấy QR trong ảnh. Hãy thử ảnh có mã rõ hơn.');
  }

  const rows = trace ? [
    ['Danh mục', trace.category_name],
    ['Gian hàng / người sản xuất', trace.farmer_name],
    ['Nơi thu hoạch', trace.origin],
    ['Vùng trồng', trace.region],
    ['Ngày thu hoạch', (trace.product_harvest_date || trace.harvest_date)?.slice(0, 10)],
    ['Hạn sử dụng của lô', trace.expiry_date?.slice(0, 10)],
    ['Tiêu chuẩn của lô', trace.quality_standard],
    ['Vùng thu hoạch của lô', trace.batch_region],
    ['Bảo quản theo lô', trace.batch_storage_condition],
    ['Chứng nhận do người bán khai báo', trace.certification],
    ['Bảo quản', trace.storage_condition],
    ['Mã truy xuất', trace.batch_code || trace.traceability_code],
    ['Trạng thái lô', trace.batch_status === 'recalled' ? 'Đã thu hồi' : trace.batch_status === 'expired' ? 'Đã hết hạn' : trace.batch_status === 'approved' ? 'Đã xác minh' : undefined],
  ] : [];

  return (
    <ScrollView ref={scroll} style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={[styles.preview, { height: previewHeight }]}>
        {scanning && (
          <CameraView key={facing} ref={camera} style={StyleSheet.absoluteFill} facing={facing} enableTorch={torch && facing === 'back'}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onCameraReady={() => setReady(true)}
            onMountError={() => { setScanning(false); setCameraError('Không mở được camera. Hãy thử chọn ảnh.'); }}
            onBarcodeScanned={working ? undefined : ({ data }) => {
              void run(async () => { setScanning(false); await resolveTrace(data); });
            }} />
        )}
        {!scanning && photoUri && <Image style={StyleSheet.absoluteFill} source={{ uri: photoUri }} resizeMode="contain" />}
        <View style={styles.cameraToolbar}>
          <CameraAction icon={require('./assets/close.png')} label="Đóng camera" onPress={onBack} />
          <View style={styles.cameraTools}>
            <CameraAction icon={require('./assets/camera-history.png')} label="Lịch sử quét"
              disabled={working} onPress={() => { setScanning(false); setHistoryOpen(value => !value); }} />
            <CameraAction icon={torch ? require('./assets/camera-flash.png') : require('./assets/camera-flash-off.png')}
              label={torch ? 'Tắt đèn' : 'Bật đèn'} disabled={!scanning || facing !== 'back'} onPress={() => setTorch(value => !value)} />
            <CameraAction icon={require('./assets/camera-flip.png')} label="Đổi camera" disabled={!scanning || working}
              onPress={() => { setReady(false); setTorch(false); setFacing(value => value === 'back' ? 'front' : 'back'); }} />
          </View>
        </View>
        {scanning && <View pointerEvents="none" style={styles.frame} />}
        <View style={styles.captureArea}>
          {!!cameraError && <Text accessibilityRole="alert" style={styles.cameraHint}>{cameraError}</Text>}
          {working ? <ActivityIndicator color="#fff" /> : scanning ? (
            <>
              <Text style={styles.cameraHint}>Đưa mã vào khung hoặc chạm để chụp</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Chụp ảnh để quét QR" disabled={!ready}
                style={[styles.shutter, !ready && styles.disabled]} onPress={() => void run(async () => {
                  const photo = await camera.current?.takePictureAsync({ quality: 0.85 });
                  if (photo?.uri) await scanImage(photo.uri);
                })}>
                <View style={styles.shutterCenter} />
              </Pressable>
            </>
          ) : (
            <Pressable accessibilityRole="button" style={styles.reopen} onPress={() => {
              setHistoryOpen(false);
              setTorch(false);
              void startCamera();
            }}>
              <Text style={styles.buttonText}>Mở camera</Text>
            </Pressable>
          )}
        </View>
      </View>
      <View style={styles.lowerContent}>
        <View style={styles.galleryRow}>
          <Text accessibilityRole="header" style={styles.resultName}>Ảnh trong thư viện</Text>
          <Pressable accessibilityRole="button" style={styles.galleryButton} disabled={working} onPress={() => void run(async () => {
            const resumeCamera = scanning;
            setScanning(false);
            const picked = await launchImageLibraryAsync({ mediaTypes: ['images'] });
            if (!picked.canceled && picked.assets[0]) await scanImage(picked.assets[0].uri);
            else if (resumeCamera) { setReady(false); setScanning(true); }
          })}>
            <Image accessible={false} style={styles.galleryIcon} source={require('./assets/camera-gallery.png')} />
            <Text style={styles.link}>Chọn ảnh</Text>
          </Pressable>
        </View>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        {historyOpen && (
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.resultName}>Lịch sử quét</Text>
            {history.length ? history.map(item => (
              <Pressable key={item.code} accessibilityRole="button" style={styles.row}
                onPress={() => void run(() => resolveTrace(item.code))}>
                <Text style={styles.rowValue}>{item.name}</Text>
                <Text style={styles.description}>{item.code}</Text>
              </Pressable>
            )) : <Text style={styles.description}>Chưa có mã đã quét.</Text>}
          </View>
        )}
        <View style={styles.card}>
          <TextInput value={code} onChangeText={setCode} accessibilityLabel="Mã truy xuất"
            autoCapitalize="none" autoCorrect={false} placeholder="Nhập mã lô hoặc dán liên kết QR"
            placeholderTextColor="#64746a" style={styles.input} editable={!working} />
          <Pressable accessibilityRole="button" style={styles.button} disabled={working}
            onPress={() => void run(async () => { setScanning(false); await resolveTrace(code); })}>
            <Text style={styles.buttonText}>Tra cứu mã</Text>
          </Pressable>
        </View>
        {trace && (
          <View style={styles.card} onLayout={event => {
            const y = previewHeight + event.nativeEvent.layout.y - 12;
            requestAnimationFrame(() => scroll.current?.scrollTo({ y, animated: true }));
          }}>
            <Text style={styles.link}>Thông tin do gian hàng khai báo</Text>
            <Text accessibilityRole="header" style={styles.resultName}>{trace.product_name || 'Sản phẩm'}</Text>
            {trace.batch_status === 'recalled' && <Text accessibilityRole="alert" style={styles.error}>Lô hàng đã bị thu hồi. Không sử dụng sản phẩm từ lô này.{trace.batch_review_note ? ` Lý do: ${trace.batch_review_note}` : ''}</Text>}
            {trace.batch_status === 'expired' && <Text accessibilityRole="alert" style={styles.error}>Lô hàng này đã hết hạn sử dụng.</Text>}
            {!!trace.description && <Text style={styles.description}>{trace.description}</Text>}
            {rows.map(([label, value]) => value ? (
              <View key={label} style={styles.row}>
                <Text style={styles.description}>{label}</Text>
                <Text style={styles.rowValue}>{value}</Text>
              </View>
            ) : null)}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

function CameraAction({ icon, label, onPress, disabled = false }: {
  icon: number; label: string; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    style={[styles.cameraAction, disabled && styles.disabled]} onPress={onPress}>
    <Image accessible={false} source={icon} style={styles.cameraIcon} />
  </Pressable>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#fff' },
  content: { paddingBottom: 26 },
  preview: { backgroundColor: '#0e1b14', overflow: 'hidden', borderBottomLeftRadius: 23, borderBottomRightRadius: 23,
    justifyContent: 'center', alignItems: 'center' },
  cameraToolbar: { position: 'absolute', top: Platform.OS === 'ios' ? 57 : 42, left: 12, right: 12,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cameraTools: { flexDirection: 'row', gap: 5 },
  cameraAction: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22,
    backgroundColor: 'rgba(10, 25, 16, 0.62)' },
  cameraIcon: { width: 24, height: 24, tintColor: '#fff' },
  disabled: { opacity: 0.45 },
  frame: { width: 184, height: 184, borderColor: '#fbbf24', borderWidth: 3, borderRadius: 18 },
  captureArea: { position: 'absolute', bottom: 27, left: 16, right: 16, gap: 9, alignItems: 'center' },
  cameraHint: { paddingVertical: 8, paddingHorizontal: 13, borderRadius: 17, color: '#fff', textAlign: 'center',
    backgroundColor: 'rgba(10, 25, 16, 0.72)' },
  shutter: { width: 68, height: 68, borderRadius: 34, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterCenter: { width: 51, height: 51, borderRadius: 26, backgroundColor: '#fff' },
  reopen: { minHeight: agriTheme.control.minHeight, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: agriTheme.color.primary, borderRadius: agriTheme.control.radius },
  lowerContent: { padding: 16, gap: 12, backgroundColor: '#fafaf9' },
  galleryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 9, padding: 10, borderRadius: 12, backgroundColor: '#fff' },
  galleryButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 10,
    borderRadius: 10, backgroundColor: '#edf7ee' },
  galleryIcon: { width: 18, height: 18 },
  description: { color: '#52645a', lineHeight: 20 },
  card: { padding: 14, gap: 10, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: '#dce5d8' },
  input: { borderColor: '#c8d5c7', borderWidth: 1, borderRadius: 10, padding: 12, color: '#19362a' },
  button: { minHeight: agriTheme.control.minHeight, alignItems: 'center', justifyContent: 'center', backgroundColor: agriTheme.color.primary, borderRadius: agriTheme.control.radius },
  buttonText: { color: '#fff', fontWeight: '700' },
  link: { color: '#146343', fontWeight: '700' },
  error: { color: agriTheme.color.destructive },
  resultName: { color: '#19362a', fontSize: 20, fontWeight: '800', flexShrink: 1 },
  row: { padding: 9, borderRadius: 8, gap: 2, backgroundColor: '#f6f8f5' },
  rowValue: { color: '#19362a', fontWeight: '600' },
});
