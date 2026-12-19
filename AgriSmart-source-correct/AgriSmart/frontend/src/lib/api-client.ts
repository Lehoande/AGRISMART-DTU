import { useCart } from "./cart-store";

const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "");
const API_BASE_URL =
  configuredApiUrl && !/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(configuredApiUrl)
    ? configuredApiUrl
    : "/backend/api";

export type ApiCategory = {
  id: number;
  name: string;
  slug: string;
};

export type PublicReview = { id: number; rating: number; comment: string; created_at: string; customer_name: string; product_name: string };

export function getPublicStats() {
  return request<{ buyers: number; sellers: number; products: number; reviews: number }>("/public/stats");
}

export function getPublicReviews() {
  return request<PublicReview[]>("/public/reviews");
}

export function getMyReviewCount() {
  return apiRequest<{ total: number }>("/reviews/mine");
}
export type UserNotification = { id: number; type: string; title: string; message: string; order_id: number | null; conversation_id?: number | null; message_id?: number | null; is_read: boolean; created_at: string };
export function getNotifications() { return apiRequest<{ unread_count: number; items: UserNotification[] }>("/notifications"); }
export function markNotificationRead(id: number) { return apiRequest<{ message: string }>(`/notifications/${id}/read`, { method: "PATCH" }); }
export function markAllNotificationsRead() { return apiRequest<{ message: string }>("/notifications/read-all", { method: "PATCH" }); }

export type FoodSafetyStatus = "pending" | "verified" | "rejected";

export type ApiProduct = {
  id: number;
  seller_id?: number | null;
  food_safety_status?: FoodSafetyStatus | null;
  product_food_safety_status?: FoodSafetyStatus | null;
  variant_parent_id?: number | null;
  variant_label?: string | null;
  photo_count?: number;
  pending_batch_count?: number;
  expiring_batch_count?: number;
  has_available_variants?: boolean | number;
  has_variants?: boolean | number;
  variants?: { id: number; name: string; price: number; unit: string; stock: number; variant_label: string }[];
  category_id: number | null;
  name: string;
  slug: string;
  description: string | null;
  price: number;
  unit: string;
  stock: number;
  origin: string | null;
  farmer_name: string | null;
  image_url: string | null;
  video_url?: string | null;
  traceability_code: string | null;
  category_name: string | null;
  category_slug: string | null;
  certification?: string | null;
  region?: string | null;
  harvest_date?: string | null;
  storage_condition?: string | null;
  rating?: number;
  reviews?: number;
  sold_count?: number;
  created_at?: string;
  is_active?: boolean;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });

  const text = await response.text().catch(() => "");
  let payload: unknown;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      if (!response.ok) throw new Error(`Máy chủ trả lỗi (${response.status}). Vui lòng thử lại.`);
      throw new Error("Máy chủ trả dữ liệu không hợp lệ. Vui lòng tải lại trang.");
    }
  }
  if (!response.ok) {
    const message = payload && typeof payload === "object" && "message" in payload
      ? String((payload as { message?: unknown }).message || "")
      : "";
    throw new Error(message || `Yêu cầu thất bại (${response.status}). Vui lòng thử lại.`);
  }
  return (payload ?? null) as T;
}

export function getApiHealth() {
  return request<{ status: string }>("/health");
}

export function getApiCategories() {
  return request<ApiCategory[]>("/categories");
}

