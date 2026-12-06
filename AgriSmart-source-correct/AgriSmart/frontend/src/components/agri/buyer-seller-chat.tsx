"use client";

import { useEffect, useRef, useState, type ComponentProps, type FormEvent } from "react";
import { ArrowLeft, MessageCircle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  apiRequest, getAuthToken, getChatConversations, getChatImage, getChatMessages, openProductChat, sendChatMessage,
  type ChatConversation, type ChatMessage,
} from "@/lib/api-client";

export function BuyerSellerChatButton({ productId, sellerId, children, ...props }: Omit<ComponentProps<typeof Button>, "asChild"> & {
  productId?: number; sellerId?: number;
}) {
  return (
    <Button type="button" {...props} onClick={() => {
      window.dispatchEvent(new CustomEvent("agrismart-open-inbox", { detail: { productId, sellerId } }));
    }}><MessageCircle className="size-4" />{children}</Button>
  );
}

export function ChatAccess({ productId, sellerId, onLogin, split }: { productId?: number; sellerId?: number; onLogin: () => void; split?: boolean }) {
  const token = getAuthToken();
  const [userId, setUserId] = useState<number>();
  const [access, setAccess] = useState<"loading" | "customer" | "seller" | "unsupported" | "login" | "error">(token ? "loading" : "login");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    apiRequest<{ id: number; role?: string }>("/auth/me", { signal: controller.signal }).then(({ id, role }) => {
      if (!controller.signal.aborted) {
        setUserId(Number(id));
        setAccess(role === "customer" || role === "seller" ? role : "unsupported");
      }
    }).catch(reason => {
      if (controller.signal.aborted) return;
      setAccess(reason instanceof Error && /invalid or expired token|please log in/i.test(reason.message) ? "login" : "error");
    });
    return () => controller.abort();
  }, [token, retry]);

  if (access === "loading") return <p role="status" className="text-sm text-stone-600">Đang kiểm tra tài khoản…</p>;
  if (access === "error") return <div className="space-y-2"><p role="alert" className="text-sm text-red-700">Chưa kiểm tra được tài khoản.</p>
    <Button variant="outline" size="sm" onClick={() => { setAccess("loading"); setRetry(value => value + 1); }}>Thử lại</Button></div>;
  if (access === "unsupported") return <p className="text-sm text-stone-600">Tin nhắn dành cho tài khoản người mua và người bán.</p>;
  if (access === "login") return <div className="space-y-3">
        <p className="text-sm text-stone-600">Đăng nhập tài khoản AgriSmart để gửi và xem tin nhắn.</p>
        <Button onClick={onLogin}>Đăng nhập</Button>
      </div>;
  return <ChatWorkspace productId={sellerId === userId && sellerId !== undefined ? undefined : productId} split={split} />;
}

function ChatWorkspace({ productId, split }: { productId?: number; split?: boolean }) {
  const [threads, setThreads] = useState<ChatConversation[]>([]);
  const [selected, setSelected] = useState<ChatConversation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        if (productId) {
          const conversation = await openProductChat(productId, controller.signal);
          if (!controller.signal.aborted) setSelected(conversation);
        }
        if (!productId || split) {
          const conversations = await getChatConversations(controller.signal);
          if (!controller.signal.aborted) setThreads(conversations);
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Không tải được tin nhắn.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [productId, retry, split]);

  if (selected && !split) return <ChatThread key={selected.id} thread={selected} onBack={productId ? undefined : () => {
    setSelected(null);
    setRetry(value => value + 1);
  }} />;
  if (loading) return <p role="status" className="py-6 text-sm text-stone-500">Đang tải cuộc trò chuyện…</p>;
  if (error) return <div className="space-y-2"><p role="alert" className="text-sm text-red-700">{error}</p>
    <Button variant="outline" size="sm" onClick={() => setRetry(value => value + 1)}>Thử lại</Button></div>;

  const list = <div className={`max-h-[55dvh] overflow-auto divide-y divide-border rounded-lg border ${split && selected ? "hidden sm:block" : ""}`}>
    {threads.length ? threads.map(thread => <button key={thread.id} type="button" onClick={() => setSelected(thread)}
      aria-pressed={selected?.id === thread.id}
      className={`block w-full px-3 py-3 text-left hover:bg-secondary ${selected?.id === thread.id ? "bg-secondary" : ""}`}>
      <strong className="block text-sm">{thread.partner_name}</strong>
      <span className="block truncate text-sm text-stone-500">{thread.last_message || "Chưa có tin nhắn"}</span>
    </button>) : <p className="p-4 text-sm text-stone-500">Bạn chưa có cuộc trò chuyện nào.</p>}
  </div>;
  if (!split) return list;
  return <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
    {list}
    {selected ? (
      <ChatThread key={selected.id} thread={selected} onBack={() => setSelected(null)} />
    ) : <p className="hidden rounded-lg bg-muted p-4 text-sm text-muted-foreground sm:block">Chọn một cuộc trò chuyện.</p>}
  </div>;
}

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  return [...new Map([...current, ...incoming].map(message => [message.id, message])).values()].sort((a, b) => a.id - b.id);
}

