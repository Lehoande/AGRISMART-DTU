"use client";

import { useEffect, useRef, useState, type ComponentProps, type FormEvent } from "react";
import { ArrowLeft, Ban, BellOff, ExternalLink, FileText, Flag, Image as ImageIcon, MessageCircle, Paperclip, Pin, Search, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  apiRequest, getAuthToken, getChatAttachment, getChatConversations, getChatMessages, openOrderChat, openProductChat, openSellerChat,
  reportChatUser, searchChatMessages, sendChatMessage, uploadChatAttachment, setChatBlocked, setChatMuted, setChatPinned, touchChatPresence,
  type ChatConversation, type ChatMessage, type ChatSearchResult,
} from "@/lib/api-client";

const CHAT_ATTACHMENT_LIMIT = 4 * 1024 * 1024;
const CHAT_ATTACHMENT_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "application/pdf", "text/plain", "text/csv",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

export function BuyerSellerChatButton({ productId, sellerId, orderId, children, ...props }: Omit<ComponentProps<typeof Button>, "asChild"> & {
  productId?: number; sellerId?: number; orderId?: number;
}) {
  return (
    <Button type="button" {...props} onClick={() => {
      window.dispatchEvent(new CustomEvent("agrismart-open-inbox", { detail: { productId, sellerId, orderId } }));
    }}><MessageCircle className="size-4" />{children}</Button>
  );
}

export function ChatAccess({ productId, sellerId, orderId, conversationId, messageId, onLogin, split }: { productId?: number; sellerId?: number; orderId?: number; conversationId?: number; messageId?: number; onLogin: () => void; split?: boolean }) {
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
  return <ChatWorkspace productId={sellerId === userId && sellerId !== undefined ? undefined : productId} orderId={orderId} sellerId={sellerId} conversationId={conversationId} messageId={messageId} split={split} />;
}

