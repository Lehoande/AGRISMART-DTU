import { launchImageLibraryAsync } from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { randomUUID } from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { agriTheme } from './theme';
import { uploadDirectFile, type DirectUploadRequest } from './directUpload';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, FlatList, Image, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

type Conversation = {
  id: number; partner_id: number; partner_name: string; partner_public_id: string; partner_role: 'customer' | 'seller';
  partner_shop_name?: string | null; last_message?: string | null; updated_at: string; unread_count?: number;
  pinned?: boolean | number; blocked_by_me?: boolean | number; blocked_by_partner?: boolean | number;
  context_product_id?: number | null; context_product_name?: string | null; context_order_id?: number | null;
  context_shop_id?: number | null; context_shop_name?: string | null;
  muted_until?: string | null; partner_online?: boolean | number; partner_is_typing?: boolean | number;
};
type Attachment = { name: string; mimeType: string; data: string; uri: string; size: number };
type Message = {
  id: number; body: string; created_at: string; outgoing: boolean | number; is_read?: boolean | number;
  has_image?: boolean | number; has_attachment?: boolean | number; attachment_name?: string | null;
  attachment_mime?: string | null; attachment_size?: number | null;
};
type Thread = { conversation: Conversation; messages: Message[]; has_older: boolean };
type GlobalSearchResult = { message_id: number; conversation_id: number; sender_id: number; sender_name: string; body: string; created_at: string; context_product_id?: number | null; product_name?: string | null; context_order_id?: number | null };
type Request = <T>(path: string, payload?: object, token?: string, method?: string) => Promise<T>;
const MAX_ATTACHMENT = 4 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'text/csv',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
const REPORT_REASONS = [
  ['spam', 'Spam/quảng cáo'], ['harassment', 'Quấy rối'], ['fraud', 'Lừa đảo'], ['unsafe', 'Không an toàn'], ['other', 'Khác'],
] as const;

