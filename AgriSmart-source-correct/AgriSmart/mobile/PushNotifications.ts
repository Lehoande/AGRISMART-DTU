import { useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';

type Request = <T>(path: string, payload?: object, token?: string, method?: string) => Promise<T>;

const idKey = 'agrismart.push.installation';
const ownerKey = 'agrismart.push.owner';
const nativeBuild = Constants.executionEnvironment !== 'storeClient' && (Platform.OS === 'android' || Platform.OS === 'ios');
const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
const available = nativeBuild && typeof projectId === 'string' && !!projectId;

export function usePushNotifications(
  userId: number | undefined, token: string | undefined, request: Request,
  onOpen: (orderId?: number, conversationId?: number, messageId?: number) => void,
) {
  const [owner, setOwner] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const open = useRef(onOpen);
  open.current = onOpen;

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(ownerKey).then(saved => {
      if (active) setOwner(saved ? Number(saved) : null);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!available || !token || owner !== userId) return;
    let active = true;
    let subscription: { remove: () => void } | undefined;
    const seen = new Set<string>();
    const seenKey = `agrismart.push.seen.${userId}`;
    void import('expo-notifications').then(async notifications => {
      if (!active) return;
      const saved = await AsyncStorage.getItem(seenKey).catch(() => null);
      if (saved) {
        try {
          const identifiers: unknown = JSON.parse(saved);
          if (Array.isArray(identifiers)) identifiers.filter((id): id is string => typeof id === 'string').slice(-100).forEach(id => seen.add(id));
        } catch { /* Ignore malformed deduplication state. */ }
      }
      notifications.setNotificationHandler({
        handleNotification: async () => {
          const enabled = (await AsyncStorage.getItem(ownerKey)) === String(userId);
          return { shouldShowBanner: enabled, shouldShowList: enabled, shouldPlaySound: enabled, shouldSetBadge: false };
        },
      });
      const handle = (response: Parameters<Parameters<typeof notifications.addNotificationResponseReceivedListener>[0]>[0]) => {
        if (!active) return;
        const { request: received } = response.notification;
        const { kind, orderId, conversationId, messageId } = received.content.data ?? {};
        if (seen.has(received.identifier) || kind !== 'agri-update') return;
        seen.add(received.identifier);
        if (seen.size > 100) seen.delete(seen.values().next().value!);
        void AsyncStorage.setItem(seenKey, JSON.stringify(Array.from(seen))).catch(() => {});
        void notifications.clearLastNotificationResponseAsync().catch(() => {});
        open.current(
          typeof orderId === 'number' && Number.isSafeInteger(orderId) && orderId > 0 ? orderId : undefined,
          typeof conversationId === 'number' && Number.isSafeInteger(conversationId) && conversationId > 0 ? conversationId : undefined,
          typeof messageId === 'number' && Number.isSafeInteger(messageId) && messageId > 0 ? messageId : undefined,
        );
      };
      subscription = notifications.addNotificationResponseReceivedListener(handle);
      const last = await notifications.getLastNotificationResponseAsync();
      if (last) handle(last);
    }).catch(() => {});
    return () => { active = false; subscription?.remove(); };
  }, [token, userId, owner]);

  async function disable() {
    const id = await AsyncStorage.getItem(idKey);
    if (id && token) await request(`/notifications/push-devices/${id}`, undefined, token, 'DELETE');
    await AsyncStorage.removeItem(ownerKey);
    setOwner(null);
  }

  async function toggle() {
    if (!token || !userId || lock.current) return;
    if (!available && owner !== userId) {
      Alert.alert('Thông báo đẩy chưa sẵn sàng', 'Cần bản cài AgriSmart riêng có cấu hình thông báo đẩy.');
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      if (owner === userId) {
        await disable();
        return;
      }
      const notifications = await import('expo-notifications');
      if (Platform.OS === 'android') {
        await notifications.setNotificationChannelAsync('orders', { name: 'Cập nhật AgriSmart', importance: notifications.AndroidImportance.DEFAULT });
      }
      const current = await notifications.getPermissionsAsync();
      const granted = current.granted || (await notifications.requestPermissionsAsync()).granted;
      if (!granted) throw new Error('Hãy cấp quyền thông báo cho AgriSmart trong cài đặt thiết bị.');
      let id = await AsyncStorage.getItem(idKey);
      if (!id) {
        id = randomUUID();
        await AsyncStorage.setItem(idKey, id);
      }
      const push = await notifications.getExpoPushTokenAsync({ projectId });
      await request(`/notifications/push-devices/${id}`, { token: push.data }, token, 'PUT');
      await AsyncStorage.setItem(ownerKey, String(userId));
      setOwner(userId);
    } catch (error) {
      Alert.alert('Chưa cập nhật được thông báo đẩy', error instanceof Error ? error.message : 'Hãy thử lại.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function signOut() {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      try {
        await disable();
      } catch {
        // Logout remains available offline. The server sends only generic push text.
        await AsyncStorage.removeItem(ownerKey).catch(() => {});
        setOwner(null);
      }
      if (available) {
        const notifications = await import('expo-notifications').catch(() => null);
        await notifications?.clearLastNotificationResponseAsync().catch(() => {});
      }
      return true;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return { enabled: owner !== null && owner === userId, busy, toggle, signOut };
}