export function createCategory(payload: Pick<ApiCategory, "name" | "slug">) {
  return apiRequest<ApiCategory>("/categories", { method: "POST", body: JSON.stringify(payload) });
}
export function updateCategory(id: number, payload: Pick<ApiCategory, "name" | "slug">) {
  return apiRequest<ApiCategory>(`/categories/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
}
export function deleteCategory(id: number) {
  return apiRequest<{ message: string }>(`/categories/${id}`, { method: "DELETE" });
}

export function getApiProducts(params: {
  sellerId?: number;
  ids?: number[];
  search?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: "price_asc" | "price_desc" | "name";
  limit?: number;
  offset?: number;
} = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) continue;
    query.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  const suffix = query.size ? `?${query.toString()}` : "";
  return request<ApiProduct[]>(`/products${suffix}`);
}

export type ApiProductPageFilters = {
  search?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  certification?: string;
  certifications?: string[];
  regions?: string[];
  sort?: "price_asc" | "price_desc" | "name" | "popular";
  limit?: number;
  offset?: number;
};

export async function getApiProductsPage(filters: ApiProductPageFilters = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) continue;
    query.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  const response = await fetch(`${API_BASE_URL}/products?${query.toString()}`, { cache: "no-store" });
  const text = await response.text().catch(() => "");
  let rows: ApiProduct[];
  try {
    rows = text ? JSON.parse(text) as ApiProduct[] : [];
  } catch {
    if (!response.ok) throw new Error(`Không tải được sản phẩm (${response.status}). Vui lòng thử lại.`);
    throw new Error("Máy chủ trả danh sách sản phẩm không hợp lệ.");
  }
  if (!response.ok) {
    throw new Error(`Không tải được sản phẩm (${response.status}). Vui lòng thử lại.`);
  }
  if (!Array.isArray(rows)) throw new Error("Máy chủ trả danh sách sản phẩm không hợp lệ.");
  return { items: rows, hasMore: response.headers.get("x-has-more") === "true" };
}

export function getApiProductFilters() {
  return request<{ regions: string[]; categoryCounts: Record<string, number> }>("/products/filters");
}

export function getPublicStore(id: number) {
  return request<{ id: number; name: string; farm_address: string; description: string | null; logo_url: string | null;
    cover_image_url: string | null; created_at: string; follower_count: number; food_safety_verified: number | null }>(`/public/stores/${id}`);
}
export type PublicStorePromotion = { code: string; discount_percent: number; ends_on: string | null };
export function getPublicStorePromotions(id: number) {
  return request<PublicStorePromotion[]>(`/public/stores/${id}/promotions`);
}


function isAdminPortal() {
  return typeof window !== "undefined" && (window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/"));
}

function authStorageKey() {
  return isAdminPortal() ? "agrismart_admin_token" : "agrismart_token";
}

function avatarStorageKey() {
  return isAdminPortal() ? "agrismart_admin_avatar_url" : "agrismart_avatar_url";
}

function dispatchAuthUpdate() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("agrismart-auth-updated"));
}

export function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(authStorageKey());
}

export function clearAuthToken() {
  if (typeof window === "undefined") return;
  if (!isAdminPortal()) useCart.getState().clearCart();
  window.localStorage.removeItem(authStorageKey());
  window.localStorage.removeItem(avatarStorageKey());
  window.dispatchEvent(new Event("agrismart-avatar-updated"));
  dispatchAuthUpdate();
}

export function getAuthAvatar() {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(avatarStorageKey());
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  return request<T>(path, {
    ...init,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
}

type DirectUploadSession = { direct_upload: boolean; upload_id?: string; upload_url?: string; mime_type?: string; size?: number };

async function dataToBlob(data: string, mimeType: string): Promise<Blob> {
  if (data.startsWith('data:')) return (await fetch(data)).blob();
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let offset = 0; offset < binary.length; offset += 1) bytes[offset] = binary.charCodeAt(offset);
  return new Blob([bytes], { type: mimeType });
}

function uploadBlobToSignedUrl(session: DirectUploadSession, blob: Blob) {
  if (!session.upload_url || !session.upload_id || !session.mime_type) throw new Error('Máy chủ không cấp được phiên tải tệp.');
  return fetch(session.upload_url, {
    method: 'PUT', headers: { 'Content-Type': session.mime_type }, body: blob, credentials: 'omit',
  }).then(response => {
    if (!response.ok) throw new Error('Không tải được tệp lên kho lưu trữ. Vui lòng thử lại.');
    return { upload_id: session.upload_id!, mimeType: session.mime_type!, size: blob.size };
  });
}

async function blobToBase64(blob: Blob) {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được nội dung tệp.'));
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Tệp không hợp lệ.'));
    reader.readAsDataURL(blob);
  });
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}

export async function loginApi(email: string, password: string, sellerPhone = false) {
  const result = await request<{ token?: string; user?: { id: number; name: string; email: string; role: string }; requires_two_factor?: boolean; challenge_token?: string }>(sellerPhone ? "/auth/seller-login" : "/auth/login", {
    method: "POST", body: JSON.stringify(sellerPhone ? { phone: email, password } : { email, password }),
  });
  if (result.token) saveLoginToken(result.token);
  return result;
}

function saveLoginToken(token: string) {
  if (typeof window === "undefined") return;
  const previousToken = getAuthToken();
  if (!isAdminPortal() && previousToken !== token) useCart.getState().clearCart();
  window.localStorage.setItem(authStorageKey(), token);
  window.localStorage.removeItem(avatarStorageKey());
  window.dispatchEvent(new Event("agrismart-avatar-updated"));
  dispatchAuthUpdate();
}

export async function verifyLoginTwoFactor(challengeToken: string, code: string) {
  const result = await request<{ token: string; user: { id: number; name: string; email: string; role: string } }>("/security/2fa/verify", {
    method: "POST", body: JSON.stringify({ challenge_token: challengeToken, code }),
  });
  saveLoginToken(result.token);
  return result;
}

export function changePassword(payload: { current_password: string; new_password: string }) {
  return apiRequest<{ message: string }>("/security/password", { method: "PATCH", body: JSON.stringify(payload) });
}

export function getTwoFactorStatus() {
  return apiRequest<{ enabled: boolean }>("/security/2fa");
}

export function setupTwoFactor() {
  return apiRequest<{ secret: string; qr_code: string; expires_in_minutes: number }>("/security/2fa/setup", { method: "POST", body: JSON.stringify({}) });
}

export function enableTwoFactor(code: string) {
  return apiRequest<{ enabled: boolean; message: string }>("/security/2fa/enable", { method: "POST", body: JSON.stringify({ code }) });
}

export function disableTwoFactor(password: string, code: string) {
  return apiRequest<{ enabled: boolean; message: string }>("/security/2fa/disable", { method: "POST", body: JSON.stringify({ password, code }) });
}

export function registerApi(payload: { name: string; email: string; password: string; phone: string }) {
  return request<{ id: number; message: string }>("/auth/register", {
    method: "POST", body: JSON.stringify(payload),
  });
}

export type SellerFoodSafetyRegistrationSubmission = { document_kind: "certificate" | "exemption"; file_data?: string; file_name: string; upload_id?: string; mime_type?: string; size?: number; certificate_number?: string; issued_by?: string; issued_at?: string; expires_at?: string; exemption_basis?: string };

async function prepareSellerFoodSafetyUpload(
  foodSafety: SellerFoodSafetyRegistrationSubmission,
  signPath: string,
  authenticated: boolean,
) {
  if (!foodSafety.file_data) return foodSafety;
  const blob = await dataToBlob(foodSafety.file_data, foodSafety.file_data.match(/^data:([^;,]+)/)?.[1] || 'application/octet-stream');
  const mime_type = blob.type || foodSafety.file_data.match(/^data:([^;,]+)/)?.[1] || '';
  const session = authenticated
    ? await apiRequest<DirectUploadSession>(signPath, { method: 'POST', body: JSON.stringify({ mime_type, size: blob.size }) })
    : await request<DirectUploadSession>(signPath, { method: 'POST', body: JSON.stringify({ mime_type, size: blob.size }) });
  if (!session.direct_upload) return foodSafety;
  const uploaded = await uploadBlobToSignedUrl(session, blob);
  return { ...foodSafety, file_data: undefined, upload_id: uploaded.upload_id, mime_type: uploaded.mimeType, size: uploaded.size };
}

export async function registerSellerApi(payload: { name: string; email: string; password: string; phone: string; farm_name: string; farm_address: string; citizen_id?: string | null; citizen_card_date?: string | null; id_card_front_url?: string | null; id_card_back_url?: string | null; bank_account_name: string; bank_name: string; bank_account_no: string; tax_id?: string | null; food_safety: SellerFoodSafetyRegistrationSubmission }) {
  const food_safety = await prepareSellerFoodSafetyUpload(payload.food_safety, '/auth/register-seller/upload-url', false);
  return request<{ id: number; message: string }>('/auth/register-seller', { method: 'POST', body: JSON.stringify({ ...payload, food_safety }) });
}

export async function onboardSellerApi(payload: { phone: string; farm_name: string; farm_address: string; citizen_id?: string | null; citizen_card_date?: string | null; id_card_front_url?: string | null; id_card_back_url?: string | null; bank_account_name: string; bank_name: string; bank_account_no: string; tax_id?: string | null; food_safety: SellerFoodSafetyRegistrationSubmission }) {
  const food_safety = await prepareSellerFoodSafetyUpload(payload.food_safety, '/seller/onboard/food-safety-upload-url', true);
  const result = await apiRequest<{ token: string; user: { id: number; name: string; email: string; role: string } }>('/seller/onboard', {
    method: 'POST', body: JSON.stringify({ ...payload, food_safety }),
  });
  if (typeof window !== 'undefined') {
    saveLoginToken(result.token);
  }
  return result;
}

export function logoutApi() {
  clearAuthToken();
}

export type UserProfile = { id: number; public_id: string; name: string; email: string; phone: string | null; address: string | null; ward: string | null; district: string | null; province: string | null; role: string; avatar_url: string | null; created_at?: string };

function cacheAvatar(avatarUrl: string | null) {
  if (typeof window === "undefined") return;
  if (avatarUrl) window.localStorage.setItem(avatarStorageKey(), avatarUrl);
  else window.localStorage.removeItem(avatarStorageKey());
  window.dispatchEvent(new Event("agrismart-avatar-updated"));
}

export async function getMyProfile() {
  const profile = await apiRequest<UserProfile>("/auth/me");
  cacheAvatar(profile.avatar_url || null);
  return profile;
}

export async function updateMyAvatar(avatarUrl: string | null) {
  const result = await apiRequest<{ avatar_url: string | null }>("/auth/avatar", { method: "PATCH", body: JSON.stringify({ avatar_url: avatarUrl }) });
  cacheAvatar(result.avatar_url);
  return result;
}

export function updateMyProfile(payload: { name: string; phone: string; address: string; ward: string; district: string; province: string }) {
  return apiRequest<UserProfile>("/auth/me", { method: "PATCH", body: JSON.stringify(payload) });
}

export function checkoutApi(payload: { shipping_name: string; shipping_phone: string; shipping_address: string; shipping_street_address?: string; shipping_ward: string; shipping_district: string; shipping_province: string; payment_method: "cod" | "banking" | "vnpay" | "momo"; promo_code?: string | null; points_used?: number; items?: { product_id: number; quantity: number }[] }, idempotencyKey?: string) {
  return apiRequest<{ id: number; subtotal: number; shipping_fee: number; discount_amount: number; points_discount?: number; total: number; status: string; payment_status: string; idempotent_replay?: boolean }>("/orders/checkout", {
    method: "POST", body: JSON.stringify(payload),
    ...(idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : {}),
  });
}

export type BankTransferConfig = {
  configured: boolean;
  bank_name: string;
  bank_bin: string;
  account_no: string;
  account_name: string;
  branch: string;
};

export function getBankTransferConfig() {
  return apiRequest<BankTransferConfig>("/payments/bank-config");
}

export function confirmBankTransfer(orderId: number) {
  return apiRequest<{ id: number; payment_status: string; message: string }>(`/payments/bank/${orderId}/confirm`, { method: "PATCH" });
}

export function claimBankTransfer(orderId: number) {
  return apiRequest<{ id: number; payment_status: string; claimed: boolean; message: string }>(`/payments/bank/${orderId}/claim`, { method: "POST" });
}

export function clearApiCart() {
  return apiRequest<{ message: string }>("/cart", { method: "DELETE" });
}

export function addApiCartItem(productId: number, quantity: number) {
  return apiRequest<{ message: string; quantity: number }>("/cart", {
    method: "POST", body: JSON.stringify({ productId, quantity }),
  });
}

export type ProductReview = {
  id: number; rating: number; comment: string | null; created_at: string; customer_name: string; has_image: boolean | number; verified_purchase?: boolean | number;
};

export function getProductReviews(productId: string) {
  return request<ProductReview[]>(`/products/${encodeURIComponent(productId)}/reviews`);
}

export function productReviewImageEndpoint(productId: string, reviewId: number) {
  return `${API_BASE_URL}/products/${encodeURIComponent(productId)}/reviews/${reviewId}/image`;
}

export function productPhotoEndpoint(id: number, position = 1) {
  return `${API_BASE_URL}/products/${id}/photos/${position}`;
}

export function resolveProductVideoUrl(videoUrl?: string | null) {
  if (!videoUrl) return null;
  if (/^\/products\/\d+\/video$/.test(videoUrl)) return API_BASE_URL + videoUrl;
  if (videoUrl.startsWith("/api/")) {
    return `${API_BASE_URL.replace(/\/api$/, "")}${videoUrl}`;
  }
  return videoUrl;
}

export function getApiProduct(productId: string | number) {
  return request<ApiProduct & { rating: number; reviews: number; certification: string | null; region: string | null; harvest_date: string | null; storage_condition: string | null }>(`/products/${encodeURIComponent(String(productId))}`);
}

export function getRecommendations(categoryId?: number) {
  const query = categoryId ? `?categoryId=${encodeURIComponent(String(categoryId))}` : '';
  return apiRequest<{ strategy?: string; explanation?: string; items?: Array<{ id: number; name: string; price: number; unit: string; stock: number; origin: string | null; image_url: string | null; reason?: string }> }>(`/recommendations${query}`);
}

export function askBuyerAi(
  question: string,
  productIds: number[],
  history?: Array<{ sender: "ai" | "user"; text: string }>,
) {
  return request<{ text: string; model: string; disclaimer: string }>('/ai/buyer-answer', {
    method: 'POST', body: JSON.stringify({ question, productIds, history }),
  });
}

export function getAiServiceHealth() {
  return request<{ available: boolean; engine: string | null; geminiConfigured?: boolean; geminiModel?: string | null }>('/ai/health');
}

export function generateSellerDraft(task: "product-description" | "buyer-reply", product: Record<string, unknown>, question?: string) {
  return apiRequest<{ text: string; model: string; provider: "gemini" }>("/ai/generate-draft", {
    method: "POST", body: JSON.stringify({ task, product, question }),
  });
}

export function analyzeProductWithAi(payload: {
  name: string; category: string; description: string; origin: string; certification: string;
  harvest_date: string; stock: number; storage_condition: string; image_url: string;
}) {
  return apiRequest<{ engine: string; suggested_category: string; category_matches_input: boolean; warnings: string[]; ready_for_review: boolean; disclaimer: string }>('/ai/analyze-product', {
    method: 'POST', body: JSON.stringify(payload),
  });
}

export function getMyOrders(view?: "buyer") {
  return apiRequest<Array<Record<string, any>>>(`/orders${view ? `?view=${view}` : ""}`);
}

export function getOrderDetail(orderId: string | number) {
  return apiRequest<Record<string, any>>(`/orders/${encodeURIComponent(String(orderId))}`);
}

export function updateOrderStatus(orderId: string | number, status: string, reason?: string) {
  return apiRequest<{ id: number; from: string; to: string }>(`/orders/${encodeURIComponent(String(orderId))}/status`, { method: 'PATCH', body: JSON.stringify({ status, reason }) });
}

export function overrideAdminOrderStatus(orderId: string | number, status: string, reason: string) {
  return apiRequest<{ id: number; from: string; to: string }>(`/admin/orders/${encodeURIComponent(String(orderId))}/status-override`, {
    method: 'PATCH', body: JSON.stringify({ status, reason }),
  });
}

export type BuyerStats = {
  orders: number; completed_orders: number; shipping_orders: number; cancelled_orders: number;
  total_spent: number; reviews: number; complaints: number;
  monthly: Array<{ label: string; orders: number; spent: number }>;
  top_categories: Array<{ category_name: string; units: number }>;
};
export function getBuyerStats() { return apiRequest<BuyerStats>('/stats/buyer/summary'); }

export type AdminStatsSummary = {
  revenue: number; shipping_collected: number; customers: number; sellers: number; pending_sellers: number; verified_sellers: number;
  stores: number; products: number; inventory_units: number; orders: number; processing_orders: number; completed_orders: number;
  cancelled_orders: number; complaints: number; open_complaints: number;
  orders_by_status: Array<{ status: string; count: number }>;
  revenue_by_month: Array<{ label: string; orders: number; revenue: number }>;
  topProducts: Array<{ product_name: string; sold: number }>;
  seller_revenue: Array<{ seller_id: number; seller_name: string; revenue: number }>;
};

export function cancelOrder(orderId: string | number, reason: string) {
  return apiRequest<{ id: number; to: string; payment_status: string }>(`/orders/${encodeURIComponent(String(orderId))}/cancel`, { method: 'PATCH', body: JSON.stringify({ reason }) });
}

export type CancelledOrderRefund = {
  id: number; total: number; payment_method: string; payment_status: "paid" | "refunded";
  cancellation_reason?: string | null; transfer_reference?: string | null;
  cancellation_due_at?: string | null;
};

export type LatePaymentRefund = { id: number; order_id: number; amount: number; incoming_reference: string; refund_reference?: string | null; exception_status: string; due_at: string };

export type CodParcel = {
  seller_id: number; seller_name: string; tracking_number: string; carrier_status: string;
  ghn_cod_expected: number | null; ghn_cod_confirmed_at: string | null;
};

export function getCodParcels(orderId: number) {
  return apiRequest<CodParcel[]>(`/orders/${orderId}/cod-reconciliation`);
}

export function confirmCodParcel(orderId: number, sellerId: number, amount: number) {
  return apiRequest<{ ok: boolean }>(`/orders/${orderId}/cod-reconciliation/${sellerId}`, {
    method: "POST", body: JSON.stringify({ amount }),
  });
}

export function getLatePaymentRefunds() {
  return apiRequest<LatePaymentRefund[]>("/admin/refunds/late-payments");
}

export function recordLatePaymentRefund(id: number, reference: string) {
  return apiRequest<{ ok: true }>(`/admin/refunds/late-payments/${id}`, {
    method: "POST", body: JSON.stringify({ reference }),
  });
}

export function linkManualBankPayment(id: number) {
  return apiRequest<{ ok: true }>(`/admin/refunds/late-payments/${id}/link-payment`, { method: "POST" });
}

export function getCancelledOrderRefunds() {
  return apiRequest<CancelledOrderRefund[]>("/admin/refunds/cancelled-orders");
}

export function recordCancelledOrderRefund(id: number, reference: string) {
  return apiRequest<{ payment_status: "refunded" }>(`/admin/refunds/cancelled-orders/${id}`, {
    method: "POST", body: JSON.stringify({ reference }),
  });
}

export function startPayment(orderId: number, provider: 'vnpay' | 'momo') {
  return apiRequest<{ payment_url: string }>(`/payments/create/${orderId}`, { method: 'POST', body: JSON.stringify({ provider }) });
}

export function submitReview(productId: string | number, payload: { rating: number; comment: string }) {
  return apiRequest<{ message: string }>(`/products/${encodeURIComponent(String(productId))}/reviews`, { method: 'POST', body: JSON.stringify(payload) });
}
export function getMyProductReview(productId: string | number) { return apiRequest<{ id: number; product_id: number; rating: number; comment: string | null; created_at: string } | null>(`/reviews/mine/${encodeURIComponent(String(productId))}`); }
export function deleteMyReview(reviewId: number) { return apiRequest<{ message: string }>(`/reviews/${reviewId}`, { method: "DELETE" }); }

export function validatePromotion(code: string) {
  return request<{ code: string; discount_percent: number; seller_id?: number | null; discount_target?: "items" | "shipping" }>(`/promotions/${encodeURIComponent(code.trim().toUpperCase())}`);
}

export function getMyProducts() {
  return apiRequest<ApiProduct[]>('/seller/products');
}

export async function createProduct(payload: Record<string, unknown> & { photos?: { mimeType: "image/jpeg"; data: string }[] }) {
  let photos: Array<{ mimeType: string; data?: string; upload_id?: string; size?: number }> = payload.photos || [];
  if (photos.length) {
    photos = await Promise.all(photos.map(async photo => {
      if (!photo.data) return photo;
      const blob = await dataToBlob(photo.data, photo.mimeType);
      const session = await apiRequest<DirectUploadSession>('/seller/product-photos/upload-url', {
        method: 'POST', body: JSON.stringify({ mime_type: photo.mimeType, size: blob.size }),
      });
      if (!session.direct_upload) return photo;
      const uploaded = await uploadBlobToSignedUrl(session, blob);
      return { upload_id: uploaded.upload_id, mimeType: uploaded.mimeType, size: uploaded.size };
    }));
  }
  return apiRequest<{ id: number }>('/products', { method: 'POST', body: JSON.stringify({ ...payload, photos: photos.length ? photos : undefined }) });
}

export async function uploadSellerProductVideo(productId: number, video_data: string) {
  const match = video_data.match(/^data:(video\/(?:mp4|webm|quicktime));base64,/i);
  if (!match) throw new Error("Định dạng video không hợp lệ.");
  const mime_type = match[1].toLowerCase();
  const videoBlob = await fetch(video_data).then(response => response.blob());
  const signed = await apiRequest<{
    direct_upload: boolean; upload_url?: string; upload_id?: string; mime_type?: string;
  }>(`/seller/products/${productId}/video/upload-url`, {
    method: "POST", body: JSON.stringify({ mime_type, size: videoBlob.size }),
  });
  if (!signed.direct_upload) {
    return apiRequest<{ video_url: string; mime_type: string; size: number }>(`/seller/products/${productId}/video`, {
      method: "PUT", body: JSON.stringify({ video_data }),
    });
  }
  if (!signed.upload_url || !signed.upload_id || !signed.mime_type) throw new Error("Máy chủ không cấp được phiên tải video.");
  const uploadResponse = await fetch(signed.upload_url, {
    method: "PUT", headers: { "Content-Type": signed.mime_type }, body: videoBlob,
  });
  if (!uploadResponse.ok) throw new Error("Không tải được video lên kho lưu trữ. Vui lòng thử lại.");
  return apiRequest<{ video_url: string; mime_type: string; size: number }>(`/seller/products/${productId}/video/confirm`, {
    method: "POST", body: JSON.stringify({ upload_id: signed.upload_id, mime_type: signed.mime_type }),
  });
}

export type ProductFoodSafetyCertificate = {
  id: number; product_id: number; seller_id: number; file_name: string; mime_type: string; file_size: number;
  status: FoodSafetyStatus; review_note: string | null; reviewed_at: string | null; created_at: string; updated_at: string;
};

export async function uploadSellerProductFoodSafetyCertificate(productId: number, file_data: string, file_name: string) {
  const blob = await dataToBlob(file_data, file_data.match(/^data:([^;,]+)/)?.[1] || 'application/octet-stream');
  const mime_type = blob.type || file_data.match(/^data:([^;,]+)/)?.[1] || '';
  const session = await apiRequest<DirectUploadSession>(`/seller/products/${productId}/food-safety-certificate/upload-url`, {
    method: 'POST', body: JSON.stringify({ mime_type, size: blob.size }),
  });
  let payload: Record<string, unknown>;
  if (session.direct_upload) {
    const uploaded = await uploadBlobToSignedUrl(session, blob);
    payload = { upload_id: uploaded.upload_id, mime_type: uploaded.mimeType, size: uploaded.size, file_name };
  } else {
    payload = { file_data, file_name };
  }
  return apiRequest<ProductFoodSafetyCertificate>(`/seller/products/${productId}/food-safety-certificate`, {
    method: 'PUT', body: JSON.stringify(payload),
  });
}

export type SellerProductBatch = {
  id: number; batch_code: string; product_id: number; product_name: string; unit: string; image_url: string | null;
  harvest_date: string; expiry_date: string | null; quality_standard: string | null; region: string | null;
  storage_condition: string | null; notes: string | null; quantity: number; remaining_quantity: number;
  status: "pending" | "approved" | "rejected" | "recalled" | "expired"; review_note: string | null;
  reviewed_at: string | null; created_at: string; is_legacy: boolean;
};

export function getSellerBatches() { return apiRequest<SellerProductBatch[]>("/seller/batches"); }
export function createSellerBatch(draft: {
  product_id: number; quantity: number; harvest_date: string; expiry_date?: string | null;
  quality_standard?: string; region?: string; storage_condition?: string; notes?: string;
}) {
  return apiRequest<{ id: number; batch_code: string; product_id: number; status: "pending"; quantity: number }>(
    "/seller/batches", { method: "POST", body: JSON.stringify(draft) },
  );
}
export function getSellerBatchTraceLabel(id: number) {
  return apiRequest<{ name: string; code: string; image: string }>(`/seller/batches/${id}/trace-label`);
}

export type AdminProductBatch = SellerProductBatch & {
  product_stock: number; farm_name: string | null; seller_name: string | null; seller_public_id: string | null;
  product_food_safety_status: FoodSafetyStatus | null;
};
export function getAdminProductBatches(status: "pending" | "approved" | "rejected" | "recalled" | "expired" | "all" = "pending") {
  return apiRequest<AdminProductBatch[]>(`/admin/product-batches?status=${status}`);
}
export function decideAdminProductBatch(id: number, status: "approved" | "rejected" | "recalled", note?: string) {
  return apiRequest<{ id: number; status: AdminProductBatch["status"]; review_note: string | null }>(
    `/admin/product-batches/${id}/status`, { method: "PATCH", body: JSON.stringify({ status, note }) },
  );
}

export type AdminProductFoodSafetyCertificate = ProductFoodSafetyCertificate & {
  product_name: string; farm_name: string | null; representative_name: string; email: string; public_id: string;
  product_description: string | null; product_price: number | string; product_unit: string;
  product_origin: string | null; product_region: string | null; product_harvest_date: string | null;
  product_storage_condition: string | null; product_traceability_code: string | null;
  product_claimed_certification: string | null; category_name: string | null;
};

export function getAdminProductFoodSafetyCertificates(status: "pending" | "verified" | "rejected" | "all" = "pending") {
  return apiRequest<AdminProductFoodSafetyCertificate[]>(`/admin/product-food-safety-certificates?status=${status}`);
}

export function fetchAdminProductFoodSafetyCertificateBlob(id: number) {
  return fetchAuthorizedBlob(`/admin/product-food-safety-certificates/${id}/file`);
}

export function archiveProduct(productId: number) {
  return apiRequest<{ message: string }>(`/products/${productId}`, { method: 'DELETE' });
}

export function deleteSellerProduct(productId: number) {
  return apiRequest<{ message: string }>(`/seller/products/${productId}`, { method: 'DELETE' });
}

export function getSellerSummary() {
  return apiRequest<{ products: number; inventory_units: number; orders: number; revenue: number; units_sold?: number; total_visits?: number; total_views?: number; completed_paid_orders?: number; pending_orders?: number; processing_orders?: number; review_count?: number; average_rating?: number; complaint_count?: number; seller: { farm_name: string; farm_address: string; description?: string | null; logo_url?: string | null; cover_image_url?: string | null; created_at?: string; status: string; review_note: string | null; citizen_id?: string | null; citizen_card_date?: string | null; id_card_front_url?: string | null; id_card_back_url?: string | null } | null }>('/seller/summary');
}

export function updateSellerStorefront(payload: { description: string; logo_url: string; cover_image_url: string }) {
  return apiRequest<{ message: string; storefront: { description: string | null; logo_url: string | null; cover_image_url: string | null } }>(
    '/seller/profile/storefront', { method: 'PATCH', body: JSON.stringify(payload) });
}

export function updateSellerProfileApi(payload: {
  citizen_id?: string;
  citizen_card_date?: string;
  id_card_front_url?: string;
  id_card_back_url?: string;
  farm_name?: string;
  farm_address?: string;
}) {
  return apiRequest<{ message: string; profile: Record<string, any> }>('/seller/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export type SellerProductInsight = Pick<ApiProduct, "id" | "name" | "description" | "price" | "unit" | "stock" | "origin" | "region" | "harvest_date" | "traceability_code" | "certification" | "storage_condition" | "category_name"> & {
  low_stock_threshold: number;
  benchmark_count: number;
  benchmark_average: number | null;
  benchmark_min: number | null;
  benchmark_max: number | null;
};

export function getSellerInsights() {
  return apiRequest<{ updated_at: string; products: SellerProductInsight[] }>("/seller/insights");
}

export function getSellerReviews() {
  return apiRequest<Array<{ id: number; rating: number; comment: string | null; created_at: string; customer_name: string; product_name: string }>>('/seller/reviews');
}

export function getAdminSummary() {
  return apiRequest<AdminStatsSummary>('/admin/stats');
}
export type AdminUser = { id: number; public_id: string; name: string; email: string; phone: string | null; role: string; created_at: string };
export type AdminProduct = { id: number; name: string; price: number; stock: number; unit: string; is_active: boolean; category_name: string | null; seller_name: string | null; created_at: string };
export type AdminReview = { id: number; rating: number; comment: string | null; created_at: string; customer_name: string; product_name: string };
export function getAdminUsers(publicId = "") { return apiRequest<AdminUser[]>(publicId.trim() ? `/admin/users?public_id=${encodeURIComponent(publicId.trim())}` : "/admin/users"); }
export function setAdminUserRole(id: number, role: string) { return apiRequest<{ id: number; role: string }>(`/admin/users/${id}/role`, { method: "PATCH", body: JSON.stringify({ role }) }); }
export function getAdminProducts() { return apiRequest<AdminProduct[]>("/admin/products"); }
export function setAdminProductVisibility(id: number, is_active: boolean, reason: string) { return apiRequest<{ id: number; is_active: boolean }>(`/admin/products/${id}/visibility`, { method: "PATCH", body: JSON.stringify({ is_active, reason }) }); }
export function getAdminReviews() { return apiRequest<AdminReview[]>("/admin/reviews"); }
export function deleteAdminReview(id: number) { return apiRequest<{ message: string }>(`/admin/reviews/${id}`, { method: "DELETE" }); }
export function getInventory(params: { search?: string; lowStockOnly?: boolean } = {}) { const q = new URLSearchParams(); if (params.search) q.set("search", params.search); if (params.lowStockOnly) q.set("lowStockOnly", "true"); return apiRequest<{ items: Array<{ id: number; name: string; unit: string; price: number; stock: number; low_stock_threshold: number; origin: string | null; category_name: string | null; is_low_stock: boolean }> }>(`/inventory${q.size ? `?${q}` : ""}`); }
export function adjustInventory(productId: number, payload: { delta: number; reason: string }) { return apiRequest<{ product_id: number; stock: number }>(`/inventory/${productId}/stock`, { method: "PATCH", body: JSON.stringify(payload) }); }

export type AdminSellerApplication = {
  user_id: number;
  farm_name: string;
  farm_address: string;
  status: "pending" | "approved" | "rejected" | "needs_update" | "suspended";
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
  representative_name: string;
  bank_account_name?: string | null;
  bank_name?: string | null;
  bank_account_no?: string | null;
  tax_id?: string | null;
  email: string;
  phone: string | null;
  citizen_id?: string | null;
  citizen_card_date?: string | null;
  id_card_front_url?: string | null;
  id_card_back_url?: string | null;
};

export function getAdminSellerApplications(status: "pending" | "approved" | "rejected" | "needs_update" | "suspended" | "all" = "pending") {
  return apiRequest<AdminSellerApplication[]>(`/admin/sellers?status=${status}`);
}

export function decideSellerApplication(userId: number, status: "approved" | "rejected" | "needs_update" | "suspended", note?: string) {
  return apiRequest<{ user_id: number; status: "approved" | "rejected" | "needs_update" | "suspended"; reviewed_at: string; review_note: string | null }>(
    `/admin/sellers/${userId}/status`, { method: "PATCH", body: JSON.stringify({ status, note }) },
  );
}

export function getComplaints(view?: "buyer") {
  return apiRequest<Array<Record<string, any>>>(`/complaints${view ? `?view=${view}` : ""}`);
}

type ComplaintUpload = { name: string; mimeType: string; file: Blob; size: number };

async function prepareComplaintUploads(attachments: ComplaintUpload[], path: string, context: Record<string, unknown>) {
  return Promise.all(attachments.map(async file => {
    const session = await apiRequest<DirectUploadSession>(path, {
      method: 'POST', body: JSON.stringify({ ...context, mime_type: file.mimeType, size: file.size }),
    });
    if (!session.direct_upload) return { name: file.name, mimeType: file.mimeType, data: await blobToBase64(file.file) };
    const uploaded = await uploadBlobToSignedUrl(session, file.file);
    return { name: file.name, mimeType: uploaded.mimeType, upload_id: uploaded.upload_id, size: uploaded.size };
  }));
}

export async function createComplaint(payload: { order_id: number; product_id?: number | null; issue_type: string; description: string; evidence_url?: string; attachments?: ComplaintUpload[] }) {
  const attachments = payload.attachments?.length
    ? await prepareComplaintUploads(payload.attachments, '/complaints/upload-url', { order_id: payload.order_id, product_id: payload.product_id ?? null })
    : undefined;
  return apiRequest<{ id: number; status: string }>('/complaints', { method: 'POST', body: JSON.stringify({ ...payload, attachments }) });
}
export function sendComplaintMessage(id: number, body: string, internal_only = false) {
  return apiRequest<{ id: number; complaint_id: number; body: string }>(`/complaints/${id}/messages`, { method: 'POST', body: JSON.stringify({ body, internal_only }) });
}
export function updateComplaintAssignment(id: number, assigned_to: number | null) {
  return apiRequest(`/complaints/${id}/assign`, { method: 'PATCH', body: JSON.stringify({ assigned_to }) });
}
export function updateComplaintPriority(id: number, priority: string) {
  return apiRequest(`/complaints/${id}/priority`, { method: 'PATCH', body: JSON.stringify({ priority }) });
}
export async function addComplaintEvidence(id: number, attachments: ComplaintUpload[]) {
  const uploaded = await prepareComplaintUploads(attachments, `/complaints/${id}/evidence/upload-url`, {});
  return apiRequest(`/complaints/${id}/evidence`, { method: 'POST', body: JSON.stringify({ attachments: uploaded }) });
}
export async function getComplaintAttachment(id: number, attachmentId: number, signal?: AbortSignal) {
  const response = await fetch(`${API_BASE_URL}/complaints/${id}/attachments/${attachmentId}`, {
    headers: { Authorization: `Bearer ${getAuthToken() || ""}` }, signal,
  });
  if (!response.ok) throw new Error("Không tải được bằng chứng khiếu nại.");
  return response.blob();
}


export type AdminShippingVoucher = {
  code: string; discount_percent: number; ends_at: string; max_uses: number; use_count: number; active: boolean | number;
};

export function getAdminShippingVouchers() {
  return apiRequest<AdminShippingVoucher[]>("/admin/shipping-vouchers");
}

export function createAdminShippingVoucher(payload: { code: string; discount_percent: number; days: number; max_uses: number }) {
  return apiRequest<{ code: string }>("/admin/shipping-vouchers", { method: "POST", body: JSON.stringify(payload) });
}

export function setAdminShippingVoucherActive(code: string, active: boolean) {
  return apiRequest<{ active: boolean }>(`/admin/shipping-vouchers/${encodeURIComponent(code)}`,
    { method: "PATCH", body: JSON.stringify({ active }) });
}


export type AdminRefund = { id: number; order_id: number; buyer_name: string; product_name?: string; amount: number | null;
  duplicate: boolean | number; transfer_reference?: string; recorded_at?: string;
  automatic_status?: "queued" | "pending" | "completed" | "failed" | null;
  automatic_available: boolean; automatic_environment?: "sandbox" | "production" | null;
  provider_refund_id?: string; last_error?: string;
};

export function getAdminRefunds() {
  return apiRequest<AdminRefund[]>("/admin/refunds");
}

export function queueAdminSepayRefund(id: number, amount: number) {
  return apiRequest<{ status: string }>(`/admin/refunds/${id}/sepay`, {
    method: "POST", body: JSON.stringify({ confirmed_amount: amount, confirm: true }),
  });
}

export function recordAdminRefund(id: number, amount: number, reference: string) {
  return apiRequest<{ id: number; amount: number }>(`/admin/refunds/${id}/record`, {
    method: "POST", body: JSON.stringify({ confirmed_amount: amount, transfer_reference: reference }),
  });
}


export type AdminSellerPayout = {
  order_id: number; seller_id: number; seller_name: string; payment_method: string;
  bank_account_name?: string | null; bank_name?: string | null; bank_account_no?: string | null; tax_id?: string | null;
  gross: number; seller_discount: number; returned_net: number; payable: number; fee: number;
  paid_amount: number; prepared_amount: number; balance: number;
  payout_status: "prepared" | "paid" | null; paid_at?: string; transfer_reference?: string;
};

export type AdminSellerBankSummary = {
  seller_id: number;
  farm_name: string;
  status: string;
  bank_account_name: string | null;
  bank_name: string | null;
  bank_account_no: string | null;
  tax_id: string | null;
  representative_name: string;
  email: string;
  phone: string | null;
  order_count: number;
  gross: number;
  fee: number;
  paid_amount: number;
  pending_amount: number;
};

export function getAdminSellerPayouts(order?: string, sellerId?: number | null) {
  const params = new URLSearchParams();
  if (order) params.set("order", order);
  if (sellerId) params.set("sellerId", String(sellerId));
  const qs = params.toString();
  return apiRequest<AdminSellerPayout[]>(`/admin/payouts${qs ? `?${qs}` : ""}`);
}

export function getAdminSellerPayoutSummary() {
  return apiRequest<AdminSellerBankSummary[]>("/admin/payouts/sellers-summary");
}

export function updateAdminSellerPayout(
  payout: Pick<AdminSellerPayout, "order_id" | "seller_id">, action: "prepare" | "record" | "cancel",
  payload: { fee?: number; amount?: number; reference?: string },
) {
  return apiRequest<{ status: string; amount?: number }>(`/admin/payouts/${payout.order_id}/${payout.seller_id}/${action}`, {
    method: "POST", body: JSON.stringify(payload),
  });
}


export type BuyerPoints = {
  balance: number;
  policy: { earnPerVnd: number; pointValue: number; maxRedeemPercent: number };
  history: { id: string; order_id: number; entry_type: "earned" | "redeemed" | "restored" | "refund"; points: number; created_at: string }[];
};

export function getBuyerPoints() {
  return apiRequest<BuyerPoints>("/buyer/points");
}

export type BuyerShipment = { seller_name: string; packed_at?: string; carrier?: string; tracking_number?: string;
  carrier_status?: string; estimated_delivery_at?: string; carrier_synced_at?: string; carrier_history?: { status: string; at: string }[] };

export function getBuyerShipments(id: number) {
  return apiRequest<BuyerShipment[]>(`/orders/${id}/shipments`);
}

export function getSellerPayouts() {
  return apiRequest<AdminSellerPayout[]>("/seller/payouts");
}

export function getSellerTraffic(days: number) {
  return apiRequest<{ product_views: number; shop_views: number; viewers: number; purchasers: number }>(`/seller/traffic-report?days=${days}`);
}

export function getSellerSales(days: number) {
  return apiRequest<{ day: string; orders: number; units: number; subtotal: number }[]>(`/seller/sales-report?days=${days}`);
}


export type SellerRevenueAnalytics = {
  period: "month" | "quarter" | "year";
  totals: { revenue: number; orders: number; units_sold: number };
  series: { label: string; revenue: number; orders: number; units_sold: number }[];
};

export function getSellerRevenueAnalytics(period: "month" | "quarter" | "year") {
  return apiRequest<SellerRevenueAnalytics>(`/seller/revenue-analytics?period=${period}`);
}

export type SellerVisitAnalytics = {
  period: "day" | "month";
  total_visits: number;
  today_visits: number;
  month_visits: number;
  series: { label: string; visits: number; unique_visitors: number }[];
};

export function getSellerVisitAnalytics(period: "day" | "month") {
  return apiRequest<SellerVisitAnalytics>(`/seller/visit-analytics?period=${period}`);
}

export function recordStoreVisit(sellerId: number, productId?: number) {
  if (typeof window === "undefined") return Promise.resolve({ ok: true });
  let sessionKey = window.sessionStorage.getItem("agrismart_visit_session");
  if (!sessionKey) {
    sessionKey = typeof window.crypto?.randomUUID === "function"
      ? window.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem("agrismart_visit_session", sessionKey);
  }
  const token = getAuthToken();
  return request<{ ok: boolean; deduplicated?: boolean }>("/public/store-visits", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: JSON.stringify({ seller_id: sellerId, product_id: productId ?? null, session_key: sessionKey }),
  });
}

export type SellerWebOrder = {
  can_update_order_status?: boolean;
  id: number; status: string; created_at: string; payment_method: string; payment_status: string; seller_subtotal: number;
  order_source?: string; created_by_seller_id?: number | null; shipping_fee?: number; total?: number;
  shipping_name: string; shipping_phone?: string; shipping_address: string; packed_at?: string; carrier?: string; tracking_number?: string;
  shipping_ward?: string; shipping_district?: string; shipping_province?: string;
  ghn_can_create?: boolean; ghn_pickup_label?: string; ghn_fee?: number | null;
  carrier_status?: string; estimated_delivery_at?: string; ghn_connected?: boolean; ghn_client_code?: string;
  items: { product_id: number; product_name: string; quantity: number; unit_price: number; batches?: Array<{ batch_code: string; quantity: number }> }[];
};

export function getSellerWebOrders() {
  return apiRequest<SellerWebOrder[]>("/seller/orders");
}

export function createSellerOrder(payload: {
  shipping_name: string;
  shipping_phone: string;
  shipping_address: string;
  payment_method: "cod" | "banking";
  status?: "pending" | "confirmed";
  shipping_fee?: number;
  items: { product_id: number; quantity: number }[];
}) {
  return apiRequest<{ id: number; total: number; status: string; order_source: string }>("/seller/orders", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function saveSellerFulfillment(orderId: number, carrier: string, tracking_number: string) {
  return apiRequest(`/seller/orders/${orderId}/fulfillment`, { method: "PATCH", body: JSON.stringify({ carrier, tracking_number }) });
}

export function syncSellerShipment(orderId: number) {
  return apiRequest(`/seller/orders/${orderId}/sync-shipment`, { method: "POST" });
}

export function createSellerVariant(id: number, draft: { label: string; unit: string; price: number; stock: number }) {
  return apiRequest(`/seller/products/${id}/variants`, { method: "POST", body: JSON.stringify(draft) });
}

export function changeSellerVariant(id: number, draft: { unit: string; price: number; stock: number }) {
  return apiRequest(`/products/${id}`, { method: "PATCH", body: JSON.stringify(draft) });
}

export type SellerProductUpdate = {
  category_id?: number;
  name?: string;
  description?: string;
  price?: number;
  unit?: string;
  stock?: number;
  origin?: string;
  certification?: string | null;
  region?: string | null;
  harvest_date?: string | null;
  storage_condition?: string | null;
  image_url?: string | null;
  video_url?: string | null;
  low_stock_threshold?: number;
};

export function updateSellerProduct(id: number, draft: SellerProductUpdate) {
  return apiRequest<{ message: string }>(`/products/${id}`, { method: "PATCH", body: JSON.stringify(draft) });
}

export function getSellerTraceLabel(id: number) {
  return apiRequest<{ name: string; code: string; image: string }>(`/seller/products/${id}/trace-label`);
}

export type SellerVoucher = { code: string; discount_percent: number; starts_on: string; ends_on: string; max_uses: number; use_count: number; active: boolean | number };

export function getSellerVouchers() { return apiRequest<SellerVoucher[]>("/seller/vouchers"); }
export function createSellerVoucher(draft: Omit<SellerVoucher, "use_count" | "active">) {
  return apiRequest("/seller/vouchers", { method: "POST", body: JSON.stringify(draft) });
}
export function setSellerVoucherActive(code: string, active: boolean) {
  return apiRequest(`/seller/vouchers/${encodeURIComponent(code)}`, { method: "PATCH", body: JSON.stringify({ active }) });
}


export type WebReturnDetails = {
  return_status?: "approved" | "declined" | "sent" | "received" | null;
  return_address?: string; return_note?: string; return_carrier?: string; return_tracking?: string;
  refund_amount?: number | null; refund_recorded_at?: string; refund_reference?: string;
  automatic_refund_status?: "queued" | "pending" | "completed" | "failed" | null;
};

export type SellerComplaint = WebReturnDetails & {
  id: number; order_id: number; status: string; issue_type: string; description: string;
  product_name?: string; evidence_url?: string; response?: string;
};

export function getSellerComplaints() { return apiRequest<SellerComplaint[]>("/seller/complaints"); }
export function respondSellerComplaint(id: number, response: string) {
  return apiRequest(`/seller/complaints/${id}/response`, { method: "PUT", body: JSON.stringify({ response }) });
}
export function sellerReturnAction(id: number, action: "approve" | "decline" | "receive", text?: string) {
  return apiRequest(`/seller/complaints/${id}/return`, { method: "PATCH", body: JSON.stringify({ action, text }) });
}
export function saveBuyerReturnTracking(id: number, carrier: string, tracking: string) {
  return apiRequest(`/complaints/${id}/return-shipment`, { method: "PATCH", body: JSON.stringify({ carrier, tracking }) });
}


export type BuyerSaved = { products: number[]; shops: { id: number; name: string }[] };
export function getBuyerSaved() { return apiRequest<BuyerSaved>("/buyer/saved"); }
export function setBuyerSaved(kind: "products" | "shops", id: number, saved: boolean) {
  return apiRequest<{ ok: boolean }>(`/buyer/saved/${kind}/${id}`, { method: saved ? "PUT" : "DELETE" });
}

export function getWebVouchers() {
  return request<{ code: string; discount_percent: number; seller_id?: number | null; discount_target?: "items" | "shipping" }[]>("/promotions");
}


export type GhnWebParcel = { province: string; district: string; ward: string; weight: number; length: number;
  width: number; height: number; pick_shift: number | null };
export type GhnWebQuote = { fee: number; eta: string | null; cod: number; environment: "staging" | "production"; quoteToken: string };
export function getGhnPickupShifts() { return apiRequest<{ id: number; title: string }[]>("/seller/ghn/pickup-shifts"); }
export function previewSellerGhn(orderId: number, parcel: GhnWebParcel) {
  return apiRequest<GhnWebQuote>(`/seller/orders/${orderId}/ghn/preview`, { method: "POST", body: JSON.stringify(parcel) });
}
export function createSellerGhn(orderId: number, parcel: GhnWebParcel, quoteToken: string) {
  return apiRequest<{ tracking_number: string }>(`/seller/orders/${orderId}/ghn/create`, {
    method: "POST", body: JSON.stringify({ ...parcel, confirm: true, quote_token: quoteToken }),
  });
}


export function requestWebRecovery(email: string) {
  return request<{ message: string }>("/auth/recovery/request", { method: "POST", body: JSON.stringify({ email }) });
}
export function confirmWebRecovery(code: string, password: string) {
  return request<{ message: string }>("/auth/recovery/confirm", { method: "POST", body: JSON.stringify({ code, password }) });
}
export type WebPhoneStatus = { phone: string; verified: boolean; available: boolean };
export function getWebPhoneStatus() { return apiRequest<WebPhoneStatus>("/auth/phone-verification"); }
export function requestWebPhoneOtp(phone: string) {
  return apiRequest<{ challenge: string; phone: string }>("/auth/phone-verification/request", { method: "POST", body: JSON.stringify({ phone }) });
}
export function confirmWebPhoneOtp(challenge: string, code: string) {
  return apiRequest<WebPhoneStatus>("/auth/phone-verification/confirm", { method: "POST", body: JSON.stringify({ challenge, code }) });
}


export type AdminQueue = {
  seller_apps: number; food_safety_certs?: number; product_batches_pending?: number; pending_orders: number; bank_claims: number; complaints: number; low_stock: number;
  sepay_pending?: number; prepared_payouts?: number;
};
export function getAdminOperationsQueue() { return apiRequest<AdminQueue>("/admin/operations-queue"); }
export type AdminAuditEvent = { id: number; action: string; target_type: string; target_id: string | null; summary: string; created_at: string; actor_id: number | null; actor_public_id: string | null; actor_name: string | null; actor_email: string | null };
export function getAdminAuditLog(limit = 20) { return apiRequest<AdminAuditEvent[]>(`/admin/audit-log?limit=${encodeURIComponent(limit)}`); }

export type SellerFoodSafetyCert = {
  id: number;
  seller_id: number;
  file_name: string;
  mime_type: string;
  file_size: number;
  document_kind?: "certificate" | "exemption";
  certificate_number?: string | null;
  issued_by?: string | null;
  issued_at?: string | null;
  expires_at?: string | null;
  exemption_basis?: string | null;
  status: FoodSafetyStatus;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AdminFoodSafetyCert = SellerFoodSafetyCert & {
  farm_name: string;
  farm_address: string;
  representative_name: string;
  email: string;
  phone: string | null;
};

async function fetchAuthorizedBlob(path: string): Promise<{ url: string; mimeType: string }> {
  const token = getAuthToken();
  if (!token) throw new Error("Vui lòng đăng nhập để xem chứng chỉ.");
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    let msg = "Không tải được tệp chứng chỉ.";
    try {
      const data = await response.json();
      if (data?.message) msg = String(data.message);
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  const blob = await response.blob();
  return { url: URL.createObjectURL(blob), mimeType: blob.type };
}

export function getSellerFoodSafetyCert() {
  return apiRequest<SellerFoodSafetyCert | null>("/seller/food-safety-certificate");
}

export type SellerFoodSafetySubmission = {
  document_kind: "certificate" | "exemption";
  certificate_number?: string;
  issued_by?: string;
  issued_at?: string;
  expires_at?: string;
  exemption_basis?: string;
};
export async function uploadSellerFoodSafetyCert(file_data: string, file_name: string, details: SellerFoodSafetySubmission) {
  const blob = await dataToBlob(file_data, file_data.match(/^data:([^;,]+)/)?.[1] || 'application/octet-stream');
  const mime_type = blob.type || file_data.match(/^data:([^;,]+)/)?.[1] || '';
  const session = await apiRequest<DirectUploadSession>('/seller/food-safety-certificate/upload-url', {
    method: 'POST', body: JSON.stringify({ mime_type, size: blob.size }),
  });
  let payload: Record<string, unknown>;
  if (session.direct_upload) {
    const uploaded = await uploadBlobToSignedUrl(session, blob);
    payload = { upload_id: uploaded.upload_id, mime_type: uploaded.mimeType, size: uploaded.size, file_name };
  } else {
    payload = { file_data, file_name };
  }
  return apiRequest<SellerFoodSafetyCert>('/seller/food-safety-certificate', {
    method: 'PUT', body: JSON.stringify({ ...payload, ...details }),
  });
}

export function fetchSellerFoodSafetyCertBlob() {
  return fetchAuthorizedBlob("/seller/food-safety-certificate/file");
}

export function getAdminFoodSafetyCerts(status: "pending" | "verified" | "rejected" | "all" = "pending") {
  return apiRequest<AdminFoodSafetyCert[]>(`/admin/food-safety-certificates?status=${status}`);
}

export function decideAdminFoodSafetyCert(sellerId: number, status: "verified" | "rejected", note?: string) {
  return apiRequest<{ seller_id: number; status: FoodSafetyStatus; review_note: string | null; reviewed_at: string }>(
    `/admin/food-safety-certificates/${sellerId}/status`,
    { method: "PATCH", body: JSON.stringify({ status, note }) },
  );
}

export function fetchAdminFoodSafetyCertBlob(sellerId: number) {
  return fetchAuthorizedBlob(`/admin/food-safety-certificates/${sellerId}/file`);
}

export function getProductModeration(id: number) {
  return apiRequest<{ id: number; is_active: boolean | number; reason: string; created_at: string; actor_name: string }[]>(
    `/admin/products/${id}/moderation`);
}

export type AdminDispute = WebReturnDetails & {
  id: number; order_id: number; customer_name: string; issue_type: string; description: string; status: string;
  created_at: string; product_name?: string; staff_note?: string; evidence_url?: string;
  priority?: "low" | "normal" | "high" | "urgent"; assigned_to?: number | null; assignee_name?: string | null;
  due_at?: string | null; conversation_id?: number | null;
  timeline?: Array<{ id: number; event_type: string; status_from?: string | null; status_to?: string | null; note?: string | null; created_at: string }>;
  messages?: Array<{ id: number; sender_name: string; body: string; internal_only?: boolean | number; created_at: string }>;
  attachments?: Array<{ id: number; file_name: string; mime_type: string; file_size: number; internal_only?: boolean | number }>;
  seller_responses?: { seller_name: string; response: string }[];
};
export function getAdminDisputes() { return apiRequest<AdminDispute[]>("/complaints"); }
export function decideAdminDispute(id: number, status: string, staff_note: string) {
  return apiRequest(`/complaints/${id}/status`, { method: "PATCH", body: JSON.stringify({ status, staff_note }) });
}

export type ChatConversation = {
  id: number; partner_id: number; partner_name: string; partner_public_id: string; partner_role: "customer" | "seller";
  partner_shop_name?: string | null; last_message?: string | null; unread_count?: number; pinned?: boolean | number;
  blocked_by_me?: boolean | number; blocked_by_partner?: boolean | number; context_product_id?: number | null;
  context_product_name?: string | null; context_product_slug?: string | null; context_order_id?: number | null;
  context_shop_id?: number | null; context_shop_name?: string | null;
  muted_until?: string | null; partner_online?: boolean | number; partner_is_typing?: boolean | number;
};
export type ChatMessage = {
  id: number; body: string; created_at: string; outgoing: boolean | number; is_read?: boolean | number;
  has_image: boolean | number; has_attachment?: boolean | number; attachment_name?: string | null;
  attachment_mime?: string | null; attachment_size?: number | null;
};
export type AdminChatReport = {
  id: number; conversation_id: number; reporter_id: number; reporter_public_id: string; reporter_name: string;
  reported_user_id: number; reported_public_id: string; reported_name: string; message_id: number | null;
  reason: string; details: string | null; status: string; staff_note: string | null; created_at: string;
  reviewed_at: string | null; reviewer_name: string | null;
  priority?: "low" | "normal" | "high" | "urgent"; assigned_to?: number | null; assignee_name?: string | null;
  events?: Array<{ id: number; actor_name?: string | null; old_status?: string | null; new_status: string; staff_note?: string | null; created_at: string }>;
};
export function getAdminChatReports() { return apiRequest<AdminChatReport[]>("/admin/chat-reports"); }
export function decideAdminChatReport(id: number, status: "reviewing" | "resolved" | "dismissed", staff_note: string, priority?: string, assigned_to?: number | null) {
  return apiRequest(`/admin/chat-reports/${id}`, { method: "PATCH", body: JSON.stringify({ status, staff_note, ...(priority && { priority }), ...(assigned_to !== undefined && { assigned_to }) }) });
}
export function updateAdminChatReport(id: number, payload: { status?: "reviewing" | "resolved" | "dismissed"; staff_note?: string; priority?: string; assigned_to?: number | null }) {
  return apiRequest(`/admin/chat-reports/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
}
export function getChatConversations(signal: AbortSignal) {
  return apiRequest<ChatConversation[]>("/chat", { signal });
}
export function openProductChat(productId: number, signal: AbortSignal) {
  return apiRequest<ChatConversation>("/chat/by-product", { method: "POST", body: JSON.stringify({ product_id: productId }), signal });
}
export function openSellerChat(sellerId: number, signal: AbortSignal) {
  return apiRequest<ChatConversation>("/chat/by-seller", { method: "POST", body: JSON.stringify({ seller_id: sellerId }), signal });
}
export function openOrderChat(orderId: number, signal: AbortSignal, sellerId?: number) {
  return apiRequest<ChatConversation>("/chat/by-order", { method: "POST", body: JSON.stringify({ order_id: orderId, ...(sellerId ? { seller_id: sellerId } : {}) }), signal });
}
export function getChatMessages(id: number, signal: AbortSignal, before?: number, search?: string, around?: number) {
  const query = new URLSearchParams();
  if (before) query.set("before", String(before));
  if (search?.trim()) query.set("search", search.trim());
  if (around) query.set("around", String(around));
  return apiRequest<{ conversation: ChatConversation; messages: ChatMessage[]; has_older: boolean }>(`/chat/${id}${query.size ? `?${query}` : ""}`, { signal });
}
export type ChatAttachmentPayload = { name: string; mimeType: string; size: number; upload_id: string } | { name: string; mimeType: string; data: string };

export async function uploadChatAttachment(id: number, file: File, selectedMimeType = file.type): Promise<ChatAttachmentPayload> {
  const mimeType = selectedMimeType.toLowerCase().split(';')[0].trim();
  const signed = await apiRequest<{ direct_upload: boolean; upload_url?: string; upload_id?: string; mime_type?: string }>(
    `/chat/${id}/attachment/upload-url`,
    { method: 'POST', body: JSON.stringify({ mime_type: mimeType, size: file.size }) },
  );
  if (!signed.direct_upload) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Không đọc được tệp.'));
      reader.readAsDataURL(file);
    });
    return { name: file.name, mimeType, data: dataUrl.split(',')[1] || '' };
  }
  if (!signed.upload_url || !signed.upload_id || !signed.mime_type) throw new Error('Máy chủ không cấp được phiên tải tệp.');
  const response = await fetch(signed.upload_url, { method: 'PUT', headers: { 'Content-Type': signed.mime_type }, body: file });
  if (!response.ok) throw new Error('Không tải được tệp lên kho lưu trữ. Vui lòng thử lại.');
  return { name: file.name, mimeType: signed.mime_type, size: file.size, upload_id: signed.upload_id };
}

