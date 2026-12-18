"use client";
import { useEffect, useState } from "react";
import {
  Star,
  Headphones,
  User,
  FileText,
  Settings,
  Bell,
  Globe,
  Mail,
  Phone,
  MapPin,
  Calendar,
  Award,
  CheckCircle2,
  TrendingUp,
  Edit,
  Wheat,
  CreditCard,
  AlertCircle,
  Clock,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { SellerLayout } from "@/components/agri/seller-layout";
import { ReturnStatus, returnIssue } from "@/components/agri/return-status";
import { getSellerComplaints, respondSellerComplaint, sellerReturnAction, type SellerComplaint, getMyProfile, getSellerReviews, getSellerSummary, logoutApi, type UserProfile, getSellerFoodSafetyCert, uploadSellerFoodSafetyCert, fetchSellerFoodSafetyCertBlob, type SellerFoodSafetyCert, updateSellerStorefront } from "@/lib/api-client";
import { FoodSafetyPreviewModal } from "@/components/agri/food-safety-preview-modal";
import { SecuritySettings } from "@/components/agri/security-settings";
import { sellerAgreementSections } from "@/lib/seller-agreement";
import { SellerContractDocument } from "@/components/agri/seller-contract-document";
import { useNav } from "@/lib/nav-store";
import { ResubmitCccdModal } from "@/components/agri/resubmit-cccd-modal";

// ============================================
// COMPLAINTS AND REVIEWS
// ============================================
export function SellerComplaintsPage() {
  const [rows, setRows] = useState<SellerComplaint[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = async () => {
    setError(""); setLoading(true);
    try { setRows(await getSellerComplaints()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không tải được yêu cầu hỗ trợ."); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  return <SellerLayout>
    <div className="mb-5 flex items-center justify-between gap-3"><h1 className="text-2xl font-bold">Hỗ trợ và đổi trả</h1>
      <Button variant="outline" disabled={loading} onClick={() => void load()}>Tải lại</Button></div>
    {!!error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
    {loading && <p className="text-sm">Đang tải yêu cầu…</p>}
    {!loading && !rows.length && !error && <p className="text-sm">Chưa có yêu cầu hỗ trợ.</p>}
    <div className="space-y-3">{rows.map(row => <SellerComplaintCard key={row.id} row={row} reload={load} />)}</div>
  </SellerLayout>;
}

function SellerComplaintCard({ row, reload }: { row: SellerComplaint; reload: () => Promise<void> }) {
  const [action, setAction] = useState<"reply" | "approve" | "decline" | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canDecide = ["submitted", "investigating"].includes(row.status);
  async function save(kind: "reply" | "approve" | "decline" | "receive") {
    if (busy || (kind === "receive" && !window.confirm("Xác nhận gian hàng đã nhận kiện trả?"))) return;
    setBusy(true); setError("");
    try {
      if (kind === "reply") await respondSellerComplaint(row.id, text);
      else await sellerReturnAction(row.id, kind, text);
      setAction(null);
      await reload();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không cập nhật được yêu cầu."); }
    finally { setBusy(false); }
  }
  const begin = (kind: "reply" | "approve" | "decline") => { setError(""); setAction(kind); setText(kind === "reply" ? row.response ?? "" : ""); };
  return <Card className="space-y-2 p-4">
    <div className="flex justify-between gap-2"><b>#{row.id} · Đơn #{row.order_id}</b><Badge>{row.status}</Badge></div>
    <p className="text-sm">{row.issue_type} · {row.product_name || "Toàn đơn"}</p>
    <p className="text-sm">{row.description}</p>
    {!!row.response && <p className="text-sm">Phản hồi · {row.response}</p>}
    {!!row.evidence_url && <a className="text-sm text-green-800 underline" href={row.evidence_url} target="_blank" rel="noreferrer">Xem bằng chứng</a>}
    {row.issue_type === returnIssue && <ReturnStatus details={row} />}
    {!!error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {action ? <form className="space-y-2" onSubmit={event => { event.preventDefault(); void save(action); }}>
      <label className="block text-sm">{action === "approve" ? "Địa chỉ nhận hàng trả" : action === "decline" ? "Lý do từ chối" : "Nội dung phản hồi"}
        <textarea required minLength={action === "reply" ? 2 : 5} maxLength={action === "reply" ? 2000 : 500}
          value={text} onChange={event => setText(event.target.value)} className="mt-1 block w-full rounded-lg border p-2" />
      </label>
      <Button size="sm" type="submit" disabled={busy}>Xác nhận</Button>
      <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => setAction(null)}>Đóng</Button>
    </form> : <div className="flex flex-wrap gap-2">
      {(canDecide || row.status === "undetermined") && <Button size="sm" variant="outline" disabled={busy} onClick={() => begin("reply")}>Phản hồi</Button>}
      {canDecide && row.issue_type === returnIssue && !row.return_status && <>
        <Button size="sm" disabled={busy} onClick={() => begin("approve")}>Duyệt gửi trả</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => begin("decline")}>Từ chối</Button>
      </>}
      {canDecide && row.return_status === "sent" && <Button size="sm" disabled={busy} onClick={() => void save("receive")}>Xác nhận đã nhận kiện trả</Button>}
    </div>}
  </Card>;
}

export function SellerReviewsPage() {
  const [rows, setRows] = useState<Array<{ id: number; rating: number; comment: string | null; created_at: string; customer_name: string; product_name: string }>>([]);
  const [error, setError] = useState("");
  useEffect(() => { let active = true; getSellerReviews().then((data) => { if (active) setRows(data); }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Không tải được đánh giá"); }); return () => { active = false; }; }, []);
  const average = rows.length ? rows.reduce((sum, row) => sum + row.rating, 0) / rows.length : 0;
  return <SellerLayout><h1 className="mb-1 text-2xl font-bold">Đánh giá sản phẩm</h1><p className="mb-6 text-sm text-stone-500">Đánh giá đã xác minh từ người mua sản phẩm của bạn.</p><Card className="mb-5 p-4"><b className="text-2xl">{average.toFixed(1)} ★</b><span className="ml-2 text-sm text-stone-500">{rows.length} đánh giá</span></Card>{error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{rows.length === 0 && !error && <p className="rounded-xl border bg-white p-5 text-sm text-stone-500">Chưa có đánh giá.</p>}<div className="space-y-3">{rows.map((row) => <Card key={row.id} className="p-4"><div className="flex justify-between gap-2"><div><b>{row.customer_name}</b><p className="text-xs text-stone-500">{row.product_name} · {new Date(row.created_at).toLocaleDateString("vi-VN")}</p></div><b className="text-amber-600">{row.rating} ★</b></div><p className="mt-2 text-sm">{row.comment || "Không có nhận xét."}</p></Card>)}</div></SellerLayout>;
}

// ============================================
// PROFILE
// ============================================
type SellerProfileData = {
  farm_name: string;
  farm_address: string;
  description?: string | null;
  logo_url?: string | null;
  cover_image_url?: string | null;
  status: string;
  review_note: string | null;
  citizen_id?: string | null;
  citizen_card_date?: string | null;
  id_card_front_url?: string | null;
  id_card_back_url?: string | null;
};

export function SellerProfilePage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [seller, setSeller] = useState<SellerProfileData | null>(null);
  const [stats, setStats] = useState<{ products: number; orders: number } | null>(null);
  const [error, setError] = useState("");
  const [showResubmit, setShowResubmit] = useState(false);
  const [storefront, setStorefront] = useState({ description: "", logo_url: "", cover_image_url: "" });
  const [storefrontError, setStorefrontError] = useState("");
  const [storefrontSaved, setStorefrontSaved] = useState("");
  const [storefrontBusy, setStorefrontBusy] = useState(false);

  const loadProfile = async () => {
    try {
      const [user, summary] = await Promise.all([getMyProfile(), getSellerSummary()]);
      setProfile(user);
      setSeller(summary.seller);
      setStorefront({
        description: summary.seller?.description || "",
        logo_url: summary.seller?.logo_url || "",
        cover_image_url: summary.seller?.cover_image_url || "",
      });
      setStats({ products: summary.products, orders: summary.orders });
      setError("");
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Không tải được hồ sơ người bán");
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadProfile(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const initials = (profile?.name || "?").trim().slice(0, 1).toUpperCase();
  const isApproved = seller ? ["active", "approved"].includes(seller.status) : false;
  const sellerStatusLabel = !seller ? "" : isApproved ? "Đang hoạt động" : seller.status === "pending" ? "Đang chờ admin duyệt" : seller.status === "rejected" ? "Hồ sơ chưa được duyệt" : "Chưa rõ trạng thái";
  const saveStorefront = async () => {
    setStorefrontBusy(true); setStorefrontError(""); setStorefrontSaved("");
    try {
      const result = await updateSellerStorefront(storefront);
      setStorefront({ description: result.storefront.description || "", logo_url: result.storefront.logo_url || "", cover_image_url: result.storefront.cover_image_url || "" });
      setStorefrontSaved(result.message);
      await loadProfile();
    } catch (reason) {
      setStorefrontError(reason instanceof Error ? reason.message : "Chưa lưu được hồ sơ gian hàng.");
    } finally { setStorefrontBusy(false); }
  };
  return (
    <SellerLayout>
      <div className="max-w-3xl mx-auto space-y-6">
        <h1 className="text-2xl font-bold">Hồ sơ người bán</h1>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <Card className="p-6">
          <div className="flex items-start gap-4 flex-wrap">
            <Avatar className="size-20 border-4 border-green-200">
              {profile?.avatar_url && <AvatarImage src={profile.avatar_url} />}
              <AvatarFallback>{initials}</AvatarFallback>
            </Avatar>
            <div className="flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl font-bold">{seller?.farm_name || "Đang tải tên gian hàng…"}</h2>
                {seller && <Badge className={isApproved ? "bg-green-100 text-green-700 gap-1" : seller.status === "pending" ? "bg-amber-100 text-amber-800 gap-1" : "bg-red-100 text-red-800 gap-1"}>
                  <CheckCircle2 className="size-3" /> {sellerStatusLabel}
                </Badge>}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4 text-sm">
                <div className="bg-stone-50 rounded-lg p-2">
                  <div className="text-xs text-stone-500">Sản phẩm</div>
                  <div className="font-bold">{stats?.products ?? "—"}</div>
                </div>
                <div className="bg-stone-50 rounded-lg p-2">
                  <div className="text-xs text-stone-500">Đơn hàng</div>
                  <div className="font-bold">{stats?.orders ?? "—"}</div>
                </div>
              </div>
            </div>
          </div>
        </Card>

        <Card className="space-y-4 p-6">
          <div>
            <h3 className="font-bold">Hồ sơ công khai gian hàng</h3>
            <p className="mt-1 text-sm text-stone-500">Mô tả, logo và ảnh bìa giúp người mua nhận diện cửa hàng. Thay đổi các nội dung này không làm thay đổi trạng thái duyệt người bán.</p>
          </div>
          {storefrontError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{storefrontError}</p>}
          {storefrontSaved && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{storefrontSaved}</p>}
          <div className="space-y-2">
            <Label htmlFor="storefront-description">Giới thiệu cửa hàng</Label>
            <textarea id="storefront-description" value={storefront.description} maxLength={1000}
              onChange={event => setStorefront(value => ({ ...value, description: event.target.value }))}
              placeholder="Mô tả nông sản và cách cửa hàng thu hoạch, bảo quản…"
              className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            <p className="text-right text-xs text-stone-500">{storefront.description.length}/1000</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="storefront-logo">Liên kết HTTPS đến logo</Label>
              <Input id="storefront-logo" type="url" inputMode="url" maxLength={1000} value={storefront.logo_url}
                onChange={event => setStorefront(value => ({ ...value, logo_url: event.target.value }))} placeholder="https://…" />
            </div>
            <div className="space-y-2"><Label htmlFor="storefront-cover">Liên kết HTTPS đến ảnh bìa</Label>
              <Input id="storefront-cover" type="url" inputMode="url" maxLength={1000} value={storefront.cover_image_url}
                onChange={event => setStorefront(value => ({ ...value, cover_image_url: event.target.value }))} placeholder="https://…" />
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button disabled={storefrontBusy} onClick={() => void saveStorefront()}>{storefrontBusy ? "Đang lưu…" : "Lưu hồ sơ gian hàng"}</Button>
            {storefront.logo_url && <img src={storefront.logo_url} alt="Xem trước logo gian hàng" className="size-11 rounded-full border object-cover" onError={event => { event.currentTarget.style.display = "none"; }} />}
          </div>
        </Card>

        {/* Thông tin Căn cước công dân */}
        <Card className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-xl bg-amber-500 text-white shadow-sm">
                <CreditCard className="size-5" />
              </div>
              <div>
                <h3 className="font-bold text-base">Xác thực Căn cước công dân (CCCD)</h3>
                <p className="text-xs text-stone-500">Định danh chủ gian hàng theo quy định sàn thương mại điện tử</p>
              </div>
            </div>
            {seller?.status !== "approved" && (
              <Button size="sm" variant="outline" onClick={() => setShowResubmit(true)}>
                Cập nhật lại CCCD
              </Button>
            )}
          </div>

          {seller?.status === "rejected" && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="size-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-red-800">Lý do từ chối:</p>
                  <p className="mt-1 text-sm text-red-900 font-medium">{seller.review_note || "Vui lòng chụp lại ảnh rõ nét và kiểm tra lại thông tin."}</p>
                </div>
              </div>
            </div>
          )}

          {seller?.status === "pending" && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 flex items-center gap-2">
              <Clock className="size-4 text-amber-600 shrink-0" />
              <span>Hồ sơ CCCD đang chờ Ban quản trị duyệt. Bạn có thể bấm "Cập nhật lại CCCD" nếu muốn chỉnh sửa ảnh hoặc số thẻ.</span>
            </div>
          )}

          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-3">
              <span className="text-stone-500 w-36">Số CCCD (12 số):</span>
              <span className="font-mono font-bold text-stone-900">{seller?.citizen_id || "Chưa cung cấp"}</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-stone-500 w-36">Ngày cấp CCCD:</span>
              <span className="font-medium text-stone-900">
                {seller?.citizen_card_date ? new Date(seller.citizen_card_date).toLocaleDateString("vi-VN") : "Chưa cập nhật"}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-stone-500 w-36">Trạng thái định danh:</span>
              <span>
                {isApproved ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 bg-green-50 px-2.5 py-1 rounded-full border border-green-200">
                    <ShieldCheck className="size-3.5" /> Đã xác thực danh tính
                  </span>
                ) : seller?.status === "pending" ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">
                    <Clock className="size-3.5" /> Chờ quản trị viên duyệt
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 bg-red-50 px-2.5 py-1 rounded-full border border-red-200">
                    <AlertCircle className="size-3.5" /> Chưa đạt yêu cầu
                  </span>
                )}
              </span>
            </div>

            {(seller?.id_card_front_url || seller?.id_card_back_url) && (
              <div className="pt-2">
                <span className="text-stone-500 block text-xs mb-2 font-medium">Ảnh chụp thẻ CCCD đã nộp:</span>
                <div className="grid grid-cols-2 gap-3 max-w-sm">
                  {seller.id_card_front_url && (
                    <div className="text-center">
                      <img src={seller.id_card_front_url} alt="Mặt trước CCCD" className="h-24 w-full rounded-lg border object-contain bg-stone-50" />
                      <span className="text-[11px] text-stone-500 mt-1 block">Mặt trước</span>
                    </div>
                  )}
                  {seller.id_card_back_url && (
                    <div className="text-center">
                      <img src={seller.id_card_back_url} alt="Mặt sau CCCD" className="h-24 w-full rounded-lg border object-contain bg-stone-50" />
                      <span className="text-[11px] text-stone-500 mt-1 block">Mặt sau</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </Card>

        <FoodSafetyCertCard />

        <Card className="p-6">
          <h3 className="font-bold mb-1">Thông tin tài khoản và gian hàng</h3>
          <p className="mb-4 text-xs text-stone-500">Tên, email và số điện thoại lấy từ hồ sơ tài khoản người mua; thông tin gian hàng lấy từ hồ sơ người bán.</p>
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-3">
              <User className="size-4 text-stone-400" />
              <span className="text-stone-500 w-36">Người đại diện:</span>
              <span className="font-medium">{profile?.name || "—"}</span>
            </div>
            <div className="flex items-center gap-3">
              <Phone className="size-4 text-stone-400" />
              <span className="text-stone-500 w-36">Số điện thoại:</span>
              <span className="font-medium">{profile?.phone || "Chưa cập nhật"}</span>
            </div>
            <div className="flex items-center gap-3">
              <Mail className="size-4 text-stone-400" />
              <span className="text-stone-500 w-36">Email:</span>
              <span className="font-medium">{profile?.email || "—"}</span>
            </div>
            <div className="flex items-center gap-3">
              <MapPin className="size-4 text-stone-400" />
              <span className="text-stone-500 w-36">Địa chỉ gian hàng:</span>
              <span className="font-medium">{seller?.farm_address || "Chưa cập nhật"}</span>
            </div>
          </div>
        </Card>

        <ResubmitCccdModal
          isOpen={showResubmit}
          onClose={() => setShowResubmit(false)}
          onSuccess={() => void loadProfile()}
          initialCitizenId={seller?.citizen_id}
          initialCitizenCardDate={seller?.citizen_card_date}
          initialFrontUrl={seller?.id_card_front_url}
          initialBackUrl={seller?.id_card_back_url}
          currentReviewNote={seller?.review_note}
        />
      </div>
    </SellerLayout>
  );
}

const CERT_ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const CERT_MAX_BYTES = 5 * 1024 * 1024;

function FoodSafetyCertCard() {
  const [cert, setCert] = useState<SellerFoodSafetyCert | null>(null);
  const [documentKind, setDocumentKind] = useState<"certificate" | "exemption">("certificate");
  const [certificateNumber, setCertificateNumber] = useState("");
  const [issuedBy, setIssuedBy] = useState("");
  const [issuedAt, setIssuedAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [exemptionBasis, setExemptionBasis] = useState("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [openingPreview, setOpeningPreview] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [preview, setPreview] = useState<{ url: string; mimeType: string; title: string } | null>(null);

  const loadCert = async () => {
    setLoading(true);
    try {
      const current = await getSellerFoodSafetyCert();
      setCert(current);
      if (current) {
        setDocumentKind(current.document_kind || "certificate");
        setCertificateNumber(current.certificate_number || "");
        setIssuedBy(current.issued_by || "");
        setIssuedAt(current.issued_at?.slice(0, 10) || "");
        setExpiresAt(current.expires_at?.slice(0, 10) || "");
        setExemptionBasis(current.exemption_basis || "");
      }
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được chứng chỉ an toàn thực phẩm.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadCert(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setSuccess("");

    if (!CERT_ALLOWED_TYPES.includes(file.type)) {
      setError("Định dạng không hợp lệ. Chỉ chấp nhận ảnh JPG, PNG, WebP hoặc tệp PDF.");
      return;
    }
    if (file.size > CERT_MAX_BYTES) {
      setError("Dung lượng tệp tối đa là 5 MB.");
      return;
    }
    if (documentKind === "certificate" && (!certificateNumber.trim() || !issuedBy.trim() || !issuedAt)) {
      setError("Nhập số giấy chứng nhận, cơ quan cấp và ngày cấp trước khi tải tệp.");
      return;
    }
    if (documentKind === "exemption" && exemptionBasis.trim().length < 10) {
      setError("Nêu căn cứ miễn giấy chứng nhận (ít nhất 10 ký tự) trước khi tải tài liệu.");
      return;
    }

    setUploading(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = typeof reader.result === "string" ? reader.result : "";
        const saved = await uploadSellerFoodSafetyCert(result, file.name, {
          document_kind: documentKind,
          certificate_number: certificateNumber.trim(),
          issued_by: issuedBy.trim(),
          issued_at: issuedAt,
          expires_at: expiresAt,
          exemption_basis: exemptionBasis.trim(),
        });
        setCert(saved);
        setSuccess("Đã tải hồ sơ ATTP lên và đang chờ quản trị viên xét duyệt.");
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Không thể tải lên chứng chỉ.");
      } finally {
        setUploading(false);
      }
    };
    reader.onerror = () => {
      setError("Không đọc được tệp đã chọn.");
      setUploading(false);
    };
    reader.readAsDataURL(file);
  };

  const openPreview = async () => {
    if (!cert) return;
    setOpeningPreview(true);
    setError("");
    try {
      const blob = await fetchSellerFoodSafetyCertBlob();
      setPreview({ url: blob.url, mimeType: blob.mimeType || cert.mime_type, title: cert.file_name });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không mở được chứng chỉ.");
    } finally {
      setOpeningPreview(false);
    }
  };

  return (
    <>
      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-green-600 text-white shadow-sm">
              <ShieldCheck className="size-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">Hồ sơ An toàn thực phẩm</h3>
              <p className="text-xs text-stone-500">Tải chứng nhận thật hoặc tài liệu chứng minh căn cứ miễn, tối đa 5 MB</p>
            </div>
          </div>

          {cert && (
            <Badge
              className={
                cert.status === "verified"
                  ? "bg-green-100 text-green-700 border-green-200"
                  : cert.status === "pending"
                    ? "bg-amber-100 text-amber-800 border-amber-200"
                    : "bg-red-100 text-red-700 border-red-200"
              }
            >
              {cert.status === "verified" ? "Đã xác minh" : cert.status === "pending" ? "Chờ duyệt" : "Bị từ chối"}
            </Badge>
          )}
        </div>

        {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
        {success && <p className="mb-3 rounded-lg bg-green-50 p-3 text-xs text-green-700">{success}</p>}

        {cert?.status === "rejected" && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
            <b>Lý do từ chối:</b> {cert.review_note || "Chứng chỉ chưa đạt yêu cầu, vui lòng tải lại bản rõ nét hơn."}
          </div>
        )}

        {loading ? (
          <p className="text-sm text-stone-500">Đang tải thông tin chứng chỉ…</p>
        ) : (
          <div className="space-y-4">
            {cert ? (
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 text-sm">
                  <div className="font-semibold text-stone-900">{cert.document_kind === "exemption" ? "Hồ sơ căn cứ miễn" : cert.file_name}</div>
                  <div className="text-xs text-stone-500">
                    {(cert.file_size / 1024).toFixed(0)} KB · Cập nhật lúc {new Date(cert.updated_at).toLocaleString("vi-VN")}
                  </div>
                  {cert.document_kind === "certificate" && <div className="text-xs text-stone-600">Số {cert.certificate_number || "—"} · Cơ quan cấp {cert.issued_by || "—"} · Hết hạn {cert.expires_at ? new Date(cert.expires_at).toLocaleDateString("vi-VN") : "không khai báo"}</div>}
                  {cert.document_kind === "exemption" && <div className="text-xs text-stone-600">Căn cứ miễn: {cert.exemption_basis || "—"}</div>}
                </div>
                <Button type="button" size="sm" variant="outline" disabled={openingPreview} onClick={() => void openPreview()}>
                  {openingPreview ? "Đang mở…" : "Xem chứng chỉ"}
                </Button>
              </div>
            ) : (
              <p className="text-sm text-stone-500">Gian hàng chưa tải lên chứng chỉ an toàn thực phẩm.</p>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <div className="grid w-full gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2">
                <label className="grid gap-1 text-sm font-medium sm:col-span-2">Loại hồ sơ
                  <select value={documentKind} disabled={uploading} onChange={event => setDocumentKind(event.target.value as "certificate" | "exemption")} className="h-10 rounded-md border bg-white px-3">
                    <option value="certificate">Giấy chứng nhận ATTP</option>
                    <option value="exemption">Tài liệu chứng minh thuộc diện miễn</option>
                  </select>
                </label>
                {documentKind === "certificate" ? <>
                  <label className="grid gap-1 text-sm">Số giấy chứng nhận<input value={certificateNumber} maxLength={120} onChange={event => setCertificateNumber(event.target.value)} className="h-10 rounded-md border px-3" /></label>
                  <label className="grid gap-1 text-sm">Cơ quan cấp<input value={issuedBy} maxLength={180} onChange={event => setIssuedBy(event.target.value)} className="h-10 rounded-md border px-3" /></label>
                  <label className="grid gap-1 text-sm">Ngày cấp<input type="date" value={issuedAt} onChange={event => setIssuedAt(event.target.value)} className="h-10 rounded-md border px-3" /></label>
                  <label className="grid gap-1 text-sm">Ngày hết hạn (nếu có)<input type="date" value={expiresAt} min={issuedAt || undefined} onChange={event => setExpiresAt(event.target.value)} className="h-10 rounded-md border px-3" /></label>
                </> : <label className="grid gap-1 text-sm sm:col-span-2">Căn cứ miễn giấy chứng nhận<input value={exemptionBasis} maxLength={1000} onChange={event => setExemptionBasis(event.target.value)} placeholder="Nêu căn cứ áp dụng và loại hình cơ sở" className="h-10 rounded-md border px-3" /></label>}
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800 transition">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
                  className="hidden"
                  disabled={uploading}
                  onChange={handleFileChange}
                />
                {uploading ? "Đang tải lên…" : cert ? "Cập nhật hồ sơ ATTP" : "Tải hồ sơ ATTP"}
              </label>
              {cert && (
                <span className="text-xs text-stone-500">
                  Khi tải lại tệp mới, trạng thái sẽ chuyển về Chờ duyệt để quản trị viên xác minh lại.
                </span>
              )}
            </div>
          </div>
        )}
      </Card>

      <FoodSafetyPreviewModal preview={preview} onClose={() => setPreview(null)} />
    </>
  );
}

// ============================================
// AGREEMENT VIEW
// ============================================
export function SellerAgreementViewPage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [seller, setSeller] = useState<SellerProfileData | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([getMyProfile(), getSellerSummary()])
      .then(([user, summary]) => {
        if (active) {
          setProfile(user);
          setSeller(summary.seller);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <SellerLayout>
      <div className="max-w-4xl mx-auto space-y-4">
        <div>
          <h1 className="text-2xl font-bold mb-1">Văn bản Hợp đồng Hợp tác Kinh doanh</h1>
          <p className="text-sm text-stone-500">
            Văn bản điện tử chính thức được xác lập giữa Chủ gian hàng và Sàn Thương mại điện tử AgriSmart.
          </p>
        </div>

        <SellerContractDocument
          readOnly={true}
          isSigned={true}
          partyB={{
            name: profile?.name,
            farmName: seller?.farm_name,
            phone: profile?.phone,
            email: profile?.email,
            citizenId: seller?.citizen_id || undefined,
            citizenCardDate: seller?.citizen_card_date || undefined,
            farmAddress: seller?.farm_address,
          }}
        />
      </div>
    </SellerLayout>
  );
}

// ============================================
// SETTINGS
// ============================================
export function SellerSettingsPage() {
  const navigate = useNav((s) => s.navigate);
  return (
    <SellerLayout>
      <div className="max-w-3xl mx-auto">
        <h1 className="text-2xl font-bold mb-6">Cài đặt</h1>

        <Card className="p-6 mb-4">
          <h3 className="font-bold mb-4 flex items-center gap-2">
            <Bell className="size-4 text-amber-600" /> Thông báo
          </h3>
          <p className="text-sm text-stone-600">Thông báo trong ứng dụng được tạo khi có cập nhật đơn hàng và khiếu nại. Tùy chọn bật/tắt từng loại và báo cáo email chưa được hỗ trợ.</p>
        </Card>

        <SecuritySettings />

        <Card className="p-6">
          <h3 className="font-bold mb-4 flex items-center gap-2">
            <Globe className="size-4 text-blue-600" /> Khác
          </h3>
          <div className="space-y-3">
            <Button variant="outline" asChild className="w-full justify-start">
              <a href="/?view=buyer" target="_blank" rel="noopener noreferrer">
                <Wheat className="size-4 mr-2" /> Chuyển sang chế độ Người mua
              </a>
            </Button>
            <Button variant="outline" onClick={() => { logoutApi(); navigate("login"); }} className="w-full justify-start text-red-600 hover:text-red-700 hover:bg-red-50">
              Đăng xuất
            </Button>
          </div>
        </Card>
      </div>
    </SellerLayout>
  );
}