function ChatThread({ thread, onBack }: { thread: ChatConversation; onBack?: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [retry, setRetry] = useState(0);
  const firstLoad = useRef(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const newest = messages.at(-1)?.id;

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let lastRead = 0;
    async function poll() {
      try {
        const result = await getChatMessages(thread.id, controller.signal);
        if (controller.signal.aborted) return;
        setMessages(items => mergeMessages(items, result.messages));
        if (firstLoad.current) {
          setError("");
          setHasOlder(result.has_older);
          firstLoad.current = false;
          setHasLoaded(true);
        }
        const latest = result.messages.at(-1)?.id ?? 0;
        if (latest > lastRead && document.visibilityState === "visible") {
          await apiRequest(`/chat/${thread.id}/read`, {
            method: "POST", body: JSON.stringify({ message_id: latest }), signal: controller.signal,
          }).then(() => {
            lastRead = latest;
            window.dispatchEvent(new Event("agrismart-chat-read"));
          }).catch(() => {});
        }
      } catch (reason) {
        if (!controller.signal.aborted && firstLoad.current) setError(reason instanceof Error ? reason.message : "Không tải được tin nhắn.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = window.setTimeout(poll, 4000);
        }
      }
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [thread.id, retry]);

  useEffect(() => { if (newest) end.current?.scrollIntoView({ block: "nearest" }); }, [newest]);

  async function loadOlder() {
    const before = messages[0]?.id;
    if (!before || loadingOlder) return;
    setLoadingOlder(true);
    setError("");
    try {
      const result = await getChatMessages(thread.id, AbortSignal.timeout(10000), before);
      setMessages(items => mergeMessages(items, result.messages));
      setHasOlder(result.has_older);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được tin nhắn cũ.");
    } finally { setLoadingOlder(false); }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || (!draft.trim() && !image)) return;
    setSending(true);
    setError("");
    try {
      const data = image ? await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(new Error("Không đọc được ảnh."));
        reader.readAsDataURL(image);
      }) : undefined;
      const result = await sendChatMessage(thread.id, draft.trim(), data);
      setMessages(items => mergeMessages(items, [result]));
      setDraft("");
      setImage(null);
      if (fileInput.current) fileInput.current.value = "";
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không gửi được tin nhắn.");
    } finally { setSending(false); }
  }

  return <section className="min-w-0 space-y-3">
    <div className="flex items-center gap-2 border-b pb-2">
      {onBack && <Button type="button" variant="ghost" size="icon" aria-label="Về danh sách cuộc trò chuyện" onClick={onBack}><ArrowLeft /></Button>}
      <h2 className="truncate font-semibold">{thread.partner_name}</h2>
    </div>
    <div className="h-[min(38dvh,23rem)] space-y-2 overflow-auto rounded-lg bg-stone-50 p-3" role="log" aria-label="Nội dung tin nhắn">
      {hasOlder && <Button type="button" variant="ghost" size="sm" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? "Đang tải…" : "Xem tin nhắn cũ"}</Button>}
      {loading && <p className="text-sm text-stone-500">Đang tải tin nhắn…</p>}
      {!loading && !messages.length && !error && <p className="text-sm text-stone-500">Hãy gửi tin nhắn đầu tiên.</p>}
      {messages.map(message => <div key={message.id} className={`flex ${message.outgoing ? "justify-end" : "justify-start"}`}>
        <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${message.outgoing ? "bg-green-100 text-green-950" : "border bg-white"}`}>
          {!!message.has_image && <ChatImage conversationId={thread.id} messageId={message.id} />}
          {!!message.body && <p className="whitespace-pre-wrap break-words">{message.body}</p>}
          <time dateTime={message.created_at} className="mt-1 block text-[11px] text-stone-600">{new Date(message.created_at).toLocaleString("vi-VN")}</time>
        </div>
      </div>)}
      <div ref={end} />
    </div>
    {!!error && <div className="flex items-center gap-2"><p role="alert" className="text-sm text-red-700">{error}</p>
      {!hasLoaded && <Button type="button" variant="ghost" size="sm" onClick={() => { setError(""); setLoading(true); setRetry(value => value + 1); }}>Tải lại</Button>}</div>}
    <form onSubmit={send} className="space-y-2">
      <textarea aria-label="Nội dung tin nhắn" placeholder="Nhập tin nhắn" rows={2} maxLength={2000} value={draft} disabled={sending}
        onChange={event => setDraft(event.target.value)} className="block w-full resize-none rounded-md border bg-white px-3 py-2 text-sm" />
      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileInput} aria-label="Đính kèm ảnh JPEG" className="hidden" type="file" accept="image/jpeg" disabled={sending} onChange={event => {
          const file = event.target.files?.[0] ?? null;
          setError("");
          if (file && (file.type !== "image/jpeg" || file.size > 4 * 1024 * 1024)) {
            setError("Chọn ảnh JPEG tối đa 4 MB.");
            event.target.value = "";
            setImage(null);
            return;
          }
          setImage(file);
        }} />
        <Button type="button" variant="outline" size="sm" disabled={sending} onClick={() => fileInput.current?.click()}>Đính kèm ảnh</Button>
        {image && <Button type="button" variant="ghost" size="sm" disabled={sending} onClick={() => {
          setImage(null);
          if (fileInput.current) fileInput.current.value = "";
        }}>Bỏ ảnh</Button>}
        <Button type="submit" size="sm" className="ml-auto" disabled={sending || (!draft.trim() && !image)}><Send className="size-4" />{sending ? "Đang gửi…" : "Gửi"}</Button>
      </div>
    </form>
  </section>;
}

function ChatImage({ conversationId, messageId }: { conversationId: number; messageId: number }) {
  const [source, setSource] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    getChatImage(conversationId, messageId, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setSource(url);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [conversationId, messageId]);

  return source ? <img src={source} alt="Ảnh trong tin nhắn" className="mb-1 max-h-44 max-w-full rounded-lg object-contain" />
    : <p className="text-xs">{failed ? "Không tải được ảnh." : "Đang tải ảnh…"}</p>;
}