export function sendChatMessage(id: number, body: string, attachment: ChatAttachmentPayload | undefined, clientMessageId: string) {
  return apiRequest<ChatMessage>(`/chat/${id}`, { method: "POST", body: JSON.stringify({ body, client_message_id: clientMessageId, ...(attachment && { attachment }) }) });
}
export function setChatPinned(id: number, pinned: boolean) {
  return apiRequest<{ pinned: boolean }>(`/chat/${id}/pin`, { method: "PATCH", body: JSON.stringify({ pinned }) });
}
export function setChatMuted(id: number, muted_until: string | null) {
  return apiRequest<{ muted_until: string | null }>(`/chat/${id}/notifications`, { method: "PATCH", body: JSON.stringify({ muted_until }) });
}
export function touchChatPresence(id: number, typing?: boolean) {
  return apiRequest<{ online: boolean; partner_online: boolean }>(`/chat/${id}/presence`, { method: "POST", body: JSON.stringify(typing === undefined ? {} : { typing }) });
}
export type ChatSearchResult = { message_id: number; conversation_id: number; sender_id: number; sender_name: string; body: string; attachment_name: string | null; created_at: string; context_product_id: number | null; product_name: string | null; context_order_id: number | null };
export function searchChatMessages(filters: { q: string; sender_id?: string; product_id?: string; order_id?: string; from?: string; to?: string }) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => Boolean(value)) as Array<[string, string]>);
  return apiRequest<ChatSearchResult[]>(`/chat/search?${query}`);
}
export function setChatBlocked(id: number, blocked: boolean) {
  return apiRequest<{ blocked: boolean }>(`/chat/${id}/block`, { method: blocked ? "POST" : "DELETE" });
}
export function reportChatUser(id: number, payload: { reason: string; details?: string; message_id?: number }) {
  return apiRequest<{ id: number; status: string }>(`/chat/${id}/report`, { method: "POST", body: JSON.stringify(payload) });
}
export async function getChatAttachment(conversationId: number, messageId: number, signal: AbortSignal) {
  const response = await fetch(`${API_BASE_URL}/chat/${conversationId}/messages/${messageId}/attachment`, {
    headers: { Authorization: `Bearer ${getAuthToken() || ""}` }, signal,
  });
  if (!response.ok) throw new Error("Không tải được tệp đính kèm.");
  return response.blob();
}
