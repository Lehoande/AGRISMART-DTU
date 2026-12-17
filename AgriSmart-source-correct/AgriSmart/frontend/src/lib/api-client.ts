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
export type UserNotification = { id: number; type: string; title: string; message: string; order_id: number | null; is_read: boolean; created_at: string };
export function getNotifications() { return apiRequest<{ unread_count: number; items: UserNotification[] }>("/notifications"); }
export function markNotificationRead(id: number) { return apiRequest<{ message: string }>(`/notifications/${id}/read`, { method: "PATCH" }); }
export function markAllNotificationsRead() { return apiRequest<{ message: string }>("/notifications/read-all", { method: "PATCH" }); }

export type FoodSafetyStatus = "pending" | "verified" | "rejected";

export type ApiProduct = {
  id: number;
  seller_id?: number | null;
  food_safety_status?: FoodSafetyStatus | null;
  variant_parent_id?: number | null;
  variant_label?: string | null;
  photo_count?: number;
  has_available_variants?: boolean | number;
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

  if (!response.ok) {
    const message = await response.text().catch(() => "");
    let readableMessage = message;
    try {
      const parsed = JSON.parse(message) as { message?: string };
      if (parsed.message) readableMessage = parsed.message;
    } catch { }
    throw new Error(readableMessage || `API request failed (${response.status})`);
  }

  return response.json() as Promise<T>;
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
  search?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: "price_asc" | "price_desc" | "name";
} = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const suffix = query.size ? `?${query.toString()}` : "";
  return request<ApiProduct[]>(`/products${suffix}`);
}

