import { GhnShipmentEditor } from './GhnShipmentEditor';
import { ShipmentTracking, type TrackingDetails } from './ShipmentTracking';
import { agriTheme } from './theme';
import { FeedbackBanner } from './FeedbackBanner';
import { ReturnProgress, returnIssue, type ReturnDetails } from './ReturnDetails';
import { uploadDirectFile } from './directUpload';
import { printAsync } from 'expo-print';
import { launchImageLibraryAsync } from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

type Request = <T>(path: string, payload?: object, token?: string, method?: string, timeoutMs?: number) => Promise<T>;
type Tab = 'summary' | 'products' | 'batches' | 'orders' | 'reviews' | 'support' | 'vouchers' | 'payouts';
type Shop = { farm_name: string; farm_address: string; description?: string | null; logo_url?: string | null; cover_image_url?: string | null; status: string; review_note?: string | null };
type Summary = { products: number; inventory_units: number; orders: number; revenue: number; pending_orders: number; unpacked_orders: number; follower_count: number; saved_product_count: number; seller: Shop | null };
type Category = { id: number; name: string };
type CatalogItem = {
  id: number; variant_parent_id?: number | null; variant_label?: string | null; photo_count?: number; category_id?: number | null; name: string; price: number; stock: number; unit: string;
  image_url?: string; video_url?: string | null; origin?: string; description?: string; certification?: string; product_food_safety_status?: 'pending' | 'verified' | 'rejected' | null; region?: string;
  harvest_date?: string; storage_condition?: string; traceability_code?: string; is_active: boolean | number;
  pending_batch_count?: number; expiring_batch_count?: number;
};
type ProductBatch = {
  id: number; batch_code: string; product_id: number; product_name: string; unit: string; harvest_date: string;
  expiry_date: string | null; quality_standard: string | null; region: string | null; storage_condition: string | null;
  notes: string | null; quantity: number; remaining_quantity: number;
  status: 'pending' | 'approved' | 'rejected' | 'recalled' | 'expired'; review_note: string | null; is_legacy: boolean;
};
type Sale = TrackingDetails & {
  can_update_order_status?: boolean;
  ghn_cod_expected?: number | null; ghn_cod_received?: number | null; ghn_cod_confirmed_at?: string | null;
  ghn_connected?: boolean; ghn_can_create?: boolean; ghn_client_code?: string; ghn_fee?: number | null; ghn_pickup_label?: string;
  shipping_ward?: string; shipping_district?: string; shipping_province?: string;
  id: number; status: string; payment_status: string; payment_method: string; created_at: string;
  shipping_name?: string; shipping_phone?: string; shipping_address?: string; packed_at?: string; carrier?: string; tracking_number?: string; seller_subtotal: number;
  items: { product_id: number; product_name: string; quantity: number; unit_price: number; batches?: { batch_code: string; quantity: number }[] }[];
};
type Review = { id: number; rating: number; comment?: string; customer_name?: string; product_name: string; created_at: string };

type SellerIssue = ReturnDetails & { product_name?: string; id: number; order_id: number; issue_type: string; description: string; evidence_url?: string; status: string; response?: string };
type ReportLine = { day: string; orders: number; units: number; subtotal: number; completed_paid_subtotal: number; completed_paid_cod_subtotal: number };
type SellerPayout = {
  order_id: number; payment_method: string; gross: number; seller_discount: number; returned_net: number; fee: number;
  balance: number; prepared_amount: number; paid_amount: number; payout_status?: 'prepared' | 'paid';
  paid_at?: string; transfer_reference?: string;
};
type ShopVoucher = { code: string; discount_percent: number; starts_on: string; ends_on: string; max_uses: number; use_count: number; active: boolean | number };
const voucherFields = [
  { key: 'code', label: 'Mã giảm giá', placeholder: 'Ví dụ VUONXANH10', numeric: false },
  { key: 'discount_percent', label: 'Mức giảm (%)', placeholder: '10', numeric: true },
  { key: 'starts_on', label: 'Ngày bắt đầu', placeholder: 'YYYY-MM-DD', numeric: false },
  { key: 'ends_on', label: 'Ngày kết thúc', placeholder: 'YYYY-MM-DD', numeric: false },
  { key: 'max_uses', label: 'Giới hạn lượt dùng', placeholder: '50', numeric: true },
] as const;
const emptyVoucher = { code: '', discount_percent: '', starts_on: '', ends_on: '', max_uses: '' };
type Photo = { uri: string; data: string };
const tabs: { id: Tab; label: string; icon: number }[] = [
  { id: 'summary', label: 'Tổng quan', icon: require('./assets/house.png') },
  { id: 'products', label: 'Sản phẩm', icon: require('./assets/categories.png') },
  { id: 'batches', label: 'Lô hàng', icon: require('./assets/categories.png') },
  { id: 'orders', label: 'Đơn bán', icon: require('./assets/order-confirmed.png') },
  { id: 'reviews', label: 'Đánh giá', icon: require('./assets/order-review.png') },
  { id: 'support', label: 'Hỗ trợ', icon: require('./assets/messages.png') },
];
const orderStatuses = [
  { id: 'all', label: 'Tất cả' }, { id: 'pending', label: 'Chờ xác nhận' },
  { id: 'unpacked', label: 'Chờ đóng gói' }, { id: 'confirmed', label: 'Chờ giao' }, { id: 'shipping', label: 'Đang giao' },
  { id: 'completed', label: 'Hoàn thành' }, { id: 'cancelled', label: 'Đã hủy' },
] as const;
const shopStatus: Record<string, string> = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Bị từ chối' };
const money = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });

