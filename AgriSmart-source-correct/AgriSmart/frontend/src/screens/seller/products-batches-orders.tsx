"use client";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Plus,
  Search,
  Eye,
  Trash2,
  Upload,
  Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SellerLayout } from "@/components/agri/seller-layout";
import { useNav } from "@/lib/nav-store";
import { archiveProduct, deleteSellerProduct, createSellerOrder, getMyProducts, getApiCategories, updateSellerProduct, updateOrderStatus, getSellerWebOrders, saveSellerFulfillment, syncSellerShipment, getSellerTraceLabel, createSellerVariant, changeSellerVariant, uploadSellerProductFoodSafetyCertificate, getSellerBatches, createSellerBatch, getSellerBatchTraceLabel, type SellerProductBatch, type SellerWebOrder, type ApiProduct, type ApiCategory } from "@/lib/api-client";
import { useToast } from "@/hooks/use-toast";
import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, statusLabel } from "@/lib/status-labels";
import {
  formatPrice,
} from "@/lib/agri-data";
import { GhnWebShipment } from "./ghn-shipment";
import { mapApiProduct } from "@/lib/product-mapper";
import { formatShippingAddress } from "@/lib/shipping-address";

// ============================================
// SELLER PRODUCTS
// ============================================
export function SellerProductsPage() {
  const navigate = useNav((s) => s.navigate);
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [sellerProducts, setSellerProducts] = useState<ApiProduct[]>([]);
  const [categories, setCategories] = useState<ApiCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [uploadingCertificateId, setUploadingCertificateId] = useState<number | null>(null);

  const loadProducts = async () => {
    try { setSellerProducts(await getMyProducts()); setError(""); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không tải được sản phẩm"); }
    finally { setIsLoading(false); }
  };
  useEffect(() => { const timer = window.setTimeout(() => { void loadProducts(); }, 0); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { getApiCategories().then(setCategories).catch(() => setCategories([])); }, []);

  const hideProduct = async (id: number) => {
    try { await archiveProduct(id); toast({ title: "Đã ẩn sản phẩm" }); await loadProducts(); }
    catch (reason) { toast({ title: "Không thể ẩn sản phẩm", description: reason instanceof Error ? reason.message : "Vui lòng thử lại.", variant: "destructive" }); }
  };

  const removeProduct = async (product: ApiProduct) => {
    const familySize = sellerProducts.filter(item => Number(item.variant_parent_id) === product.id && !!item.is_active).length;
    const suffix = familySize ? ` và ${familySize} quy cách đi kèm` : "";
    if (!window.confirm(`Xóa “${product.name}”${suffix}? Sản phẩm đã có đơn hàng hoặc đánh giá sẽ được giữ lại để bảo toàn lịch sử.`)) return;
    try {
      const result = await deleteSellerProduct(product.id);
      toast({ title: result.message });
      await loadProducts();
    } catch (reason) {
      toast({ title: "Không thể xóa sản phẩm", description: reason instanceof Error ? reason.message : "Vui lòng thử lại.", variant: "destructive" });
    }
  };

  const uploadCertificate = async (product: ApiProduct, file?: File) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "Tệp minh chứng quá lớn", description: "Dung lượng tối đa là 5 MB.", variant: "destructive" });
      return;
    }
    const extension = file.name.split(".").pop()?.toLocaleLowerCase("en-US");
    const mimeType = file.type || ({ pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as Record<string, string>)[extension || ""];
    if (!mimeType || !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
      toast({ title: "Định dạng không được hỗ trợ", description: "Chọn tệp PDF, JPG, PNG hoặc WebP.", variant: "destructive" });
      return;
    }
    setUploadingCertificateId(product.id);
    try {
      const fileData = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Không đọc được tệp minh chứng."));
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Tệp minh chứng không hợp lệ."));
        reader.readAsDataURL(file);
      });
      await uploadSellerProductFoodSafetyCertificate(product.id, fileData, file.name);
      toast({ title: "Đã gửi minh chứng ATTP", description: "Sản phẩm được hiển thị khi thông tin bắt buộc và hồ sơ đã gửi đầy đủ." });
      await loadProducts();
    } catch (reason) {
      toast({ title: "Không tải được minh chứng", description: reason instanceof Error ? reason.message : "Vui lòng thử lại.", variant: "destructive" });
    } finally { setUploadingCertificateId(null); }
  };

  const visibleProducts = sellerProducts.filter(p => !p.variant_parent_id && (p.is_active === undefined || !!p.is_active)
    && p.name.toLocaleLowerCase("vi-VN").includes(search.trim().toLocaleLowerCase("vi-VN")));
  const applyBulkPriceChange = async () => {
    const rawPercent = window.prompt("Nhập phần trăm điều chỉnh giá cho các sản phẩm đã chọn (ví dụ: 5 hoặc -5):");
    if (rawPercent === null) return;
    const percent = Number(rawPercent);
    if (!Number.isFinite(percent) || percent <= -100 || percent > 500) {
      toast({ title: "Mức điều chỉnh không hợp lệ", description: "Nhập mức từ trên -100% đến 500%.", variant: "destructive" });
      return;
    }
    const selectedRoots = visibleProducts.filter(product => selectedProductIds.includes(product.id));
    const selected = selectedRoots.flatMap(root => [root, ...sellerProducts.filter(product => Number(product.variant_parent_id) === root.id && !!product.is_active)]);
    if (!selected.length || !window.confirm(`Cập nhật giá ${percent > 0 ? '+' : ''}${percent}% cho ${selectedRoots.length} sản phẩm (${selected.length} gồm cả quy cách đang bán)?`)) return;
    setBulkUpdating(true);
    try {
      const results = await Promise.allSettled(selected.map(product => updateSellerProduct(product.id, {
        price: Math.max(1, Math.round(Number(product.price) * (100 + percent) / 100)),
      })));
      const succeeded = results.filter(result => result.status === "fulfilled").length;
      const failed = results.length - succeeded;
      toast({ title: failed ? `Đã cập nhật ${succeeded}/${results.length} sản phẩm` : `Đã cập nhật giá ${succeeded} sản phẩm`,
        ...(failed ? { description: `${failed} sản phẩm chưa cập nhật được. Tải lại danh sách để kiểm tra.` } : {}) });
      setSelectedProductIds([]);
      await loadProducts();
    } catch (reason) {
      toast({ title: "Không cập nhật được giá", description: reason instanceof Error ? reason.message : "Vui lòng thử lại.", variant: "destructive" });
    } finally { setBulkUpdating(false); }
  };

  return (
    <SellerLayout>
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold mb-1">Sản phẩm của tôi</h1>
          <p className="text-sm text-stone-500">{sellerProducts.filter(product => !product.variant_parent_id).length} sản phẩm trong cơ sở dữ liệu</p>
        </div>
        <Button onClick={() => navigate("seller-add-product")} className="bg-green-600 hover:bg-green-700">
          <Plus className="size-4 mr-2" /> Đăng bán mới
        </Button>
      </div>

      <div className="relative mb-6 max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-stone-400" />
        <Input value={search} onChange={event => setSearch(event.target.value)} placeholder="Tìm sản phẩm..." className="pl-10 h-10" />
      </div>

      <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        Sản phẩm chỉ xuất hiện với người mua khi đã khai báo đủ thông tin và gửi minh chứng ATTP. Admin vẫn có thể giám sát, tạm ẩn mặt hàng vi phạm.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border bg-white p-3">
        <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={visibleProducts.length > 0 && visibleProducts.every(product => selectedProductIds.includes(product.id))}
          onChange={event => setSelectedProductIds(event.target.checked ? visibleProducts.map(product => product.id) : [])} />Chọn tất cả sản phẩm đang lọc</label>
        <span className="text-xs text-stone-500">Đã chọn {selectedProductIds.filter(id => visibleProducts.some(product => product.id === id)).length}</span>
        <Button size="sm" variant="outline" disabled={bulkUpdating || !selectedProductIds.some(id => visibleProducts.some(product => product.id === id))} onClick={() => void applyBulkPriceChange()}>
          {bulkUpdating ? "Đang cập nhật…" : "Điều chỉnh giá hàng loạt"}
        </Button>
      </div>

      {isLoading && <p className="text-sm text-stone-500">Đang tải sản phẩm…</p>}
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!isLoading && !error && sellerProducts.length === 0 && <p className="rounded-xl bg-white p-6 text-sm text-stone-500">Bạn chưa có sản phẩm nào. Bấm “Đăng bán mới” để bắt đầu.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {visibleProducts.map((p, i) => (
          <motion.div
            key={p.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
            className="bg-white rounded-2xl border border-stone-200 overflow-hidden hover:shadow-md transition-shadow"
          >
            <div className="relative h-40 overflow-hidden">
              <label className="absolute bottom-2 left-2 z-10 flex min-h-9 items-center gap-2 rounded-lg bg-white/95 px-2 text-xs font-semibold shadow"><input type="checkbox" checked={selectedProductIds.includes(p.id)} onChange={event => setSelectedProductIds(current => event.target.checked ? [...current, p.id] : current.filter(id => id !== p.id))} aria-label={`Chọn ${p.name} để điều chỉnh giá`} />Chọn</label>
              <img src={mapApiProduct(p).image} alt={p.name} className="w-full h-full object-cover" />
              <Badge className="absolute top-2 left-2 badge-ocop text-[10px] text-white">
                {p.product_food_safety_status === "verified" ? p.certification || "ATTP đã xác minh" : p.certification ? `Người bán khai báo: ${p.certification}` : "Chưa khai báo ATTP"}
              </Badge>
              <Badge className={`absolute top-2 right-2 text-[10px] ${!p.is_active || p.product_food_safety_status === "verified" ? "bg-emerald-600 hover:bg-emerald-600" : p.product_food_safety_status === "rejected" ? "bg-red-600 hover:bg-red-600" : "bg-amber-600 hover:bg-amber-600"}`}>
                {!p.is_active ? "Đã ẩn" : p.product_food_safety_status === "verified" || p.product_food_safety_status === "pending" ? "Đang hiển thị" : p.product_food_safety_status === "rejected" ? "Cần gửi lại ATTP" : "Chưa khai báo ATTP"}
              </Badge>
            </div>
            <div className="p-3">
              <h3 className="font-bold text-sm line-clamp-2 min-h-[2.5rem]">{p.name}</h3>
              <div className="flex items-center gap-2 mt-1 text-xs text-stone-500">
                <span>{p.origin || "Chưa khai báo nguồn gốc"}</span>
              </div>
              <div className="flex items-center justify-between mt-2">
                <div className="font-bold text-green-700 text-sm">{formatPrice(p.price)}</div>
                <div className="text-xs text-stone-500">/ {p.unit}</div>
              </div>
              <div className="text-xs text-stone-500 mt-1">Còn {p.stock} {p.unit}</div>
              {!!p.pending_batch_count && <p className="mt-1 text-xs font-medium text-amber-800">{p.pending_batch_count} lô đang chờ quản trị viên duyệt</p>}
              {!!p.expiring_batch_count && <p className="mt-1 text-xs font-medium text-orange-800">{p.expiring_batch_count} lô còn hạn sử dụng trong 14 ngày · kiểm tra mục Lô hàng</p>}
              <p className={`mt-1 text-xs font-medium ${p.product_food_safety_status === "verified" ? "text-green-700" : p.product_food_safety_status === "pending" ? "text-amber-700" : p.product_food_safety_status === "rejected" ? "text-red-700" : "text-stone-500"}`}>
                Minh chứng ATTP: {p.product_food_safety_status === "verified" ? "Đã xác minh trước đây" : p.product_food_safety_status === "pending" ? "Đã gửi hồ sơ" : p.product_food_safety_status === "rejected" ? "Cần tải lại hồ sơ khớp thông tin sản phẩm" : "Chưa tải lên · sản phẩm đang bị ẩn khỏi người mua"}
              </p>
              {p.product_food_safety_status !== "verified" && <label className={`mt-2 inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-semibold ${uploadingCertificateId === p.id ? "pointer-events-none opacity-60" : ""}`}>
                <Upload className="size-3.5" />{uploadingCertificateId === p.id ? "Đang tải…" : p.product_food_safety_status === "pending" ? "Thay minh chứng ATTP" : "Tải minh chứng ATTP"}
                <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp" className="sr-only"
                  disabled={uploadingCertificateId !== null} onChange={event => { void uploadCertificate(p, event.target.files?.[0]); event.currentTarget.value = ""; }} />
              </label>}
              <div className="grid grid-cols-2 gap-1.5 mt-3">
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => hideProduct(p.id)}>
                  <Eye className="size-3.5 mr-1" /> Ẩn
                </Button>
                <SellerProductEditDialog product={p} categories={categories} onSaved={loadProducts} />
                <Button size="sm" variant="destructive" className="h-8 text-xs" onClick={() => void removeProduct(p)}>
                  <Trash2 className="size-3.5 mr-1" /> Xóa
                </Button>
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => navigate("seller-add-product")}>
                  Thêm mới
                </Button>
              </div>
              <SellerProductActions product={p} options={sellerProducts.filter(item => item.variant_parent_id === p.id && !!item.is_active)}
                reload={loadProducts} />
            </div>
          </motion.div>
        ))}
      </div>
    </SellerLayout>
  );
}