function ChatWorkspace({ productId, orderId, sellerId, conversationId, messageId, split }: { productId?: number; orderId?: number; sellerId?: number; conversationId?: number; messageId?: number; split?: boolean }) {
  const [threads, setThreads] = useState<ChatConversation[]>([]);
  const [selected, setSelected] = useState<ChatConversation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "read">("all");
  const [globalSearch, setGlobalSearch] = useState("");
  const [globalFilters, setGlobalFilters] = useState({ sender_id: "", product_id: "", order_id: "", from: "", to: "" });
  const [globalResults, setGlobalResults] = useState<ChatSearchResult[]>([]);
  const [globalBusy, setGlobalBusy] = useState(false);
  const [globalError, setGlobalError] = useState("");
  const [selectedMessageId, setSelectedMessageId] = useState(messageId);

  useEffect(() => { setSelectedMessageId(messageId); }, [messageId]);

  async function searchAcrossChats(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = globalSearch.trim();
    if (q.length < 2 || globalBusy) return;
    setGlobalBusy(true); setGlobalError("");
    try { setGlobalResults(await searchChatMessages({ q, ...globalFilters })); }
    catch (reason) { setGlobalError(reason instanceof Error ? reason.message : "Không tìm được tin nhắn."); }
    finally { setGlobalBusy(false); }
  }

  async function openSearchResult(result: ChatSearchResult) {
    try {
      const conversations = await getChatConversations(AbortSignal.timeout(10000));
      const match = conversations.find(item => Number(item.id) === Number(result.conversation_id));
      if (match) { setThreads(conversations); setSelected(match); setSelectedMessageId(Number(result.message_id)); setGlobalResults([]); }
    } catch (reason) { setGlobalError(reason instanceof Error ? reason.message : "Không mở được hội thoại."); }
  }

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        if (productId) {
          const conversation = await openProductChat(productId, controller.signal);
          if (!controller.signal.aborted) setSelected(conversation);
        } else if (orderId) {
          const conversation = await openOrderChat(orderId, controller.signal, sellerId);
          if (!controller.signal.aborted) setSelected(conversation);
        } else if (sellerId) {
          const conversation = await openSellerChat(sellerId, controller.signal);
          if (!controller.signal.aborted) setSelected(conversation);
        }
        if ((!productId && !orderId && !sellerId) || split) {
          const conversations = await getChatConversations(controller.signal);
          if (!controller.signal.aborted) {
            setThreads(conversations);
            const match = conversationId ? conversations.find(item => Number(item.id) === Number(conversationId)) : undefined;
            if (match) setSelected(match);
          }
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Không tải được tin nhắn.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [productId, orderId, sellerId, conversationId, retry, split]);

  useEffect(() => {
    if (productId && !split) return;
    let active = true;
    const refresh = () => void getChatConversations(AbortSignal.timeout(10000)).then(items => {
      if (active) setThreads(items);
    }).catch(() => {});
    const timer = window.setInterval(refresh, 10000);
    window.addEventListener("agrismart-chat-read", refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("agrismart-chat-read", refresh); };
  }, [productId, sellerId, split]);

  if (selected && !split) return <ChatThread key={`${selected.id}:${selectedMessageId ?? ""}`} thread={selected} targetMessageId={selectedMessageId} onBack={productId ? undefined : () => {
    setSelected(null);
    setRetry(value => value + 1);
  }} />;
  if (loading) return <p role="status" className="py-6 text-sm text-stone-500">Đang tải cuộc trò chuyện…</p>;
  if (error) return <div className="space-y-2"><p role="alert" className="text-sm text-red-700">{error}</p>
    <Button variant="outline" size="sm" onClick={() => setRetry(value => value + 1)}>Thử lại</Button></div>;

  const term = search.trim().toLocaleLowerCase("vi-VN");
  const visible = threads.filter(thread => {
    const unread = Number(thread.unread_count) > 0;
    if (filter === "unread" && !unread) return false;
    if (filter === "read" && unread) return false;
    return !term || [thread.partner_name, thread.partner_public_id, thread.partner_shop_name, thread.last_message,
      thread.context_product_name, thread.context_shop_name, thread.context_order_id && `đơn ${thread.context_order_id}`]
      .some(value => String(value || "").toLocaleLowerCase("vi-VN").includes(term));
  });

  const list = <div className={`min-w-0 ${split && selected ? "hidden sm:block" : ""}`}>
    <form onSubmit={event => void searchAcrossChats(event)} className="mb-2 space-y-2 rounded-lg border bg-stone-50 p-2">
      <label className="relative block"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
        <input aria-label="Tìm tin nhắn trong mọi hội thoại" value={globalSearch} onChange={event => setGlobalSearch(event.target.value)}
          placeholder="Tìm nội dung tin nhắn ở mọi hội thoại" className="h-10 w-full rounded-md border bg-white pl-9 pr-3 text-sm" /></label>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">{([
        ["sender_id", "Mã người gửi"], ["product_id", "Mã sản phẩm"], ["order_id", "Mã đơn"], ["from", "Từ ngày"], ["to", "Đến ngày"],
      ] as const).map(([key, label]) => <input key={key} aria-label={label} type={key === "from" || key === "to" ? "date" : "number"} value={globalFilters[key]} min={key === "from" || key === "to" ? undefined : 1}
        onChange={event => setGlobalFilters(current => ({ ...current, [key]: event.target.value }))} placeholder={label} className="h-8 min-w-0 rounded-md border bg-white px-2 text-xs" />)}</div>
      <div className="flex justify-end"><Button size="sm" variant="outline" disabled={globalBusy || globalSearch.trim().length < 2}>{globalBusy ? "Đang tìm…" : "Tìm tin nhắn"}</Button></div>
      {!!globalError && <p role="alert" className="text-xs text-red-700">{globalError}</p>}
      {!!globalResults.length && <div className="max-h-44 divide-y overflow-auto rounded-md border bg-white">{globalResults.map(item => <button type="button" key={`${item.conversation_id}:${item.message_id}`} onClick={() => void openSearchResult(item)} className="block w-full p-2 text-left hover:bg-green-50">
        <span className="block truncate text-sm">{item.body || item.attachment_name || "Tệp đính kèm"}</span><span className="text-[11px] text-stone-500">#{item.sender_id} · {item.product_name || (item.context_order_id ? `Đơn #${item.context_order_id}` : `Hội thoại #${item.conversation_id}`)} · {new Date(item.created_at).toLocaleString("vi-VN")}</span>
      </button>)}</div>}
    </form>
    <label className="relative mb-2 block">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
      <input aria-label="Tìm cuộc trò chuyện" value={search} onChange={event => setSearch(event.target.value)}
        placeholder="Tìm tên, mã người dùng hoặc nội dung" className="h-10 w-full rounded-lg border bg-white pl-9 pr-3 text-sm" />
    </label>
    <div role="tablist" aria-label="Lọc hộp thư" className="mb-2 flex gap-2">
      {([['all', 'Tất cả'], ['unread', 'Chưa đọc'], ['read', 'Đã đọc']] as const).map(([key, label]) =>
        <button key={key} type="button" role="tab" aria-selected={filter === key} onClick={() => setFilter(key)}
          className={`rounded-full px-3 py-1.5 text-xs font-semibold ${filter === key ? "bg-green-100 text-green-900" : "bg-stone-100 text-stone-600"}`}>{label}</button>)}
    </div>
    <div className="max-h-[55dvh] divide-y divide-border overflow-auto rounded-lg border">
      {visible.length ? visible.map(thread => <div key={thread.id} className={`flex gap-2 px-3 py-3 hover:bg-secondary ${selected?.id === thread.id ? "bg-secondary" : ""}`}>
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSelected(thread)} aria-pressed={selected?.id === thread.id}>
          <span className="flex items-center gap-2"><strong className="truncate text-sm">{thread.partner_name}</strong>
            {Number(thread.unread_count) > 0 && <span className="shrink-0 rounded-full bg-amber-300 px-1.5 text-[11px] font-bold text-green-950">{Number(thread.unread_count) > 99 ? "99+" : thread.unread_count}</span>}</span>
          <span className="mt-0.5 block truncate text-[11px] text-stone-500"><span className={`mr-1 inline-block size-1.5 rounded-full ${thread.partner_online ? "bg-green-500" : "bg-stone-300"}`} />{thread.partner_public_id} · {thread.partner_role === "seller" ? "Người bán" : "Người mua"}{thread.partner_shop_name ? ` · ${thread.partner_shop_name}` : ""}{thread.muted_until ? " · Đã tắt tiếng" : ""}</span>
          <span className="mt-1 block truncate text-sm text-stone-500">{thread.last_message || "Chưa có tin nhắn"}</span>
          {(thread.context_product_name || thread.context_shop_name || thread.partner_shop_name || thread.context_order_id) && <span className="mt-1 block truncate text-[11px] text-green-800">
            {thread.context_product_name || thread.partner_shop_name || thread.context_shop_name || `Đơn hàng #${thread.context_order_id}`}
            {thread.context_order_id && (thread.context_product_name || thread.context_shop_name || thread.partner_shop_name) ? ` · Đơn #${thread.context_order_id}` : ""}
          </span>}
        </button>
        <button type="button" className="h-9 w-9 shrink-0 rounded-lg hover:bg-white" aria-label={thread.pinned ? "Bỏ ghim cuộc trò chuyện" : "Ghim cuộc trò chuyện"}
          title={thread.pinned ? "Bỏ ghim" : "Ghim"} onClick={async event => {
            event.stopPropagation();
            try { const result = await setChatPinned(thread.id, !thread.pinned); setThreads(items => items.map(item => item.id === thread.id ? { ...item, pinned: result.pinned } : item)); }
            catch (reason) { setError(reason instanceof Error ? reason.message : "Không ghim được cuộc trò chuyện."); }
          }}><Pin className={`mx-auto size-4 ${thread.pinned ? "fill-amber-400 text-amber-600" : "text-stone-500"}`} /></button>
      </div>) : <p className="p-4 text-sm text-stone-500">{threads.length ? "Không có cuộc trò chuyện phù hợp." : "Bạn chưa có cuộc trò chuyện nào."}</p>}
    </div>
  </div>;
  if (!split) return list;
  return <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
    {list}
    {selected ? <ChatThread key={`${selected.id}:${selectedMessageId ?? ""}`} thread={selected} targetMessageId={selectedMessageId} onBack={() => setSelected(null)} />
      : <p className="hidden rounded-lg bg-muted p-4 text-sm text-muted-foreground sm:block">Chọn một cuộc trò chuyện.</p>}
  </div>;
}

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  return [...new Map([...current, ...incoming].map(message => [message.id, message])).values()].sort((a, b) => a.id - b.id);
}