function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function SellerWorkspace({ token, name, userId, request, pushOrder, onVerifyPhone }: { token: string; name: string; userId: number; request: Request; pushOrder?: { id?: number } | null; onVerifyPhone: () => void }) {
  const [traceLabel, setTraceLabel] = useState<{ id: number; image: string; code: string; name: string; batchId?: number } | null>(null);
  const [openingLabel, setOpeningLabel] = useState(false);
  const [tab, setTab] = useState<Tab>('summary');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [products, setProducts] = useState<CatalogItem[]>([]);
  const [batches, setBatches] = useState<ProductBatch[]>([]);
  const [batchDraft, setBatchDraft] = useState({ product_id: '', quantity: '', harvest_date: new Date().toISOString().slice(0, 10), expiry_date: '', quality_standard: '', region: '', storage_condition: '', notes: '' });
  const [categories, setCategories] = useState<Category[]>([]);
  const [orders, setOrders] = useState<Sale[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [payouts, setPayouts] = useState<SellerPayout[]>([]);
  const [vouchers, setVouchers] = useState<ShopVoucher[]>([]);
  const [voucherDraft, setVoucherDraft] = useState(emptyVoucher);
  const [storefrontDraft, setStorefrontDraft] = useState({ description: '', logo_url: '', cover_image_url: '' });
  const [issues, setIssues] = useState<SellerIssue[]>([]);
  const [traffic, setTraffic] = useState<{ product_views: number; shop_views: number; viewers: number; purchasers: number } | null>(null);
  const [report, setReport] = useState<ReportLine[]>([]);
  const [days, setDays] = useState(30);
  const [orderQuery, setOrderQuery] = useState('');
  const [shippingOrder, setShippingOrder] = useState<Sale | null>(null);
  const [packing, setPacking] = useState<{ id: number; carrier: string; tracking_number: string } | null>(null);
  const [returnDraft, setReturnDraft] = useState<{ id: number; action: 'approve' | 'decline'; text: string } | null>(null);
  const [responseDraft, setResponseDraft] = useState<{ id: number; text: string } | null>(null);
  const [variantDraft, setVariantDraft] = useState<{ parentId: number; id?: number; label: string; unit: string; price: string; stock: string } | null>(null);
  const [editor, setEditor] = useState<{ product?: CatalogItem } | null>(null);
  const [orderFilter, setOrderFilter] = useState<(typeof orderStatuses)[number]['id']>('all');
  const [inventoryFilter, setInventoryFilter] = useState<'all' | 'low' | 'out'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const updating = useRef(false);

  useEffect(() => {
    if (!pushOrder) return;
    setTab('orders');
    setOrderFilter('all');
    setOrderQuery(pushOrder.id ? '#' + pushOrder.id : '');
    setReload(value => value + 1);
  }, [pushOrder]);

  useEffect(() => {
    let active = true;
    request<Category[]>('/categories').then(data => { if (active) setCategories(data); }).catch(() => {});
    return () => { active = false; };
  }, [request]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const load = async () => {
      try {
        const shop = await request<Summary>('/seller/summary', undefined, token);
        if (!active) return;
        setSummary(shop);
        setStorefrontDraft({
          description: shop.seller?.description || '',
          logo_url: shop.seller?.logo_url || '',
          cover_image_url: shop.seller?.cover_image_url || '',
        });
        if (tab !== 'summary' && shop.seller?.status !== 'approved') return;
        if (tab === 'summary') {
          const lines = await request<ReportLine[]>(`/seller/sales-report?days=${days}`, undefined, token);
          const visits = await request<{ product_views: number; shop_views: number; viewers: number; purchasers: number }>(
            `/seller/traffic-report?days=${days}`, undefined, token,
          );
          if (active) setTraffic(visits);
          if (active) setReport(lines);
        } else if (tab === 'products') {
          const items = await request<CatalogItem[]>('/seller/products', undefined, token);
          if (active) setProducts(items);
        } else if (tab === 'batches') {
          const [items, lots] = await Promise.all([
            request<CatalogItem[]>('/seller/products', undefined, token),
            request<ProductBatch[]>('/seller/batches', undefined, token),
          ]);
          if (active) {
            setProducts(items);
            setBatches(lots);
            setBatchDraft(current => ({ ...current, product_id: current.product_id || String(items.find(item => item.is_active && item.product_food_safety_status === 'verified' && !item.variant_parent_id)?.id || '') }));
          }
        } else if (tab === 'orders') {
          const items = await request<Sale[]>('/seller/orders', undefined, token);
          if (active) setOrders(items);
        } else if (tab === 'reviews') {
          const items = await request<Review[]>('/seller/reviews', undefined, token);
          if (active) setReviews(items);
        } else if (tab === 'payouts') {
          const items = await request<SellerPayout[]>('/seller/payouts', undefined, token);
          if (active) setPayouts(items);
        } else if (tab === 'vouchers') {
          const items = await request<ShopVoucher[]>('/seller/vouchers', undefined, token);
          if (active) setVouchers(items);
        } else if (tab === 'support') {
          const items = await request<SellerIssue[]>('/seller/complaints', undefined, token);
          if (active) setIssues(items);
        }
      } catch (reason) {
        if (active) setError(message(reason, 'Không tải được dữ liệu gian hàng.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [tab, days, reload, request, token]);

  async function runUpdate(path: string, method: string, payload: object | undefined, success: string) {
    if (updating.current) return;
    updating.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request(path, payload, token, method);
      setNotice(success);
      if (path === '/seller/vouchers' && method === 'POST') setVoucherDraft(emptyVoucher);
      setPacking(null);
      setReturnDraft(null);
      setVariantDraft(null);
      if (path === '/seller/batches' && method === 'POST') setBatchDraft(current => ({ ...current, quantity: '', expiry_date: '', quality_standard: '', region: '', notes: '' }));
      setResponseDraft(null);
      setReload(value => value + 1);
    } catch (reason) {
      setError(message(reason, 'Không lưu được thay đổi.'));
    } finally {
      updating.current = false;
      setBusy(false);
    }
  }

  if (shippingOrder) return <GhnShipmentEditor order={shippingOrder} token={token} request={request}
    onBack={() => setShippingOrder(null)} onCreated={code => {
      setShippingOrder(null);
      setNotice(`Đã tạo vận đơn GHN ${code}.`);
      setReload(value => value + 1);
    }} />;

  if (editor) return <ProductEditor item={editor.product} categories={categories} request={request} token={token} sellerId={userId}
    onClose={() => setEditor(null)} onSaved={() => {
      setEditor(null);
      setNotice('Đã lưu sản phẩm.');
      setReload(value => value + 1);
    }} />;

  const variantsByParent = new Map<number, CatalogItem[]>();
  for (const item of products) {
    if (!item.variant_parent_id || !item.is_active) continue;
    const list = variantsByParent.get(item.variant_parent_id) ?? [];
    list.push(item);
    variantsByParent.set(item.variant_parent_id, list);
  }
  const visibleProducts = products.filter(item => !item.variant_parent_id &&
    [item, ...(variantsByParent.get(item.id) ?? [])].some(option =>
      option.name.toLocaleLowerCase('vi-VN').includes(search.trim().toLocaleLowerCase('vi-VN'))));
  const inventoryStatus = (item: CatalogItem) => {
    const variants = variantsByParent.get(item.id) ?? [];
    const stockValues = variants.length ? variants.map(option => Number(option.stock)) : [Number(item.stock)];
    if (stockValues.every(stock => stock <= 0)) return 'out';
    if (stockValues.some(stock => stock > 0 && stock <= 10)) return 'low';
    return 'ok';
  };
  const lowStockCount = visibleProducts.filter(item => inventoryStatus(item) === 'low').length;
  const outOfStockCount = visibleProducts.filter(item => inventoryStatus(item) === 'out').length;
  const filteredProducts = visibleProducts.filter(item => inventoryFilter === 'all' || inventoryStatus(item) === inventoryFilter);
  const query = orderQuery.trim().replace(/^#/, '').toLocaleLowerCase('vi-VN');
  const visibleOrders = orders.filter(order => (orderFilter === 'all' || order.status === orderFilter ||
    (orderFilter === 'unpacked' && order.status === 'confirmed' && !order.packed_at)) &&
    (!query || [String(order.id), order.shipping_name, order.tracking_number]
      .some(value => value?.toLocaleLowerCase('vi-VN').includes(query))));
  const reportSubtotal = report.reduce((total, row) => total + Number(row.subtotal), 0);
  const completedPaid = report.reduce((total, row) => total + Number(row.completed_paid_subtotal ?? 0), 0);
  const completedPaidCod = report.reduce((total, row) => total + Number(row.completed_paid_cod_subtotal ?? 0), 0);

  async function openTraceLabel(id: number) {
    setOpeningLabel(true);
    setTraceLabel(null);
    try {
      const label = await request<{ image: string; code: string; name: string }>(`/seller/products/${id}/trace-label`, undefined, token);
      setTraceLabel({ ...label, id });
    } catch (reason) {
      Alert.alert('Không mở được tem QR', reason instanceof Error ? reason.message : 'Hãy thử lại.');
    } finally {
      setOpeningLabel(false);
    }
  }

  async function openBatchTraceLabel(id: number) {
    setOpeningLabel(true);
    setTraceLabel(null);
    try {
      const label = await request<{ image: string; code: string; name: string }>(`/seller/batches/${id}/trace-label`, undefined, token);
      setTraceLabel({ ...label, id, batchId: id });
    } catch (reason) {
      Alert.alert('Không mở được tem QR', reason instanceof Error ? reason.message : 'Hãy thử lại.');
    } finally { setOpeningLabel(false); }
  }

  async function printTraceLabel(label: { image: string; code: string; name: string }) {
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(label.image)) return;
    try {
      await printAsync({ html: `<!doctype html><html lang="vi"><head><meta charset="utf-8"></head>
        <body style="font:14pt sans-serif"><section style="width:65mm;text-align:center">
        <strong>${escapePrintText(label.name)}</strong>
        <img src="${label.image}" width="220" height="220" alt="Mã QR truy xuất">
        <div>${escapePrintText(label.code)}</div></section></body></html>` });
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '';
      if (!/cancel|did not complete automatically/i.test(message)) {
        Alert.alert('Không mở được trình in', 'Hãy kiểm tra cài đặt in trên điện thoại rồi thử lại.');
      }
    }
  }

  async function printOrder(order: Sale) {
    const lines = [
      ['Người gửi', summary?.seller?.farm_name || name],
      ['Người nhận', order.shipping_name],
      ['Điện thoại', order.shipping_phone],
      ['Địa chỉ', order.shipping_address],
      ['Đơn vị giao hàng', order.carrier],
      ['Mã vận đơn', order.tracking_number],
    ].filter(([, value]) => value)
      .map(([label, value]) => `<dt>${escapePrintText(label ?? '')}</dt><dd>${escapePrintText(value ?? '')}</dd>`).join('');
    const items = order.items.map(item =>
      `<tr><td>${escapePrintText(item.product_name)}</td><td>${escapePrintText(String(item.quantity))}</td></tr>`).join('');
    try {
      await printAsync({ html: `<!doctype html><html lang="vi"><head><meta charset="utf-8">
        <style>
          body { font: 14pt sans-serif; margin: 24pt; }
          h1 { font-size: 20pt; } dl { display: grid; grid-template-columns: 120pt 1fr; gap: 8pt; }
          dt { font-weight: bold; } dd { margin: 0; overflow-wrap: anywhere; }
          table { border-collapse: collapse; width: 100%; } td, th { padding: 6pt; border-bottom: 1px solid #aaa; text-align: left; }
        </style></head><body>
        <h1>Phiếu đóng gói AgriSmart · ${escapePrintText(String(order.id))}</h1>
        <dl>${lines}</dl><table><thead><tr><th>Sản phẩm</th><th>Số lượng</th></tr></thead><tbody>${items}</tbody></table>
        </body></html>` });
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '';
      if (!/cancel|did not complete automatically/i.test(message)) {
        Alert.alert('Không mở được trình in', 'Hãy kiểm tra cài đặt in trên điện thoại rồi thử lại.');
      }
    }
  }

  const canManage = summary?.seller?.status === 'approved' || tab === 'summary';
  return (
    <View style={styles.page}>
      <ScrollView style={styles.page} contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => setReload(value => value + 1)} />}>
        {!canManage && <Text accessibilityRole="text" style={styles.muted}>
          {summary ? 'Gian hàng cần được duyệt trước khi quản lý bán hàng.' : 'Đang kiểm tra hồ sơ gian hàng…'}
        </Text>}
        {!!notice && <FeedbackBanner tone="success" message={notice} />}
        {!!error && <View style={styles.card}>
          <FeedbackBanner tone="error" message={error} />
          <SellerButton label="Thử lại" secondary onPress={() => setReload(value => value + 1)} />
        </View>}
        {tab === 'summary' && (
          <>
            <View style={styles.shopCard}>
              <Text accessibilityRole="header" style={styles.shopName}>{summary?.seller?.farm_name || name}</Text>
              {!!summary?.seller?.farm_address && <Text style={styles.shopText}>{summary.seller.farm_address}</Text>}
              {summary && <Text style={styles.shopText}>{summary.seller
                ? shopStatus[summary.seller.status] ?? summary.seller.status : 'Chưa có hồ sơ gian hàng'}</Text>}
              {!!summary?.seller?.review_note && <Text style={styles.shopText}>{summary.seller.review_note}</Text>}
            </View>
            {summary?.seller && <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.title}>Hồ sơ công khai gian hàng</Text>
              <Text style={styles.muted}>Cập nhật giới thiệu, logo và ảnh bìa. Nội dung này không thay đổi trạng thái duyệt cửa hàng.</Text>
              <View style={styles.field}>
                <Text style={styles.name}>Giới thiệu cửa hàng</Text>
                <TextInput accessibilityLabel="Giới thiệu cửa hàng" value={storefrontDraft.description} maxLength={1000}
                  onChangeText={description => setStorefrontDraft(current => ({ ...current, description }))} multiline
                  placeholder="Giới thiệu nông sản và cách cửa hàng thu hoạch, bảo quản…" placeholderTextColor="#64746a"
                  style={[styles.input, styles.storefrontDescription]} />
                <Text style={styles.muted}>{storefrontDraft.description.length}/1000</Text>
              </View>
              <View style={styles.field}>
                <Text style={styles.name}>Liên kết HTTPS đến logo</Text>
                <TextInput accessibilityLabel="Liên kết logo" value={storefrontDraft.logo_url} maxLength={1000}
                  onChangeText={logo_url => setStorefrontDraft(current => ({ ...current, logo_url }))} autoCapitalize="none"
                  keyboardType="url" placeholder="https://…" placeholderTextColor="#64746a" style={styles.input} />
              </View>
              <View style={styles.field}>
                <Text style={styles.name}>Liên kết HTTPS đến ảnh bìa</Text>
                <TextInput accessibilityLabel="Liên kết ảnh bìa" value={storefrontDraft.cover_image_url} maxLength={1000}
                  onChangeText={cover_image_url => setStorefrontDraft(current => ({ ...current, cover_image_url }))} autoCapitalize="none"
                  keyboardType="url" placeholder="https://…" placeholderTextColor="#64746a" style={styles.input} />
              </View>
              {!!storefrontDraft.cover_image_url && <Image source={{ uri: storefrontDraft.cover_image_url }} style={styles.storefrontPreview} />}
              <SellerButton label={busy ? 'Đang lưu…' : 'Lưu hồ sơ gian hàng'} disabled={busy}
                onPress={() => void runUpdate('/seller/profile/storefront', 'PATCH', storefrontDraft, 'Đã cập nhật hồ sơ công khai gian hàng.')} />
            </View>}
            {summary?.seller?.status === 'approved' && <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.title}>Việc cần làm</Text>
              <View style={styles.wrapped}>
                <SellerButton label={`Chờ xác nhận (${summary.pending_orders})`} secondary
                  onPress={() => { setOrderQuery(''); setOrderFilter('pending'); setTab('orders'); }} />
                <SellerButton label={`Chờ đóng gói (${summary.unpacked_orders})`} secondary
                  onPress={() => { setOrderQuery(''); setOrderFilter('unpacked'); setTab('orders'); }} />
              </View>
            </View>}
            {summary && <View style={styles.statGrid}>
              <SellerStat label="Sản phẩm đang bán" value={String(summary.products)} />
              <SellerStat label="Người theo dõi gian hàng" value={String(summary.follower_count ?? 0)} />
              <SellerStat label="Lượt lưu sản phẩm đang bán" value={String(summary.saved_product_count ?? 0)} />
              <SellerStat label="Tồn kho" value={Number(summary.inventory_units).toLocaleString('vi-VN')} />
              <SellerStat label="Đơn đã xác nhận" value={String(summary.orders)} />
              <SellerStat label="Giá trị đơn đã xác nhận" value={money.format(Number(summary.revenue))} />
            </View>}
            <View style={styles.card}>
              <SellerButton label="Xác minh số điện thoại" secondary onPress={onVerifyPhone} />
              {summary?.seller?.status === 'approved' && <>
                <SellerButton label="Đối soát chi trả" secondary onPress={() => { setNotice(''); setTab('payouts'); }} />
                <SellerButton label="Mã giảm giá của gian hàng" secondary onPress={() => { setNotice(''); setTab('vouchers'); }} />
              </>}
              <Text accessibilityRole="header" style={styles.title}>Doanh số</Text>
              <View style={styles.wrapped}>
                {[7, 30, 90].map(period => <SellerButton key={period} label={`${period} ngày`} secondary={period !== days}
                  disabled={loading} onPress={() => setDays(period)} />)}
              </View>
              <Text style={styles.notice}>{money.format(reportSubtotal)}</Text>
              {traffic && !loading && <View style={styles.field}>
                <Text style={styles.name}>Lượt xem và chuyển đổi</Text>
                <Text style={styles.muted}>{traffic.product_views} lượt xem sản phẩm · {traffic.shop_views} lượt vào gian hàng</Text>
                <Text style={styles.muted}>{traffic.purchasers}/{traffic.viewers} khách xem có đơn được xác nhận
                  {traffic.viewers > 0 ? ` (${(100 * traffic.purchasers / traffic.viewers).toFixed(1)}%)` : ''}</Text>
                <Text style={styles.muted}>Chỉ tính khách đã đăng nhập và bật cá nhân hóa. Mỗi khách được tính một lượt trên mỗi sản phẩm hoặc gian hàng mỗi ngày.</Text>
              </View>}
              <Text style={styles.muted}>Giá trị mặt hàng của gian hàng trong các đơn đã xác nhận.</Text>
              <View style={styles.row}>
                <Text style={[styles.muted, styles.grow]}>Đơn hoàn thành thanh toán online</Text>
                <Text style={styles.notice}>{money.format(completedPaid)}</Text>
              </View>
              <View style={styles.row}>
                <Text style={[styles.muted, styles.grow]}>Đơn COD hoàn thành đã thu tiền</Text>
                <Text style={styles.notice}>{money.format(completedPaidCod)}</Text>
              </View>
              {!loading && !report.length && <Text style={styles.muted}>Chưa có doanh số trong khoảng này.</Text>}
              {report.map(row => (
                <View style={styles.row} key={row.day}>
                  <Text style={styles.muted}>{row.day} · {row.orders} đơn</Text>
                  <Text style={styles.notice}>{money.format(Number(row.subtotal))}</Text>
                </View>
              ))}
            </View>
          </>
        )}
        {canManage && tab === 'products' && (
          <>
            <View style={styles.row}>
              <Text accessibilityRole="header" style={styles.title}>Sản phẩm</Text>
              {summary?.seller?.status === 'approved' &&
                <SellerButton label="Đăng sản phẩm" onPress={() => setEditor({})} disabled={loading || busy} />}
            </View>
            {summary && summary.seller?.status !== 'approved' &&
              <Text style={styles.muted}>Gian hàng cần được duyệt trước khi đăng sản phẩm mới.</Text>}
            <TextInput accessibilityLabel="Tìm trong sản phẩm" placeholder="Tìm trong sản phẩm" placeholderTextColor="#64746a"
              value={search} onChangeText={setSearch} style={styles.input} />
            <Text style={styles.muted}>Sản phẩm chỉ hiển thị cho người mua sau khi minh chứng ATTP được quản trị viên xác minh.</Text>
            <View style={styles.wrapped} accessibilityRole="tablist">
              {([
                ['all', `Tất cả · ${visibleProducts.length}`],
                ['low', `Sắp hết · ${lowStockCount}`],
                ['out', `Hết hàng · ${outOfStockCount}`],
              ] as const).map(([value, label]) => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: inventoryFilter === value }}
                onPress={() => setInventoryFilter(value)} style={[styles.inventoryChip, inventoryFilter === value && styles.inventoryChipSelected]}>
                <Text style={[styles.inventoryChipText, inventoryFilter === value && styles.inventoryChipTextSelected]}>{label}</Text>
              </Pressable>)}
            </View>
            {!loading && !filteredProducts.length && <Text style={styles.muted}>{search.trim()
              ? 'Không tìm thấy sản phẩm phù hợp.' : inventoryFilter !== 'all' ? 'Không có sản phẩm thuộc bộ lọc này.' : 'Gian hàng chưa có sản phẩm.'}</Text>}
            {filteredProducts.map(item => (
              <View key={item.id} style={styles.card}>
                <View style={styles.row}>
                  <Text style={[styles.name, styles.grow]}>{item.name}</Text>
                  <Text style={!item.is_active ? styles.status : item.product_food_safety_status === 'rejected' ? styles.error : item.product_food_safety_status === 'pending' || !item.product_food_safety_status ? styles.stockLowStatus : inventoryStatus(item) === 'out' ? styles.stockOutStatus : inventoryStatus(item) === 'low' ? styles.stockLowStatus : styles.status}>
                    {!item.is_active ? 'Đã ẩn' : item.product_food_safety_status === 'verified' ? inventoryStatus(item) === 'out' ? 'Hết hàng' : inventoryStatus(item) === 'low' ? 'Sắp hết' : 'Đang hiển thị' : item.product_food_safety_status === 'pending' ? 'Chờ xác minh ATTP' : item.product_food_safety_status === 'rejected' ? 'Bổ sung minh chứng ATTP' : 'Chưa khai báo ATTP'}
                  </Text>
                </View>
                <Text style={styles.notice}>{money.format(Number(item.price))} / {item.unit}</Text>
                <Text style={styles.muted}>Tồn kho · {item.stock} {item.unit}{item.traceability_code ? ` · ${item.traceability_code}` : ''}</Text>
                {!!item.pending_batch_count && <Text style={styles.stockLowStatus}>{item.pending_batch_count} lô đang chờ quản trị viên duyệt</Text>}
                {!!item.expiring_batch_count && <Text style={styles.stockLowStatus}>{item.expiring_batch_count} lô sắp hết hạn · kiểm tra mục Lô hàng</Text>}
                <Text style={item.product_food_safety_status === 'verified' ? styles.notice : item.product_food_safety_status === 'rejected' ? styles.error : styles.muted}>
                  Minh chứng ATTP · {item.product_food_safety_status === 'verified' ? 'Đã xác minh' : item.product_food_safety_status === 'pending' ? 'Đang chờ duyệt' : item.product_food_safety_status === 'rejected' ? 'Bị từ chối · cần tải lại' : 'Chưa tải lên'}
                </Text>
                <View style={styles.wrapped}>
                  {!!item.is_active && item.product_food_safety_status === 'verified' && !!item.traceability_code?.trim() && (
                    <SellerButton label="Xem tem QR" secondary disabled={busy || openingLabel} onPress={() => void openTraceLabel(item.id)} />
                  )}
                  <SellerButton label="Chỉnh sửa" secondary disabled={busy} onPress={() => setEditor({ product: item })} />
                  {!!item.is_active && <SellerButton label="Thêm quy cách" secondary disabled={busy} onPress={() =>
                    setVariantDraft({ parentId: item.id, label: '', unit: '', price: '', stock: '' })} />}
                  {!!item.is_active && <SellerButton label="Ẩn sản phẩm" secondary disabled={busy}
                    onPress={() => Alert.alert('Ẩn sản phẩm?', item.name, [
                      { text: 'Quay lại', style: 'cancel' },
                      { text: 'Ẩn', onPress: () => void runUpdate(`/products/${item.id}`, 'DELETE', undefined, 'Đã ẩn sản phẩm.') },
                    ])} />}
                </View>
                {variantsByParent.get(item.id)?.map(option => <View key={option.id} style={styles.card}>
                  <Text style={styles.name}>{option.variant_label} · {money.format(Number(option.price))} / {option.unit}</Text>
                  <Text style={styles.muted}>Tồn kho · {option.stock} {option.unit}</Text>
                  <View style={styles.wrapped}>
                    <SellerButton label="Sửa giá và tồn kho" secondary disabled={busy || !item.is_active} onPress={() => setVariantDraft({
                      parentId: item.id, id: option.id, label: option.variant_label ?? '', unit: option.unit,
                      price: String(option.price), stock: String(option.stock),
                    })} />
                    <SellerButton label="Ẩn quy cách" secondary disabled={busy || !item.is_active} onPress={() =>
                      Alert.alert('Ẩn quy cách?', option.variant_label ?? option.name, [
                        { text: 'Quay lại', style: 'cancel' },
                        { text: 'Ẩn', onPress: () => void runUpdate(`/products/${option.id}`, 'DELETE', undefined, 'Đã ẩn quy cách.') },
                      ])} />
                  </View>
                </View>)}
                {variantDraft?.parentId === item.id && <View style={styles.card}>
                  <Text style={styles.name}>{variantDraft.id ? variantDraft.label : 'Thêm quy cách bán (500 g, 1 kg…)'}</Text>
                  {!variantDraft.id && <Text style={styles.muted}>Mỗi quy cách có giá và tồn kho riêng; người mua chọn cỡ khi mua.</Text>}
                  {([
                    ['label', 'Tên quy cách (ví dụ Túi 500 g)'],
                    ['unit', 'Đơn vị bán (ví dụ túi)'],
                    ['price', 'Giá bán (đồng)'],
                    ['stock', 'Tồn kho'],
                  ] as const).filter(([field]) => field !== 'label' || !variantDraft.id).map(([field, label]) =>
                    <TextInput key={field} accessibilityLabel={label} placeholder={label} style={styles.input}
                      value={variantDraft[field]} editable={!busy} keyboardType={field === 'price' || field === 'stock' ? 'numeric' : 'default'}
                      onChangeText={value => setVariantDraft(old => old ? { ...old, [field]: value } : old)} />)}
                  <View style={styles.wrapped}>
                    <SellerButton label="Lưu quy cách" disabled={busy || [variantDraft.label, variantDraft.unit, variantDraft.price, variantDraft.stock].some(value => !value.trim())}
                      onPress={() => void runUpdate(
                        variantDraft.id ? `/products/${variantDraft.id}` : `/seller/products/${item.id}/variants`,
                        variantDraft.id ? 'PATCH' : 'POST',
                        { label: variantDraft.label, unit: variantDraft.unit, price: Number(variantDraft.price), stock: Number(variantDraft.stock) },
                        'Đã lưu quy cách.',
                      )} />
                    <SellerButton label="Đóng" secondary disabled={busy} onPress={() => setVariantDraft(null)} />
                  </View>
                </View>}
                {!traceLabel?.batchId && traceLabel?.id === item.id && !!item.is_active && (
                  <View style={styles.card}>
                    <Image accessibilityLabel={`Tem QR truy xuất ${traceLabel.name}`} source={{ uri: traceLabel.image }}
                      style={{ width: 220, height: 220, maxWidth: '100%', alignSelf: 'center' }} resizeMode="contain" />
                    <Text selectable style={styles.name}>{traceLabel.code}</Text>
                    <View style={styles.actions}>
                      <SellerButton label="In tem QR" onPress={() => void printTraceLabel(traceLabel)} />
                      <SellerButton label="Đóng tem" secondary onPress={() => setTraceLabel(null)} />
                    </View>
                  </View>
                )}
              </View>
            ))}
          </>
        )}
        {canManage && tab === 'batches' && (
          <>
            <Text accessibilityRole="header" style={styles.title}>Lô hàng</Text>
            <Text style={styles.muted}>Minh chứng ATTP thuộc sản phẩm. Mỗi lô lưu riêng ngày thu hoạch, hạn dùng và lượng hàng; lô mới phải được duyệt trước khi cộng vào tồn bán.</Text>
            <View style={styles.card}>
              <Text style={styles.name}>Chọn sản phẩm đã xác minh ATTP</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.actions}>
                {products.filter(item => item.is_active && item.product_food_safety_status === 'verified').map(item => (
                  <SellerButton key={item.id} label={`${item.name}${item.variant_label ? ` · ${item.variant_label}` : ''}`} secondary={batchDraft.product_id !== String(item.id)} disabled={busy}
                    onPress={() => setBatchDraft(current => ({ ...current, product_id: String(item.id) }))} />
                ))}
              </ScrollView>
              {!products.some(item => item.is_active && item.product_food_safety_status === 'verified') && <Text style={styles.muted}>Chưa có sản phẩm đang bán đã được xác minh ATTP.</Text>}
              {([['quantity', 'Số lượng lô'], ['harvest_date', 'Ngày thu hoạch · YYYY-MM-DD'], ['expiry_date', 'Hạn sử dụng · YYYY-MM-DD (không bắt buộc)'], ['quality_standard', 'Tiêu chuẩn chất lượng'], ['region', 'Vùng thu hoạch'], ['storage_condition', 'Điều kiện bảo quản'], ['notes', 'Ghi chú']] as const).map(([key, label]) => (
                <TextInput key={key} accessibilityLabel={label} placeholder={label} placeholderTextColor="#64746a" style={styles.input}
                  value={batchDraft[key]} editable={!busy} keyboardType={key === 'quantity' ? 'numeric' : 'default'} maxLength={key === 'notes' ? 255 : key === 'quality_standard' || key === 'region' ? 160 : 255}
                  onChangeText={value => setBatchDraft(current => ({ ...current, [key]: value }))} />
              ))}
              <SellerButton label={busy ? 'Đang gửi duyệt…' : 'Tạo lô chờ duyệt'} disabled={busy || !batchDraft.product_id || !/^\d+$/.test(batchDraft.quantity) || Number(batchDraft.quantity) < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(batchDraft.harvest_date)}
                onPress={() => void runUpdate('/seller/batches', 'POST', {
                  product_id: Number(batchDraft.product_id), quantity: Number(batchDraft.quantity), harvest_date: batchDraft.harvest_date,
                  expiry_date: batchDraft.expiry_date || null, quality_standard: batchDraft.quality_standard,
                  region: batchDraft.region, storage_condition: batchDraft.storage_condition, notes: batchDraft.notes,
                }, 'Lô đã gửi quản trị viên duyệt; số lượng chưa cộng vào tồn bán.')} />
            </View>
            {!loading && !batches.length && <Text style={styles.muted}>Chưa có lô hàng. Tồn kho cũ sẽ được giữ trong lô chuyển tiếp cho đến khi bạn tạo lô chi tiết.</Text>}
            {batches.map(batch => <View key={batch.id} style={styles.card}>
              <View style={styles.row}><Text style={[styles.name, styles.grow]}>{batch.product_name}</Text>
                <Text style={batch.status === 'approved' ? styles.status : batch.status === 'pending' ? styles.stockLowStatus : styles.error}>{batch.status === 'approved' ? 'Đã duyệt' : batch.status === 'pending' ? 'Chờ duyệt' : batch.status === 'recalled' ? 'Đã thu hồi' : batch.status === 'expired' ? 'Đã hết hạn' : 'Bị từ chối'}</Text>
              </View>
              {!!batch.is_legacy && <Text style={styles.muted}>Lô chuyển tiếp · tồn kho cũ chưa gắn thông tin thu hoạch chi tiết.</Text>}
              <Text style={styles.muted}>Mã lô · {batch.batch_code} · Thu hoạch · {String(batch.harvest_date).slice(0, 10)}{batch.expiry_date ? ` · Hạn dùng · ${String(batch.expiry_date).slice(0, 10)}` : ''}</Text>
              <Text style={styles.muted}>Còn {Number(batch.remaining_quantity).toLocaleString('vi-VN')} / {Number(batch.quantity).toLocaleString('vi-VN')} {batch.unit}</Text>
              {[batch.region, batch.quality_standard, batch.storage_condition].filter(Boolean).length > 0 && <Text style={styles.muted}>{[batch.region, batch.quality_standard, batch.storage_condition].filter(Boolean).join(' · ')}</Text>}
              {!!batch.review_note && <Text style={styles.error}>Phản hồi · {batch.review_note}</Text>}
              {!!batch.expiry_date && batch.status === 'approved' && new Date(batch.expiry_date).getTime() <= Date.now() + 14 * 86400000 && new Date(batch.expiry_date).getTime() >= Date.now() && <Text style={styles.stockLowStatus}>Lô sắp hết hạn trong 14 ngày.</Text>}
              {batch.status === 'approved' && !batch.is_legacy && <View style={styles.wrapped}>
                <SellerButton label="Xem tem QR" secondary disabled={openingLabel || busy} onPress={() => void openBatchTraceLabel(batch.id)} />
              </View>}
              {traceLabel?.batchId === batch.id && <View style={styles.card}>
                <Image accessibilityLabel={`Tem QR lô ${traceLabel.code}`} source={{ uri: traceLabel.image }} style={{ width: 220, height: 220, maxWidth: '100%', alignSelf: 'center' }} resizeMode="contain" />
                <Text selectable style={styles.name}>{traceLabel.code}</Text>
                <View style={styles.actions}><SellerButton label="In tem QR" onPress={() => void printTraceLabel(traceLabel)} /><SellerButton label="Đóng tem" secondary onPress={() => setTraceLabel(null)} /></View>
              </View>}
            </View>)}
          </>
        )}
        {canManage && tab === 'orders' && (
          <>
            <Text accessibilityRole="header" style={styles.title}>Đơn bán</Text>
            <TextInput accessibilityLabel="Tìm đơn bán" placeholder="Mã đơn, tên người nhận hoặc mã vận đơn"
              placeholderTextColor="#64746a" style={styles.input} value={orderQuery} onChangeText={setOrderQuery} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.actions}>
              {orderStatuses.map(item => (
                <SellerButton key={item.id} label={item.label} secondary={orderFilter !== item.id} onPress={() => setOrderFilter(item.id)} />
              ))}
            </ScrollView>
            {!loading && !visibleOrders.length && <Text style={styles.muted}>Chưa có đơn ở trạng thái này.</Text>}
            {visibleOrders.map(order => {
              const next = order.can_update_order_status ? (order.status === 'pending' ? 'confirmed' : order.status === 'confirmed' ? 'shipping' : null) : null;
              const waitsForPayment = order.payment_method !== 'cod' && order.payment_status !== 'paid';
              return (
                <View key={order.id} style={styles.card}>
                  <View style={styles.row}>
                    <Text style={styles.name}>Đơn #{order.id}</Text>
                    <Text style={styles.status}>{orderStatuses.find(item => item.id === order.status)?.label ?? order.status}</Text>
                  </View>
                  <Text style={styles.muted}>{new Date(order.created_at).toLocaleString('vi-VN')}</Text>
                  {!!order.shipping_name && <Text style={styles.muted}>{order.shipping_name}</Text>}
                  {!!order.shipping_address && <Text style={styles.muted}>{order.shipping_address}</Text>}
                  {order.items.map(item => (
                    <View key={item.product_id}>
                      <View style={styles.row}>
                        <Text style={[styles.muted, styles.grow]}>{item.quantity} × {item.product_name}</Text>
                        <Text style={styles.notice}>{money.format(Number(item.unit_price) * item.quantity)}</Text>
                      </View>
                      {!!item.batches?.length && <Text style={styles.notice}>Lô đã xuất · {item.batches.map(batch => `${batch.batch_code} (${batch.quantity})`).join(', ')}</Text>}
                    </View>
                  ))}
                  <Text style={styles.name}>Tạm tính của gian hàng · {money.format(Number(order.seller_subtotal))}</Text>
                  {order.payment_method === 'cod' && order.ghn_cod_expected != null && (
                    <View style={styles.field}>
                      <Text style={styles.muted}>COD kiện GHN · {money.format(Number(order.ghn_cod_expected))}</Text>
                      <Text style={styles.muted}>{order.ghn_cod_confirmed_at && order.ghn_cod_received != null
                        ? `Đã đối soát · ${money.format(Number(order.ghn_cod_received))}`
                        : 'Chờ AgriSmart đối soát'}</Text>
                    </View>
                  )}
                  {['confirmed', 'shipping', 'completed'].includes(order.status) && (
                    <SellerButton label="In phiếu đóng gói" secondary onPress={() => void printOrder(order)} />
                  )}
                  {!!order.packed_at && <Text style={styles.notice}>Đã đóng gói</Text>}
                  {!order.tracking_number && <Text style={styles.muted}>GHN · Chưa có mã vận đơn</Text>}
                  {!!order.tracking_number && <Text selectable style={styles.muted}>{order.carrier} · {order.tracking_number}</Text>}
                  <ShipmentTracking details={order} textStyle={styles.muted} />
                  {!!order.ghn_pickup_label && <Text style={styles.muted}>{order.ghn_pickup_label}</Text>}
                  {order.ghn_fee != null && <Text style={styles.muted}>Phí GHN · {money.format(Number(order.ghn_fee))}</Text>}
                  {order.ghn_can_create && !order.tracking_number && ['confirmed', 'shipping'].includes(order.status) && (
                    <SellerButton label="Tạo vận đơn GHN" secondary disabled={busy} onPress={() => setShippingOrder(order)} />
                  )}
                  {!!order.tracking_number && ['ghn', 'giao hàng nhanh', 'giao hang nhanh'].includes(order.carrier?.trim().toLowerCase() ?? '') &&
                    order.status !== 'cancelled' && (order.ghn_connected ?
                      <SellerButton label="Đồng bộ GHN" secondary disabled={busy}
                        onPress={() => void runUpdate(`/seller/orders/${order.id}/sync-shipment`, 'POST', {}, 'Đã đồng bộ vận đơn GHN.')} />
                      : <Text style={styles.muted}>Gian hàng chưa được cấu hình tự đồng bộ GHN.</Text>)}
                  {!order.ghn_client_code && ['confirmed', 'shipping'].includes(order.status) && (
                    packing?.id === order.id ? (
                      <View style={styles.field}>
                        <Text style={styles.muted}>Đơn vị vận chuyển · GHN</Text>
                        <TextInput accessibilityLabel="Mã vận đơn" placeholder="Mã vận đơn" style={styles.input} maxLength={100}
                          editable={!busy} value={packing.tracking_number} onChangeText={value => setPacking({ ...packing, tracking_number: value })} />
                        <View style={styles.wrapped}>
                          <SellerButton label="Lưu đóng gói" disabled={busy} onPress={() => void runUpdate(
                            `/seller/orders/${order.id}/fulfillment`, 'PATCH', { ...packing, carrier: packing.tracking_number.trim() ? 'GHN' : '' }, 'Đã lưu thông tin đóng gói.',
                          )} />
                          <SellerButton label="Đóng" secondary disabled={busy} onPress={() => setPacking(null)} />
                        </View>
                      </View>
                    ) : <SellerButton label={order.packed_at ? 'Sửa vận đơn' : 'Đóng gói / nhập vận đơn'} secondary disabled={busy}
                      onPress={() => setPacking({ id: order.id, carrier: order.carrier ?? '', tracking_number: order.tracking_number ?? '' })} />
                  )}
                  {!order.can_update_order_status && <Text style={styles.muted}>AgriSmart cập nhật trạng thái chung của đơn nhiều gian hàng.</Text>}
                  {next && (waitsForPayment ? <Text style={styles.muted}>Đang chờ xác nhận thanh toán.</Text> :
                    <SellerButton label={next === 'confirmed' ? 'Xác nhận đơn' : 'Chuyển sang giao'} disabled={busy || loading}
                      onPress={() => void runUpdate(`/orders/${order.id}/status`, 'PATCH', { status: next }, 'Đã cập nhật đơn bán.')} />)}
                </View>
              );
            })}
          </>
        )}
        {canManage && tab === 'reviews' && (
          <>
            <Text accessibilityRole="header" style={styles.title}>Đánh giá của khách</Text>
            {!loading && !reviews.length && <Text style={styles.muted}>Gian hàng chưa có đánh giá.</Text>}
            {reviews.map(review => (
              <View key={review.id} style={styles.card}>
                <View style={styles.row}><Text style={[styles.name, styles.grow]}>{review.product_name}</Text>
                  <Text style={styles.status}>{review.rating}/5 sao</Text></View>
                <Text style={styles.muted}>{review.customer_name || 'Người mua'} · {new Date(review.created_at).toLocaleDateString('vi-VN')}</Text>
                {!!review.comment && <Text style={styles.name}>{review.comment}</Text>}
              </View>
            ))}
          </>
        )}
        {canManage && tab === 'payouts' && <>
          <Text accessibilityRole="header" style={styles.title}>Đối soát chi trả</Text>
          <Text style={styles.muted}>Tối đa 100 đơn gần nhất đã hoàn thành và ghi nhận thanh toán.</Text>
          {!loading && !payouts.length && <Text style={styles.muted}>Chưa có đơn đủ điều kiện đối soát.</Text>}
          {payouts.map(item => <View key={item.order_id} style={styles.card}>
            <Text style={styles.name}>Đơn #{item.order_id} · {item.payment_method === 'cod' ? 'COD' : 'Thanh toán online'}</Text>
            <Text style={styles.muted}>Tiền hàng · {money.format(item.gross)}</Text>
            <Text style={styles.muted}>Giảm do gian hàng tài trợ · {money.format(item.seller_discount)}</Text>
            <Text style={styles.muted}>Tiền hàng đã hoàn · {money.format(item.returned_net)}</Text>
            <Text style={styles.muted}>Phí đã ghi nhận · {money.format(item.fee)}</Text>
            {item.payout_status === 'prepared' && <Text style={styles.muted}>Đang chuẩn bị chi · {money.format(item.prepared_amount)}</Text>}
            {item.payout_status === 'paid' && <Text style={styles.muted}>Đã chi · {money.format(item.paid_amount)}</Text>}
            <Text style={styles.notice}>{item.balance < 0 ? 'Chênh lệch đã chi vượt' : 'Còn phải chi'} · {money.format(Math.abs(item.balance))}</Text>
            {!!item.transfer_reference && <Text selectable style={styles.muted}>Mã giao dịch · {item.transfer_reference}</Text>}
            {!!item.paid_at && <Text style={styles.muted}>{new Date(item.paid_at).toLocaleString('vi-VN')}</Text>}
          </View>)}
        </>}
        {canManage && tab === 'vouchers' && (
          <>
            <Text accessibilityRole="header" style={styles.title}>Mã giảm giá của gian hàng</Text>
            <View style={styles.card}>
              <Text style={styles.name}>Tạo mã giảm giá</Text>
              <Text style={styles.muted}>Mã chỉ giảm giá mặt hàng của gian hàng. Ngày nhập theo định dạng YYYY-MM-DD.</Text>
              {voucherFields.map(field => (
                <View key={field.key} style={styles.field}>
                  <Text style={styles.muted}>{field.label}</Text>
                  <TextInput accessibilityLabel={field.label} style={styles.input} value={voucherDraft[field.key]}
                    placeholder={field.placeholder} editable={!busy} maxLength={field.key === 'code' ? 40 : 10}
                    keyboardType={field.numeric ? 'number-pad' : 'default'} autoCapitalize={field.key === 'code' ? 'characters' : 'none'}
                    onChangeText={value => setVoucherDraft(current => ({ ...current, [field.key]: value }))} />
                </View>
              ))}
              <SellerButton label="Phát hành mã" disabled={busy || Object.values(voucherDraft).some(value => !value.trim())}
                onPress={() => void runUpdate('/seller/vouchers', 'POST', voucherDraft, 'Đã tạo mã giảm giá.')} />
            </View>
            {vouchers.map(voucher => <View key={voucher.code} style={styles.card}>
              <Text style={styles.name}>{voucher.code} · Giảm {voucher.discount_percent}%</Text>
              <Text style={styles.muted}>{voucher.starts_on} đến {voucher.ends_on} · Đã dùng {voucher.use_count}/{voucher.max_uses}</Text>
              <SellerButton label={voucher.active ? 'Tắt mã' : 'Bật mã'} secondary disabled={busy}
                onPress={() => void runUpdate(`/seller/vouchers/${encodeURIComponent(voucher.code)}`, 'PATCH',
                  { active: !voucher.active }, voucher.active ? 'Đã tắt mã.' : 'Đã bật mã.')} />
            </View>)}
            {!loading && !vouchers.length && <Text style={styles.muted}>Gian hàng chưa phát hành mã.</Text>}
          </>
        )}
        {canManage && tab === 'support' && (
          <>
            <Text accessibilityRole="header" style={styles.title}>Yêu cầu hỗ trợ</Text>
            {!loading && !issues.length && <Text style={styles.muted}>Chưa có yêu cầu của người mua.</Text>}
            {issues.map(issue => (
              <View key={issue.id} style={styles.card}>
                <Text style={styles.name}>Đơn #{issue.order_id} · {issue.issue_type}</Text>
                <Text style={styles.status}>{({ submitted: 'Đã gửi', investigating: 'Đang xác minh',
                  resolved: 'Đã xử lý', rejected: 'Không chấp nhận', undetermined: 'Chưa kết luận' } as Record<string, string>)[issue.status] ?? issue.status}</Text>
                <Text style={styles.muted}>{issue.description}</Text>
                {!!issue.evidence_url && <Text selectable style={styles.muted}>{issue.evidence_url}</Text>}
                {!!issue.product_name && <Text style={styles.muted}>Mặt hàng · {issue.product_name}</Text>}
                {issue.issue_type === returnIssue && <>
                  <ReturnProgress details={issue} textStyle={styles.muted} />
                  {['submitted', 'investigating'].includes(issue.status) && !issue.return_status && (
                    returnDraft?.id === issue.id ? <View style={styles.field}>
                      <Text style={styles.name}>{returnDraft.action === 'approve' ? 'Địa chỉ nhận hàng trả' : 'Lý do từ chối'}</Text>
                      <TextInput accessibilityLabel={returnDraft.action === 'approve' ? 'Địa chỉ nhận hàng trả' : 'Lý do từ chối'}
                        style={styles.input} value={returnDraft.text} maxLength={500} multiline editable={!busy}
                        onChangeText={text => setReturnDraft({ ...returnDraft, text })} />
                      <View style={styles.wrapped}>
                        <SellerButton label="Xác nhận" disabled={busy || returnDraft.text.trim().length < 5} onPress={() => void runUpdate(
                          `/seller/complaints/${issue.id}/return`, 'PATCH', returnDraft, 'Đã cập nhật yêu cầu đổi trả.',
                        )} />
                        <SellerButton label="Đóng" secondary disabled={busy} onPress={() => setReturnDraft(null)} />
                      </View>
                    </View> : <View style={styles.wrapped}>
                      <SellerButton label="Duyệt gửi trả" disabled={busy} onPress={() => setReturnDraft({ id: issue.id, action: 'approve', text: '' })} />
                      <SellerButton label="Từ chối" secondary disabled={busy} onPress={() => setReturnDraft({ id: issue.id, action: 'decline', text: '' })} />
                    </View>
                  )}
                  {['submitted', 'investigating'].includes(issue.status) && issue.return_status === 'sent' && (
                    <SellerButton label="Xác nhận đã nhận hàng trả" disabled={busy} onPress={() => Alert.alert(
                      'Đã nhận hàng trả?', 'Xác nhận khi bạn đã nhận được kiện hàng.', [
                        { text: 'Quay lại', style: 'cancel' },
                        { text: 'Xác nhận', onPress: () => void runUpdate(`/seller/complaints/${issue.id}/return`, 'PATCH',
                          { action: 'receive' }, 'Đã xác nhận nhận hàng trả.') },
                      ],
                    )} />
                  )}
                </>}
                {!!issue.response && <Text style={styles.muted}>Phản hồi của gian hàng · {issue.response}</Text>}
                {['submitted', 'investigating', 'undetermined'].includes(issue.status) && (
                  responseDraft?.id === issue.id ? (
                    <View style={styles.field}>
                      <TextInput accessibilityLabel="Phản hồi" placeholder="Nhập phản hồi" style={styles.input} multiline maxLength={2000}
                        editable={!busy} value={responseDraft.text} onChangeText={text => setResponseDraft({ id: issue.id, text })} />
                      <View style={styles.wrapped}>
                        <SellerButton label="Gửi phản hồi" disabled={busy || responseDraft.text.trim().length < 2}
                          onPress={() => void runUpdate(`/seller/complaints/${issue.id}/response`, 'PUT', { response: responseDraft.text }, 'Đã gửi phản hồi.')} />
                        <SellerButton label="Đóng" secondary disabled={busy} onPress={() => setResponseDraft(null)} />
                      </View>
                    </View>
                  ) : <SellerButton label="Phản hồi" secondary disabled={busy}
                    onPress={() => setResponseDraft({ id: issue.id, text: issue.response ?? '' })} />
                )}
              </View>
            ))}
          </>
        )}
        {loading && <ActivityIndicator color="#14532d" />}
      </ScrollView>
      <View accessibilityRole="tablist" style={styles.nav}>
        {tabs.map(item => (
          <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected: item.id === tab }}
            style={[styles.navTab, item.id === tab && styles.selected]} disabled={busy}
            onPress={() => { setNotice(''); setTab(item.id); }}>
            <Image accessible={false} source={item.icon} style={styles.icon} />
            <Text style={styles.navText}>{item.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function SellerButton({ label, onPress, secondary = false, disabled = false }: {
  label: string; onPress: () => void; secondary?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={[styles.button, secondary && styles.secondary, disabled && styles.disabled]}>
    <Text style={secondary ? styles.secondaryText : styles.buttonText}>{label}</Text>
  </Pressable>;
}

function SellerStat({ label, value }: { label: string; value: string }) {
  return <View style={[styles.card, styles.stat]}>
    <Text style={styles.notice}>{value}</Text><Text style={styles.muted}>{label}</Text>
  </View>;
}

const productFields = [
  { key: 'name', label: 'Tên sản phẩm', max: 180 }, { key: 'price', label: 'Giá bán (đ)', max: 14 },
  { key: 'stock', label: 'Tồn kho', max: 9 }, { key: 'unit', label: 'Đơn vị tính', max: 40 },
  { key: 'origin', label: 'Xuất xứ', max: 160 }, { key: 'region', label: 'Vùng trồng', max: 120 },
  { key: 'harvest_date', label: 'Ngày thu hoạch (YYYY-MM-DD)', max: 10 },
  { key: 'certification', label: 'Chứng nhận khai báo', max: 80 },
  { key: 'storage_condition', label: 'Bảo quản', max: 255 },
  { key: 'image_url', label: 'Liên kết ảnh', max: 2000 },
  { key: 'video_url', label: 'Video sản phẩm (liên kết HTTPS đến tệp MP4)', max: 2000 },
  { key: 'description', label: 'Mô tả', max: 5000 },
] as const;

function ProductEditor({ item, categories, token, request, sellerId, onClose, onSaved }: {
  item?: CatalogItem; categories: Category[]; token: string; request: Request; sellerId: number; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState(() => ({
    name: item?.name ?? '', price: item ? String(item.price) : '', stock: item ? String(item.stock) : '0',
    unit: item?.unit ?? 'kg', origin: item?.origin ?? '', region: item?.region ?? '',
    harvest_date: item?.harvest_date?.slice(0, 10) ?? '', certification: item?.certification ?? '',
    storage_condition: item?.storage_condition ?? '', image_url: item?.image_url ?? '', video_url: item?.video_url ?? '', description: item?.description ?? '',
  }));
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [video, setVideo] = useState<{ uri: string; name: string } | null>(null);
  const [certificate, setCertificate] = useState<{ uri: string; name: string; mimeType: string; size: number } | null>(null);
  const [picking, setPicking] = useState(false);
  const savedProductId = useRef(item?.id);
  const [category, setCategory] = useState<number | null>(item?.category_id ?? null);
  const [draftReady, setDraftReady] = useState(false);
  const productDraftKey = `agrismart.seller.product-draft.${sellerId}.${item?.id ?? 'new'}`;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submitLock = useRef(false);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(productDraftKey).then(raw => {
      if (!raw || !active) return;
      try {
        const stored = JSON.parse(raw) as { form?: Partial<typeof form>; category?: number | null; savedAt?: number };
        if (!stored.form || !Number.isFinite(stored.savedAt) || Date.now() - Number(stored.savedAt) > 30 * 24 * 60 * 60 * 1000) return;
        setForm(current => ({ ...current, ...stored.form }));
        if (stored.category === null || Number.isSafeInteger(stored.category)) setCategory(stored.category ?? null);
      } catch { /* Ignore invalid local draft content. */ }
    }).catch(() => {}).finally(() => { if (active) setDraftReady(true); });
    return () => { active = false; };
  }, [productDraftKey]);

  useEffect(() => {
    if (!draftReady) return;
    const timer = setTimeout(() => {
      void AsyncStorage.setItem(productDraftKey, JSON.stringify({ form, category, savedAt: Date.now() })).catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [category, draftReady, form, productDraftKey]);

  function closeEditor() {
    void AsyncStorage.setItem(productDraftKey, JSON.stringify({ form, category, savedAt: Date.now() })).catch(() => {});
    onClose();
  }

  async function pickVideo() {
    if (picking || saving) return;
    setPicking(true);
    setError('');
    try {
      const result = await launchImageLibraryAsync({ mediaTypes: ['videos'] });
      if (result.canceled) return;
      const [asset] = result.assets;
      const name = asset.fileName ?? asset.uri.split('/').pop() ?? '';
      if (!/\.mp4$/i.test(name) && asset.mimeType !== 'video/mp4') throw new Error('Hãy chọn video định dạng MP4.');
      if ((asset.fileSize ?? 0) > 10 * 1024 * 1024) throw new Error('Video tối đa 10 MB.');
      setVideo({ uri: asset.uri, name: name || 'Video đã chọn' });
    } catch (reason) {
      setError(message(reason, 'Không chọn được video.'));
    } finally {
      setPicking(false);
    }
  }

  async function pickPhotos() {
    if (picking || saving) return;
    setPicking(true);
    setError('');
    try {
      const result = await launchImageLibraryAsync({
        mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 4, base64: true, quality: 0.5,
      });
      if (result.canceled) return;
      const images = result.assets.flatMap(asset => asset.base64 ? [{ uri: asset.uri, data: asset.base64 }] : []);
      if (images.length !== result.assets.length) throw new Error('Không đọc được một số ảnh.');
      if (images.some(image => image.data.length > Math.ceil(4 * 1024 * 1024 / 3) * 4)
        || images.reduce((size, image) => size + image.data.length, 0) > Math.ceil(8 * 1024 * 1024 / 3) * 4) {
        throw new Error('Mỗi ảnh tối đa 4 MB và tổng dung lượng tối đa 8 MB.');
      }
      setPhotos(images.slice(0, 4));
    } catch (reason) {
      setError(message(reason, 'Không mở được thư viện.'));
    } finally {
      setPicking(false);
    }
  }

  async function pickCertificate() {
    if (picking || saving) return;
    setPicking(true);
    setError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      const extension = file.name.split('.').pop()?.toLocaleLowerCase('en-US');
      const mimeType = file.mimeType || ({ pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as Record<string, string>)[extension ?? ''];
      if (!mimeType || !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        throw new Error('Chỉ chấp nhận minh chứng PDF, JPG, PNG hoặc WebP.');
      }
      if ((file.size ?? 0) > 5 * 1024 * 1024) throw new Error('Minh chứng ATTP tối đa 5 MB.');
      setCertificate({ uri: file.uri, name: file.name, mimeType, size: file.size ?? 0 });
    } catch (reason) { setError(message(reason, 'Không chọn được minh chứng ATTP.')); }
    finally { setPicking(false); }
  }

  async function save() {
    if (submitLock.current || picking) return;
    const name = form.name.trim();
    const price = Number(form.price);
    const stock = Number(form.stock);
    setError('');
    if (name.length < 2 || !form.unit.trim() || !/^\d{1,10}(?:\.\d{1,2})?$/.test(form.price.trim()) || price <= 0
      || !form.stock.trim() || !Number.isSafeInteger(stock) || stock < 0) {
      setError('Nhập tên, đơn vị, giá bán lớn hơn 0 và tồn kho là số nguyên không âm.');
      return;
    }
    if (form.image_url.trim() && !/^https?:[/][/]/i.test(form.image_url.trim())) {
      setError('Liên kết ảnh cần bắt đầu bằng https:// hoặc http://.');
      return;
    }
    if ((!savedProductId.current || photos.length) && (photos.length < 2 || photos.length > 4)) {
      setError('Sản phẩm cần từ 2 đến 4 ảnh.');
      return;
    }
    const certificateRequired = !item || (item.product_food_safety_status !== 'pending' && item.product_food_safety_status !== 'verified');
    if (certificateRequired && !certificate) {
      setError('Cần đính kèm minh chứng ATTP. Sản phẩm chỉ xuất hiện với người mua sau khi quản trị viên xác minh.');
      return;
    }
    const harvest = form.harvest_date.trim();
    if (harvest && (!/^\d{4}-\d{2}-\d{2}$/.test(harvest) || Number.isNaN(Date.parse(harvest))
      || new Date(harvest).toISOString().slice(0, 10) !== harvest)) {
      setError('Nhập ngày thu hoạch hợp lệ theo dạng YYYY-MM-DD.');
      return;
    }
    submitLock.current = true;
    setSaving(true);
    try {
      const api = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '');
      let videoBytes: ArrayBuffer | undefined;
      let certificateDataUrl: string | undefined;
      if (certificate) {
        const data = await FileSystem.readAsStringAsync(certificate.uri, { encoding: FileSystem.EncodingType.Base64 });
        if (!data || data.length > Math.ceil(5 * 1024 * 1024 / 3) * 4 + 8) throw new Error('Không đọc được tệp minh chứng hoặc tệp vượt quá 5 MB.');
        certificateDataUrl = `data:${certificate.mimeType};base64,${data}`;
      }
      if (video) {
        if (!api) throw new Error('Chưa cấu hình địa chỉ API.');
        const local = await fetch(video.uri);
        videoBytes = await local.arrayBuffer();
        if (videoBytes.byteLength < 16 || videoBytes.byteLength > 10 * 1024 * 1024) {
          throw new Error('Chọn tệp video MP4 hợp lệ, tối đa 10 MB.');
        }
      }
      const videoUrl = form.video_url.trim();
      const id = savedProductId.current;
      const productPhotos = await Promise.all(photos.map(async photo => {
        const size = Math.floor(photo.data.length * 3 / 4);
        const upload = await uploadDirectFile({
          request, token,
          signPath: id ? `/seller/products/${id}/photos/upload-url` : '/seller/product-photos/upload-url',
          uri: photo.uri, mimeType: 'image/jpeg', size,
        });
        return upload
          ? { upload_id: upload.upload_id, mimeType: upload.mime_type, size: upload.size }
          : { mimeType: 'image/jpeg', data: photo.data };
      }));
      const result = await request<{ id?: number }>(id ? `/products/${id}` : '/products', {
        name, price, stock, unit: form.unit.trim(), origin: form.origin.trim(),
        region: form.region.trim() || null, harvest_date: harvest || null, certification: form.certification.trim() || null,
        storage_condition: form.storage_condition.trim() || null, image_url: form.image_url.trim(),
        ...(!video && !/^\/(?:api\/)?products\/\d+\/video$/.test(videoUrl) && { video_url: videoUrl || null }),
        description: form.description.trim(), category_id: category,
        ...(!id && { photos: productPhotos }),
      }, token, id ? 'PATCH' : 'POST');
      savedProductId.current = id ?? result.id;
      if (videoBytes && savedProductId.current) {
        const signed = await uploadDirectFile({
          request, token, signPath: `/seller/products/${savedProductId.current}/video/upload-url`,
          uri: video!.uri, mimeType: 'video/mp4', size: videoBytes.byteLength,
        });
        if (signed) {
          await request(`/seller/products/${savedProductId.current}/video/confirm`, {
            upload_id: signed.upload_id, mime_type: signed.mime_type,
          }, token);
        } else {
          const uploaded = await fetch(`${api}/seller/products/${savedProductId.current}/video`, {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'video/mp4' },
            body: videoBytes,
          });
          if (!uploaded.ok) {
            const response = await uploaded.json().catch(() => null);
            throw new Error(response?.message || 'Không tải được video sản phẩm.');
          }
        }
      }
      if (certificateDataUrl && savedProductId.current) {
        const signed = await uploadDirectFile({
          request, token, signPath: `/seller/products/${savedProductId.current}/food-safety-certificate/upload-url`,
          uri: certificate!.uri, mimeType: certificate!.mimeType, size: certificate!.size,
        });
        await request(`/seller/products/${savedProductId.current}/food-safety-certificate`, {
          ...(signed
            ? { upload_id: signed.upload_id, mime_type: signed.mime_type, size: signed.size, file_name: certificate?.name }
            : { file_data: certificateDataUrl, file_name: certificate?.name }),
        }, token, 'PUT');
      }
      if (id && photos.length && savedProductId.current) {
        await request(`/seller/products/${savedProductId.current}/photos`, {
          images: productPhotos,
        }, token, 'PUT');
      }
      await AsyncStorage.removeItem(productDraftKey).catch(() => {});
      onSaved();
    } catch (reason) {
      const note = savedProductId.current && !item && (photos.length || video || certificate) ? ' Sản phẩm đã được tạo. Bấm Lưu để thử lại phần tải tệp còn thiếu.' : '';
      setError(message(reason, 'Không lưu được sản phẩm.') + note);
    } finally {
      submitLock.current = false;
      setSaving(false);
    }
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.row}>
        <Text accessibilityRole="header" style={[styles.title, styles.grow]}>{item ? 'Chỉnh sửa sản phẩm' : 'Đăng sản phẩm'}</Text>
        <SellerButton label="Quay lại" secondary disabled={saving} onPress={closeEditor} />
      </View>
      <View style={styles.card}>
        <Text style={styles.name}>Danh mục</Text>
        <View style={styles.wrapped}>
          {[{ id: null, name: 'Chưa phân loại' }, ...categories].map(option => (
            <SellerButton key={option.id ?? 'none'} label={option.name} secondary={category !== option.id}
              disabled={saving} onPress={() => setCategory(option.id)} />
          ))}
        </View>
        <SellerButton label={picking ? 'Đang mở thư viện…' : 'Chọn từ 2 đến 4 ảnh'} secondary disabled={saving || picking}
          onPress={() => void pickPhotos()} />
        <Text style={styles.name}>Minh chứng ATTP · Bắt buộc để hiển thị sản phẩm</Text>
        <Text style={styles.muted}>Đính kèm giấy chứng nhận hoặc hồ sơ an toàn thực phẩm (PDF, JPG, PNG, WebP, tối đa 5 MB). Sản phẩm được giữ ẩn cho đến khi quản trị viên xác minh.</Text>
        <SellerButton label={picking ? 'Đang mở tệp…' : certificate ? 'Đổi minh chứng ATTP' : item?.product_food_safety_status === 'verified' ? 'Thay minh chứng ATTP' : 'Đính kèm minh chứng ATTP'} secondary disabled={saving || picking}
          onPress={() => void pickCertificate()} />
        {certificate && <View style={styles.row}><Text style={[styles.muted, styles.grow]}>{certificate.name} · {(certificate.size / 1024).toFixed(0)} KB · Chờ duyệt</Text><SellerButton label="Gỡ" secondary disabled={saving} onPress={() => setCertificate(null)} /></View>}
        {item?.product_food_safety_status === 'verified' && !certificate && <Text style={styles.notice}>Minh chứng hiện tại đã được xác minh. Thay tệp sẽ đưa sản phẩm về trạng thái chờ duyệt và tạm ẩn khỏi người mua.</Text>}
        {!!item?.photo_count && !photos.length && <Text style={styles.muted}>{item.photo_count} ảnh đã lưu. Chọn ảnh mới để thay bộ ảnh.</Text>}
        {!!photos.length && <ScrollView horizontal contentContainerStyle={styles.actions}>
          {photos.map((photo, index) => (
            <View key={`${photo.uri}-${index}`} style={styles.field}>
              <Image accessibilityLabel={`Ảnh ${index + 1}`} source={{ uri: photo.uri }} style={styles.photo} />
              <SellerButton label="Bỏ" secondary disabled={saving} onPress={() => setPhotos(current => current.filter((_, i) => i !== index))} />
            </View>
          ))}
        </ScrollView>}
        <SellerButton label="Chọn video MP4 từ thư viện" secondary disabled={saving || picking} onPress={() => void pickVideo()} />
        <Text style={styles.muted}>1 video MP4, tối đa 10 MB.</Text>
        <Text style={styles.muted}>Nội dung biểu mẫu tự lưu trên thiết bị. Ảnh và video cần chọn lại nếu bạn đóng màn hình trước khi lưu.</Text>
        {video && <View style={styles.field}>
          <Text style={styles.muted}>{video.name}</Text>
          <SellerButton label="Bỏ video đã chọn" secondary disabled={saving} onPress={() => setVideo(null)} />
        </View>}
        {productFields.map(({ key, label, max }) => (
          <View key={key} style={styles.field}>
            <Text style={styles.muted}>{label}</Text>
            {key === 'video_url' && /^\/(?:api\/)?products\/\d+\/video$/.test(form.video_url) && <View style={styles.field}>
              <Text style={styles.muted}>Đã tải video lên</Text>
              <SellerButton label="Gỡ video đã lưu" secondary disabled={saving || !!video}
                onPress={() => setForm(current => ({ ...current, video_url: '' }))} />
            </View>}
            <TextInput accessibilityLabel={label} style={styles.input} maxLength={max}
              value={key === 'video_url' && /^\/(?:api\/)?products\/\d+\/video$/.test(form.video_url) ? '' : form[key]}
              multiline={key === 'description'} editable={!saving && !(key === 'video_url' && video)}
              keyboardType={key === 'price' || key === 'stock' ? 'number-pad' : (key === 'image_url' || key === 'video_url') ? 'url' : 'default'}
              autoCapitalize={key === 'image_url' || key === 'video_url' ? 'none' : 'sentences'}
              onChangeText={value => setForm(current => ({ ...current, [key]: value }))} />
          </View>
        ))}
        {!!error && <FeedbackBanner tone="error" message={error} />}
        <SellerButton label={saving ? 'Đang lưu…' : 'Lưu sản phẩm'} disabled={saving || picking} onPress={() => void save()} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: agriTheme.color.background },
  photo: { width: 76, height: 76, borderRadius: agriTheme.control.radius, backgroundColor: agriTheme.color.sellerSurface },
  content: { padding: 14, gap: 12 },
  card: { backgroundColor: agriTheme.color.surface, borderRadius: 13, borderWidth: 1, borderColor: agriTheme.color.sellerBorder, padding: 12, gap: 8 },
  title: { color: agriTheme.color.text, fontSize: 23, fontWeight: '800' },
  name: { color: agriTheme.color.heading, fontWeight: '700', fontSize: 15 },
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  actions: { flexDirection: 'row', gap: 8 },
  wrapped: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  field: { gap: 4 },
  button: { backgroundColor: agriTheme.color.primary, minHeight: agriTheme.control.minHeight, alignItems: 'center', justifyContent: 'center',
    borderRadius: agriTheme.control.radius, paddingHorizontal: 12 },
  buttonText: { color: agriTheme.color.onPrimary, fontWeight: '700' },
  secondary: { backgroundColor: agriTheme.color.sellerSurface },
  secondaryText: { color: agriTheme.color.secondaryText, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  input: { backgroundColor: agriTheme.color.surface, borderColor: agriTheme.color.inputBorder, borderWidth: 1, borderRadius: 10,
    minHeight: agriTheme.control.minHeight, padding: 11, color: agriTheme.color.heading },
  muted: { color: agriTheme.color.muted, lineHeight: 20 },
  notice: { color: agriTheme.color.primaryHover, fontWeight: '800' },
  error: { color: agriTheme.color.destructive },
  status: { color: agriTheme.color.forest, backgroundColor: agriTheme.color.highlight, borderRadius: agriTheme.control.radius, paddingHorizontal: 7, paddingVertical: 4, fontSize: 12 },
  inventoryChip: { minHeight: 36, justifyContent: 'center', borderRadius: 18, borderWidth: 1, borderColor: agriTheme.color.sellerBorder, backgroundColor: agriTheme.color.surface, paddingHorizontal: 12 },
  inventoryChipSelected: { borderColor: agriTheme.color.primary, backgroundColor: agriTheme.color.highlight },
  inventoryChipText: { color: agriTheme.color.muted, fontSize: 12, fontWeight: '600' },
  inventoryChipTextSelected: { color: agriTheme.color.forest },
  stockLowStatus: { color: '#92400e', backgroundColor: '#fef3c7', borderRadius: agriTheme.control.radius, paddingHorizontal: 7, paddingVertical: 4, fontSize: 12, fontWeight: '700' },
  stockOutStatus: { color: agriTheme.color.destructive, backgroundColor: '#fef2f2', borderRadius: agriTheme.control.radius, paddingHorizontal: 7, paddingVertical: 4, fontSize: 12, fontWeight: '700' },
  shopCard: { backgroundColor: agriTheme.color.forest, padding: 16, borderRadius: 16, gap: 7 },
  storefrontDescription: { minHeight: 90, textAlignVertical: 'top' },
  storefrontPreview: { width: '100%', height: 120, borderRadius: 12, backgroundColor: '#eef8ed' },
  shopName: { color: agriTheme.color.onPrimary, fontWeight: '800', fontSize: 22 },
  shopText: { color: agriTheme.color.onForest, lineHeight: 20 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  stat: { width: '48%' },
  nav: { flexDirection: 'row', gap: 6, paddingHorizontal: 9, paddingVertical: 9, backgroundColor: agriTheme.color.surface,
    paddingBottom: 20, borderTopWidth: 1, borderTopColor: agriTheme.color.sellerBorder },
  navTab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: agriTheme.control.minHeight + 4, gap: 3, borderRadius: 9 },
  selected: { backgroundColor: agriTheme.color.highlight },
  icon: { width: 21, height: 21 },
  navText: { color: agriTheme.color.forest, fontSize: 12, fontWeight: '700', textAlign: 'center' },
});

function escapePrintText(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
