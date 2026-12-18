import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { agriTheme } from './theme';

type Order = { id: number; shipping_name?: string; shipping_address?: string; shipping_ward?: string; shipping_district?: string; shipping_province?: string };
type Request = <T>(path: string, payload?: object, token?: string, method?: string, timeoutMs?: number) => Promise<T>;
type Shift = { id: number; title: string };
type Quote = { fee: number; eta: string | null; cod: number; quoteToken: string; environment: 'staging' | 'production' };

const money = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const fields = [
  ['province', 'Tỉnh/thành theo GHN'],
  ['district', 'Quận/huyện theo GHN (để trống nếu dùng địa chỉ hai cấp)'],
  ['ward', 'Phường/xã theo GHN'],
  ['weight', 'Khối lượng kiện (g)'],
  ['length', 'Chiều dài (cm)'],
  ['width', 'Chiều rộng (cm)'],
  ['height', 'Chiều cao (cm)'],
] as const;

export function GhnShipmentEditor({ order, token, request, onBack, onCreated }: {
  order: Order; token: string; request: Request; onBack: () => void; onCreated: (code: string) => void;
}) {
  const [form, setForm] = useState({ province: order.shipping_province ?? '', district: order.shipping_district ?? '',
    ward: order.shipping_ward ?? '', weight: '', length: '', width: '', height: '' });
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [shift, setShift] = useState<number | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shiftError, setShiftError] = useState('');
  const [shiftReload, setShiftReload] = useState(0);
  const lock = useRef(false);
  const url = `/seller/orders/${order.id}/ghn`;

  useEffect(() => {
    let active = true;
    setShiftError('');
    void request<Shift[]>('/seller/ghn/pickup-shifts', undefined, token).then(rows => {
      if (!active) return;
      setShifts(rows);
      if (!rows.some(row => row.id === shift)) setShift(null);
    }).catch(reason => {
      if (active) setShiftError(reason instanceof Error ? reason.message : 'Chưa tải được ca lấy hàng.');
    });
    return () => { active = false; };
  }, [request, token, shiftReload]);

  async function submit(create: boolean) {
    if (lock.current) return;
    const payload = { ...form, weight: Number(form.weight), length: Number(form.length), width: Number(form.width),
      height: Number(form.height), pick_shift: shift };
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (create && quote) {
        const result = await request<{ tracking_number: string }>(`${url}/create`,
          { ...payload, quote_token: quote.quoteToken, confirm: true }, token, 'POST', 30000);
        onCreated(result.tracking_number);
      } else {
        setQuote(await request<Quote>(`${url}/preview`, payload, token));
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không xử lý được vận đơn GHN.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Pressable accessibilityRole="button" disabled={busy} onPress={onBack} style={styles.option}>
      <Text style={styles.link}>Quay lại</Text>
    </Pressable>
    <Text accessibilityRole="header" style={styles.title}>Tạo vận đơn GHN · Đơn #{order.id}</Text>
    <Text style={styles.body}>{order.shipping_name} · {order.shipping_address}</Text>
    <Text style={styles.body}>Một kiện dưới 20 kg. GHN lấy hàng tại địa chỉ đã đăng ký của gian hàng. Phí GHN do gian hàng thanh toán.</Text>
    {fields.map(([key, label], index) => <View key={key} style={styles.field}>
      <Text style={styles.body}>{label}</Text>
      <TextInput accessibilityLabel={label} value={form[key]} keyboardType={index > 2 ? 'number-pad' : 'default'}
        maxLength={index > 2 ? 6 : 120} editable={!busy} style={styles.input}
        onChangeText={value => { setForm(current => ({ ...current, [key]: value })); setQuote(null); }} />
    </View>)}
    <View style={styles.field}>
      <Text style={styles.body}>Ca lấy hàng</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: shift === null }} style={styles.option}
        disabled={busy} onPress={() => { setShift(null); setQuote(null); }}>
        <Text style={styles.link}>{shift === null ? '✓ ' : ''}Ca sớm nhất do GHN chọn</Text>
      </Pressable>
      {shifts.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: shift === item.id }}
        style={styles.option} disabled={busy} onPress={() => { setShift(item.id); setQuote(null); }}>
        <Text style={styles.link}>{shift === item.id ? '✓ ' : ''}{item.title}</Text>
      </Pressable>)}
      {!!shiftError && <Text style={styles.body}>{shiftError}</Text>}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setQuote(null); setShiftReload(value => value + 1); }}>
        <Text style={styles.link}>Tải lại ca lấy</Text>
      </Pressable>
    </View>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {!!quote && <View style={styles.field}>
      <Text style={styles.title}>Phí dự kiến · {money.format(quote.fee)}</Text>
      <Text style={styles.body}>Thu hộ người nhận · {money.format(quote.cod)}</Text>
      {!!quote.eta && <Text style={styles.body}>Dự kiến giao · {new Date(quote.eta).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</Text>}
      {quote.environment === 'staging' && <Text style={styles.body}>Môi trường thử nghiệm GHN</Text>}
      <Pressable accessibilityRole="button" disabled={busy} style={styles.primary} onPress={() => Alert.alert(
        'Xác nhận tạo vận đơn GHN?',
        `Phí dự kiến ${money.format(quote.fee)}. GHN sẽ nhận yêu cầu lấy hàng theo ca đã chọn.`,
        [{ text: 'Quay lại', style: 'cancel' }, { text: 'Tạo vận đơn', onPress: () => void submit(true) }],
      )}><Text style={styles.primaryText}>Xác nhận tạo vận đơn</Text></Pressable>
    </View>}
    <Pressable accessibilityRole="button" disabled={busy} style={quote ? styles.option : styles.primary} onPress={() => void submit(false)}>
      <Text style={quote ? styles.link : styles.primaryText}>{busy ? 'Đang xử lý…' : quote ? 'Xem trước lại' : 'Xem trước phí GHN'}</Text>
    </Pressable>
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14, backgroundColor: '#fff' },
  title: { color: '#19362a', fontWeight: '800', fontSize: 20 },
  body: { color: '#52645a' },
  field: { gap: 7 },
  input: { minHeight: 45, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#c9d9c9', color: '#19362a' },
  option: { minHeight: 44, padding: 10, borderWidth: 1, borderRadius: 10, borderColor: '#c9d9c9', justifyContent: 'center' },
  link: { color: agriTheme.color.primaryHover, fontWeight: '700' },
  error: { color: agriTheme.color.destructive },
  primary: { minHeight: 46, borderRadius: agriTheme.control.radius, backgroundColor: agriTheme.color.primary, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontWeight: '800' },
});