function ChatThread({ thread: initialThread, targetMessageId, onBack }: { thread: ChatConversation; targetMessageId?: number; onBack?: () => void }) {
  const [thread, setThread] = useState(initialThread);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [retry, setRetry] = useState(0);
  const [messageSearch, setMessageSearch] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportMessageId, setReportMessageId] = useState<number | undefined>();
  const [reportReason, setReportReason] = useState("spam");
  const [reportDetails, setReportDetails] = useState("");
  const [reporting, setReporting] = useState(false);
  const [connectionLost, setConnectionLost] = useState(false);
  const firstLoad = useRef(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const attempted = useRef<{ body: string; file: File | null; id: string } | null>(null);
  const retryTimer = useRef<number | undefined>(undefined);
  const automaticRetries = useRef(0);
  const scrolledMessage = useRef<number | undefined>(undefined);
  const lastPresenceAt = useRef(0);
  const newest = messages.at(-1)?.id;
  const blockedByMe = Boolean(thread.blocked_by_me);
  const blockedByPartner = Boolean(thread.blocked_by_partner);

  useEffect(() => { setThread(initialThread); }, [initialThread]);
  useEffect(() => {
    const key = `agrismart.chat.draft.${thread.id}`;
    setDraft(window.localStorage.getItem(key) || "");
  }, [thread.id]);
  useEffect(() => {
    let active = true;
    void readChatOutbox(thread.id).then(pending => {
      if (!active || !pending) return;
      attempted.current = pending;
      setDraft(pending.body);
      setAttachment(pending.file);
      setError("Có tin nhắn đang chờ gửi. Ứng dụng sẽ thử lại khi có mạng.");
    }).catch(() => {});
    return () => { active = false; };
  }, [thread.id]);
  useEffect(() => {
    const key = `agrismart.chat.draft.${thread.id}`;
    if (draft) window.localStorage.setItem(key, draft);
    else window.localStorage.removeItem(key);
  }, [draft, thread.id]);

  useEffect(() => {
    const onOnline = () => { if (attempted.current) void send(undefined, true); };
    window.addEventListener("online", onOnline);
    return () => { window.removeEventListener("online", onOnline); if (retryTimer.current) window.clearTimeout(retryTimer.current); };
  }, [thread.id]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let lastRead = 0;
    async function poll() {
      try {
        if (Date.now() - lastPresenceAt.current > 12000) {
          lastPresenceAt.current = Date.now();
          void touchChatPresence(thread.id).catch(() => { lastPresenceAt.current = 0; });
        }
        const result = await getChatMessages(thread.id, controller.signal, undefined, searchTerm,
          firstLoad.current && !searchTerm ? targetMessageId : undefined);
        if (controller.signal.aborted) return;
        setConnectionLost(false);
        setThread(current => ({ ...current, ...result.conversation }));
        setMessages(items => mergeMessages(items, result.messages));
        if (firstLoad.current) {
          setError("");
          setHasOlder(result.has_older);
          firstLoad.current = false;
          setHasLoaded(true);
        }
        const latestIncoming = result.messages.filter(message => !message.outgoing).at(-1)?.id ?? 0;
        if (!searchTerm && latestIncoming > lastRead && document.visibilityState === "visible") {
          await apiRequest(`/chat/${thread.id}/read`, {
            method: "POST", body: JSON.stringify({ message_id: latestIncoming }), signal: controller.signal,
          }).then(() => {
            lastRead = latestIncoming;
            window.dispatchEvent(new Event("agrismart-chat-read"));
          }).catch(() => {});
        }
      } catch (reason) {
        if (!controller.signal.aborted) setConnectionLost(true);
        if (!controller.signal.aborted && firstLoad.current) setError(reason instanceof Error ? reason.message : "Không tải được tin nhắn.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = window.setTimeout(poll, 2500);
        }
      }
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [thread.id, retry, searchTerm, targetMessageId]);

  useEffect(() => {
    let start: number | undefined;
    let stop: number | undefined;
    if (draft.trim()) {
      start = window.setTimeout(() => { void touchChatPresence(thread.id, true).catch(() => {}); }, 250);
      stop = window.setTimeout(() => { void touchChatPresence(thread.id, false).catch(() => {}); }, 5000);
    } else void touchChatPresence(thread.id, false).catch(() => {});
    return () => { if (start) window.clearTimeout(start); if (stop) window.clearTimeout(stop); };
  }, [draft, thread.id]);

  useEffect(() => { if (newest && !searchTerm) end.current?.scrollIntoView({ block: "nearest" }); }, [newest, searchTerm]);
  useEffect(() => {
    if (!targetMessageId || scrolledMessage.current === targetMessageId || !messages.some(message => Number(message.id) === Number(targetMessageId))) return;
    scrolledMessage.current = targetMessageId;
    document.getElementById(`chat-message-${targetMessageId}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [targetMessageId, messages]);

  async function loadOlder() {
    const before = messages[0]?.id;
    if (!before || loadingOlder) return;
    setLoadingOlder(true);
    setError("");
    try {
      const result = await getChatMessages(thread.id, AbortSignal.timeout(10000), before, searchTerm);
      setMessages(items => mergeMessages(items, result.messages));
      setHasOlder(result.has_older);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được tin nhắn cũ.");
    } finally { setLoadingOlder(false); }
  }

  async function send(event?: FormEvent<HTMLFormElement>, retryPrevious = false) {
    event?.preventDefault();
    const body = retryPrevious && attempted.current ? attempted.current.body : draft.trim();
    const file = retryPrevious && attempted.current ? attempted.current.file : attachment;
    if (sending || blockedByMe || blockedByPartner || (!body && !file)) return;
    const clientId = retryPrevious && attempted.current
      ? attempted.current.id
      : attempted.current && attempted.current.body === body && attempted.current.file === file
        ? attempted.current.id
        : createClientMessageId();
    attempted.current = { body, file, id: clientId };
    setSending(true);
    setError("");
    try {
      await writeChatOutbox(thread.id, attempted.current).catch(() => {});
      const encoded = file ? await uploadChatAttachment(thread.id, file, attachmentMime(file)) : undefined;
      let result: ChatMessage | undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        try { result = await sendChatMessage(thread.id, body, encoded, clientId); break; }
        catch (reason) {
          if (attempt === 2 || !navigator.onLine) throw reason;
          await new Promise(resolve => window.setTimeout(resolve, 500 * (attempt + 1)));
        }
      }
      if (!result) throw new Error("Không gửi được tin nhắn.");
      setMessages(items => mergeMessages(items, [result]));
      if (draft.trim() === body) setDraft("");
      if (attachment === file) setAttachment(null);
      if (fileInput.current && attachment === file) fileInput.current.value = "";
      attempted.current = null;
      await deleteChatOutbox(thread.id).catch(() => {});
      automaticRetries.current = 0;
      if (retryTimer.current) window.clearTimeout(retryTimer.current);
      window.dispatchEvent(new Event("agrismart-chat-read"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Chưa gửi được. Nội dung đã được giữ lại.");
      if (navigator.onLine && reason instanceof TypeError && attempted.current && automaticRetries.current < 5) {
        automaticRetries.current += 1;
        retryTimer.current = window.setTimeout(() => { void send(undefined, true); }, Math.min(30000, 1500 * 2 ** automaticRetries.current));
      }
    } finally { setSending(false); }
  }

  async function clearPendingMessage() {
    if (sending) return;
    attempted.current = null;
    automaticRetries.current = 0;
    if (retryTimer.current) window.clearTimeout(retryTimer.current);
    await deleteChatOutbox(thread.id).catch(() => {});
    setDraft(""); setAttachment(null); setError("");
    if (fileInput.current) fileInput.current.value = "";
  }

  function invalidatePendingMessage() {
    if (!attempted.current) return;
    attempted.current = null;
    automaticRetries.current = 0;
    if (retryTimer.current) window.clearTimeout(retryTimer.current);
    void deleteChatOutbox(thread.id).catch(() => {});
    setError("");
  }

  async function toggleBlock() {
    if (!blockedByMe && !window.confirm(`Chặn ${thread.partner_name}? Người này sẽ không thể gửi tin nhắn cho bạn.`)) return;
    try {
      const result = await setChatBlocked(thread.id, !blockedByMe);
      setThread(current => ({ ...current, blocked_by_me: result.blocked }));
      setError("");
      window.dispatchEvent(new Event("agrismart-chat-read"));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không cập nhật được chặn người dùng."); }
  }

  async function setMute(hours: number | null) {
    const mutedUntil = hours === null ? null : new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
    try {
      const result = await setChatMuted(thread.id, mutedUntil);
      setThread(current => ({ ...current, muted_until: result.muted_until }));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không cập nhật được thông báo."); }
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reporting) return;
    setReporting(true);
    try {
      await reportChatUser(thread.id, { reason: reportReason, ...(reportMessageId && { message_id: reportMessageId }), ...(reportDetails.trim() && { details: reportDetails.trim() }) });
      setReportOpen(false); setReportMessageId(undefined); setReportDetails(""); setError("Đã gửi báo cáo. AgriSmart sẽ xem xét nội dung này.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không gửi được báo cáo."); }
    finally { setReporting(false); }
  }

  function openContext(kind: "product" | "shop" | "order", id: number) {
    window.dispatchEvent(new CustomEvent(`agrismart-chat-open-${kind}`, {
      detail: { id, sellerView: kind === "order" && thread.partner_role === "customer" },
    }));
  }

  return <section className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center gap-2 border-b pb-2">
      {onBack && <Button type="button" variant="ghost" size="icon" aria-label="Về danh sách cuộc trò chuyện" onClick={onBack}><ArrowLeft /></Button>}
      <div className="min-w-0 flex-1"><h2 className="truncate font-semibold">{thread.partner_name}</h2>
        <p className="truncate text-[11px] text-stone-500"><span className={`mr-1 inline-block size-2 rounded-full ${thread.partner_online ? "bg-green-500" : "bg-stone-300"}`} />{thread.partner_is_typing ? "Đang nhập…" : thread.partner_online ? "Đang hoạt động" : "Ngoại tuyến"} · {thread.partner_public_id} · {thread.partner_role === "seller" ? "Người bán" : "Người mua"}{thread.partner_shop_name ? ` · ${thread.partner_shop_name}` : ""}</p></div>
      <Button type="button" variant="ghost" size="icon" title={thread.pinned ? "Bỏ ghim" : "Ghim"} aria-label={thread.pinned ? "Bỏ ghim" : "Ghim"}
        onClick={() => void setChatPinned(thread.id, !thread.pinned).then(result => setThread(value => ({ ...value, pinned: result.pinned }))).catch(reason => setError(reason instanceof Error ? reason.message : "Không ghim được."))}>
        <Pin className={`size-4 ${thread.pinned ? "fill-amber-400 text-amber-700" : ""}`} />
      </Button>
      <details className="relative"><summary aria-label="Cài đặt thông báo hội thoại" title="Cài đặt thông báo" className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-md hover:bg-stone-100"><BellOff className={`size-4 ${thread.muted_until ? "text-amber-700" : ""}`} /></summary>
        <div className="absolute right-0 top-10 z-20 min-w-40 space-y-1 rounded-lg border bg-white p-2 shadow-lg">
          <button type="button" className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-stone-100" onClick={() => void setMute(8)}>Tắt thông báo 8 giờ</button>
          <button type="button" className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-stone-100" onClick={() => void setMute(24 * 7)}>Tắt thông báo 7 ngày</button>
          {thread.muted_until && <button type="button" className="block w-full rounded px-2 py-1.5 text-left text-xs font-semibold text-green-800 hover:bg-green-50" onClick={() => void setMute(null)}>Bật lại thông báo</button>}
        </div>
      </details>
      <Button type="button" variant="ghost" size="icon" title={blockedByMe ? "Bỏ chặn" : "Chặn người dùng"} aria-label={blockedByMe ? "Bỏ chặn người dùng" : "Chặn người dùng"} onClick={() => void toggleBlock()}>
        <Ban className={`size-4 ${blockedByMe ? "text-red-700" : ""}`} />
      </Button>
      <Button type="button" variant="ghost" size="icon" title="Báo cáo người dùng" aria-label="Báo cáo người dùng" onClick={() => { setReportMessageId(undefined); setReportOpen(value => !value); }}><Flag className="size-4" /></Button>
    </div>

    {(thread.context_product_id || thread.context_order_id || thread.context_shop_name || thread.partner_shop_name) && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-green-100 bg-green-50 p-2 text-xs">
      {thread.partner_shop_name && <button type="button" className="inline-flex items-center gap-1 font-semibold text-green-900 underline" onClick={() => openContext("shop", thread.partner_id)}>
        {thread.partner_shop_name}<ExternalLink className="size-3" />
      </button>}
      {!thread.partner_shop_name && thread.context_shop_id && thread.context_shop_name && <button type="button" className="inline-flex items-center gap-1 font-semibold text-green-900 underline" onClick={() => openContext("shop", Number(thread.context_shop_id))}>
        {thread.context_shop_name}<ExternalLink className="size-3" />
      </button>}
      {thread.context_product_id && <button type="button" className="inline-flex items-center gap-1 text-green-900 underline" onClick={() => openContext("product", Number(thread.context_product_id))}>
        {thread.context_product_name || "Mở sản phẩm liên quan"}<ExternalLink className="size-3" />
      </button>}
      {thread.context_order_id && <button type="button" className="inline-flex items-center gap-1 text-green-900 underline" onClick={() => openContext("order", Number(thread.context_order_id))}>
        Đơn hàng #{thread.context_order_id}<ExternalLink className="size-3" />
      </button>}
    </div>}

    {connectionLost && <p role="status" className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">Mất kết nối. Đang tự kết nối lại…</p>}
    {attempted.current && <p role="status" className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">Tin nhắn được giữ trên thiết bị, sẽ thử gửi lại khi mạng phục hồi.</p>}
    {thread.partner_is_typing && <p role="status" className="text-xs text-green-800">{thread.partner_name} đang nhập tin nhắn…</p>}

    {reportOpen && <form onSubmit={submitReport} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
      <div className="flex items-center justify-between"><strong className="text-sm">{reportMessageId ? `Báo cáo tin nhắn #${reportMessageId}` : "Báo cáo người dùng"}</strong><button type="button" aria-label="Đóng báo cáo" onClick={() => setReportOpen(false)}><X className="size-4" /></button></div>
      <select aria-label="Lý do báo cáo" value={reportReason} onChange={event => setReportReason(event.target.value)} className="h-9 w-full rounded-md border bg-white px-2 text-sm">
        <option value="spam">Spam hoặc quảng cáo</option><option value="harassment">Quấy rối hoặc xúc phạm</option><option value="fraud">Lừa đảo</option><option value="unsafe">Nội dung không an toàn</option><option value="other">Lý do khác</option>
      </select>
      <textarea aria-label="Mô tả thêm" value={reportDetails} onChange={event => setReportDetails(event.target.value)} maxLength={1000} rows={2} placeholder="Mô tả thêm (không bắt buộc)" className="w-full rounded-md border bg-white p-2 text-sm" />
      <Button type="submit" size="sm" disabled={reporting}>{reporting ? "Đang gửi…" : "Gửi báo cáo"}</Button>
    </form>}

    {blockedByPartner && <p role="status" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Người này đã giới hạn tin nhắn trong cuộc trò chuyện.</p>}
    {blockedByMe && <p role="status" className="rounded-lg bg-red-50 p-2 text-sm text-red-800">Bạn đã chặn người này. Bỏ chặn để gửi tin nhắn.</p>}

    <form className="flex gap-2" onSubmit={event => { event.preventDefault(); firstLoad.current = true; setMessages([]); setHasOlder(false); setSearchTerm(messageSearch.trim()); setRetry(value => value + 1); }}>
      <label className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
        <input aria-label="Tìm trong hội thoại" value={messageSearch} onChange={event => setMessageSearch(event.target.value)} placeholder="Tìm trong hội thoại" className="h-9 w-full rounded-md border bg-white pl-9 pr-3 text-sm" />
      </label>
      <Button type="submit" variant="outline" size="sm">Tìm</Button>
      {searchTerm && <Button type="button" variant="ghost" size="sm" onClick={() => { setMessageSearch(""); setSearchTerm(""); setMessages([]); firstLoad.current = true; setRetry(value => value + 1); }}>Xóa</Button>}
    </form>

    <div className="h-[min(38dvh,23rem)] space-y-2 overflow-auto rounded-lg bg-stone-50 p-3" role="log" aria-label="Nội dung tin nhắn" aria-live="polite">
      {hasOlder && <Button type="button" variant="ghost" size="sm" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? "Đang tải…" : "Xem tin nhắn cũ"}</Button>}
      {loading && <p role="status" className="text-sm text-stone-500">Đang tải tin nhắn…</p>}
      {!loading && !messages.length && !error && <p className="text-sm text-stone-500">{searchTerm ? "Không tìm thấy tin nhắn phù hợp." : "Hãy gửi tin nhắn đầu tiên."}</p>}
      {messages.map(message => <div key={message.id} id={`chat-message-${message.id}`} className={`flex items-end gap-1 rounded-lg ${Number(message.id) === Number(targetMessageId) ? "bg-amber-100 ring-2 ring-amber-400" : ""} ${message.outgoing ? "justify-end" : "justify-start"}`}>
        {!message.outgoing && <button type="button" title="Báo cáo tin nhắn" aria-label={`Báo cáo tin nhắn ${message.id}`} className="mb-2 rounded p-1 text-stone-500 hover:bg-amber-50 hover:text-amber-800" onClick={() => { setReportMessageId(message.id); setReportOpen(true); }}><Flag className="size-3" /></button>}
        <div className={`max-w-[88%] rounded-xl px-3 py-2 text-sm ${message.outgoing ? "bg-green-100 text-green-950" : "border bg-white"}`}>
          {!!message.has_attachment && <ChatAttachment conversationId={thread.id} message={message} />}
          {!!message.body && <p className="whitespace-pre-wrap break-words">{message.body}</p>}
          <div className="mt-1 flex flex-wrap items-center justify-end gap-x-2 text-[11px] text-stone-600">
            <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleString("vi-VN")}</time>
            {message.outgoing && <span>{message.is_read ? "Đã đọc" : "Đã gửi"}</span>}
          </div>
        </div>
      </div>)}
      {sending && <p className="text-right text-[11px] text-stone-500">Đang gửi…</p>}
      <div ref={end} />
    </div>
    {!!error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!!error && attempted.current && <Button type="button" variant="ghost" size="sm" disabled={sending} onClick={() => void clearPendingMessage()}>Xóa tin đang chờ</Button>}
    <form onSubmit={event => void send(event)} className="space-y-2">
      <textarea aria-label="Nội dung tin nhắn" placeholder="Nhập tin nhắn" rows={2} maxLength={2000} value={draft} disabled={sending || blockedByMe || blockedByPartner}
        onChange={event => { if (attempted.current && event.target.value.trim() !== attempted.current.body) invalidatePendingMessage(); setDraft(event.target.value); }} className="block w-full resize-none rounded-md border bg-white px-3 py-2 text-sm" />
      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileInput} aria-label="Đính kèm ảnh hoặc tệp" className="hidden" type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf,text/plain,text/csv,.doc,.docx,.xls,.xlsx" disabled={sending || blockedByMe || blockedByPartner}
          onChange={event => {
            const file = event.target.files?.[0] ?? null;
            setError("");
            if (file && (!(CHAT_ATTACHMENT_TYPES.has(attachmentMime(file))) || file.size > CHAT_ATTACHMENT_LIMIT)) {
              setError(file.size > CHAT_ATTACHMENT_LIMIT ? "Tệp đính kèm tối đa 4 MB." : "Định dạng chưa hỗ trợ. Chọn ảnh, PDF, TXT, CSV, DOC/DOCX hoặc XLS/XLSX.");
              event.target.value = ""; setAttachment(null); return;
            }
            if (attempted.current && attempted.current.file !== file) invalidatePendingMessage();
            setAttachment(file);
          }} />
        <Button type="button" variant="outline" size="sm" disabled={sending || blockedByMe || blockedByPartner} onClick={() => fileInput.current?.click()}><Paperclip className="size-4" />Ảnh hoặc tệp</Button>
        {attachment && <div className="flex min-w-0 items-center gap-2 rounded-lg border bg-white p-1.5">
          {attachmentMime(attachment).startsWith("image/") && <ChatDraftPreview file={attachment} />}
          <span className="max-w-56 truncate text-xs text-stone-600">{attachment.name} · {formatSize(attachment.size)}</span>
        </div>}
        {attachment && <Button type="button" variant="ghost" size="icon" aria-label="Bỏ tệp đính kèm" disabled={sending} onClick={() => { invalidatePendingMessage(); setAttachment(null); if (fileInput.current) fileInput.current.value = ""; }}><X className="size-4" /></Button>}
        <Button type="submit" size="sm" className="ml-auto" disabled={sending || blockedByMe || blockedByPartner || (!draft.trim() && !attachment)}>
          <Send className="size-4" />{sending ? "Đang gửi…" : error && attempted.current ? "Thử gửi lại" : "Gửi"}
        </Button>
      </div>
    </form>
  </section>;
}