function SellerProductEditDialog({ product, categories, onSaved }: {
  product: ApiProduct; categories: ApiCategory[]; onSaved: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(() => ({
    name: product.name, category_id: product.category_id ? String(product.category_id) : "",
    description: product.description || "", price: String(product.price), unit: product.unit,
    stock: String(product.stock), origin: product.origin || "", region: product.region || "",
    harvest_date: product.harvest_date?.slice(0, 10) || "", certification: product.certification || "",
    storage_condition: product.storage_condition || "",
  }));

  useEffect(() => {
    setDraft({
      name: product.name, category_id: product.category_id ? String(product.category_id) : "",
      description: product.description || "", price: String(product.price), unit: product.unit,
      stock: String(product.stock), origin: product.origin || "", region: product.region || "",
      harvest_date: product.harvest_date?.slice(0, 10) || "", certification: product.certification || "",
      storage_condition: product.storage_condition || "",
    });
    setError("");
  }, [product]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setError("");
    const price = Number(draft.price);
    const stock = Number(draft.stock);
    if (draft.name.trim().length < 2 || !draft.unit.trim() || !Number.isFinite(price) || price <= 0
      || !Number.isSafeInteger(stock) || stock < 0) {
      setError("Nhập tên, đơn vị, giá lớn hơn 0 và tồn kho là số nguyên không âm.");
      return;
    }
    if (draft.description.trim().length < 10 || draft.origin.trim().length < 2
      || (draft.region.trim() && draft.region.trim().length < 2)
      || (draft.harvest_date && (!/^\d{4}-\d{2}-\d{2}$/.test(draft.harvest_date)
        || Number.isNaN(Date.parse(`${draft.harvest_date}T00:00:00Z`))
        || new Date(`${draft.harvest_date}T00:00:00Z`).toISOString().slice(0, 10) !== draft.harvest_date))
      || draft.storage_condition.trim().length < 3) {
      setError("Kiểm tra mô tả, nguồn gốc, ngày thu hoạch và cách bảo quản.");
      return;
    }
    setSaving(true);
    try {
      await updateSellerProduct(product.id, {
        ...(draft.category_id && { category_id: Number(draft.category_id) }),
        name: draft.name.trim(), description: draft.description.trim(), price,
        unit: draft.unit.trim(), stock, origin: draft.origin.trim(), region: draft.region.trim() || null,
        harvest_date: draft.harvest_date || null, certification: draft.certification.trim() || null,
        storage_condition: draft.storage_condition.trim(),
      });
      await onSaved();
      toast({ title: "Đã cập nhật sản phẩm" });
      setOpen(false);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Vui lòng thử lại.";
      setError(message);
      toast({ title: "Không thể cập nhật sản phẩm", description: message, variant: "destructive" });
    } finally { setSaving(false); }
  }

  const field = (key: keyof typeof draft, label: string, type = "text") => (
    <label className="block space-y-1 text-sm" key={key}>
      <span className="font-medium text-stone-700">{label}</span>
      <Input type={type} value={draft[key]} disabled={saving}
        onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} />
    </label>
  );

  return <>
    <Button size="sm" variant="outline" className="h-8 min-w-0 px-1.5 text-xs" onClick={() => { setError(""); setOpen(true); }}>
      <Pencil className="mr-1 size-3.5" /> Sửa
    </Button>
    <Dialog open={open} onOpenChange={value => { if (!saving) setOpen(value); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Chỉnh sửa sản phẩm</DialogTitle>
          <DialogDescription>Cập nhật thông tin, giá và tồn kho của sản phẩm này.</DialogDescription>
        </DialogHeader>
        <form onSubmit={event => void save(event)} className="space-y-4">
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {(product.product_food_safety_status === "verified" || product.product_food_safety_status === "pending") && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Khi sửa thông tin liên quan đến an toàn hoặc nguồn gốc, hãy tải lại minh chứng ATTP khớp với thông tin mới; sản phẩm tạm ẩn cho đến khi gửi hồ sơ mới.
          </p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm sm:col-span-2">
              <span className="font-medium text-stone-700">Tên sản phẩm</span>
              <Input value={draft.name} disabled={saving} onChange={event => setDraft(current => ({ ...current, name: event.target.value }))} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-stone-700">Danh mục</span>
              <select className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={draft.category_id} disabled={saving}
                onChange={event => setDraft(current => ({ ...current, category_id: event.target.value }))}>
                <option value="">Giữ danh mục hiện tại</option>
                {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>
            {field("unit", "Đơn vị tính")}
            {field("price", "Giá bán (₫)", "number")}
            {field("stock", "Tồn kho", "number")}
            {field("origin", "Nguồn gốc")}
            {field("region", "Vùng trồng")}
            {field("harvest_date", "Ngày thu hoạch", "date")}
            {field("certification", "Chứng nhận khai báo")}
            {field("storage_condition", "Điều kiện bảo quản")}
            <label className="block space-y-1 text-sm sm:col-span-2">
              <span className="font-medium text-stone-700">Mô tả</span>
              <Textarea className="min-h-24" value={draft.description} disabled={saving}
                onChange={event => setDraft(current => ({ ...current, description: event.target.value }))} />
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => setOpen(false)}>Hủy</Button>
            <Button type="submit" disabled={saving}>{saving ? "Đang lưu…" : "Lưu thay đổi"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}

// ============================================
// SELLER BATCHES
// ============================================
export function SellerBatchesPage() {
  const navigate = useNav((state) => state.navigate);
  const [products, setProducts] = useState<ApiProduct[]>([]);
  const [batches, setBatches] = useState<SellerProductBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState({ product_id: "", quantity: "", harvest_date: new Date().toISOString().slice(0, 10), expiry_date: "", quality_standard: "", region: "", storage_condition: "", notes: "" });
  const [labels, setLabels] = useState<Record<number, { image: string; code: string }>>({});
  const load = async () => {
    setLoading(true); setError("");
    try {
      const [productRows, batchRows] = await Promise.all([getMyProducts(), getSellerBatches()]);
      setProducts(productRows); setBatches(batchRows);
      setDraft(current => ({ ...current, product_id: current.product_id || String(productRows.find(product => product.is_active && ["pending", "verified"].includes(product.product_food_safety_status || ""))?.id || "") }));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không tải được dữ liệu lô hàng."); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const saleableProducts = products.filter(product => product.is_active && !product.variant_parent_id && ["pending", "verified"].includes(product.product_food_safety_status || ""));
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError("");
    try {
      await createSellerBatch({ product_id: Number(draft.product_id), quantity: Number(draft.quantity), harvest_date: draft.harvest_date,
        expiry_date: draft.expiry_date || null, quality_standard: draft.quality_standard, region: draft.region,
        storage_condition: draft.storage_condition, notes: draft.notes });
      setDraft(current => ({ ...current, quantity: "", expiry_date: "", quality_standard: "", region: "", notes: "" }));
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không tạo được lô hàng."); }
    finally { setBusy(false); }
  };
  const showLabel = async (batch: SellerProductBatch) => {
    setError("");
    try { const label = await getSellerBatchTraceLabel(batch.id); setLabels(current => ({ ...current, [batch.id]: label })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không tạo được mã QR lô."); }
  };
  const statusText: Record<SellerProductBatch["status"], string> = { pending: "Chờ quản trị viên duyệt", approved: "Đã duyệt · đang được tính vào tồn bán", rejected: "Bị từ chối", recalled: "Đã thu hồi", expired: "Đã hết hạn" };
  const statusClass: Record<SellerProductBatch["status"], string> = { pending: "bg-amber-100 text-amber-900", approved: "bg-green-100 text-green-800", rejected: "bg-red-100 text-red-800", recalled: "bg-red-100 text-red-800", expired: "bg-stone-200 text-stone-700" };
  const soon = (value: string | null) => {
    if (!value) return false;
    const diff = Math.ceil((new Date(`${value.slice(0, 10)}T00:00:00`).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000);
    return diff >= 0 && diff <= 14;
  };
  return <SellerLayout>
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Lô sản phẩm</h1><p className="text-sm text-stone-500">Quản lý ngày thu hoạch, hạn dùng, tồn theo lô và mã QR truy xuất. Minh chứng ATTP được duyệt riêng ở cấp sản phẩm.</p></div><Button variant="outline" onClick={() => void load()} disabled={loading}>Tải lại</Button></div>
    {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <Card className="mb-5 p-5"><h2 className="mb-1 font-bold">Tạo lô hàng</h2><p className="mb-4 text-sm text-stone-500">Lô mới ở trạng thái chờ duyệt và chưa cộng vào tồn bán. Sau khi duyệt, hệ thống ưu tiên trừ lô gần hết hạn trước.</p>
      {!saleableProducts.length ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Cần có sản phẩm đang bán và đã xác minh ATTP trước khi tạo lô.</p> : <form onSubmit={submit} className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <label className="text-sm">Sản phẩm<select className="mt-1 h-10 w-full rounded-lg border bg-white px-3" required value={draft.product_id} onChange={event => setDraft({ ...draft, product_id: event.target.value })}><option value="">Chọn sản phẩm</option>{saleableProducts.map(product => <option key={product.id} value={product.id}>{product.name} · {product.stock} {product.unit}</option>)}</select></label>
        <label className="text-sm">Số lượng lô<input className="mt-1 h-10 w-full rounded-lg border px-3" type="number" min="1" step="1" required value={draft.quantity} onChange={event => setDraft({ ...draft, quantity: event.target.value })} /></label>
        <label className="text-sm">Ngày thu hoạch<input className="mt-1 h-10 w-full rounded-lg border px-3" type="date" required value={draft.harvest_date} onChange={event => setDraft({ ...draft, harvest_date: event.target.value })} /></label>
        <label className="text-sm">Hạn sử dụng (nếu có)<input className="mt-1 h-10 w-full rounded-lg border px-3" type="date" min={draft.harvest_date} value={draft.expiry_date} onChange={event => setDraft({ ...draft, expiry_date: event.target.value })} /></label>
        <label className="text-sm">Tiêu chuẩn chất lượng<input className="mt-1 h-10 w-full rounded-lg border px-3" maxLength={160} value={draft.quality_standard} onChange={event => setDraft({ ...draft, quality_standard: event.target.value })} placeholder="VD: VietGAP, hữu cơ" /></label>
        <label className="text-sm">Vùng thu hoạch<input className="mt-1 h-10 w-full rounded-lg border px-3" maxLength={160} value={draft.region} onChange={event => setDraft({ ...draft, region: event.target.value })} placeholder="Tỉnh/thành, vùng trồng" /></label>
        <label className="text-sm">Điều kiện bảo quản<input className="mt-1 h-10 w-full rounded-lg border px-3" maxLength={255} value={draft.storage_condition} onChange={event => setDraft({ ...draft, storage_condition: event.target.value })} placeholder="VD: 4–8°C" /></label>
        <label className="text-sm md:col-span-2">Ghi chú<input className="mt-1 h-10 w-full rounded-lg border px-3" maxLength={255} value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} /></label>
        <div className="flex items-end"><Button type="submit" disabled={busy}>{busy ? "Đang gửi duyệt…" : <><Plus className="mr-2 size-4"/>Tạo lô chờ duyệt</>}</Button></div>
      </form>}
    </Card>
    <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold">Các lô hàng</h2><span className="text-sm text-stone-500">{batches.length} lô</span></div>
    {loading && <p className="text-sm text-stone-500">Đang tải…</p>}
    {!loading && !batches.length && <p className="rounded-xl border bg-white p-5 text-sm text-stone-500">Chưa có lô hàng. Tồn kho cũ được giữ trong “Lô chuyển tiếp” cho đến khi người bán tạo lô chi tiết.</p>}
    <div className="space-y-3">{batches.map(batch => <Card key={batch.id} className="flex flex-wrap items-start gap-4 p-4">
      <img src={batch.image_url || "/logo.svg"} alt="" className="size-16 rounded-lg object-cover" />
      <div className="min-w-56 flex-1"><div className="flex flex-wrap items-center gap-2"><b>{batch.product_name}</b><Badge className={statusClass[batch.status]}>{statusText[batch.status]}</Badge>{batch.is_legacy && <Badge variant="outline">Tồn chuyển tiếp</Badge>}</div>
        <p className="mt-1 text-xs text-stone-500">Mã lô · {batch.batch_code} · Thu hoạch · {String(batch.harvest_date).slice(0, 10)}{batch.expiry_date ? ` · Hạn dùng · ${String(batch.expiry_date).slice(0, 10)}` : " · Chưa khai báo hạn dùng"}</p>
        <p className="text-sm">Tồn lô · {Number(batch.remaining_quantity).toLocaleString("vi-VN")} / {Number(batch.quantity).toLocaleString("vi-VN")} {batch.unit}</p>
        {(batch.region || batch.quality_standard || batch.storage_condition) && <p className="text-xs text-stone-500">{[batch.region, batch.quality_standard, batch.storage_condition].filter(Boolean).join(" · ")}</p>}
        {soon(batch.expiry_date) && batch.status === "approved" && <p className="mt-1 rounded-lg bg-amber-50 p-2 text-xs font-medium text-amber-900">Lô sắp hết hạn trong 14 ngày. Sản phẩm sẽ được tự động trừ khỏi tồn bán khi quá hạn.</p>}
        {batch.review_note && <p className="mt-1 text-xs text-red-700">Phản hồi quản trị · {batch.review_note}</p>}
        {batch.is_legacy && <p className="mt-1 text-xs text-stone-500">Tồn kho có trước khi bật quản lý theo lô; hãy tạo lô mới để có ngày/hạn dùng và tem QR riêng.</p>}
        {labels[batch.id] && <div className="mt-3 flex items-center gap-3"><img src={labels[batch.id].image} alt={`QR lô ${batch.batch_code}`} className="size-28 rounded-lg border bg-white p-1"/><a className="text-sm font-semibold text-green-800 underline" href={labels[batch.id].image} download={`agrismart-${batch.batch_code}.png`}>Tải tem QR PNG · {labels[batch.id].code}</a></div>}
      </div>
      {!batch.is_legacy && batch.status === "approved" && <Button variant="outline" size="sm" onClick={() => void showLabel(batch)}>Xem tem QR</Button>}
    </Card>)}</div>
  </SellerLayout>;
}

// ============================================
// SELLER ORDERS
// ============================================
export function SellerOrdersPage() {
  const selectedOrderId = useNav((state) => state.selectedOrderId);
  const [orders, setOrders] = useState<SellerWebOrder[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creatingOrder, setCreatingOrder] = useState(false);
  const { toast } = useToast();
  const loadOrders = async () => {
    try { setOrders(await getSellerWebOrders()); setError(""); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không tải được đơn hàng"); }
    finally { setLoading(false); }
  };
  useEffect(() => { const timer = window.setTimeout(() => { void loadOrders(); }, 0); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { if (selectedOrderId) setQuery(selectedOrderId); }, [selectedOrderId]);
  const updateStatus = async (orderId: number, status: string, reason?: string) => {
    try { await updateOrderStatus(orderId, status, reason); toast({ title: "Đã cập nhật đơn hàng" }); await loadOrders(); }
    catch (reason) { toast({ title: "Không thể cập nhật đơn", description: reason instanceof Error ? reason.message : "Vui lòng thử lại.", variant: "destructive" }); }
  };
  return (
    <SellerLayout>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold mb-1">Đơn hàng</h1>
          <p className="text-sm text-stone-500">Quản lý đơn hàng từ người mua và đơn tạo thủ công</p>
          <Input className="mt-3 max-w-md" aria-label="Tìm đơn bán" placeholder="Mã đơn, tên người nhận hoặc vận đơn"
            value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        <Button onClick={() => setCreatingOrder(v => !v)} className="bg-green-700 hover:bg-green-800">
          <Plus className="size-4 mr-1.5" />
          {creatingOrder ? "Đóng form tạo đơn" : "Tạo đơn hàng mới"}
        </Button>
      </div>

      {creatingOrder && (
        <SellerCreateOrderCard
          onClose={() => setCreatingOrder(false)}
          onCreated={async () => {
            setCreatingOrder(false);
            await loadOrders();
          }}
        />
      )}

      {loading && <p className="text-sm text-stone-500">Đang tải đơn hàng…</p>}{error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!loading && !error && orders.length === 0 && <p className="rounded-lg bg-white p-5 text-sm text-stone-500">Chưa có đơn chứa sản phẩm của cửa hàng.</p>}
      <div className="space-y-3">
        {orders.filter(o => [String(o.id), o.shipping_name, o.tracking_number].some(value =>
          value?.toLocaleLowerCase("vi-VN").includes(query.trim().replace(/^#/, "").toLocaleLowerCase("vi-VN")))).map((o, i) => {
          return (
            <motion.div
              key={o.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className="bg-white rounded-2xl border border-stone-200 p-4"
            >
              <div className="flex items-start justify-between mb-3 flex-wrap gap-2">
                <div>
                  <div className="font-bold flex items-center gap-2 flex-wrap">
                    <span className="font-mono">#{o.id}</span>
                    <Badge>{statusLabel(ORDER_STATUS_LABELS, String(o.status))}</Badge>
                    {o.order_source === "seller_manual" && (
                      <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200">
                        Đơn tạo thủ công
                      </Badge>
                    )}
                  </div>
                  <div className="text-xs text-stone-500 mt-1">{o.created_at ? new Date(o.created_at).toLocaleString("vi-VN") : ""} · {statusLabel(PAYMENT_METHOD_LABELS, String(o.payment_method))}</div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-green-700">{formatPrice(Number(o.seller_subtotal))}</div>
                  <div className="text-xs text-stone-500">{statusLabel(PAYMENT_STATUS_LABELS, String(o.payment_status))}</div>
                </div>
              </div>

              <div className="text-sm font-semibold">{o.shipping_name} · {formatShippingAddress(o.shipping_address)}</div>

              <div className="space-y-2 mt-3">
                {(o.items || []).map(item => (
                  <div key={item.product_id} className="flex items-center gap-3 p-2 bg-stone-50 rounded-lg">
                    <img src="/logo.svg" alt={item.product_name} className="size-12 rounded-lg object-cover" />
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-sm line-clamp-1">{item.product_name}</div>
                      <div className="text-xs text-stone-500">
                        SL: {item.quantity}
                      </div>
                      {!!item.batches?.length && <div className="mt-1 text-xs text-green-800">Lô đã xuất · {item.batches.map(batch => `${batch.batch_code} (${batch.quantity})`).join(", ")}</div>}
                    </div>
                    <div className="font-bold text-sm">{formatPrice(Number(item.unit_price) * Number(item.quantity))}</div>
                  </div>
                ))}
              </div>

              <SellerFulfillment order={o} reload={loadOrders} />
              <div className="flex flex-wrap gap-2 mt-3">
                {!!o.can_update_order_status && o.status === "pending" && o.payment_status !== "paid" && <Button size="sm" variant="outline" className="text-red-700" onClick={() => { const reason = window.prompt(`Lý do từ chối đơn #${o.id} (ít nhất 5 ký tự):`)?.trim(); if (reason && reason.length >= 5) void updateStatus(Number(o.id), "cancelled", reason); }}>Từ chối đơn</Button>}
                {!!o.can_update_order_status && o.status === "pending" && (o.payment_method === "cod" || o.payment_status === "paid") && <Button size="sm" onClick={() => updateStatus(Number(o.id), "confirmed")}>Xác nhận đơn</Button>}
                {!!o.can_update_order_status && o.status === "confirmed" && (o.payment_method === "cod" || o.payment_status === "paid") && <Button size="sm" onClick={() => updateStatus(Number(o.id), "shipping")}>Chuyển sang giao</Button>}
                {!o.can_update_order_status && <p className="text-sm text-stone-600">AgriSmart cập nhật trạng thái chung của đơn nhiều gian hàng.</p>}
                {["pending", "confirmed"].includes(o.status) && o.payment_method !== "cod" && o.payment_status !== "paid" &&
                  <p className="text-sm text-stone-600">Đang chờ xác nhận thanh toán.</p>}
              </div>
            </motion.div>
          );
        })}
      </div>
    </SellerLayout>
  );
}


function SellerProductActions({ product, options, reload }: { product: ApiProduct; options: ApiProduct[]; reload: () => Promise<void> }) {
  const initial = { label: "", unit: "", price: "", stock: "" };
  const [draft, setDraft] = useState(initial);
  const [id, setId] = useState<number | null>(null);
  const [label, setLabel] = useState<{ image: string; code: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function action(update: () => Promise<unknown>, refresh = false) {
    setBusy(true);
    setError("");
    try { await update(); if (refresh) await reload(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Chưa cập nhật được sản phẩm."); }
    finally { setBusy(false); }
  }

  return <details className="mt-3 border-t pt-2 text-sm">
    <summary className="cursor-pointer font-semibold">Quy cách bán (500 g, 1 kg…) và tem QR</summary>
    <p className="mt-2 text-xs text-stone-500">Thêm mỗi cỡ bán với đơn vị, giá và tồn kho riêng. Người mua sẽ chọn cỡ trên trang sản phẩm.</p>
    {!!error && <p role="alert" className="my-2 text-red-700">{error}</p>}
    {options.map(option => <div key={option.id} className="my-2 space-y-1 rounded-lg border p-2">
      <p>{option.variant_label} · {formatPrice(Number(option.price))} · Còn {option.stock} {option.unit}</p>
      <div className="flex gap-1">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => {
          setId(option.id);
          setDraft({ label: option.variant_label ?? "", unit: option.unit, price: String(option.price), stock: String(option.stock) });
        }}>Sửa</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void action(() => archiveProduct(option.id), true)}>Ẩn</Button>
        <Button size="sm" variant="ghost" className="text-red-700" disabled={busy} onClick={() => {
          if (window.confirm(`Xóa quy cách “${option.variant_label}”? Các quy cách đã có đơn hàng hoặc đánh giá sẽ được giữ lại.`))
            void action(() => deleteSellerProduct(option.id), true);
        }}>Xóa</Button>
      </div>
    </div>)}
    <form className="mt-2 space-y-2" onSubmit={event => {
      event.preventDefault();
      void action(async () => {
        const values = { label: draft.label, unit: draft.unit, price: Number(draft.price), stock: Number(draft.stock) };
        if (id) await changeSellerVariant(id, values);
        else await createSellerVariant(product.id, values);
        setId(null); setDraft(initial);
      }, true);
    }}>
      <p className="font-semibold">{id ? `Sửa ${draft.label}` : "Thêm quy cách"}</p>
      {([["label", "Tên quy cách"], ["unit", "Đơn vị"], ["price", "Giá (₫)"], ["stock", "Tồn kho"]] as const)
        .filter(([key]) => !id || key !== "label").map(([key, title]) => <Input key={key} aria-label={title} placeholder={title}
          required disabled={busy} value={draft[key]} type={key === "price" || key === "stock" ? "number" : "text"}
          min={key === "price" ? 1 : key === "stock" ? 0 : undefined}
          onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} />)}
      <Button type="submit" size="sm" disabled={busy}>Lưu quy cách</Button>
      {!!id && <Button size="sm" type="button" variant="ghost" onClick={() => { setId(null); setDraft(initial); }}>Hủy sửa</Button>}
    </form>
    {!!product.traceability_code && <Button className="mt-3" size="sm" variant="outline" disabled={busy}
      onClick={() => void action(async () => setLabel(await getSellerTraceLabel(product.id)))}>Xem tem QR</Button>}
    {!!label && <div className="mt-2">
      <img className="max-w-full" src={label.image} alt={`Tem QR ${label.code}`} width={180} height={180} />
      <a className="text-green-800 underline" href={label.image} download={`tem-${product.id}.png`}>Tải tem PNG</a>
    </div>}
  </details>;
}

function SellerFulfillment({ order, reload }: { order: SellerWebOrder; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [carrier, setCarrier] = useState(order.carrier ?? "");
  const [tracking, setTracking] = useState(order.tracking_number ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function action(sync: boolean) {
    setError("");
    setBusy(true);
    try {
      if (sync) await syncSellerShipment(order.id);
      else await saveSellerFulfillment(order.id, carrier, tracking);
      setEditing(false);
      await reload();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không cập nhật được vận đơn."); }
    finally { setBusy(false); }
  }

  return <div className="mt-4 space-y-2 rounded-xl border p-3 text-sm">
    <p className="font-semibold">Đóng gói và vận chuyển</p>
    {!!order.ghn_pickup_label && <p>{order.ghn_pickup_label}</p>}
    {order.ghn_fee != null && <p>Phí GHN · {formatPrice(Number(order.ghn_fee))}</p>}
    {!!order.packed_at && <p>Đã đóng gói</p>}
    {!!order.tracking_number && <p>{order.carrier} · {order.tracking_number}</p>}
    {!!order.estimated_delivery_at && order.carrier_status !== "delivered" &&
      <p>Dự kiến giao · {new Date(order.estimated_delivery_at).toLocaleString("vi-VN")}</p>}
    {!!error && <p role="alert" className="text-red-700">{error}</p>}
    {creating ? <GhnWebShipment order={order} onClose={() => setCreating(false)}
      onCreated={async () => { setCreating(false); await reload(); }} /> : editing ? <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); void action(false); }}>
      <Input className="w-40" aria-label="Hãng vận chuyển" placeholder="Hãng vận chuyển" value={carrier}
        onChange={event => setCarrier(event.target.value)} maxLength={80} disabled={busy} />
      <Input className="w-40" aria-label="Mã vận đơn" placeholder="Mã vận đơn" value={tracking}
        onChange={event => setTracking(event.target.value)} maxLength={100} disabled={busy} />
      <Button type="submit" size="sm" disabled={busy}>Lưu đóng gói</Button>
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>Đóng</Button>
    </form> : <div className="flex flex-wrap gap-2">
      {order.ghn_can_create && !order.tracking_number && ["confirmed", "shipping"].includes(order.status) &&
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setCreating(true)}>Tạo vận đơn GHN</Button>}
      {!order.ghn_client_code && ["confirmed", "shipping"].includes(order.status) &&
        <Button size="sm" variant="outline" disabled={busy} onClick={() => { setCarrier(order.carrier ?? ""); setTracking(order.tracking_number ?? ""); setEditing(true); }}>
          {order.packed_at ? "Sửa vận đơn" : "Đóng gói / nhập vận đơn"}
        </Button>}
      {order.ghn_connected && !!order.tracking_number && order.carrier?.trim().toLowerCase() === "ghn" && order.status !== "cancelled" &&
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void action(true)}>Đồng bộ GHN</Button>}
    </div>}
  </div>;
}

function SellerCreateOrderCard({ onCreated, onClose }: { onCreated: () => Promise<void>; onClose: () => void }) {
  const { toast } = useToast();
  const [products, setProducts] = useState<ApiProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    shipping_name: "",
    shipping_phone: "",
    shipping_address: "",
    payment_method: "cod" as "cod" | "banking",
    status: "confirmed" as "confirmed" | "pending",
    shipping_fee: "0",
  });
  const [lines, setLines] = useState<Array<{ product_id: string; quantity: number }>>([
    { product_id: "", quantity: 1 },
  ]);

  useEffect(() => {
    let active = true;
    getMyProducts()
      .then((rows) => {
        if (!active) return;
        const available = rows.filter((p) => !!p.is_active && Number(p.stock) > 0);
        setProducts(available);
        if (available.length > 0) {
          setLines([{ product_id: String(available[0].id), quantity: 1 }]);
        }
      })
      .catch(() => {
        if (active) setError("Không tải được danh sách sản phẩm.");
      })
      .finally(() => {
        if (active) setLoadingProducts(false);
      });
    return () => { active = false; };
  }, []);

  const productMap = new Map(products.map((p) => [String(p.id), p]));
  const subtotal = lines.reduce((sum, line) => {
    const prod = productMap.get(line.product_id);
    return sum + (prod ? Number(prod.price) * line.quantity : 0);
  }, 0);
  const shippingFee = Math.max(0, Math.round(Number(form.shipping_fee) || 0));
  const total = subtotal + shippingFee;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const validItems = lines
      .filter((l) => l.product_id && l.quantity > 0)
      .map((l) => ({ product_id: Number(l.product_id), quantity: l.quantity }));
    if (!validItems.length) {
      setError("Vui lòng chọn ít nhất 1 sản phẩm còn tồn kho.");
      return;
    }
    if (new Set(validItems.map((i) => i.product_id)).size !== validItems.length) {
      setError("Mỗi sản phẩm chỉ nên xuất hiện 1 dòng trong đơn.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await createSellerOrder({
        shipping_name: form.shipping_name.trim(),
        shipping_phone: form.shipping_phone.trim(),
        shipping_address: form.shipping_address.trim(),
        payment_method: form.payment_method,
        status: form.status,
        shipping_fee: shippingFee,
        items: validItems,
      });
      toast({ title: `Đã tạo đơn hàng #${created.id}`, description: `Tổng tiền ${formatPrice(created.total)}` });
      await onCreated();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể tạo đơn hàng mới.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="mb-6 p-5 border-green-200 bg-white">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-bold">Tạo đơn hàng mới</h2>
          <p className="text-xs text-stone-500">Tạo đơn trực tiếp cho khách và tự động trừ tồn kho trong hệ thống.</p>
        </div>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>Đóng</Button>
      </div>

      {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {loadingProducts ? (
        <p className="text-sm text-stone-500">Đang tải sản phẩm của gian hàng…</p>
      ) : products.length === 0 ? (
        <p className="text-sm text-amber-700 bg-amber-50 p-3 rounded-lg">
          Gian hàng chưa có sản phẩm đang bán còn tồn kho để tạo đơn.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-stone-600">Tên người nhận *</label>
              <Input
                required
                value={form.shipping_name}
                onChange={(e) => setForm((f) => ({ ...f, shipping_name: e.target.value }))}
                placeholder="Nguyễn Văn A"
                className="mt-1"
                disabled={submitting}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-stone-600">Số điện thoại *</label>
              <Input
                required
                value={form.shipping_phone}
                onChange={(e) => setForm((f) => ({ ...f, shipping_phone: e.target.value }))}
                placeholder="0901234567"
                className="mt-1"
                disabled={submitting}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-stone-600">Địa chỉ giao hàng *</label>
              <Input
                required
                value={form.shipping_address}
                onChange={(e) => setForm((f) => ({ ...f, shipping_address: e.target.value }))}
                placeholder="Số nhà, đường, xã/phường, tỉnh/thành"
                className="mt-1"
                disabled={submitting}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-stone-600">Thanh toán</label>
              <select
                value={form.payment_method}
                onChange={(e) => setForm((f) => ({ ...f, payment_method: e.target.value as "cod" | "banking" }))}
                className="mt-1 w-full h-9 rounded-md border border-stone-200 bg-white px-3 text-sm"
                disabled={submitting}
              >
                <option value="cod">Thanh toán khi nhận hàng (COD)</option>
                <option value="banking">Chuyển khoản ngân hàng</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-stone-600">Trạng thái ban đầu</label>
              <select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as "confirmed" | "pending" }))}
                className="mt-1 w-full h-9 rounded-md border border-stone-200 bg-white px-3 text-sm"
                disabled={submitting}
              >
                <option value="confirmed">Đã xác nhận</option>
                <option value="pending">Chờ xác nhận</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-stone-600">Phí vận chuyển (₫)</label>
              <Input
                type="number"
                min={0}
                value={form.shipping_fee}
                onChange={(e) => setForm((f) => ({ ...f, shipping_fee: e.target.value }))}
                className="mt-1"
                disabled={submitting}
              />
            </div>
          </div>

          <div className="space-y-2 border-t pt-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Sản phẩm trong đơn</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={submitting || lines.length >= products.length}
                onClick={() => {
                  const unused = products.find((p) => !lines.some((l) => l.product_id === String(p.id)));
                  if (unused) setLines((prev) => [...prev, { product_id: String(unused.id), quantity: 1 }]);
                }}
              >
                <Plus className="size-3.5 mr-1" /> Thêm sản phẩm
              </Button>
            </div>

            {lines.map((line, index) => {
              const selected = productMap.get(line.product_id);
              const maxStock = selected ? Math.max(1, Number(selected.stock)) : 1;
              return (
                <div key={index} className="flex flex-wrap items-center gap-2 bg-stone-50 p-2.5 rounded-lg">
                  <select
                    value={line.product_id}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const prod = productMap.get(nextId);
                      const nextMax = prod ? Math.max(1, Number(prod.stock)) : 1;
                      setLines((prev) =>
                        prev.map((item, idx) =>
                          idx === index ? { product_id: nextId, quantity: Math.min(item.quantity, nextMax) } : item
                        )
                      );
                    }}
                    className="flex-1 min-w-48 h-9 rounded-md border border-stone-200 bg-white px-2.5 text-sm"
                    disabled={submitting}
                  >
                    {products.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.name} — {formatPrice(Number(p.price))} (Còn {p.stock} {p.unit})
                      </option>
                    ))}
                  </select>
                  <Input
                    type="number"
                    min={1}
                    max={maxStock}
                    value={line.quantity}
                    onChange={(e) => {
                      const raw = Math.floor(Number(e.target.value) || 1);
                      const clamped = Math.min(maxStock, Math.max(1, raw));
                      setLines((prev) =>
                        prev.map((item, idx) => (idx === index ? { ...item, quantity: clamped } : item))
                      );
                    }}
                    className="w-24 h-9 bg-white"
                    disabled={submitting}
                  />
                  <span className="text-sm font-semibold text-green-700 min-w-24 text-right">
                    {formatPrice((selected ? Number(selected.price) : 0) * line.quantity)}
                  </span>
                  {lines.length > 1 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-red-500 hover:text-red-700"
                      disabled={submitting}
                      onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== index))}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <div className="text-sm">
              <span className="text-stone-500">Tổng thanh toán: </span>
              <b className="text-lg text-green-700">{formatPrice(total)}</b>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Hủy</Button>
              <Button type="submit" className="bg-green-700 hover:bg-green-800" disabled={submitting}>
                {submitting ? "Đang tạo đơn…" : "Xác nhận tạo đơn"}
              </Button>
            </div>
          </div>
        </form>
      )}
    </Card>
  );
}
