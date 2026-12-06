import { launchImageLibraryAsync } from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, FlatList, Image, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

type Conversation = { id: number; partner_name: string; last_message?: string; updated_at: string };
type Message = { id: number; body: string; created_at: string; outgoing: boolean | number; has_image?: boolean | number };
type Thread = { conversation: Conversation; messages: Message[]; has_older: boolean };
type Request = <T>(path: string, payload?: object, token?: string) => Promise<T>;

export function MobileChat({ token, productId, apiUrl, request, autoRefresh, onBack, onRead }: {
  token: string; productId?: number; apiUrl: string; request: Request; autoRefresh: boolean; onBack: () => void; onRead: () => void;
}) {
  const [threads, setThreads] = useState<Conversation[]>([]);
  const [thread, setThread] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [photo, setPhoto] = useState<{ uri: string; data: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [older, setOlder] = useState(false);
  const [fetchingOlder, setFetchingOlder] = useState(false);
  const [productOpened, setProductOpened] = useState(false);
  const list = useRef<FlatList<Message>>(null);
  const sendLock = useRef(false);
  const latestScrollId = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (thread) return;
    let active = true;
    setLoading(true);
    setError('');
    if (productId && !productOpened) {
      request<Conversation>('/chat/by-product', { product_id: productId }, token)
        .then(conversation => {
          if (active) { setProductOpened(true); setThread(conversation); }
        })
        .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Không mở được cuộc trò chuyện.'); })
        .finally(() => { if (active) setLoading(false); });
    } else {
      request<Conversation[]>('/chat', undefined, token)
        .then(items => { if (active) setThreads(items); })
        .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Không tải được tin nhắn.'); })
        .finally(() => { if (active) setLoading(false); });
    }
    return () => { active = false; };
  }, [productId, productOpened, reload, request, thread, token]);

  useEffect(() => {
    if (!thread) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    setLoading(true);
    setError('');
    let initialLoad = true;
    let lastRead = 0;
    async function poll() {
      try {
        const result = await request<Thread>(`/chat/${thread?.id}`, undefined, token);
        if (!active) return;
        setMessages(current => mergeMessages(current, result.messages));
        if (initialLoad) setOlder(result.has_older);
        setError('');
        const latest = result.messages.at(-1)?.id ?? 0;
        if (latest > lastRead && AppState.currentState === 'active') {
          try {
            await request(`/chat/${thread?.id}/read`, { message_id: latest }, token);
            lastRead = latest;
            if (active) onRead();
          } catch {}
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Không tải được cuộc trò chuyện.');
      } finally {
        if (active) {
          initialLoad = false;
          setLoading(false);
          if (autoRefresh) timer = setTimeout(() => void poll(), 6000);
        }
      }
    }
    void poll();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') setReload(value => value + 1);
    });
    return () => { active = false; clearTimeout(timer); subscription.remove(); };
  }, [autoRefresh, onRead, reload, request, thread, token]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  });

  function back() {
    if (sending || fetchingOlder) return;
    if (!thread || productId) { onBack(); return; }
    setMessages([]);
    setDraft('');
    setPhoto(null);
    setOlder(false);
    latestScrollId.current = undefined;
    setThread(null);
  }

  async function loadOlder() {
    if (!thread || !messages.length || fetchingOlder) return;
    setFetchingOlder(true);
    try {
      const result = await request<Thread>(`/chat/${thread.id}?before=${messages[0].id}`, undefined, token);
      setOlder(result.has_older);
      setMessages(current => mergeMessages(current, result.messages));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không tải được tin nhắn cũ.');
    } finally {
      setFetchingOlder(false);
    }
  }

  async function choosePhoto() {
    try {
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.55 });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset?.base64) throw new Error('Không đọc được ảnh đã chọn.');
      if (asset.base64.length > Math.ceil(4 * 1024 * 1024 / 3) * 4) throw new Error('Hãy chọn ảnh nhỏ hơn 4 MB.');
      setPhoto({ uri: asset.uri, data: asset.base64 });
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không mở được thư viện ảnh.');
    }
  }

  async function send() {
    const body = draft.trim();
    if (!thread || (!body && !photo) || sendLock.current) return;
    sendLock.current = true;
    setSending(true);
    setError('');
    try {
      const message = await request<Message>(`/chat/${thread.id}`, { body, ...(photo && { image: { mimeType: 'image/jpeg', data: photo.data } }) }, token);
      setMessages(current => mergeMessages(current, [message]));
      setDraft('');
      setPhoto(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không gửi được tin nhắn.');
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={back}
          disabled={sending || fetchingOlder} style={styles.iconButton}>
          <Image accessible={false} style={styles.icon} source={require('./assets/search-back.png')} />
        </Pressable>
        <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{thread?.partner_name || 'Tin nhắn'}</Text>
        {thread && !autoRefresh ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Tải tin nhắn mới" style={styles.iconButton}
            onPress={() => setReload(value => value + 1)}><Text style={styles.link}>Tải lại</Text></Pressable>
        ) : <View style={styles.iconButton} />}
      </View>
      {!!error && <View style={styles.feedback}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Pressable accessibilityRole="button" onPress={() => setReload(value => value + 1)}><Text style={styles.link}>Tải lại</Text></Pressable>
      </View>}
      {thread ? (
        <>
          <FlatList ref={list} data={messages} keyExtractor={item => String(item.id)}
            style={styles.page} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => {
              const newest = messages.at(-1)?.id;
              if (newest !== undefined && newest !== latestScrollId.current) {
                latestScrollId.current = newest;
                list.current?.scrollToEnd({ animated: true });
              }
            }}
            ListHeaderComponent={older ? (
              <Pressable accessibilityRole="button" disabled={fetchingOlder} style={styles.loadOlder} onPress={() => void loadOlder()}>
                <Text style={styles.link}>{fetchingOlder ? 'Đang tải…' : 'Xem tin nhắn cũ'}</Text>
              </Pressable>
            ) : undefined}
            ListEmptyComponent={loading ? <ActivityIndicator color="#14532d" /> : !error ? <Text style={styles.hint}>Chưa có tin nhắn. Gửi lời chào để bắt đầu.</Text> : undefined}
            renderItem={({ item }) => (
              <View style={[styles.bubble, item.outgoing ? styles.outgoing : styles.incoming]}>
                {!!item.has_image && <Image accessibilityLabel="Ảnh trong tin nhắn" style={styles.photo} resizeMode="contain"
                  source={{ uri: apiUrl + '/chat/' + thread.id + '/messages/' + item.id + '/image', headers: { Authorization: 'Bearer ' + token } }} />}
                {!!item.body && <Text style={styles.message}>{item.body}</Text>}
                <Text style={styles.time}>{new Date(item.created_at).toLocaleString('vi-VN')}</Text>
              </View>
            )}
          />
          {photo && <View style={styles.attachment}>
            <Image accessibilityLabel="Ảnh chuẩn bị gửi" source={{ uri: photo.uri }} style={styles.preview} />
            <Pressable accessibilityRole="button" disabled={sending} onPress={() => setPhoto(null)}><Text style={styles.link}>Bỏ ảnh</Text></Pressable>
          </View>}
          <View style={styles.composer}>
            <Pressable accessibilityRole="button" accessibilityLabel="Chọn ảnh từ thư viện" disabled={sending}
              onPress={() => void choosePhoto()} style={styles.iconButton}>
              <Image accessible={false} style={styles.icon} source={require('./assets/camera-gallery.png')} />
            </Pressable>
            <TextInput accessibilityLabel="Tin nhắn" placeholder="Nhập tin nhắn" placeholderTextColor="#64746a"
              value={draft} onChangeText={setDraft} multiline maxLength={2000} editable={!sending} style={styles.input} />
            <Pressable accessibilityRole="button" accessibilityLabel="Gửi tin nhắn" disabled={(!draft.trim() && !photo) || sending}
              style={[styles.send, ((!draft.trim() && !photo) || sending) && styles.disabled]} onPress={() => void send()}>
              {sending ? <ActivityIndicator color="#fff" /> : <Image accessible={false} style={styles.sendIcon} source={require('./assets/ai-send.png')} />}
            </Pressable>
          </View>
        </>
      ) : (
        <FlatList style={styles.page} data={threads} keyExtractor={item => String(item.id)}
          contentContainerStyle={styles.list} refreshing={loading} onRefresh={() => setReload(value => value + 1)}
          ListEmptyComponent={loading ? <ActivityIndicator color="#14532d" /> : !error
            ? <Text style={styles.hint}>Chưa có cuộc trò chuyện nào.</Text> : undefined}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" style={styles.threadRow} onPress={() => {
              setMessages([]); setOlder(false); setThread(item);
            }}>
              <View style={styles.avatar}><Image accessible={false} style={styles.icon} source={require('./assets/account.png')} /></View>
              <View style={styles.threadText}>
                <Text style={styles.partner}>{item.partner_name}</Text>
                <Text numberOfLines={1} style={styles.hint}>{item.last_message || 'Mở cuộc trò chuyện'}</Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

function mergeMessages(current: Message[], incoming: Message[]) {
  const items = new Map(current.map(message => [message.id, message]));
  for (const message of incoming) items.set(message.id, message);
  return [...items.values()].sort((a, b) => a.id - b.id);
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#fafaf9' },
  header: { minHeight: 49, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5ebe3' },
  title: { flex: 1, textAlign: 'center', color: '#19362a', fontSize: 19, fontWeight: '800' },
  iconButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  icon: { width: 22, height: 22 },
  feedback: { paddingHorizontal: 14, paddingVertical: 6, gap: 7, backgroundColor: '#fff' },
  error: { color: '#a52a24' },
  link: { color: '#126447', fontWeight: '700' },
  list: { padding: 14, gap: 9 },
  loadOlder: { paddingVertical: 8, alignItems: 'center' },
  hint: { color: '#52645a' },
  threadRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10,
    borderWidth: 1, borderColor: '#e5ebe3', backgroundColor: '#fff', borderRadius: 12 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#edf7ee' },
  threadText: { flex: 1, gap: 4 },
  partner: { color: '#19362a', fontSize: 15, fontWeight: '800' },
  bubble: { maxWidth: '87%', padding: 10, borderRadius: 13, gap: 5 },
  outgoing: { alignSelf: 'flex-end', backgroundColor: '#dcfce7' },
  incoming: { alignSelf: 'flex-start', backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5ebe3' },
  message: { color: '#19362a', lineHeight: 20 },
  time: { color: '#52645a', fontSize: 11 },
  attachment: { flexDirection: 'row', gap: 12, alignItems: 'center', padding: 12, backgroundColor: '#fff' },
  preview: { width: 54, height: 54, borderRadius: 8 },
  photo: { width: 190, maxWidth: '100%', height: 164, borderRadius: 8, backgroundColor: '#edf7ee' },
  composer: { flexDirection: 'row', gap: 8, alignItems: 'flex-end', backgroundColor: '#fff', padding: 12 },
  input: { flex: 1, minHeight: 44, maxHeight: 108, borderRadius: 12, padding: 10,
    borderWidth: 1, borderColor: '#c8d5c7', color: '#19362a' },
  send: { width: 44, height: 44, borderRadius: 11, backgroundColor: '#14532d', alignItems: 'center', justifyContent: 'center' },
  sendIcon: { width: 22, height: 22, tintColor: '#fff' },
  disabled: { opacity: 0.5 },
});