function ChatAttachment({ conversationId, message }: { conversationId: number; message: ChatMessage }) {
  const [source, setSource] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    getChatAttachment(conversationId, message.id, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setSource(url);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [conversationId, message.id]);
  if (failed) return <p role="status" className="mb-1 text-xs text-red-700">Không tải được tệp. Hãy tải lại cuộc trò chuyện.</p>;
  if (message.has_image) return source
    ? <img src={source} alt={message.attachment_name || "Ảnh trong tin nhắn"} className="mb-1 max-h-48 max-w-full rounded-lg object-contain" />
    : <p className="mb-1 text-xs text-stone-500">Đang tải ảnh…</p>;
  return <a href={source || undefined} download={message.attachment_name || "tep-dinh-kem"} className="mb-1 flex items-center gap-2 rounded-lg border bg-white/70 p-2 text-sm text-green-900 underline">
    {source ? <FileText className="size-4 shrink-0" /> : <ImageIcon className="size-4 shrink-0" />}
    <span className="truncate">{message.attachment_name || "Tệp đính kèm"}</span>
    {message.attachment_size && <span className="shrink-0 text-[11px] text-stone-500">{formatSize(Number(message.attachment_size))}</span>}
  </a>;
}

function ChatDraftPreview({ file }: { file: File }) {
  const [source, setSource] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSource(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return source ? <img src={source} alt="Ảnh chuẩn bị gửi" className="size-10 rounded object-cover" /> : null;
}

function attachmentMime(file: File) {
  const mime = file.type.toLowerCase();
  return CHAT_ATTACHMENT_TYPES.has(mime) ? mime : mimeFromFile(file.name);
}

function createClientMessageId() {
  return globalThis.crypto?.randomUUID?.().replaceAll("-", "")
    || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

function mimeFromFile(name: string) {
  const extension = name.split(".").at(-1)?.toLowerCase();
  return ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf",
    txt: "text/plain", csv: "text/csv", doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } as Record<string, string>)[extension || ""] || "";
}

