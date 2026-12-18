"use client";

import ReactMarkdown from "react-markdown";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { usePathname, useRouter } from "next/navigation";
import { ChatAccess } from "@/components/agri/buyer-seller-chat";
import { apiRequest, getApiProducts, getAuthToken } from "@/lib/api-client";
import { useNav } from "@/lib/nav-store";
import {
  Bot,
  MessageSquare,
  X,
  Send,
  Sparkles,
  RotateCcw,
  ShoppingBasket,
  ChevronDown,
  Truck,
  Leaf,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { askBuyerAi } from "@/lib/api-client";

type ChatMessage = {
  id: string;
  sender: "ai" | "user";
  text: string;
  time: string;
  disclaimer?: string;
};

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: "welcome",
    sender: "ai",
    text: "Xin chào bạn! Mình là AgriSmart AI 🌱, trợ lý tư vấn khách hàng chuyên hỗ trợ mua bán nông sản trên website AgriSmart.\n\nMình có thể hỗ trợ bạn:\n• Tìm kiếm & tư vấn nông sản tươi ngon, đúng mùa vụ 🥬 🍊\n• Tra cứu giá bán, tồn kho, nguồn gốc xuất xứ\n• Chính sách giao hàng: Phí ship **25.000 ₫**, miễn phí ship từ **250.000 ₫** 🚚\n• Hướng dẫn đặt hàng, thanh toán và kiểm tra đơn hàng\n\nBạn cần mình tư vấn sản phẩm nào hôm nay?",
    time: "Vừa xong",
    disclaimer: "Tư vấn dựa trên dữ liệu sản phẩm thực tế của sàn AgriSmart.",
  },
];

const SUGGESTIONS = [
  { label: "Gợi ý nông sản hôm nay", query: "Hôm nay trên sàn có những nông sản nào tươi ngon, nổi bật nhất?" },
  { label: "Phí vận chuyển thế nào?", query: "Chính sách phí giao hàng của AgriSmart như thế nào?" },
  { label: "Rau củ hữu cơ", query: "Sàn có rau củ hữu cơ hoặc đạt chuẩn VietGAP không?" },
  { label: "Trái cây tươi", query: "Có những loại trái cây tươi ngon nào đang mở bán?" },
];