export function getPublicStore(id: number) {
  return request<{ id: number; name: string; food_safety_verified: number | null }>(`/public/stores/${id}`);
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

export async function loginApi(email: string, password: string, sellerPhone = false) {
  const result = await request<{ token?: string; user?: { id: number; name: string; email: string; role: string }; requires_two_factor?: boolean; challenge_token?: string }>(sellerPhone ? "/auth/seller-login" : "/auth/login", {
    method: "POST", body: JSON.stringify(sellerPhone ? { phone: email, password } : { email, password }),
  });
  if (result.token) saveLoginToken(result.token);
  return result;
}

function saveLoginToken(token: string) {
  if (typeof window === "undefined") return;
  const previousToken = window.localStorage.getItem(authStorageKey());
  if (!isAdminPortal() && previousToken && previousToken !== token) useCart.getState().clearCart();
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

export function registerSellerApi(payload: { name: string; email: string; password: string; phone: string; farm_name: string; farm_address: string; citizen_id?: string | null; citizen_card_date?: string | null; id_card_front_url?: string | null; id_card_back_url?: string | null; bank_account_name: string; bank_name: string; bank_account_no: string; tax_id: string }) {
  return request<{ id: number; message: string }>('/auth/register-seller', { method: 'POST', body: JSON.stringify(payload) });
}

export async function onboardSellerApi(payload: { farm_name: string; farm_address: string; citizen_id?: string | null; citizen_card_date?: string | null; id_card_front_url?: string | null; id_card_back_url?: string | null; bank_account_name: string; bank_name: string; bank_account_no: string; tax_id: string }) {
  const result = await apiRequest<{ token: string; user: { id: number; name: string; email: string; role: string } }>('/seller/onboard', {
    method: 'POST', body: JSON.stringify(payload),
  });
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(authStorageKey(), result.token);
    dispatchAuthUpdate();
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
  id: number; rating: number; comment: string | null; created_at: string; customer_name: string; has_image: boolean | number;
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

export function askBuyerAi(question: string, productIds: number[]) {
  return request<{ text: string; model: string; disclaimer: string }>('/ai/buyer-answer', {
    method: 'POST', body: JSON.stringify({ question, productIds }),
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

export function updateOrderStatus(orderId: string | number, status: string) {
  return apiRequest<{ id: number; from: string; to: string }>(`/orders/${encodeURIComponent(String(orderId))}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
}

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

export function createProduct(payload: Record<string, unknown> & { photos?: { mimeType: "image/jpeg"; data: string }[] }) {
  return apiRequest<{ id: number }>('/products', { method: 'POST', body: JSON.stringify(payload) });
}

export function uploadSellerProductVideo(productId: number, video_data: string) {
  return apiRequest<{ video_url: string; mime_type: string; size: number }>(`/seller/products/${productId}/video`, {
    method: 'PUT',
    body: JSON.stringify({ video_data }),
  });
}

export function archiveProduct(productId: number) {
  return apiRequest<{ message: string }>(`/products/${productId}`, { method: 'DELETE' });
}

export function getSellerSummary() {
  return apiRequest<{ products: number; inventory_units: number; orders: number; revenue: number; units_sold?: number; total_visits?: number; seller: { farm_name: string; farm_address: string; status: string; review_note: string | null; citizen_id?: string | null; citizen_card_date?: string | null; id_card_front_url?: string | null; id_card_back_url?: string | null } | null }>('/seller/summary');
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
  return apiRequest<{ revenue: number; orders: number; products: number; inventory_units: number; customers: number; topProducts: Array<{ product_name: string; sold: number }> }>('/admin/stats');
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
  status: "pending" | "approved" | "rejected";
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

export function getAdminSellerApplications(status: "pending" | "approved" | "rejected" | "all" = "pending") {
  return apiRequest<AdminSellerApplication[]>(`/admin/sellers?status=${status}`);
}

export function decideSellerApplication(userId: number, status: "approved" | "rejected", note?: string) {
  return apiRequest<{ user_id: number; status: "approved" | "rejected"; reviewed_at: string; review_note: string | null }>(
    `/admin/sellers/${userId}/status`, { method: "PATCH", body: JSON.stringify({ status, note }) },
  );
}

export function getComplaints(view?: "buyer") {
  return apiRequest<Array<Record<string, any>>>(`/complaints${view ? `?view=${view}` : ""}`);
}

export function createComplaint(payload: { order_id: number; product_id?: number | null; issue_type: string; description: string; evidence_url?: string }) {
  return apiRequest<{ id: number; status: string }>('/complaints', { method: 'POST', body: JSON.stringify(payload) });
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
  items: { product_id: number; product_name: string; quantity: number; unit_price: number }[];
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
  seller_apps: number; food_safety_certs?: number; pending_orders: number; bank_claims: number; complaints: number; low_stock: number;
  sepay_pending?: number; prepared_payouts?: number;
};
export function getAdminOperationsQueue() { return apiRequest<AdminQueue>("/admin/operations-queue"); }

export type SellerFoodSafetyCert = {
  id: number;
  seller_id: number;
  file_name: string;
  mime_type: string;
  file_size: number;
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

export function uploadSellerFoodSafetyCert(file_data: string, file_name: string) {
  return apiRequest<SellerFoodSafetyCert>("/seller/food-safety-certificate", {
    method: "PUT",
    body: JSON.stringify({ file_data, file_name }),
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
  seller_responses?: { seller_name: string; response: string }[];
};
export function getAdminDisputes() { return apiRequest<AdminDispute[]>("/complaints"); }
export function decideAdminDispute(id: number, status: string, staff_note: string) {
  return apiRequest(`/complaints/${id}/status`, { method: "PATCH", body: JSON.stringify({ status, staff_note }) });
}

export type ChatConversation = { id: number; partner_name: string; last_message?: string | null };
export type ChatMessage = { id: number; body: string; created_at: string; outgoing: boolean | number; has_image: boolean | number };
export function getChatConversations(signal: AbortSignal) {
  return apiRequest<ChatConversation[]>("/chat", { signal });
}
export function openProductChat(productId: number, signal: AbortSignal) {
  return apiRequest<ChatConversation>("/chat/by-product", { method: "POST", body: JSON.stringify({ product_id: productId }), signal });
}
export function getChatMessages(id: number, signal: AbortSignal, before?: number) {
  return apiRequest<{ messages: ChatMessage[]; has_older: boolean }>(`/chat/${id}${before ? `?before=${before}` : ""}`, { signal });
}
export function sendChatMessage(id: number, body: string, image?: string) {
  return apiRequest<ChatMessage>(`/chat/${id}`, { method: "POST", body: JSON.stringify({ body, ...(image && { image: { mimeType: "image/jpeg", data: image } }) }) });
}
export async function getChatImage(conversationId: number, messageId: number, signal: AbortSignal) {
  const response = await fetch(`${API_BASE_URL}/chat/${conversationId}/messages/${messageId}/image`, {
    headers: { Authorization: `Bearer ${getAuthToken() || ""}` }, signal,
  });
  if (!response.ok) throw new Error("Không tải được ảnh.");
  return response.blob();
}