export function MobileChat({ token, productId, conversationId, messageId, orderId, sellerId, apiUrl, request, autoRefresh, onBack, onRead, onProduct, onShop, onOrder }: {
  token: string; productId?: number; conversationId?: number; messageId?: number; orderId?: number; sellerId?: number; apiUrl: string; request: Request; autoRefresh: boolean;
  onBack: () => void; onRead: () => void; onProduct: (id: number) => void; onShop: (id: number) => void; onOrder: (id: number) => void;
}) {
  const [threads, setThreads] = useState<Conversation[]>([]);
  const [thread, setThread] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [draftReadyFor, setDraftReadyFor] = useState<number | null>(null);
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const [older, setOlder] = useState(false);
  const [fetchingOlder, setFetchingOlder] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [messageSearchInput, setMessageSearchInput] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [globalSearch, setGlobalSearch] = useState('');
  const [globalFilters, setGlobalFilters] = useState({ sender_id: '', product_id: '', order_id: '', from: '', to: '' });
  const [globalResults, setGlobalResults] = useState<GlobalSearchResult[]>([]);
  const [globalBusy, setGlobalBusy] = useState(false);
  const [globalError, setGlobalError] = useState('');
  const [targetMessageId, setTargetMessageId] = useState(messageId);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportMessageId, setReportMessageId] = useState<number | undefined>();
  const [reportReason, setReportReason] = useState<string>('spam');
  const [reportDetails, setReportDetails] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [pendingId, setPendingId] = useState('');
  const targetKey = `${productId || ''}:${conversationId || ''}:${messageId || ''}:${orderId || ''}:${sellerId || ''}`;
  const targetKeyRef = useRef(targetKey);
  const list = useRef<FlatList<Message>>(null);
  const sendLock = useRef(false);
  const latestScrollId = useRef<number | undefined>(undefined);
  const scrolledMessageId = useRef<number | undefined>(undefined);
  const selectedId = thread?.id;
  const blockedByMe = Boolean(thread?.blocked_by_me);
  const blockedByPartner = Boolean(thread?.blocked_by_partner);

  useEffect(() => {
    if (targetKeyRef.current === targetKey) return;
    targetKeyRef.current = targetKey;
    setThread(null); setMessages([]); setOlder(false); setDraft(''); setAttachment(null);
    scrolledMessageId.current = undefined;
    setDraftReadyFor(null); setMessageSearch(''); setMessageSearchInput(''); setError(''); setNotice('');
  }, [targetKey]);
  useEffect(() => { setTargetMessageId(messageId); }, [messageId]);

  useEffect(() => {
    if (selectedId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let firstLoad = true;
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active' && !productId && !orderId) setReload(value => value + 1);
    });
    const load = async () => {
      if (firstLoad) { setLoading(true); setError(''); }
      try {
        if (productId) {
          const result = await request<Conversation>('/chat/by-product', { product_id: productId }, token);
          if (active) setThread(result);
        } else if (orderId) {
          const result = await request<Conversation>('/chat/by-order', { order_id: orderId, ...(sellerId ? { seller_id: sellerId } : {}) }, token);
          if (active) setThread(result);
        } else if (sellerId) {
          const result = await request<Conversation>('/chat/by-seller', { seller_id: sellerId }, token);
          if (active) setThread(result);
        } else {
          const result = await request<Conversation[]>('/chat', undefined, token);
          if (!active) return;
          setThreads(result);
          if (conversationId) {
            const found = result.find(item => Number(item.id) === Number(conversationId));
            if (found) setThread(found);
            else setError('Không tìm thấy cuộc trò chuyện được thông báo. Tải lại hộp thư để thử lại.');
          }
        }
      } catch (reason) { if (active) setError(reason instanceof Error ? reason.message : 'Không tải được hộp thư.'); }
      finally {
        if (active) {
          firstLoad = false; setLoading(false);
          if (!productId && !orderId && autoRefresh) timer = setTimeout(() => {
            if (AppState.currentState === 'active') void load();
            else timer = setTimeout(() => { if (AppState.currentState === 'active') void load(); }, 8000);
          }, 8000);
        }
      }
    };
    void load();
    return () => { active = false; if (timer) clearTimeout(timer); appState.remove(); };
  }, [productId, orderId, sellerId, conversationId, messageId, reload, request, selectedId, token, autoRefresh]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setLoading(true); setError('');
    const currentId = selectedId;
    let readThrough = 0;
    let first = true;
    async function poll() {
      try {
        const query = messageSearch ? `?search=${encodeURIComponent(messageSearch)}` : targetMessageId && first ? `?around=${targetMessageId}` : '';
        const result = await request<Thread>(`/chat/${currentId}${query}`, undefined, token);
        if (!active) return;
        setThread(value => value?.id === currentId ? { ...value, ...result.conversation } : value);
        setMessages(current => mergeMessages(current, result.messages));
        if (first) setOlder(result.has_older);
        const incoming = result.messages.filter(item => !item.outgoing).at(-1)?.id ?? 0;
        if (!messageSearch && incoming > readThrough && AppState.currentState === 'active') {
          await request(`/chat/${currentId}/read`, { message_id: incoming }, token);
          readThrough = incoming;
          if (active) onRead();
        }
        if (first) setError('');
      } catch (reason) { if (active) setError(reason instanceof Error ? reason.message : 'Không tải được cuộc trò chuyện.'); }
      finally {
        first = false;
        if (active) { setLoading(false); if (autoRefresh) timer = setTimeout(() => void poll(), 2500); }
      }
    }
    void poll();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') setReload(value => value + 1); });
    return () => { active = false; if (timer) clearTimeout(timer); subscription.remove(); };
  }, [autoRefresh, targetMessageId, onRead, reload, request, selectedId, token, messageSearch]);

  useEffect(() => {
    if (!messageId || scrolledMessageId.current === messageId) return;
    const index = messages.findIndex(item => Number(item.id) === Number(targetMessageId));
    if (index < 0) return;
    scrolledMessageId.current = messageId;
    try { list.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 }); }
    catch { list.current?.scrollToEnd({ animated: true }); }
  }, [targetMessageId, messages]);

  useEffect(() => {
    if (!selectedId) return;
    const key = `agrismart.chat.draft.${token.slice(-18)}.${selectedId}`;
    let active = true;
    setDraft(''); setDraftReadyFor(null);
    void AsyncStorage.getItem(key).then(value => {
      if (active) { setDraft(value || ''); setDraftReadyFor(selectedId); }
    }).catch(() => { if (active) setDraftReadyFor(selectedId); });
    const outboxKey = `agrismart.chat.outbox.${token.slice(-18)}.${selectedId}`;
    void AsyncStorage.getItem(outboxKey).then(async value => {
      if (!active || !value) return;
      const saved = JSON.parse(value) as { body: string; id: string; attachment?: Omit<Attachment, 'data'> & { cachedUri?: string } };
      setDraft(saved.body || ''); setPendingId(saved.id);
      if (saved.attachment?.cachedUri) {
        const data = await FileSystem.readAsStringAsync(saved.attachment.cachedUri, { encoding: FileSystem.EncodingType.Base64 });
        if (active) setAttachment({ ...saved.attachment, data, uri: saved.attachment.cachedUri });
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [selectedId, token]);
  useEffect(() => {
    if (!selectedId || draftReadyFor !== selectedId) return;
    const key = `agrismart.chat.draft.${token.slice(-18)}.${selectedId}`;
    if (draft) void AsyncStorage.setItem(key, draft).catch(() => {});
    else void AsyncStorage.removeItem(key).catch(() => {});
  }, [draft, draftReadyFor, selectedId, token]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  });

  function back() {
    if (sending || fetchingOlder || busyAction) return;
    if (!thread || productId || orderId || conversationId) { onBack(); return; }
    setMessages([]); setDraft(''); setAttachment(null); setOlder(false); setMessageSearch(''); setMessageSearchInput('');
    latestScrollId.current = undefined; setThread(null); setNotice('');
  }

  async function loadOlder() {
    if (!thread || !messages.length || fetchingOlder || messageSearch) return;
    setFetchingOlder(true);
    try {
      const result = await request<Thread>(`/chat/${thread.id}?before=${messages[0].id}`, undefined, token);
      setOlder(result.has_older); setMessages(current => mergeMessages(current, result.messages));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không tải được tin nhắn cũ.'); }
    finally { setFetchingOlder(false); }
  }

  async function choosePhoto() {
    try {
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.65 });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset?.base64) throw new Error('Không đọc được ảnh đã chọn.');
      const mimeType = asset.mimeType || 'image/jpeg';
      const size = Math.floor(asset.base64.length * 3 / 4);
      if (!ALLOWED_TYPES.has(mimeType) || size > MAX_ATTACHMENT) throw new Error(size > MAX_ATTACHMENT ? 'Ảnh phải nhỏ hơn 4 MB.' : 'Định dạng ảnh chưa được hỗ trợ.');
      void discardQueuedDraft();
      setAttachment({ uri: asset.uri, data: asset.base64, name: asset.fileName || 'anh-dinh-kem.jpg', mimeType, size });
      setError(''); setNotice('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không mở được thư viện ảnh.'); }
  }

  async function chooseFile() {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: Array.from(ALLOWED_TYPES), copyToCacheDirectory: true, multiple: false,
      });
      if (picked.canceled) return;
      const file = picked.assets[0];
      if (!file) return;
      const mimeType = ALLOWED_TYPES.has(file.mimeType || '') ? file.mimeType! : mimeFromFile(file.name);
      const size = Number(file.size || 0);
      if (!ALLOWED_TYPES.has(mimeType)) throw new Error('Chỉ nhận ảnh JPEG/PNG/WebP, PDF, TXT, CSV, DOC/DOCX và XLS/XLSX.');
      if (size > MAX_ATTACHMENT) throw new Error('Tệp đính kèm tối đa 4 MB.');
      const data = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      const measuredSize = size || Math.floor(data.length * 3 / 4);
      if (measuredSize > MAX_ATTACHMENT) throw new Error('Tệp đính kèm tối đa 4 MB.');
      void discardQueuedDraft();
      setAttachment({ uri: file.uri, data, name: file.name, mimeType, size: measuredSize });
      setError(''); setNotice('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không mở được tệp đã chọn.'); }
  }

  async function send(retryPrevious = false) {
    const body = draft.trim();
    if (!thread || (!body && !attachment) || blockedByMe || blockedByPartner || sendLock.current) return;
    const id = retryPrevious && pendingId ? pendingId : pendingId || randomUUID().replaceAll('-', '');
    setPendingId(id); sendLock.current = true; setSending(true); setError(''); setNotice('');
    try {
      const outboxKey = `agrismart.chat.outbox.${token.slice(-18)}.${thread.id}`;
      let cachedUri: string | undefined;
      if (attachment && FileSystem.cacheDirectory) {
        const ext = attachment.name.split('.').pop()?.replace(/[^a-z0-9]/gi, '') || 'bin';
        cachedUri = `${FileSystem.cacheDirectory}chat-outbox-${thread.id}-${id}.${ext}`;
        await FileSystem.writeAsStringAsync(cachedUri, attachment.data, { encoding: FileSystem.EncodingType.Base64 });
      }
      await AsyncStorage.setItem(outboxKey, JSON.stringify({ body, id, ...(attachment && { attachment: { name: attachment.name, mimeType: attachment.mimeType, size: attachment.size, uri: cachedUri || attachment.uri, cachedUri } }) }));
      const uploadedAttachment = attachment
        ? await uploadDirectFile({
          request: request as DirectUploadRequest, token,
          signPath: `/chat/${thread.id}/attachment/upload-url`,
          uri: cachedUri || attachment.uri, mimeType: attachment.mimeType, size: attachment.size,
        })
        : null;
      const payload = {
        body, client_message_id: id,
        ...(attachment && { attachment: uploadedAttachment
          ? { name: attachment.name, mimeType: uploadedAttachment.mime_type, size: uploadedAttachment.size, upload_id: uploadedAttachment.upload_id }
          : { name: attachment.name, mimeType: attachment.mimeType, data: attachment.data } }),
      };
      let result: Message | undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        try { result = await request<Message>(`/chat/${thread.id}`, payload, token); break; }
        catch (reason) {
          if (attempt === 2) throw reason;
          await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
        }
      }
      if (!result) throw new Error('Không gửi được tin nhắn.');
      setMessages(current => mergeMessages(current, [result!])); setDraft(''); setAttachment(null); setPendingId('');
      await AsyncStorage.removeItem(outboxKey);
      if (cachedUri) await FileSystem.deleteAsync(cachedUri, { idempotent: true }).catch(() => {});
      if (messageSearch) { setMessageSearch(''); setMessageSearchInput(''); }
      onRead();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa gửi được. Nội dung vẫn được giữ lại.');
    } finally { sendLock.current = false; setSending(false); }
  }

  useEffect(() => {
    if (!selectedId || !pendingId || !autoRefresh) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active' && !sendLock.current) void send(true); }, 12000);
    return () => clearInterval(timer);
  }, [selectedId, pendingId, autoRefresh, draft, attachment]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    const heartbeat = () => { if (AppState.currentState === 'active') void request(`/chat/${selectedId}/presence`, {}, token, 'POST').catch(() => {}); };
    heartbeat();
    const timer = setInterval(heartbeat, 12000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') heartbeat(); });
    return () => { active = false; clearInterval(timer); subscription.remove(); void request(`/chat/${selectedId}/presence`, { typing: false }, token, 'POST').catch(() => {}); };
  }, [selectedId, request, token]);

  useEffect(() => {
    if (!selectedId || !draft.trim()) return;
    const start = setTimeout(() => { void request(`/chat/${selectedId}/presence`, { typing: true }, token, 'POST').catch(() => {}); }, 350);
    const stop = setTimeout(() => { void request(`/chat/${selectedId}/presence`, { typing: false }, token, 'POST').catch(() => {}); }, 4000);
    return () => { clearTimeout(start); clearTimeout(stop); };
  }, [draft, selectedId, request, token]);

  async function pinConversation(item: Conversation) {
    setBusyAction(true); setError('');
    try {
      const result = await request<{ pinned: boolean }>(`/chat/${item.id}/pin`, { pinned: !item.pinned }, token, 'PATCH');
      setThreads(current => current.map(value => value.id === item.id ? { ...value, pinned: result.pinned } : value));
      setThread(current => current?.id === item.id ? { ...current, pinned: result.pinned } : current);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không ghim được cuộc trò chuyện.'); }
    finally { setBusyAction(false); }
  }

  function toggleBlock() {
    if (!thread || busyAction) return;
    const next = !blockedByMe;
    const update = async () => {
      setBusyAction(true); setError('');
      try {
        const result = await request<{ blocked: boolean }>(`/chat/${thread.id}/block`, undefined, token, next ? 'POST' : 'DELETE');
        setThread(value => value ? { ...value, blocked_by_me: result.blocked } : value);
        setThreads(current => current.map(value => value.id === thread.id ? { ...value, blocked_by_me: result.blocked } : value));
      } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không cập nhật được chặn người dùng.'); }
      finally { setBusyAction(false); }
    };
    if (next) Alert.alert('Chặn người dùng?', 'Người này sẽ không thể gửi tin nhắn cho bạn.', [
      { text: 'Để sau', style: 'cancel' }, { text: 'Chặn', style: 'destructive', onPress: () => void update() },
    ]);
    else void update();
  }

  async function submitReport() {
    if (!thread || busyAction) return;
    setBusyAction(true); setError('');
    try {
      await request(`/chat/${thread.id}/report`, { reason: reportReason, ...(reportMessageId && { message_id: reportMessageId }), ...(reportDetails.trim() && { details: reportDetails.trim() }) }, token);
      setReportOpen(false); setReportMessageId(undefined); setReportDetails(''); setNotice('Đã gửi báo cáo. AgriSmart sẽ xem xét nội dung này.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không gửi được báo cáo.'); }
    finally { setBusyAction(false); }
  }

  async function openAttachment(message: Message) {
    if (!thread || !message.has_attachment || !FileSystem.cacheDirectory) return;
    setBusyAction(true); setError('');
    try {
      const ext = message.attachment_name?.split('.').pop()?.replace(/[^a-z0-9]/gi, '') || 'file';
      const local = `${FileSystem.cacheDirectory}chat-${message.id}-${randomUUID()}.${ext}`;
      const result = await FileSystem.downloadAsync(`${apiUrl}/chat/${thread.id}/messages/${message.id}/attachment`, local,
        { headers: { Authorization: `Bearer ${token}` } });
      if (result.status < 200 || result.status >= 300) throw new Error('Không tải được tệp đính kèm.');
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(result.uri, { mimeType: message.attachment_mime || undefined, dialogTitle: message.attachment_name || 'Tệp đính kèm' });
      else await Alert.alert('Đã tải tệp', result.uri);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không mở được tệp đính kèm.'); }
    finally { setBusyAction(false); }
  }

  async function searchAllMessages() {
    const q = globalSearch.trim();
    if (q.length < 2 || globalBusy) return;
    setGlobalBusy(true); setGlobalError('');
    try {
      const params = new URLSearchParams({ q });
      for (const [key, value] of Object.entries(globalFilters)) if (value) params.set(key, value);
      setGlobalResults(await request<GlobalSearchResult[]>(`/chat/search?${params.toString()}`, undefined, token));
    } catch (reason) { setGlobalError(reason instanceof Error ? reason.message : 'Không tìm được tin nhắn.'); }
    finally { setGlobalBusy(false); }
  }

  async function openSearchResult(result: GlobalSearchResult) {
    try {
      let item = threads.find(value => Number(value.id) === Number(result.conversation_id));
      if (!item) {
        const all = await request<Conversation[]>('/chat', undefined, token);
        setThreads(all); item = all.find(value => Number(value.id) === Number(result.conversation_id));
      }
      if (!item) throw new Error('Cuộc trò chuyện không còn khả dụng.');
      setThread(item); setMessages([]); setOlder(false); setMessageSearch(''); setMessageSearchInput(''); setTargetMessageId(Number(result.message_id)); setGlobalError('');
    } catch (reason) { setGlobalError(reason instanceof Error ? reason.message : 'Không mở được tin nhắn.'); }
  }

  async function discardQueuedDraft() {
    if (!selectedId) return;
    const key = `agrismart.chat.outbox.${token.slice(-18)}.${selectedId}`;
    try {
      const saved = await AsyncStorage.getItem(key);
      const cachedUri = saved ? (JSON.parse(saved) as { attachment?: { cachedUri?: string } }).attachment?.cachedUri : undefined;
      if (cachedUri) await FileSystem.deleteAsync(cachedUri, { idempotent: true });
    } catch { /* The draft may not have a cached attachment. */ }
    await AsyncStorage.removeItem(key).catch(() => {});
    setPendingId('');
  }

  async function toggleMute(item: Conversation, durationHours = 8) {
    setBusyAction(true); setError('');
    const muted = item.muted_until && new Date(item.muted_until).getTime() > Date.now();
    const until = muted ? null : new Date(Date.now() + durationHours * 60 * 60 * 1000).toISOString();
    try {
      const result = await request<{ muted_until: string | null }>(`/chat/${item.id}/notifications`, { muted_until: until }, token, 'PATCH');
      setThreads(current => current.map(value => value.id === item.id ? { ...value, muted_until: result.muted_until } : value));
      setThread(current => current?.id === item.id ? { ...current, muted_until: result.muted_until } : current);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không cập nhật được thông báo.'); }
    finally { setBusyAction(false); }
  }

  const filteredThreads = threads.filter(item => {
    const unread = Number(item.unread_count) > 0;
    if (filter === 'unread' && !unread) return false;
    if (filter === 'read' && unread) return false;
    const term = search.trim().toLocaleLowerCase('vi-VN');
    return !term || [item.partner_name, item.partner_public_id, item.partner_shop_name, item.last_message,
      item.context_product_name, item.context_shop_name, item.context_order_id ? `đơn ${item.context_order_id}` : '']
      .some(value => String(value || '').toLocaleLowerCase('vi-VN').includes(term));
  });

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={back} disabled={sending || fetchingOlder || busyAction} style={styles.iconButton}>
          <Image accessible={false} style={styles.icon} source={require('./assets/search-back.png')} />
        </Pressable>
        <View style={styles.headerTitle}><Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{thread?.partner_name || 'Tin nhắn'}</Text>
          {thread && <Text numberOfLines={1} style={styles.identity}>{thread.partner_public_id} · {thread.partner_role === 'seller' ? 'Người bán' : 'Người mua'} · {thread.partner_is_typing ? 'Đang nhập…' : thread.partner_online ? 'Đang hoạt động' : 'Ngoại tuyến'}</Text>}</View>
        {thread ? <Pressable accessibilityRole="button" accessibilityLabel={thread.pinned ? 'Bỏ ghim' : 'Ghim'} style={styles.iconButton} disabled={busyAction} onPress={() => void pinConversation(thread)}>
          <Text style={[styles.link, Boolean(thread.pinned) && styles.pinnedMark]}>{thread.pinned ? '★' : '☆'}</Text>
        </Pressable> : <Pressable accessibilityRole="button" accessibilityLabel="Tải lại hộp thư" style={styles.iconButton} onPress={() => setReload(value => value + 1)}><Text style={styles.link}>↻</Text></Pressable>}
      </View>
      {!!error && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Pressable accessibilityRole="button" onPress={() => setReload(value => value + 1)}><Text style={styles.link}>Tải lại</Text></Pressable></View>}

      {thread ? <>
        <View style={styles.actionsRow}>
          <Pressable accessibilityRole="button" style={styles.smallAction} disabled={busyAction} onPress={() => void toggleMute(thread, 8)}><Text style={styles.link}>{thread.muted_until && new Date(thread.muted_until).getTime() > Date.now() ? 'Bật thông báo' : 'Tắt 8 giờ'}</Text></Pressable>
          {!(thread.muted_until && new Date(thread.muted_until).getTime() > Date.now()) && <Pressable accessibilityRole="button" style={styles.smallAction} disabled={busyAction} onPress={() => void toggleMute(thread, 24 * 7)}><Text style={styles.link}>Tắt 7 ngày</Text></Pressable>}
          <Pressable accessibilityRole="button" style={styles.smallAction} disabled={busyAction} onPress={toggleBlock}><Text style={styles.link}>{blockedByMe ? 'Bỏ chặn' : 'Chặn'}</Text></Pressable>
          <Pressable accessibilityRole="button" style={styles.smallAction} disabled={busyAction} onPress={() => { setReportMessageId(undefined); setReportOpen(value => !value); }}><Text style={styles.link}>Báo cáo người dùng</Text></Pressable>
        </View>
        {(thread.partner_shop_name || thread.context_shop_name || thread.context_product_id || thread.context_order_id) && <View style={styles.contextCard}>
          <Text style={styles.contextTitle}>Thông tin liên quan</Text>
          {!!thread.partner_shop_name && <ContextButton label={thread.partner_shop_name} onPress={() => onShop(thread.partner_id)} />}
          {!thread.partner_shop_name && !!thread.context_shop_name && !!thread.context_shop_id && <ContextButton label={thread.context_shop_name} onPress={() => onShop(Number(thread.context_shop_id))} />}
          {!!thread.context_product_id && <ContextButton label={thread.context_product_name || 'Mở sản phẩm'} onPress={() => onProduct(Number(thread.context_product_id))} />}
          {!!thread.context_order_id && <ContextButton label={`Đơn hàng #${thread.context_order_id}`} onPress={() => onOrder(Number(thread.context_order_id))} />}
        </View>}
        {reportOpen && <View style={styles.reportCard}>
          <Text style={styles.contextTitle}>{reportMessageId ? `Báo cáo tin nhắn #${reportMessageId}` : 'Báo cáo người dùng'}</Text>
          <View style={styles.reportReasons}>{REPORT_REASONS.map(([value, label]) => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: reportReason === value }} style={[styles.reasonChip, reportReason === value && styles.reasonChipActive]} onPress={() => setReportReason(value)}><Text style={styles.reasonLabel}>{label}</Text></Pressable>)}</View>
          <TextInput accessibilityLabel="Mô tả báo cáo" style={styles.reportInput} placeholder="Mô tả thêm (không bắt buộc)" value={reportDetails} onChangeText={setReportDetails} maxLength={1000} multiline />
          <Pressable accessibilityRole="button" style={styles.smallAction} disabled={busyAction} onPress={() => void submitReport()}><Text style={styles.link}>{busyAction ? 'Đang gửi…' : 'Gửi báo cáo'}</Text></Pressable>
        </View>}
        {blockedByMe && <Text style={styles.blockNotice}>Bạn đã chặn người này. Bỏ chặn để gửi tin nhắn.</Text>}
        {blockedByPartner && <Text style={styles.blockNotice}>Người này đã giới hạn tin nhắn trong cuộc trò chuyện.</Text>}
        <View style={styles.searchRow}>
          <TextInput accessibilityLabel="Tìm trong hội thoại" placeholder="Tìm trong hội thoại" value={messageSearchInput} onChangeText={setMessageSearchInput} style={styles.searchInput} returnKeyType="search" onSubmitEditing={() => { setMessages([]); setMessageSearch(messageSearchInput.trim()); setOlder(false); }} />
          <Pressable accessibilityRole="button" style={styles.smallAction} onPress={() => { setMessages([]); setMessageSearch(messageSearchInput.trim()); setOlder(false); }}><Text style={styles.link}>Tìm</Text></Pressable>
          {!!messageSearch && <Pressable accessibilityRole="button" style={styles.smallAction} onPress={() => { setMessageSearchInput(''); setMessageSearch(''); setMessages([]); }}><Text style={styles.link}>Xóa</Text></Pressable>}
        </View>
        <FlatList ref={list} data={messages} keyExtractor={item => String(item.id)}
          style={styles.page} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
          onContentSizeChange={() => { const newest = messages.at(-1)?.id; if (newest !== undefined && newest !== latestScrollId.current && !messageSearch) { latestScrollId.current = newest; list.current?.scrollToEnd({ animated: true }); } }}
          ListHeaderComponent={older && !messageSearch ? <Pressable accessibilityRole="button" disabled={fetchingOlder} style={styles.loadOlder} onPress={() => void loadOlder()}><Text style={styles.link}>{fetchingOlder ? 'Đang tải…' : 'Xem tin nhắn cũ'}</Text></Pressable> : undefined}
          ListEmptyComponent={loading ? <ActivityIndicator color="#14532d" /> : !error ? <Text style={styles.hint}>{messageSearch ? 'Không tìm thấy tin nhắn phù hợp.' : 'Chưa có tin nhắn. Gửi lời chào để bắt đầu.'}</Text> : undefined}
          onScrollToIndexFailed={info => setTimeout(() => list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true }), 0)}
          renderItem={({ item }) => <View style={[styles.bubble, item.outgoing ? styles.outgoing : styles.incoming, Number(item.id) === Number(messageId) && styles.targetBubble]}>
            {!!item.has_image && <Image accessibilityLabel={item.attachment_name || 'Ảnh trong tin nhắn'} style={styles.photo} resizeMode="contain" source={{ uri: `${apiUrl}/chat/${thread.id}/messages/${item.id}/image`, headers: { Authorization: `Bearer ${token}` } }} />}
            {!!item.has_attachment && !item.has_image && <Pressable accessibilityRole="button" style={styles.fileLink} disabled={busyAction} onPress={() => void openAttachment(item)}><Text style={styles.fileName}>▤ {item.attachment_name || 'Tệp đính kèm'}</Text><Text style={styles.fileSize}>{formatSize(Number(item.attachment_size) || 0)} · Mở</Text></Pressable>}
            {!!item.body && <Text style={styles.message}>{item.body}</Text>}
            {!item.outgoing && <Pressable accessibilityRole="button" accessibilityLabel={`Báo cáo tin nhắn ${item.id}`} onPress={() => { setReportMessageId(item.id); setReportOpen(true); }}><Text style={styles.reportMessageLink}>⚑ Báo cáo tin nhắn</Text></Pressable>}
            <Text style={styles.time}>{new Date(item.created_at).toLocaleString('vi-VN')}{item.outgoing ? ` · ${item.is_read ? 'Đã đọc' : 'Đã gửi'}` : ''}</Text>
          </View>}
        />
        {!!notice && <Text accessibilityRole="status" style={styles.notice}>{notice}</Text>}
        {attachment && <View style={styles.attachment}>
          {attachment.mimeType.startsWith('image/') ? <Image accessibilityLabel="Ảnh chuẩn bị gửi" source={{ uri: attachment.uri }} style={styles.preview} /> : <Text style={styles.fileName} numberOfLines={1}>▤ {attachment.name}</Text>}
          <View style={styles.attachmentInfo}><Text numberOfLines={1} style={styles.hint}>{attachment.name} · {formatSize(attachment.size)}</Text><Pressable accessibilityRole="button" disabled={sending} onPress={() => { setAttachment(null); void discardQueuedDraft(); }}><Text style={styles.link}>Bỏ tệp</Text></Pressable></View>
        </View>}
        {sending && <Text accessibilityRole="status" style={styles.sendingStatus}>Đang gửi tin nhắn…</Text>}
        {!!error && pendingId && <Pressable accessibilityRole="button" disabled={sending} style={styles.retryNotice} onPress={() => void send(true)}><Text style={styles.link}>Gửi lại nội dung đang chờ</Text></Pressable>}
        <View style={styles.composer}>
          <Pressable accessibilityRole="button" accessibilityLabel="Chọn ảnh" disabled={sending || blockedByMe || blockedByPartner} onPress={() => void choosePhoto()} style={styles.iconButton}><Image accessible={false} style={styles.icon} source={require('./assets/camera-gallery.png')} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Chọn tệp" disabled={sending || blockedByMe || blockedByPartner} onPress={() => void chooseFile()} style={styles.iconButton}><Text style={styles.link}>＋</Text></Pressable>
          <TextInput accessibilityLabel="Tin nhắn" placeholder="Nhập tin nhắn" placeholderTextColor="#64746a" value={draft} onChangeText={value => { if (value !== draft) void discardQueuedDraft(); setDraft(value); setNotice(''); }} multiline maxLength={2000} editable={!sending && !blockedByMe && !blockedByPartner} style={styles.input} />
          <Pressable accessibilityRole="button" accessibilityLabel="Gửi tin nhắn" disabled={(!draft.trim() && !attachment) || sending || blockedByMe || blockedByPartner} style={[styles.send, ((!draft.trim() && !attachment) || sending || blockedByMe || blockedByPartner) && styles.disabled]} onPress={() => void send(Boolean(pendingId))}>
            {sending ? <ActivityIndicator color="#fff" /> : <Image accessible={false} style={styles.sendIcon} source={require('./assets/ai-send.png')} />}
          </Pressable>
        </View>
      </> : <>
        <View style={styles.inboxTools}>
          <TextInput accessibilityLabel="Tìm cuộc trò chuyện" placeholder="Tìm tên, mã tài khoản, tin nhắn" value={search} onChangeText={setSearch} style={styles.searchInput} />
          <View style={styles.filterRow}>{([['all', 'Tất cả'], ['unread', 'Chưa đọc'], ['read', 'Đã đọc']] as const).map(([id, label]) => <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: filter === id }} onPress={() => setFilter(id)} style={[styles.filterChip, filter === id && styles.filterChipActive]}><Text style={[styles.filterLabel, filter === id && styles.filterLabelActive]}>{label}{id === 'unread' ? ` ${threads.reduce((sum, item) => sum + Number(item.unread_count || 0), 0)}` : ''}</Text></Pressable>)}</View>
          <TextInput accessibilityLabel="Tìm nội dung trong mọi hội thoại" placeholder="Tìm nội dung ở mọi hội thoại" value={globalSearch} onChangeText={setGlobalSearch} style={styles.searchInput} returnKeyType="search" onSubmitEditing={() => void searchAllMessages()} />
          <View style={styles.globalFilters}>{(['sender_id','product_id','order_id','from','to'] as const).map(key => <TextInput key={key} accessibilityLabel={{sender_id:'ID người gửi',product_id:'ID sản phẩm',order_id:'ID đơn hàng',from:'Từ ngày',to:'Đến ngày'}[key]} placeholder={{sender_id:'ID người gửi',product_id:'ID sản phẩm',order_id:'ID đơn hàng',from:'Từ ngày YYYY-MM-DD',to:'Đến ngày YYYY-MM-DD'}[key]} value={globalFilters[key]} keyboardType={['sender_id','product_id','order_id'].includes(key) ? 'number-pad' : 'default'} onChangeText={value => setGlobalFilters(current => ({ ...current, [key]: value }))} style={[styles.searchInput, styles.globalFilterInput]} />)}</View>
          <Pressable accessibilityRole="button" style={styles.smallAction} disabled={globalBusy || globalSearch.trim().length < 2} onPress={() => void searchAllMessages()}><Text style={styles.link}>{globalBusy ? 'Đang tìm…' : 'Tìm toàn bộ hộp thư'}</Text></Pressable>
          {!!globalError && <Text accessibilityRole="alert" style={styles.error}>{globalError}</Text>}
          {!!globalResults.length && <View style={styles.globalResults}><Text style={styles.contextTitle}>Kết quả ({globalResults.length})</Text>{globalResults.map(result => <Pressable key={`${result.conversation_id}-${result.message_id}`} accessibilityRole="button" style={styles.globalResult} onPress={() => void openSearchResult(result)}><Text numberOfLines={2} style={styles.message}>{result.sender_name}: {result.body || 'Tệp đính kèm'}</Text><Text style={styles.hint}>#{result.message_id} · {result.product_name || 'Hội thoại'}{result.context_order_id ? ` · Đơn #${result.context_order_id}` : ''} · {new Date(result.created_at).toLocaleDateString('vi-VN')}</Text></Pressable>)}</View>}
        </View>
        <FlatList style={styles.page} data={filteredThreads} keyExtractor={item => String(item.id)}
          contentContainerStyle={styles.list} refreshing={loading} onRefresh={() => setReload(value => value + 1)}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          ListEmptyComponent={loading ? <ActivityIndicator color="#14532d" /> : !error ? <Text style={styles.hint}>{threads.length ? 'Không tìm thấy cuộc trò chuyện phù hợp.' : 'Chưa có cuộc trò chuyện nào.'}</Text> : undefined}
          renderItem={({ item }) => <View style={styles.threadRow}>
            <Pressable accessibilityRole="button" style={styles.threadOpen} onPress={() => { setMessages([]); setOlder(false); setThread(item); setNotice(''); }}>
              <View style={styles.avatar}><Image accessible={false} style={styles.icon} source={require('./assets/account.png')} /></View>
              <View style={styles.threadText}>
                <View style={styles.partnerLine}><Text numberOfLines={1} style={styles.partner}>{item.partner_name}</Text>{Number(item.unread_count) > 0 && <Text style={styles.unreadBadge}>{Number(item.unread_count) > 99 ? '99+' : item.unread_count}</Text>}</View>
                <Text numberOfLines={1} style={styles.identity}>{item.partner_public_id} · {item.partner_role === 'seller' ? 'Người bán' : 'Người mua'}{item.partner_shop_name ? ` · ${item.partner_shop_name}` : ''}</Text>
                <Text numberOfLines={1} style={styles.hint}>{item.last_message || 'Mở cuộc trò chuyện'}{item.partner_online ? ' · Đang hoạt động' : ''}{item.muted_until && new Date(item.muted_until).getTime() > Date.now() ? ' · Đã tắt tiếng' : ''}</Text>
                {(item.context_product_name || item.context_shop_name || item.partner_shop_name || item.context_order_id) && <Text numberOfLines={1} style={styles.contextLine}>
                  {item.context_product_name || item.partner_shop_name || item.context_shop_name || `Đơn hàng #${item.context_order_id}`}
                  {item.context_order_id && (item.context_product_name || item.context_shop_name || item.partner_shop_name) ? ` · Đơn #${item.context_order_id}` : ''}
                </Text>}
              </View>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={item.pinned ? 'Bỏ ghim hội thoại' : 'Ghim hội thoại'} disabled={busyAction} style={styles.pinButton} onPress={() => void pinConversation(item)}><Text style={[styles.link, Boolean(item.pinned) && styles.pinnedMark]}>{item.pinned ? '★' : '☆'}</Text></Pressable>
          </View>}
        />
      </>}
    </KeyboardAvoidingView>
  );
}

function ContextButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" style={styles.contextButton} onPress={onPress}><Text numberOfLines={1} style={styles.contextLink}>{label}  ›</Text></Pressable>;
}

function mergeMessages(current: Message[], incoming: Message[]) {
  const items = new Map(current.map(message => [message.id, message]));
  for (const message of incoming) items.set(message.id, message);
  return [...items.values()].sort((a, b) => a.id - b.id);
}

function mimeFromFile(name: string) {
  const extension = name.split('.').at(-1)?.toLowerCase();
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } as Record<string, string>)[extension || ''] || '';
}
function formatSize(size: number) { return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`; }

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#fafaf9' },
  header: { minHeight: 58, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5ebe3' },
  headerTitle: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  title: { color: agriTheme.color.text, fontSize: 19, fontWeight: '800' },
  identity: { color: agriTheme.color.muted, fontSize: 11 },
  iconButton: { width: 42, minHeight: 42, justifyContent: 'center', alignItems: 'center' },
  icon: { width: 22, height: 22 },
  feedback: { paddingHorizontal: 14, paddingVertical: 7, gap: 7, backgroundColor: '#fff' },
  error: { color: agriTheme.color.destructive }, notice: { color: '#126447', paddingHorizontal: 14, paddingVertical: 5 },
  sendingStatus: { color: '#52645a', paddingHorizontal: 14, paddingVertical: 4, fontSize: 11 }, retryNotice: { alignItems: 'flex-end', paddingHorizontal: 12, paddingVertical: 3 },
  link: { color: agriTheme.color.primaryHover, fontWeight: '700' }, pinnedMark: { color: '#b77900', fontSize: 20 },
  list: { padding: 12, gap: 9 }, loadOlder: { paddingVertical: 8, alignItems: 'center' },
  hint: { color: agriTheme.color.muted, fontSize: 12 },
  actionsRow: { flexDirection: 'row', gap: 8, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 5 },
  smallAction: { minHeight: 38, minWidth: 46, paddingHorizontal: 8, justifyContent: 'center', alignItems: 'center' },
  contextCard: { paddingHorizontal: 14, paddingVertical: 8, gap: 5, backgroundColor: '#eff8ef', borderBottomWidth: 1, borderColor: '#dcebdc' },
  contextTitle: { color: '#19362a', fontWeight: '800', fontSize: 13 }, contextButton: { minHeight: 34, justifyContent: 'center' },
  contextLink: { color: '#126447', fontWeight: '700' }, blockNotice: { color: '#8a3c16', backgroundColor: '#fff6e8', padding: 10, fontSize: 12 },
  searchRow: { flexDirection: 'row', gap: 5, alignItems: 'center', padding: 8, backgroundColor: '#fff' },
  searchInput: { flex: 1, minHeight: 40, borderRadius: 10, borderWidth: 1, borderColor: '#d5dfd4', backgroundColor: '#fff', color: '#19362a', paddingHorizontal: 11 },
  bubble: { maxWidth: '88%', padding: 10, borderRadius: 13, gap: 5 }, outgoing: { alignSelf: 'flex-end', backgroundColor: '#dcfce7' },
  targetBubble: { borderWidth: 2, borderColor: '#eab308' },
  incoming: { alignSelf: 'flex-start', backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5ebe3' },
  message: { color: '#19362a', lineHeight: 20 }, time: { color: '#52645a', fontSize: 11, textAlign: 'right' },
  photo: { width: 210, maxWidth: '100%', height: 175, borderRadius: 8, backgroundColor: '#edf7ee' },
  fileLink: { maxWidth: 260, padding: 9, backgroundColor: '#fff', borderWidth: 1, borderColor: '#dce8dc', borderRadius: 8, gap: 4 },
  fileName: { color: '#126447', fontWeight: '700' }, fileSize: { color: '#52645a', fontSize: 11 },
  attachment: { flexDirection: 'row', gap: 10, alignItems: 'center', padding: 9, backgroundColor: '#fff' },
  preview: { width: 54, height: 54, borderRadius: 8 }, attachmentInfo: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  composer: { flexDirection: 'row', gap: 4, alignItems: 'flex-end', backgroundColor: '#fff', paddingHorizontal: 7, paddingVertical: 8, borderTopWidth: 1, borderColor: '#e5ebe3' },
  input: { flex: 1, minHeight: 42, maxHeight: 100, borderRadius: 12, padding: 9, borderWidth: 1, borderColor: '#c8d5c7', color: '#19362a' },
  send: { width: 42, height: 42, borderRadius: agriTheme.control.radius, backgroundColor: agriTheme.color.primary, alignItems: 'center', justifyContent: 'center' },
  sendIcon: { width: 22, height: 22, tintColor: '#fff' }, disabled: { opacity: 0.5 },
  inboxTools: { padding: 12, gap: 8, backgroundColor: '#fff' }, filterRow: { flexDirection: 'row', gap: 7 },
  globalFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 }, globalFilterInput: { flexBasis: '31%', minWidth: 100 },
  globalResults: { padding: 9, borderRadius: 10, backgroundColor: '#f3f8f2', gap: 5 }, globalResult: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#dbe8db' },
  filterChip: { minHeight: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: '#f2f4f1', justifyContent: 'center' },
  filterChipActive: { backgroundColor: '#e8f5e9' }, filterLabel: { color: '#53635a', fontSize: 12 }, filterLabelActive: { color: '#126447', fontWeight: '800' },
  threadRow: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 9, borderWidth: 1, borderColor: '#e5ebe3', backgroundColor: '#fff', borderRadius: 12 },
  threadOpen: { flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 }, avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#edf7ee' },
  threadText: { flex: 1, gap: 3 }, partnerLine: { flexDirection: 'row', alignItems: 'center', gap: 7 }, partner: { flex: 1, color: '#19362a', fontSize: 14, fontWeight: '800' },
  unreadBadge: { overflow: 'hidden', borderRadius: 10, backgroundColor: '#facc15', color: '#19362a', fontWeight: '800', fontSize: 10, paddingHorizontal: 6, paddingVertical: 2 },
  contextLine: { color: '#126447', fontSize: 11 }, pinButton: { width: 38, minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  reportCard: { gap: 8, padding: 12, backgroundColor: '#fff9e9', borderBottomWidth: 1, borderColor: '#f2e3be' },
  reportMessageLink: { color: '#8a5b00', fontSize: 11, paddingVertical: 3 },
  reportReasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 }, reasonChip: { paddingHorizontal: 9, paddingVertical: 7, borderWidth: 1, borderColor: '#e7d8b8', borderRadius: 18, backgroundColor: '#fff' },
  reasonChipActive: { borderColor: '#126447', backgroundColor: '#e8f5e9' }, reasonLabel: { color: '#19362a', fontSize: 11 },
  reportInput: { minHeight: 58, borderWidth: 1, borderColor: '#e7d8b8', borderRadius: 9, backgroundColor: '#fff', padding: 9, color: '#19362a' },
});
