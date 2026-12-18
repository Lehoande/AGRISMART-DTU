import { DeliveryMap, type DeliveryOrigin } from './DeliveryMap';
import { addressAreaError, currentVietnamArea, VietnamAddressFields } from './VietnamAddressFields';
import { ShipmentTracking, type TrackingDetails } from './ShipmentTracking';
import { usePushNotifications } from './PushNotifications';
import { ReturnProgress, returnIssue, type ReturnDetails } from './ReturnDetails';
import { agriTheme } from './theme';
import { COMPLAINT_STATUS_LABELS, ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, statusLabel } from './statusLabels';
import { SellerWorkspace } from './SellerWorkspace';
import { FeedbackBanner } from './FeedbackBanner';
import { MobileChat } from './MobileChat';
import { uploadDirectFile } from './directUpload';
import { BuyerAiSkills, emptySkillLibrary, readSkillLibrary, resolveSkillQuestion, libraryFilters, type LibraryFilter, type SkillLibrary } from './BuyerAiSkills';
import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytesAsync, randomUUID } from 'expo-crypto';
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { TraceScanner, type Trace } from './TraceScanner';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Alert, Animated, AppState, BackHandler, FlatList, Image, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, Share, Switch,
  StyleSheet, Text, TextInput, View, type TextInputProps,
} from 'react-native';

const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '');
const price = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const FREE_SHIPPING_THRESHOLD = 250000;
const STANDARD_SHIPPING_FEE = 25000;
type PublicProductReview = { id: number; product_id: number; has_image?: boolean | number; verified_purchase?: boolean | number; customer_name: string; rating: number; comment: string | null; created_at: string };
type ProductVariant = { id: number; name: string; price: number; unit: string; stock: number; variant_label: string };
type Product = { id: number; variant_parent_id?: number | null; variants?: ProductVariant[]; has_available_variants?: number | boolean; photo_count?: number; seller_id?: number | null; category_id?: number; name: string; price: number; unit: string; stock: number; origin?: string; region?: string; category_name?: string; category_slug?: string; certification?: string; food_safety_status?: 'pending' | 'verified' | 'rejected' | null; product_food_safety_status?: 'pending' | 'verified' | 'rejected' | null; description?: string; farmer_name?: string; traceability_code?: string; harvest_date?: string; storage_condition?: string; rating?: number; reviews?: number; sold_count?: number; created_at?: string; image_url?: string; video_url?: string | null };
type SavedData = { products: number[]; shops: { id: number; name: string }[] };
type SavedUndo = { kind: 'products' | 'shops'; id: number; name: string };
type Category = { id: number; slug: string; name: string };
const allCategoriesIcon = require('./assets/categories.png');
const defaultCategoryIcon = require('./assets/produce.png');
const categoryIcons: Record<string, number> = {
  'trai-cay': require('./assets/fruit.png'),
  'rau-cu': require('./assets/vegetables.png'),
  'gao-ngu-coc': require('./assets/grain.png'),
  'nong-san-khac': defaultCategoryIcon,
};
const marketPhoto = { uri: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=800&q=75' };
type Page = 'phone-verification' | 'points' | 'saved' | 'store' | 'market' | 'buyer' | 'ai' | 'ai-settings' | 'ai-skills' | 'seller' | 'product' | 'cart' | 'trace' | 'profile' | 'security' | 'messages' | 'search' | 'checkout' | 'order' | 'chat' | 'addresses' | 'settings' | 'staff-complaints';
const buyerTabs: readonly Page[] = ['market', 'ai', 'messages', 'buyer'];
const isBuyerTab = (screen: string) => buyerTabs.some(tab => tab === screen);
const certificationOptions = [
  { id: 'organic', label: 'Organic' },
  { id: 'vietgap', label: 'VietGAP' },
  { id: 'globalgap', label: 'GlobalGAP' },
  { id: 'ocop', label: 'OCOP' },
] as const;
const sortOptions = [
  { id: 'popular', label: 'Phổ biến nhất' },
  { id: 'new', label: 'Mới nhất' },
  { id: 'price-asc', label: 'Giá thấp đến cao' },
  { id: 'price-desc', label: 'Giá cao đến thấp' },
] as const;
type SortOption = (typeof sortOptions)[number]['id'];
const profileFields = [
  { key: 'name', label: 'Họ và tên', maxLength: 120 },
  { key: 'phone', label: 'Số điện thoại', maxLength: 30 },
  { key: 'address', label: 'Số nhà, tên đường, thôn hoặc ấp', maxLength: 5000 },
  { key: 'ward', label: 'Phường / xã', maxLength: 120 },
  { key: 'district', label: 'Quận / huyện', maxLength: 120 },
  { key: 'province', label: 'Tỉnh / thành phố', maxLength: 120 },
] as const;
type ProfileDraft = Record<(typeof profileFields)[number]['key'], string>;
const contactFields = profileFields.slice(0, 3);
type CustomerProfile = { email: string; public_id: string } & { [Field in keyof ProfileDraft]: string | null };
type InboxItem = { id: number; type: string; order_id?: number | null; conversation_id?: number | null; message_id?: number | null; title: string; message: string; is_read: boolean; created_at: string };
type InboxResponse = { items: InboxItem[]; unread_count: number };
type AiAnswer = { text: string; disclaimer?: string };
type AiMessage = { id: number; role: 'user' | 'assistant'; text: string; disclaimer?: string; imageUri?: string };
type AiAttachment = { uri: string; data: string };
const aiPrompts = ['Gợi ý nông sản đang bán', 'Phí giao hàng là bao nhiêu?', 'Có rau củ VietGAP không?'];
type SearchActivity = { terms: string[]; viewedIds: number[] };
const emptyActivity: SearchActivity = { terms: [], viewedIds: [] };
type PaymentMethod = 'cod' | 'banking';
type BuyerPreferences = { notificationBadges: boolean; autoRefreshChat: boolean; personalizedSearch: boolean; aiImageSharing: boolean; aiSkills: SkillLibrary; preferredPayment: PaymentMethod };
const defaultPreferences: BuyerPreferences = {
  notificationBadges: true, autoRefreshChat: true, personalizedSearch: true, aiImageSharing: true, aiSkills: emptySkillLibrary, preferredPayment: 'cod',
};
type Shipment = TrackingDetails & { seller_name: string; packed_at?: string; carrier?: string; tracking_number?: string };
type CheckoutDraft = { items: CartItem[]; from: 'cart' | 'product'; key: string; signature: string };
type BankDetails = { configured: boolean; bank_name: string; bank_bin: string; account_no: string; account_name: string };
type OrderDetail = Order & {
  delivery_origins?: DeliveryOrigin[];
  shipping_name: string; shipping_phone: string; shipping_address: string; shipping_provider?: string; shipping_province?: string | null; shipping_fee: number; discount_amount: number; discount_target?: 'items' | 'shipping' | null; points_used?: number; points_discount?: number;
  payment_method: string; payment_status: string; bank_transfer_claimed_at?: string;
  cancellation_reason?: string | null;
  cancellation_due_at?: string | null;
  history: { to_status: string; created_at: string }[];
};
type AddressDraft = ProfileDraft & { label: string };
type SavedAddress = AddressDraft & { id: number };
const addressFields = [{ key: 'label', label: 'Tên địa chỉ', maxLength: 60 }, ...contactFields] as const;
const emptyAddress: AddressDraft = { label: '', name: '', phone: '', address: '', ward: '', district: '', province: '' };
type CartItem = { product: Product; quantity: number };
const isSellerApp = process.env.EXPO_PUBLIC_APP_VARIANT === 'seller';
const expectedRole = isSellerApp ? 'seller' : 'customer';
let apiConnectionIssue: string | null = null;
const apiConnectionListeners = new Set<(issue: string | null) => void>();

function publishApiConnectionIssue(issue: string | null) {
  apiConnectionIssue = issue;
  apiConnectionListeners.forEach(listener => listener(issue));
}

function subscribeApiConnection(listener: (issue: string | null) => void) {
  apiConnectionListeners.add(listener);
  return () => { apiConnectionListeners.delete(listener); };
}

type Session = { token: string; user: { id: number; name: string; email: string; role: string } };
type Order = { id: number; status: string; total: number; created_at: string; payment_method?: string; payment_status?: string;
  cancellation_reason?: string | null; bank_transfer_claimed_at?: string | null;
  items: { product_id: number; product_name: string; quantity: number; image_url?: string | null; seller_id?: number | null; seller_name?: string | null }[] };
const orderStatus = ORDER_STATUS_LABELS;
type LoginResult = Session | { requires_two_factor: true; challenge_token: string };
type SocialProvider = 'google' | 'facebook';
const socialOptions = [
  { id: 'google', name: 'Google', mark: 'G', color: '#3066ca' },
  { id: 'facebook', name: 'Facebook', mark: 'f', color: '#1563d9' },
] as const;

async function request<T>(path: string, payload?: object, token?: string, method = payload ? 'POST' : 'GET', timeoutMs = 10000, extraHeaders?: Record<string, string>): Promise<T> {
  if (!apiUrl) {
    const issue = 'Chưa cấu hình địa chỉ API của AgriSmart.';
    publishApiConnectionIssue(issue);
    throw new Error(issue);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(apiUrl + path, {
      signal: controller.signal,
      method,
      headers: {
        ...(payload && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...extraHeaders,
      },
      ...(payload && { body: JSON.stringify(payload) }),
    });
    publishApiConnectionIssue(null);
    const responseText = await response.text();
    let data: any = null;
    if (responseText) {
      try {
        data = JSON.parse(responseText);
      } catch {
        if (!response.ok) throw new Error(`Máy chủ AgriSmart đang lỗi (${response.status}). Vui lòng thử lại.`);
        throw new Error('Máy chủ AgriSmart trả dữ liệu không hợp lệ. Vui lòng tải lại trang.');
      }
    }
    if (!response.ok) throw new Error(data?.message || `Yêu cầu thất bại (${response.status}). Vui lòng thử lại.`);
    if (data === null) throw new Error('Máy chủ AgriSmart không trả dữ liệu. Vui lòng thử lại.');
    return data as T;
  } catch (error) {
    if (controller.signal.aborted || error instanceof TypeError) {
      const issue = controller.signal.aborted
        ? 'Máy chủ AgriSmart phản hồi quá lâu. Hãy kiểm tra kết nối rồi thử lại.'
        : 'Không kết nối được AgriSmart. Hãy kiểm tra mạng và địa chỉ API.';
      publishApiConnectionIssue(issue);
      throw new Error(issue);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export default function App() {
  const [screen, setScreen] = useState<Page | 'login' | 'register' | 'recovery'>(isSellerApp ? 'seller' : 'market');
  const [apiIssue, setApiIssue] = useState(apiConnectionIssue);
  const [connectionRetrying, setConnectionRetrying] = useState(false);
  useEffect(() => subscribeApiConnection(setApiIssue), []);
  useEffect(() => {
    if (!apiIssue || connectionRetrying) return;
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void retryApiConnection();
    });
    return () => listener.remove();
  }, [apiIssue, connectionRetrying]);
  const tabOpacity = useRef(new Animated.Value(1)).current;
  const previousScreen = useRef(screen);
  const reduceMotion = useRef(true);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) reduceMotion.current = value; }).catch(() => {});
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reduceMotion.current = value; });
    return () => { active = false; listener.remove(); };
  }, []);
  useEffect(() => {
    const previous = previousScreen.current;
    previousScreen.current = screen;
    if (isSellerApp || reduceMotion.current || !isBuyerTab(previous) || !isBuyerTab(screen)) {
      tabOpacity.setValue(1);
      return;
    }
    tabOpacity.setValue(0.88);
    const transition = Animated.timing(tabOpacity, { toValue: 1, duration: 130, useNativeDriver: true, isInteraction: false });
    transition.start();
    return () => transition.stop();
  }, [screen, tabOpacity]);

  const [loginFrom, setLoginFrom] = useState<Page>('market');
  const [session, setSession] = useState<Session | null>(null);
  const [chatProductId, setChatProductId] = useState<number | undefined>(undefined);
  const [chatConversationId, setChatConversationId] = useState<number | undefined>(undefined);
  const [chatMessageId, setChatMessageId] = useState<number | undefined>(undefined);
  const [chatOrderId, setChatOrderId] = useState<number | undefined>(undefined);
  const [chatSellerId, setChatSellerId] = useState<number | undefined>(undefined);
  const [chatFrom, setChatFrom] = useState<Page>('market');
  const [sellerPushOrder, setSellerPushOrder] = useState<{ id?: number } | null>(null);
  const push = usePushNotifications(session?.user.id, session?.token, request, (orderId, conversationId, messageId) => {
    if (conversationId) {
      setChatFrom(isSellerApp ? 'seller' : 'messages');
      setChatProductId(undefined);
      setChatConversationId(conversationId);
      setChatMessageId(messageId);
      setChatOrderId(undefined);
      setChatSellerId(undefined);
      setScreen('chat');
    } else if (isSellerApp) {
      setSellerPushOrder({ id: orderId });
      setScreen('seller');
    } else if (orderId) {
      setOrderFrom('messages');
      setOpenOrderId(orderId);
      setScreen('order');
    } else {
      setScreen('messages');
    }
  });

  async function signOut() {
    if (!await push.signOut()) return;
    setSession(null);
    setSellerPushOrder(null);
    setScreen(isSellerApp ? 'seller' : 'buyer');
  }
  const [shop, setShop] = useState<{ id: number; name: string } | null>(null);
  const [shopFrom, setShopFrom] = useState<'saved' | 'product'>('product');
  const [storeProduct, setStoreProduct] = useState<Product | null>(null);
  const [storeProductFrom, setStoreProductFrom] = useState<'search' | 'market' | 'saved' | 'ai'>('market');
  const savedKey = `agrismart.saved.${session?.user.id ?? 'guest'}`;
  const savedToken = session?.token;
  const [saved, setSaved] = useState<(SavedData & { key: string }) | null>(null);
  const [savedLoad, setSavedLoad] = useState(0);
  const [savedError, setSavedError] = useState('');
  const [savedBusy, setSavedBusy] = useState(false);
  const [savedUndo, setSavedUndo] = useState<SavedUndo | null>(null);
  const savedWrite = useRef(false);
  const currentSaved = saved?.key === savedKey ? saved : null;

  useEffect(() => {
    if (isSellerApp) return;
    let active = true;
    setSavedError('');
    setSaved(null);
    async function loadSaved() {
      const raw = await AsyncStorage.getItem(savedKey);
      const local: Partial<SavedData> = raw ? JSON.parse(raw) : {};
      const products = Array.isArray(local.products) ? local.products.filter(id => Number.isSafeInteger(id) && id > 0) : [];
      const shops = Array.isArray(local.shops) ? local.shops.filter(shop => shop && Number.isSafeInteger(shop.id) && shop.id > 0) : [];
      if (!savedToken) {
        if (active) setSaved({ key: savedKey, products, shops });
        return;
      }
      const remote = await request<SavedData>('/buyer/saved', undefined, savedToken);
      if (!active) return;
      if (raw) {
        const legacy = [
          ...products.filter(id => !remote.products.includes(id)).map(id => `products/${id}`),
          ...shops.filter(shop => !remote.shops.some(item => item.id === shop.id)).map(shop => `shops/${shop.id}`),
        ];
        for (const item of legacy) {
          if (!active) return;
          await request(`/buyer/saved/${item}?import=1`, undefined, savedToken, 'PUT');
        }
        const merged = legacy.length ? await request<SavedData>('/buyer/saved', undefined, savedToken) : remote;
        await AsyncStorage.removeItem(savedKey);
        if (active) setSaved({ key: savedKey, ...merged });
      } else {
        setSaved({ key: savedKey, ...remote });
      }
    }
    void loadSaved().catch(() => {
      if (active) setSavedError('Chưa tải được mục Đã lưu. Hãy thử lại.');
    });
    return () => { active = false; };
  }, [savedKey, savedToken, savedLoad]);

  useEffect(() => {
    if (!savedToken && saved?.key === savedKey) {
      void AsyncStorage.setItem(savedKey, JSON.stringify(saved)).catch(() => {});
    }
  }, [saved, savedKey, savedToken]);

  useEffect(() => {
    if (!savedUndo) return;
    const timeout = setTimeout(() => setSavedUndo(null), 8000);
    return () => clearTimeout(timeout);
  }, [savedUndo]);

  async function toggleSaved(kind: 'products' | 'shops', item: { id: number; name: string }) {
    if (!currentSaved || savedWrite.current) return;
    const exists = kind === 'products' ? currentSaved.products.includes(item.id) : currentSaved.shops.some(shop => shop.id === item.id);
    savedWrite.current = true;
    setSavedBusy(true);
    try {
      if (savedToken) await request(`/buyer/saved/${kind}/${item.id}`, undefined, savedToken, exists ? 'DELETE' : 'PUT');
      setSaved(current => {
        if (current?.key !== savedKey) return current;
        return kind === 'products'
          ? { ...current, products: exists ? current.products.filter(id => id !== item.id) : [item.id, ...current.products] }
          : { ...current, shops: exists ? current.shops.filter(shop => shop.id !== item.id) : [item, ...current.shops] };
      });
      setSavedUndo(exists ? { kind, id: item.id, name: item.name } : null);
    } catch (reason) {
      Alert.alert('Chưa cập nhật được mục Đã lưu', reason instanceof Error ? reason.message : 'Hãy thử lại.');
    } finally {
      savedWrite.current = false;
      setSavedBusy(false);
    }
  }

  async function undoSavedRemoval() {
    const entry = savedUndo;
    if (!entry || !currentSaved || savedWrite.current) return;
    savedWrite.current = true;
    setSavedBusy(true);
    try {
      if (savedToken) await request(`/buyer/saved/${entry.kind}/${entry.id}`, undefined, savedToken, 'PUT');
      setSaved(current => {
        if (current?.key !== savedKey) return current;
        return entry.kind === 'products'
          ? { ...current, products: current.products.includes(entry.id) ? current.products : [entry.id, ...current.products] }
          : { ...current, shops: current.shops.some(shop => shop.id === entry.id) ? current.shops : [{ id: entry.id, name: entry.name }, ...current.shops] };
      });
      setSavedUndo(null);
    } catch (reason) {
      Alert.alert('Chưa hoàn tác được', reason instanceof Error ? reason.message : 'Hãy thử lại.');
    } finally {
      savedWrite.current = false;
      setSavedBusy(false);
    }
  }

  const [settingsBack, setSettingsBack] = useState<'buyer' | 'settings'>('buyer');
  const [storedPreferences, setStoredPreferences] = useState<{ key: string; data: BuyerPreferences } | null>(null);
  const preferencesKey = `agrismart.preferences.${session?.user.id ?? 'guest'}`;
  const preferences = storedPreferences?.key === preferencesKey ? storedPreferences.data : defaultPreferences;
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadChat, setUnreadChat] = useState(0);
  const [chatReadVersion, setChatReadVersion] = useState(0);
  const onChatRead = useCallback(() => setChatReadVersion(value => value + 1), []);
  const [aiMessages, setAiMessages] = useState<AiMessage[]>([]);
  const [aiDraft, setAiDraft] = useState('');
  const [aiComposerFocus, setAiComposerFocus] = useState(false);
  const [showExtras, setShowExtras] = useState(false);
  const [aiSkillFilter, setAiSkillFilter] = useState<LibraryFilter>('Tất cả');
  const [aiAttachment, setAiAttachment] = useState<AiAttachment | null>(null);
  const [aiPicking, setAiPicking] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiSending, setAiSending] = useState(false);
  const [aiRetry, setAiRetry] = useState<{ question: string; attachment: AiAttachment | null } | null>(null);
  const aiRequest = useRef(false);
  const aiMessageId = useRef(0);
  const [products, setProducts] = useState<Product[]>([]);
  const [regionOptions, setRegionOptions] = useState<string[]>([]);
  const [hasMoreProducts, setHasMoreProducts] = useState(true);
  const [loadingMoreProducts, setLoadingMoreProducts] = useState(false);
  const productOffset = useRef(0);
  const productPageLock = useRef(false);
  const productResetPending = useRef(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [storedCart, setStoredCart] = useState<{ key: string; items: CartItem[]; ready: boolean } | null>(null);
  const cartKey = `agrismart.cart.${session?.user.id ?? 'guest'}`;
  const cartReady = isSellerApp || (storedCart?.key === cartKey && storedCart.ready);
  const cart = cartReady && !isSellerApp && storedCart?.key === cartKey ? storedCart.items : [];
  const setCart = useCallback((update: CartItem[] | ((current: CartItem[]) => CartItem[])) => {
    setStoredCart(current => {
      const currentItems = current?.key === cartKey && current.ready ? current.items : [];
      const items = typeof update === 'function' ? update(currentItems) : update;
      return { key: cartKey, items, ready: true };
    });
  }, [cartKey]);
  useEffect(() => {
    if (isSellerApp) return;
    let active = true;
    setStoredCart({ key: cartKey, items: [], ready: false });
    void AsyncStorage.getItem(cartKey).then(raw => {
      let decoded: unknown = [];
      if (raw) {
        try { decoded = JSON.parse(raw); } catch { decoded = []; }
      }
      const items: CartItem[] = Array.isArray(decoded) ? decoded.flatMap((item: any) => {
        const product = item?.product;
        const quantity = Math.floor(Number(item?.quantity));
        if (!product || !Number.isSafeInteger(Number(product.id)) || Number(product.id) < 1
          || typeof product.name !== 'string' || !Number.isFinite(Number(product.price))
          || !Number.isSafeInteger(quantity) || quantity < 1) return [];
        return [{ product: product as Product, quantity }];
      }) : [];
      if (active) setStoredCart({ key: cartKey, items, ready: true });
    }).catch(() => {
      if (active) setStoredCart({ key: cartKey, items: [], ready: true });
    });
    return () => { active = false; };
  }, [cartKey]);
  useEffect(() => {
    if (isSellerApp || !cartReady || storedCart?.key !== cartKey) return;
    void AsyncStorage.setItem(cartKey, JSON.stringify(cart)).catch(() => {});
  }, [cart, cartKey, cartReady, storedCart?.key]);
  const [checkout, setCheckout] = useState<CheckoutDraft | null>(null);
  const [openOrderId, setOpenOrderId] = useState<number | null>(null);
  const [newlyCreatedOrderId, setNewlyCreatedOrderId] = useState<number | null>(null);
  const [orderFrom, setOrderFrom] = useState<'buyer' | 'messages' | 'points'>('buyer');
  const [search, setSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [imageSearchMenu, setImageSearchMenu] = useState(false);
  const [imageSearching, setImageSearching] = useState(false);
  const [imageSearchError, setImageSearchError] = useState('');
  const [imageSearch, setImageSearch] = useState<{ terms: string[]; ids: number[]; uri: string } | null>(null);
  const imageSearchSequence = useRef(0);
  const imagePickerBusy = useRef(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [productFrom, setProductFrom] = useState<'market' | 'search' | 'saved' | 'store' | 'ai'>('market');
  const [traceFrom, setTraceFrom] = useState<'market' | 'search'>('market');
  const [savedActivity, setSavedActivity] = useState<{ key: string; data: SearchActivity } | null>(null);
  const [recommendations, setRecommendations] = useState<{ key: string; ids: number[] } | null>(null);
  const activityKey = `agrismart.search.${session?.user.id ?? 'guest'}`;
  const activity = savedActivity?.key === activityKey ? savedActivity.data : emptyActivity;
  const [showFilters, setShowFilters] = useState(false);
  const [regions, setRegions] = useState<string[]>([]);
  const [certifications, setCertifications] = useState<string[]>([]);
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('popular');
  const sortByRef = useRef(sortBy);
  sortByRef.current = sortBy;
  const [category, setCategory] = useState<Category | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const productList = useRef<FlatList<Product>>(null);
  const productSectionOffset = useRef(0);
  const jumpToProducts = useRef(false);
  const [loading, setLoading] = useState(true);
  const [startupVisible, setStartupVisible] = useState(true);
  const [startupMinimumElapsed, setStartupMinimumElapsed] = useState(false);
  useEffect(() => {
    const minimum = setTimeout(() => setStartupMinimumElapsed(true), 850);
    const maximum = setTimeout(() => setStartupVisible(false), 2500);
    return () => { clearTimeout(minimum); clearTimeout(maximum); };
  }, []);
  useEffect(() => {
    if (startupMinimumElapsed && (isSellerApp || (!loading && cartReady))) setStartupVisible(false);
  }, [startupMinimumElapsed, loading, cartReady]);
  const [catalogError, setCatalogError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [loginError, setLoginError] = useState('');
  const [registrationNotice, setRegistrationNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isSellerApp) return;
    let active = true;
    void AsyncStorage.getItem(preferencesKey).then(raw => {
      const saved = raw ? JSON.parse(raw) as Partial<BuyerPreferences> : {};
      if (!active) return;
      const data: BuyerPreferences = {
        notificationBadges: saved.notificationBadges !== false,
        autoRefreshChat: saved.autoRefreshChat !== false,
        personalizedSearch: saved.personalizedSearch !== false,
        aiImageSharing: saved.aiImageSharing !== false,
        aiSkills: readSkillLibrary(saved.aiSkills),
        preferredPayment: saved.preferredPayment === 'banking' ? 'banking' : 'cod',
      };
      setStoredPreferences(current => current?.key === preferencesKey ? current : { key: preferencesKey, data });
    }).catch(() => {});
    return () => { active = false; };
  }, [preferencesKey]);

  useEffect(() => {
    if (storedPreferences?.key === preferencesKey) {
      void AsyncStorage.setItem(preferencesKey, JSON.stringify(storedPreferences.data)).catch(() => {});
    }
  }, [preferencesKey, storedPreferences]);

  function updatePreferences(update: Partial<BuyerPreferences>) {
    if (update.personalizedSearch !== undefined) setRecommendations(null);
    setStoredPreferences(current => ({
      key: preferencesKey,
      data: { ...(current?.key === preferencesKey ? current.data : defaultPreferences), ...update },
    }));
  }

  function openAccountPage(page: 'profile' | 'security' | 'addresses' | 'phone-verification', source: 'buyer' | 'settings') {
    if (!session) {
      openLogin(source);
      return;
    }
    setSettingsBack(source);
    setScreen(page);
  }

  useEffect(() => {
    if (isSellerApp) return;
    const token = session?.token;
    if (!token) { setUnreadNotifications(0); return; }
    if (screen === 'messages') return;
    let active = true;
    request<InboxResponse>('/notifications?unreadOnly=true', undefined, token)
      .then(result => { if (active) setUnreadNotifications(Number(result.unread_count) || 0); })
      .catch(() => {});
    return () => { active = false; };
  }, [session?.token, screen === 'messages']);

  useEffect(() => {
    const token = session?.token;
    if (!token) { setUnreadChat(0); return; }
    let active = true;
    let revision = 0;
    const load = () => {
      if (AppState.currentState !== 'active') return;
      const current = ++revision;
      void request<{ count: number }>('/chat/unread', undefined, token)
        .then(result => { if (active && current === revision) setUnreadChat(Number(result.count) || 0); }).catch(() => {});
    };
    load();
    const timer = setInterval(load, 10000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') load(); });
    return () => { active = false; clearInterval(timer); subscription.remove(); };
  }, [session?.token, chatReadVersion]);

  useEffect(() => {
    if (isSellerApp) return;
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const productPageSize = 24;
  async function loadProducts() {
    if (productPageLock.current) { productResetPending.current = true; return; }
    productPageLock.current = true;
    setLoading(true);
    setCatalogError('');
    productOffset.current = 0;
    setHasMoreProducts(true);
    try {
      const sort = sortByRef.current === 'price-asc' ? 'price_asc' : sortByRef.current === 'price-desc' ? 'price_desc' : sortByRef.current === 'popular' ? 'popular' : 'recent';
      const rows = await request<Product[]>(`/products?limit=${productPageSize}&offset=0&sort=${sort}`);
      setProducts(rows);
      productOffset.current = rows.length;
      setHasMoreProducts(rows.length === productPageSize);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : 'Không tải được sản phẩm.');
    } finally {
      productPageLock.current = false;
      setLoading(false);
      if (productResetPending.current) {
        productResetPending.current = false;
        void loadProducts();
      }
    }
  }

  async function loadMoreProducts() {
    if (productPageLock.current || !hasMoreProducts || isSellerApp) return;
    productPageLock.current = true;
    setLoadingMoreProducts(true);
    setCatalogError('');
    try {
      const sort = sortByRef.current === 'price-asc' ? 'price_asc' : sortByRef.current === 'price-desc' ? 'price_desc' : sortByRef.current === 'popular' ? 'popular' : 'recent';
      const rows = await request<Product[]>(`/products?limit=${productPageSize}&offset=${productOffset.current}&sort=${sort}`);
      productOffset.current += rows.length;
      setProducts(current => {
        const existing = new Set(current.map(item => item.id));
        return [...current, ...rows.filter(item => !existing.has(item.id))];
      });
      setHasMoreProducts(rows.length === productPageSize);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : 'Không tải được thêm sản phẩm.');
    } finally {
      productPageLock.current = false;
      setLoadingMoreProducts(false);
      if (productResetPending.current) {
        productResetPending.current = false;
        void loadProducts();
      }
    }
  }

  useEffect(() => {
    if (isSellerApp) return;
    let active = true;
    void loadProducts();
    void request<Category[]>('/categories').then(data => { if (active) setCategories(data); }).catch(() => {});
    void request<{ regions: string[] }>('/products/filters').then(data => {
      if (active && Array.isArray(data.regions)) setRegionOptions(data.regions.filter(region => typeof region === 'string'));
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!isSellerApp && products.length > 0) void loadProducts();
  }, [sortBy]);

  useEffect(() => {
    if (isSellerApp) return;
    let active = true;
    AsyncStorage.getItem(activityKey).then(raw => {
      const stored = raw ? JSON.parse(raw) as Partial<SearchActivity> : null;
      if (!active) return;
      const data: SearchActivity = {
        terms: Array.isArray(stored?.terms) ? stored.terms.filter(term => typeof term === 'string').slice(0, 8) : [],
        viewedIds: Array.isArray(stored?.viewedIds) ? stored.viewedIds.filter(Number.isInteger).slice(0, 16) : [],
      };
      setSavedActivity(previous => previous?.key === activityKey ? previous : { key: activityKey, data });
    }).catch(() => {});
    return () => { active = false; };
  }, [activityKey]);

  useEffect(() => {
    if (savedActivity?.key === activityKey) {
      void AsyncStorage.setItem(activityKey, JSON.stringify(savedActivity.data)).catch(() => {});
    }
  }, [activityKey, savedActivity]);

  const viewedProducts = (preferences.personalizedSearch ? activity.viewedIds : []).flatMap(id => products.find(product => product.id === id) ?? []);
  const preferredCategoryId = viewedProducts.find(product => product.category_id)?.category_id;
  const token = session?.token;
  useEffect(() => {
    if (!searchFocused) return;
    let active = true;
    const suffix = preferredCategoryId ? `?categoryId=${preferredCategoryId}` : '';
    void request<{ items: { id: number }[] }>(`/recommendations${suffix}`, undefined, preferences.personalizedSearch ? token : undefined)
      .then(result => {
        if (active) setRecommendations({ key: activityKey, ids: result.items.map(item => item.id) });
      }).catch(() => {});
    return () => { active = false; };
  }, [activityKey, preferredCategoryId, preferences.personalizedSearch, searchFocused, token]);

  function updateActivity(update: (data: SearchActivity) => SearchActivity) {
    setSavedActivity(previous => ({
      key: activityKey,
      data: update(previous?.key === activityKey ? previous.data : emptyActivity),
    }));
  }

  function rememberSearch(raw: string) {
    const term = raw.trim().slice(0, 120);
    if (!term) return;
    updateActivity(current => ({
      ...current,
      terms: [term, ...current.terms.filter(item => item.toLocaleLowerCase('vi-VN') !== term.toLocaleLowerCase('vi-VN'))].slice(0, 8),
    }));
  }

  function leaveSearch() {
    imageSearchSequence.current += 1;
    Keyboard.dismiss();
    setSearch('');
    setSearchFocused(false);
    setImageSearch(null);
    setImageSearchMenu(false);
    setImageSearching(false);
    setImageSearchError('');
    setScreen('market');
  }

  async function findByImage(source: 'camera' | 'library') {
    if (imagePickerBusy.current) return;
    imagePickerBusy.current = true;
    const requestId = ++imageSearchSequence.current;
    setImageSearchMenu(false);
    setImageSearchError('');
    setImageSearching(true);
    try {
      if (source === 'camera' && !(await requestCameraPermissionsAsync()).granted) {
        throw new Error('Cấp quyền camera để chụp ảnh hoặc chọn ảnh trong thư viện.');
      }
      const picker = source === 'camera' ? launchCameraAsync : launchImageLibraryAsync;
      const result = await picker({ mediaTypes: ['images'], base64: true, quality: 0.55 });
      if (result.canceled || requestId !== imageSearchSequence.current) return;
      const asset = result.assets[0];
      if (!asset?.base64) throw new Error('Không đọc được ảnh đã chọn.');
      if (asset.base64.length > Math.ceil(4 * 1024 * 1024 / 3) * 4) throw new Error('Hãy chọn ảnh nhỏ hơn 4 MB.');
      const found = await request<{ terms: string[]; ids: number[] }>('/ai/buyer-image-search', {
        image: { mimeType: 'image/jpeg', data: asset.base64 },
      }, undefined, 'POST', 55000);
      if (requestId !== imageSearchSequence.current) return;
      clearFilters();
      setSearch('');
      setSearchFocused(false);
      setImageSearch({ ...found, uri: asset.uri });
    } catch (reason) {
      if (requestId === imageSearchSequence.current) {
        setImageSearchError(reason instanceof Error ? reason.message : 'Không tìm được sản phẩm từ ảnh.');
      }
    } finally {
      imagePickerBusy.current = false;
      if (requestId === imageSearchSequence.current) setImageSearching(false);
    }
  }

  function submitSearch(term: string) {
    if (imageSearching) return;
    rememberSearch(term);
    setImageSearch(null);
    setImageSearchError('');
    setSearch(term);
    setSearchFocused(!term.trim());
    Keyboard.dismiss();
    productList.current?.scrollToOffset({ offset: 0, animated: false });
  }

  useEffect(() => {
    if (isSellerApp || !savedToken || !preferences.personalizedSearch) return;
    const path = screen === 'product' && selectedProduct ? `products/${selectedProduct.id}`
      : screen === 'store' && shop ? `shops/${shop.id}` : null;
    if (path) void request(`/buyer/traffic/${path}`, {}, savedToken).catch(() => {});
  }, [screen, selectedProduct?.id, shop?.id, savedToken, preferences.personalizedSearch]);

  function openProduct(product: Product) {
    if (screen !== 'ai') rememberSearch(search);
    if (preferences.personalizedSearch) updateActivity(current => ({ ...current, viewedIds: [product.id, ...current.viewedIds.filter(id => id !== product.id)].slice(0, 16) }));
    const fromSearch = screen === 'search' || (screen === 'product' && productFrom === 'search');
    setProductFrom(screen === 'saved' || screen === 'store' || screen === 'ai' ? screen : screen === 'product' ? productFrom : fromSearch ? 'search' : 'market');
    if (!fromSearch) setSearchFocused(false);
    Keyboard.dismiss();
    setSelectedProduct(product);
    setScreen('product');
  }

  useEffect(() => {
    if ((screen !== 'search' && screen !== 'product') || Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'product') {
        setScreen(productFrom);
        return true;
      }
      if (imageSearchMenu) setImageSearchMenu(false);
      else leaveSearch();
      return true;
    });
    return () => subscription.remove();
  }, [screen, productFrom, imageSearchMenu]);

  function browseProducts(nextCategory: Category | null) {
    setCategory(nextCategory);
    setSearch('');
    if (screen !== 'market') {
      jumpToProducts.current = true;
      setScreen('market');
    } else {
      productList.current?.scrollToOffset({ offset: productSectionOffset.current, animated: true });
    }
  }

  function updateCart(product: Product, quantity: number) {
    if (!cartReady) return;
    setCart(items => {
      const otherItems = items.filter(item => item.product.id !== product.id);
      if (quantity === 0) return otherItems;
      const entry = { product, quantity: Math.min(quantity, product.stock) };
      return items.some(item => item.product.id === product.id)
        ? items.map(item => item.product.id === product.id ? entry : item)
        : [...items, entry];
    });
  }

  function beginCheckout(items: CartItem[], from: CheckoutDraft['from']) {
    if (!items.length || (from === 'cart' && !cartReady)) return;
    const signature = items.map(item => `${item.product.id}:${item.quantity}`).sort().join(',');
    const key = randomUUID();
    setCheckout(current => ({ items, from, signature, key: current?.signature === signature ? current.key : key }));
    if (session) setScreen('checkout');
    else openLogin('checkout');
  }

  function showOrder(id: number, created = false) {
    setOrderFrom(screen === 'messages' || screen === 'points' ? screen : 'buyer');
    setOpenOrderId(id);
    setNewlyCreatedOrderId(created ? id : null);
    setScreen('order');
  }

  function openChat(from: Page, productId?: number, conversationId?: number, orderId?: number, sellerId?: number, messageId?: number) {
    setChatFrom(from);
    setChatProductId(productId);
    setChatConversationId(conversationId);
    setChatMessageId(messageId);
    setChatOrderId(orderId);
    setChatSellerId(sellerId);
    setScreen('chat');
  }

  useEffect(() => {
    if (!isSellerApp || Platform.OS !== 'android' || screen !== 'login') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!submitting) {
        setPassword('');
        setChallenge('');
        setCode('');
        setLoginError('');
        setRegistrationNotice('');
        setScreen('seller');
      }
      return true;
    });
    return () => subscription.remove();
  }, [screen, submitting]);

  function openLogin(from: Page) {
    setLoginFrom(from);
    setRegistrationNotice('');
    setScreen('login');
  }

  function closeLogin(destination: Page = loginFrom) {
    setScreen(destination);
    setPassword('');
    setChallenge('');
    setCode('');
    setLoginError('');
    setRegistrationNotice('');
  }

  function finishAppLogin(result: LoginResult) {
    if ('requires_two_factor' in result) {
      setChallenge(result.challenge_token);
      setPassword('');
      setScreen('login');
      return;
    }
    if (result.user.role !== expectedRole) {
      throw new Error(isSellerApp
        ? 'AgriSmart Seller yêu cầu tài khoản người bán.'
        : 'AgriSmart Người mua yêu cầu tài khoản người mua.');
    }
    setSession(result);
    closeLogin(isSellerApp ? 'seller' : loginFrom === 'messages' || loginFrom === 'buyer' || loginFrom === 'checkout' || loginFrom === 'chat' || loginFrom === 'settings' || loginFrom === 'product' ? loginFrom : 'market');
  }

  async function signIn() {
    setSubmitting(true);
    setLoginError('');
    try {
      const identifier = email.trim();
      const usePhone = isSellerApp && !identifier.includes('@');
      const result = challenge
        ? await request<Session>('/security/2fa/verify', { challenge_token: challenge, code })
        : usePhone
          ? await request<LoginResult>('/auth/seller-login', { phone: identifier, password })
          : await request<LoginResult>('/auth/login', { email: identifier, password });
      finishAppLogin(result);
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Đăng nhập thất bại.');
    } finally {
      setSubmitting(false);
    }
  }

  async function pickAiImage(source: 'camera' | 'library') {
    if (!preferences.aiImageSharing || aiPicking || aiRequest.current) return;
    setAiPicking(true);
    setAiError('');
    setAiRetry(null);
    try {
      if (source === 'camera' && !(await requestCameraPermissionsAsync()).granted) {
        throw new Error('Hãy cấp quyền máy ảnh để chụp ảnh cho AI.');
      }
      const picker = source === 'camera' ? launchCameraAsync : launchImageLibraryAsync;
      const result = await picker({ mediaTypes: ['images'], base64: true, quality: 0.65 });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset?.base64) throw new Error('Không đọc được ảnh đã chọn.');
      if (asset.base64.length > Math.ceil(4 * 1024 * 1024 / 3) * 4) {
        throw new Error('Ảnh phải nhỏ hơn 4 MB. Hãy chọn ảnh khác.');
      }
      setAiAttachment({ uri: asset.uri, data: asset.base64 });
    } catch (reason) {
      setAiError(reason instanceof Error ? reason.message : 'Không chọn được ảnh.');
    } finally {
      setAiPicking(false);
    }
  }

  async function sendAiQuestion(raw = aiDraft, retryAttachment?: AiAttachment | null) {
    const question = raw.trim();
    const attachment = preferences.aiImageSharing
      ? retryAttachment === undefined ? aiAttachment : retryAttachment
      : null;
    if ((!question && !attachment) || aiRequest.current || aiPicking) return;
    setAiRetry(null);
    const input = resolveSkillQuestion(question, preferences.aiSkills);
    if ((input.skillId || input.skillInstructions) && !input.question && !attachment) {
      setAiError('Hãy nhập yêu cầu sau lệnh kỹ năng hoặc đính kèm ảnh.');
      return;
    }
    aiRequest.current = true;
    setAiDraft('');
    setAiAttachment(null);
    setAiError('');
    setAiSending(true);
    const userMessage: AiMessage = { id: ++aiMessageId.current, role: 'user', text: question, imageUri: attachment?.uri };
    setAiMessages(current => [...current, userMessage]);
    try {
      const answer = await request<AiAnswer>('/ai/buyer-answer', {
        ...input, platform: 'mobile', productIds: [],
        ...(attachment && { image: { mimeType: 'image/jpeg', data: attachment.data } }),
      }, undefined, 'POST', attachment ? 55000 : 35000);
      const assistantMessage: AiMessage = { id: ++aiMessageId.current, role: 'assistant', ...answer };
      setAiMessages(current => [...current, assistantMessage]);
    } catch (reason) {
      setAiError(reason instanceof Error ? reason.message : 'Chưa nhận được câu trả lời. Vui lòng thử lại.');
      setAiRetry({ question, attachment });
      setAiMessages(current => current.filter(message => message.id !== userMessage.id));
      setAiDraft(current => current || question);
      setAiAttachment(current => current ?? attachment);
    } finally {
      aiRequest.current = false;
      setAiSending(false);
    }
  }

  const loginDisabled = submitting || (challenge ? code.length !== 6 : !email.trim() || !password);
  const query = search.trim().toLocaleLowerCase('vi-VN');
  const showSearchSuggestions = screen === 'search' && searchFocused;
  const suggestedTerms = [...new Set(viewedProducts.map(product => product.name.trim()).filter(Boolean))]
    .filter(name => !activity.terms.some(term => term.toLocaleLowerCase('vi-VN') === name.toLocaleLowerCase('vi-VN'))).slice(0, 5);
  const suggestedProducts = (recommendations?.key === activityKey ? recommendations.ids : [])
    .flatMap(id => products.find(product => product.id === id && (product.stock > 0 || !!product.has_available_variants)) ?? []);
  const featuredProducts = useMemo(() => products.filter(product => product.stock > 0 || !!product.has_available_variants)
    .sort((a, b) => Number(b.reviews ?? 0) - Number(a.reviews ?? 0)).slice(0, 4), [products]);
  const shownSuggestions = (suggestedProducts.length ? suggestedProducts : products.filter(product => product.stock > 0 || !!product.has_available_variants)).slice(0, 4);
  const availableRegions = regionOptions.length ? regionOptions : [...new Set(products.map(product => product.region || product.origin).filter(
    (region): region is string => Boolean(region),
  ))].sort((a, b) => a.localeCompare(b, 'vi'));
  const cartQuantity = cart.reduce((sum, item) => sum + item.quantity, 0);
  const activeFilters = Number(Boolean(category)) + regions.length + certifications.length + Number(Boolean(maxPrice));
  const imageResultIds = screen === 'search' ? imageSearch?.ids : undefined;
  const matches = useMemo(() => {
    const filtered = products.filter(product => {
      if (imageResultIds && !imageResultIds.includes(product.id)) return false;
      const region = product.region || product.origin || '';
      const certification = product.certification?.trim().toLowerCase() ?? '';
      return (!category || category.slug === product.category_slug)
        && (!regions.length || regions.includes(region))
        && (!certifications.length || certifications.includes(certification))
        && (!maxPrice || Number(product.price) <= Number(maxPrice));
    });
    const nameMatches = query
      ? filtered.filter(product => product.name.toLocaleLowerCase('vi-VN').includes(query))
      : filtered;
    const searchResults = !query || nameMatches.length
      ? nameMatches
      : hasMoreProducts || query.split(/\s+/).length === 1
        ? []
        : filtered.filter(product => [product.region, product.category_name, product.description, product.farmer_name]
          .some(value => value?.toLocaleLowerCase('vi-VN').includes(query)));
    // The API already returns products newest first.
    if (sortBy === 'price-asc') searchResults.sort((a, b) => Number(a.price) - Number(b.price));
    if (sortBy === 'price-desc') searchResults.sort((a, b) => Number(b.price) - Number(a.price));
    if (sortBy === 'popular') searchResults.sort((a, b) => Number(b.reviews ?? 0) - Number(a.reviews ?? 0));
    return searchResults;
  }, [products, imageResultIds, category, regions, certifications, maxPrice, query, sortBy, hasMoreProducts]);

  useEffect(() => {
    if (!loading && !loadingMoreProducts && hasMoreProducts && products.length > 0 && matches.length === 0
      && Boolean(query || activeFilters || (screen === 'search' && imageSearch))) {
      void loadMoreProducts();
    }
  }, [activeFilters, hasMoreProducts, imageSearch, loading, loadingMoreProducts, matches.length, products.length, query, screen]);

  function clearFilters() {
    setCategory(null);
    setRegions([]);
    setCertifications([]);
    setMaxPrice('');
    setSortBy('popular');
  }

  async function retryApiConnection() {
    if (connectionRetrying) return;
    setConnectionRetrying(true);
    try {
      await request<{ status: string }>('/health', undefined, undefined, 'GET', 5000);
    } catch {
      // request() publishes a localized connection message for the shared banner.
    } finally {
      setConnectionRetrying(false);
    }
  }

  if (startupVisible) return <AppStartupScreen />;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <StatusBar style={screen === 'trace' || (!isSellerApp && screen === 'market') ? 'light' : 'dark'} />
      <Animated.View style={[styles.pageBody, !isSellerApp && { opacity: tabOpacity }]}>
      {!!apiIssue && <View accessibilityRole="alert" style={styles.connectionBanner}>
        <View style={styles.connectionCopy}>
          <Text style={styles.connectionTitle}>{apiIssue.includes('Chưa cấu hình') ? 'Chưa cấu hình kết nối' : 'Mất kết nối AgriSmart'}</Text>
          <Text style={styles.connectionMessage}>{apiIssue} Thao tác chưa gửi được; sau khi kết nối lại, hãy nhấn lại thao tác.</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Kiểm tra kết nối với AgriSmart"
          accessibilityState={{ disabled: connectionRetrying }} disabled={connectionRetrying}
          style={[styles.connectionRetry, connectionRetrying && styles.disabledAction]} onPress={() => void retryApiConnection()}>
          <Text style={styles.connectionRetryText}>{connectionRetrying ? 'Đang kiểm tra…' : 'Kiểm tra lại'}</Text>
        </Pressable>
      </View>}
      {((isSellerApp && !!session && screen !== 'login' && screen !== 'register' && screen !== 'recovery') || screen === 'market') ? (
        <View style={[styles.header, !isSellerApp && styles.marketHeader]}>
          {isSellerApp ? (
            <Text style={styles.brand}>Agri<Text style={styles.brandAccent}>Smart</Text>
              <Text style={styles.appLabel}> Seller</Text>
            </Text>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel="Mở tìm kiếm nông sản"
              style={[styles.input, styles.headerSearch]} onPress={() => { setCategory(null); setSearchFocused(true); setScreen('search'); }}>
              <Image accessible={false} style={styles.inlineIcon} source={require('./assets/search-action.png')} />
              <Text style={styles.muted}>Tìm nông sản</Text>
            </Pressable>
          )}
          {isSellerApp && !!session && screen !== 'chat' && (
            <Pressable accessibilityRole="button" accessibilityLabel={unreadChat ? `Tin nhắn, ${unreadChat} chưa đọc` : "Tin nhắn"} style={styles.headerShortcut}
              onPress={() => openChat('seller')}>
              <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/messages.png')} />
              {!!unreadChat && <Text style={styles.headerCount}>{unreadChat > 99 ? '99+' : unreadChat}</Text>}
            </Pressable>
          )}
          {isSellerApp && screen !== 'chat' && (
            <Pressable accessibilityRole="button" accessibilityLabel={push.enabled ? 'Tắt thông báo đẩy' : 'Bật thông báo đẩy'}
              accessibilityState={{ selected: push.enabled, disabled: push.busy }} style={styles.headerShortcut}
              disabled={push.busy} onPress={() => void push.toggle()}>
              <Image accessible={false} style={[styles.headerShortcutIcon, push.enabled && { tintColor: '#198341' }]} source={require('./assets/notifications.png')} />
            </Pressable>
          )}
          {isSellerApp && (
            <Pressable accessibilityRole="button" style={styles.headerAction} disabled={push.busy}
              onPress={() => void signOut()}>
              <Text style={styles.headerActionText}>Đăng xuất</Text>
            </Pressable>
          )}
          {!isSellerApp && (
            <>
              <Pressable accessibilityRole="button" accessibilityLabel={cartQuantity ? `Giỏ hàng, ${cartQuantity} sản phẩm` : 'Giỏ hàng'}
                onPress={() => setScreen('cart')} style={[styles.headerShortcut, styles.marketHeaderShortcut]}>
                <Image accessible={false} style={[styles.headerShortcutIcon, styles.marketHeaderIcon]} source={require('./assets/basket.png')} />
                {!!cartQuantity && <Text style={styles.headerCount}>{cartQuantity > 99 ? '99+' : cartQuantity}</Text>}
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={unreadChat ? `Tin nhắn, ${unreadChat} chưa đọc` : "Tin nhắn"}
                onPress={() => openChat('market')} style={[styles.headerShortcut, styles.marketHeaderShortcut]}>
                <Image accessible={false} style={[styles.headerShortcutIcon, styles.marketHeaderIcon]} source={require('./assets/messages.png')} />
                {!!unreadChat && <Text style={styles.headerCount}>{unreadChat > 99 ? '99+' : unreadChat}</Text>}
              </Pressable>
            </>
          )}
        </View>
      ) : screen === 'search' ? (
        <View style={styles.searchPageHeader}>
          <View style={styles.searchBox}>
            <View style={styles.sectionHeading}>
              <Pressable accessibilityRole="button" accessibilityLabel="Quay lại trang chủ" style={styles.searchIconButton}
                onPress={leaveSearch}>
                <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/search-back.png')} />
              </Pressable>
              <TextInput accessibilityLabel="Tìm nông sản" placeholder="Tìm nông sản" placeholderTextColor="#64746a"
                style={styles.searchPageInput} value={search} clearButtonMode="while-editing" autoCorrect={false}
                returnKeyType="search" maxLength={120} editable={!imageSearching} onSubmitEditing={() => submitSearch(search)}
                onFocus={() => { if (!query) setSearchFocused(true); }}
                onChangeText={value => {
                  setImageSearch(null);
                  setImageSearchError('');
                  setSearch(value);
                  setSearchFocused(!value.trim());
                  productList.current?.scrollToOffset({ offset: 0, animated: false });
                }} />
            </View>
            <View style={styles.sectionHeading}>
              <Pressable accessibilityRole="button" accessibilityLabel="Tìm sản phẩm bằng ảnh" style={styles.searchIconButton}
                disabled={imageSearching} onPress={() => { Keyboard.dismiss(); setImageSearchMenu(true); }}>
                <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/search-camera.png')} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Tìm kiếm" disabled={imageSearching} style={styles.searchSubmit} onPress={() => submitSearch(search)}>
                <Image accessible={false} style={styles.searchSubmitIcon} source={require('./assets/search-action.png')} />
              </Pressable>
            </View>
          </View>
          {imageSearching && <Text accessibilityRole="alert" style={styles.link}>Đang tìm nông sản trong ảnh…</Text>}
          {!!imageSearchError && <Text accessibilityRole="alert" style={styles.error}>{imageSearchError}</Text>}
        </View>
      ) : screen !== 'trace' && screen !== 'login' && screen !== 'register' && screen !== 'recovery' && !(isSellerApp && !session) && <View style={styles.buyerTopInset} />}
      {screen === 'login' ? (
        <View style={styles.loginPage}>
          <AuthHeader title={challenge ? 'Xác thực hai bước' : isSellerApp ? 'Đăng nhập Seller' : 'Đăng nhập'} disabled={submitting} onBack={() => closeLogin(loginFrom === 'checkout' ? checkout?.from ?? 'cart' : loginFrom)} />
          <ScrollView style={styles.pageBody} contentContainerStyle={styles.loginContent} keyboardShouldPersistTaps="handled">
            <AuthBrand seller={isSellerApp} />
            {challenge ? (
              <>
                <Text style={styles.muted}>Nhập mã gồm 6 số từ ứng dụng xác thực của bạn.</Text>
                <View style={styles.loginFieldRow}>
                  <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/login-lock.png')} />
                  <TextInput accessibilityLabel="Mã xác thực" placeholder="Mã xác thực 6 số" placeholderTextColor="#64746a"
                    style={[styles.loginField, styles.profileInfo]} value={code} editable={!submitting}
                    onChangeText={value => setCode(value.replace(/\D/g, ''))}
                    keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" />
                </View>
              </>
            ) : (
              <>
                <View style={styles.loginFieldRow}>
                  <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/account.png')} />
                  <TextInput accessibilityLabel={isSellerApp ? "Email hoặc số điện thoại" : "Email"}
                    placeholder={isSellerApp ? "Email hoặc số điện thoại" : "Email"} placeholderTextColor="#64746a"
                    style={[styles.loginField, styles.profileInfo]} value={email} editable={!submitting}
                    onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType={isSellerApp ? "default" : "email-address"} autoComplete={isSellerApp ? "username" : "email"} />
                </View>
                <View style={styles.loginFieldRow}>
                  <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/login-lock.png')} />
                  <View style={styles.profileInfo}>
                    <PasswordField accessibilityLabel="Mật khẩu" placeholder="Mật khẩu" placeholderTextColor="#64746a"
                      style={styles.loginField} value={password} editable={!submitting} onChangeText={setPassword}
                      autoComplete="current-password" returnKeyType="go" onSubmitEditing={() => { if (!loginDisabled) void signIn(); }} />
                  </View>
                </View>
              </>
            )}
            {!challenge && <Pressable accessibilityRole="button" disabled={submitting} onPress={() => {
              setPassword(''); setLoginError(''); setRegistrationNotice(''); setScreen('recovery');
            }}><Text style={styles.link}>Quên mật khẩu?</Text></Pressable>}
            {!!registrationNotice && <Text accessibilityRole="alert" style={styles.muted}>{registrationNotice}</Text>}
            {!!loginError && <Text accessibilityRole="alert" style={styles.error}>{loginError}</Text>}
            <Pressable accessibilityRole="button" disabled={loginDisabled} style={[styles.loginPrimary, loginDisabled && styles.loginPrimaryDisabled]}
              onPress={() => void signIn()}>
              <Text style={loginDisabled ? styles.loginDisabledText : styles.buttonText}>
                {submitting ? 'Đang xác thực…' : challenge ? 'Xác nhận' : 'Đăng nhập'}
              </Text>
            </Pressable>
            {!isSellerApp && !challenge && <SocialLogin disabled={submitting} onSuccess={finishAppLogin} />}
          </ScrollView>
          {!challenge && (
            <View style={styles.loginFooter}>
              <Text style={styles.muted}>Bạn chưa có tài khoản?</Text>
              <Pressable accessibilityRole="button" disabled={submitting} onPress={() => {
                setPassword('');
                setLoginError('');
                setRegistrationNotice('');
                setScreen('register');
              }}>
                <Text style={styles.link}>Đăng ký ngay</Text>
              </Pressable>
            </View>
          )}
        </View>
      ) : screen === 'recovery' ? (
        <PasswordRecovery initialEmail={email.includes('@') ? email : ''} onBack={() => setScreen('login')}
          onComplete={address => { setEmail(address); setRegistrationNotice('Đã đặt lại mật khẩu. Hãy đăng nhập.'); setScreen('login'); }} />
      ) : screen === 'register' ? (
        <AccountRegistration seller={isSellerApp} onSocialLogin={finishAppLogin} initialEmail={email.includes('@') ? email : ''} onBack={() => setScreen(isSellerApp ? loginFrom : 'login')} onLogin={() => setScreen('login')} onRegistered={registeredEmail => {
          setEmail(registeredEmail);
          setRegistrationNotice(isSellerApp ? 'Đã tạo tài khoản Seller. Hãy đăng nhập để theo dõi hồ sơ gian hàng.' : 'Đã tạo tài khoản. Hãy đăng nhập để tiếp tục.');
          setScreen('login');
        }} />
      ) : screen === 'product' && selectedProduct ? (
        <BuyerProductPage key={selectedProduct.id} initial={selectedProduct} catalog={products} cartReady={cartReady} onOpenProduct={openProduct}
          token={session?.token} onReportLogin={() => openLogin('product')}
          cart={cart}
          onBack={() => setScreen(productFrom)} onCart={() => setScreen('cart')}
          onChat={productId => openChat('product', Number(selectedProduct.seller_id) === Number(session?.user.id) ? undefined : productId)}
          saved={!!currentSaved?.products.includes(selectedProduct.id)} savedReady={!!currentSaved && !savedBusy}
          onSave={() => void toggleSaved('products', selectedProduct)}
          onStore={product => {
            if (!product.seller_id) return;
            setShop({ id: product.seller_id, name: product.farmer_name || 'Gian hàng AgriSmart' });
            if (productFrom !== 'store') {
              setStoreProduct(product);
              setStoreProductFrom(productFrom);
              setShopFrom('product');
            }
            setScreen('store');
          }}
          onBuy={(product, quantity) => beginCheckout([{ product, quantity }], 'product')}
          onAdd={(product, quantity) => updateCart(product, quantity)} />
      ) : screen === 'points' && session ? (
        <BuyerPointsPage token={session.token} onBack={() => setScreen('buyer')} onOrder={showOrder} />
      ) : screen === 'saved' ? (
        <BuyerSavedMobilePage saved={currentSaved} products={products} error={savedError} busy={savedBusy}
          undo={savedUndo} onUndo={() => void undoSavedRemoval()} onSync={() => setSavedLoad(value => value + 1)} onBack={() => setScreen('buyer')}
          onExplore={() => setScreen('market')} onRemoveProduct={product => void toggleSaved('products', product)}
          onRemoveShop={item => void toggleSaved('shops', item)} onProduct={openProduct}
          onShop={item => { setShop(item); setShopFrom('saved'); setScreen('store'); }} />
      ) : screen === 'store' && shop ? (
        <BuyerStorePage key={shop.id} shopId={shop.id} followed={!!currentSaved?.shops.some(item => item.id === shop.id)}
          canFollow={!!currentSaved && !savedBusy} onFollow={() => void toggleSaved('shops', shop)}
          onProduct={openProduct} onChat={productId => openChat('store', Number(shop.id) === Number(session?.user.id) ? undefined : productId, undefined, undefined, Number(shop.id))}
          onExplore={() => setScreen('market')}
          onBack={() => {
            if (shopFrom === 'product') {
              setSelectedProduct(storeProduct);
              setProductFrom(storeProductFrom);
            }
            setScreen(shopFrom);
          }} />
      ) : screen === 'trace' ? (
        <TraceScanner historyKey={`agrismart.trace.${session?.user.id ?? 'guest'}`} lookup={code => request<Trace>(`/qr/trace/${encodeURIComponent(code)}`)}
          onBack={() => setScreen(traceFrom)} />
      ) : screen === 'chat' ? (
        session ? <MobileChat apiUrl={apiUrl} token={session.token} productId={chatProductId} conversationId={chatConversationId} messageId={chatMessageId} orderId={chatOrderId} sellerId={chatSellerId} request={request} autoRefresh onBack={() => { setChatProductId(undefined); setChatConversationId(undefined); setChatMessageId(undefined); setChatOrderId(undefined); setChatSellerId(undefined); setScreen(chatFrom); }} onRead={onChatRead}
          onProduct={async id => { try { const product = await request<Product>(`/products/${id}`); openProduct(product); } catch (reason) { Alert.alert('Không mở được sản phẩm', reason instanceof Error ? reason.message : 'Hãy thử lại.'); } }}
          onShop={id => { setShop({ id, name: 'Gian hàng AgriSmart' }); setShopFrom('product'); setScreen('store'); }} onOrder={id => {
            if (isSellerApp) { setSellerPushOrder({ id }); setScreen('seller'); }
            else showOrder(id);
          }} />
          : <View style={styles.pageBody}>
            <MobileSectionHeader title="Tin nhắn" onBack={() => setScreen(chatFrom)} />
            <View style={styles.content}>
              <Text style={styles.muted}>Đăng nhập để mở cuộc trò chuyện.</Text>
              <Pressable accessibilityRole="button" style={styles.button} onPress={() => openLogin('chat')}>
                <Text style={styles.buttonText}>Đăng nhập</Text>
              </Pressable>
            </View>
          </View>
      ) : screen === 'messages' ? (
        <BuyerInbox token={session?.token} onBack={() => setScreen('market')}
          onCart={() => setScreen('cart')} onLogin={() => openLogin('messages')} onOrder={showOrder}
          onChat={(conversationId, messageId) => openChat('messages', undefined, conversationId, undefined, undefined, messageId)}
          unread={unreadNotifications} onUnreadChange={setUnreadNotifications} />
      ) : screen === 'cart' ? (
        <BuyerCartPage items={cart} ready={cartReady} onQuantity={updateCart} onProduct={openProduct} onShop={() => setScreen('market')}
          onCheckout={items => beginCheckout(items, 'cart')} />
      ) : screen === 'checkout' && checkout && session ? (
        <BuyerCheckout draft={checkout} buyerId={session.user.id} token={session.token} name={session.user.name} preferredPayment={preferences.preferredPayment}
          onBack={() => setScreen(checkout.from)} onCreated={id => {
            if (checkout.from === 'cart') {
              const purchasedIds = new Set(checkout.items.map(item => item.product.id));
              setCart(current => current.filter(item => !purchasedIds.has(item.product.id)));
            }
            setCheckout(null);
            showOrder(id, true);
          }} />
      ) : screen === 'order' && openOrderId && session ? (
        <BuyerOrderDetail key={openOrderId} id={openOrderId} token={session.token} onChat={(orderId, sellerId) => openChat('order', undefined, undefined, orderId, sellerId)} onComplaintChat={(conversationId, productId, orderId) => openChat('order', productId, conversationId, orderId)}
          created={newlyCreatedOrderId === openOrderId} onBack={() => { setNewlyCreatedOrderId(null); setScreen(orderFrom); }}
          onReorder={async items => {
            const requestedIds = items.map(item => Number(item.product_id)).filter(id => Number.isSafeInteger(id) && id > 0);
            const latest = requestedIds.length
              ? await request<Product[]>(`/products?includeVariants=1&ids=${requestedIds.join(',')}`) : [];
            const available = new Map(latest.map(product => [Number(product.id), product]));
            const additions = items.flatMap(item => {
              const product = available.get(Number(item.product_id));
              const inCart = cart.find(entry => Number(entry.product.id) === Number(item.product_id))?.quantity ?? 0;
              const quantity = product ? Math.min(Number(item.quantity), Math.max(0, Number(product.stock) - inCart)) : 0;
              return product && quantity > 0 ? [{ product, quantity, inCart }] : [];
            });
            if (!additions.length) throw new Error('Các mặt hàng trong đơn hiện không thể thêm vào giỏ.');
            for (const item of additions) updateCart(item.product, item.inCart + item.quantity);
            setScreen('cart');
            if (additions.reduce((sum, item) => sum + item.quantity, 0) < items.reduce((sum, item) => sum + Number(item.quantity), 0)) {
              Alert.alert('Đã thêm mặt hàng còn bán', 'Một số mặt hàng đã hết hoặc không đủ số lượng.');
            }
          }} />
      ) : screen === 'ai' ? (
        <BuyerAiChat unreadChat={unreadChat} onChat={() => { Keyboard.dismiss(); openChat('ai'); }} messages={aiMessages} draft={aiDraft} error={aiError} sending={aiSending}
          retryAvailable={!!aiRetry} onRetry={() => { if (aiRetry) void sendAiQuestion(aiRetry.question, aiRetry.attachment); }}
          showExtras={showExtras} setShowExtras={setShowExtras}
          focusComposer={aiComposerFocus} onComposerFocus={() => setAiComposerFocus(false)}
          products={featuredProducts} onProduct={openProduct} onSettings={() => { Keyboard.dismiss(); setShowExtras(false); setScreen('ai-settings'); }}
          attachmentUri={preferences.aiImageSharing ? aiAttachment?.uri : undefined} picking={aiPicking} showImagePicker={preferences.aiImageSharing}
          onSkills={filter => { Keyboard.dismiss(); setAiSkillFilter(filter); setScreen('ai-skills'); }}
          onPick={source => void pickAiImage(source)} onRemove={() => { setAiAttachment(null); setAiRetry(null); }}
          onChange={value => { setAiDraft(value); if (aiRetry) setAiRetry(null); }} onSend={question => void sendAiQuestion(question)} />
      ) : screen === 'ai-skills' ? (
        <BuyerAiSkills library={preferences.aiSkills} initialFilter={aiSkillFilter}
          onChange={aiSkills => updatePreferences({ aiSkills })} onBack={() => setScreen('ai')}
          onTry={command => { setAiDraft(command); setAiComposerFocus(true); setScreen('ai'); }} />
      ) : screen === 'ai-settings' ? (
        <BuyerAiSettings messageCount={aiMessages.length} busy={aiSending || aiPicking}
          skills={preferences.aiSkills} onSkillsChange={aiSkills => updatePreferences({ aiSkills })}
          imageSharing={preferences.aiImageSharing} onImageSharing={value => {
            if (!value) { setAiAttachment(null); setAiRetry(null); }
            updatePreferences({ aiImageSharing: value });
          }}
          onBack={() => setScreen('ai')}
          onTry={command => { setAiDraft(command); setAiComposerFocus(true); setScreen('ai'); }}
          onOrders={() => setScreen('buyer')}
          onClear={() => { setAiMessages([]); setAiDraft(''); setAiAttachment(null); setAiError(''); setAiRetry(null); }} />
      ) : screen === 'settings' ? (
        <BuyerSettings preferences={preferences} onChange={updatePreferences} onBack={() => setScreen('buyer')}
          onProfile={() => openAccountPage('profile', 'settings')} onSecurity={() => openAccountPage('security', 'settings')}
          onVerifyPhone={() => openAccountPage('phone-verification', 'settings')}
          onAddresses={() => openAccountPage('addresses', 'settings')} onChat={() => openChat('settings')}
          onOrders={() => setScreen('buyer')} onNotifications={() => setScreen('messages')} onAi={() => setScreen('ai')}
          onClearSearch={() => { updateActivity(() => emptyActivity); setRecommendations(null); }}
          onClearScan={() => AsyncStorage.removeItem(`agrismart.trace.${session?.user.id ?? 'guest'}`)}
          pushEnabled={push.enabled} pushBusy={push.busy}
          onPush={() => { if (session) void push.toggle(); else openLogin('settings'); }}
          onLogout={session ? () => void signOut() : undefined} />
      ) : screen === 'addresses' && session ? (
        <BuyerAddressBook token={session.token} onBack={() => setScreen(settingsBack)} />
      ) : screen === 'staff-complaints' && session && ['staff','manager','admin'].includes(session.user.role) ? (
        <MobileStaffComplaints token={session.token} onBack={() => setScreen('profile')} />
      ) : screen === 'profile' && session ? (
        <BuyerProfileEditor token={session.token} onBack={() => setScreen(settingsBack)} onSaved={profile => {
          setSession(current => current ? { ...current, user: { ...current.user, name: profile.name ?? current.user.name } } : null);
        }} staffAction={['staff','manager','admin'].includes(session.user.role) ? () => setScreen('staff-complaints') : undefined} />
      ) : screen === 'phone-verification' && session ? (
        <PhoneVerification token={session.token} onBack={() => setScreen(isSellerApp ? 'seller' : settingsBack)} />
      ) : screen === 'security' && session ? (
        <BuyerPasswordSettings token={session.token} onBack={() => setScreen(settingsBack)} />
      ) : screen === 'buyer' ? (
        <BuyerOrders key={session?.token ?? 'guest'} token={session?.token} name={session?.user.name}
          email={session?.user.email} onLogin={() => openLogin('buyer')}
          onRegister={() => { setLoginFrom('buyer'); setRegistrationNotice(''); setScreen('register'); }}
          onSettings={() => setScreen('settings')}
          onAddress={() => openAccountPage('addresses', 'buyer')}
          onSecurity={() => openAccountPage('security', 'buyer')}
          onPoints={() => { if (session) setScreen('points'); else openLogin('buyer'); }}
          onSaved={() => setScreen('saved')} onShop={() => setScreen('market')} onCart={() => setScreen('cart')} onOrder={showOrder}
          onMessages={() => openChat('buyer')} onTrace={() => { setTraceFrom('market'); setScreen('trace'); }}
          onLogout={() => void signOut()} />
      ) : screen === 'seller' ? (
        <SellerPage session={session} pushOrder={sellerPushOrder} onVerifyPhone={() => setScreen('phone-verification')} onLogin={() => openLogin('seller')} onRegister={() => { openLogin('seller'); setScreen('register'); }} />
      ) : showSearchSuggestions ? (
        <ScrollView style={[styles.pageBody, styles.searchSurface]} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {!!activity.terms.length && (
            <View style={styles.marketSection}>
              <View style={styles.sectionHeading}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>Đã tìm gần đây</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Xóa lịch sử tìm kiếm" style={styles.searchIconButton}
                  onPress={() => updateActivity(current => ({ ...current, terms: [] }))}>
                  <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/search-clear.png')} />
                </Pressable>
              </View>
              <View style={styles.filterOptions}>
                {activity.terms.map(term => (
                  <Pressable key={term} accessibilityRole="button" style={styles.searchPill} onPress={() => submitSearch(term)}>
                    <Text style={styles.tabText}>{term}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
          {!!suggestedTerms.length && (
            <View style={styles.marketSection}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Gợi ý theo sản phẩm đã xem</Text>
              <View style={styles.filterOptions}>
                {suggestedTerms.map(term => (
                  <Pressable key={term} accessibilityRole="button" style={styles.searchPill} onPress={() => submitSearch(term)}>
                    <Text style={styles.tabText}>{term}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
          <Text accessibilityRole="header" style={styles.sectionTitle}>Gợi ý tìm kiếm</Text>
          {!!shownSuggestions.length ? (
            <View style={styles.suggestionProducts}>
              {shownSuggestions.map(product => (
                <ProductCard key={product.id} product={product} compactGrid onPress={() => openProduct(product)} />
              ))}
            </View>
          ) : <Text style={styles.muted}>{loading ? 'Đang tải gợi ý…' : 'Chưa có sản phẩm gợi ý.'}</Text>}
        </ScrollView>
      ) : (
        <FlatList ref={productList} data={matches} numColumns={2} columnWrapperStyle={styles.productRow}
          keyExtractor={product => String(product.id)} contentContainerStyle={styles.content}
          refreshing={loading} onRefresh={() => void loadProducts()} onEndReached={() => void loadMoreProducts()}
          onEndReachedThreshold={0.65} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          ListHeaderComponent={
            <View style={styles.listHeader}>
              {screen === 'market' && <View style={styles.hero}>
                <Image source={marketPhoto} resizeMode="cover" style={styles.heroPhoto} />
                <Text accessibilityRole="header" style={styles.heroTitle}>Nông sản Việt</Text>
                <Text style={styles.heroBody}>Khám phá nông sản và nguồn gốc từ các gian hàng.</Text>
                <Pressable accessibilityRole="button" onPress={() => browseProducts(null)} style={styles.heroAction}>
                  <Text style={styles.heroActionText}>Mua nông sản</Text>
                </Pressable>
              </View>}
              {screen === 'market' && categories.length > 0 && (
                <View style={[styles.marketSection, styles.marketPanel]}>
                  <Text accessibilityRole="header" style={styles.marketPanelTitle}>Danh mục nông sản</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.categories}
                    keyboardShouldPersistTaps="handled">
                    {[null, ...categories].map(item => {
                      const selected = category?.id === item?.id;
                      const label = item?.name ?? 'Tất cả';
                      return (
                        <Pressable key={item?.id ?? 'all'} accessibilityRole="button" accessibilityLabel={label}
                          accessibilityState={{ selected }} style={styles.category} onPress={() => browseProducts(item)}>
                          <View style={[styles.categoryIcon, selected && styles.categoryIconActive]}>
                            <Image accessible={false} style={styles.categorySymbol} source={item ? categoryIcons[item.slug] ?? defaultCategoryIcon : allCategoriesIcon} />
                          </View>
                          <Text style={[styles.categoryName, selected && styles.categoryNameActive]}>{label}</Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              )}
              {screen === 'market' && !category && activeFilters === 0 && featuredProducts.length > 0 && (
                <View style={[styles.marketSection, styles.marketPanel]}>
                  <View style={styles.sectionHeading}>
                    <Text accessibilityRole="header" style={styles.marketPanelTitle}>Nông sản nổi bật</Text>
                    <Pressable accessibilityRole="button" onPress={() => browseProducts(null)}>
                      <Text style={styles.link}>Xem tất cả</Text>
                    </Pressable>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.featuredRail}>
                    {featuredProducts.map(product => (
                      <FeaturedProduct key={product.id} product={product} onPress={() => openProduct(product)} />
                    ))}
                  </ScrollView>
                </View>
              )}
              <View style={styles.marketSection} onLayout={event => {
                productSectionOffset.current = event.nativeEvent.layout.y;
                if (jumpToProducts.current) {
                  jumpToProducts.current = false;
                  requestAnimationFrame(() => productList.current?.scrollToOffset({ offset: productSectionOffset.current, animated: false }));
                }
              }}>
                <View style={styles.sectionHeading}>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>{category?.name ?? (screen === 'search' ? imageSearch ? 'Kết quả tìm bằng ảnh' : 'Kết quả tìm kiếm' : 'Sản phẩm đang bán')}</Text>
                  {!!category && <Pressable accessibilityRole="button" onPress={() => browseProducts(null)}>
                    <Text style={styles.link}>Xem tất cả</Text>
                  </Pressable>}
                </View>
                {screen === 'search' && imageSearch && (
                  <View style={styles.detailSelection}>
                    <Image accessible={false} style={styles.aiThumb} source={{ uri: imageSearch.uri }} />
                    <Text style={[styles.muted, styles.profileInfo]}>{imageSearch.terms.length
                      ? imageSearch.terms.join(' · ') : 'Chưa nhận diện được nông sản trong ảnh'}</Text>
                    <Pressable accessibilityRole="button" onPress={() => { setImageSearch(null); setSearchFocused(true); }}>
                      <Text style={styles.link}>Xóa ảnh</Text>
                    </Pressable>
                  </View>
                )}
                <View style={styles.sectionHeading}>
                  <Text style={styles.muted}>{loading && products.length === 0 ? 'Đang tải sản phẩm…'
                    : hasMoreProducts ? `Đã tải ${matches.length} sản phẩm · cuộn để tải thêm` : `${matches.length} sản phẩm`}</Text>
                  <Pressable accessibilityRole="button" accessibilityState={{ expanded: showFilters }}
                    style={styles.filterToggle} onPress={() => setShowFilters(true)}>
                    <Text style={styles.tabText}>Bộ lọc{activeFilters ? ` (${activeFilters})` : ''}</Text>
                  </Pressable>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catalogSortRow}>
                  {sortOptions.map(option => {
                    const label = option.id === 'price-asc' ? 'Giá thấp → cao' : option.id === 'price-desc' ? 'Giá cao → thấp'
                      : option.id === 'popular' ? 'Phổ biến' : option.label;
                    return <Pressable key={option.id} accessibilityRole="button" accessibilityLabel={`Sắp xếp: ${option.label}`}
                      accessibilityState={{ selected: sortBy === option.id }}
                      style={[styles.catalogSortPill, sortBy === option.id && styles.catalogSortPillActive]}
                      onPress={() => setSortBy(option.id)}>
                      <Text style={[styles.catalogSortText, sortBy === option.id && styles.catalogSortTextActive]}>{label}</Text>
                    </Pressable>;
                  })}
                </ScrollView>
                {!!activeFilters && <View style={styles.activeFilterChips}>
                  {!!category && <Pressable accessibilityRole="button" accessibilityLabel={`Bỏ lọc danh mục ${category.name}`}
                    style={styles.activeFilterChip} onPress={() => setCategory(null)}>
                    <Text style={styles.activeFilterChipText}>{category.name}  ×</Text>
                  </Pressable>}
                  {regions.map(region => <Pressable key={region} accessibilityRole="button" accessibilityLabel={`Bỏ lọc khu vực ${region}`}
                    style={styles.activeFilterChip} onPress={() => setRegions(current => current.filter(item => item !== region))}>
                    <Text style={styles.activeFilterChipText}>{region}  ×</Text>
                  </Pressable>)}
                  {certifications.map(certification => <Pressable key={certification} accessibilityRole="button"
                    accessibilityLabel={`Bỏ lọc chứng nhận ${certification}`} style={styles.activeFilterChip}
                    onPress={() => setCertifications(current => current.filter(item => item !== certification))}>
                    <Text style={styles.activeFilterChipText}>{certificationOptions.find(item => item.id === certification)?.label ?? certification}  ×</Text>
                  </Pressable>)}
                  {!!maxPrice && <Pressable accessibilityRole="button" accessibilityLabel="Bỏ giới hạn giá"
                    style={styles.activeFilterChip} onPress={() => setMaxPrice('')}>
                    <Text style={styles.activeFilterChipText}>Đến {price.format(Number(maxPrice))}  ×</Text>
                  </Pressable>}
                  <Pressable accessibilityRole="button" accessibilityLabel="Xóa tất cả bộ lọc" onPress={clearFilters}>
                    <Text style={styles.activeFilterClear}>Xóa lọc</Text>
                  </Pressable>
                </View>}

              </View>
              {!!catalogError && products.length > 0 && (
                <View>
                  <Text accessibilityRole="alert" style={styles.catalogInlineError}>Không thể cập nhật sản phẩm. Hãy kiểm tra kết nối rồi thử lại.</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Thử tải lại danh sách sản phẩm" style={styles.catalogRetry}
                    onPress={() => void loadProducts()}>
                    <Text style={styles.link}>Thử lại</Text>
                  </Pressable>
                </View>
              )}
            </View>
          }
          ListEmptyComponent={loading || loadingMoreProducts ? (
            <View style={styles.catalogFeedback} accessibilityLiveRegion="polite">
              <ActivityIndicator color="#126447" />
              <Text style={styles.catalogFeedbackMessage}>Đang tải sản phẩm. Vui lòng chờ một chút.</Text>
            </View>
          ) : catalogError ? (
            <View style={styles.catalogFeedback}>
              <Text accessibilityRole="alert" style={styles.catalogFeedbackTitle}>Chưa tải được sản phẩm</Text>
              <Text style={styles.catalogFeedbackMessage}>Kiểm tra kết nối mạng rồi thử tải lại.</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Thử lại tải sản phẩm" style={styles.catalogRetry}
                onPress={() => void loadProducts()}>
                <Text style={styles.link}>Thử lại</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.catalogFeedback}>
              <Text style={styles.catalogFeedbackTitle}>{query || activeFilters || (screen === 'search' && imageSearch)
                ? 'Không tìm thấy sản phẩm phù hợp' : 'Chưa có sản phẩm đang mở bán'}</Text>
              <Text style={styles.catalogFeedbackMessage}>{query || activeFilters || (screen === 'search' && imageSearch)
                ? 'Thử đổi từ khóa hoặc xóa bớt bộ lọc để xem thêm sản phẩm.' : 'Các sản phẩm đang mở bán sẽ xuất hiện tại đây.'}</Text>
              {!!(query || activeFilters || (screen === 'search' && imageSearch)) && (
                <Pressable accessibilityRole="button" style={styles.catalogRetry} onPress={() => {
                  setSearch('');
                  setImageSearch(null);
                  clearFilters();
                  if (screen === 'search') setScreen('market');
                }}>
                  <Text style={styles.link}>Xóa tìm kiếm và bộ lọc</Text>
                </Pressable>
              )}
            </View>
          )}
          renderItem={({ item }) => (
            <ProductCard product={item} onPress={() => openProduct(item)} />
          )}
          ListFooterComponent={loadingMoreProducts ? (
            <View style={styles.catalogLoadingInline} accessibilityLiveRegion="polite">
              <ActivityIndicator color="#126447" />
              <Text style={styles.catalogFeedbackMessage}>Đang tải thêm sản phẩm…</Text>
            </View>
          ) : hasMoreProducts ? (
            <Pressable accessibilityRole="button" style={styles.catalogRetry} onPress={() => void loadMoreProducts()}>
              <Text style={styles.link}>{catalogError ? 'Thử tải thêm' : 'Tải thêm sản phẩm'}</Text>
            </Pressable>
          ) : undefined}
        />
      )}
      </Animated.View>
      {!isSellerApp && !keyboardOpen && !(screen === 'ai' && showExtras) && screen !== 'ai-settings' && screen !== 'ai-skills' && screen !== 'login' && screen !== 'register' && screen !== 'recovery' && screen !== 'search' && screen !== 'trace' && screen !== 'product' && screen !== 'checkout' && screen !== 'chat' && (
        <View style={styles.bottomNav} accessibilityRole="tablist">
          {([
            ['market', require('./assets/house.png'), 'Trang chủ'],
            ['ai', require('./assets/ai-bot.png'), 'AI'],
            ['trace', require('./assets/scan.png'), 'Quét QR'],
            ['messages', require('./assets/notifications.png'), 'Thông báo'],
            ['buyer', require('./assets/account.png'), 'Tài khoản'],
          ] as const).map(([page, icon, label]) => (
            <Pressable key={page} accessibilityRole="tab" accessibilityLabel={label}
              accessibilityState={{ selected: screen === page || ((screen === 'profile' || screen === 'security' || screen === 'addresses' || screen === 'order' || screen === 'settings') && page === 'buyer') }}
              android_ripple={{ color: '#dbeee1', borderless: false }}
              style={({ pressed }) => [styles.bottomTab, (screen === page || ((screen === 'profile' || screen === 'security' || screen === 'addresses' || screen === 'order' || screen === 'settings') && page === 'buyer')) && styles.bottomTabActive, pressed && styles.tabPressed]}
              onPress={() => {
                if (screen === page) return;
                if (page === 'trace') {
                  setTraceFrom('market');
                }
                setScreen(page);
              }}>
              <View style={page === 'trace' ? styles.scanTabIcon : undefined}>
                <Image accessible={false} style={[styles.bottomIcon, page === 'trace' && styles.scanTabGlyph]} source={icon} />
                {page === 'messages' && !!session && preferences.notificationBadges && unreadNotifications > 0 && (
                  <Text style={styles.headerCount}>{unreadNotifications > 99 ? '99+' : unreadNotifications}</Text>
                )}
              </View>
              <Text style={styles.bottomLabel}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {screen === 'search' && imageSearchMenu && (
        <View style={[styles.filterOverlay, styles.imagePickerOverlay]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng" style={styles.filterBackdrop}
            onPress={() => setImageSearchMenu(false)} />
          <View style={styles.filterSheet} accessibilityViewIsModal>
            <View style={styles.filterSheetHeader}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Tìm bằng ảnh</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Đóng" style={styles.searchIconButton}
                onPress={() => setImageSearchMenu(false)}>
                <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/close.png')} />
              </Pressable>
            </View>
            <View style={styles.filterSheetFooter}>
              <Pressable accessibilityRole="button" style={[styles.button, styles.filterResults]} onPress={() => void findByImage('camera')}>
                <Text style={styles.buttonText}>Chụp ảnh</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={[styles.filterToggle, styles.filterResults]} onPress={() => void findByImage('library')}>
                <Text style={styles.tabText}>Chọn từ thư viện</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}
      <Modal visible={showFilters} transparent animationType="slide" onRequestClose={() => setShowFilters(false)}>
        <KeyboardAvoidingView style={styles.filterOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng bộ lọc"
            style={styles.filterBackdrop} onPress={() => setShowFilters(false)} />
          <View style={styles.filterSheet} accessibilityViewIsModal>
            <View style={styles.filterSheetHeader}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Bộ lọc sản phẩm</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Đóng" style={styles.searchIconButton} onPress={() => setShowFilters(false)}>
                <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/close.png')} />
              </Pressable>
            </View>
            <ScrollView style={styles.filterScroll} contentContainerStyle={styles.filters} keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag" nestedScrollEnabled>
              {!!categories.length && <FilterOptions label="Danh mục"
                options={categories.map(item => ({ id: item.slug, label: item.name }))}
                selected={category ? [category.slug] : []}
                onSelect={id => setCategory(category?.slug === id ? null : categories.find(item => item.slug === id) ?? null)} />}
              {!!availableRegions.length && <FilterOptions label="Khu vực"
                options={availableRegions.map(region => ({ id: region, label: region }))} selected={regions}
                onSelect={id => setRegions(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id])} />}
              <FilterOptions label="Chứng nhận người bán khai báo" options={certificationOptions} selected={certifications}
                onSelect={id => setCertifications(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id])} />
              <View style={styles.filterGroup}>
                <Text style={styles.productName}>Giá tối đa (đ)</Text>
                <TextInput accessibilityLabel="Giá tối đa, tính bằng đồng" placeholder="Tất cả mức giá"
                  placeholderTextColor="#64746a" keyboardType="number-pad" maxLength={12} style={styles.input}
                  value={maxPrice} onChangeText={value => setMaxPrice(value.replace(/\D/g, ''))} />
              </View>
              <FilterOptions label="Sắp xếp" options={sortOptions} selected={[sortBy]}
                onSelect={setSortBy} />
            </ScrollView>
            <View style={styles.filterSheetFooter}>
              <Pressable accessibilityRole="button" onPress={clearFilters}><Text style={styles.link}>Đặt lại</Text></Pressable>
              <Pressable accessibilityRole="button" style={[styles.button, styles.filterResults]} onPress={() => setShowFilters(false)}>
                <Text style={styles.buttonText}>Xem {matches.length} sản phẩm</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function AppStartupScreen() {
  return <View style={styles.startupScreen}>
    <StatusBar style="dark" />
    <View style={styles.startupBrand}>
      <View style={styles.startupMark}>
        <Image accessible={false} source={defaultCategoryIcon} style={styles.startupIcon} />
      </View>
      <Text accessibilityRole="header" style={styles.startupWordmark}>Agri<Text style={styles.brandAccent}>Smart</Text></Text>
      {isSellerApp && <Text style={styles.startupVariant}>Seller</Text>}
    </View>
    <View accessible accessibilityLabel="Đang tải AgriSmart" accessibilityRole="progressbar" style={styles.startupProgress}>
      <ActivityIndicator color="#14764d" />
    </View>
  </View>;
}

const aiSettingGroups = [
  [
    { id: 'skills', label: 'Kỹ năng', icon: require('./assets/ai-bot.png') },
    { id: 'memory', label: 'Bộ nhớ cuộc trò chuyện', icon: require('./assets/camera-history.png') },
  ],
  [
    { id: 'help', label: 'Hỗ trợ', icon: require('./assets/messages.png') },
    { id: 'privacy', label: 'Quyền riêng tư', icon: require('./assets/login-lock.png') },
  ],
] as const;
const aiPrivacyItems = [
  { id: 'policy', label: 'Chính sách bảo mật', icon: require('./assets/login-lock.png') },
  { id: 'data', label: 'Kiểm soát dữ liệu', icon: require('./assets/account-settings.png') },
] as const;
type AiMenuItem = (typeof aiSettingGroups)[number][number] | (typeof aiPrivacyItems)[number];
type AiSetting = AiMenuItem['id'];

function BuyerAiSettings({ messageCount, busy, skills, onSkillsChange, imageSharing, onImageSharing, onBack, onTry, onOrders, onClear }: {
  skills: SkillLibrary; onSkillsChange: (skills: SkillLibrary) => void;
  imageSharing: boolean; onImageSharing: (value: boolean) => void;
  messageCount: number; busy: boolean; onBack: () => void; onTry: (question: string) => void;
  onOrders: () => void; onClear: () => void;
}) {
  const [section, setSection] = useState<AiSetting | null>(null);
  const [notice, setNotice] = useState('');
  function back() {
    if (section) { setNotice(''); setSection(section === 'policy' || section === 'data' ? 'privacy' : null); }
    else onBack();
  }
  useEffect(() => {
    if (Platform.OS !== 'android' || section === 'skills') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  }, [section, onBack]);

  if (section === 'skills') return <BuyerAiSkills library={skills} onChange={onSkillsChange} onTry={onTry} onBack={() => setSection(null)} />;

  const title = [...aiSettingGroups.flat(), ...aiPrivacyItems].find(item => item.id === section)?.label ?? 'Cài đặt AI';
  const groups: readonly (readonly AiMenuItem[])[] = section === 'privacy' ? [aiPrivacyItems] : aiSettingGroups;
  return <View style={[styles.pageBody, styles.aiSurface]}>
    <MobileSectionHeader title={title} onBack={back} />
    <ScrollView contentContainerStyle={styles.aiSettingsContent}>
      {section === null || section === 'privacy' ? groups.map(group => (
        <View key={group[0].id} style={styles.aiSettingsGroup}>
          {group.map((item, index) => (
            <Pressable key={item.id} accessibilityRole="button" onPress={() => setSection(item.id)}
              style={({ pressed }) => [styles.aiSettingsRow, index > 0 && styles.aiSettingsDivider, pressed && styles.tabPressed]}>
              <View style={styles.aiSettingsIcon}><Image accessible={false} source={item.icon} style={styles.inlineIcon} /></View>
              <Text style={[styles.profileInfo, styles.productName]}>{item.label}</Text>
              <Image accessible={false} source={require('./assets/chevron-right.png')} style={styles.inlineIcon} />
            </Pressable>
          ))}
        </View>
      )) : <View style={[styles.aiSettingsGroup, styles.aiSettingsDetails]}>
        {section === 'memory' && <>
          <Text style={styles.productName}>{messageCount} tin nhắn trong phiên hiện tại</Text>
          <Text style={styles.muted}>Cuộc trò chuyện và bản nháp được giữ tạm trong app khi bạn chuyển tab.</Text>
          <Pressable accessibilityRole="button" disabled={busy} style={[styles.filterOption, busy && styles.disabledAction]}
            onPress={() => Alert.alert('Xóa cuộc trò chuyện?', 'Tin nhắn, bản nháp và ảnh đính kèm trong phiên hiện tại sẽ được xóa khỏi màn hình.', [
              { text: 'Hủy', style: 'cancel' },
              { text: 'Xóa', style: 'destructive', onPress: () => { onClear(); setNotice('Đã xóa cuộc trò chuyện.'); } },
            ])}><Text style={styles.link}>Xóa cuộc trò chuyện</Text></Pressable>
          {!!notice && <Text accessibilityLiveRegion="polite" style={styles.muted}>{notice}</Text>}
        </>}
        {section === 'help' && <>
          <Text style={styles.muted}>Nếu cần hỗ trợ về một đơn mua, mở đơn hàng và gửi yêu cầu trong mục Hỗ trợ đơn hàng.</Text>
          <Pressable accessibilityRole="button" style={styles.filterOption} onPress={onOrders}><Text style={styles.link}>Mở Tài khoản và đơn mua</Text></Pressable>
        </>}
        {section === 'policy' && <>
          <Text style={styles.productName}>Dữ liệu gửi khi sử dụng AI</Text>
          <Text style={styles.muted}>Khi bạn bấm gửi, AgriSmart chuyển câu hỏi và ảnh bạn đính kèm đến dịch vụ AI để tạo câu trả lời. Bạn có thể tắt gửi ảnh trong phần Kiểm soát dữ liệu.</Text>
          <Text style={styles.muted}>Cuộc trò chuyện trong app được giữ tạm trong phiên hiện tại. Bạn có thể xóa nội dung hiển thị trong phần Bộ nhớ.</Text>
        </>}
        {section === 'data' && <>
          <View style={styles.aiDataSwitch}>
            <Text style={[styles.profileInfo, styles.productName]}>Cho phép gửi ảnh cho AI</Text>
            <Switch accessibilityLabel="Cho phép gửi ảnh cho AI" value={imageSharing} disabled={busy}
              trackColor={{ false: '#cbd7cf', true: '#258253' }} onValueChange={onImageSharing} />
          </View>
          <Text style={styles.muted}>Khi tắt, ảnh đang đính kèm sẽ được bỏ khỏi bản nháp. Bạn vẫn có thể gửi câu hỏi bằng chữ.</Text>
        </>}
      </View>}
    </ScrollView>
  </View>;
}

function BuyerAiChat({ messages, draft, error, sending, retryAvailable, onRetry, showExtras, setShowExtras, focusComposer, onComposerFocus, products, onProduct, onSettings, unreadChat, onChat, attachmentUri, picking, showImagePicker, onSkills, onPick, onRemove, onChange, onSend }: {
  onSettings: () => void;
  unreadChat: number; onChat: () => void;
  retryAvailable: boolean; onRetry: () => void;
  showExtras: boolean; setShowExtras: React.Dispatch<React.SetStateAction<boolean>>;
  focusComposer: boolean; onComposerFocus: () => void;
  showImagePicker: boolean; onSkills: (filter: LibraryFilter) => void;
  products: Product[]; onProduct: (product: Product) => void;
  messages: AiMessage[]; draft: string; error: string; sending: boolean; attachmentUri?: string; picking: boolean;
  onPick: (source: 'camera' | 'library') => void; onRemove: () => void;
  onChange: (text: string) => void; onSend: (text?: string) => void;
}) {
  const canSend = !sending && !picking && Boolean(draft.trim() || attachmentUri);
  const list = useRef<FlatList<AiMessage>>(null);
  const composer = useRef<ComponentRef<typeof TextInput>>(null);
  const [showSkillFilters, setShowSkillFilters] = useState(false);
  useEffect(() => {
    if (!focusComposer) return;
    const timer = setTimeout(() => composer.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, [focusComposer]);

  return (
      <View style={[styles.pageBody, styles.aiSurface]}>
      <MobileSectionHeader title="AI AgriSmart" icon={require('./assets/account-settings.png')} iconLabel="Cài đặt AI" onIconPress={onSettings} />
      <View style={{ alignItems: 'flex-end', paddingHorizontal: 14, paddingTop: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={unreadChat ? `Tin nhắn, ${unreadChat} chưa đọc` : 'Tin nhắn'}
          style={styles.filterToggle} onPress={onChat}>
          <Text style={styles.link}>Tin nhắn{unreadChat > 0 ? ` · ${unreadChat > 99 ? '99+' : unreadChat}` : ''}</Text>
        </Pressable>
      </View>
      <FlatList ref={list} style={styles.aiMessageList} data={messages} keyExtractor={message => String(message.id)}
        contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => { if (messages.length) list.current?.scrollToEnd({ animated: true }); }}
        ListEmptyComponent={
          <View style={styles.aiLanding}>
            <View style={styles.aiWelcome}>
              <Image accessible={false} source={require('./assets/ai-bot.png')} style={styles.aiAvatar} />
              <Text accessibilityRole="header" style={styles.sectionTitle}>Bạn cần tìm nông sản gì?</Text>
              <Text style={styles.muted}>Hỏi về giá, nguồn gốc, tồn kho hoặc cách mua hàng.</Text>
            </View>
            <Text accessibilityRole="header" style={styles.productName}>Gợi ý câu hỏi</Text>
            <View style={styles.aiPrompts}>
              {aiPrompts.map(question => (
                <Pressable key={question} accessibilityRole="button" disabled={picking}
                  style={({ pressed }) => [styles.aiPrompt, pressed && styles.tabPressed]}
                  onPress={() => onSend(question)}>
                  <Text style={styles.tabText}>{question}</Text>
                  <Image accessible={false} source={require('./assets/chevron-right.png')} style={styles.inlineIcon} />
                </Pressable>
              ))}
            </View>
            {!!products.length && <>
              <Text accessibilityRole="header" style={styles.productName}>Nông sản đang bán</Text>
              <View style={styles.suggestionProducts}>
                {products.map(product => (
                  <ProductCard key={product.id} product={product} compactGrid onPress={() => onProduct(product)} />
                ))}
              </View>
            </>}
          </View>
        }
        ListFooterComponent={sending ? <View style={styles.aiTyping} accessibilityLiveRegion="polite">
          <ActivityIndicator color="#126447" />
          <Text style={styles.muted}>AI đang tìm câu trả lời…</Text>
        </View> : undefined}
        renderItem={({ item }) => (
          <View style={[styles.aiBubble, item.role === 'user' ? styles.aiUserBubble : styles.aiAssistantBubble]}>
            {!!item.imageUri && <Image accessibilityLabel="Ảnh đã gửi" style={styles.aiBubbleImage} source={{ uri: item.imageUri }} resizeMode="cover" />}
            {!!item.text && (item.role === 'assistant' ? <FormattedAiText text={item.text} /> : <Text style={styles.aiBubbleText}>{item.text}</Text>)}
            {!!item.disclaimer && <Text style={styles.muted}>{item.disclaimer}</Text>}
          </View>
        )}
      />
      {!!error && <View style={styles.aiError}>
        <Text accessibilityRole="alert" style={[styles.error, styles.aiErrorText]}>{error}</Text>
        {retryAvailable && <Pressable accessibilityRole="button" accessibilityLabel="Gửi lại câu hỏi vừa thất bại"
          disabled={sending || picking} style={styles.aiRetryButton} onPress={onRetry}>
          <Text style={styles.link}>{sending ? 'Đang gửi…' : 'Gửi lại'}</Text>
        </Pressable>}
      </View>}
      {!!attachmentUri && (
        <View style={styles.aiAttachment}>
          <Image accessibilityLabel="Ảnh đính kèm" style={styles.aiThumb} source={{ uri: attachmentUri }} />
          <Text style={styles.tabText}>Ảnh đính kèm</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Bỏ ảnh đính kèm"
            style={styles.searchIconButton} onPress={onRemove}>
            <Image accessible={false} style={styles.inlineIcon} source={require('./assets/close.png')} />
          </Pressable>
        </View>
      )}
      {showExtras && <View style={styles.aiExtras}>
        <View style={styles.aiExtrasRow}>
          {showImagePicker && ([
            ['camera', 'Máy ảnh', require('./assets/search-camera.png')],
            ['library', 'Ảnh', require('./assets/camera-gallery.png')],
          ] as const).map(([source, label, icon]) => (
            <Pressable key={source} accessibilityRole="button" disabled={sending || picking}
              onPress={() => { setShowExtras(false); onPick(source); }}
              style={({ pressed }) => [styles.aiExtraTile, pressed && styles.tabPressed, (sending || picking) && styles.disabledAction]}>
              <Image accessible={false} style={styles.headerShortcutIcon} source={icon} />
              <Text style={styles.tabText}>{label}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showSkillFilters }}
            onPress={() => setShowSkillFilters(value => !value)}
            style={({ pressed }) => [styles.aiExtraTile, pressed && styles.tabPressed]}>
            <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/ai-bot.png')} />
            <Text style={styles.tabText}>Kỹ năng</Text>
          </Pressable>
        </View>
        {showSkillFilters && <View style={styles.aiExtrasRow}>
          {libraryFilters.map(filter => <Pressable key={filter} accessibilityRole="button"
            onPress={() => { setShowExtras(false); onSkills(filter); }}
            style={({ pressed }) => [styles.filterOption, pressed && styles.tabPressed]}>
            <Text style={styles.tabText}>{filter}</Text>
          </Pressable>)}
        </View>}
      </View>}
      <View style={styles.aiComposer}>
        <Pressable accessibilityRole="button" accessibilityLabel="Thêm ảnh hoặc chọn kỹ năng" accessibilityState={{ expanded: showExtras }}
          style={styles.headerShortcut} onPress={() => { if (!showExtras) Keyboard.dismiss(); setShowSkillFilters(false); setShowExtras(value => !value); }}>
          <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/plus.png')} />
        </Pressable>
        <TextInput ref={composer} onFocus={() => { setShowExtras(false); onComposerFocus(); }} accessibilityLabel="Câu hỏi cho AI AgriSmart" maxLength={1000} multiline
          value={draft} onChangeText={onChange} placeholder="Nhập câu hỏi" placeholderTextColor="#64746a"
          style={[styles.input, styles.aiInput]} />
        <Pressable accessibilityRole="button" accessibilityLabel="Gửi câu hỏi" disabled={!canSend}
          style={[styles.aiSend, !canSend && styles.disabledAction]} onPress={() => onSend(draft)}>
          <Image accessible={false} style={styles.searchSubmitIcon} source={require('./assets/ai-send.png')} />
        </Pressable>
      </View>
    </View>
  );
}

function FormattedAiText({ text }: { text: string }) {
  return <Text style={styles.aiBubbleText}>{text.split('\n').map((rawLine, lineIndex) => {
    const line = rawLine
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s*[-*•]\s+/, '• ')
      .replace(/`([^`]+)`/g, '$1');
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return <Text key={lineIndex}>{lineIndex > 0 ? '\n' : ''}{parts.map((part, partIndex) =>
      partIndex % 2 === 1
        ? <Text key={partIndex} style={styles.aiBoldText}>{part.slice(2, -2)}</Text>
        : part.replace(/\*\*/g, '')
    )}</Text>;
  })}</Text>;
}

function FilterOptions<T extends string>({ label, options, selected, onSelect }: {
  label: string; options: readonly { id: T; label: string }[]; selected: readonly string[]; onSelect: (id: T) => void;
}) {
  return (
    <View style={styles.filterGroup}>
      <Text style={styles.productName}>{label}</Text>
      <View style={styles.filterOptions}>
        {options.map(option => {
          const active = selected.includes(option.id);
          return (
            <Pressable key={option.id} accessibilityRole="button" accessibilityState={{ selected: active }}
              style={[styles.filterOption, active && styles.filterOptionActive]} onPress={() => onSelect(option.id)}>
              <Text style={styles.tabText}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function productPhotoUrl(product: Product, position = 1) {
  if (apiUrl && Number(product.photo_count) >= position) return `${apiUrl}/products/${product.variant_parent_id ?? product.id}/photos/${position}`;
  return /^https?:[/][/]/.test(product.image_url ?? '') ? product.image_url : undefined;
}

function FeaturedProduct({ product, onPress }: { product: Product; onPress: () => void }) {
  const [imageFailed, setImageFailed] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const imageUrl = productPhotoUrl(product);
  const hasImage = Boolean(!imageFailed && imageUrl);
  useEffect(() => { setImageFailed(false); setImageLoading(Boolean(imageUrl)); }, [imageUrl]);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.featuredTile}>
      <View style={styles.featuredPhoto}>
        <Image accessible={false} style={hasImage ? styles.featuredPhotoFill : styles.placeholderImage}
          source={hasImage ? { uri: imageUrl } : require('./assets/product-placeholder.png')}
          resizeMode={hasImage ? 'cover' : 'contain'} onLoadStart={() => setImageLoading(true)}
          onLoadEnd={() => setImageLoading(false)} onError={() => { setImageFailed(true); setImageLoading(false); }} />
        {hasImage && imageLoading && <ActivityIndicator accessibilityLabel="Đang tải ảnh sản phẩm"
          color={agriTheme.color.primary} style={styles.productImageLoading} />}
      </View>
      <Text style={styles.featuredName} numberOfLines={2}>{product.name}</Text>
      <Text style={styles.price} numberOfLines={1}>{price.format(Number(product.price))}</Text>
    </Pressable>
  );
}

function ProductCard({ product, onPress, compactGrid = false }: { product: Product; onPress?: () => void; compactGrid?: boolean }) {
  const [failedImage, setFailedImage] = useState<string | undefined>();
  const [imageLoading, setImageLoading] = useState(false);
  const imageUrl = productPhotoUrl(product);
  const hasImage = Boolean(imageUrl && failedImage !== imageUrl);
  useEffect(() => { setImageLoading(hasImage); }, [imageUrl, hasImage]);
  const certification = product.certification?.trim().toLocaleLowerCase('vi-VN') ?? '';
  const certStyle = certification.includes('organic') || certification.includes('hữu cơ') ? styles.certOrganic
    : certification.includes('ocop') ? styles.certOcop
      : certification.includes('globalgap') ? styles.certGlobalgap
        : certification.includes('vietgap') ? styles.certVietgap : styles.certGeneric;
  const inStock = product.stock > 0 || !!product.has_available_variants;

  const Card = onPress ? Pressable : View;
  return (
    <Card style={[styles.productCard, compactGrid && styles.suggestionCard]} {...(onPress && {
      accessibilityRole: 'button',
      accessibilityLabel: `${product.name}, ${price.format(Number(product.price))} mỗi ${product.unit}`,
      accessibilityHint: 'Mở chi tiết sản phẩm',
      onPress,
    })}>
      <View style={[styles.productMedia, compactGrid && styles.suggestionMedia, !!onPress && !compactGrid && styles.marketProductMedia]}>
        <Image
          style={hasImage ? styles.productImage : styles.placeholderImage}
          resizeMode={hasImage ? 'cover' : 'contain'}
          accessibilityIgnoresInvertColors
          source={hasImage ? { uri: imageUrl } : require('./assets/product-placeholder.png')}
          onLoadStart={() => setImageLoading(true)} onLoadEnd={() => setImageLoading(false)}
          onError={() => { setFailedImage(imageUrl); setImageLoading(false); }}
        />
        {hasImage && imageLoading && <ActivityIndicator accessibilityLabel="Đang tải ảnh sản phẩm"
          color={agriTheme.color.primary} style={styles.productImageLoading} />}
        {!!product.certification?.trim() && <Text numberOfLines={1} style={[styles.certBadge, certStyle]}>Khai báo: {product.certification}</Text>}
        {!compactGrid && <Text numberOfLines={1} style={[styles.stockBadge, inStock ? styles.stockBadgeAvailable : styles.stockBadgeUnavailable]}>
          {product.stock > 0 ? `Còn ${product.stock}` : inStock ? 'Còn quy cách' : 'Hết hàng'}
        </Text>}
      </View>
      {compactGrid ? (
        <View style={styles.suggestionInfo}>
          <Text numberOfLines={2} style={styles.suggestionTitle}>{product.name}</Text>
          <Text numberOfLines={1} style={styles.suggestionPrice}>{price.format(Number(product.price))} / {product.unit}</Text>
        </View>
      ) : (
      <View style={styles.productInfo}>
        <Text style={styles.productOrigin} numberOfLines={1}>{product.origin || product.category_name || 'Nông sản Việt'}</Text>
        <Text style={styles.productName} numberOfLines={2}>{product.name}</Text>
        <View style={styles.productMetaRow}>
          {Number(product.reviews) > 0 ? <View style={styles.inlineAction}>
            <Image accessible={false} style={styles.inlineIcon} source={require('./assets/review-filled.png')} />
            <Text style={styles.productRating}>{Number(product.rating).toFixed(1)} · {product.reviews}</Text>
          </View> : <Text style={styles.productNoReviews}>Chưa có đánh giá</Text>}
          <Text style={[styles.productStock, inStock ? styles.productStockAvailable : styles.productStockUnavailable]} numberOfLines={1}>
            {product.stock > 0 ? `Còn ${product.stock} ${product.unit}` : inStock ? 'Còn quy cách' : 'Hết hàng'}
          </Text>
        </View>
        <Text style={styles.productCardPrice} numberOfLines={1}>{price.format(Number(product.price))}<Text style={styles.productCardUnit}> / {product.unit}</Text></Text>
        {!!product.has_available_variants && <Text style={styles.storeVariantHint}>Có nhiều quy cách · chạm để chọn</Text>}
        <View style={styles.productShipping}>
          <Image accessible={false} style={styles.productShippingIcon} source={require('./assets/order-shipping.png')} />
          <Text style={styles.productShippingText} numberOfLines={1}>
            Ship {price.format(STANDARD_SHIPPING_FEE)} · miễn phí từ {price.format(FREE_SHIPPING_THRESHOLD)}
          </Text>
        </View>
      </View>
      )}
    </Card>
  );
}

function ProductVideo({ url }: { url: string }) {
  const player = useVideoPlayer(url);
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  if (status === 'error') return <View style={styles.productVideoNotice}>
    <Text accessibilityRole="alert" style={styles.productVideoText}>Không phát được video. Bạn có thể chuyển sang xem ảnh.</Text>
  </View>;
  return <VideoView player={player} style={styles.detailImage} contentFit="contain" nativeControls
    surfaceType="textureView" fullscreenOptions={{ enable: true }} />;
}

function BuyerSavedMobilePage({ saved, products, error, busy, undo, onUndo, onSync, onBack, onExplore,
  onRemoveProduct, onRemoveShop, onProduct, onShop }: {
  saved: SavedData | null; products: Product[]; error: string; busy: boolean; undo: SavedUndo | null;
  onUndo: () => void; onSync: () => void; onBack: () => void; onExplore: () => void;
  onRemoveProduct: (product: Product) => void; onRemoveShop: (shop: SavedData['shops'][number]) => void;
  onProduct: (product: Product) => void; onShop: (shop: SavedData['shops'][number]) => void;
}) {
  const [tab, setTab] = useState<'products' | 'shops'>('products');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'recent' | 'price-asc' | 'price-desc' | 'rating'>('recent');
  const [extraProducts, setExtraProducts] = useState<Product[]>([]);
  const [shopInfo, setShopInfo] = useState<Record<number, { farm_address?: string; logo_url?: string | null; food_safety_verified?: number | null }>>({});
  const requestedProducts = useRef(new Set<number>());
  const normalized = (value: string) => value.toLocaleLowerCase('vi-VN').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const searchTerm = normalized(query.trim());

  useEffect(() => {
    if (!saved?.products.length) return;
    let active = true;
    const known = new Set([...products, ...extraProducts].map(product => product.id));
    const missing = saved.products.filter(id => !known.has(id) && !requestedProducts.current.has(id));
    if (!missing.length) return;
    missing.forEach(id => requestedProducts.current.add(id));
    void Promise.all(missing.map(async id => {
      try { return await request<Product>(`/products/${id}`); }
      catch { return null; }
    })).then(rows => {
      if (active) setExtraProducts(current => [...current, ...rows.filter((row): row is Product => !!row)]);
    });
    return () => { active = false; };
  }, [saved?.products, products, extraProducts]);

  useEffect(() => {
    if (!saved?.shops.length) return;
    let active = true;
    void Promise.all(saved.shops.map(async shop => {
      try {
        const info = await request<{ farm_address?: string; logo_url?: string | null; food_safety_verified?: number | null }>(`/public/stores/${shop.id}`);
        return [shop.id, info] as const;
      } catch { return null; }
    })).then(rows => {
      if (active) setShopInfo(Object.fromEntries(rows.filter((row): row is NonNullable<typeof row> => row !== null)));
    });
    return () => { active = false; };
  }, [saved?.shops]);

  const allProducts = [...new Map([...products, ...extraProducts].map(product => [product.id, product])).values()];
  const favorites = allProducts.filter(product => saved?.products.includes(product.id)
    && (!searchTerm || normalized(`${product.name} ${product.category_name || ''} ${product.region || product.origin || ''} ${product.farmer_name || ''}`).includes(searchTerm)));
  if (sort === 'price-asc') favorites.sort((a, b) => a.price - b.price);
  if (sort === 'price-desc') favorites.sort((a, b) => b.price - a.price);
  if (sort === 'rating') favorites.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0) || Number(b.reviews || 0) - Number(a.reviews || 0));
  if (sort === 'recent') favorites.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
  const shops = (saved?.shops || []).filter(shop => !searchTerm || normalized(`${shop.name} ${shopInfo[shop.id]?.farm_address || ''}`).includes(searchTerm))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  return <View style={styles.pageBody}>
    <MobileSectionHeader title="Đã lưu" onBack={onBack} />
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.savedHeaderRow}>
        <View><Text style={styles.storeFilterTitle}>Bộ sưu tập của bạn</Text><Text style={styles.productOrigin}>Lưu lại nông sản và gian hàng muốn xem sau.</Text></View>
        <Pressable accessibilityRole="button" disabled={busy || (!saved && !error)} onPress={onSync} style={styles.filterToggle}>
          <Text style={styles.link}>{busy ? 'Đang đồng bộ…' : 'Đồng bộ lại'}</Text>
        </Pressable>
      </View>
      {!!error && <View style={styles.catalogFeedback}><Text accessibilityRole="alert" style={styles.catalogFeedbackMessage}>{error}</Text>
        <Pressable accessibilityRole="button" style={styles.catalogRetry} onPress={onSync}><Text style={styles.link}>Thử lại</Text></Pressable></View>}
      {!saved && !error && <View style={styles.catalogFeedback} accessibilityLiveRegion="polite"><ActivityIndicator color="#14532d" /><Text style={styles.catalogFeedbackMessage}>Đang tải danh sách đã lưu…</Text></View>}
      {undo && <View style={styles.savedUndoBanner} accessibilityLiveRegion="polite">
        <Text style={styles.savedUndoText}>Đã bỏ lưu “{undo.name}”.</Text>
        <Pressable accessibilityRole="button" disabled={busy} onPress={onUndo} style={styles.savedUndoButton}><Text style={styles.savedUndoButtonText}>Hoàn tác</Text></Pressable>
      </View>}
      {saved && <>
        <View style={styles.savedTabs} accessibilityRole="tablist">
          {([{ id: 'products', label: 'Sản phẩm', count: saved.products.length }, { id: 'shops', label: 'Gian hàng', count: saved.shops.length }] as const).map(option =>
            <Pressable key={option.id} accessibilityRole="tab" accessibilityState={{ selected: tab === option.id }} onPress={() => setTab(option.id)}
              style={[styles.savedTab, tab === option.id && styles.savedTabActive]}>
              <Text style={[styles.savedTabText, tab === option.id && styles.savedTabTextActive]}>{option.label}</Text>
              <Text style={[styles.savedTabCount, tab === option.id && styles.savedTabCountActive]}>{option.count}</Text>
            </Pressable>)}
        </View>
        <View style={styles.savedSection}>
          <View style={styles.savedHeaderRow}>
            <View><Text accessibilityRole="header" style={styles.cardTitle}>{tab === 'products' ? 'Sản phẩm yêu thích' : 'Gian hàng đang theo dõi'}</Text>
              <Text style={styles.productOrigin}>{tab === 'products' ? `${saved.products.length} sản phẩm đã lưu` : `${saved.shops.length} gian hàng`}</Text></View>
          </View>
          <View style={styles.savedSearchRow}>
            <TextInput accessibilityLabel={tab === 'products' ? 'Tìm sản phẩm đã lưu' : 'Tìm gian hàng đã lưu'} placeholder={tab === 'products' ? 'Tìm sản phẩm, danh mục…' : 'Tìm gian hàng, địa chỉ…'}
              value={query} onChangeText={setQuery} style={[styles.input, styles.savedSearchInput]} />
          </View>
          {tab === 'products' ? <>
            {!!favorites.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catalogSortRow}>
              {([{ id: 'recent', label: 'Mới cập nhật' }, { id: 'rating', label: 'Đánh giá cao' }, { id: 'price-asc', label: 'Giá thấp' }, { id: 'price-desc', label: 'Giá cao' }] as const).map(option =>
                <Pressable key={option.id} accessibilityRole="button" accessibilityState={{ selected: sort === option.id }} style={[styles.catalogSortPill, sort === option.id && styles.catalogSortPillActive]} onPress={() => setSort(option.id)}>
                  <Text style={[styles.catalogSortText, sort === option.id && styles.catalogSortTextActive]}>{option.label}</Text></Pressable>)}
            </ScrollView>}
            {favorites.length ? favorites.map(product => <View key={product.id} style={styles.savedProductCard}>
              <ProductCard product={product} onPress={() => onProduct(product)} />
              <Pressable accessibilityRole="button" disabled={busy} style={styles.savedRemoveAction} onPress={() => onRemoveProduct(product)}><Text style={styles.savedRemoveText}>Bỏ lưu</Text></Pressable>
            </View>) : <View style={styles.savedEmpty}>
              <Image accessible={false} source={require('./assets/produce.png')} style={styles.savedEmptyIcon} />
              <Text style={styles.cardTitle}>{searchTerm ? 'Không tìm thấy sản phẩm' : saved.products.length ? 'Không có sản phẩm đang bán' : 'Chưa có sản phẩm yêu thích'}</Text>
              <Text style={styles.catalogFeedbackMessage}>{searchTerm ? 'Thử từ khóa khác.' : saved.products.length ? 'Các sản phẩm đã lưu hiện không mở bán hoặc không còn hiển thị.' : 'Lưu nông sản bạn quan tâm để xem lại nhanh tại đây.'}</Text>
              <Pressable accessibilityRole="button" style={styles.button} onPress={onExplore}><Text style={styles.buttonText}>Khám phá nông sản</Text></Pressable>
            </View>}
          </> : shops.length ? shops.map(shop => {
            const info = shopInfo[shop.id];
            const shopProducts = allProducts.filter(product => Number(product.seller_id) === shop.id);
            return <View key={shop.id} style={styles.savedShopCard}>
              <Pressable accessibilityRole="button" style={styles.savedShopMain} onPress={() => onShop(shop)}>
                <View style={styles.savedShopLogo}>{info?.logo_url ? <Image source={{ uri: info.logo_url }} style={styles.savedShopLogoImage} /> : <Image accessible={false} source={require('./assets/produce.png')} style={styles.savedShopLogoImage} />}</View>
                <View style={styles.savedShopInfo}>
                  <Text numberOfLines={1} style={styles.cardTitle}>{shop.name}</Text>
                  <Text style={styles.productOrigin}>{shopProducts.length} sản phẩm đang bán</Text>
                  {!!info?.farm_address && <Text numberOfLines={1} style={styles.productOrigin}>{info.farm_address}</Text>}
                  {!!info?.food_safety_verified && <Text style={styles.storeVerified}>✓ Đã xác minh ATTP</Text>}
                </View>
                <Text style={styles.link}>Mở ›</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={busy} style={styles.savedRemoveAction} onPress={() => onRemoveShop(shop)}><Text style={styles.savedRemoveText}>Bỏ theo dõi</Text></Pressable>
            </View>;
          }) : <View style={styles.savedEmpty}>
            <Image accessible={false} source={require('./assets/produce.png')} style={styles.savedEmptyIcon} />
            <Text style={styles.cardTitle}>{searchTerm ? 'Không tìm thấy gian hàng' : 'Bạn chưa theo dõi gian hàng nào'}</Text>
            <Text style={styles.catalogFeedbackMessage}>{searchTerm ? 'Thử tìm theo tên hoặc địa chỉ khác.' : 'Theo dõi gian hàng để quay lại xem sản phẩm mới.'}</Text>
            <Pressable accessibilityRole="button" style={styles.button} onPress={onExplore}><Text style={styles.buttonText}>Khám phá gian hàng</Text></Pressable>
          </View>}
        </View>
      </>}
    </ScrollView>
  </View>;
}

function BuyerStorePage({ shopId, followed, canFollow, onFollow, onProduct, onChat, onExplore, onBack }: {
  shopId: number; followed: boolean; canFollow: boolean; onFollow: () => void;
  onProduct: (product: Product) => void; onChat: (productId?: number) => void; onExplore: () => void; onBack: () => void;
}) {
  const [store, setStore] = useState<{ name: string; farm_address?: string; description?: string | null; logo_url?: string | null;
    cover_image_url?: string | null; created_at?: string; follower_count?: number; food_safety_verified?: number } | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [promotions, setPromotions] = useState<{ code: string; discount_percent: number; ends_on: string | null }[]>([]);
  const [itemsError, setItemsError] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [region, setRegion] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sort, setSort] = useState<'recent' | 'price-asc' | 'price-desc' | 'rating'>('recent');
  const [filterOpen, setFilterOpen] = useState(false);
  const [collection, setCollection] = useState<'all' | 'best' | 'new' | 'rated'>('all');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setItemsError(false);
    Promise.allSettled([
      request<{ name: string; farm_address?: string; description?: string | null; logo_url?: string | null; cover_image_url?: string | null;
        created_at?: string; follower_count?: number; food_safety_verified?: number }>(`/public/stores/${shopId}`),
      request<Product[]>(`/products?sellerId=${shopId}`),
      request<{ code: string; discount_percent: number; ends_on: string | null }[]>(`/public/stores/${shopId}/promotions`),
    ]).then(([profileResult, productsResult, promotionResult]) => {
      if (!active) return;
      if (profileResult.status === 'fulfilled') setStore(profileResult.value);
      else setError('Không tải được thông tin gian hàng. Kiểm tra kết nối rồi thử lại.');
      if (productsResult.status === 'fulfilled') setItems(productsResult.value);
      else setItemsError(true);
      if (promotionResult?.status === 'fulfilled') setPromotions(promotionResult.value);
    })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [shopId, reload]);
  const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  const term = normalize(query.trim());
  const categories = [...new Set(items.map(product => product.category_name).filter((value): value is string => !!value))];
  const regions = [...new Set(items.map(product => product.region || product.origin).filter((value): value is string => !!value))];
  const filtered = items.filter(product => normalize(product.name).includes(term)
    && (!category || product.category_name === category) && (!region || (product.region || product.origin) === region)
    && (!inStockOnly || product.stock > 0)
    && (!minPrice || product.price >= Number(minPrice)) && (!maxPrice || product.price <= Number(maxPrice)));
  const visible = filtered.filter(product => collection === 'best' ? Number(product.sold_count || 0) > 0
    : collection === 'rated' ? Number(product.reviews || 0) > 0 : true);
  if (collection === 'best') visible.sort((a, b) => Number(b.sold_count || 0) - Number(a.sold_count || 0));
  if (collection === 'new') visible.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
  if (collection === 'rated') visible.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0) || Number(b.reviews || 0) - Number(a.reviews || 0));
  if (sort === 'price-asc') visible.sort((a, b) => a.price - b.price);
  if (sort === 'price-desc') visible.sort((a, b) => b.price - a.price);
  if (sort === 'rating') visible.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0) || Number(b.reviews || 0) - Number(a.reviews || 0));
  const featured = [...items].filter(product => Number(product.reviews || 0) > 0)
    .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0) || Number(b.reviews || 0) - Number(a.reviews || 0)).slice(0, 4);
  const bestSellers = [...items].filter(product => Number(product.sold_count || 0) > 0)
    .sort((a, b) => Number(b.sold_count || 0) - Number(a.sold_count || 0)).slice(0, 4);
  const newProducts = [...items].sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()).slice(0, 4);
  const activeFilterCount = Number(!!category) + Number(!!region) + Number(!!minPrice || !!maxPrice) + Number(inStockOnly);
  const clearStoreFilters = () => { setCategory(''); setRegion(''); setMinPrice(''); setMaxPrice(''); setInStockOnly(false); };
  return (
    <View style={styles.pageBody}>
      <MobileSectionHeader title="Gian hàng" onBack={onBack} />
      {error && !store ? <View style={[styles.catalogFeedback, styles.content]}>
        <Text accessibilityRole="alert" style={styles.catalogFeedbackTitle}>Không mở được gian hàng</Text>
        <Text style={styles.catalogFeedbackMessage}>{error}</Text>
        <Pressable accessibilityRole="button" style={styles.catalogRetry} onPress={() => setReload(value => value + 1)}>
          <Text style={styles.link}>Thử lại</Text>
        </Pressable>
      </View> : !store ? <View style={styles.catalogFeedback} accessibilityLiveRegion="polite">
        <ActivityIndicator color="#126447" />
        <Text style={styles.catalogFeedbackMessage}>Đang mở gian hàng…</Text>
      </View> : (
        <>
        <FlatList data={visible} keyExtractor={product => String(product.id)} renderItem={({ item }) => <ProductCard product={item} onPress={() => onProduct(item)} />}
          contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
          refreshing={loading} onRefresh={() => setReload(value => value + 1)}
          ListHeaderComponent={<View style={styles.content}>
            <View style={styles.storeProfileCard}>
              <View style={styles.storeBanner}>
                {store.cover_image_url ? <Image source={{ uri: store.cover_image_url }} style={styles.storeBannerImage} resizeMode="cover" /> : null}
                <View style={styles.storeBannerShade} />
                <View style={styles.storeBrandRow}>
                  <View style={styles.storeLogo}>
                    {store.logo_url ? <Image source={{ uri: store.logo_url }} style={styles.storeLogoImage} /> : <Image source={require('./assets/produce.png')} style={styles.storeLogoImage} />}
                  </View>
                  <View style={styles.storeTitleBlock}>
                    <Text accessibilityRole="header" style={styles.storeTitle}>{store.name}</Text>
                    <Text style={styles.storeSubtitle}>{items.length} sản phẩm · {Number(store.follower_count || 0).toLocaleString('vi-VN')} người theo dõi</Text>
                  </View>
                </View>
              </View>
              <View style={styles.storeProfileDetails}>
                {!!store.food_safety_verified && <Text style={styles.storeVerified}>✓ Chứng chỉ ATTP đã xác minh</Text>}
                {!!store.farm_address && <Text style={styles.productOrigin}>Địa chỉ · {store.farm_address}</Text>}
                {!!store.created_at && <Text style={styles.productOrigin}>Tham gia AgriSmart · {new Date(store.created_at).toLocaleDateString('vi-VN')}</Text>}
                {!!store.description && <Text style={styles.storeDescription}>{store.description}</Text>}
              <View style={styles.shopActions}>
                <Pressable accessibilityRole="button" disabled={!canFollow} style={styles.filterToggle} onPress={onFollow}>
                  <Text style={styles.link}>{followed ? 'Bỏ theo dõi' : 'Theo dõi gian hàng'}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" style={styles.filterToggle} onPress={() => onChat(items[0]?.id)}>
                  <Text style={styles.link}>Chat với cửa hàng</Text>
                </Pressable>
              </View>
            </View>
            </View>
            {!!promotions.length && <View style={styles.storeFilters}>
              <Text style={styles.storeFilterTitle}>Ưu đãi của cửa hàng</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storeFeaturedRow}>
                {promotions.map(promo => <View key={promo.code} style={styles.storePromotion}>
                  <Text style={styles.storePromotionDiscount}>Giảm {Number(promo.discount_percent)}%</Text>
                  <Text style={styles.storePromotionCode}>Mã {promo.code}</Text>
                  {!!promo.ends_on && <Text style={styles.productOrigin}>Đến {promo.ends_on}</Text>}
                </View>)}
              </ScrollView>
            </View>}
            {(error || itemsError) && items.length > 0 && <View>
              <Text accessibilityRole="alert" style={styles.catalogInlineError}>{error || 'Không tải được danh sách sản phẩm của shop. Kiểm tra kết nối rồi thử lại.'}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Tải lại gian hàng" style={styles.catalogRetry}
                onPress={() => setReload(value => value + 1)}>
                <Text style={styles.link}>Thử tải lại</Text>
              </Pressable>
            </View>}
            <TextInput accessibilityLabel="Tìm trong gian hàng" placeholder="Tìm sản phẩm trong gian hàng" value={query}
              onChangeText={setQuery} style={styles.input} />
            {!!items.length && <View style={styles.storeFilters}>
              <Text style={styles.storeFilterTitle}>Khám phá gian hàng</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catalogSortRow}>
                {([{ id: 'all', label: 'Tất cả' }, { id: 'best', label: 'Bán chạy' }, { id: 'new', label: 'Mới cập nhật' }, { id: 'rated', label: 'Đánh giá cao' }] as const).map(option =>
                  <Pressable key={option.id} accessibilityRole="tab" accessibilityState={{ selected: collection === option.id }}
                    style={[styles.catalogSortPill, collection === option.id && styles.catalogSortPillActive]} onPress={() => setCollection(option.id)}>
                    <Text style={[styles.catalogSortText, collection === option.id && styles.catalogSortTextActive]}>{option.label}</Text></Pressable>)}
              </ScrollView>
              <View style={styles.storeListToolbar}>
                <Text style={styles.productOrigin}>{visible.length} sản phẩm</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Mở bộ lọc${activeFilterCount ? `, ${activeFilterCount} bộ lọc đang bật` : ''}`}
                  style={styles.filterToggle} onPress={() => setFilterOpen(true)}>
                  <Text style={styles.link}>Bộ lọc{activeFilterCount ? ` · ${activeFilterCount}` : ''}</Text>
                </Pressable>
              </View>
              {!!(category || region || minPrice || maxPrice || inStockOnly || query) && <View style={styles.activeFilterChips}>
                {!!query && <Pressable accessibilityRole="button" style={styles.activeFilterChip} onPress={() => setQuery('')}><Text style={styles.activeFilterChipText}>Từ khóa: {query} ×</Text></Pressable>}
                {!!category && <Pressable accessibilityRole="button" style={styles.activeFilterChip} onPress={() => setCategory('')}><Text style={styles.activeFilterChipText}>{category} ×</Text></Pressable>}
                {!!region && <Pressable accessibilityRole="button" style={styles.activeFilterChip} onPress={() => setRegion('')}><Text style={styles.activeFilterChipText}>{region} ×</Text></Pressable>}
                {!!(minPrice || maxPrice) && <Pressable accessibilityRole="button" style={styles.activeFilterChip} onPress={() => { setMinPrice(''); setMaxPrice(''); }}><Text style={styles.activeFilterChipText}>Giá ×</Text></Pressable>}
                {inStockOnly && <Pressable accessibilityRole="button" style={styles.activeFilterChip} onPress={() => setInStockOnly(false)}><Text style={styles.activeFilterChipText}>Còn hàng ×</Text></Pressable>}
                <Pressable accessibilityRole="button" style={styles.activeFilterClear} onPress={() => { clearStoreFilters(); setQuery(''); }}><Text style={styles.activeFilterClear}>Xóa hết</Text></Pressable>
              </View>}
            </View>}
            {bestSellers.length > 0 && <View style={styles.storeFeatured}>
              <Text style={styles.storeFilterTitle}>Bán chạy tại gian hàng</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storeFeaturedRow}>
                {bestSellers.map(product => <Pressable key={product.id} style={styles.storeFeaturedCard} onPress={() => onProduct(product)}>
                  {product.image_url ? <Image source={{ uri: product.image_url }} style={styles.storeFeaturedImage} /> : null}
                  <Text numberOfLines={1} style={styles.storeFeaturedName}>{product.name}</Text>
                  <Text style={styles.storeFeaturedPrice}>{price.format(product.price)} / {product.unit}</Text>
                  <Text style={styles.productOrigin}>Đã mua {Number(product.sold_count).toLocaleString('vi-VN')}</Text>
                </Pressable>)}
              </ScrollView>
            </View>}
            {newProducts.length > 0 && <View style={styles.storeFeatured}>
              <Text style={styles.storeFilterTitle}>Mới cập nhật</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storeFeaturedRow}>
                {newProducts.map(product => <Pressable key={product.id} style={styles.storeFeaturedCard} onPress={() => onProduct(product)}>
                  {product.image_url ? <Image source={{ uri: product.image_url }} style={styles.storeFeaturedImage} /> : null}
                  <Text numberOfLines={1} style={styles.storeFeaturedName}>{product.name}</Text>
                  <Text style={styles.storeFeaturedPrice}>{price.format(product.price)} / {product.unit}</Text>
                </Pressable>)}
              </ScrollView>
            </View>}
            {featured.length > 0 && <View style={styles.storeFeatured}>
              <Text style={styles.storeFilterTitle}>Được đánh giá cao</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storeFeaturedRow}>
                {featured.map(product => <Pressable key={product.id} style={styles.storeFeaturedCard} onPress={() => onProduct(product)}>
                  {product.image_url ? <Image source={{ uri: product.image_url }} style={styles.storeFeaturedImage} /> : null}
                  <Text numberOfLines={1} style={styles.storeFeaturedName}>{product.name}</Text>
                  <Text style={styles.storeFeaturedPrice}>{price.format(product.price)} / {product.unit}</Text>
                </Pressable>)}
              </ScrollView>
            </View>}
          </View>}
          ListEmptyComponent={loading ? (
            <View style={styles.catalogFeedback} accessibilityLiveRegion="polite">
              <ActivityIndicator color="#126447" />
              <Text style={styles.catalogFeedbackMessage}>Đang tải sản phẩm của gian hàng…</Text>
            </View>
          ) : error || itemsError ? (
            <View style={styles.catalogFeedback}>
              <Text accessibilityRole="alert" style={styles.catalogFeedbackTitle}>{error ? 'Không thể cập nhật gian hàng' : 'Chưa tải được sản phẩm'}</Text>
              <Text style={styles.catalogFeedbackMessage}>{error || 'Thông tin gian hàng vẫn sẵn sàng. Hãy thử tải lại danh sách sản phẩm.'}</Text>
              <Pressable accessibilityRole="button" style={styles.catalogRetry} onPress={() => setReload(value => value + 1)}>
                <Text style={styles.link}>Thử lại</Text>
              </Pressable>
            </View>
          ) : term ? (
            <View style={styles.catalogFeedback}>
              <Text style={styles.catalogFeedbackTitle}>Không tìm thấy sản phẩm phù hợp</Text>
              <Text style={styles.catalogFeedbackMessage}>Thử từ khóa khác trong gian hàng này.</Text>
              <Pressable accessibilityRole="button" style={styles.catalogRetry} onPress={() => setQuery('')}>
                <Text style={styles.link}>Xóa từ khóa</Text>
              </Pressable>
            </View>
          ) : collection !== 'all' ? (
            <View style={styles.catalogFeedback}>
              <Text style={styles.catalogFeedbackTitle}>Chưa có sản phẩm trong mục này</Text>
              <Text style={styles.catalogFeedbackMessage}>Gian hàng chưa có mặt hàng phù hợp với lựa chọn này.</Text>
              <Pressable accessibilityRole="button" style={styles.catalogRetry} onPress={() => setCollection('all')}>
                <Text style={styles.link}>Xem tất cả sản phẩm</Text>
              </Pressable>
            </View>
          ) : items.length === 0 ? <View style={styles.catalogFeedback}>
            <Text accessibilityRole="header" style={styles.catalogFeedbackTitle}>Gian hàng đang chuẩn bị sản phẩm</Text>
            <Text style={styles.catalogFeedbackMessage}>Theo dõi cửa hàng để biết khi có nông sản mới, hoặc khám phá sản phẩm từ gian hàng khác.</Text>
            <Pressable accessibilityRole="button" style={styles.catalogRetry} onPress={onExplore}><Text style={styles.link}>Khám phá nông sản</Text></Pressable>
          </View> : <View style={styles.catalogFeedback}>
            <Text accessibilityRole="header" style={styles.catalogFeedbackTitle}>Không tìm thấy sản phẩm phù hợp</Text>
            <Text style={styles.catalogFeedbackMessage}>Đổi từ khóa hoặc xóa bộ lọc để xem các sản phẩm khác.</Text>
            <Pressable accessibilityRole="button" style={styles.catalogRetry} onPress={() => { setQuery(''); clearStoreFilters(); setCollection('all'); }}>
              <Text style={styles.link}>Xóa tìm kiếm và bộ lọc</Text></Pressable>
          </View>} />
        <Modal visible={filterOpen} transparent animationType="slide" onRequestClose={() => setFilterOpen(false)}>
          <View style={styles.filterOverlay}>
            <Pressable accessibilityRole="button" accessibilityLabel="Đóng bộ lọc" style={styles.filterBackdrop} onPress={() => setFilterOpen(false)} />
            <View style={styles.filterSheet} accessibilityViewIsModal>
              <View style={styles.filterSheetHeader}>
                <Text accessibilityRole="header" style={styles.cardTitle}>Bộ lọc sản phẩm</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Đóng bộ lọc" style={styles.catalogRetry} onPress={() => setFilterOpen(false)}>
                  <Text style={styles.link}>Đóng</Text>
                </Pressable>
              </View>
              <ScrollView style={styles.filterScroll} contentContainerStyle={styles.filters} keyboardShouldPersistTaps="handled">
                {!!categories.length && <FilterOptions label="Danh mục" options={[{ id: '', label: 'Tất cả' }, ...categories.map(item => ({ id: item, label: item }))]}
                  selected={[category]} onSelect={setCategory} />}
                {!!regions.length && <FilterOptions label="Vùng miền" options={[{ id: '', label: 'Mọi vùng' }, ...regions.map(item => ({ id: item, label: item }))]}
                  selected={[region]} onSelect={setRegion} />}
                <View style={styles.filterGroup}>
                  <Text style={styles.productName}>Khoảng giá (đ)</Text>
                  <View style={styles.storePriceFilters}>
                    <TextInput accessibilityLabel="Giá thấp nhất" placeholder="Giá từ" value={minPrice} onChangeText={setMinPrice}
                      keyboardType="number-pad" style={[styles.input, styles.storePriceInput]} />
                    <TextInput accessibilityLabel="Giá cao nhất" placeholder="Giá đến" value={maxPrice} onChangeText={setMaxPrice}
                      keyboardType="number-pad" style={[styles.input, styles.storePriceInput]} />
                  </View>
                </View>
                <View style={styles.storeSwitchRow}>
                  <Text style={styles.productName}>Chỉ xem sản phẩm còn hàng</Text>
                  <Switch accessibilityLabel="Chỉ xem sản phẩm còn hàng" value={inStockOnly} onValueChange={setInStockOnly}
                    trackColor={{ false: '#d6d3d1', true: '#86efac' }} thumbColor={inStockOnly ? '#15803d' : '#f5f5f4'} />
                </View>
                <FilterOptions label="Sắp xếp" options={[
                  { id: 'recent', label: 'Mới nhất' }, { id: 'rating', label: 'Đánh giá cao' },
                  { id: 'price-asc', label: 'Giá tăng dần' }, { id: 'price-desc', label: 'Giá giảm dần' },
                ]} selected={[sort]} onSelect={setSort} />
              </ScrollView>
              <View style={styles.filterSheetFooter}>
                <Pressable accessibilityRole="button" style={[styles.outlineButton, styles.filterResults]} onPress={clearStoreFilters}>
                  <Text style={styles.link}>Xóa bộ lọc</Text>
                </Pressable>
                <Pressable accessibilityRole="button" style={[styles.button, styles.filterResults]} onPress={() => setFilterOpen(false)}>
                  <Text style={styles.buttonText}>Xem {visible.length} sản phẩm</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
        </>
      )}
    </View>
  );
}

function BuyerProductPage({ initial, cart, cartReady, catalog, onOpenProduct, onAdd, onBack, onCart, onBuy, onChat, saved, savedReady, onSave, onStore, token, onReportLogin }: {
  saved: boolean; savedReady: boolean; onSave: () => void; onStore: (product: Product) => void;
  cartReady: boolean; token?: string; onReportLogin: () => void;
  initial: Product; cart: CartItem[]; catalog: Product[]; onOpenProduct: (product: Product) => void; onAdd: (product: Product, quantity: number) => void;
  onChat: (productId: number) => void; onBuy: (product: Product, quantity: number) => void; onBack: () => void; onCart: () => void;
}) {
  const [product, setProduct] = useState<Product | null>(null);
  const [error, setError] = useState('');
  const [shareError, setShareError] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [variantId, setVariantId] = useState<number | null>(null);
  const [quantityOpen, setQuantityOpen] = useState<'add' | 'buy' | null>(null);
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [ratingFilter, setRatingFilter] = useState<number | null>(null);
  const [reviews, setReviews] = useState<PublicProductReview[] | null>(null);
  const [reviewError, setReviewError] = useState('');
  const [reviewReload, setReviewReload] = useState(0);
  const [added, setAdded] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [failedImage, setFailedImage] = useState<string>();
  const [detailImageLoading, setDetailImageLoading] = useState(false);
  const [photoPosition, setPhotoPosition] = useState(1);
  const photoSwipeStart = useRef<{ x: number; y: number } | null>(null);
  const [videoSelected, setVideoSelected] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    request<Product>(`/products/${initial.id}`)
      .then(data => { if (active) setProduct(data); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Không tải được sản phẩm.'); });
    return () => { active = false; };
  }, [initial.id, reload]);

  useEffect(() => {
    let active = true;
    request<PublicProductReview[]>(`/products/${initial.id}/reviews`)
      .then(data => { if (active) setReviews(data); })
      .catch(reason => { if (active) setReviewError(reason instanceof Error ? reason.message : 'Không tải được đánh giá.'); });
    return () => { active = false; };
  }, [initial.id, reviewReload]);

  function retryReviews() {
    setReviewError('');
    setReviewReload(value => value + 1);
  }

  const shown = product ?? initial;
  const photoCount = Number(shown.photo_count) || 0;
  const videoUrl = shown.video_url?.startsWith('/') ? (apiUrl ? apiUrl + shown.video_url.replace(/^\/api(?=\/)/, '') : null) : shown.video_url;
  const showingVideo = Boolean(videoSelected && videoUrl);
  const variant = shown.variants?.find(option => option.id === variantId);
  const selected = variant ? { ...shown, ...variant, variant_parent_id: shown.id } : shown;
  const inCart = cart.find(item => item.product.id === selected.id)?.quantity ?? 0;
  const imageUrl = productPhotoUrl(shown, photoPosition);
  const hasImage = Boolean(imageUrl && imageUrl !== failedImage);
  useEffect(() => { setDetailImageLoading(hasImage); }, [imageUrl, hasImage]);
  useEffect(() => {
    if (!apiUrl || photoCount < 2 || showingVideo) return;
    [photoPosition - 1, photoPosition + 1].filter(position => position >= 1 && position <= photoCount).forEach(position => {
      const nextUrl = productPhotoUrl(shown, position);
      if (nextUrl) void Image.prefetch(nextUrl).catch(() => false);
    });
  }, [photoCount, photoPosition, showingVideo, shown.id, shown.variant_parent_id]);
  const remaining = Math.max(0, selected.stock - inCart);
  const selectedQuantity = Math.min(quantity, quantityOpen === 'buy' ? selected.stock : remaining);
  const canBuy = !!product && selected.stock > 0;
  const canAdd = cartReady && !!product && selectedQuantity > 0;
  const reviewCount = reviews?.length ?? Number(shown.reviews ?? 0);
  const reviewAverage = reviews?.length
    ? reviews.reduce((sum, item) => sum + Number(item.rating), 0) / reviews.length
    : Number(shown.rating ?? 0);
  const related = catalog.filter(item => item.id !== shown.id && (item.stock > 0 || !!item.has_available_variants)
    && Boolean(shown.category_id ? item.category_id === shown.category_id : shown.category_slug && item.category_slug === shown.category_slug)).slice(0, 6);
  const compareCandidates = [shown, ...related];
  const compareProducts = compareCandidates.filter(item => compareIds.includes(item.id));
  const openCompare = () => { setCompareIds([shown.id]); setCompareOpen(true); };
  const filteredReviews = reviews?.filter(item => ratingFilter === null || Number(item.rating) === ratingFilter);
  const openReviews = () => { setRatingFilter(null); setReviewsOpen(true); };
  const details = [
    ['Xuất xứ', shown.origin],
    ['Vùng trồng', shown.region && shown.region !== shown.origin ? shown.region : undefined],
    ['Ngày thu hoạch', shown.harvest_date?.slice(0, 10)],
    ['Bảo quản', shown.storage_condition],
    ['Mã truy xuất', shown.traceability_code],
    ['Chứng nhận do người bán khai báo', shown.certification?.trim()],
  ].filter(([, value]) => Boolean(value));

  async function reportProduct(reason: string) {
    if (!token || reporting) return;
    setReporting(true);
    try {
      await request(`/products/${shown.id}/reports`, { reason }, token, 'POST');
      Alert.alert('Đã nhận báo cáo', 'Đội ngũ AgriSmart sẽ xem lại thông tin sản phẩm này.');
    } catch (reasonError) {
      Alert.alert('Chưa gửi được báo cáo', reasonError instanceof Error ? reasonError.message : 'Vui lòng thử lại.');
    } finally {
      setReporting(false);
    }
  }

  function startProductReport() {
    if (!token) {
      Alert.alert('Đăng nhập để báo cáo', 'Hãy đăng nhập để gửi thông tin cần kiểm tra.', [
        { text: 'Để sau', style: 'cancel' }, { text: 'Đăng nhập', onPress: onReportLogin },
      ]);
      return;
    }
    const reasons = ['Sai nguồn gốc', 'Chứng nhận không chính xác', 'Giá hoặc quy cách sai', 'Ảnh không đúng sản phẩm', 'Thông tin khác'];
    Alert.alert('Báo cáo thông tin', 'Chọn nội dung bạn muốn AgriSmart kiểm tra.', [
      { text: 'Để sau', style: 'cancel' }, ...reasons.map(reason => ({ text: reason, onPress: () => void reportProduct(reason) })),
    ]);
  }

  async function shareProduct() {
    setShareError('');
    try {
      await Share.share({
        message: [shown.name, `${price.format(Number(shown.price))} / ${shown.unit}`, shown.origin].filter(Boolean).join(' · '),
      });
    } catch {
      setShareError('Không mở được menu chia sẻ.');
    }
  }

  return (
    <View style={styles.pageBody}>
      <ScrollView style={styles.pageBody} contentContainerStyle={styles.detailScroll}>
        <View style={styles.detailPhoto}
          onTouchStart={event => {
            const touch = event.nativeEvent.touches[0];
            photoSwipeStart.current = touch ? { x: touch.pageX, y: touch.pageY } : null;
          }}
          onTouchEnd={event => {
            const start = photoSwipeStart.current;
            const touch = event.nativeEvent.changedTouches[0];
            photoSwipeStart.current = null;
            if (!start || !touch || photoCount < 2 || showingVideo) return;
            const deltaX = touch.pageX - start.x;
            const deltaY = touch.pageY - start.y;
            if (Math.abs(deltaX) < 45 || Math.abs(deltaX) < Math.abs(deltaY) * 1.25) return;
            setPhotoPosition(current => Math.min(photoCount, Math.max(1, current + (deltaX < 0 ? 1 : -1))));
            setFailedImage(undefined);
          }}>
          {showingVideo && videoUrl ? <ProductVideo key={videoUrl} url={videoUrl} /> : <Image accessibilityLabel={hasImage ? `Ảnh ${shown.name}` : 'Ảnh minh họa mặc định'}
            style={hasImage ? styles.detailImage : styles.detailPlaceholder}
            source={hasImage ? { uri: imageUrl } : require('./assets/product-placeholder.png')}
            resizeMode={hasImage ? 'cover' : 'contain'} onLoadStart={() => setDetailImageLoading(true)}
            onLoadEnd={() => setDetailImageLoading(false)} onError={() => { setFailedImage(imageUrl); setDetailImageLoading(false); }} />}
          {!showingVideo && hasImage && detailImageLoading && <ActivityIndicator accessibilityLabel="Đang tải ảnh sản phẩm"
            color={agriTheme.color.primary} style={styles.detailImageLoading} />}
          <View style={styles.detailToolbar}>
            <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" style={styles.detailToolbarButton} onPress={onBack}>
              <Image accessible={false} style={styles.detailToolbarIcon} source={require('./assets/search-back.png')} />
            </Pressable>
            <View style={styles.detailToolbarActions}>
              <Pressable accessibilityRole="button" accessibilityLabel="Chia sẻ sản phẩm" style={styles.detailToolbarButton}
                onPress={() => void shareProduct()}>
                <Image accessible={false} style={styles.detailToolbarIcon} source={require('./assets/product-share.png')} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Giỏ hàng" style={styles.detailToolbarButton} onPress={onCart}>
                <Image accessible={false} style={styles.detailToolbarIcon} source={require('./assets/basket.png')} />
                {!!inCart && <Text style={styles.headerCount}>{inCart > 99 ? '99+' : inCart}</Text>}
              </Pressable>
            </View>
          </View>
          {!showingVideo && photoCount > 1 && <View pointerEvents="none" style={styles.detailPhotoCounter}>
            <Text style={styles.detailPhotoCounterText}>{photoPosition} / {photoCount}</Text>
          </View>}
        </View>
        {videoUrl && <View style={styles.productMediaTabs}>
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: !showingVideo }} onPress={() => setVideoSelected(false)}
            style={[styles.filterOption, !showingVideo && styles.filterOptionActive]}><Text style={styles.tabText}>Ảnh</Text></Pressable>
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: showingVideo }} onPress={() => setVideoSelected(true)}
            style={[styles.filterOption, showingVideo && styles.filterOptionActive]}><Text style={styles.tabText}>Video</Text></Pressable>
        </View>}
        {!showingVideo && photoCount > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.featuredRail, styles.detailSection]}>
            {Array.from({ length: photoCount }, (_, index) => index + 1).map(position => (
              <Pressable key={position} accessibilityRole="button" accessibilityLabel={`Xem ảnh ${position}`}
                accessibilityState={{ selected: photoPosition === position }} onPress={() => setPhotoPosition(position)}
                style={[styles.productThumb, photoPosition === position && styles.productThumbActive]}>
                <Image accessible={false} source={{ uri: productPhotoUrl(shown, position) }} style={styles.cartPhoto} />
              </Pressable>
            ))}
          </ScrollView>
        )}
        <View style={styles.detailSection}>
          {!!shown.category_name && <View style={styles.detailCategory}><Text style={styles.detailCategoryText}>{shown.category_name}</Text></View>}
          <Text accessibilityRole="header" style={styles.detailName}>{shown.name}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Xem đánh giá sản phẩm" style={styles.detailReviewSummary} onPress={openReviews}>
            <Image accessible={false} style={styles.inlineIcon} source={require('./assets/review-filled.png')} />
            <Text style={styles.detailReviewText}>{reviewCount > 0 ? `${reviewAverage.toFixed(1)} · ${reviewCount} đánh giá` : 'Chưa có đánh giá'}</Text>
          </Pressable>
          <View style={styles.detailPriceStrip}>
            <View style={styles.quantityRow}>
              <Text style={styles.detailPrice}>{price.format(Number(selected.price))}<Text style={styles.detailPriceUnit}> / {selected.unit}</Text></Text>
              <Text style={[styles.detailStock, !product ? styles.detailStockChecking : selected.stock > 0 ? styles.detailStockAvailable : styles.detailStockUnavailable]}>{!product
                ? error ? 'Chưa xác minh tồn kho' : 'Đang kiểm tra tồn kho…'
                : selected.stock > 0 ? `Còn ${selected.stock} ${selected.unit}` : 'Hết hàng'}</Text>
            </View>
          </View>
          <View style={styles.detailShipping}>
            <Image accessible={false} style={styles.detailShippingIcon} source={require('./assets/order-shipping.png')} />
            <Text style={styles.detailShippingText}>Giao tiêu chuẩn {price.format(STANDARD_SHIPPING_FEE)} · miễn phí từ {price.format(FREE_SHIPPING_THRESHOLD)}</Text>
          </View>
          {!!shown.variants?.length && <FilterOptions label="Quy cách"
            options={[{ id: 'base', label: `Quy cách gốc · ${shown.unit}` },
              ...shown.variants.map(option => ({ id: String(option.id), label: option.variant_label }))]}
            selected={[variant ? String(variant.id) : 'base']}
            onSelect={id => { setVariantId(id === 'base' ? null : Number(id)); setQuantity(1); setAdded(false); }} />}
          {!!shareError && <Text accessibilityRole="alert" style={styles.error}>{shareError}</Text>}
          {!product && !error && <View style={styles.catalogLoadingInline} accessibilityLiveRegion="polite">
            <ActivityIndicator color="#126447" />
            <Text style={styles.catalogFeedbackMessage}>Đang tải thông tin sản phẩm…</Text>
          </View>}
          {!!error && (
            <View style={styles.catalogFeedback}>
              <Text accessibilityRole="alert" style={styles.catalogFeedbackTitle}>Không cập nhật được sản phẩm</Text>
              <Text style={styles.catalogFeedbackMessage}>Kiểm tra mạng rồi thử lại. Tồn kho chưa được xác minh.</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Thử tải lại sản phẩm" style={styles.catalogRetry}
                onPress={() => { setError(''); setReload(value => value + 1); }}>
                <Text style={styles.link}>Thử lại</Text>
              </Pressable>
            </View>
          )}
        </View>
        <View style={styles.detailSection}>
          <View style={styles.sectionHeading}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Đánh giá và nhận xét</Text>
            {reviewCount > 0 && <Pressable accessibilityRole="button" onPress={openReviews}><Text style={styles.link}>Xem tất cả</Text></Pressable>}
          </View>
          {reviewCount > 0 && (
            <View style={styles.inlineAction}>
              <Image accessible={false} style={styles.inlineIcon} source={require('./assets/review-filled.png')} />
              <Text style={styles.tabText}>{reviewAverage.toFixed(1)}/5 · {reviewCount} đánh giá</Text>
            </View>
          )}
          {reviewError ? (
            <View style={styles.catalogFeedback}>
              <Text accessibilityRole="alert" style={styles.catalogFeedbackTitle}>Không tải được đánh giá</Text>
              <Text style={styles.catalogFeedbackMessage}>Các thông tin sản phẩm khác vẫn có thể xem. Hãy thử tải lại đánh giá.</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Thử tải lại đánh giá" style={styles.catalogRetry} onPress={retryReviews}>
                <Text style={styles.link}>Thử lại</Text>
              </Pressable>
            </View>
          ) : !reviews ? <View style={styles.catalogLoadingInline} accessibilityLiveRegion="polite">
            <ActivityIndicator color="#126447" />
            <Text style={styles.catalogFeedbackMessage}>Đang tải đánh giá…</Text>
          </View> : !reviews.length
            ? <Text style={styles.muted}>Sản phẩm chưa có đánh giá.</Text>
            : reviews.slice(0, 2).map(item => <ProductReviewRow key={item.id} review={item} />)}
        </View>
        <View style={styles.detailSection}>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: saved }} disabled={!savedReady} onPress={onSave}>
            <Text style={styles.link}>{saved ? 'Bỏ lưu sản phẩm' : 'Lưu sản phẩm yêu thích'}</Text>
          </Pressable>
        </View>
        {!!(shown.farmer_name || shown.seller_id) && (
          <View style={[styles.detailSection, styles.productSeller]}>
            <View style={styles.avatar}>
              <Image accessible={false} style={styles.bottomIcon} source={require('./assets/produce.png')} />
            </View>
            <View style={styles.profileInfo}>
              <Text style={styles.muted}>Gian hàng / Người sản xuất</Text>
              <Text accessibilityRole="header" style={styles.productName}>{shown.farmer_name || 'Gian hàng AgriSmart'}</Text>
            </View>
            {!!shown.seller_id && <Pressable accessibilityRole="button" style={styles.filterToggle} onPress={() => onStore(shown)}>
              <Text style={styles.tabText}>Xem shop</Text>
            </Pressable>}
            {!!shown.seller_id && <Pressable accessibilityRole="button" style={styles.filterToggle} onPress={() => onChat(shown.id)}>
              <Text style={styles.tabText}>Nhắn tin</Text>
            </Pressable>}
          </View>
        )}
        <View style={styles.detailSection}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Nguồn thông tin</Text>
          {!!shown.certification?.trim() && <Text style={styles.muted}>Chứng nhận sản phẩm: {shown.certification} · do người bán khai báo.</Text>}
          {shown.food_safety_status === 'verified'
            ? <Text style={styles.cartFreeShipping}>Gian hàng đã được xác minh chứng chỉ an toàn thực phẩm.</Text>
            : <Text style={styles.muted}>Chứng chỉ an toàn thực phẩm của gian hàng chưa được xác minh.</Text>}
          {shown.product_food_safety_status === 'verified' && <Text style={styles.cartFreeShipping}>Minh chứng ATTP riêng của sản phẩm đã được xác minh.</Text>}
          {shown.product_food_safety_status === 'pending' && <Text style={styles.muted}>Minh chứng ATTP riêng của sản phẩm đang được xem xét.</Text>}
          <Text style={styles.muted}>Xuất xứ, vùng trồng, ngày thu hoạch và mô tả do người bán cung cấp.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Báo cáo thông tin sản phẩm sai"
            disabled={reporting} onPress={startProductReport}>
            <Text style={styles.link}>{reporting ? 'Đang gửi báo cáo…' : 'Báo cáo thông tin cần kiểm tra'}</Text>
          </Pressable>
        </View>
        {!!details.length && (
          <View style={styles.detailSection}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Thông tin sản phẩm</Text>
            {details.map(([label, value]) => (
              <View key={label} style={styles.detailFact}>
                <Text style={styles.muted}>{label}</Text>
                <Text style={styles.productName}>{value}</Text>
              </View>
            ))}
          </View>
        )}
        {!!shown.description && (
          <View style={styles.detailSection}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Mô tả sản phẩm</Text>
            <Text style={styles.aiBubbleText}>{shown.description}</Text>
          </View>
        )}
        {!!product && remaining > 0 && (
          <Pressable accessibilityRole="button" style={[styles.detailSection, styles.quantityRow]}
            onPress={() => { setQuantity(1); setQuantityOpen('add'); }}>
            <Text style={styles.productName}>Chọn số lượng</Text>
            <Image accessible={false} style={styles.inlineIcon} source={require('./assets/chevron-right.png')} />
          </Pressable>
        )}
        {!!related.length && (
          <View style={styles.detailSection}>
            <View style={styles.sectionHeading}><Text accessibilityRole="header" style={styles.sectionTitle}>Sản phẩm cùng danh mục</Text><Pressable accessibilityRole="button" onPress={openCompare}><Text style={styles.link}>So sánh</Text></Pressable></View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.featuredRail}>
              {related.map(item => <FeaturedProduct key={item.id} product={item} onPress={() => onOpenProduct(item)} />)}
            </ScrollView>
          </View>
        )}
      </ScrollView>
      {added && <Text accessibilityRole="alert" style={styles.detailAdded}>Đã thêm vào giỏ hàng</Text>}
      <View style={styles.detailFooter}>
        <Pressable accessibilityRole="button" accessibilityLabel={inCart ? `Giỏ hàng, ${inCart} sản phẩm` : 'Giỏ hàng'} style={styles.detailFooterCart} onPress={onCart}>
          <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/basket.png')} />
          {!!inCart && <Text style={styles.headerCount}>{inCart > 99 ? '99+' : inCart}</Text>}
        </Pressable>
        <Pressable accessibilityRole="button" disabled={!canAdd} style={[styles.detailCart, !canAdd && styles.disabledAction]}
          onPress={() => { setQuantity(1); setQuantityOpen('add'); }}>
          <Image accessible={false} style={styles.inlineIcon} source={require('./assets/plus.png')} />
          <Text style={styles.tabText}>{cartReady ? 'Thêm vào giỏ' : 'Đang tải giỏ…'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={!canBuy} style={[styles.detailAdd, !canBuy && styles.loginPrimaryDisabled]}
          onPress={() => { setQuantity(1); setQuantityOpen('buy'); }}>
          <Text style={canBuy ? styles.buttonText : styles.loginDisabledText}>
            {!product ? error ? 'Chưa khả dụng' : 'Đang tải…' : selected.stock > 0 ? 'Mua ngay' : 'Hết hàng'}
          </Text>
        </Pressable>
      </View>
      <Modal visible={reviewsOpen} transparent animationType="slide" onRequestClose={() => setReviewsOpen(false)}>
        <View style={styles.filterOverlay}>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng đánh giá" style={styles.filterBackdrop}
            onPress={() => setReviewsOpen(false)} />
          <View style={[styles.filterSheet, styles.detailReviewSheet]} accessibilityViewIsModal>
            <View style={styles.filterSheetHeader}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Đánh giá và nhận xét</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Đóng" style={styles.searchIconButton} onPress={() => setReviewsOpen(false)}>
                <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/close.png')} />
              </Pressable>
            </View>
            <FlatList data={filteredReviews ?? []} keyExtractor={item => String(item.id)}
              contentContainerStyle={styles.content}
              ListHeaderComponent={<View style={styles.listHeader}>
                <Text style={styles.tabText}>{reviewAverage.toFixed(1)}/5 · {reviewCount} đánh giá</Text>
                <FilterOptions label="Lọc theo số sao" options={[{ id: 'all', label: 'Tất cả' },
                  ...[5, 4, 3, 2, 1].map(score => ({ id: String(score), label: `${score} sao` }))]}
                  selected={[ratingFilter === null ? 'all' : String(ratingFilter)]}
                  onSelect={id => setRatingFilter(id === 'all' ? null : Number(id))} />
              </View>}
              ListEmptyComponent={reviewError ? <View>
                <Text accessibilityRole="alert" style={styles.error}>{reviewError}</Text>
                <Pressable accessibilityRole="button" onPress={retryReviews}><Text style={styles.link}>Thử lại</Text></Pressable>
              </View> : !reviews ? <ActivityIndicator color="#126447" /> : <Text style={styles.muted}>Chưa có đánh giá phù hợp.</Text>}
              renderItem={({ item }) => <ProductReviewRow review={item} />}
            />
          </View>
        </View>
      </Modal>
      <Modal visible={compareOpen} transparent animationType="slide" onRequestClose={() => setCompareOpen(false)}>
        <View style={styles.filterOverlay}>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng so sánh" style={styles.filterBackdrop} onPress={() => setCompareOpen(false)} />
          <View style={[styles.filterSheet, styles.detailReviewSheet]} accessibilityViewIsModal>
            <View style={styles.filterSheetHeader}>
              <View><Text accessibilityRole="header" style={styles.sectionTitle}>So sánh nông sản</Text><Text style={styles.tinyMuted}>Chọn tối đa 3 sản phẩm cùng danh mục</Text></View>
              <Pressable accessibilityRole="button" accessibilityLabel="Đóng" style={styles.searchIconButton} onPress={() => setCompareOpen(false)}><Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/close.png')} /></Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.content}>
              <View style={styles.compareChoices}>{compareCandidates.map(item => {
                const checked = compareIds.includes(item.id);
                const disabled = !checked && compareIds.length >= 3;
                return <Pressable key={item.id} accessibilityRole="checkbox" accessibilityState={{ checked, disabled }} disabled={disabled} style={[styles.filterOption, checked && styles.filterOptionActive, disabled && styles.disabledAction]} onPress={() => setCompareIds(current => checked ? current.filter(id => id !== item.id) : [...current, item.id])}>
                  <Text style={styles.tabText}>{checked ? '✓ ' : '○ '}{item.name}</Text>
                </Pressable>;
              })}</View>
              {compareProducts.length > 1 && new Set(compareProducts.map(item => item.unit)).size > 1 && <Text style={styles.compareWarning}>Đơn vị bán khác nhau; không thể kết luận sản phẩm nào có giá thấp hơn.</Text>}
              {compareProducts.length === 0 && <Text style={styles.muted}>Chọn ít nhất một sản phẩm để xem thông tin đối chiếu.</Text>}
              <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.compareColumns}>
                {compareProducts.map(item => <View key={item.id} style={styles.compareProductColumn}>
                  <CartItemPhoto product={item} size={74} />
                  <Text style={styles.productName} numberOfLines={3}>{item.name}</Text>
                  <Text style={styles.compareFactLabel}>Giá</Text><Text style={styles.price}>{price.format(Number(item.price))} / {item.unit}</Text>
                  <Text style={styles.compareFactLabel}>Xuất xứ</Text><Text style={styles.tabText}>{item.origin || 'Chưa khai báo'}</Text>
                  <Text style={styles.compareFactLabel}>Chứng nhận</Text><Text style={styles.tabText}>{item.certification || 'Chưa khai báo'}</Text>
                  <Text style={styles.compareFactLabel}>Tồn kho</Text><Text style={styles.tabText}>{item.stock} {item.unit}</Text>
                  <Text style={styles.compareFactLabel}>Đánh giá</Text><Text style={styles.tabText}>{Number(item.reviews) ? `${Number(item.rating).toFixed(1)}/5 · ${item.reviews} lượt` : 'Chưa có đánh giá'}</Text>
                </View>)}
              </ScrollView>
              <Text style={styles.tinyMuted}>Thông tin nguồn gốc và chứng nhận do người bán khai báo; hãy xem trang chi tiết để kiểm tra thông tin xác minh.</Text>
            </ScrollView>
          </View>
        </View>
      </Modal>
      <Modal visible={quantityOpen !== null} transparent animationType="slide" onRequestClose={() => setQuantityOpen(null)}>
        <View style={styles.filterOverlay}>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng bảng số lượng"
            style={styles.filterBackdrop} onPress={() => setQuantityOpen(null)} />
          <View style={styles.filterSheet} accessibilityViewIsModal>
            <View style={styles.filterSheetHeader}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{quantityOpen === 'buy' ? 'Mua ngay' : 'Thêm vào giỏ hàng'}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Đóng" style={styles.searchIconButton} onPress={() => setQuantityOpen(null)}>
                <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/close.png')} />
              </Pressable>
            </View>
            <View style={styles.filters}>
              <View style={styles.detailSelection}>
                <CartItemPhoto product={selected} />
                <View style={styles.profileInfo}>
                  <Text style={styles.productName} numberOfLines={2}>{selected.name}</Text>
                  <Text style={styles.price}>{price.format(Number(selected.price))} / {selected.unit}</Text>
                  <Text style={styles.muted}>Còn {quantityOpen === 'buy' ? selected.stock : remaining} {selected.unit}</Text>
                </View>
              </View>
              <View style={styles.quantityRow}>
                <Text style={styles.productName}>Số lượng</Text>
                {selectedQuantity > 0 && <QuantityControls quantity={selectedQuantity} max={quantityOpen === 'buy' ? selected.stock : remaining} onChange={setQuantity} />}
              </View>
            </View>
            <View style={styles.filterSheetFooter}>
              <Pressable accessibilityRole="button" disabled={!product || !selectedQuantity} style={[styles.button, styles.filterResults, (!product || !selectedQuantity) && styles.disabledAction]}
                onPress={() => {
                  if (!product || !selectedQuantity) return;
                  if (quantityOpen === 'buy') {
                    setQuantityOpen(null);
                    onBuy(selected, selectedQuantity);
                    return;
                  }
                  onAdd(selected, inCart + selectedQuantity);
                  setAdded(true);
                  setQuantityOpen(null);
                }}>
                <Text style={styles.buttonText}>Xác nhận · {price.format(Number(selected.price) * selectedQuantity)}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function ProductReviewRow({ review }: { review: PublicProductReview }) {
  const rating = Number(review.rating);
  return (
    <View style={styles.productReviewRow}>
      <View style={styles.sectionHeading}>
        <View style={styles.inlineAction}><Text style={[styles.productName, styles.profileInfo]}>{review.customer_name || 'Người mua AgriSmart'}</Text>{!!review.verified_purchase && <Text style={styles.verifiedPurchaseTag}>Đã mua</Text>}</View>
        <Text style={styles.muted}>{new Date(review.created_at).toLocaleDateString('vi-VN')}</Text>
      </View>
      <View accessible accessibilityLabel={`${rating} trên 5 sao`} style={styles.inlineAction}>
        {[1, 2, 3, 4, 5].map(score => (
          <Image key={score} accessible={false} style={styles.inlineIcon}
            source={score <= rating ? require('./assets/review-filled.png') : require('./assets/order-review.png')} />
        ))}
      </View>
      {!!review.comment?.trim() && <Text style={styles.aiBubbleText}>{review.comment}</Text>}
      {!!review.has_image && apiUrl && (
        <Image accessibilityLabel="Ảnh nhận xét" style={styles.reviewImage} resizeMode="cover"
          source={{ uri: `${apiUrl}/products/${review.product_id}/reviews/${review.id}/image` }} />
      )}
    </View>
  );
}

function QuantityControls({ quantity, max, onChange }: {
  quantity: number; max: number; onChange: (value: number) => void;
}) {
  return (
    <View style={styles.quantityControls}>
      <Pressable accessibilityRole="button" accessibilityLabel="Giảm số lượng" disabled={quantity <= 1}
        style={[styles.quantityButton, quantity <= 1 && styles.disabledAction]} onPress={() => onChange(quantity - 1)}>
        <Image accessible={false} style={styles.inlineIcon} source={require('./assets/minus.png')} />
      </Pressable>
      <Text style={styles.productName}>{quantity}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Tăng số lượng" disabled={quantity >= max}
        style={[styles.quantityButton, quantity >= max && styles.disabledAction]} onPress={() => onChange(quantity + 1)}>
        <Image accessible={false} style={styles.inlineIcon} source={require('./assets/plus.png')} />
      </Pressable>
    </View>
  );
}

function MobileSectionHeader({ title, onBack, icon, iconLabel, onIconPress, disabled = false }: {
  title: string; onBack?: () => void; icon?: number; iconLabel?: string; onIconPress?: () => void; disabled?: boolean;
}) {
  return (
    <View style={styles.mobileSectionHeader}>
      {onBack ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" style={styles.searchIconButton}
          disabled={disabled} onPress={onBack}>
          <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/search-back.png')} />
        </Pressable>
      ) : <View style={styles.loginHeaderSpacer} />}
      <Text accessibilityRole="header" style={styles.loginHeading}>{title}</Text>
      {icon && onIconPress ? (
        <Pressable accessibilityRole="button" accessibilityLabel={iconLabel} style={styles.searchIconButton} onPress={onIconPress}>
          <Image accessible={false} style={styles.headerShortcutIcon} source={icon} />
        </Pressable>
      ) : icon ? <View style={styles.searchIconButton}><Image accessible={false} style={styles.headerShortcutIcon} source={icon} /></View>
        : <View style={styles.loginHeaderSpacer} />}
    </View>
  );
}

function BuyerCartPage({ items, ready, onQuantity, onProduct, onShop, onCheckout }: {
  ready: boolean;
  items: CartItem[]; onQuantity: (product: Product, quantity: number) => void; onProduct: (product: Product) => void;
  onShop: () => void; onCheckout: (items: CartItem[]) => void;
}) {
  const [excludedIds, setExcludedIds] = useState<number[]>([]);
  const selected = items.filter(item => !excludedIds.includes(item.product.id));
  const subtotal = selected.reduce((total, { product, quantity }) => total + Number(product.price) * quantity, 0);
  const itemCount = selected.reduce((sum, item) => sum + item.quantity, 0);
  const shippingFee = selected.length && subtotal < FREE_SHIPPING_THRESHOLD ? STANDARD_SHIPPING_FEE : 0;
  const allSelected = items.length > 0 && selected.length === items.length;

  return (
    <View style={styles.pageBody}>
      <MobileSectionHeader title="Giỏ hàng" onBack={onShop} icon={require('./assets/basket.png')} />
      <FlatList style={styles.pageBody} data={items} keyExtractor={({ product }) => String(product.id)}
        contentContainerStyle={styles.content}
        ListHeaderComponent={items.length ? <View style={styles.cartListHeader}>
          <View style={styles.profileInfo}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Giỏ hàng của bạn</Text>
            <Text style={styles.muted}>Bạn có {items.reduce((sum, item) => sum + item.quantity, 0)} sản phẩm trong giỏ</Text>
          </View>
          <Pressable accessibilityRole="checkbox" accessibilityLabel="Chọn tất cả sản phẩm"
            accessibilityState={{ checked: allSelected }} style={styles.cartSelectAll}
            onPress={() => setExcludedIds(allSelected ? items.map(item => item.product.id) : [])}>
            <Text style={styles.link}>{allSelected ? 'Bỏ chọn' : 'Chọn tất cả'}</Text>
          </Pressable>
        </View> : undefined}
        ListEmptyComponent={!ready ? (
          <View style={styles.catalogFeedback} accessibilityLiveRegion="polite">
            <ActivityIndicator color="#126447" />
            <Text style={styles.catalogFeedbackMessage}>Đang khôi phục giỏ hàng…</Text>
          </View>
        ) : (
          <View style={[styles.card, styles.emptyOrders]}>
            <Image accessible={false} style={styles.cartEmptyIcon} source={require('./assets/basket.png')} />
            <Text style={styles.productName}>Giỏ hàng chưa có sản phẩm</Text>
            <Pressable accessibilityRole="button" onPress={onShop} style={styles.button}>
              <Text style={styles.buttonText}>Tiếp tục mua sắm</Text>
            </Pressable>
          </View>
        )}
        renderItem={({ item: { product, quantity } }) => (
          <View style={[styles.card, styles.cartItem]}>
            <Pressable accessibilityRole="checkbox" accessibilityLabel={`Chọn ${product.name}`}
              accessibilityState={{ checked: !excludedIds.includes(product.id) }} style={styles.cartSelectHit}
              onPress={() => setExcludedIds(current => current.includes(product.id)
                ? current.filter(id => id !== product.id) : [...current, product.id])}>
              <View style={[styles.cartSelectBox, !excludedIds.includes(product.id) && styles.cartSelectBoxActive]}>
                {!excludedIds.includes(product.id) && <Text style={styles.cartSelectCheck}>✓</Text>}
              </View>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Xem ${product.name}`} onPress={() => onProduct(product)}>
              <CartItemPhoto product={product} />
            </Pressable>
            <View style={styles.cartItemInfo}>
              <View style={styles.sectionHeading}>
                <Text style={[styles.productName, styles.cartItemName]} numberOfLines={2}>{product.name}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Xóa ${product.name}`} style={styles.searchIconButton}
                  onPress={() => onQuantity(product, 0)}>
                  <Image accessible={false} style={styles.inlineIcon} source={require('./assets/search-clear.png')} />
                </Pressable>
              </View>
              {!!product.farmer_name && <Text style={styles.muted} numberOfLines={1}>{product.farmer_name}</Text>}
              {!!product.certification?.trim() && <Text style={styles.cartDisclosure} numberOfLines={1}>✓ {product.certification} · Người bán khai báo</Text>}
              <Text style={styles.muted}>{price.format(Number(product.price))} / {product.unit}</Text>
              <View style={styles.quantityRow}>
                <View style={styles.cartQuantityGroup}>
                  <QuantityControls quantity={quantity} max={product.stock} onChange={value => onQuantity(product, value)} />
                  <Text style={[styles.cartStock, product.stock > 0 ? styles.cartStockAvailable : styles.cartStockUnavailable]} numberOfLines={1}>
                    {product.stock > 0 ? `Còn ${product.stock} ${product.unit}` : 'Hết hàng'}
                  </Text>
                </View>
                <Text style={styles.price}>{price.format(Number(product.price) * quantity)}</Text>
              </View>
            </View>
          </View>
        )}
      />
      {items.length > 0 && (
        <View style={styles.cartSummary}>
          {selected.length > 0 ? (
            <View style={styles.shippingProgress} accessibilityLiveRegion="polite">
              <Text style={styles.shippingProgressText}>{subtotal >= FREE_SHIPPING_THRESHOLD
                ? 'Đơn hàng đã đủ điều kiện miễn phí vận chuyển.'
                : `Mua thêm ${price.format(FREE_SHIPPING_THRESHOLD - subtotal)} để được miễn phí vận chuyển.`}</Text>
              <View accessibilityRole="progressbar" accessibilityLabel="Tiến độ miễn phí vận chuyển"
                accessibilityValue={{ min: 0, max: FREE_SHIPPING_THRESHOLD, now: Math.min(subtotal, FREE_SHIPPING_THRESHOLD) }}
                style={styles.shippingProgressTrack}>
                <View style={[styles.shippingProgressFill, { width: `${Math.min(subtotal / FREE_SHIPPING_THRESHOLD, 1) * 100}%` }]} />
              </View>
            </View>
          ) : <Text style={styles.muted}>Chọn sản phẩm để xem phí vận chuyển dự kiến.</Text>}
          <View style={styles.cartPriceRows}>
            <View style={styles.sectionHeading}>
              <Text style={styles.muted}>Tạm tính ({itemCount} sản phẩm)</Text>
              <Text style={styles.tabText}>{price.format(subtotal)}</Text>
            </View>
            <View style={styles.sectionHeading}>
              <Text style={styles.muted}>Phí vận chuyển</Text>
              <Text style={shippingFee ? styles.tabText : styles.cartFreeShipping}>{shippingFee ? price.format(shippingFee) : 'Miễn phí'}</Text>
            </View>
            <View style={[styles.sectionHeading, styles.cartTotalRow]}>
              <Text style={styles.productName}>Tổng cộng</Text>
              <Text style={styles.detailPrice}>{price.format(subtotal + shippingFee)}</Text>
            </View>
          </View>
          <Pressable accessibilityRole="button" disabled={!ready || !selected.length} style={[styles.button, (!ready || !selected.length) && styles.disabledAction]}
            onPress={() => onCheckout(selected)}><Text style={styles.buttonText}>Tiến hành thanh toán</Text></Pressable>
        </View>
      )}
    </View>
  );
}

function CartItemPhoto({ product, size = 67 }: { product: Product; size?: number }) {
  const url = productPhotoUrl(product);
  const [failed, setFailed] = useState<string>();
  const showImage = Boolean(url && failed !== url);

  return <Image accessible={false} style={[styles.cartPhoto, size !== 67 && { width: size, height: size }]}
    source={showImage ? { uri: url } : require('./assets/product-placeholder.png')}
    resizeMode={showImage ? 'cover' : 'contain'} onError={() => setFailed(url)} />;
}

type SettingsSection = 'account' | 'chat' | 'order' | 'notifications' | 'privacy' | 'help' | 'about';

function BuyerSettings({ preferences, onChange, onBack, onProfile, onSecurity, onAddresses, onChat,
  onOrders, onNotifications, onAi, onClearSearch, onClearScan, onLogout, pushEnabled, pushBusy, onPush, onVerifyPhone }: {
  onVerifyPhone: () => void;
  pushEnabled: boolean; pushBusy: boolean; onPush: () => void;
  preferences: BuyerPreferences; onChange: (update: Partial<BuyerPreferences>) => void;
  onBack: () => void; onProfile: () => void; onSecurity: () => void; onAddresses: () => void;
  onChat: () => void; onOrders: () => void; onNotifications: () => void; onAi: () => void;
  onClearSearch: () => void; onClearScan: () => Promise<void>; onLogout?: () => void;
}) {
  const [section, setSection] = useState<SettingsSection | null>(null);
  const [bankAvailable, setBankAvailable] = useState(false);
  const [feedback, setFeedback] = useState('');
  const titles: Record<SettingsSection, string> = {
    account: 'Tài khoản & Bảo mật', chat: 'Cài đặt Chat', order: 'Cài đặt đơn hàng',
    notifications: 'Cài đặt thông báo', privacy: 'Cài đặt riêng tư', help: 'Trung tâm hỗ trợ', about: 'Giới thiệu',
  };

  useEffect(() => {
    if (section !== 'order') return;
    let active = true;
    request<BankDetails>('/payments/bank-config').then(bank => { if (active) setBankAvailable(bank.configured); }).catch(() => {});
    return () => { active = false; };
  }, [section]);

  function back() {
    setFeedback('');
    if (section) setSection(null);
    else onBack();
  }

  function clearHistory(kind: 'search' | 'scan') {
    const label = kind === 'search' ? 'lịch sử tìm kiếm và sản phẩm đã xem' : 'lịch sử quét QR';
    Alert.alert('Xóa lịch sử?', `Xóa ${label} trên thiết bị này?`, [
      { text: 'Quay lại', style: 'cancel' },
      { text: 'Xóa', style: 'destructive', onPress: () => {
        if (kind === 'search') {
          onClearSearch();
          setFeedback('Đã xóa lịch sử tìm kiếm và sản phẩm đã xem.');
        } else {
          void onClearScan().then(() => setFeedback('Đã xóa lịch sử quét QR.'))
            .catch(() => setFeedback('Chưa xóa được lịch sử quét. Hãy thử lại.'));
        }
      } },
    ]);
  }

  return (
    <View style={styles.pageBody}>
      <MobileSectionHeader title={section ? titles[section] : 'Thiết lập tài khoản'} onBack={back}
        icon={require('./assets/messages.png')} iconLabel="Tin nhắn" onIconPress={onChat} />
      <ScrollView style={styles.pageBody} contentContainerStyle={styles.settingsContent}>
        {!section ? (
          <>
            <Text accessibilityRole="header" style={styles.settingsGroup}>Tài khoản của tôi</Text>
            <SettingsRow label="Tài khoản & Bảo mật" onPress={() => setSection('account')} />
            <SettingsRow label="Địa chỉ nhận hàng" onPress={onAddresses} />
            <Text accessibilityRole="header" style={styles.settingsGroup}>Cài đặt</Text>
            <SettingsRow label="Cài đặt Chat" onPress={() => setSection('chat')} />
            <SettingsRow label="Cài đặt đơn hàng" onPress={() => setSection('order')} />
            <SettingsRow label="Cài đặt thông báo" onPress={() => setSection('notifications')} />
            <SettingsRow label="Cài đặt riêng tư" onPress={() => setSection('privacy')} />
            <View style={styles.settingsRow}>
              <View style={styles.profileInfo}><Text style={styles.productName}>Ngôn ngữ</Text><Text style={styles.muted}>Tiếng Việt</Text></View>
            </View>
            <Text accessibilityRole="header" style={styles.settingsGroup}>Hỗ trợ</Text>
            <SettingsRow label="Trung tâm hỗ trợ" onPress={() => setSection('help')} />
            <SettingsRow label="Giới thiệu" onPress={() => setSection('about')} />
            {!!onLogout && <SettingsRow label="Đăng xuất" onPress={() => Alert.alert('Đăng xuất?', 'Bạn có thể đăng nhập lại bất cứ lúc nào.', [
              { text: 'Quay lại', style: 'cancel' }, { text: 'Đăng xuất', onPress: onLogout },
            ])} />}
          </>
        ) : section === 'account' ? (
          <>
            <SettingsRow label="Chỉnh sửa hồ sơ" onPress={onProfile} />
            <SettingsRow label="Đổi mật khẩu" onPress={onSecurity} />
            <SettingsRow label="Xác minh số điện thoại" onPress={onVerifyPhone} />
          </>
        ) : section === 'chat' ? (
          <>
            <SettingsSwitch label="Tự động tải tin nhắn mới" value={preferences.autoRefreshChat}
              onChange={value => onChange({ autoRefreshChat: value })} />
            <SettingsRow label="Mở Tin nhắn" onPress={onChat} />
          </>
        ) : section === 'order' ? (
          <>
            <Text accessibilityRole="header" style={styles.settingsGroup}>Thanh toán ưu tiên</Text>
            <View style={styles.settingsRow}>
              <FilterOptions label="Dùng khi mở trang thanh toán" options={[
                { id: 'cod' as const, label: 'Khi nhận hàng' },
                ...(bankAvailable ? [{ id: 'banking' as const, label: 'Chuyển khoản ngân hàng' }] : []),
              ]} selected={[bankAvailable ? preferences.preferredPayment : 'cod']} onSelect={value => onChange({ preferredPayment: value })} />
            </View>
            <SettingsRow label="Quản lý địa chỉ nhận hàng" onPress={onAddresses} />
            <SettingsRow label="Xem đơn mua" onPress={onOrders} />
          </>
        ) : section === 'notifications' ? (
          <>
            <SettingsSwitch label="Hiện số chưa đọc trên biểu tượng chuông" value={preferences.notificationBadges}
              onChange={value => onChange({ notificationBadges: value })} />
            <SettingsRow label={pushBusy ? 'Đang cập nhật thông báo đẩy…' : pushEnabled ? 'Tắt thông báo đẩy' : 'Bật thông báo đẩy'}
              description={pushEnabled ? 'Đang nhận cập nhật đơn trên thiết bị này.' : 'Nhận cập nhật đơn khi app đóng.'}
              onPress={onPush} />
            <SettingsRow label="Mở Thông báo" onPress={onNotifications} />
          </>
        ) : section === 'privacy' ? (
          <>
            <SettingsSwitch label="Gợi ý theo hoạt động của tôi" value={preferences.personalizedSearch}
              onChange={value => onChange({ personalizedSearch: value })} />
            <SettingsRow label="Xóa lịch sử tìm kiếm và sản phẩm đã xem" onPress={() => clearHistory('search')} />
            <SettingsRow label="Xóa lịch sử quét QR" onPress={() => clearHistory('scan')} />
            {!!feedback && <Text accessibilityRole="alert" style={styles.settingsGroup}>{feedback}</Text>}
          </>
        ) : section === 'help' ? (
          <>
            <SettingsRow label="Hỏi AI AgriSmart" onPress={onAi} />
            <SettingsRow label="Hỗ trợ đơn hàng" description="Mở đơn mua, chọn đơn cần hỗ trợ rồi gửi yêu cầu." onPress={onOrders} />
          </>
        ) : (
          <View style={[styles.settingsRow, styles.settingsAbout]}>
            <Image accessible={false} style={styles.bottomIcon} source={require('./assets/produce.png')} />
            <View style={styles.profileInfo}>
              <Text style={styles.productName}>AgriSmart Người mua</Text>
              <Text style={styles.muted}>Mua nông sản và tra cứu nguồn gốc do gian hàng cung cấp.</Text>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function SettingsRow({ label, description, onPress }: { label: string; description?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" style={styles.settingsRow} onPress={onPress}>
      <View style={styles.profileInfo}>
        <Text style={styles.productName}>{label}</Text>
        {!!description && <Text style={styles.muted}>{description}</Text>}
      </View>
      <Image accessible={false} style={styles.inlineIcon} source={require('./assets/chevron-right.png')} />
    </Pressable>
  );
}

function SettingsSwitch({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={styles.settingsRow}>
      <Text style={[styles.productName, styles.profileInfo]}>{label}</Text>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange}
        trackColor={{ false: '#cfd9d1', true: '#268055' }} />
    </View>
  );
}

function BuyerAddressBook({ token, onBack }: { token: string; onBack: () => void }) {
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [draft, setDraft] = useState<AddressDraft | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const operation = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    request<SavedAddress[]>('/addresses', undefined, token).then(items => { if (active) setAddresses(items); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Không tải được địa chỉ.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload, token]);

  function edit(address?: SavedAddress) {
    setError('');
    setEditingId(address?.id ?? null);
    setDraft(address ? { ...address, district: address.district ?? '' } : { ...emptyAddress });
  }

  async function save() {
    if (!draft || operation.current) return;
    const area = currentVietnamArea(draft);
    if (!area) { setError(addressAreaError); return; }
    operation.current = true;
    setSaving(true);
    setError('');
    try {
      const item = await request<SavedAddress>(editingId ? `/addresses/${editingId}` : '/addresses',
        { ...draft, ...area }, token, editingId ? 'PATCH' : 'POST');
      setAddresses(current => editingId ? current.map(address => address.id === editingId ? item : address) : [item, ...current]);
      setDraft(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không lưu được địa chỉ.');
    } finally {
      operation.current = false;
      setSaving(false);
    }
  }

  async function remove(id: number) {
    if (operation.current) return;
    operation.current = true;
    setSaving(true);
    setError('');
    try {
      await request(`/addresses/${id}`, undefined, token, 'DELETE');
      setAddresses(current => current.filter(address => address.id !== id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không xóa được địa chỉ.');
    } finally {
      operation.current = false;
      setSaving(false);
    }
  }

  return (
    <View style={styles.pageBody}>
      <MobileSectionHeader title={draft ? editingId ? 'Sửa địa chỉ' : 'Thêm địa chỉ' : 'Địa chỉ nhận hàng'}
        disabled={saving} onBack={() => { if (draft) { setDraft(null); setError(''); } else onBack(); }} />
        <ScrollView style={styles.pageBody} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {draft ? (
          <View style={styles.card}>
            {addressFields.map(({ key, label, maxLength }) => (
              <View key={key} style={styles.filterGroup}>
                <Text style={styles.muted}>{label}</Text>
                <TextInput accessibilityLabel={label} style={styles.input} value={draft[key]} editable={!saving}
                  keyboardType={key === 'phone' ? 'phone-pad' : 'default'} maxLength={key === 'address' ? 500 : maxLength}
                  onChangeText={value => setDraft({ ...draft, [key]: value })} />
              </View>
            ))}
            <VietnamAddressFields value={draft} disabled={saving} onChange={area => {
              setError('');
              setDraft({ ...draft, ...area });
            }} />
            <Pressable accessibilityRole="button" disabled={saving} style={styles.button} onPress={() => void save()}>
              <Text style={styles.buttonText}>{saving ? 'Đang lưu…' : 'Lưu địa chỉ'}</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <Pressable accessibilityRole="button" disabled={loading || saving} style={styles.button} onPress={() => edit()}>
              <Text style={styles.buttonText}>Thêm địa chỉ</Text>
            </Pressable>
            {loading ? <ActivityIndicator color="#126447" /> : !addresses.length && !error
              ? <Text style={styles.muted}>Bạn chưa lưu địa chỉ nào.</Text> : addresses.map(address => (
                <View key={address.id} style={styles.card}>
                  <Text style={styles.productName}>{address.label}</Text>
                  <Text style={styles.muted}>{address.name} · {address.phone}</Text>
                  <Text style={styles.muted}>{[address.address, address.ward, address.district, address.province].filter(Boolean).join(', ')}</Text>
                  <View style={styles.quantityRow}>
                    <Pressable accessibilityRole="button" disabled={saving} onPress={() => edit(address)}><Text style={styles.link}>Chỉnh sửa</Text></Pressable>
                    <Pressable accessibilityRole="button" disabled={saving} onPress={() => Alert.alert('Xóa địa chỉ?',
                      address.label, [{ text: 'Quay lại', style: 'cancel' },
                        { text: 'Xóa', style: 'destructive', onPress: () => void remove(address.id) }])}>
                      <Text style={styles.link}>Xóa</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
          </>
        )}
        {!!error && <FeedbackBanner tone="error" message={error} />}
        {!!error && !draft && <Pressable accessibilityRole="button" onPress={() => setReload(value => value + 1)}>
          <Text style={styles.link}>Tải lại địa chỉ</Text>
        </Pressable>}
      </ScrollView>
    </View>
  );
}

type BuyerPoints = {
  balance: number;
  policy: { earnPerVnd: number; pointValue: number; maxRedeemPercent: number };
  history: { id: string; order_id: number; entry_type: 'earned' | 'redeemed' | 'restored' | 'refund'; points: number; created_at: string }[];
};

function BuyerPointsPage({ token, onBack, onOrder }: { token: string; onBack: () => void; onOrder: (id: number) => void }) {
  const [data, setData] = useState<BuyerPoints | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    void request<BuyerPoints>('/buyer/points', undefined, token).then(result => {
      if (active) setData(result);
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : 'Không tải được điểm.');
    });
    return () => { active = false; };
  }, [token, reload]);

  return <View style={styles.pageBody}>
    <MobileSectionHeader title="Điểm AgriSmart" onBack={onBack} />
    <ScrollView contentContainerStyle={styles.content}>
      {!!error && <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Pressable accessibilityRole="button" onPress={() => setReload(value => value + 1)}><Text style={styles.link}>Thử lại</Text></Pressable>
      </View>}
      {!data && !error && <ActivityIndicator color="#14532d" />}
      {!!data && <>
        <View style={styles.card}>
          <Text style={styles.muted}>Điểm hiện có</Text>
          <Text style={styles.detailPrice}>{Number(data.balance).toLocaleString('vi-VN')} điểm</Text>
          <Text style={styles.muted}>Mỗi {price.format(data.policy.earnPerVnd)} tiền hàng đã thanh toán nhận 1 điểm khi đơn hoàn thành.</Text>
          <Text style={styles.muted}>1 điểm giảm {price.format(data.policy.pointValue)}, tối đa {data.policy.maxRedeemPercent}% tiền hàng sau mã giảm giá.</Text>
        </View>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Lịch sử điểm</Text>
        {!data.history.length && <Text style={styles.muted}>Bạn chưa có giao dịch điểm.</Text>}
        {data.history.map(entry => <Pressable key={entry.id} accessibilityRole="button" style={styles.card} onPress={() => onOrder(entry.order_id)}>
          <View style={styles.sectionHeading}>
            <Text style={styles.productName}>{{ earned: 'Tích điểm', redeemed: 'Dùng điểm', restored: 'Hoàn điểm', refund: 'Điều chỉnh do hoàn hàng' }[entry.entry_type]} · Đơn #{entry.order_id}</Text>
            <Text style={styles.price}>{entry.points > 0 ? '+' : ''}{entry.points} điểm</Text>
          </View>
          <Text style={styles.muted}>{new Date(entry.created_at).toLocaleString('vi-VN')}</Text>
        </Pressable>)}
      </>}
    </ScrollView>
  </View>;
}

type CheckoutVoucher = { code: string; discount_percent: number; seller_id?: number | null; seller_name?: string; discount_target?: 'items' | 'shipping' };

function BuyerCheckout({ draft, token, name, buyerId, preferredPayment, onBack, onCreated }: {
  draft: CheckoutDraft; token: string; name: string; buyerId: number; preferredPayment: PaymentMethod; onBack: () => void; onCreated: (id: number) => void;
}) {
  const [shipping, setShipping] = useState<ProfileDraft | null>(null);
  const [checkoutDraftReady, setCheckoutDraftReady] = useState(false);
  const restoredCheckoutDraft = useRef(false);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [bank, setBank] = useState<BankDetails | null>(null);
  const [points, setPoints] = useState<BuyerPoints | null>(null);
  const [usePoints, setUsePoints] = useState(false);
  const [chosenMethod, setMethod] = useState<PaymentMethod | null>(null);
  const method = chosenMethod ?? (bank?.configured && preferredPayment === 'banking' ? 'banking' : 'cod');
  const [promo, setPromo] = useState('');
  const restorePromo = useRef('');
  const [voucher, setVoucher] = useState<CheckoutVoucher | null>(null);
  const [shopVouchers, setShopVouchers] = useState<CheckoutVoucher[]>([]);
  useEffect(() => {
    let active = true;
    void request<CheckoutVoucher[]>('/promotions').then(rows => { if (active) setShopVouchers(rows); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const [savedCodes, setSavedCodes] = useState<string[]>([]);
  const [checkingPromo, setCheckingPromo] = useState(false);
  const [promoError, setPromoError] = useState('');
  const voucherStorageKey = `agrismart.vouchers.${buyerId}`;
  const checkoutDraftKey = `agrismart.checkout.${buyerId}`;

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(checkoutDraftKey).then(raw => {
      if (!active || !raw) return;
      try {
        const stored = JSON.parse(raw) as { signature?: string; shipping?: ProfileDraft; method?: PaymentMethod; promo?: string; usePoints?: boolean; savedAt?: number };
        if (stored.signature !== draft.signature || !stored.shipping || !Number.isFinite(stored.savedAt)
          || Date.now() - Number(stored.savedAt) > 30 * 24 * 60 * 60 * 1000) return;
        restoredCheckoutDraft.current = true;
        setShipping(stored.shipping);
        if (stored.method === 'cod' || stored.method === 'banking') setMethod(stored.method);
        if (typeof stored.promo === 'string') { setPromo(stored.promo); restorePromo.current = stored.promo; }
        setUsePoints(Boolean(stored.usePoints));
      } catch { /* An invalid or old local draft is ignored. */ }
    }).catch(() => {}).finally(() => { if (active) setCheckoutDraftReady(true); });
    return () => { active = false; };
  }, [checkoutDraftKey, draft.signature]);

  useEffect(() => {
    if (!checkoutDraftReady || !shipping) return;
    const timer = setTimeout(() => {
      const value = JSON.stringify({ signature: draft.signature, shipping, method, promo, usePoints, savedAt: Date.now() });
      if (value.length <= 500) void SecureStore.setItemAsync(checkoutDraftKey, value).catch(() => {});
    }, 450);
    return () => clearTimeout(timer);
  }, [checkoutDraftKey, checkoutDraftReady, draft.signature, method, promo, shipping, usePoints]);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(voucherStorageKey).then(raw => {
      if (!raw || !active) return;
      const codes: unknown = JSON.parse(raw);
      if (Array.isArray(codes)) setSavedCodes(codes.filter(code => typeof code === 'string'));
    }).catch(() => {});
    return () => { active = false; };
  }, [voucherStorageKey]);

  async function validateVoucher(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!code || checkingPromo) return;
    setPromo(code);
    setVoucher(null);
    setPromoError('');
    setCheckingPromo(true);
    try {
      const result = await request<CheckoutVoucher>(`/promotions/${encodeURIComponent(code)}`);
      if (result.seller_id != null && !draft.items.some(item => Number(item.product.seller_id) === Number(result.seller_id))) {
        throw new Error('Giỏ hàng không có mặt hàng của gian hàng phát hành mã.');
      }
      if (result.discount_target === 'shipping' && shippingFee <= 0) throw new Error('Đơn hàng đã được miễn phí vận chuyển.');
      setVoucher(result);
      const next = [result.code, ...savedCodes.filter(savedCode => savedCode !== result.code)].slice(0, 12);
      setSavedCodes(next);
      void AsyncStorage.setItem(voucherStorageKey, JSON.stringify(next)).catch(() => {});
    } catch (reason) {
      setPromoError(reason instanceof Error ? reason.message : 'Không kiểm tra được mã giảm giá.');
    } finally {
      setCheckingPromo(false);
    }
  }

  useEffect(() => {
    if (!checkoutDraftReady || !restorePromo.current) return;
    const code = restorePromo.current;
    restorePromo.current = '';
    void validateVoucher(code);
  }, [checkoutDraftReady]);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);
  const subtotal = draft.items.reduce((total, item) => total + Number(item.product.price) * item.quantity, 0);
  const shippingFee = subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
  const eligibleSubtotal = voucher?.seller_id == null ? subtotal : draft.items.reduce((total, item) =>
    Number(item.product.seller_id) === Number(voucher.seller_id) ? total + Number(item.product.price) * item.quantity : total, 0);
  const discountBase = voucher?.discount_target === 'shipping' ? shippingFee : eligibleSubtotal;
  const estimatedDiscount = voucher ? Math.min(discountBase, Math.round(discountBase * Number(voucher.discount_percent) / 100)) : 0;
  const netItems = Math.max(0, subtotal - (voucher?.discount_target === 'shipping' ? 0 : estimatedDiscount));
  const maxPoints = points ? Math.max(0, Math.min(points.balance, Math.floor(netItems * points.policy.maxRedeemPercent / 100 / points.policy.pointValue))) : 0;
  const pointsUsed = usePoints ? maxPoints : 0;
  const pointsDiscount = points ? pointsUsed * points.policy.pointValue : 0;
  const shippingVouchers = shippingFee > 0 ? shopVouchers.filter(item => item.discount_target === 'shipping') : [];
  const eligibleVouchers = shopVouchers.filter(voucher =>
    voucher.discount_target !== 'shipping' && draft.items.some(item => Number(item.product.seller_id) === Number(voucher.seller_id)));

  useEffect(() => {
    let active = true;
    void request<BuyerPoints>('/buyer/points', undefined, token).then(data => { if (active) setPoints(data); }).catch(() => {});
    request<CustomerProfile>('/auth/me', undefined, token).then(profile => {
      if (active) setShipping(current => restoredCheckoutDraft.current ? current : current ?? {
        name: profile.name ?? name, phone: profile.phone ?? '', address: profile.address ?? '',
        ward: profile.ward ?? '', district: profile.district ?? '', province: profile.province ?? '' });
    }).catch(() => {
      if (active) setShipping(current => restoredCheckoutDraft.current ? current : current ?? { name, phone: '', address: '', ward: '', district: '', province: '' });
    });
    request<SavedAddress[]>('/addresses', undefined, token).then(data => { if (active) setAddresses(data); }).catch(() => {});
    request<BankDetails>('/payments/bank-config').then(data => { if (active) setBank(data); }).catch(() => {});
    return () => { active = false; };
  }, [name, token]);

  async function placeOrder() {
    if (!shipping || submitting.current) return;
    setError('');
    if (pointsUsed && promo.trim() && !voucher) {
      setError('Hãy kiểm tra mã giảm giá trước khi dùng điểm.');
      return;
    }
    const { name: recipient, phone, address } = shipping;
    const area = currentVietnamArea(shipping);
    if (!area) { setError(addressAreaError); return; }
    if (recipient.trim().length < 2 || !/^[+\d][\d\s.-]{7,14}$/.test(phone.trim())
      || address.trim().length < 5) {
      setError('Hãy kiểm tra tên, số điện thoại và địa chỉ chi tiết.');
      return;
    }
    submitting.current = true;
    setSending(true);
    try {
      const order = await request<{ id: number }>('/orders/checkout', {
        shipping_name: recipient.trim(), shipping_phone: phone.trim(), shipping_street_address: address.trim(),
        shipping_address: [address.trim(), area.ward, area.province].join(', '),
        shipping_ward: area.ward, shipping_district: area.district, shipping_province: area.province,
        payment_method: method, promo_code: promo.trim() || null, points_used: pointsUsed,
        items: draft.items.map(item => ({ product_id: item.product.id, quantity: item.quantity })),
      }, token, 'POST', 20000, { 'Idempotency-Key': draft.key });
      await SecureStore.deleteItemAsync(checkoutDraftKey).catch(() => {});
      onCreated(order.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không đặt được đơn hàng.');
      void request<BuyerPoints>('/buyer/points', undefined, token).then(setPoints).catch(() => {});
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  return (
    <View style={styles.pageBody}>
      <MobileSectionHeader title="Thanh toán" onBack={onBack} disabled={sending} />
      <ScrollView style={styles.pageBody} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.muted}>Bản nháp địa chỉ và lựa chọn thanh toán được lưu an toàn trên thiết bị để bạn có thể tiếp tục nếu mất kết nối.</Text>
        {!shipping ? <ActivityIndicator color="#126447" /> : (
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>1. Địa chỉ nhận hàng</Text>
            {!!addresses.length && (
              <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={styles.featuredRail} showsHorizontalScrollIndicator={false}>
                {addresses.map(address => (
                  <Pressable key={address.id} accessibilityRole="button" disabled={sending}
                    accessibilityState={{ selected: shipping?.name === address.name && shipping?.phone === address.phone && shipping?.address === address.address }}
                    style={[styles.checkoutAddressChip, shipping?.name === address.name && shipping?.phone === address.phone && shipping?.address === address.address && styles.checkoutAddressChipActive]}
                    onPress={() => setShipping({
                      name: address.name, phone: address.phone, address: address.address,
                      ward: address.ward, district: address.district ?? '', province: address.province,
                    })}>
                    <Text style={styles.checkoutAddressChipText}>{address.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
            {contactFields.map(({ key, label, maxLength }) => (
              <View key={key} style={styles.filterGroup}>
                <Text style={styles.muted}>{key === 'name' ? 'Tên người nhận' : label}</Text>
                <TextInput accessibilityLabel={key === 'name' ? 'Tên người nhận' : label} style={styles.input}
                  maxLength={maxLength} autoComplete={key === 'phone' ? 'tel' : 'off'}
                  keyboardType={key === 'phone' ? 'phone-pad' : 'default'} editable={!sending} value={shipping[key]}
                  onChangeText={value => setShipping({ ...shipping, [key]: value })} />
              </View>
            ))}
            <VietnamAddressFields value={shipping} disabled={sending} onChange={area => {
              setError('');
              setShipping({ ...shipping, ...area });
            }} />
          </View>
        )}
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Sản phẩm đã chọn</Text>
          {draft.items.map(({ product, quantity }) => (
            <View key={product.id} style={styles.checkoutProductRow}>
              <CartItemPhoto product={product} size={52} />
              <View style={styles.profileInfo}>
                <Text style={styles.checkoutProductName} numberOfLines={2}>{product.name}</Text>
                <Text style={styles.muted}>SL: {quantity} · {price.format(Number(product.price))} / {product.unit}</Text>
              </View>
              <Text style={styles.checkoutProductPrice}>{price.format(Number(product.price) * quantity)}</Text>
            </View>
          ))}
        </View>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>2. Vận chuyển</Text>
          <View style={styles.sectionHeading}>
            <Text style={styles.muted}>Đơn vị giao hàng</Text>
            <Text style={styles.tabText}>GHN</Text>
          </View>
          <View style={styles.sectionHeading}>
            <Text style={styles.muted}>Phí giao dự kiến</Text>
            <Text style={shippingFee ? styles.price : styles.cartFreeShipping}>
              {shippingFee ? price.format(shippingFee) : 'Miễn phí'}
            </Text>
          </View>
          {!!shipping?.province && <Text style={styles.muted}>
            Giao đến {shipping.ward ? `${shipping.ward}, ` : ''}{shipping.province}. Mã vận đơn sẽ hiển thị sau khi đơn được bàn giao.
          </Text>}
        </View>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>3. Phương thức thanh toán</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Phương thức thanh toán" style={styles.checkoutPaymentOptions}>
            {[
              { id: 'cod' as const, title: 'Thanh toán tiền mặt (COD)', description: 'Trả tiền khi nhận hàng', icon: '💵' },
              ...(bank?.configured ? [{ id: 'banking' as const, title: 'Chuyển khoản ngân hàng', description: `Chuyển khoản đến ${bank.bank_name}`, icon: '🏦' }] : []),
            ].map(option => (
              <Pressable key={option.id} accessibilityRole="radio" accessibilityState={{ selected: method === option.id }} disabled={sending}
                style={[styles.checkoutPaymentOption, method === option.id && styles.checkoutPaymentOptionActive]} onPress={() => setMethod(option.id)}>
                <View style={[styles.checkoutRadio, method === option.id && styles.checkoutRadioActive]}>
                  {method === option.id && <View style={styles.checkoutRadioDot} />}
                </View>
                <Text style={styles.checkoutPaymentIcon}>{option.icon}</Text>
                <View style={styles.profileInfo}>
                  <Text style={styles.checkoutPaymentTitle}>{option.title}</Text>
                  <Text style={styles.muted}>{option.description}</Text>
                </View>
                {method === option.id && <Text style={styles.checkoutSelectedMark}>✓</Text>}
              </Pressable>
            ))}
          </View>
          {method === 'banking' && bank?.configured && <View style={styles.checkoutBankNote}>
            <Text style={styles.checkoutBankNoteTitle}>Thông tin chuyển khoản</Text>
            <Text style={styles.muted}>{bank.bank_name} · {bank.account_name} · {bank.account_no}</Text>
            <Text style={styles.muted}>Mã QR và nội dung riêng của đơn sẽ hiển thị sau khi đặt hàng.</Text>
          </View>}
          <Text style={styles.checkoutFieldLabel}>Mã giảm giá</Text>
          <TextInput accessibilityLabel="Mã giảm giá" placeholder="Mã giảm giá (nếu có)" value={promo} editable={!sending && !checkingPromo}
            style={styles.input} maxLength={40} autoCapitalize="characters" onChangeText={value => {
              setPromo(value); setVoucher(null); setPromoError('');
            }} />
          <Pressable accessibilityRole="button" disabled={!promo.trim() || sending || checkingPromo}
            style={styles.filterToggle} onPress={() => void validateVoucher(promo)}>
            <Text style={styles.link}>{checkingPromo ? 'Đang kiểm tra…' : 'Kiểm tra và lưu mã'}</Text>
          </Pressable>
          {!!promoError && <Text accessibilityRole="alert" style={styles.error}>{promoError}</Text>}
          {!!shippingVouchers.length && <FilterOptions label="Voucher vận chuyển"
            options={shippingVouchers.map(item => ({ id: item.code, label: `${item.code} · Giảm ${item.discount_percent}% phí giao` }))}
            selected={voucher ? [voucher.code] : []} onSelect={code => { if (!sending) void validateVoucher(code); }} />}
          {!!eligibleVouchers.length && <FilterOptions label="Voucher gian hàng"
            options={eligibleVouchers.map(item => ({ id: item.code, label: `${item.code} · Giảm ${item.discount_percent}%` }))}
            selected={voucher ? [voucher.code] : []} onSelect={code => { if (!sending) void validateVoucher(code); }} />}
          {!!savedCodes.length && <FilterOptions label="Mã đã lưu" options={savedCodes.map(code => ({ id: code, label: code }))}
            selected={voucher ? [voucher.code] : []} onSelect={code => { if (!sending) void validateVoucher(code); }} />}
        </View>
        {!!points && <View style={styles.card}>
          <SettingsSwitch label={`Dùng điểm AgriSmart (${points.balance} điểm hiện có)`}
            value={usePoints && maxPoints > 0} onChange={value => { if (!sending && maxPoints > 0) setUsePoints(value); }} />
          <Text style={styles.muted}>{maxPoints > 0 ? `Dùng tối đa ${maxPoints} điểm, giảm ${price.format(maxPoints * points.policy.pointValue)} tiền hàng.` : 'Đơn hàng hiện chưa dùng được điểm.'}</Text>
        </View>}
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Tóm tắt đơn hàng</Text>
          <View style={styles.sectionHeading}><Text style={styles.muted}>Tạm tính</Text><Text style={styles.price}>{price.format(subtotal)}</Text></View>
          {pointsDiscount > 0 && <View style={styles.sectionHeading}>
            <Text style={styles.muted}>Giảm từ điểm</Text><Text style={styles.price}>−{price.format(pointsDiscount)}</Text>
          </View>}
          {estimatedDiscount > 0 && <View style={styles.sectionHeading}>
            <Text style={styles.muted}>{voucher?.discount_target === 'shipping' ? 'Giảm phí vận chuyển' : 'Giảm giá dự kiến'}</Text><Text style={styles.price}>−{price.format(estimatedDiscount)}</Text>
          </View>}
        </View>
        {!!error && <FeedbackBanner tone="error" message={error} />}
      </ScrollView>
      <View style={styles.cartSummary}>
        <View style={styles.sectionHeading}>
          <View>
            <Text style={styles.productName}>Tổng cộng</Text>
            <Text style={styles.checkoutTotalHint}>Đã tính phí giao, mã giảm giá và điểm</Text>
          </View>
          <Text style={styles.detailPrice}>{price.format(subtotal + shippingFee - estimatedDiscount - pointsDiscount)}</Text>
        </View>
        <Pressable accessibilityRole="button" disabled={!shipping || sending || checkingPromo}
          style={[styles.button, (!shipping || sending || checkingPromo) && styles.disabledAction]} onPress={() => void placeOrder()}>
          <Text style={styles.buttonText}>{sending ? 'Đang đặt hàng…' : 'Xác nhận đặt hàng'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const cancellationReasons = ['Muốn đổi sản phẩm', 'Không còn nhu cầu', 'Đặt nhầm đơn', 'Lý do khác'] as const;
const cancellationWindow = 'Thời gian xử lý yêu cầu hủy tối đa 1 ngày làm việc.';

function BuyerOrderDetail({ id, token, created, onBack, onReorder, onChat, onComplaintChat }: { id: number; token: string; created: boolean; onBack: () => void; onChat: (orderId: number, sellerId: number) => void; onComplaintChat: (conversationId?: number, productId?: number, orderId?: number) => void;
  onReorder: (items: OrderDetail['items']) => Promise<void>;
}) {
  const [reordering, setReordering] = useState(false);
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [bank, setBank] = useState<BankDetails | null>(null);
  const [paymentQr, setPaymentQr] = useState('');
  const [paymentQrError, setPaymentQrError] = useState('');
  const [paymentQrLoading, setPaymentQrLoading] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [complaintOpen, setComplaintOpen] = useState(false);
  const [cancellationOpen, setCancellationOpen] = useState(false);
  const [cancellationChoice, setCancellationChoice] = useState<(typeof cancellationReasons)[number] | ''>('');
  const [cancellationDetails, setCancellationDetails] = useState('');
  const cancellationReason = cancellationChoice === 'Lý do khác' ? cancellationDetails.trim() : cancellationChoice;
  const [busy, setBusy] = useState(false);
  const updatingOrder = useRef(false);
  const [reload, setReload] = useState(0);
  const pendingBankTransfer = order?.payment_method === 'banking' && order.payment_status === 'unpaid' && order.status !== 'cancelled';
  const trackingActive = !!order && !['completed', 'cancelled'].includes(order.status);

  useEffect(() => {
    if (!trackingActive) return;
    const refreshInterval = created && pendingBankTransfer ? 5000 : 60_000;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') setReload(value => value + 1);
    }, refreshInterval);
    return () => clearInterval(timer);
  }, [trackingActive, created, pendingBankTransfer]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    request<OrderDetail>(`/orders/${id}`, undefined, token).then(data => { if (active) setOrder(data); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Không tải được đơn hàng.'); })
      .finally(() => { if (active) setLoading(false); });
    request<Shipment[]>(`/orders/${id}/shipments`, undefined, token)
      .then(data => { if (active) setShipments(data); }).catch(() => {});
    return () => { active = false; };
  }, [id, token, reload]);

  useEffect(() => {
    if (!pendingBankTransfer) return;
    let active = true;
    request<BankDetails>('/payments/bank-config').then(data => { if (active) setBank(data); }).catch(() => {});
    return () => { active = false; };
  }, [pendingBankTransfer]);

  useEffect(() => {
    if (!pendingBankTransfer) {
      setPaymentQr('');
      setPaymentQrError('');
      setPaymentQrLoading(false);
      return;
    }
    let active = true;
    setPaymentQr('');
    setPaymentQrError('');
    setPaymentQrLoading(true);
    request<{ qr_data_url: string }>(`/payments/bank/${id}/qr`, undefined, token)
      .then(result => { if (active) setPaymentQr(result.qr_data_url); })
      .catch(reason => { if (active) setPaymentQrError(reason instanceof Error ? reason.message : 'Chưa tải được mã QR.'); })
      .finally(() => { if (active) setPaymentQrLoading(false); });
    return () => { active = false; };
  }, [id, token, pendingBankTransfer]);

  async function updateOrder(action: 'cancel' | 'claim', reason?: string) {
    if (updatingOrder.current || (action === 'cancel' && !reason)) return;
    updatingOrder.current = true;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      if (action === 'cancel') {
        const result = await request<{ payment_status: string }>(`/orders/${id}/cancel`, { reason }, token, 'PATCH');
        setOrder(current => current ? { ...current, status: 'cancelled', payment_status: result.payment_status, cancellation_reason: reason } : current);
        setCancellationOpen(false);
        setNotice(`Đã hủy đơn #${id}. ${cancellationWindow}`);
      } else {
        const result = await request<{ message: string }>(`/payments/bank/${id}/claim`, {}, token);
        setNotice(result.message);
      }
      setReload(value => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không cập nhật được đơn hàng.');
    } finally {
      updatingOrder.current = false;
      setBusy(false);
    }
  }

  const amount = order ? price.format(Number(order.total)) : '';
  const orderBadgeStyle = !order ? null : order.status === 'pending' ? styles.orderBadgePending
    : order.status === 'confirmed' ? styles.orderBadgeConfirmed
      : order.status === 'shipping' ? styles.orderBadgeShipping
        : order.status === 'completed' ? styles.orderBadgeCompleted
          : order.status === 'cancelled' ? styles.orderBadgeCancelled : null;
  return (
    <View style={styles.pageBody}>
      <MobileSectionHeader title={`Đơn #${id}`} onBack={onBack} />
      <ScrollView style={styles.pageBody} contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => setReload(value => value + 1)} tintColor="#126447" colors={["#126447"]} />}>
        {!!error && <FeedbackBanner tone="error" message={error} />}
        {created && !!order && <FeedbackBanner
          tone={order.status === 'cancelled' ? 'warning' : order.payment_status === 'paid' || order.payment_method === 'cod' ? 'success' : 'warning'}
          message={order.status === 'cancelled'
            ? order.payment_status === 'paid'
              ? `Đơn #${order.id} đã bị hủy sau khi thanh toán. Hãy theo dõi thông tin xử lý khoản tiền trong chi tiết đơn.`
              : `Đơn #${order.id} đã bị hủy. Hãy kiểm tra trạng thái đơn hàng mới nhất.`
            : order.payment_status === 'paid'
            ? `Thanh toán đơn #${order.id} đã được xác nhận. Đơn đang ở trạng thái ${orderStatus[order.status] ?? order.status}.`
            : order.payment_method === 'cod'
                ? `Đơn #${order.id} đã được tiếp nhận. Bạn sẽ thanh toán khi nhận hàng.`
                : `Đơn #${order.id} đã được tạo và đang chờ thanh toán. Đơn chỉ được xử lý sau khi hệ thống xác nhận đã nhận tiền.`}
        />}
        {!!notice && <FeedbackBanner tone="success" message={notice} />}
        {!order ? (!error && <ActivityIndicator color="#126447" />) : (
          <>
            <View style={[styles.card, styles.orderHeroCard]}>
              <View style={styles.sectionHeading}>
                <View style={styles.profileInfo}>
                  <Text accessibilityRole="header" style={styles.orderHeroTitle}>Đơn #{order.id}</Text>
                  <Text style={styles.muted}>Đặt lúc {new Date(order.created_at).toLocaleString('vi-VN')}</Text>
                </View>
                <Text style={[styles.orderStatusPill, orderBadgeStyle]}>{orderStatus[order.status] ?? order.status}</Text>
              </View>
              {!!order.cancellation_reason && <Text style={styles.accountOrderNotice}>Lý do hủy · {order.cancellation_reason}</Text>}
              <View style={styles.orderHeroTotal}>
                <Text style={styles.muted}>Tổng tiền đơn hàng</Text>
                <Text style={styles.orderHeroAmount}>{amount}</Text>
              </View>
            </View>
            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Lịch sử trạng thái</Text>
              {!order.history.length ? <Text style={styles.muted}>Chưa có lịch sử cập nhật.</Text> : (
                <View style={styles.orderTimeline}>
                  {order.history.map((entry, index) => {
                    const latest = index === order.history.length - 1;
                    return <View key={`${entry.created_at}-${index}`} style={styles.orderTimelineRow}>
                      <View style={styles.orderTimelineRail}>
                        <View style={[styles.orderTimelineDot, latest && styles.orderTimelineDotActive]} />
                        {!latest && <View style={styles.orderTimelineConnector} />}
                      </View>
                      <View style={styles.profileInfo}>
                        <Text style={[styles.orderTimelineTitle, latest && styles.orderTimelineTitleActive]}>{orderStatus[entry.to_status] ?? entry.to_status}</Text>
                        <Text style={styles.muted}>{new Date(entry.created_at).toLocaleString('vi-VN')}</Text>
                      </View>
                    </View>;
                  })}
                </View>
              )}
            </View>
            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Địa chỉ nhận hàng</Text>
              <Text style={styles.productName}>{order.shipping_name} · {order.shipping_phone}</Text>
              <Text selectable style={styles.muted}>{order.shipping_address}</Text>
            </View>
            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Thanh toán</Text>
              {order.items.map((item, index) => <Text key={`${item.product_id}-${index}`} style={styles.muted}>{item.quantity} × {item.product_name}</Text>)}
              <Text style={styles.muted}>Phí vận chuyển · {price.format(Number(order.shipping_fee))}</Text>
              {Number(order.points_discount) > 0 && <Text style={styles.muted}>Đã dùng {order.points_used} điểm · Giảm {price.format(Number(order.points_discount))}</Text>}
              {Number(order.discount_amount) > 0 && <Text style={styles.muted}>{order.discount_target === 'shipping' ? 'Giảm phí vận chuyển' : 'Giảm giá'} · {price.format(Number(order.discount_amount))}</Text>}
              <Text style={styles.detailPrice}>{amount}</Text>
              <Text style={styles.muted}>{statusLabel(PAYMENT_METHOD_LABELS, order.payment_method)} · {
                order.payment_status === 'paid' && order.status === 'cancelled' && order.payment_method !== 'cod'
                  ? 'Chờ hoàn tiền' : statusLabel(PAYMENT_STATUS_LABELS, order.payment_status)}</Text>
              {order.status === 'cancelled' && order.payment_method !== 'cod' && order.payment_status === 'paid' && !!order.cancellation_due_at && (
                <Text style={styles.muted}>Hạn xử lý · {new Date(order.cancellation_due_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</Text>
              )}
            </View>
            <View style={styles.card}>
              <View style={styles.sectionHeading}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>Hành trình vận chuyển</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Tải lại trạng thái đơn ${id}`}
                  hitSlop={6} onPress={() => setReload(value => value + 1)}>
                  <Text style={styles.link}>Tải lại</Text>
                </Pressable>
              </View>
              {order.status === 'shipping' && !!order.shipping_address?.trim() &&
                <DeliveryMap key={order.id} address={order.shipping_address} province={order.shipping_province} origins={order.delivery_origins} />}
              {!!order.shipping_provider && <Text style={styles.muted}>Đơn vị vận chuyển dự kiến · {order.shipping_provider}</Text>}
              {!shipments.some(item => item.tracking_number) && <Text style={styles.muted}>
                Chưa có mã vận đơn. Tuyến đường trên bản đồ là dự kiến; chưa thể hiện vị trí xe giao hàng trực tiếp.
              </Text>}
              {shipments.map((item, index) => (
                <View key={`${item.seller_name}-${index}`} style={styles.detailFact}>
                  <Text style={styles.productName}>{item.seller_name}</Text>
                  {!!item.packed_at && <Text style={styles.muted}>Đã đóng gói · {new Date(item.packed_at).toLocaleString('vi-VN')}</Text>}
                  {!!item.tracking_number && <Text selectable accessibilityLabel={`Mã vận đơn ${item.tracking_number}`}
                    style={styles.muted}>{item.carrier || 'Đơn vị vận chuyển'} · {item.tracking_number}</Text>}
                  <ShipmentTracking details={item} textStyle={styles.muted} showHistory />
                </View>
              ))}
            </View>
            {pendingBankTransfer && bank?.configured && (
              <View style={styles.card}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>Thông tin chuyển khoản</Text>
                {paymentQr ? <Image accessibilityLabel={`Mã QR thanh toán đơn ${id}`} source={{ uri: paymentQr }} style={styles.paymentQr} resizeMode="contain" /> : (
                  <Text style={paymentQrError ? styles.error : styles.muted}>{paymentQrError || (paymentQrLoading ? 'Đang tạo mã QR thanh toán…' : '')}</Text>
                )}
                <Text selectable style={styles.productName}>{bank.bank_name} · {bank.account_no}</Text>
                <Text selectable style={styles.muted}>{bank.account_name}</Text>
                <Text selectable style={styles.muted}>Số tiền · {amount}</Text>
                <Text selectable style={styles.muted}>Nội dung · AGRISMART {id}</Text>
                <Text style={styles.muted}>Chuyển khoản trong vòng 5 phút kể từ lúc tạo đơn.</Text>
                {order.bank_transfer_claimed_at ? <Text style={styles.price}>Đang chờ đối soát</Text> : (
                  <Pressable accessibilityRole="button" disabled={busy} style={styles.button} onPress={() => void updateOrder('claim')}>
                    <Text style={styles.buttonText}>Tôi đã chuyển khoản</Text>
                  </Pressable>
                )}
              </View>
            )}
            {['completed', 'cancelled'].includes(order.status) && (
              <Pressable accessibilityRole="button" style={styles.button} disabled={reordering} onPress={() => {
                setReordering(true);
                void onReorder(order.items).catch(reason => {
                  Alert.alert('Chưa thể mua lại', reason instanceof Error ? reason.message : 'Hãy thử lại.');
                  setReordering(false);
                });
              }}>
                <Text style={styles.buttonText}>{reordering ? 'Đang kiểm tra tồn kho…' : 'Mua lại'}</Text>
              </Pressable>
            )}
            {order.status !== 'cancelled' && (
              <Pressable accessibilityRole="button" style={styles.card} onPress={() => setComplaintOpen(true)}>
                <View style={styles.sectionHeading}>
                  <Text style={styles.productName}>Hỗ trợ đơn hàng</Text>
                  <Image accessible={false} style={styles.inlineIcon} source={require('./assets/chevron-right.png')} />
                </View>
                <Text style={styles.muted}>Gửi vấn đề và xem phản hồi xử lý.</Text>
              </Pressable>
            )}
            {Array.from(new Map(order.items.filter(item => item.seller_id).map(item => [Number(item.seller_id), item])).values()).map(item => (
              <Pressable key={item.seller_id} accessibilityRole="button" style={styles.card} onPress={() => onChat(id, Number(item.seller_id))}>
                <Text style={styles.link}>Nhắn với {item.seller_name || 'người bán'} về đơn hàng ›</Text>
              </Pressable>
            ))}
            {order.status === 'pending' && (cancellationOpen ? (
              <View style={styles.card}>
                <FilterOptions label="Lý do hủy đơn" options={cancellationReasons.map(label => ({ id: label, label }))}
                  selected={cancellationChoice ? [cancellationChoice] : []}
                  onSelect={reason => { if (!busy) setCancellationChoice(reason); }} />
                {cancellationChoice === 'Lý do khác' && <TextInput accessibilityLabel="Nhập lý do khác"
                  placeholder="Nhập lý do khác" value={cancellationDetails} onChangeText={setCancellationDetails}
                  editable={!busy} maxLength={500} multiline style={styles.input} />}
                <Text style={styles.muted}>{cancellationWindow}</Text>
                <Pressable accessibilityRole="button" disabled={busy || !cancellationReason} style={styles.button}
                  accessibilityState={{ disabled: busy || !cancellationReason }}
                  onPress={() => Alert.alert('Xác nhận hủy đơn', `Bạn muốn hủy đơn #${id}? ${cancellationWindow}`, [
                    { text: 'Quay lại', style: 'cancel' },
                    { text: 'Xác nhận hủy', style: 'destructive', onPress: () => void updateOrder('cancel', cancellationReason) },
                  ])}>
                  <Text style={styles.buttonText}>{busy ? 'Đang hủy…' : 'Xác nhận hủy đơn'}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => setCancellationOpen(false)}>
                  <Text style={styles.link}>Quay lại</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => {
                setCancellationChoice('');
                setCancellationDetails('');
                setCancellationOpen(true);
              }}>
                <Text style={styles.link}>Hủy đơn hàng</Text>
              </Pressable>
            ))}
          </>
        )}
        <Pressable accessibilityRole="button" onPress={() => setReload(value => value + 1)}><Text style={styles.link}>Tải lại trạng thái</Text></Pressable>
      </ScrollView>
      {complaintOpen && order && <BuyerComplaintSheet order={order} token={token} onClose={() => setComplaintOpen(false)} onChat={(conversationId, productId, orderId) => { setComplaintOpen(false); onComplaintChat(conversationId, productId, orderId); }} />}
    </View>
  );
}

const complaintTopics = [
  { id: 'damaged', label: 'Nông sản hư hỏng' },
  { id: 'wrong_item', label: 'Giao sai sản phẩm' },
  { id: 'return_refund', label: returnIssue },
  { id: 'missing_item', label: 'Giao thiếu sản phẩm' },
  { id: 'not_as_described', label: 'Khác mô tả' },
  { id: 'delivery', label: 'Vấn đề giao hàng' },
  { id: 'other', label: 'Vấn đề khác' },
];
const complaintStatus = COMPLAINT_STATUS_LABELS;
type MobileEvidenceFile = { name: string; mimeType: string; data: string; uri: string; size: number };
type Complaint = ReturnDetails & { product_id?: number | null; product_name?: string; id: number; order_id: number; description: string; issue_type: string; status: string; staff_note?: string; due_at?: string | null; conversation_id?: number | null; seller_responses?: { seller_name: string; response: string }[]; timeline?: Array<{ id: number; event_type: string; status_from?: string | null; status_to?: string | null; note?: string | null; created_at: string }>; messages?: Array<{ id: number; sender_name: string; body: string; internal_only?: boolean | number; created_at: string }>; attachments?: Array<{ id: number; file_name: string; mime_type: string; file_size: number }> };

function BuyerComplaintSheet({ order, token, onClose, onChat }: { order: OrderDetail; token: string; onClose: () => void; onChat: (conversationId?: number, productId?: number, orderId?: number) => void }) {
  const [items, setItems] = useState<Complaint[]>([]);
  const [issue, setIssue] = useState('');
  const [description, setDescription] = useState('');
  const [evidence, setEvidence] = useState('');
  const [evidenceFiles, setEvidenceFiles] = useState<MobileEvidenceFile[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [replyBusy, setReplyBusy] = useState<number | null>(null);
  const [evidenceBusy, setEvidenceBusy] = useState<number | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [productId, setProductId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [returnDraft, setReturnDraft] = useState<{ id: number; carrier: string; tracking: string } | null>(null);
  const [shipmentError, setShipmentError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const submitLock = useRef(false);
  const productOptions = [...new Map(order.items.filter(item => item.product_id > 0)
    .map(item => [item.product_id, { id: String(item.product_id), label: item.product_name }])).values()];

  const draftKey = `agrismart.complaint.draft.${token.slice(-18)}.${order.id}`;
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(draftKey).then(async raw => {
      if (!raw) return;
      const saved = JSON.parse(raw) as { issue?: string; description?: string; evidence?: string; productId?: string | null; files?: Array<Omit<MobileEvidenceFile, 'data'> & { data?: string }> };
      const restored: MobileEvidenceFile[] = [];
      for (const file of saved.files || []) {
        try { const data = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 }); restored.push({ ...file, data }); } catch { /* File cache may have been cleared. */ }
      }
      if (active) { setIssue(saved.issue || ''); setDescription(saved.description || ''); setEvidence(saved.evidence || ''); setProductId(saved.productId || null); setEvidenceFiles(restored); }
    }).catch(() => {}).finally(() => { if (active) setDraftReady(true); });
    return () => { active = false; };
  }, [draftKey]);
  useEffect(() => {
    if (!draftReady) return;
    void AsyncStorage.setItem(draftKey, JSON.stringify({ issue, description, evidence, productId, files: evidenceFiles.map(({ data: _data, ...file }) => file) })).catch(() => {});
  }, [draftReady, draftKey, issue, description, evidence, productId, evidenceFiles]);

  async function chooseComplaintPhotos() {
    try {
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.65, allowsMultipleSelection: true, selectionLimit: 6 });
      if (result.canceled) return;
      const prepared: MobileEvidenceFile[] = [];
      for (const asset of result.assets) {
        if (!asset.base64) throw new Error('Không đọc được ảnh đã chọn.');
        const mimeType = asset.mimeType || 'image/jpeg';
        const size = Math.floor(asset.base64.length * 3 / 4);
        if (!['image/jpeg','image/png','image/webp'].includes(mimeType) || size > 10 * 1024 * 1024) throw new Error('Ảnh phải là JPEG, PNG hoặc WebP và nhỏ hơn 10 MB.');
        let uri = asset.uri;
        if (FileSystem.cacheDirectory) { const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg'; uri = `${FileSystem.cacheDirectory}complaint-${order.id}-${Date.now()}-${prepared.length}.${extension}`; await FileSystem.writeAsStringAsync(uri, asset.base64, { encoding: FileSystem.EncodingType.Base64 }); }
        prepared.push({ name: asset.fileName || `bang-chung-${Date.now()}.jpg`, mimeType, data: asset.base64, uri, size });
      }
      const combined = [...evidenceFiles, ...prepared];
      if (combined.length > 6 || combined.reduce((sum, file) => sum + file.size, 0) > 20 * 1024 * 1024) throw new Error('Tối đa 6 tệp và tổng dung lượng 20 MB.');
      setEvidenceFiles(combined); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không mở được ảnh.'); }
  }

  async function chooseComplaintFile() {
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['video/mp4','application/pdf','text/plain','text/csv','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets[0]) return;
      const file = picked.assets[0]; const mimeType = file.mimeType || 'application/octet-stream'; const size = Number(file.size || 0);
      if (size > 10 * 1024 * 1024) throw new Error('Mỗi tệp tối đa 10 MB.');
      const data = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 }); const measuredSize = size || Math.floor(data.length * 3 / 4);
      const combined = [...evidenceFiles, { name: file.name, mimeType, data, uri: file.uri, size: measuredSize }];
      if (combined.length > 6 || combined.reduce((sum, item) => sum + item.size, 0) > 20 * 1024 * 1024) throw new Error('Tối đa 6 tệp và tổng dung lượng 20 MB.');
      setEvidenceFiles(combined); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không mở được tệp.'); }
  }

  async function sendComplaintReply(item: Complaint) {
    const body = (replyDrafts[item.id] || '').trim(); if (body.length < 2 || replyBusy) return;
    setReplyBusy(item.id);
    try { await request(`/complaints/${item.id}/messages`, { body }, token); setReplyDrafts(current => ({ ...current, [item.id]: '' })); setReload(value => value + 1); }
    catch (reason) { setHistoryError(reason instanceof Error ? reason.message : 'Chưa gửi được trao đổi.'); }
    finally { setReplyBusy(null); }
  }
  async function prepareEvidenceUploads(files: MobileEvidenceFile[], signPath: string, context: Record<string, unknown> = {}) {
    return Promise.all(files.map(async file => {
      const upload = await uploadDirectFile({
        request, token, signPath, context, uri: file.uri, mimeType: file.mimeType, size: file.size,
      });
      return upload
        ? { name: file.name, mimeType: upload.mime_type, size: upload.size, upload_id: upload.upload_id }
        : { name: file.name, mimeType: file.mimeType, data: file.data };
    }));
  }
  async function addComplaintEvidence(item: Complaint, selected: MobileEvidenceFile[]) {
    if (!selected.length || evidenceBusy) return;
    setEvidenceBusy(item.id);
    try {
      const attachments = await prepareEvidenceUploads(selected, `/complaints/${item.id}/evidence/upload-url`);
      await request(`/complaints/${item.id}/evidence`, { attachments }, token);
      setReload(value => value + 1); setNotice('Đã bổ sung bằng chứng vào hồ sơ.');
    }
    catch (reason) { setHistoryError(reason instanceof Error ? reason.message : 'Không thêm được bằng chứng.'); }
    finally { setEvidenceBusy(null); }
  }
  async function pickAndUploadEvidence(item: Complaint, kind: 'images' | 'files') {
    if (evidenceBusy === item.id) return;
    setEvidenceBusy(item.id); setHistoryError('');
    try {
      let selected: MobileEvidenceFile[] = [];
      if (kind === 'images') {
        const result = await launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.65, allowsMultipleSelection: true, selectionLimit: 6 });
        if (result.canceled) return;
        selected = result.assets.map(asset => {
          if (!asset.base64) throw new Error('Không đọc được ảnh.');
          const mimeType = asset.mimeType || 'image/jpeg'; const size = Math.floor(asset.base64.length * 3 / 4);
          if (!['image/jpeg','image/png','image/webp'].includes(mimeType) || size > 10 * 1024 * 1024) throw new Error('Ảnh phải là JPEG, PNG hoặc WebP và nhỏ hơn 10 MB.');
          return { name: asset.fileName || 'bang-chung.jpg', mimeType, size, data: asset.base64, uri: asset.uri };
        });
      } else {
        const picked = await DocumentPicker.getDocumentAsync({ type: ['video/mp4','application/pdf','text/plain','text/csv','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], copyToCacheDirectory: true, multiple: true });
        if (picked.canceled) return;
        selected = await Promise.all(picked.assets.map(async file => {
          const mimeType = file.mimeType || ''; const size = Number(file.size || 0);
          if (size > 10 * 1024 * 1024) throw new Error('Mỗi tệp tối đa 10 MB.');
          const data = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
          return { name: file.name, mimeType, size: size || Math.floor(data.length * 3 / 4), data, uri: file.uri };
        }));
      }
      if (selected.length > 6 || selected.reduce((sum, file) => sum + file.size, 0) > 20 * 1024 * 1024) throw new Error('Tối đa 6 tệp và tổng dung lượng 20 MB.');
      await request(`/complaints/${item.id}/evidence`, { attachments: selected.map(({ name, mimeType, data }) => ({ name, mimeType, data })) }, token);
      setReload(value => value + 1); setNotice('Đã bổ sung bằng chứng vào hồ sơ.');
    } catch (reason) { setHistoryError(reason instanceof Error ? reason.message : 'Không thêm được bằng chứng.'); }
    finally { setEvidenceBusy(null); }
  }
  async function openComplaintFile(item: Complaint, fileId: number, fileName: string, mimeType: string) {
    if (!FileSystem.cacheDirectory) return;
    try {
      const extension = fileName.split('.').pop()?.replace(/[^a-z0-9]/gi, '') || 'file';
      const local = `${FileSystem.cacheDirectory}complaint-${item.id}-${fileId}.${extension}`;
      const downloaded = await FileSystem.downloadAsync(`${apiUrl}/complaints/${item.id}/attachments/${fileId}`, local, { headers: { Authorization: `Bearer ${token}` } });
      if (downloaded.status < 200 || downloaded.status >= 300) throw new Error('Không tải được bằng chứng.');
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(downloaded.uri, { mimeType, dialogTitle: fileName }); else Alert.alert('Đã tải tệp', downloaded.uri);
    } catch (reason) { setHistoryError(reason instanceof Error ? reason.message : 'Không mở được tệp.'); }
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setHistoryError('');
    request<Complaint[]>('/complaints?view=buyer', undefined, token).then(data => {
      if (active) setItems(data.filter(item => Number(item.order_id) === order.id));
    }).catch(reason => {
      if (active) setHistoryError(reason instanceof Error ? reason.message : 'Không tải được phản hồi.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [order.id, reload, token]);

  async function saveReturnShipment() {
    if (!returnDraft || submitLock.current) return;
    submitLock.current = true;
    setSaving(true);
    setShipmentError('');
    try {
      await request(`/complaints/${returnDraft.id}/return-shipment`, {
        carrier: returnDraft.carrier, tracking: returnDraft.tracking,
      }, token, 'PATCH');
      setReturnDraft(null);
      setReload(value => value + 1);
    } catch (reason) {
      setShipmentError(reason instanceof Error ? reason.message : 'Không lưu được vận đơn trả hàng.');
    } finally {
      submitLock.current = false;
      setSaving(false);
    }
  }

  async function submit() {
    if (submitLock.current) return;
    setError('');
    setNotice('');
    if (!issue || description.trim().length < 10) {
      setError('Chọn loại vấn đề và mô tả ít nhất 10 ký tự.');
      return;
    }
    if (issue === 'return_refund' && !productId) {
      setError('Hãy chọn mặt hàng cần đổi trả hoặc hoàn tiền.');
      return;
    }
    if (evidence.trim() && !/^https?:[/][/]/i.test(evidence.trim())) {
      setError('Đường dẫn bằng chứng phải bắt đầu bằng https:// hoặc http://.');
      return;
    }
    submitLock.current = true;
    setSaving(true);
    try {
      const topic = complaintTopics.find(item => item.id === issue)?.label ?? issue;
      const attachments = await prepareEvidenceUploads(evidenceFiles, '/complaints/upload-url', {
        order_id: order.id, product_id: productId ? Number(productId) : null,
      });
      const result = await request<{ id: number }>('/complaints', {
        order_id: order.id, product_id: productId ? Number(productId) : null, issue_type: topic,
        description: description.trim(), evidence_url: evidence.trim() || undefined,
        attachments,
      }, token);
      setIssue('');
      setDescription('');
      setEvidence('');
      setProductId(null);
      setEvidenceFiles([]);
      await AsyncStorage.removeItem(draftKey).catch(() => {});
      setNotice(`Đã gửi yêu cầu #${result.id}.`);
      setReload(value => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không gửi được yêu cầu.');
    } finally {
      submitLock.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => { if (!saving) onClose(); }}>
      <KeyboardAvoidingView style={styles.filterOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng hỗ trợ"
          style={styles.filterBackdrop} disabled={saving} onPress={onClose} />
        <View style={[styles.filterSheet, styles.detailReviewSheet]} accessibilityViewIsModal>
          <View style={styles.filterSheetHeader}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Hỗ trợ đơn #{order.id}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Đóng" style={styles.searchIconButton}
              disabled={saving} onPress={onClose}>
              <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/close.png')} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.filters} keyboardShouldPersistTaps="handled">
            <FilterOptions label="Vấn đề gặp phải" options={complaintTopics.filter(item => item.id !== 'return_refund' || order.status === 'completed')} selected={issue ? [issue] : []}
              onSelect={id => { if (!saving) setIssue(id); }} />
            {!!productOptions.length && <FilterOptions label="Sản phẩm liên quan" options={productOptions}
              selected={productId ? [productId] : []}
              onSelect={id => { if (!saving) setProductId(id === productId ? null : id); }} />}
            <TextInput accessibilityLabel="Mô tả vấn đề" placeholder="Mô tả vấn đề" value={description}
              maxLength={4000} multiline editable={!saving} style={styles.input} onChangeText={setDescription} />
            <TextInput accessibilityLabel="Liên kết tham khảo, không bắt buộc" placeholder="Liên kết tham khảo (tùy chọn)"
              value={evidence} maxLength={2000} autoCapitalize="none" keyboardType="url"
              editable={!saving} style={styles.input} onChangeText={setEvidence} />
            <View style={styles.complaintEvidenceButtons}>
              <Pressable accessibilityRole="button" disabled={saving} style={styles.outlineButton} onPress={() => void chooseComplaintPhotos()}><Text style={styles.link}>＋ Ảnh từ điện thoại</Text></Pressable>
              <Pressable accessibilityRole="button" disabled={saving} style={styles.outlineButton} onPress={() => void chooseComplaintFile()}><Text style={styles.link}>＋ Video / tệp</Text></Pressable>
            </View>
            <Text style={styles.muted}>Tối đa 6 tệp, 10 MB mỗi tệp, 20 MB tổng cộng. Tệp chỉ người có quyền trong hồ sơ mới mở được.</Text>
            {evidenceFiles.map((file, index) => <View key={`${file.name}-${index}`} style={styles.complaintFileRow}><Text numberOfLines={1} style={styles.muted}>{file.name} · {(file.size / 1048576).toFixed(1)} MB</Text><Pressable accessibilityRole="button" disabled={saving} onPress={() => setEvidenceFiles(current => current.filter((_, i) => i !== index))}><Text style={styles.link}>Xóa</Text></Pressable></View>)}
            {!!error && <FeedbackBanner tone="error" message={error} />}
            {!!notice && <FeedbackBanner tone="success" message={notice} />}
            <Pressable accessibilityRole="button" disabled={saving} style={[styles.button, saving && styles.disabledAction]}
              onPress={() => void submit()}><Text style={styles.buttonText}>{saving ? 'Đang gửi…' : 'Gửi yêu cầu'}</Text></Pressable>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Yêu cầu đã gửi</Text>
            {loading ? <ActivityIndicator color="#126447" /> : historyError ? (
              <View>
                <Text style={styles.error}>{historyError}</Text>
                <Pressable accessibilityRole="button" onPress={() => setReload(value => value + 1)}><Text style={styles.link}>Thử lại</Text></Pressable>
              </View>
            ) : !items.length ? <Text style={styles.muted}>Đơn này chưa có yêu cầu hỗ trợ.</Text> : items.map(item => (
              <View key={item.id} style={styles.card}>
                <View style={styles.quantityRow}>
                  <Text style={styles.productName}>#{item.id} · {item.issue_type}</Text>
                  <Text style={styles.orderStatusPill}>{complaintStatus[item.status] ?? item.status}</Text>
                </View>
                <Text style={styles.muted}>{item.description}</Text>
                {!!item.product_name && <Text style={styles.muted}>Mặt hàng · {item.product_name}</Text>}
                {!!item.due_at && <Text style={item.due_at && new Date(item.due_at).getTime() < Date.now() && !['resolved','rejected'].includes(item.status) ? styles.error : styles.muted}>{item.due_at && new Date(item.due_at).getTime() < Date.now() && !['resolved','rejected'].includes(item.status) ? (item.status === 'needs_info' ? 'Đã quá hạn bổ sung · vui lòng phản hồi sớm' : 'Đã quá hạn xử lý · bộ phận phụ trách đã được nhắc') : 'Hạn xử lý dự kiến'} · {new Date(item.due_at).toLocaleString('vi-VN')}</Text>}
                {item.status === 'needs_info' && <FeedbackBanner tone="warning" message="Nhân viên cần thêm thông tin. Hãy trả lời trong hồ sơ để tiếp tục xử lý." />}
                {!!item.timeline?.length && <View style={styles.complaintTimeline}><Text style={styles.cardTitle}>Tiến trình hồ sơ</Text>{item.timeline.map(event => <View key={event.id} style={styles.complaintTimelineRow}><View style={styles.timelineDot} /><View style={styles.complaintTimelineText}><Text style={styles.muted}>{event.status_to ? complaintStatus[event.status_to] ?? event.status_to : event.event_type === 'evidence_added' ? 'Đã bổ sung bằng chứng' : event.event_type === 'message_added' ? 'Có trao đổi mới' : 'Đã cập nhật'}</Text>{!!event.note && <Text style={styles.aiBubbleText}>{event.note}</Text>}<Text style={styles.tinyMuted}>{new Date(event.created_at).toLocaleString('vi-VN')}</Text></View></View>)}</View>}
                {!!item.attachments?.length && <View style={styles.complaintEvidenceList}><Text style={styles.cardTitle}>Bằng chứng</Text>{item.attachments.map(file => <Pressable key={file.id} accessibilityRole="button" onPress={() => void openComplaintFile(item, file.id, file.file_name, file.mime_type)} style={styles.complaintFileRow}><Text numberOfLines={1} style={styles.link}>{file.mime_type.startsWith('image/') ? '▧' : file.mime_type === 'video/mp4' ? '▶' : '▤'} {file.file_name}</Text><Text style={styles.tinyMuted}>{(Number(file.file_size) / 1048576).toFixed(1)} MB · Mở</Text></Pressable>)}</View>}
                {!!item.messages?.length && <View style={styles.complaintMessages}><Text style={styles.cardTitle}>Trao đổi trong hồ sơ</Text>{item.messages.map(message => <View key={message.id} style={styles.complaintMessage}><Text style={styles.aiBubbleText}><Text style={styles.complaintSender}>{message.sender_name} · </Text>{message.body}</Text><Text style={styles.tinyMuted}>{new Date(message.created_at).toLocaleString('vi-VN')}</Text></View>)}</View>}
                {!['resolved','rejected'].includes(item.status) && <>
                  <TextInput accessibilityLabel={`Phản hồi khiếu nại ${item.id}`} placeholder="Trao đổi thêm với bộ phận hỗ trợ…" value={replyDrafts[item.id] || ''} maxLength={4000} multiline editable={replyBusy !== item.id} style={styles.input} onChangeText={value => setReplyDrafts(current => ({ ...current, [item.id]: value }))} />
                  <View style={styles.complaintEvidenceButtons}><Pressable accessibilityRole="button" style={styles.outlineButton} disabled={replyBusy === item.id || !(replyDrafts[item.id] || '').trim()} onPress={() => void sendComplaintReply(item)}><Text style={styles.link}>{replyBusy === item.id ? 'Đang gửi…' : 'Gửi trao đổi'}</Text></Pressable>
                    <Pressable accessibilityRole="button" style={styles.outlineButton} disabled={evidenceBusy === item.id} onPress={() => Alert.alert('Bổ sung bằng chứng', 'Chọn cách thêm tệp.', [{ text: 'Ảnh', onPress: () => void pickAndUploadEvidence(item, 'images') }, { text: 'Video / tệp', onPress: () => void pickAndUploadEvidence(item, 'files') }, { text: 'Đóng', style: 'cancel' }])}><Text style={styles.link}>{evidenceBusy === item.id ? 'Đang tải…' : 'Thêm bằng chứng'}</Text></Pressable>
                    {(item.conversation_id || item.product_id) && <Pressable accessibilityRole="button" style={styles.outlineButton} onPress={() => onChat(item.conversation_id || undefined, item.product_id || undefined, item.order_id)}><Text style={styles.link}>Mở Chat liên quan</Text></Pressable>}</View>
                </>}
                {item.issue_type === returnIssue && <>
                  <ReturnProgress details={item} textStyle={styles.muted} />
                  {item.return_status === 'approved' && ['submitted', 'investigating'].includes(item.status) && (
                    returnDraft?.id === item.id ? <>
                      <TextInput accessibilityLabel="Hãng vận chuyển" placeholder="Hãng vận chuyển" style={styles.input}
                        editable={!saving} maxLength={80} value={returnDraft.carrier}
                        onChangeText={carrier => setReturnDraft({ ...returnDraft, carrier })} />
                      <TextInput accessibilityLabel="Mã vận đơn trả hàng" placeholder="Mã vận đơn trả hàng" style={styles.input}
                        editable={!saving} maxLength={100} value={returnDraft.tracking}
                        onChangeText={tracking => setReturnDraft({ ...returnDraft, tracking })} />
                      {!!shipmentError && <Text accessibilityRole="alert" style={styles.error}>{shipmentError}</Text>}
                      <Pressable accessibilityRole="button" style={styles.button}
                        disabled={saving || !returnDraft.carrier.trim() || !returnDraft.tracking.trim()}
                        onPress={() => void saveReturnShipment()}>
                        <Text style={styles.buttonText}>Xác nhận đã gửi hàng trả</Text>
                      </Pressable>
                    </> : <Pressable accessibilityRole="button" disabled={saving}
                      onPress={() => { setShipmentError(''); setReturnDraft({ id: item.id, carrier: '', tracking: '' }); }}>
                      <Text style={styles.link}>Nhập vận đơn trả hàng</Text>
                    </Pressable>
                  )}
                </>}
                {item.seller_responses?.map((entry, index) => (
                  <Text key={`${entry.seller_name}-${index}`} style={styles.aiBubbleText}>{entry.seller_name} · {entry.response}</Text>
                ))}
                {!!item.staff_note && <Text style={styles.aiBubbleText}>Phản hồi AgriSmart · {item.staff_note}</Text>}
              </View>
            ))}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function SellerPage({ session, onLogin, onRegister, pushOrder, onVerifyPhone }: { session: Session | null; onVerifyPhone: () => void; pushOrder: { id?: number } | null; onLogin: () => void; onRegister: () => void }) {
  if (session?.user.role === 'seller') {
    return <SellerWorkspace token={session.token} name={session.user.name} userId={session.user.id} request={request} pushOrder={pushOrder} onVerifyPhone={onVerifyPhone} />;
  }

  return (
    <ScrollView style={styles.loginPage} contentContainerStyle={styles.sellerWelcome}>
      <View style={styles.sellerWelcomeBrand}>
        <AuthBrand seller />
      </View>
      <View style={styles.sellerWelcomeHero}>
        <Text accessibilityRole="header" style={styles.sellerWelcomeTitle}>Mở gian hàng nông sản</Text>
        <Text style={styles.sellerWelcomeDescription}>Đăng bán nông sản, theo dõi đơn hàng và trao đổi với khách ngay trên điện thoại.</Text>
      </View>
      <View style={styles.sellerWelcomeFeatures}>
        {([
          ['Quản lý sản phẩm', require('./assets/categories.png')],
          ['Xử lý đơn bán', require('./assets/order-confirmed.png')],
          ['Nhắn tin với khách', require('./assets/messages.png')],
        ] as const).map(([label, icon]) => (
          <View key={label} style={styles.sellerWelcomeFeature}>
            <View style={styles.sellerWelcomeIcon}>
              <Image accessible={false} source={icon} style={styles.headerShortcutIcon} />
            </View>
            <Text style={styles.sellerWelcomeFeatureText}>{label}</Text>
          </View>
        ))}
      </View>
      <View style={styles.sellerWelcomeActions}>
        <Pressable accessibilityRole="button" style={styles.loginPrimary} onPress={onLogin}>
          <Text style={styles.buttonText}>Đăng nhập Seller</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.sellerWelcomeSecondary} onPress={onRegister}>
          <Text style={styles.link}>Đăng ký bán hàng</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function PasswordField({ style, ...props }: TextInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.passwordField}>
      <TextInput {...props} secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false}
        style={[style, styles.passwordInput]} />
      <Pressable accessibilityRole="button" accessibilityLabel={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        style={styles.passwordToggle} onPress={() => setVisible(value => !value)}>
        <Image accessible={false} style={styles.headerShortcutIcon}
          source={visible ? require('./assets/eye-off.png') : require('./assets/eye.png')} />
      </Pressable>
    </View>
  );
}

function AuthHeader({ title, disabled, onBack }: { title: string; disabled: boolean; onBack: () => void }) {
  return (
    <View style={styles.loginHeader}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" disabled={disabled}
        style={styles.searchIconButton} onPress={onBack}>
        <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/search-back.png')} />
      </Pressable>
      <Text accessibilityRole="header" style={styles.loginHeading}>{title}</Text>
      <View style={styles.loginHeaderSpacer} />
    </View>
  );
}

function AuthBrand({ seller = false }: { seller?: boolean }) {
  return (
    <View style={styles.loginBrand}>
      <View style={styles.loginBrandIcon}>
        <Image accessible={false} style={styles.loginSprout} source={require('./assets/produce.png')} />
      </View>
      <Text style={styles.brand}>Agri<Text style={styles.brandAccent}>Smart</Text>{seller && ' Seller'}</Text>
    </View>
  );
}

function PhoneVerification({ token, onBack }: { token: string; onBack: () => void }) {
  type PhoneStatus = { phone: string; verified: boolean; available: boolean };
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<{ challenge: string; phone: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    setError('');
    void request<PhoneStatus>('/auth/phone-verification', undefined, token).then(result => {
      if (active) { setStatus(result); setPhone(result.phone); }
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : 'Không tải được thông tin xác minh.');
    });
    return () => { active = false; };
  }, [reload, token]);

  async function submit() {
    if (!status?.available || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (challenge) {
        const result = await request<PhoneStatus>('/auth/phone-verification/confirm', { challenge: challenge.challenge, code: code.trim() }, token);
        setStatus(result);
        setPhone(result.phone);
        setChallenge(null);
        setCode('');
      } else {
        const result = await request<{ challenge: string; phone: string }>('/auth/phone-verification/request', { phone: phone.trim() }, token);
        setChallenge(result);
        setCode('');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không xác minh được số điện thoại.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <View style={styles.pageBody}>
    <MobileSectionHeader title="Xác minh số điện thoại" disabled={busy} onBack={onBack} />
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {!status && !error && <ActivityIndicator color="#14532d" />}
      {!!error && <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        {!status && <Pressable accessibilityRole="button" onPress={() => setReload(value => value + 1)}>
          <Text style={styles.link}>Thử lại</Text>
        </Pressable>}
      </View>}
      {!!status && <View style={styles.card}>
        {!!status.verified && <Text style={styles.link}>Đã xác minh · {status.phone}</Text>}
        {!status.available && <Text style={styles.muted}>Dịch vụ OTP chưa được cấu hình trên máy chủ.</Text>}
        {status.available && <>
          {challenge ? <>
            <Text style={styles.muted}>Nhập mã SMS đã gửi đến {challenge.phone}.</Text>
            <TextInput accessibilityLabel="Mã OTP" placeholder="Mã OTP" style={styles.input} keyboardType="number-pad"
              value={code} onChangeText={value => setCode(value.replace(/\D/g, ''))}
              maxLength={10} autoComplete="one-time-code" editable={!busy} />
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setChallenge(null); setCode(''); setError(''); }}>
              <Text style={styles.link}>Gửi lại mã hoặc đổi số</Text>
            </Pressable>
          </> : <>
            <Text style={styles.muted}>{status.verified ? 'Nhập số mới nếu bạn muốn đổi số điện thoại tài khoản.' : 'Nhập số di động Việt Nam để nhận mã SMS.'}</Text>
            <TextInput accessibilityLabel="Số điện thoại nhận mã" placeholder="Số điện thoại" style={styles.input}
              value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={25} editable={!busy} />
          </>}
          <Pressable accessibilityRole="button" style={styles.loginPrimary} onPress={() => void submit()}
            disabled={busy || (challenge ? code.length < 4 : !phone.trim() || (status.verified && phone.trim() === status.phone))}>
            <Text style={styles.buttonText}>{busy ? 'Đang xử lý…' : challenge ? 'Xác nhận mã' : 'Gửi mã SMS'}</Text>
          </Pressable>
        </>}
      </View>}
    </ScrollView>
  </View>;
}

function PasswordRecovery({ initialEmail, onBack, onComplete }: {
  initialEmail: string; onBack: () => void; onComplete: (email: string) => void;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setError('');
    if (!sent && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Email không hợp lệ.'); return; }
    if (sent && (password.length < 8 || password !== confirmation)) { setError('Mật khẩu cần ít nhất 8 ký tự và phải khớp với mật khẩu nhập lại.'); return; }
    setBusy(true);
    try {
      if (sent) {
        await request('/auth/recovery/confirm', { code: code.trim(), password });
        onComplete(email.trim());
      } else {
        await request('/auth/recovery/request', { email: email.trim() });
        setSent(true);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không thể khôi phục mật khẩu.');
    } finally {
      setBusy(false);
    }
  }

  return <View style={styles.loginPage}>
    <AuthHeader title="Khôi phục mật khẩu" disabled={busy} onBack={onBack} />
    <ScrollView contentContainerStyle={styles.loginContent} keyboardShouldPersistTaps="handled">
      <Text style={styles.muted}>{sent ? 'Nếu email thuộc tài khoản AgriSmart, bạn sẽ nhận được mã khôi phục có hiệu lực 15 phút.' : 'Nhập email đã đăng ký để nhận mã khôi phục.'}</Text>
      {sent ? <>
        <TextInput style={styles.input} accessibilityLabel="Mã khôi phục" placeholder="Mã khôi phục"
          value={code} onChangeText={setCode} editable={!busy} autoCapitalize="none" autoCorrect={false} maxLength={32} />
        <PasswordField style={styles.input} accessibilityLabel="Mật khẩu mới" placeholder="Mật khẩu mới"
          value={password} onChangeText={setPassword} editable={!busy} autoComplete="new-password" />
        <PasswordField style={styles.input} accessibilityLabel="Nhập lại mật khẩu mới" placeholder="Nhập lại mật khẩu mới"
          value={confirmation} onChangeText={setConfirmation} editable={!busy} autoComplete="new-password" />
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setSent(false); setCode(''); setError(''); }}>
          <Text style={styles.link}>Gửi lại hoặc đổi email</Text>
        </Pressable>
      </> : <TextInput style={styles.input} accessibilityLabel="Email" placeholder="Email"
        value={email} onChangeText={setEmail} editable={!busy} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <Pressable accessibilityRole="button" style={styles.loginPrimary} disabled={busy || (sent && code.trim().length !== 32)} onPress={() => void submit()}>
        <Text style={styles.buttonText}>{busy ? 'Đang xử lý…' : sent ? 'Đặt lại mật khẩu' : 'Gửi mã khôi phục'}</Text>
      </Pressable>
    </ScrollView>
  </View>;
}

function AccountRegistration({ seller, initialEmail, onBack, onLogin, onRegistered, onSocialLogin }: {
  onSocialLogin: (result: LoginResult) => void;
  seller: boolean;
  initialEmail: string;
  onBack: () => void;
  onLogin: () => void;
  onRegistered: (email: string) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState('');
  const [farmName, setFarmName] = useState('');
  const [farmAddress, setFarmAddress] = useState('');
  const [farmArea, setFarmArea] = useState({ province: '', ward: '', district: '' });
  const [banking, setBanking] = useState({ bank_account_name: '', bank_name: '', bank_account_no: '', tax_id: '' });
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function register() {
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedPhone = phone.trim();
    setError('');
    if (trimmedName.length < 2) return setError('Hãy nhập họ và tên.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) return setError('Email không hợp lệ.');
    if ((seller || trimmedPhone) && (trimmedPhone.length > 30 || !/^(?:0|\+?84)[35789]\d{8}$/.test(trimmedPhone.replace(/[ .-]/g, '')))) {
      return setError('Nhập số điện thoại di động Việt Nam đủ 10 chữ số hoặc dùng mã +84.');
    }
    if (password.length < 8) return setError('Mật khẩu phải có ít nhất 8 ký tự.');
    if (password !== confirmation) return setError('Mật khẩu nhập lại chưa khớp.');

    if (seller && farmName.trim().length < 2) return setError('Hãy nhập tên gian hàng.');
    if (seller && farmAddress.trim().length < 5) return setError('Hãy nhập địa chỉ gian hàng đầy đủ.');
    const area = currentVietnamArea(farmArea);
    if (seller && !area) return setError(addressAreaError);
    if (seller && (banking.bank_account_name.trim().length < 2 || banking.bank_name.trim().length < 2)) {
      return setError('Hãy nhập tên chủ tài khoản và tên ngân hàng.');
    }
    if (seller && !/^[A-Za-z0-9]{6,30}$/.test(banking.bank_account_no.replace(/\s+/g, ''))) {
      return setError('Số tài khoản ngân hàng cần từ 6 đến 30 ký tự chữ hoặc số.');
    }
    if (seller && !/^\d{10}(\d{3}|-\d{3})?$/.test(banking.tax_id.trim())) {
      return setError('Mã số thuế phải gồm 10 hoặc 13 chữ số.');
    }

    setSaving(true);
    try {
      await request(seller ? '/auth/register-seller' : '/auth/register', {
        name: trimmedName, email: trimmedEmail, password,
        ...(trimmedPhone && { phone: trimmedPhone }),
        ...(seller && area && {
          farm_name: farmName.trim(), farm_address: [farmAddress.trim(), area.ward, area.province].join(', '),
          ...banking,
        }),
      });
      onRegistered(trimmedEmail);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không thể tạo tài khoản.');
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!seller || Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!saving) onBack();
      return true;
    });
    return () => subscription.remove();
  }, [seller, saving, onBack]);

  const disabled = saving || !name.trim() || !email.trim() || !password || !confirmation || (seller && (!phone.trim() || !farmName.trim() || !farmAddress.trim()));
  return (
    <View style={styles.loginPage}>
      <AuthHeader title={seller ? "Đăng ký bán hàng" : "Đăng ký"} disabled={saving} onBack={onBack} />
      <ScrollView style={styles.pageBody} contentContainerStyle={styles.loginContent} keyboardShouldPersistTaps="handled">
        <AuthBrand seller={seller} />
        <View style={styles.loginFieldRow}>
          <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/account.png')} />
          <TextInput accessibilityLabel="Họ và tên" placeholder="Họ và tên" placeholderTextColor="#64746a"
            style={[styles.loginField, styles.profileInfo]} autoComplete="name" value={name} onChangeText={setName}
            maxLength={120} editable={!saving} />
        </View>
        <View style={styles.loginFieldRow}>
          <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/auth-mail.png')} />
          <TextInput accessibilityLabel="Email" placeholder="Email" placeholderTextColor="#64746a"
            style={[styles.loginField, styles.profileInfo]} value={email} onChangeText={setEmail} autoCapitalize="none"
            autoCorrect={false} keyboardType="email-address" autoComplete="email" editable={!saving} />
        </View>
        <View style={styles.loginFieldRow}>
          <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/auth-phone.png')} />
          <TextInput accessibilityLabel={seller ? "Số điện thoại" : "Số điện thoại, không bắt buộc"}
            placeholder={seller ? "Số điện thoại" : "Số điện thoại (không bắt buộc)"}
            placeholderTextColor="#64746a" style={[styles.loginField, styles.profileInfo]} value={phone}
            onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={30} editable={!saving} />
        </View>
        <View style={styles.loginFieldRow}>
          <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/login-lock.png')} />
          <View style={styles.profileInfo}>
            <PasswordField accessibilityLabel="Mật khẩu" placeholder="Mật khẩu (ít nhất 8 ký tự)" placeholderTextColor="#64746a"
              style={styles.loginField} value={password} onChangeText={setPassword} autoComplete="new-password" editable={!saving} />
          </View>
        </View>
        <View style={styles.loginFieldRow}>
          <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/login-lock.png')} />
          <View style={styles.profileInfo}>
            <PasswordField accessibilityLabel="Nhập lại mật khẩu" placeholder="Nhập lại mật khẩu" placeholderTextColor="#64746a"
              style={styles.loginField} value={confirmation} onChangeText={setConfirmation} autoComplete="new-password"
              editable={!saving} returnKeyType="go" onSubmitEditing={() => { if (!disabled) void register(); }} />
          </View>
        </View>
        {seller && <>
          <Text accessibilityRole="header" style={styles.sellerRegistrationHeading}>Thông tin gian hàng</Text>
          <Text style={styles.muted}>Hồ sơ gian hàng sẽ được xét duyệt trước khi bạn có thể đăng bán.</Text>
          <View style={styles.loginFieldRow}>
            <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/house.png')} />
            <TextInput accessibilityLabel="Tên gian hàng" placeholder="Tên gian hàng" placeholderTextColor="#64746a"
              style={[styles.loginField, styles.profileInfo]} value={farmName} onChangeText={setFarmName}
              maxLength={180} editable={!saving} />
          </View>
          <View style={styles.loginFieldRow}>
            <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/account-location.png')} />
            <TextInput accessibilityLabel="Địa chỉ chi tiết của gian hàng" placeholder="Số nhà, đường, thôn hoặc ấp" placeholderTextColor="#64746a"
              style={[styles.loginField, styles.profileInfo]} value={farmAddress} onChangeText={setFarmAddress}
              maxLength={500} editable={!saving} />
          </View>
          <VietnamAddressFields value={farmArea} disabled={saving} onChange={setFarmArea} />
          {([
            { key: 'bank_account_name', label: 'Tên chủ tài khoản ngân hàng', max: 160 },
            { key: 'bank_name', label: 'Tên ngân hàng', max: 120 },
            { key: 'bank_account_no', label: 'Số tài khoản ngân hàng', max: 30 },
            { key: 'tax_id', label: 'Mã số thuế', max: 14 },
          ] as const).map(({ key, label, max }) => (
            <View key={key} style={styles.loginFieldRow}>
              <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor="#64746a"
                style={[styles.loginField, styles.profileInfo]} value={banking[key]} maxLength={max} editable={!saving}
                onChangeText={value => setBanking(current => ({ ...current, [key]: value }))} />
            </View>
          ))}
        </>}
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <Pressable accessibilityRole="button" disabled={disabled} style={[styles.loginPrimary, disabled && styles.loginPrimaryDisabled]}
          onPress={() => void register()}>
          <Text style={disabled ? styles.loginDisabledText : styles.buttonText}>{saving ? 'Đang tạo tài khoản…' : 'Tạo tài khoản'}</Text>
        </Pressable>
        {!seller && <SocialLogin disabled={saving} onSuccess={onSocialLogin} />}
      </ScrollView>
      <View style={styles.loginFooter}>
        <Text style={styles.muted}>Bạn đã có tài khoản?</Text>
        <Pressable accessibilityRole="button" disabled={saving} onPress={onLogin}>
          <Text style={styles.link}>Đăng nhập ngay</Text>
        </Pressable>
      </View>
    </View>
  );
}

function SocialLogin({ disabled, onSuccess }: { disabled: boolean; onSuccess: (result: LoginResult) => void }) {
  const [providers, setProviders] = useState<SocialProvider[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flow, setFlow] = useState<{ state: string; proof: string } | null>(null);
  const active = useRef(false);
  const running = useRef(false);

  useEffect(() => {
    active.current = true;
    request<{ providers: SocialProvider[] }>('/auth/social/providers').then(result => {
      if (active.current) setProviders(result.providers);
    }).catch(() => {
      if (active.current) setProviders([]);
    });
    return () => { active.current = false; };
  }, []);

  async function start(provider: SocialProvider) {
    if (running.current || disabled) return;
    running.current = true;
    Keyboard.dismiss();
    setError('');
    setBusy(true);
    try {
      const proof = Array.from(await getRandomBytesAsync(32), byte => byte.toString(16).padStart(2, '0')).join('');
      const proofHash = await digestStringAsync(CryptoDigestAlgorithm.SHA256, proof);
      const result = await request<{ state: string; url: string }>('/auth/social/' + provider + '/start', { proofHash });
      if (!active.current) return;
      await Linking.openURL(result.url);
      if (active.current) setFlow({ state: result.state, proof });
    } catch (reason) {
      if (active.current) setError(reason instanceof Error ? reason.message : 'Không thể mở xác thực.');
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }

  async function complete() {
    if (!flow || running.current || disabled) return;
    running.current = true;
    setError('');
    setBusy(true);
    try {
      const result = await request<LoginResult | { pending: true }>('/auth/social/complete', flow);
      if (!active.current) return;
      if ('pending' in result) {
        setError('Hãy xác thực trong trình duyệt rồi quay lại ứng dụng.');
        return;
      }
      setFlow(null);
      onSuccess(result);
    } catch (reason) {
      if (active.current) setError(reason instanceof Error ? reason.message : 'Không thể hoàn tất xác thực.');
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }

  useEffect(() => {
    if (!flow) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void complete();
    });
    return () => subscription.remove();
  }, [flow, disabled, onSuccess]);

  return <View style={styles.socialLogin}>
    <View style={styles.socialDivider}><View style={styles.socialRule} /><Text style={styles.muted}>Hoặc</Text><View style={styles.socialRule} /></View>
    {socialOptions.map(({ id, name, mark, color }) => {
      const unavailable = disabled || busy || !providers?.includes(id);
      return <Pressable key={id} accessibilityRole="button" disabled={unavailable}
        style={({ pressed }) => [styles.socialButton, pressed && styles.tabPressed, unavailable && styles.disabledAction]}
        onPress={() => void start(id)}>
        <Text accessible={false} style={[styles.socialMark, { color }]}>{mark}</Text>
        <Text style={styles.tabText}>Tiếp tục với {name}</Text>
      </Pressable>;
    })}
    {providers?.length === 0 && <Text style={styles.muted}>Đăng nhập bằng Google và Facebook chưa được bật.</Text>}
    {flow && <Pressable accessibilityRole="button" style={styles.socialButton} disabled={busy || disabled} onPress={() => void complete()}>
      <Text style={styles.link}>Hoàn tất xác thực</Text>
    </Pressable>}
    {busy && <ActivityIndicator accessibilityLabel="Đang xác thực" color="#126447" />}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </View>;
}

const inboxTabs = [
  { id: 'all', label: 'Tất cả', icon: require('./assets/notifications.png') },
  { id: 'order', label: 'Đơn hàng', icon: require('./assets/order-confirmed.png') },
  { id: 'payment', label: 'Thanh toán', icon: require('./assets/notification-payment.png') },
  { id: 'system', label: 'Hệ thống', icon: require('./assets/produce.png') },
] as const;
type InboxTab = (typeof inboxTabs)[number]['id'];

function inboxGroup(type: string): Exclude<InboxTab, 'all'> {
  if (type === 'payment') return 'payment';
  if (type.startsWith('order_')) return 'order';
  return 'system';
}

function BuyerInbox({ token, onBack, onCart, onLogin, onOrder, onChat, unread, onUnreadChange }: {
  token?: string; onBack: () => void; onCart: () => void; onLogin: () => void; onOrder: (id: number) => void; onChat: (conversationId: number, messageId?: number) => void;
  unread: number; onUnreadChange: (count: number) => void;
}) {
  const [tab, setTab] = useState<InboxTab>('all');
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState(Boolean(token));
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [marking, setMarking] = useState(false);
  const [opened, setOpened] = useState<InboxItem | null>(null);

  useEffect(() => {
    if (!token) {
      setItems([]);
      setLoading(false);
      setError('');
      onUnreadChange(0);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    request<InboxResponse>('/notifications', undefined, token).then(result => {
      if (!active) return;
      setItems(result.items);
      onUnreadChange(Number(result.unread_count) || 0);
    }).catch(() => {
      if (active) setError('Không tải được thông báo. Kiểm tra kết nối mạng rồi thử lại.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, reload, onUnreadChange]);

  async function markRead(id?: number) {
    if (!token || marking || loading) return;
    setMarking(true);
    setError('');
    try {
      await request(id ? `/notifications/${id}/read` : '/notifications/read-all', undefined, token, 'PATCH');
      setItems(current => current.map(item => !id || item.id === id ? { ...item, is_read: true } : item));
      onUnreadChange(id ? Math.max(0, unread - 1) : 0);
    } catch {
      setError('Không cập nhật được trạng thái đã đọc. Hãy thử tải lại thông báo.');
    } finally {
      setMarking(false);
    }
  }

  const visibleItems = token ? items.filter(item => tab === 'all' || inboxGroup(item.type) === tab) : [];
  const refresh = () => setReload(value => value + 1);

  return (
    <View style={styles.inboxPage}>
      <View style={styles.inboxTop}>
        <Pressable accessibilityRole="button" accessibilityLabel="Về trang chủ" style={styles.searchIconButton} onPress={onBack}>
          <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/search-back.png')} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Thông báo</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Giỏ hàng" style={styles.searchIconButton} onPress={onCart}>
          <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/basket.png')} />
        </Pressable>
      </View>
      <View style={styles.inboxOverview}>
        <View style={styles.sectionHeading}>
          <Text style={styles.productName}>Cập nhật mới nhất</Text>
          {!!token && (
            <Pressable accessibilityRole="button" disabled={marking || loading || !unread}
              style={(!unread || marking || loading) && styles.disabledAction} onPress={() => void markRead()}>
              <Text style={styles.link}>{marking ? 'Đang cập nhật…' : 'Đọc tất cả'}</Text>
            </Pressable>
          )}
        </View>
        <View accessibilityRole="tablist" style={styles.inboxTabs}>
          {inboxTabs.map(group => {
            const active = tab === group.id;
            const count = group.id === 'all' ? unread : items.filter(item => !item.is_read && inboxGroup(item.type) === group.id).length;
            return (
              <Pressable key={group.id} accessibilityRole="tab" accessibilityState={{ selected: active }}
                accessibilityLabel={count ? `${group.label}, ${count} chưa đọc` : group.label}
                style={[styles.inboxTab, active && styles.inboxTabActive]} onPress={() => setTab(group.id)}>
                <View style={[styles.inboxIconBox, active && styles.inboxIconActive]}>
                  <Image accessible={false} style={styles.headerShortcutIcon} source={group.icon} />
                  {count > 0 && <Text style={styles.headerCount}>{count > 99 ? '99+' : count}</Text>}
                </View>
                <Text style={[styles.inboxTabLabel, active && styles.tabText]}>{group.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {!!error && items.length > 0 && <View style={styles.inboxLoadError}>
        <Text accessibilityRole="alert" style={styles.catalogInlineError}>{error}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Tải lại thông báo" disabled={loading}
          style={styles.catalogRetry} onPress={refresh}><Text style={styles.link}>Thử lại</Text></Pressable>
      </View>}
      <FlatList data={visibleItems} keyExtractor={item => String(item.id)} style={styles.pageBody}
        refreshing={loading} onRefresh={token ? refresh : undefined}
        ListEmptyComponent={loading ? <View style={styles.catalogFeedback} accessibilityLiveRegion="polite">
          <ActivityIndicator color="#126447" />
          <Text style={styles.catalogFeedbackMessage}>Đang tải thông báo…</Text>
        </View> : error ? (
          <View style={styles.catalogFeedback}>
            <Text accessibilityRole="alert" style={styles.catalogFeedbackTitle}>Không thể hiển thị thông báo</Text>
            <Text style={styles.catalogFeedbackMessage}>{error}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Thử tải lại thông báo" style={styles.catalogRetry} onPress={refresh}>
              <Text style={styles.link}>Thử lại</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.inboxEmpty}>
            <Image accessible={false} style={styles.bottomIcon} source={require('./assets/notifications.png')} />
            <Text style={styles.productName}>{token ? 'Chưa có thông báo ở mục này' : 'Đăng nhập để xem thông báo'}</Text>
            {!token && (
              <Pressable accessibilityRole="button" style={styles.button} onPress={onLogin}>
                <Text style={styles.buttonText}>Đăng nhập</Text>
              </Pressable>
            )}
          </View>
        )}
        renderItem={({ item }) => {
          const group = inboxTabs.find(entry => entry.id === inboxGroup(item.type)) ?? inboxTabs[0];
          return (
            <Pressable accessibilityRole="button" style={[styles.inboxRow, !item.is_read && styles.unreadMessage]}
              onPress={() => { setOpened(item); if (!item.is_read) void markRead(item.id); }}>
              <View style={styles.inboxIconBox}>
                <Image accessible={false} style={styles.headerShortcutIcon} source={group.icon} />
              </View>
              <View style={styles.inboxRowContent}>
                <Text style={styles.productName}>{item.title}</Text>
                <Text style={styles.muted} numberOfLines={3}>{item.message}</Text>
                <Text style={styles.inboxTime}>{new Date(item.created_at).toLocaleString('vi-VN')}</Text>
              </View>
              {!item.is_read && <View accessibilityLabel="Chưa đọc" style={styles.inboxDot} />}
            </Pressable>
          );
        }}
      />
      {!!opened && (
        <Modal visible transparent animationType="slide" onRequestClose={() => setOpened(null)}>
          <View style={styles.filterOverlay}>
            <Pressable accessibilityRole="button" accessibilityLabel="Đóng thông báo" style={styles.filterBackdrop} onPress={() => setOpened(null)} />
            <View style={styles.filterSheet} accessibilityViewIsModal>
              <View style={styles.filterSheetHeader}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>{opened.title}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Đóng" style={styles.searchIconButton} onPress={() => setOpened(null)}>
                  <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/close.png')} />
                </Pressable>
              </View>
              <ScrollView style={styles.filterScroll} contentContainerStyle={styles.filters}>
                <Text style={styles.aiBubbleText}>{opened.message}</Text>
                <Text style={styles.inboxTime}>{new Date(opened.created_at).toLocaleString('vi-VN')}</Text>
                {!!opened.order_id && <Pressable accessibilityRole="button" style={styles.button} onPress={() => {
                  if (opened.order_id) { setOpened(null); onOrder(opened.order_id); }
                }}><Text style={styles.buttonText}>Xem đơn hàng</Text></Pressable>}
                {!!opened.conversation_id && <Pressable accessibilityRole="button" style={styles.button} onPress={() => {
                  if (opened.conversation_id) { setOpened(null); onChat(opened.conversation_id, opened.message_id ?? undefined); }
                }}><Text style={styles.buttonText}>Mở cuộc trò chuyện</Text></Pressable>}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

function BuyerProfileEditor({ token, onBack, onSaved, staffAction }: {
  token: string; onBack: () => void; onSaved: (profile: CustomerProfile) => void; staffAction?: () => void;
}) {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    request<CustomerProfile>('/auth/me', undefined, token).then(result => {
      if (!active) return;
      setProfile(result);
      setDraft({
        name: result.name ?? '', phone: result.phone ?? '', address: result.address ?? '',
        ward: result.ward ?? '', district: result.district ?? '', province: result.province ?? '',
      });
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Không tải được hồ sơ.'); });
    return () => { active = false; };
  }, [token, reload]);

  async function save() {
    if (!draft) return;
    setError('');
    setNotice('');
    if (draft.name.trim().length < 2) return setError('Họ và tên phải có ít nhất 2 ký tự.');
    if (draft.phone.trim() && !/^[+\d][\d\s.-]{7,14}$/.test(draft.phone.trim())) return setError('Số điện thoại không hợp lệ.');
    setSaving(true);
    try {
      const result = await request<CustomerProfile>('/auth/me', draft, token, 'PATCH');
      setProfile(result);
      setDraft({
        name: result.name ?? '', phone: result.phone ?? '', address: result.address ?? '',
        ward: result.ward ?? '', district: result.district ?? '', province: result.province ?? '',
      });
      onSaved(result);
      setNotice('Đã lưu hồ sơ.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không lưu được hồ sơ.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.pageBody}>
      <MobileSectionHeader title="Hồ sơ của tôi" disabled={saving} onBack={onBack} />
      <ScrollView style={styles.pageBody} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {profile && draft ? (
          <View style={styles.card}>
            {!!staffAction && <Pressable accessibilityRole="button" style={styles.outlineButton} onPress={staffAction}><Text style={styles.link}>Xử lý khiếu nại AgriSmart</Text></Pressable>}
            <Text style={styles.muted}>{profile.email}</Text>
            {profileFields.map(({ key, label, maxLength }) => (
              <View key={key} style={styles.filterGroup}>
                <Text style={styles.productName}>{label}</Text>
                <TextInput accessibilityLabel={label} style={styles.input} value={draft[key]}
                  maxLength={maxLength} keyboardType={key === 'phone' ? 'phone-pad' : 'default'}
                  editable={!saving} onChangeText={value => { setNotice(''); setDraft({ ...draft, [key]: value }); }} />
              </View>
            ))}
            <Pressable accessibilityRole="button" style={styles.button} disabled={saving} onPress={() => void save()}>
              <Text style={styles.buttonText}>{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</Text>
            </Pressable>
          </View>
        ) : !error && <ActivityIndicator color="#126447" />}
        {!!error && <FeedbackBanner tone="error" message={error} />}
        {!draft && !!error && (
          <Pressable accessibilityRole="button" onPress={() => { setError(''); setReload(value => value + 1); }}>
            <Text style={styles.link}>Thử lại</Text>
          </Pressable>
        )}
        {!!notice && <FeedbackBanner tone="success" message={notice} />}
      </ScrollView>
    </View>
  );
}

type MobileStaffCase = Complaint & { customer_name: string; priority?: string; assigned_to?: number | null; assignee_name?: string | null };
function MobileStaffComplaints({ token, onBack }: { token: string; onBack: () => void }) {
  const [cases, setCases] = useState<MobileStaffCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('open');
  const [priorityDraft, setPriorityDraft] = useState<Record<number, string>>({});
  const [assigneeDraft, setAssigneeDraft] = useState<Record<number, string>>({});
  const [responseDraft, setResponseDraft] = useState<Record<number, string>>({});
  const [internalDraft, setInternalDraft] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [statusDraft, setStatusDraft] = useState<Record<number, string>>({});
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true; setLoading(true); setError('');
    request<MobileStaffCase[]>('/complaints', undefined, token).then(rows => { if (active) setCases(rows); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Không tải được khiếu nại.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, reload]);

  async function updateCase(id: number, endpoint: string, body: object) {
    if (busyId) return;
    setBusyId(id); setError('');
    try { await request(`/complaints/${id}/${endpoint}`, body, token, 'PATCH'); setReload(value => value + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Không cập nhật được khiếu nại.'); }
    finally { setBusyId(null); }
  }
  async function postInternal(caseId: number) {
    const body = (internalDraft[caseId] || '').trim(); if (body.length < 2 || busyId) return;
    setBusyId(caseId); setError('');
    try { await request(`/complaints/${caseId}/messages`, { body, internal_only: true }, token); setInternalDraft(value => ({ ...value, [caseId]: '' })); setReload(value => value + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Không lưu được ghi chú nội bộ.'); }
    finally { setBusyId(null); }
  }
  async function postPublic(caseId: number) {
    const note = (responseDraft[caseId] || '').trim(); const status = statusDraft[caseId] || 'investigating';
    if (!note || busyId) { if (!note) setError('Nhập phản hồi cho người mua trước khi cập nhật.'); return; }
    setBusyId(caseId); setError('');
    try { await request(`/complaints/${caseId}/status`, { status, staff_note: note }, token, 'PATCH'); setResponseDraft(value => ({ ...value, [caseId]: '' })); setReload(value => value + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Không cập nhật được trạng thái.'); }
    finally { setBusyId(null); }
  }
  async function openEvidence(item: MobileStaffCase, file: NonNullable<MobileStaffCase['attachments']>[number]) {
    if (!FileSystem.cacheDirectory) return;
    try { const extension = file.file_name.split('.').pop()?.replace(/[^a-z0-9]/gi, '') || 'file'; const path = `${FileSystem.cacheDirectory}staff-complaint-${item.id}-${file.id}.${extension}`; const result = await FileSystem.downloadAsync(`${apiUrl}/complaints/${item.id}/attachments/${file.id}`, path, { headers: { Authorization: `Bearer ${token}` } }); if (result.status < 200 || result.status >= 300) throw new Error('Không tải được bằng chứng.'); if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(result.uri, { mimeType: file.mime_type, dialogTitle: file.file_name }); else Alert.alert('Đã tải tệp', result.uri); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Không mở được bằng chứng.'); }
  }
  const term = query.trim().toLocaleLowerCase('vi-VN');
  const active = ['submitted','investigating','needs_info','undetermined'];
  const visible = cases.filter(item => (statusFilter === 'all' || (statusFilter === 'open' ? active.includes(item.status) : item.status === statusFilter))
    && [String(item.id), String(item.order_id), item.customer_name, item.product_name, item.issue_type].some(value => String(value || '').toLocaleLowerCase('vi-VN').includes(term)));
  const priorities = [{ id: 'urgent', label: 'Khẩn cấp' }, { id: 'high', label: 'Cao' }, { id: 'normal', label: 'Bình thường' }, { id: 'low', label: 'Thấp' }];
  return <View style={styles.pageBody}><MobileSectionHeader title="Xử lý khiếu nại" onBack={onBack} />
    <ScrollView style={styles.pageBody} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TextInput accessibilityLabel="Tìm khiếu nại" placeholder="Mã hồ sơ, đơn hàng, người mua" value={query} onChangeText={setQuery} style={styles.input} />
      <FilterOptions label="Lọc hồ sơ" options={[{ id: 'open', label: 'Cần xử lý' }, { id: 'all', label: 'Tất cả' }, ...Object.entries(complaintStatus).map(([id, label]) => ({ id, label }))]} selected={[statusFilter]} onSelect={setStatusFilter} />
      {!!error && <FeedbackBanner tone="error" message={error} />}
      {loading ? <ActivityIndicator color="#126447" /> : !visible.length ? <Text style={styles.muted}>Không có hồ sơ phù hợp.</Text> : visible.map(item => <View key={item.id} style={styles.card}>
        <View style={styles.sectionHeading}><Text style={styles.productName}>#{item.id} · Đơn #{item.order_id}</Text><Text style={styles.orderStatusPill}>{complaintStatus[item.status] || item.status}</Text></View>
        <Text style={styles.muted}>{item.customer_name} · {item.issue_type}{item.product_name ? ` · ${item.product_name}` : ''}</Text><Text style={styles.aiBubbleText}>{item.description}</Text>
        <Text style={[styles.muted, item.due_at && new Date(item.due_at).getTime() < Date.now() ? styles.error : undefined]}>Hạn xử lý · {item.due_at ? new Date(item.due_at).toLocaleString('vi-VN') : 'Chưa đặt'} · {item.assignee_name || (item.assigned_to ? `NV #${item.assigned_to}` : 'Chưa phân công')}</Text>
        <View style={styles.complaintTimeline}>{item.timeline?.map(event => <Text key={event.id} style={styles.tinyMuted}>{new Date(event.created_at).toLocaleString('vi-VN')} · {event.status_to ? complaintStatus[event.status_to] || event.status_to : event.note || event.event_type}</Text>)}</View>
        {!!item.attachments?.length && item.attachments.map(file => <Pressable key={file.id} accessibilityRole="button" style={styles.complaintFileRow} onPress={() => void openEvidence(item, file)}><Text style={styles.link}>{file.file_name} · Mở bằng chứng</Text><Text style={styles.tinyMuted}>{(Number(file.file_size) / 1048576).toFixed(1)} MB</Text></Pressable>)}
        {!!item.messages?.length && <View style={styles.complaintMessages}>{item.messages.map(message => <Text key={message.id} style={styles.aiBubbleText}><Text style={styles.complaintSender}>{message.internal_only ? 'NỘI BỘ · ' : ''}{message.sender_name}: </Text>{message.body}</Text>)}</View>}
        <View style={styles.complaintEvidenceButtons}>
          <View style={styles.prioritySelect}>{priorities.map(value => <Pressable key={value.id} accessibilityRole="button" accessibilityState={{ selected: (priorityDraft[item.id] || item.priority || 'normal') === value.id }} style={[styles.filterOption, (priorityDraft[item.id] || item.priority || 'normal') === value.id && styles.filterOptionActive]} onPress={() => setPriorityDraft(current => ({ ...current, [item.id]: value.id }))}><Text style={styles.tabText}>{value.label}</Text></Pressable>)}</View>
          <TextInput accessibilityLabel="ID nhân viên nhận xử lý" placeholder="ID nhân viên" keyboardType="number-pad" value={assigneeDraft[item.id] ?? (item.assigned_to ? String(item.assigned_to) : '')} onChangeText={value => setAssigneeDraft(current => ({ ...current, [item.id]: value.replace(/\D/g, '') }))} style={[styles.input, styles.staffIdInput]} />
          <Pressable accessibilityRole="button" style={styles.outlineButton} disabled={busyId === item.id} onPress={() => void updateCase(item.id, 'priority', { priority: priorityDraft[item.id] || item.priority || 'normal' })}><Text style={styles.link}>Lưu mức ưu tiên</Text></Pressable>
          <Pressable accessibilityRole="button" style={styles.outlineButton} disabled={busyId === item.id} onPress={() => void updateCase(item.id, 'assign', { assigned_to: (assigneeDraft[item.id] ?? (item.assigned_to ? String(item.assigned_to) : '')).trim() || null })}><Text style={styles.link}>Giao hồ sơ</Text></Pressable>
        </View>
        {!['resolved','rejected'].includes(item.status) && <>
          <TextInput accessibilityLabel="Phản hồi công khai cho người mua" placeholder="Phản hồi cho người mua; nhập lý do nếu cần bổ sung/từ chối" value={responseDraft[item.id] || ''} onChangeText={value => setResponseDraft(current => ({ ...current, [item.id]: value }))} style={styles.input} multiline maxLength={5000} />
          <View style={styles.complaintEvidenceButtons}><View style={styles.prioritySelect}>{[['investigating','Đang xác minh'],['needs_info','Cần bổ sung'],['resolved','Đã xử lý'],['rejected','Từ chối'],['undetermined','Chưa rõ nguyên nhân']].map(([value,label]) => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: (statusDraft[item.id] || item.status) === value }} style={[styles.filterOption, (statusDraft[item.id] || item.status) === value && styles.filterOptionActive]} onPress={() => setStatusDraft(current => ({ ...current, [item.id]: value }))}><Text style={styles.tabText}>{label}</Text></Pressable>)}</View><Pressable accessibilityRole="button" style={styles.button} disabled={busyId === item.id || !(responseDraft[item.id] || '').trim()} onPress={() => void postPublic(item.id)}><Text style={styles.buttonText}>{busyId === item.id ? 'Đang lưu…' : 'Gửi phản hồi & cập nhật'}</Text></Pressable></View>
          <TextInput accessibilityLabel="Ghi chú nội bộ" placeholder="Ghi chú nội bộ chỉ nhân viên thấy" value={internalDraft[item.id] || ''} onChangeText={value => setInternalDraft(current => ({ ...current, [item.id]: value }))} style={styles.input} multiline maxLength={4000} />
          <Pressable accessibilityRole="button" style={styles.outlineButton} disabled={busyId === item.id || (internalDraft[item.id] || '').trim().length < 2} onPress={() => void postInternal(item.id)}><Text style={styles.link}>{busyId === item.id ? 'Đang lưu…' : 'Lưu ghi chú nội bộ'}</Text></Pressable>
        </>}
      </View>)}
      <Pressable accessibilityRole="button" style={styles.outlineButton} onPress={() => setReload(value => value + 1)}><Text style={styles.link}>Tải lại</Text></Pressable>
    </ScrollView>
  </View>;
}

function BuyerPasswordSettings({ token, onBack }: { token: string; onBack: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setFeedback(null);
    if (!current || next.length < 8 || next === current || next !== confirmation) {
      setFeedback({ error: true, text: 'Nhập mật khẩu hiện tại và mật khẩu mới khác mật khẩu cũ, có ít nhất 8 ký tự và khớp với ô xác nhận.' });
      return;
    }
    setSaving(true);
    try {
      await request('/security/password', { current_password: current, new_password: next }, token, 'PATCH');
      setCurrent('');
      setNext('');
      setConfirmation('');
      setFeedback({ error: false, text: 'Đã đổi mật khẩu.' });
    } catch (reason) {
      setFeedback({ error: true, text: reason instanceof Error ? reason.message : 'Không đổi được mật khẩu.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.pageBody}>
      <MobileSectionHeader title="Đổi mật khẩu" disabled={saving} onBack={onBack} />
      <ScrollView style={styles.pageBody} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <PasswordField accessibilityLabel="Mật khẩu hiện tại" placeholder="Mật khẩu hiện tại" style={styles.input}
            value={current} onChangeText={setCurrent} autoComplete="current-password" editable={!saving} />
          <PasswordField accessibilityLabel="Mật khẩu mới" placeholder="Mật khẩu mới" style={styles.input}
            value={next} onChangeText={setNext} autoComplete="new-password" maxLength={128} editable={!saving} />
          <PasswordField accessibilityLabel="Xác nhận mật khẩu mới" placeholder="Xác nhận mật khẩu mới" style={styles.input}
            value={confirmation} onChangeText={setConfirmation} autoComplete="new-password" maxLength={128} editable={!saving} />
          {!!feedback && <Text accessibilityRole="alert" style={feedback.error ? styles.error : styles.price}>{feedback.text}</Text>}
          <Pressable accessibilityRole="button" style={styles.button} disabled={saving} onPress={() => void save()}>
            <Text style={styles.buttonText}>{saving ? 'Đang lưu…' : 'Đổi mật khẩu'}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const orderShortcuts = [
  { status: 'pending', label: 'Chờ xác nhận', icon: require('./assets/order-pending.png') },
  { status: 'confirmed', label: 'Chờ lấy hàng', icon: require('./assets/order-confirmed.png') },
  { status: 'shipping', label: 'Đang giao', icon: require('./assets/order-shipping.png') },
  { status: 'completed', label: 'Đánh giá', icon: require('./assets/order-review.png') },
] as const;
type OrderShortcut = (typeof orderShortcuts)[number]['status'];
type ReviewProduct = { product_id: number; product_name: string };
type ReviewDraft = { id: number; rating: number; comment: string | null; has_image?: boolean | number };

function OrderItemThumb({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState(false);
  const imageUrl = url?.startsWith('/') ? `${apiUrl?.replace(/\/api\/?$/, '') ?? ''}${url}` : url;
  return <Image accessible={false} style={styles.accountOrderThumb}
    source={imageUrl && !failed ? { uri: imageUrl } : require('./assets/product-placeholder.png')}
    resizeMode={imageUrl && !failed ? 'cover' : 'contain'} onError={() => setFailed(true)} />;
}

function BuyerOrders({ token, name, email, onLogin, onRegister, onSettings, onSecurity, onAddress,
  onShop, onCart, onMessages, onTrace, onOrder, onLogout, onSaved, onPoints }: {
  onPoints: () => void;
  onSaved: () => void;
  token?: string; name?: string; email?: string; onLogin: () => void; onRegister: () => void;
  onSettings: () => void; onSecurity: () => void; onAddress: () => void; onShop: () => void; onCart: () => void;
  onMessages: () => void; onTrace: () => void; onOrder: (id: number) => void; onLogout: () => void;
}) {
  const [orderView, setOrderView] = useState<OrderShortcut | 'all' | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [publicId, setPublicId] = useState("");
  useEffect(() => {
    if (!token) return;
    let active = true;
    void request<CustomerProfile>('/auth/me', undefined, token)
      .then(profile => { if (active) setPublicId(profile.public_id); }).catch(() => {});
    return () => { active = false; };
  }, [token]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [review, setReview] = useState<ReviewProduct | null>(null);

  useEffect(() => {
    if (!token || !orderView) return;
    let active = true;
    setLoading(true);
    setError('');
    const query = orderView === 'all' ? '' : `&status=${orderView}`;
    request<Order[]>(`/orders?view=buyer${query}`, undefined, token)
      .then(data => { if (active) setOrders(data); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Không tải được đơn mua.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [orderView, token, reload]);

  function openOrders(view: OrderShortcut | 'all') {
    if (!token) { onLogin(); return; }
    if (orderView === view) return;
    setOrders([]);
    setError('');
    setLoading(true);
    setOrderView(view);
  }

  if (orderView && token) {
    const refresh = () => setReload(value => value + 1);
    const selectedStatusLabel = orderView === 'all' ? '' : orderStatus[orderView] ?? 'trạng thái này';
    return (
      <View style={styles.pageBody}>
        <MobileSectionHeader title="Đơn mua" onBack={() => setOrderView(null)} />
        <ScrollView horizontal style={styles.orderFilters} contentContainerStyle={styles.orderFilterContent}
          showsHorizontalScrollIndicator={false}>
          {[{ status: 'all' as const, label: 'Tất cả' }, ...orderShortcuts].map(item => (
            <Pressable key={item.status} accessibilityRole="button" accessibilityState={{ selected: orderView === item.status }}
              style={[styles.searchPill, orderView === item.status && styles.orderFilterActive]} onPress={() => openOrders(item.status)}>
              <Text style={styles.tabText}>{item.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <FlatList data={orders} keyExtractor={order => String(order.id)} contentContainerStyle={styles.content}
          refreshing={loading} onRefresh={refresh}
          ListHeaderComponent={error && orders.length > 0 ? (
            <View style={styles.listHeader}>
              <Text accessibilityRole="alert" style={styles.catalogInlineError}>Không thể cập nhật đơn hàng. Kiểm tra kết nối rồi thử lại.</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Thử tải lại đơn hàng" style={styles.catalogRetry} onPress={refresh}>
                <Text style={styles.link}>Thử lại</Text>
              </Pressable>
            </View>
          ) : undefined}
          ListEmptyComponent={loading ? (
            <View style={styles.catalogFeedback} accessibilityLiveRegion="polite">
              <ActivityIndicator color="#126447" />
              <Text style={styles.catalogFeedbackMessage}>Đang tải đơn mua của bạn…</Text>
            </View>
          ) : error ? (
            <View style={styles.catalogFeedback}>
              <Text accessibilityRole="alert" style={styles.catalogFeedbackTitle}>Không tải được đơn mua</Text>
              <Text style={styles.catalogFeedbackMessage}>Kiểm tra kết nối mạng rồi thử tải lại.</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Thử lại tải đơn mua" style={styles.catalogRetry} onPress={refresh}>
                <Text style={styles.link}>Thử lại</Text>
              </Pressable>
            </View>
          ) : (
            <View style={[styles.card, styles.emptyOrders]}>
              <Text style={styles.product}>{orderView === 'all' ? 'Bạn chưa có đơn mua nào' : `Chưa có đơn ở trạng thái “${selectedStatusLabel}”`}</Text>
              <Text style={[styles.muted, { textAlign: 'center' }]}>{orderView === 'all'
                ? 'Các đơn hàng bạn đặt sẽ xuất hiện tại đây.'
                : 'Đơn hàng sẽ xuất hiện tại đây khi chuyển sang trạng thái này.'}</Text>
              {orderView === 'all' ? (
                <Pressable accessibilityRole="button" onPress={onShop} style={styles.button}>
                  <Text style={styles.buttonText}>Khám phá nông sản</Text>
                </Pressable>
              ) : (
                <Pressable accessibilityRole="button" style={styles.catalogRetry} onPress={() => openOrders('all')}>
                  <Text style={styles.link}>Xem tất cả đơn hàng</Text>
                </Pressable>
              )}
            </View>
          )}
          renderItem={({ item: order }) => (
            <View style={[styles.card, styles.accountOrderCard]}>
              <View style={styles.sectionHeading}>
                <Pressable accessibilityRole="button" onPress={() => onOrder(order.id)}>
                  <Text style={styles.accountOrderId}>Đơn #{order.id} ›</Text>
                </Pressable>
                <Text style={[styles.orderStatusPill, order.status === 'pending' ? styles.orderBadgePending
                  : order.status === 'confirmed' ? styles.orderBadgeConfirmed
                    : order.status === 'shipping' ? styles.orderBadgeShipping
                      : order.status === 'completed' ? styles.orderBadgeCompleted : order.status === 'cancelled' ? styles.orderBadgeCancelled : null]}>
                  {orderStatus[order.status] ?? order.status}
                </Text>
              </View>
              <Text style={styles.accountOrderMeta}>{new Date(order.created_at).toLocaleString('vi-VN')}
                {order.payment_method ? ` · ${statusLabel(PAYMENT_METHOD_LABELS, order.payment_method)}` : ''}
                {order.payment_status ? ` · ${order.status === 'cancelled' && order.payment_status === 'paid' ? 'Chờ hoàn tiền' : statusLabel(PAYMENT_STATUS_LABELS, order.payment_status)}` : ''}
              </Text>
              {order.status === 'cancelled' && !!order.cancellation_reason && <Text style={styles.accountOrderNotice}>Lý do hủy · {order.cancellation_reason}</Text>}
              {order.status !== 'cancelled' && order.payment_method === 'banking' && order.payment_status === 'unpaid' && !!order.bank_transfer_claimed_at &&
                <Text style={styles.accountOrderNotice}>Đã báo chuyển khoản · Đang chờ đối soát</Text>}
              <View style={styles.accountOrderItems}>
                {order.items.map((item, index) => (
                  <View key={`${item.product_id}-${index}`} style={styles.accountOrderProduct}>
                    <OrderItemThumb url={item.image_url} />
                    <View style={styles.profileInfo}>
                      <Text style={styles.accountOrderProductName} numberOfLines={2}>{item.product_name}</Text>
                      <Text style={styles.muted}>{item.quantity} sản phẩm</Text>
                    </View>
                    {order.status === 'completed' && item.product_id > 0 && (
                      <Pressable accessibilityRole="button" accessibilityLabel={`Đánh giá ${item.product_name}`} onPress={() => setReview(item)}>
                        <Text style={styles.link}>Đánh giá</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
              </View>
              <View style={styles.accountOrderFooter}>
                <View>
                  <Text style={styles.muted}>Tổng cộng</Text>
                  <Text style={styles.accountOrderTotal}>{price.format(order.total)}</Text>
                </View>
                <Pressable accessibilityRole="button" style={styles.accountOrderTrack} onPress={() => onOrder(order.id)}>
                  <Image accessible={false} style={styles.accountOrderTrackIcon} source={require('./assets/order-shipping.png')} />
                  <Text style={styles.accountOrderTrackText}>Theo dõi</Text>
                </Pressable>
              </View>
            </View>
          )}
        />
        {review && <BuyerReviewSheet product={review} token={token} onClose={() => setReview(null)} />}
      </View>
    );
  }

  return (
    <View style={styles.pageBody}>
      <MobileSectionHeader title="Tài khoản" icon={require('./assets/account.png')} />
      <ScrollView style={styles.pageBody} contentContainerStyle={styles.content}>
        <View style={styles.accountHero}>
          <View style={styles.profileCard}>
            <View style={styles.avatar}>
              {name ? <Text style={styles.avatarText}>{Array.from(name.trim())[0]?.toLocaleUpperCase('vi-VN') || 'A'}</Text>
                : <Image accessible={false} style={styles.bottomIcon} source={require('./assets/account.png')} />}
            </View>
            <View style={styles.profileInfo}>
              <Text accessibilityRole="header" style={styles.accountHeroName}>{name || 'Khách'}</Text>
              <Text style={styles.accountHeroMeta}>{email || 'Chưa đăng nhập'}</Text>
              {!!publicId && <Text selectable style={styles.accountHeroMeta}>{publicId}</Text>}
            </View>
            <AccountShortcut icon={require('./assets/account-settings.png')} label="Thiết lập tài khoản" onPress={onSettings} iconOnly />
            <AccountShortcut icon={require('./assets/basket.png')} label="Giỏ hàng" onPress={onCart} iconOnly />
            <AccountShortcut icon={require('./assets/messages.png')} label="Tin nhắn" onPress={onMessages} iconOnly />
          </View>
          {!token && (
            <View style={styles.accountActions}>
              <Pressable accessibilityRole="button" style={styles.accountLogin} onPress={onLogin}>
                <Text style={styles.tabText}>Đăng nhập</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={styles.accountRegister} onPress={onRegister}>
                <Text style={styles.buttonText}>Đăng ký</Text>
              </Pressable>
            </View>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.sectionHeading}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Đơn mua</Text>
            <Pressable accessibilityRole="button" onPress={() => openOrders('all')}>
              <View style={styles.inlineAction}>
                <Text style={styles.link}>Lịch sử mua hàng</Text>
                <Image accessible={false} style={styles.inlineIcon} source={require('./assets/chevron-right.png')} />
              </View>
            </Pressable>
          </View>
          <View style={styles.accountShortcuts}>
            {orderShortcuts.map(item => (
              <AccountShortcut key={item.status} icon={item.icon} label={item.label} onPress={() => openOrders(item.status)} />
            ))}
          </View>
        </View>

        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Tiện ích của tôi</Text>
          <View style={styles.accountShortcuts}>
            <AccountShortcut icon={require('./assets/review-filled.png')} label="Đã lưu" onPress={onSaved} />
            <AccountShortcut icon={require('./assets/account-location.png')} label="Địa chỉ nhận hàng" onPress={onAddress} />
            <AccountShortcut icon={require('./assets/account-settings.png')} label="Đổi mật khẩu" onPress={onSecurity} />
            <AccountShortcut icon={require('./assets/scan.png')} label="Quét QR" onPress={onTrace} />
            <AccountShortcut icon={require('./assets/messages.png')} label="Tin nhắn" onPress={onMessages} />
          </View>
          <SettingsRow label="Điểm AgriSmart" onPress={onPoints} />
        </View>
        {!!token && (
          <Pressable accessibilityRole="button" onPress={onLogout} style={styles.logoutAction}>
            <Text style={styles.link}>Đăng xuất</Text>
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

function AccountShortcut({ icon, label, onPress, iconOnly = false }: {
  icon: number; label: string; onPress: () => void; iconOnly?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={iconOnly ? styles.accountHeroShortcut : styles.accountShortcut}>
      <Image accessible={false} style={styles.bottomIcon} source={icon} />
      {!iconOnly && <Text style={styles.accountShortcutLabel}>{label}</Text>}
    </Pressable>
  );
}

function BuyerReviewSheet({ token, product, onClose }: {
  token: string; product: ReviewProduct; onClose: () => void;
}) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [storedImageUrl, setStoredImageUrl] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<AiAttachment | null | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    request<ReviewDraft | null>(`/reviews/mine/${product.product_id}`, undefined, token).then(result => {
      if (!active) return;
      setRating(result?.rating ?? 0);
      setComment(result?.comment ?? '');
      setStoredImageUrl(result?.has_image && apiUrl
        ? `${apiUrl}/products/${product.product_id}/reviews/${result.id}/image` : null);
      setReady(true);
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Không tải được đánh giá.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [product.product_id, token, reload]);

  async function pickImage() {
    if (picking || saving) return;
    setPicking(true);
    setError('');
    try {
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.65 });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset?.base64) throw new Error('Không đọc được ảnh đã chọn.');
      if (asset.base64.length > Math.ceil(4 * 1024 * 1024 / 3) * 4) throw new Error('Hãy chọn ảnh nhỏ hơn 4 MB.');
      setAttachment({ uri: asset.uri, data: asset.base64 });
      setNotice('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không mở được thư viện ảnh.');
    } finally {
      setPicking(false);
    }
  }

  const preview = attachment === undefined ? storedImageUrl : attachment?.uri;
  async function save() {
    if (!ready || !rating || saving || picking) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await request(`/products/${product.product_id}/reviews`, {
        rating, comment: comment.trim(),
        ...(attachment !== undefined && { image: attachment ? { mimeType: 'image/jpeg', data: attachment.data } : null }),
      }, token, 'POST', 20000);
      setNotice('Đã lưu đánh giá.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không lưu được đánh giá.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => { if (!saving) onClose(); }}>
      <KeyboardAvoidingView style={styles.filterOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng đánh giá" style={styles.filterBackdrop} disabled={saving} onPress={onClose} />
        <View style={styles.filterSheet} accessibilityViewIsModal>
          <View style={styles.filterSheetHeader}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Đánh giá sản phẩm</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Đóng" style={styles.searchIconButton} disabled={saving} onPress={onClose}>
                <Image accessible={false} style={styles.headerShortcutIcon} source={require('./assets/close.png')} />
              </Pressable>
          </View>
          <ScrollView style={styles.filterScroll} contentContainerStyle={styles.filters} keyboardShouldPersistTaps="handled">
            <Text style={styles.productName}>{product.product_name}</Text>
            {loading && <ActivityIndicator color="#126447" />}
            {ready && (
              <>
                <View style={styles.accountShortcuts}>
                  {[1, 2, 3, 4, 5].map(score => (
                    <Pressable key={score} accessibilityRole="button" accessibilityLabel={`${score} sao`}
                      accessibilityState={{ selected: rating === score }} disabled={saving}
                      style={styles.accountShortcut} onPress={() => { setRating(score); setNotice(''); }}>
                      <Image accessible={false} style={styles.reviewStar} source={score <= rating ? require('./assets/review-filled.png') : require('./assets/order-review.png')} />
                    </Pressable>
                  ))}
                </View>
                <TextInput accessibilityLabel="Nhận xét" placeholder="Nhận xét của bạn" style={styles.input}
                  multiline maxLength={2000} editable={!saving} value={comment}
                  onChangeText={value => { setComment(value); setNotice(''); }} />
                {!!preview && (
                  <View style={styles.detailSelection}>
                    <Image accessibilityLabel="Ảnh nhận xét" style={styles.reviewImage} resizeMode="cover" source={{ uri: preview }} />
                    <Pressable accessibilityRole="button" disabled={saving || picking}
                      onPress={() => { setAttachment(null); setNotice(''); }}><Text style={styles.link}>Bỏ ảnh</Text></Pressable>
                  </View>
                )}
                <Pressable accessibilityRole="button" disabled={saving || picking} style={styles.filterToggle} onPress={() => void pickImage()}>
                  <Text style={styles.tabText}>{preview ? 'Đổi ảnh' : 'Thêm ảnh đánh giá'}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={!rating || saving || picking}
                  style={[styles.button, (!rating || saving || picking) && styles.disabledAction]} onPress={() => void save()}>
                  <Text style={styles.buttonText}>{saving ? 'Đang lưu…' : 'Lưu đánh giá'}</Text>
                </Pressable>
              </>
            )}
            {!!error && <FeedbackBanner tone="error" message={error} />}
            {!!error && !ready && (
              <Pressable accessibilityRole="button" onPress={() => { setError(''); setLoading(true); setReload(value => value + 1); }}>
                <Text style={styles.link}>Thử lại</Text>
              </Pressable>
            )}
            {!!notice && <FeedbackBanner tone="success" message={notice} />}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fafaf9' },
  startupScreen: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f4faf3' },
  startupBrand: { alignItems: 'center', gap: 8 },
  startupMark: { width: 84, height: 84, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: '#dcefe0' },
  startupIcon: { width: 58, height: 58 },
  startupWordmark: { color: '#14532d', fontSize: 40, fontWeight: '900', letterSpacing: -1 },
  startupVariant: { color: '#315440', fontSize: 16, fontWeight: '600' },
  startupProgress: { position: 'absolute', bottom: '14%', gap: 9, alignItems: 'center' },

  header: { paddingTop: Platform.OS === 'ios' ? 64 : 48, paddingBottom: 10, paddingHorizontal: 16,
    backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e7e5e4', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sellerWelcome: { flexGrow: 1, paddingTop: Platform.OS === 'ios' ? 68 : 50, paddingBottom: 32, paddingHorizontal: 22, gap: 20 },
  sellerWelcomeBrand: { alignItems: 'flex-start' },
  sellerWelcomeHero: { borderRadius: 24, padding: 24, gap: 12, backgroundColor: '#14532d' },
  sellerWelcomeTitle: { color: '#fff', fontSize: 30, lineHeight: 37, fontWeight: '800' },
  sellerWelcomeDescription: { color: '#e6f5e7', fontSize: 16, lineHeight: 24 },
  sellerWelcomeFeatures: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  sellerWelcomeFeature: { flex: 1, alignItems: 'center', gap: 8, paddingVertical: 8 },
  sellerWelcomeIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: '#fff3cc', alignItems: 'center', justifyContent: 'center' },
  sellerWelcomeFeatureText: { color: '#19362a', textAlign: 'center', fontWeight: '600', fontSize: 13 },
  sellerWelcomeActions: { marginTop: 'auto', gap: 10 },
  sellerWelcomeSecondary: { minHeight: 46, borderWidth: 1, borderColor: '#a5c0aa', borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  sellerRegistrationHeading: { color: '#19362a', fontSize: 17, fontWeight: '700', marginTop: 12 },
  loginPage: { flex: 1, backgroundColor: '#fff' },
  loginHeader: { paddingTop: Platform.OS === 'ios' ? 55 : 38, paddingHorizontal: 12, paddingBottom: 5,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: '#e7e5e4' },
  loginHeaderSpacer: { width: 44 },
  loginHeading: { color: '#19362a', fontSize: 21, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  loginContent: { paddingHorizontal: 22, paddingTop: 26, paddingBottom: 20, gap: 10 },
  loginBrand: { alignItems: 'center', gap: 8, marginBottom: 13 },
  loginBrandIcon: { width: 58, height: 58, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#e9f6e9' },
  loginSprout: { width: 34, height: 34 },
  loginFieldRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, minHeight: 48,
    borderBottomWidth: 1, borderBottomColor: '#c8d5c7' },
  loginField: { color: '#19362a', fontSize: 16, minHeight: 48, paddingVertical: 10 },
  loginPrimary: { backgroundColor: agriTheme.color.primary, borderRadius: agriTheme.control.radius, minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  loginPrimaryDisabled: { backgroundColor: '#e8eee8' },
  loginDisabledText: { color: '#53655a', fontWeight: '700' },
  loginFooter: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', columnGap: 5,
    paddingHorizontal: 12, paddingTop: 8, paddingBottom: Platform.OS === 'ios' ? 24 : 10, backgroundColor: '#eef8ed' },
  buyerTopInset: { height: Platform.OS === 'ios' ? 58 : 40, backgroundColor: '#fff' },
  headerSearch: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f7faf6' },
  searchPageHeader: { paddingTop: Platform.OS === 'ios' ? 58 : 42, paddingHorizontal: 14, paddingBottom: 10, backgroundColor: '#fff' },
  searchBox: { borderWidth: 1, borderColor: '#9dc0a0', borderRadius: 15, padding: 6, backgroundColor: '#fff' },
  searchIconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  searchSubmitIcon: { width: 22, height: 22, tintColor: '#fff' },
  searchPageInput: { color: '#19362a', flex: 1, minHeight: 44, fontSize: 16, paddingVertical: 8, paddingRight: 8 },
  searchSubmit: { minHeight: agriTheme.control.minHeight, paddingHorizontal: 15, borderRadius: agriTheme.control.radius, backgroundColor: agriTheme.color.primary,
    alignItems: 'center', justifyContent: 'center' },
  searchSurface: { backgroundColor: '#fff' },
  searchPill: { minHeight: 38, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 13, borderRadius: 20, backgroundColor: '#eef6ed' },
  suggestionTitle: { color: '#19362a', fontSize: 14, lineHeight: 19, fontWeight: '600', textAlign: 'center', paddingVertical: 1 },
  brand: { color: '#14532d', fontSize: 22, fontWeight: '800', flexShrink: 1 },
  brandAccent: { color: '#d97706' },
  appLabel: { fontSize: 14, color: '#14532d' },
  marketHeader: { backgroundColor: '#14532d', borderBottomColor: '#14532d' },
  marketHeaderShortcut: { backgroundColor: '#276447' },
  marketHeaderIcon: { tintColor: '#fff' },
  marketPanel: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e5ebe3',
    paddingTop: 11, paddingHorizontal: 11, paddingBottom: 8 },
  marketPanelTitle: { color: '#19362a', fontSize: 17, fontWeight: '800', flexShrink: 1 },
  featuredRail: { gap: 9, paddingBottom: 3 },
  featuredTile: { width: 113, padding: 6, gap: 4, borderWidth: 1, borderColor: '#e5ebe3', borderRadius: 10 },
  featuredPhoto: { height: 77, backgroundColor: '#edf7ee', borderRadius: 7, overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center' },
  featuredPhotoFill: { height: '100%', width: '100%' },
  productImageLoading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(240, 253, 244, 0.32)' },
  featuredName: { color: '#19362a', fontSize: 12, lineHeight: 16, minHeight: 32 },
  marketProductMedia: { aspectRatio: 1 },
  hero: { backgroundColor: '#14532d', padding: 15, borderRadius: 16, gap: 2, overflow: 'hidden' },
  heroPhoto: { position: 'absolute', width: '100%', height: '100%', opacity: 0.18 },
  heroAction: { alignSelf: 'flex-start', marginTop: 12, paddingVertical: 11, paddingHorizontal: 15, backgroundColor: '#fbbf24', borderRadius: 10 },
  heroActionText: { color: '#14532d', fontWeight: '800' },
  filterOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(14, 32, 22, 0.46)' },
  imagePickerOverlay: { ...StyleSheet.absoluteFill, zIndex: 10, elevation: 10 },
  filterBackdrop: { ...StyleSheet.absoluteFill },
  filterSheet: { maxHeight: '88%', backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  filterSheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, paddingHorizontal: 16, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#e7e5e4' },
  filterScroll: { flexGrow: 0 },
  filters: { gap: 14, padding: 16 },
  filterSheetFooter: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 26 : 14, borderTopWidth: 1, borderTopColor: '#e7e5e4' },
  filterResults: { flex: 1 },
  filterGroup: { gap: 7 },
  filterOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  filterToggle: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#eef8ed' },
  catalogSortRow: { flexDirection: 'row', gap: 7, paddingVertical: 4, paddingRight: 8 },
  catalogSortPill: { minHeight: 35, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 18,
    borderWidth: 1, borderColor: '#e7e5e4', backgroundColor: '#fff' },
  catalogSortPillActive: { borderColor: '#16a34a', backgroundColor: '#16a34a' },
  catalogSortText: { color: '#57534e', fontSize: 12, fontWeight: '600' },
  catalogSortTextActive: { color: '#fff', fontWeight: '800' },
  activeFilterChips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingVertical: 4 },
  activeFilterChip: { minHeight: 31, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 16,
    borderWidth: 1, borderColor: '#bbf7d0', backgroundColor: '#f0fdf4' },
  activeFilterChipText: { color: '#166534', fontSize: 11, fontWeight: '700' },
  activeFilterClear: { color: '#15803d', fontSize: 12, fontWeight: '700', paddingHorizontal: 5, paddingVertical: 7 },
  filterOption: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 10,
    borderWidth: 1, borderColor: '#dce5d8', backgroundColor: '#fafaf9' },
  filterOptionActive: { borderColor: '#f59e0b', backgroundColor: '#fef3c7' },
  marketSection: { gap: 9, marginTop: 6 },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  sectionTitle: { color: '#19362a', fontSize: 20, fontWeight: '800', flexShrink: 1 },
  heroTitle: { color: '#fff', fontSize: 22, fontWeight: '800' },
  heroBody: { color: '#dcfce7', marginTop: 5, lineHeight: 18 },
  categories: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 5, paddingRight: 5 },
  category: { width: 70, alignItems: 'center', gap: 7 },
  categoryIcon: { width: 49, height: 49, borderRadius: 15, borderWidth: 1, borderColor: '#bbdfc3',
    backgroundColor: '#eef8ed', alignItems: 'center', justifyContent: 'center' },
  categoryIconActive: { backgroundColor: '#fef3c7', borderColor: '#f59e0b' },
  categorySymbol: { width: 25, height: 25 },
  categoryName: { fontSize: 12, lineHeight: 16, color: '#244b36', textAlign: 'center' },
  categoryNameActive: { color: '#14532d', fontWeight: '800' },
  pageBody: { flex: 1 },
  connectionBanner: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: 10,
    backgroundColor: '#fff7ed', borderBottomWidth: 1, borderBottomColor: '#fed7aa' },
  connectionCopy: { flex: 1, minWidth: 190, gap: 2 },
  connectionTitle: { color: '#9a3412', fontWeight: '800' },
  connectionMessage: { color: '#7c2d12', fontSize: 12, lineHeight: 17 },
  connectionRetry: { minWidth: 64, minHeight: 44, paddingHorizontal: 10, borderRadius: 10, backgroundColor: agriTheme.color.highlight,
    alignItems: 'center', justifyContent: 'center' },
  connectionRetryText: { color: agriTheme.color.forest, fontWeight: '800' },
  settingsContent: { paddingBottom: 20 },
  settingsGroup: { paddingHorizontal: 16, paddingTop: 17, paddingBottom: 8, color: '#52645a', fontSize: 13, fontWeight: '700' },
  settingsRow: { minHeight: 54, paddingHorizontal: 16, paddingVertical: 11, gap: 10, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5ebe3' },
  settingsAbout: { justifyContent: 'flex-start' },
  mobileSectionHeader: { minHeight: 49, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5ebe3' },
  socialLogin: { gap: 10 },
  socialDivider: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  socialRule: { flex: 1, height: 1, backgroundColor: '#dce5d8' },
  socialButton: { minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 36,
    borderRadius: 10, borderWidth: 1, borderColor: '#dce5d8', backgroundColor: '#fff' },
  socialMark: { position: 'absolute', left: 14, fontSize: 22, fontWeight: '800' },
  aiSurface: { backgroundColor: '#f5f8f4' },
  aiSettingsContent: { padding: 16, gap: 14 },
  aiSettingsGroup: { backgroundColor: '#fff', borderColor: '#dce8dd', borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  aiSettingsRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 9 },
  aiSettingsDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#dce8dd' },
  aiSettingsIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#e7f4e9', alignItems: 'center', justifyContent: 'center' },
  aiSettingsDetails: { padding: 16, gap: 12 },
  aiDataSwitch: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  aiLanding: { gap: 14 },
  aiWelcome: { gap: 8, padding: 18, borderRadius: 20, backgroundColor: '#e7f4e9' },
  aiAvatar: { width: 42, height: 42, marginBottom: 4 },
  aiPrompts: { gap: 8 },
  aiPrompt: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    paddingHorizontal: 14, paddingVertical: 9, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#dce5d8' },
  aiTyping: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  cartItem: { flexDirection: 'row', alignItems: 'flex-start', padding: 11, gap: 10 },
  cartListHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 2, paddingBottom: 4 },
  cartSelectAll: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 9, backgroundColor: '#f0fdf4' },
  cartSelectHit: { width: 28, minHeight: 67, alignItems: 'center', justifyContent: 'center' },
  cartSelectBox: { width: 20, height: 20, borderWidth: 1.5, borderColor: '#a8b9aa', borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  cartSelectBoxActive: { backgroundColor: '#16a34a', borderColor: '#16a34a' },
  cartSelectCheck: { color: '#fff', fontSize: 13, lineHeight: 16, fontWeight: '900' },
  cartItemInfo: { flex: 1, gap: 3 },
  cartItemName: { flex: 1 },
  cartDisclosure: { color: '#166534', fontSize: 10, lineHeight: 14 },
  cartQuantityGroup: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7, flexShrink: 1 },
  cartStock: { fontSize: 10, fontWeight: '700', flexShrink: 1 },
  cartStockAvailable: { color: '#15803d' },
  cartStockUnavailable: { color: '#78716c' },
  cartPhoto: { width: 67, height: 67, borderRadius: 9, backgroundColor: '#edf7ee' },
  cartEmptyIcon: { width: 40, height: 40 },
  cartSummary: { backgroundColor: '#fff', padding: 14, gap: 8, borderTopWidth: 1, borderTopColor: '#e5ebe3' },
  cartPriceRows: { gap: 7, paddingTop: 9, borderTopWidth: 1, borderTopColor: '#edf0eb' },
  cartTotalRow: { paddingTop: 8, borderTopWidth: 1, borderTopColor: '#edf0eb' },
  cartFreeShipping: { color: '#15803d', fontWeight: '700' },
  checkoutAddressChip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 12,
    borderWidth: 1, borderColor: '#e7e5e4', backgroundColor: '#fff' },
  checkoutAddressChipActive: { borderColor: '#16a34a', backgroundColor: '#f0fdf4' },
  checkoutAddressChipText: { color: '#166534', fontSize: 13, fontWeight: '700' },
  checkoutProductRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6,
    borderBottomWidth: 1, borderBottomColor: '#edf0eb' },
  checkoutProductName: { color: '#1c1917', fontSize: 13, fontWeight: '700' },
  checkoutProductPrice: { color: '#15803d', fontSize: 13, fontWeight: '800' },
  checkoutPaymentOptions: { gap: 8 },
  checkoutPaymentOption: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12,
    borderWidth: 1.5, borderColor: '#e7e5e4', borderRadius: 13, backgroundColor: '#fff' },
  checkoutPaymentOptionActive: { borderColor: '#16a34a', backgroundColor: '#f0fdf4' },
  checkoutRadio: { width: 19, height: 19, borderWidth: 1.5, borderColor: '#a8a29e', borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  checkoutRadioActive: { borderColor: '#16a34a' },
  checkoutRadioDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#16a34a' },
  checkoutPaymentIcon: { fontSize: 20 },
  checkoutPaymentTitle: { color: '#1c1917', fontSize: 13, fontWeight: '700' },
  checkoutSelectedMark: { color: '#16a34a', fontSize: 17, fontWeight: '900' },
  checkoutBankNote: { gap: 5, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#bbf7d0', backgroundColor: '#f0fdf4' },
  checkoutBankNoteTitle: { color: '#166534', fontSize: 13, fontWeight: '800' },
  checkoutFieldLabel: { color: '#57534e', fontSize: 13, fontWeight: '700', marginTop: 3 },
  checkoutTotalHint: { color: '#78716c', fontSize: 10, marginTop: 2 },
  shippingProgress: { gap: 6, padding: 10, borderRadius: 12, backgroundColor: '#eff8f0', borderWidth: 1, borderColor: '#d6ead9' },
  shippingProgressText: { color: '#14532d', fontSize: 13, fontWeight: '700' },
  shippingProgressTrack: { height: 7, overflow: 'hidden', borderRadius: 4, backgroundColor: '#dce8de' },
  shippingProgressFill: { height: '100%', borderRadius: 4, backgroundColor: agriTheme.color.primary },
  orderFilters: { flexGrow: 0, flexShrink: 0, backgroundColor: '#fff' },
  orderFilterContent: { gap: 7, padding: 10 },
  orderFilterActive: { backgroundColor: '#fef3c7' },
  orderStatusPill: { color: '#fff', backgroundColor: agriTheme.color.primary, fontSize: 12,
    paddingHorizontal: 8, paddingVertical: 5, borderRadius: agriTheme.control.radius, fontWeight: '600' },
  aiBubble: { maxWidth: '92%', borderRadius: 14, padding: 12, gap: 7 },
  aiUserBubble: { alignSelf: 'flex-end', backgroundColor: '#dcfce7' },
  aiAssistantBubble: { alignSelf: 'flex-start', backgroundColor: '#fff', borderWidth: 1, borderColor: '#dce5d8' },
  aiBubbleImage: { width: 185, height: 140, borderRadius: 9 },
  aiAttachment: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 7, backgroundColor: '#fff' },
  aiThumb: { width: 43, height: 43, borderRadius: 7 },
  aiBubbleText: { color: '#19362a', lineHeight: 21, fontSize: 15 },
  aiBoldText: { fontWeight: '700' },
  aiMessageList: { flex: 1 },
  aiError: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 6 },
  aiErrorText: { flex: 1, lineHeight: 19 },
  aiRetryButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 10, backgroundColor: '#eff8f0' },
  aiExtras: { gap: 10, backgroundColor: '#eef5ef', paddingHorizontal: 12, paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#dce8dd' },
  aiExtrasRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  aiExtraTile: { flex: 1, minHeight: 70, alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 12, backgroundColor: '#dfeee2' },
  aiComposer: { flexDirection: 'row', gap: 8, alignItems: 'flex-end', padding: 12, backgroundColor: '#fff' },
  aiInput: { flex: 1, minHeight: 44, maxHeight: 104, paddingVertical: 10 },
  aiSend: { width: 44, height: 44, borderRadius: agriTheme.control.radius, backgroundColor: agriTheme.color.primary, alignItems: 'center', justifyContent: 'center' },
  detailScroll: { gap: 7, paddingBottom: 8 },
  productThumb: { borderWidth: 2, borderColor: 'transparent', borderRadius: 11 },
  productThumbActive: { borderColor: agriTheme.color.primary },
  detailPhoto: { width: '100%', aspectRatio: 1, backgroundColor: '#eaf5eb', alignItems: 'center', justifyContent: 'center' },
  detailPhotoCounter: { position: 'absolute', right: 12, bottom: 12, minHeight: 28, justifyContent: 'center',
    paddingHorizontal: 10, borderRadius: 14, backgroundColor: 'rgba(20, 50, 34, 0.78)' },
  detailPhotoCounterText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  detailImage: { width: '100%', height: '100%' },
  detailImageLoading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(240, 253, 244, 0.3)' },
  detailPlaceholder: { width: '45%', height: '45%' },
  detailToolbar: { position: 'absolute', top: 12, left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  detailToolbarActions: { flexDirection: 'row', gap: 8 },
  detailToolbarButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(20, 50, 34, 0.74)',
    alignItems: 'center', justifyContent: 'center' },
  detailToolbarIcon: { width: 23, height: 23, tintColor: '#fff' },
  detailSection: { backgroundColor: '#fff', padding: 15, gap: 9 },
  detailReviewSheet: { height: '79%' },
  compareChoices: { gap: 7, paddingBottom: 12 },
  compareColumns: { gap: 9, paddingBottom: 9 },
  compareProductColumn: { width: 166, gap: 6, padding: 10, borderWidth: 1, borderColor: '#dce5d8', borderRadius: 12, backgroundColor: '#fff' },
  compareFactLabel: { marginTop: 5, color: '#718078', fontSize: 11, fontWeight: '700' },
  compareWarning: { marginBottom: 9, color: '#92400e', backgroundColor: '#fef3c7', borderRadius: 9, padding: 9, fontSize: 12 },
  productReviewRow: { gap: 6, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#e5ebe3' },
  verifiedPurchaseTag: { color: '#166534', backgroundColor: '#dcfce7', borderRadius: 20, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden', fontSize: 10, fontWeight: '700' },
  productSeller: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  detailCategory: { alignSelf: 'flex-start', borderRadius: 8, backgroundColor: '#f0fdf4', paddingHorizontal: 9, paddingVertical: 5 },
  detailCategoryText: { color: '#166534', fontSize: 12, fontWeight: '700' },
  detailReviewSummary: { alignSelf: 'flex-start', minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  detailReviewText: { color: '#166534', fontSize: 13, fontWeight: '600' },
  detailPriceStrip: { backgroundColor: '#f0fdf4', borderColor: '#dcfce7', borderWidth: 1, borderRadius: 12, padding: 12 },
  detailSelection: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  detailPrice: { color: '#166534', fontSize: 25, fontWeight: '800' },
  detailPriceUnit: { color: '#78716c', fontSize: 14, fontWeight: '500' },
  detailStock: { maxWidth: '47%', overflow: 'hidden', fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8 },
  detailStockAvailable: { color: '#166534', backgroundColor: '#dcfce7' },
  detailStockUnavailable: { color: '#78716c', backgroundColor: '#f5f5f4' },
  detailStockChecking: { color: '#57534e', backgroundColor: '#f5f5f4' },
  detailName: { color: '#19362a', fontSize: 22, lineHeight: 28, fontWeight: '800' },
  detailShipping: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 2 },
  detailShippingIcon: { width: 17, height: 17, tintColor: '#16a34a' },
  detailShippingText: { flex: 1, color: '#57534e', fontSize: 12, lineHeight: 17 },
  detailFact: { gap: 3, borderTopWidth: 1, borderTopColor: '#edf0eb', paddingTop: 7 },
  detailFooter: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 9, paddingBottom: Platform.OS === 'ios' ? 23 : 7,
    backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#dce5d8' },
  detailFooterCart: { width: 46, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: '#bbd6c1', alignItems: 'center', justifyContent: 'center' },
  detailCart: { flex: 1, minWidth: 0, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#fff', borderWidth: 1, borderColor: '#166534', borderRadius: 12, paddingHorizontal: 7, minHeight: 48 },
  detailAdd: { flex: 1, minWidth: 0, backgroundColor: '#166534', borderRadius: 12, minHeight: 48, paddingHorizontal: 7,
    alignItems: 'center', justifyContent: 'center' },
  detailAdded: { color: '#14532d', fontWeight: '700', textAlign: 'center', backgroundColor: '#dcfce7', padding: 6 },
  quantityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  quantityControls: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  quantityButton: { minWidth: 44, minHeight: 44, borderRadius: 10, backgroundColor: '#eef8ed', alignItems: 'center', justifyContent: 'center' },
  disabledAction: { opacity: 0.5 },
  bottomNav: { flexDirection: 'row', gap: 6, paddingTop: 6, paddingHorizontal: 12,
    paddingBottom: Platform.OS === 'ios' ? 24 : 12, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#dce5d8' },
  bottomTab: { flex: 1, alignItems: 'center', paddingVertical: 5, borderRadius: 10, minHeight: 48 },
  bottomTabActive: { backgroundColor: '#fef3c7' },
  tabPressed: { backgroundColor: '#e3efe5' },
  bottomIcon: { width: 24, height: 24 },
  scanTabIcon: { width: 29, height: 25, borderRadius: 7, backgroundColor: '#14532d', alignItems: 'center', justifyContent: 'center' },
  scanTabGlyph: { tintColor: '#fff', width: 19, height: 19 },
  bottomLabel: { color: '#14532d', fontSize: 12, fontWeight: '700' },
  suggestionMedia: { height: 138 },
  suggestionCard: { flexGrow: 0, flexBasis: '48.5%' },
  suggestionProducts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  suggestionInfo: { paddingHorizontal: 9, paddingBottom: 9, gap: 3 },
  suggestionPrice: { color: '#15803d', fontSize: 12, fontWeight: '800' },
  productRow: { gap: 12 },
  productCard: { overflow: 'hidden', flexGrow: 1, flexBasis: 0, maxWidth: '50%', borderWidth: 1,
    borderColor: '#e7e5e4', borderRadius: 16, backgroundColor: '#fff', shadowColor: '#14532d', shadowOpacity: 0.06,
    shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  productMedia: { aspectRatio: 1, backgroundColor: '#f0fdf4', alignItems: 'center', justifyContent: 'center' },
  certBadge: { position: 'absolute', left: 8, top: 8, maxWidth: '72%',
    color: '#fff', fontSize: 10, fontWeight: '700', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8 },
  certOrganic: { backgroundColor: '#16a34a' },
  certOcop: { backgroundColor: '#f59e0b' },
  certVietgap: { backgroundColor: '#0284c7' },
  certGlobalgap: { backgroundColor: '#8b5cf6' },
  certGeneric: { backgroundColor: '#14532d' },
  stockBadge: { position: 'absolute', right: 8, top: 8, maxWidth: '44%', overflow: 'hidden', borderRadius: 10,
    paddingHorizontal: 7, paddingVertical: 4, fontSize: 10, fontWeight: '800' },
  stockBadgeAvailable: { color: '#166534', backgroundColor: '#f0fdf4' },
  stockBadgeUnavailable: { color: '#78716c', backgroundColor: '#f5f5f4' },
  productMediaTabs: { flexDirection: 'row', gap: 8, padding: 12, backgroundColor: '#fff' },
  productVideoNotice: { flex: 1, alignSelf: 'stretch', justifyContent: 'center', padding: 24, backgroundColor: '#14241a' },
  productVideoText: { color: '#fff', textAlign: 'center' },
  productImage: { width: '100%', height: '100%' },
  placeholderImage: { width: 54, height: 54 },
  productInfo: { flex: 1, paddingHorizontal: 10, paddingTop: 10, paddingBottom: 11, gap: 5 },
  productOrigin: { color: '#78716c', fontSize: 11, lineHeight: 15 },
  productName: { color: '#1c1917', fontWeight: '700', fontSize: 15, lineHeight: 20 },
  productMetaRow: { minHeight: 20, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 4 },
  productRating: { color: '#57534e', fontSize: 10, fontWeight: '700' },
  productNoReviews: { color: '#a8a29e', fontSize: 10, flexShrink: 1 },
  productStock: { fontSize: 10, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  productStockAvailable: { color: '#15803d' },
  productStockUnavailable: { color: '#78716c' },
  productCardPrice: { color: '#15803d', fontSize: 16, lineHeight: 21, fontWeight: '900' },
  productCardUnit: { color: '#a8a29e', fontSize: 10, fontWeight: '500' },
  productShipping: { minHeight: 18, flexDirection: 'row', alignItems: 'center', gap: 4 },
  productShippingIcon: { width: 13, height: 13, tintColor: '#16a34a' },
  productShippingText: { flex: 1, color: '#78716c', fontSize: 9, lineHeight: 13 },
  shopActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  storeProfileCard: { overflow: 'hidden', borderRadius: 18, borderWidth: 1, borderColor: '#dce5d8', backgroundColor: '#fff' },
  storeBanner: { minHeight: 126, justifyContent: 'flex-end', overflow: 'hidden', backgroundColor: '#126447' },
  storeBannerImage: { ...StyleSheet.absoluteFill, width: undefined, height: undefined },
  storeBannerShade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(8, 60, 34, 0.72)' },
  storeBrandRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  storeLogo: { width: 58, height: 58, overflow: 'hidden', borderRadius: 29, borderWidth: 2, borderColor: '#fff', backgroundColor: '#fbbf24', alignItems: 'center', justifyContent: 'center' },
  storeLogoImage: { width: '100%', height: '100%' },
  storeTitleBlock: { flex: 1, gap: 4 },
  storeTitle: { color: '#fff', fontSize: 20, lineHeight: 25, fontWeight: '900' },
  storeSubtitle: { color: '#dcfce7', fontSize: 12, fontWeight: '600' },
  storeProfileDetails: { gap: 8, padding: 15 },
  storeVerified: { color: '#15803d', fontSize: 12, fontWeight: '800' },
  storeDescription: { color: '#57534e', fontSize: 13, lineHeight: 19 },
  storeFilters: { gap: 7, marginTop: 4, padding: 12, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e7e5e4' },
  storeFilterTitle: { color: '#19362a', fontSize: 15, fontWeight: '800' },
  storePriceFilters: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  storePriceInput: { flex: 1, minHeight: 42, paddingHorizontal: 10, paddingVertical: 7 },
  storeListToolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 2 },
  storeSwitchRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10,
    paddingHorizontal: 12, borderRadius: 12, backgroundColor: '#f7faf7' },
  storeVariantHint: { marginTop: 2, color: '#166534', fontSize: 10, lineHeight: 14, fontWeight: '700' },
  savedHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  savedTabs: { flexDirection: 'row', gap: 8, padding: 6, borderRadius: 14, borderWidth: 1, borderColor: '#e7e5e4', backgroundColor: '#fff' },
  savedTab: { minHeight: 44, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 10, paddingHorizontal: 10 },
  savedTabActive: { backgroundColor: '#15803d' },
  savedTabText: { color: '#57534e', fontSize: 13, fontWeight: '700' },
  savedTabTextActive: { color: '#fff' },
  savedTabCount: { minWidth: 22, overflow: 'hidden', borderRadius: 11, backgroundColor: '#f5f5f4', color: '#57534e', textAlign: 'center', fontSize: 11, fontWeight: '800', paddingHorizontal: 5, paddingVertical: 3 },
  savedTabCountActive: { backgroundColor: 'rgba(255,255,255,0.2)', color: '#fff' },
  savedSection: { gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#e7e5e4', backgroundColor: '#fff' },
  savedSearchRow: { flexDirection: 'row', alignItems: 'center' },
  savedSearchInput: { flex: 1, minHeight: 44 },
  savedProductCard: { gap: 4, overflow: 'hidden', borderRadius: 14, borderWidth: 1, borderColor: '#e7e5e4', backgroundColor: '#fff', padding: 4 },
  savedRemoveAction: { minHeight: 40, alignSelf: 'flex-end', justifyContent: 'center', paddingHorizontal: 12 },
  savedRemoveText: { color: '#9f332c', fontWeight: '700', fontSize: 12 },
  savedEmpty: { alignItems: 'center', gap: 8, padding: 20, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: '#bbdfc3', backgroundColor: '#f0fdf4' },
  savedEmptyIcon: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#fff' },
  savedShopCard: { gap: 5, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e7e5e4', backgroundColor: '#fff' },
  savedShopMain: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 10 },
  savedShopLogo: { width: 54, height: 54, overflow: 'hidden', borderRadius: 27, borderWidth: 1, borderColor: '#dcfce7', backgroundColor: '#f0fdf4' },
  savedShopLogoImage: { width: '100%', height: '100%' },
  savedShopInfo: { flex: 1, gap: 3 },
  savedUndoBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: '#19362a' },
  savedUndoText: { flex: 1, color: '#fff', fontSize: 12, fontWeight: '600' },
  savedUndoButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#fff' },
  savedUndoButtonText: { color: '#166534', fontWeight: '800' },
  storeFeatured: { gap: 8, marginTop: 5 },
  storeFeaturedRow: { gap: 9, paddingRight: 6 },
  storeFeaturedCard: { width: 138, minHeight: 176, overflow: 'hidden', borderRadius: 12, borderWidth: 1, borderColor: '#e7e5e4', backgroundColor: '#fff', paddingBottom: 8 },
  storeFeaturedImage: { width: '100%', height: 104, backgroundColor: '#f5f5f4' },
  storeFeaturedName: { marginHorizontal: 8, marginTop: 7, color: '#292524', fontSize: 12, fontWeight: '700' },
  storeFeaturedPrice: { marginHorizontal: 8, marginTop: 4, color: '#15803d', fontSize: 11, fontWeight: '800' },
  storePromotion: { minWidth: 154, padding: 10, borderRadius: 12, borderColor: '#fde68a', borderWidth: 1, backgroundColor: '#fffbeb' },
  storePromotionDiscount: { color: '#166534', fontSize: 14, fontWeight: '900' },
  storePromotionCode: { marginTop: 3, color: '#292524', fontSize: 12, fontWeight: '700' },
  headerShortcut: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eef8ed' },
  headerShortcutIcon: { width: 22, height: 22 },
  headerCount: { position: 'absolute', top: -4, right: -4, minWidth: 18, paddingHorizontal: 3, borderRadius: 9,
    backgroundColor: '#fbbf24', color: '#14532d', fontSize: 10, fontWeight: '800', textAlign: 'center' },
  inboxPage: { flex: 1, backgroundColor: '#fff' },
  inboxTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12,
    paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: '#e7e5e4' },
  inboxOverview: { paddingHorizontal: 14, paddingTop: 8, borderBottomWidth: 1, borderBottomColor: '#e7e5e4' },
  inboxTabs: { flexDirection: 'row', gap: 4 },
  inboxTab: { flex: 1, minHeight: 75, paddingVertical: 7, alignItems: 'center', gap: 5,
    borderBottomWidth: 2, borderBottomColor: 'transparent' },
  inboxTabActive: { borderBottomColor: '#d9970d', backgroundColor: '#fffbeb' },
  inboxTabLabel: { color: '#52645a', fontSize: 12, textAlign: 'center' },
  inboxIconBox: { width: 38, height: 38, borderRadius: 10, backgroundColor: '#edf7ee',
    alignItems: 'center', justifyContent: 'center' },
  inboxIconActive: { backgroundColor: '#fef3c7' },
  inboxRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 14, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: '#e7e5e4' },
  inboxRowContent: { flex: 1, gap: 4 },
  inboxTime: { color: '#68756c', fontSize: 12 },
  inboxDot: { width: 8, height: 8, marginTop: 7, borderRadius: 4, backgroundColor: '#d9970d' },
  inboxLoadError: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, backgroundColor: '#fff8f6' },
  inboxEmpty: { padding: 22, alignItems: 'center', gap: 10 },
  unreadMessage: { borderColor: '#bbdfc3', backgroundColor: '#f0fdf4' },
  headerAction: { padding: 10, borderRadius: 12, backgroundColor: '#26735a' },
  headerActionText: { color: '#fff', fontWeight: '700' },
  tabText: { color: '#104e39', fontWeight: '700' },
  content: { padding: 16, gap: 12 },
  listHeader: { gap: 12, marginBottom: 4 },
  catalogFeedback: { alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18,
    paddingVertical: 22, borderRadius: 14, borderWidth: 1, borderColor: '#dce9de', backgroundColor: '#fff' },
  catalogLoadingInline: { alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10 },
  catalogFeedbackTitle: { color: '#19362a', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  catalogFeedbackMessage: { color: agriTheme.color.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  catalogInlineError: { color: '#a33b32', fontSize: 13, lineHeight: 18 },
  catalogRetry: { minHeight: 44, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  title: { color: '#19362a', fontSize: 30, fontWeight: '800' },
  muted: { color: agriTheme.color.muted, fontSize: 14 },
  cardTitle: { color: '#19362a', fontSize: 14, fontWeight: '800' },
  tinyMuted: { color: '#718078', fontSize: 11 },
  outlineButton: { minHeight: 42, borderRadius: 10, paddingHorizontal: 11, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#cfe1cf', backgroundColor: '#fff' },
  complaintEvidenceButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  complaintFileRow: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e2e8e2', paddingVertical: 4 },
  complaintTimeline: { gap: 7, padding: 10, borderRadius: 10, backgroundColor: '#f4f8f3' },
  complaintTimelineRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  timelineDot: { width: 9, height: 9, marginTop: 5, borderRadius: 5, backgroundColor: '#078344' },
  complaintTimelineText: { flex: 1, gap: 2 },
  complaintEvidenceList: { gap: 3 }, complaintMessages: { gap: 6, padding: 10, borderRadius: 10, backgroundColor: '#f7f8f5' },
  complaintMessage: { paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e5ebe3' },
  complaintSender: { color: '#126447', fontWeight: '800' },
  prioritySelect: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 }, staffIdInput: { minWidth: 130, flexGrow: 1 },
  input: { borderWidth: 1, borderColor: agriTheme.color.border, backgroundColor: '#fff', borderRadius: 12, padding: 14, color: agriTheme.color.text },
  passwordField: { position: 'relative', justifyContent: 'center' },
  passwordInput: { paddingRight: 66 },
  passwordToggle: { position: 'absolute', right: 4, minWidth: 54, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: agriTheme.control.minHeight, borderRadius: agriTheme.control.radius, backgroundColor: agriTheme.color.primary, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#fff', fontWeight: '700' },
  link: { color: agriTheme.color.primaryHover, paddingVertical: 10, fontWeight: '700' },
  error: { color: agriTheme.color.destructive },
  card: { padding: 16, gap: 6, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: agriTheme.color.border },
  paymentQr: { width: 220, height: 220, alignSelf: 'center', marginVertical: 8, backgroundColor: '#fff' },
  product: { color: '#19362a', fontWeight: '800', fontSize: 19 },
  accountHero: { backgroundColor: '#14532d', borderRadius: 18, padding: 14, gap: 13 },
  accountHeroName: { color: '#fff', fontSize: 19, fontWeight: '800' },
  accountHeroMeta: { color: '#dcfce7', fontSize: 13 },
  accountHeroShortcut: { width: 37, height: 44, borderRadius: 9, backgroundColor: '#eef8ed', alignItems: 'center', justifyContent: 'center' },
  accountLogin: { backgroundColor: '#fbbf24', borderRadius: 10, paddingHorizontal: 13, minHeight: 44, justifyContent: 'center' },
  accountRegister: { borderColor: '#b4ddbf', borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, minHeight: 44, justifyContent: 'center' },
  accountShortcuts: { flexDirection: 'row', alignItems: 'flex-start', gap: 5 },
  accountShortcut: { flex: 1, alignItems: 'center', paddingVertical: 8, gap: 7, minHeight: 44 },
  accountShortcutLabel: { color: '#244b36', textAlign: 'center', fontSize: 12, lineHeight: 16 },
  accountOrderItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  accountOrderCard: { gap: 8 },
  accountOrderId: { color: '#166534', fontSize: 15, fontWeight: '800' },
  accountOrderMeta: { color: '#78716c', fontSize: 11, lineHeight: 16 },
  accountOrderNotice: { color: '#a16207', backgroundColor: '#fffbeb', padding: 8, borderRadius: 9, fontSize: 11 },
  accountOrderItems: { gap: 6, paddingVertical: 3 },
  accountOrderProduct: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 9, padding: 7,
    borderRadius: 10, backgroundColor: '#fafaf9' },
  accountOrderThumb: { width: 46, height: 46, borderRadius: 8, backgroundColor: '#edf7ee' },
  accountOrderProductName: { color: '#1c1917', fontSize: 12, fontWeight: '600' },
  accountOrderFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10,
    paddingTop: 9, borderTopWidth: 1, borderTopColor: '#edf0eb' },
  accountOrderTotal: { color: '#15803d', fontSize: 17, fontWeight: '900' },
  accountOrderTrack: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12,
    borderWidth: 1, borderColor: '#bbd6c1', borderRadius: 11, backgroundColor: '#f0fdf4' },
  accountOrderTrackIcon: { width: 16, height: 16, tintColor: '#15803d' },
  accountOrderTrackText: { color: '#166534', fontSize: 13, fontWeight: '700' },
  orderBadgePending: { color: '#9a3412', backgroundColor: '#ffedd5' },
  orderBadgeConfirmed: { color: '#1d4ed8', backgroundColor: '#dbeafe' },
  orderBadgeShipping: { color: '#0e7490', backgroundColor: '#cffafe' },
  orderBadgeCompleted: { color: '#166534', backgroundColor: '#dcfce7' },
  orderBadgeCancelled: { color: '#57534e', backgroundColor: '#e7e5e4' },
  orderHeroCard: { gap: 10, borderColor: '#dce8dd' },
  orderHeroTitle: { color: '#19362a', fontSize: 21, fontWeight: '900' },
  orderHeroTotal: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    paddingTop: 10, borderTopWidth: 1, borderTopColor: '#edf0eb' },
  orderHeroAmount: { color: '#15803d', fontSize: 24, fontWeight: '900' },
  orderTimeline: { gap: 4, paddingTop: 3 },
  orderTimelineRow: { minHeight: 48, flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  orderTimelineRail: { position: 'relative', width: 14, alignItems: 'center' },
  orderTimelineDot: { zIndex: 1, width: 10, height: 10, marginTop: 4, borderWidth: 2, borderColor: '#bbd6c1', borderRadius: 6, backgroundColor: '#fff' },
  orderTimelineDotActive: { borderColor: '#16a34a', backgroundColor: '#16a34a' },
  orderTimelineConnector: { position: 'absolute', top: 12, bottom: -9, width: 2, backgroundColor: '#dce8dd' },
  orderTimelineTitle: { color: '#57534e', fontSize: 14, fontWeight: '600' },
  orderTimelineTitleActive: { color: '#166534', fontWeight: '800' },
  reviewImage: { width: 92, height: 92, borderRadius: 9, backgroundColor: '#edf7ee' },
  reviewStar: { width: 25, height: 25 },
  inlineAction: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  inlineIcon: { width: 16, height: 16 },
  accountActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  profileInfo: { flex: 1, gap: 4 },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#dcfce7', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#14532d', fontSize: 22, fontWeight: '800' },
  emptyOrders: { alignItems: 'center', paddingVertical: 24, gap: 16 },
  logoutAction: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  price: { color: agriTheme.color.primaryHover, fontWeight: '800' },
});