function formatSize(size: number) { return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`; }

type PendingChatMessage = { body: string; file: File | null; id: string };
let chatOutboxDatabase: Promise<IDBDatabase> | undefined;
function openChatOutbox() {
  if (!globalThis.indexedDB) return Promise.reject(new Error("Bộ nhớ tin nhắn chưa sẵn sàng."));
  if (!chatOutboxDatabase) chatOutboxDatabase = new Promise((resolve, reject) => {
    const request = indexedDB.open("agrismart-chat-outbox", 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains("pending")) request.result.createObjectStore("pending", { keyPath: "conversationId" }); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Không mở được hàng đợi tin nhắn."));
  });
  return chatOutboxDatabase;
}
async function writeChatOutbox(conversationId: number, message: PendingChatMessage) {
  const database = await openChatOutbox();
  await new Promise<void>((resolve, reject) => { const transaction = database.transaction("pending", "readwrite"); transaction.objectStore("pending").put({ conversationId, ...message }); transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); });
}
async function readChatOutbox(conversationId: number): Promise<PendingChatMessage | undefined> {
  const database = await openChatOutbox();
  return new Promise((resolve, reject) => { const request = database.transaction("pending", "readonly").objectStore("pending").get(conversationId); request.onsuccess = () => resolve(request.result ? { body: request.result.body, file: request.result.file || null, id: request.result.id } : undefined); request.onerror = () => reject(request.error); });
}
async function deleteChatOutbox(conversationId: number) {
  const database = await openChatOutbox();
  await new Promise<void>((resolve, reject) => { const transaction = database.transaction("pending", "readwrite"); transaction.objectStore("pending").delete(conversationId); transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); });
}