export function AIChatWidget() {
  const reduceMotion = useReducedMotion();
  const pathname = usePathname();
  const isAdminPortal = pathname === "/admin" || pathname.startsWith("/admin/");
  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState<"ai" | "inbox">("ai");
  const [target, setTarget] = useState<{ productId?: number; sellerId?: number; orderId?: number; conversationId?: number; messageId?: number }>({});
  const [unreadCount, setUnreadCount] = useState(0);
  const [sessionRevision, setSessionRevision] = useState(0);
  const navigate = useNav(state => state.navigate);
  const router = useRouter();

  useEffect(() => {
    if (isAdminPortal) {
      setTab("ai");
      setTarget({});
    }
    const controller = new AbortController();
    let requestId = 0;
    function refresh() {
      if (isAdminPortal) { setUnreadCount(0); return; }
      const token = getAuthToken();
      const id = ++requestId;
      if (!token) { setUnreadCount(0); return; }
      void apiRequest<{ count: number }>("/chat/unread", { signal: controller.signal })
        .then(result => { if (!controller.signal.aborted && id === requestId && getAuthToken() === token) setUnreadCount(result.count); })
        .catch(() => {});
    }
    function authChanged() {
      setUnreadCount(0);
      setSessionRevision(value => value + 1);
      refresh();
    }
    function openInbox(event: Event) {
      if (isAdminPortal) return;
      setTarget((event as CustomEvent<{ productId?: number; sellerId?: number; orderId?: number; conversationId?: number; messageId?: number }>).detail ?? {});
      setTab("inbox");
      setIsOpen(true);
      refresh();
    }
    refresh();
    const timer = window.setInterval(refresh, 8000);
    window.addEventListener("agrismart-open-inbox", openInbox);
    window.addEventListener("agrismart-chat-read", refresh);
    window.addEventListener("agrismart-auth-updated", authChanged);
    window.addEventListener("storage", authChanged);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("agrismart-open-inbox", openInbox);
      window.removeEventListener("agrismart-chat-read", refresh);
      window.removeEventListener("agrismart-auth-updated", authChanged);
      window.removeEventListener("storage", authChanged);
    };
  }, [isAdminPortal]);

  useEffect(() => {
    if (isAdminPortal) return;
    const openProduct = (event: Event) => {
      const id = Number((event as CustomEvent<{ id?: number }>).detail?.id);
      if (Number.isSafeInteger(id) && id > 0) { setIsOpen(false); navigate("buyer-product-detail", { productId: String(id) }); }
    };
    const openShop = (event: Event) => {
      const id = Number((event as CustomEvent<{ id?: number }>).detail?.id);
      if (Number.isSafeInteger(id) && id > 0) { setIsOpen(false); router.push(`/gian-hang/${id}`); }
    };
    const openOrder = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: number; sellerView?: boolean }>).detail;
      const id = Number(detail?.id);
      if (Number.isSafeInteger(id) && id > 0) {
        setIsOpen(false);
        navigate(detail?.sellerView ? "seller-orders" : "buyer-order-tracking", { orderId: String(id) });
      }
    };
    window.addEventListener("agrismart-chat-open-product", openProduct);
    window.addEventListener("agrismart-chat-open-shop", openShop);
    window.addEventListener("agrismart-chat-open-order", openOrder);
    return () => {
      window.removeEventListener("agrismart-chat-open-product", openProduct);
      window.removeEventListener("agrismart-chat-open-shop", openShop);
      window.removeEventListener("agrismart-chat-open-order", openOrder);
    };
  }, [isAdminPortal, navigate, router]);
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [hasUnread, setHasUnread] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && tab === "ai") {
      const timer = window.setTimeout(() => {
        setHasUnread(false);
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
        inputRef.current?.focus();
      }, 100);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, messages, tab]);

  const handleSend = async (textToSend?: string) => {
    const query = (textToSend || input).trim();
    if (!query || loading) return;

    const now = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    const userMsg: ChatMessage = {
      id: "u-" + Date.now(),
      sender: "user",
      text: query,
      time: now,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const response = await askBuyerAi(query, []);
      const aiMsg: ChatMessage = {
        id: "ai-" + Date.now(),
        sender: "ai",
        text: response.text || "Dạ, tôi đã ghi nhận câu hỏi của bạn. Hệ thống chưa có thêm dữ liệu cho yêu cầu này.",
        time: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
        disclaimer: response.disclaimer || "Thông tin dựa trên dữ liệu sản phẩm hệ thống AgriSmart.",
      };
      setMessages((prev) => [...prev, aiMsg]);
      if (!isOpen) setHasUnread(true);
    } catch {
      // Fallback thông minh nếu API bận
      let fallbackText = "";
      let fallbackDisclaimer = "Phản hồi dự phòng tự động của hệ thống.";
      const lower = query.toLowerCase();
      const isOutOfScope = /(lập trình|code|python|javascript|toán|lịch sử|chính trị|thời tiết|chữa bệnh|thuốc|bác sĩ|chứng khoán|đầu tư|tiền ảo|crypto)/i.test(lower);

      if (isOutOfScope) {
        fallbackText = "Xin lỗi bạn! Mình là AgriSmart AI, trợ lý chuyên hỗ trợ mua bán và tư vấn nông sản trên website AgriSmart. Mình chỉ có thể hỗ trợ các câu hỏi liên quan đến sản phẩm, giá bán, nguồn gốc, tồn kho, đặt hàng và vận chuyển nông sản. Bạn cần mình tư vấn sản phẩm nào không?";
      } else if (lower.includes("ship") || lower.includes("vận chuyển") || lower.includes("giao hàng")) {
        fallbackText = "Chính sách giao hàng của AgriSmart:\n• **Phí ship tiêu chuẩn:** 25.000 ₫ toàn quốc (hỗ trợ 34 tỉnh/thành phố).\n• **Miễn phí vận chuyển:** Cho đơn hàng từ 250.000 ₫ trở lên. 🚚";
      } else if (lower.includes("thanh toán") || lower.includes("tiền")) {
        fallbackText = "AgriSmart hỗ trợ 2 phương thức thanh toán an toàn:\n1. Thanh toán khi nhận hàng (COD).\n2. Chuyển khoản ngân hàng qua mã VietQR tự động.";
      } else if (/(đánh giá|đáng giá|review|xếp hạng|rating)/i.test(lower)) {
        try {
          const products = await getApiProducts();
          const bestRated = products
            .filter((product) => Number(product.stock) > 0 && Number(product.reviews) > 0 && Number(product.rating) >= 4)
            .sort((a, b) => Number(b.rating) - Number(a.rating) || Number(b.reviews) - Number(a.reviews))
            .slice(0, 5);
          if (bestRated.length) {
            fallbackText = `Dạ, đây là một số sản phẩm đang bán được người mua đánh giá tốt:\n\n${bestRated.map((product) =>
              `• **${product.name}** — ${Number(product.rating).toFixed(1)}/5 (${Number(product.reviews)} đánh giá), ${new Intl.NumberFormat("vi-VN").format(Number(product.price))} ₫/${product.unit}${product.origin ? ` · ${product.origin}` : ""}`,
            ).join("\n")}\n\nBạn có thể mở mục Sản phẩm để xem chi tiết và nhận xét.`;
            fallbackDisclaimer = "Điểm trung bình và số lượt đánh giá lấy từ nhận xét sản phẩm trên AgriSmart.";
          } else {
            fallbackText = "Hiện chưa có sản phẩm còn hàng với đủ đánh giá để mình xếp hạng đáng tin cậy. Bạn có thể xem các sản phẩm đang bán trong mục Sản phẩm.";
            fallbackDisclaimer = "Đã kiểm tra dữ liệu sản phẩm đang bán trên AgriSmart.";
          }
        } catch {
          fallbackText = "Mình chưa lấy được dữ liệu đánh giá sản phẩm lúc này. Bạn thử gửi lại sau nhé.";
        }
      } else if (lower.includes("rau") || lower.includes("cải")) {
        fallbackText = "Hiện sàn đang mở bán **Rau cải xanh hữu cơ** từ Đà Lạt (28.000 ₫/kg), thu hoạch tươi trong ngày, còn tồn 80 kg. Bạn có thể thêm vào giỏ hàng ngay nhé! 🥬";
      } else if (lower.includes("cam") || lower.includes("trái cây") || lower.includes("chuối")) {
        fallbackText = "Trái cây nổi bật trên sàn gồm:\n• **Cam sành miền Tây**: 35.000 ₫/kg (Vĩnh Long, mọng nước, còn 120 kg)\n• **Chuối cau tươi**: 22.000 ₫/kg (Quảng Nam, chín tự nhiên, còn 90 kg) 🍊";
      } else if (lower.includes("gạo") || lower.includes("cơm")) {
        fallbackText = "AgriSmart có **Gạo ST chất lượng cao** từ Sóc Trăng, giá 32.000 ₫/kg, hạt dài, thơm dẻo, còn tồn 200 kg. 🍚";
      } else {
        fallbackText = "Dạ, mình đã ghi nhận câu hỏi của bạn. Hiện hệ thống đang kết nối dữ liệu sản phẩm, bạn có thể xem các mặt hàng tại danh mục Sản phẩm hoặc cho mình biết bạn muốn tìm loại nông sản nào nhé! 🌱";
      }

      const aiMsg: ChatMessage = {
        id: "ai-" + Date.now(),
        sender: "ai",
        text: fallbackText,
        time: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
        disclaimer: fallbackDisclaimer,
      };
      setMessages((prev) => [...prev, aiMsg]);
      if (!isOpen) setHasUnread(true);
    } finally {
      setLoading(false);
    }
  };

  const resetChat = () => {
    setMessages(INITIAL_MESSAGES);
  };

  return (
    <>
      {/* Floating Chat Icon (Góc phải dưới màn hình) */}
      <div className="fixed bottom-6 right-6 z-50">
        {!isOpen && (
          <button
            type="button"
            onClick={() => { if (unreadCount) setTab("inbox"); setIsOpen(true); }}
            aria-label={unreadCount ? `Mở chat AgriSmart, ${unreadCount} tin chưa đọc` : "Mở chat AgriSmart"}
            className="group relative flex size-14 items-center justify-center rounded-full bg-gradient-to-tr from-green-700 via-emerald-600 to-teal-500 text-white shadow-xl shadow-green-900/30 transition-all duration-300 hover:scale-105 hover:shadow-2xl hover:shadow-green-700/40 focus:outline-none focus:ring-4 focus:ring-green-400/40"
          >
            <div className="absolute inset-0 rounded-full bg-green-400 opacity-20 motion-safe:animate-ping" />
            <Bot className="size-7 transition-transform group-hover:rotate-12" />
            {unreadCount > 0 && <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full border-2 border-white bg-amber-400 px-1 text-[11px] font-bold text-green-950">{unreadCount > 99 ? "99+" : unreadCount}</span>}
            {!unreadCount && hasUnread && (
              <span className="absolute -top-1 -right-1 flex size-4">
                <span className="absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75 motion-safe:animate-ping" />
                <span className="relative inline-flex size-4 rounded-full bg-red-600" />
              </span>
            )}
            <span className="pointer-events-none absolute right-16 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-xl bg-stone-900/90 px-3 py-1.5 text-xs font-semibold text-white opacity-0 shadow-lg transition-opacity duration-200 group-hover:opacity-100">
              Trợ lý AI AgriSmart 🌾
            </span>
          </button>
        )}
      </div>

      {/* Chat Window Frame */}
      <AnimatePresence>
      {isOpen && (
        <motion.div
          key="agrismart-chat"
          role="dialog"
          aria-label="Khung chat Trợ lý AI"
          initial={reduceMotion ? false : { opacity: 0, y: 18, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduceMotion ? undefined : { opacity: 0, y: 10, scale: 0.98, transition: { duration: 0.14, ease: "easeIn" } }}
          transition={{ duration: reduceMotion ? 0 : 0.24, ease: "easeOut" }}
          className={`fixed bottom-4 right-4 z-50 flex h-[560px] max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] origin-bottom-right flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-2xl ${tab === "ai" ? "w-[400px]" : "w-[720px]"}`}
        >
          {/* Header */}
          <div className="flex items-center justify-between bg-gradient-to-r from-emerald-800 via-green-700 to-teal-800 px-4 py-3.5 text-white">
            <div className="flex items-center gap-3">
              <div className="relative flex size-10 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-md">
                <Bot className="size-5 text-emerald-200" />
                <span className="absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-green-800 bg-emerald-400" />
              </div>
              <div>
                <div className="flex items-center gap-1.5 font-bold text-sm leading-tight">
                  Trợ lý AI AgriSmart
                  <Sparkles className="size-3.5 text-amber-300" />
                </div>
                <div className="flex items-center gap-1 text-[11px] text-emerald-200">
                  <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Sẵn sàng hỗ trợ bạn
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 text-white/80">
              <button
                type="button"
                hidden={tab !== "ai"}
                onClick={resetChat}
                title="Làm mới đoạn chat"
                className="rounded-lg p-1.5 transition hover:bg-white/15 hover:text-white"
              >
                <RotateCcw className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Đóng khung chat"
                className="rounded-lg p-1.5 transition hover:bg-white/15 hover:text-white"
              >
                <X className="size-5" />
              </button>
            </div>
          </div>

          <div className="flex shrink-0 gap-2 border-b border-border bg-card px-4 py-2">
            <Button type="button" size="sm" variant={tab === "ai" ? "secondary" : "ghost"} aria-pressed={tab === "ai"} onClick={() => setTab("ai")}>Trợ lý AI</Button>
            {!isAdminPortal && <Button type="button" size="sm" variant={tab === "inbox" ? "secondary" : "ghost"} aria-pressed={tab === "inbox"}
              onClick={() => { setTarget({}); setTab("inbox"); }}>
              Tin nhắn {unreadCount > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-xs font-bold text-green-950">{unreadCount > 99 ? "99+" : unreadCount}</span>}
            </Button>}
          </div>
          {tab === "inbox" && !isAdminPortal ? (
            <div className="min-h-0 flex-1 overflow-auto p-3">
              <ChatAccess key={`${sessionRevision}:${target.productId ?? ""}:${target.sellerId ?? ""}:${target.orderId ?? ""}:${target.conversationId ?? ""}:${target.messageId ?? ""}`} {...target} split
                onLogin={() => { setIsOpen(false); navigate("login"); if (window.location.pathname !== "/") router.push("/"); }} />
            </div>
          ) : <>
          {/* Messages Area */}
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-stone-50/70 p-4">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.sender === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm leading-relaxed ${
                    msg.sender === "user"
                      ? "rounded-tr-xs bg-green-700 text-white"
                      : "rounded-tl-xs border border-stone-200/90 bg-white text-stone-800"
                  }`}
                >
                  {msg.sender === "ai" ? (
                    <div className="break-words [&_h1]:font-bold [&_h2]:font-bold [&_h3]:font-bold [&_strong]:font-bold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_p]:whitespace-pre-line">
                      <ReactMarkdown skipHtml disallowedElements={["img"]}>
                        {msg.text.replace(/(^|\n)•\s+/g, "$1- ")}
                      </ReactMarkdown>
                    </div>
                  ) : <p className="whitespace-pre-line">{msg.text}</p>}
                </div>
                {msg.disclaimer && (
                  <span className="mt-1 max-w-[85%] text-[10px] text-stone-400">
                    {msg.disclaimer}
                  </span>
                )}
                <span className="mt-0.5 text-[10px] text-stone-400 px-1">{msg.time}</span>
              </div>
            ))}

            {loading && (
              <div className="flex items-center gap-2 rounded-2xl rounded-tl-xs border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-500 shadow-sm max-w-[85%]">
                <Bot className="size-4 text-green-700 animate-spin" />
                <span className="text-xs">Trợ lý AI đang soạn câu trả lời…</span>
              </div>
            )}
          </div>

          {/* Quick suggestions chips */}
          <div className="border-t border-stone-100 bg-white px-3 py-2">
            <div className="flex gap-1.5 overflow-x-auto pb-1 text-xs no-scrollbar">
              {SUGGESTIONS.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => void handleSend(item.query)}
                  disabled={loading}
                  className="shrink-0 rounded-full border border-green-200 bg-green-50/80 px-2.5 py-1 text-green-800 transition hover:bg-green-100 disabled:opacity-50"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Input Box */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-center gap-2 border-t border-stone-200 bg-white p-3"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Nhập câu hỏi nông sản, phí ship..."
              disabled={loading}
              className="flex-1 rounded-xl border border-stone-200 bg-stone-50/80 px-3.5 py-2 text-sm text-stone-900 outline-none transition focus:border-green-600 focus:bg-white focus:ring-2 focus:ring-green-100 disabled:opacity-60"
            />
            <Button
              type="submit"
              size="icon"
              disabled={loading || !input.trim()}
              className="size-9 shrink-0 rounded-xl bg-green-700 text-white hover:bg-green-800 disabled:opacity-50"
            >
              <Send className="size-4" />
            </Button>
          </form>
          </>}
        </motion.div>
      )}
      </AnimatePresence>
    </>
  );
}
