"use client";
import { useEffect, useState } from "react";
import {
  Plus,
  Brain,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Image as ImageIcon,
  Trash2,
  Upload,
  Video,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SellerLayout } from "@/components/agri/seller-layout";
import { useToast } from "@/hooks/use-toast";
import { useNav } from "@/lib/nav-store";
import { analyzeProductWithAi, createProduct, getApiCategories, uploadSellerProductVideo, type ApiCategory } from "@/lib/api-client";

type ProductAnalysis = { engine: string; suggested_category: string; warnings: string[]; disclaimer: string };
type UploadedPhoto = { id: string; name: string; dataUrl: string };
type UploadedVideo = { name: string; size: number; dataUrl: string };

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
const MAX_VIDEO_BYTES = 15 * 1024 * 1024;

function fileToJpegDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      reject(new Error(`"${file.name}" không hợp lệ. Chỉ chấp nhận JPG, PNG hoặc WebP.`));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      reject(new Error(`Ảnh "${file.name}" vượt quá 5 MB.`));
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Trình duyệt không hỗ trợ xử lý ảnh."));
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Không đọc được ảnh "${file.name}".`));
    };
    img.src = objectUrl;
  });
}

function readVideoAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_VIDEO_TYPES.includes(file.type)) {
      reject(new Error("Định dạng video không hợp lệ. Chỉ chấp nhận MP4, WebM hoặc MOV."));
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      reject(new Error("Dung lượng video tối đa là 15 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Không đọc được tệp video."));
    };
    reader.onerror = () => reject(new Error("Không đọc được tệp video."));
    reader.readAsDataURL(file);
  });
}

export function SellerAddProductPage() {
  const { toast } = useToast();
  const navigate = useNav((s) => s.navigate);
  const [form, setForm] = useState({
    name: "",
    category: "",
    image: "",
    video: "",
    desc: "",
    origin: "",
    region: "",
    harvestDate: "",
    quantity: "",
    unit: "",
    price: "",
    batchId: "",
    quality: "",
    storage: "",
  });
  const [categories, setCategories] = useState<ApiCategory[]>([]);
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [videoFile, setVideoFile] = useState<UploadedVideo | null>(null);
  const [mediaError, setMediaError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<ProductAnalysis | null>(null);

  useEffect(() => { getApiCategories().then(setCategories).catch(() => setCategories([])); }, []);

  const handleAddPhotos = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setMediaError("");
    const remaining = 4 - photos.length;
    if (remaining <= 0) {
      setMediaError("Mỗi sản phẩm tối đa 4 hình ảnh.");
      return;
    }
    const picked = Array.from(files).slice(0, remaining);
    if (files.length > remaining) {
      setMediaError(`Chỉ thêm được tối đa ${remaining} ảnh nữa (giới hạn 4 ảnh/sản phẩm).`);
    }
    try {
      const converted = await Promise.all(
        picked.map(async (file) => ({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          dataUrl: await fileToJpegDataUrl(file),
        })),
      );
      setPhotos((prev) => [...prev, ...converted].slice(0, 4));
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : "Không tải được hình ảnh.");
    }
  };

  const handleReplacePhoto = async (photoId: string, file: File | undefined) => {
    if (!file) return;
    setMediaError("");
    try {
      const dataUrl = await fileToJpegDataUrl(file);
      setPhotos((prev) => prev.map((item) => (item.id === photoId ? { ...item, name: file.name, dataUrl } : item)));
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : "Không thay thế được hình ảnh.");
    }
  };

  const handleSelectVideo = async (file: File | undefined) => {
    if (!file) return;
    setMediaError("");
    try {
      const dataUrl = await readVideoAsDataUrl(file);
      setVideoFile({ name: file.name, size: file.size, dataUrl });
      setForm((prev) => ({ ...prev, video: "" }));
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : "Không tải được video.");
    }
  };

  const analyzeProduct = async () => {
    setIsAnalyzing(true);
    try {
      const result = await analyzeProductWithAi({
        name: form.name, category: "", description: form.desc, origin: form.origin,
        certification: form.quality, harvest_date: form.harvestDate,
        stock: form.quantity ? Number(form.quantity) : 0, storage_condition: form.storage, image_url: form.image,
      });
      setAnalysis(result);
    } catch (error) {
      toast({ title: "Trợ lý sản phẩm chưa phản hồi", description: error instanceof Error ? error.message : "Vui lòng thử lại.", variant: "destructive" });
    } finally { setIsAnalyzing(false); }
  };

  const applySuggestedCategory = () => {
    if (!analysis) return;
    const category = analysis.suggested_category === "Trái cây" ? "traicay"
      : analysis.suggested_category === "Rau củ" ? "raucu" : "nongsan";
    setForm((previous) => ({ ...previous, category }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (photos.length < 2) {
      setMediaError("Vui lòng tải lên tối thiểu 2 hình ảnh sản phẩm (tối đa 4 ảnh) trước khi đăng.");
      toast({ title: "Thiếu hình ảnh sản phẩm", description: "Cần tối thiểu 2 hình ảnh để đăng sản phẩm.", variant: "destructive" });
      return;
    }
    const categorySlug = form.category === "traicay" ? "trai-cay" : form.category === "raucu" ? "rau-cu" : "nong-san-khac";
    const categoryId = categories.find((category) => category.slug === categorySlug)?.id;
    if (!categoryId) { toast({ title: "Không tải được danh mục", description: "Kiểm tra API danh mục rồi thử lại.", variant: "destructive" }); return; }
    setIsSaving(true);
    try {
      const created = await createProduct({
        category_id: categoryId, name: form.name.trim(), description: form.desc.trim(),
        price: Number(form.price), unit: form.unit, stock: Number(form.quantity), origin: form.origin.trim(),
        image_url: form.image.trim(), video_url: videoFile ? null : (form.video.trim() || null),
        photos: photos.map((p) => p.dataUrl),
        traceability_code: form.batchId.trim(), certification: form.quality.trim() || null,
        region: form.region.trim(), harvest_date: form.harvestDate, storage_condition: form.storage.trim(),
      });
      if (videoFile) {
        await uploadSellerProductVideo(created.id, videoFile.dataUrl);
      }
      toast({ title: "Đã lưu sản phẩm", description: "Sản phẩm cùng thư viện ảnh/video đã được lưu." });
      navigate("seller-products");
    } catch (error) {
      toast({ title: "Không thể lưu sản phẩm", description: error instanceof Error ? error.message : "Vui lòng thử lại.", variant: "destructive" });
    } finally { setIsSaving(false); }
  };

  return (
    <SellerLayout>
      <div className="max-w-5xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold mb-1">Đăng bán nông sản</h1>
          <p className="text-sm text-stone-500">
            Nhờ trợ lý rà soát thông tin và gợi ý danh mục trước khi gửi sản phẩm.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            {/* Thông tin cơ bản */}
            <Card className="p-5">
              <h2 className="font-bold text-lg mb-4">Thông tin sản phẩm</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <Label className="text-xs">Tên sản phẩm *</Label>
                  <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Sầu Riêng Ri6 Đắk Lắk" className="h-10 mt-1" required />
                </div>
                <div>
                  <Label className="text-xs">Loại nông sản *</Label>
                  <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v })}>
                    <SelectTrigger className="h-10 mt-1"><SelectValue placeholder="Chọn loại" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="traicay">Trái cây</SelectItem>
                      <SelectItem value="raucu">Rau củ</SelectItem>
                      <SelectItem value="nongsan">Nông sản khác</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Nguồn gốc</Label>
                  <Input value={form.origin} onChange={(e) => setForm({ ...form, origin: e.target.value })} placeholder="Krông Pắc, Đắk Lắk" className="h-10 mt-1" />
                </div>
                <div>
                  <Label className="text-xs">Khu vực trồng</Label>
                  <Input value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} placeholder="Tây Nguyên" className="h-10 mt-1" />
                </div>
                <div>
                  <Label className="text-xs">Ngày thu hoạch *</Label>
                  <Input type="date" value={form.harvestDate} onChange={(e) => setForm({ ...form, harvestDate: e.target.value })} className="h-10 mt-1" required />
                </div>
                <div>
                  <Label className="text-xs">Số lượng *</Label>
                  <Input type="number" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} placeholder="320" className="h-10 mt-1" required />
                </div>
                <div>
                  <Label className="text-xs">Đơn vị *</Label>
                  <Select onValueChange={(v) => setForm({ ...form, unit: v })}>
                    <SelectTrigger className="h-10 mt-1"><SelectValue placeholder="kg" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="kg">kg</SelectItem>
                      <SelectItem value="túi 500g">Túi 500g</SelectItem>
                      <SelectItem value="túi 5kg">Túi 5kg</SelectItem>
                      <SelectItem value="lít">lít</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Giá bán (VND) *</Label>
                  <Input type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="145000" className="h-10 mt-1" required />
                </div>
                <div>
                  <Label className="text-xs">Mã sản phẩm</Label>
                  <Input
                    value="Tự động sinh (AGRI-XXXXXX)"
                    readOnly
                    disabled
                    className="h-10 mt-1 bg-stone-100 text-stone-500 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-xs">Mô tả sản phẩm</Label>
                  <Textarea value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} placeholder="Mô tả chi tiết về sản phẩm..." className="min-h-[80px] mt-1" />
                </div>
                <div>
                  <Label className="text-xs">Thông tin chất lượng</Label>
                  <Input value={form.quality} onChange={(e) => setForm({ ...form, quality: e.target.value })} placeholder="OCOP 5 SAO, độ đường 32°Bx" className="h-10 mt-1" />
                </div>
                <div>
                  <Label className="text-xs">Phương thức bảo quản</Label>
                  <Input value={form.storage} onChange={(e) => setForm({ ...form, storage: e.target.value })} placeholder="Nhiệt độ phòng, tránh ánh nắng" className="h-10 mt-1" />
                </div>
              </div>
            </Card>

            {/* Hình ảnh + Video + AI */}
            <Card className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h2 className="font-bold text-lg">Hình ảnh & Video sản phẩm</h2>
                <Badge className={photos.length >= 2 ? "bg-green-100 text-green-700 border-green-200" : "bg-amber-100 text-amber-800 border-amber-200"}>
                  {photos.length}/4 ảnh (tối thiểu 2)
                </Badge>
              </div>
              <p className="text-xs text-stone-500 mb-4">
                Tải lên từ 2 đến 4 hình ảnh (JPG, PNG, WebP, tối đa 5 MB/ảnh) và tùy chọn tải lên video giới thiệu (MP4, WebM, MOV, tối đa 15 MB).
              </p>

              {mediaError && (
                <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-xs font-medium text-red-700">
                  {mediaError}
                </p>
              )}

              <div className="space-y-4 mb-5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {photos.map((photo, index) => (
                    <div key={photo.id} className="group relative rounded-xl border border-stone-200 bg-stone-50 overflow-hidden">
                      <div className="aspect-square">
                        <img src={photo.dataUrl} alt={`Ảnh ${index + 1}`} className="h-full w-full object-cover" />
                      </div>
                      <span className="absolute top-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        {index === 0 ? "Ảnh bìa" : `Ảnh ${index + 1}`}
                      </span>
                      <div className="flex items-center justify-between gap-1 border-t bg-white px-2 py-1.5">
                        <label className="cursor-pointer text-[11px] font-medium text-green-700 hover:underline flex items-center gap-1">
                          <RefreshCw className="size-3" /> Thay
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                            className="hidden"
                            onChange={(e) => { void handleReplacePhoto(photo.id, e.target.files?.[0]); e.target.value = ""; }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setPhotos((prev) => prev.filter((item) => item.id !== photo.id))}
                          className="text-[11px] font-medium text-red-600 hover:underline flex items-center gap-0.5"
                          aria-label={`Xóa ảnh ${index + 1}`}
                        >
                          <Trash2 className="size-3" /> Xóa
                        </button>
                      </div>
                    </div>
                  ))}

                  {photos.length < 4 && (
                    <label className="aspect-square cursor-pointer rounded-xl border-2 border-dashed border-stone-300 bg-stone-50 hover:border-green-500 hover:bg-green-50/40 transition flex flex-col items-center justify-center p-3 text-center">
                      <Upload className="size-6 text-green-700 mb-1.5" />
                      <span className="text-xs font-semibold text-stone-700">Thêm ảnh</span>
                      <span className="text-[11px] text-stone-400 mt-0.5">Chọn 1 hoặc nhiều ảnh</span>
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                        className="hidden"
                        onChange={(e) => { void handleAddPhotos(e.target.files); e.target.value = ""; }}
                      />
                    </label>
                  )}
                </div>

                {photos.length < 2 && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Cần thêm ít nhất <b>{2 - photos.length}</b> hình ảnh nữa để có thể đăng sản phẩm.
                  </p>
                )}

                <div className="border-t pt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-sm font-semibold flex items-center gap-1.5">
                      <Video className="size-4 text-green-700" /> Video giới thiệu sản phẩm (không bắt buộc)
                    </Label>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50">
                        <Upload className="size-3.5" />
                        {videoFile ? "Thay thế video" : "Tải video từ máy"}
                        <input
                          type="file"
                          accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                          className="hidden"
                          onChange={(e) => { void handleSelectVideo(e.target.files?.[0]); e.target.value = ""; }}
                        />
                      </label>
                      {videoFile && (
                        <Button type="button" size="sm" variant="ghost" className="text-red-600 h-8" onClick={() => setVideoFile(null)}>
                          <Trash2 className="size-3.5 mr-1" /> Xóa video
                        </Button>
                      )}
                    </div>
                  </div>

                  {videoFile ? (
                    <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 space-y-2">
                      <video src={videoFile.dataUrl} controls playsInline className="w-full max-h-64 rounded-lg bg-black" />
                      <div className="text-xs text-stone-500">
                        {videoFile.name} ({(videoFile.size / (1024 * 1024)).toFixed(2)} MB)
                      </div>
                    </div>
                  ) : (
                    <div>
                      <Input
                        id="product-video"
                        value={form.video}
                        onChange={(e) => setForm({ ...form, video: e.target.value })}
                        placeholder="Hoặc dán liên kết HTTPS trực tiếp đến tệp MP4"
                        type="url"
                        maxLength={2000}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* AI Analysis Box - đặc biệt */}
              <div className="bg-gradient-to-br from-purple-50 to-purple-100 border border-purple-200 rounded-2xl p-4">
                <div className="flex items-center gap-2 mb-3">
                  <div className="size-10 rounded-xl bg-purple-600 flex items-center justify-center">
                    <Brain className="size-5 text-white" />
                  </div>
                  <div>
                    <div className="font-bold text-sm text-purple-700">Trợ lý thông tin sản phẩm</div>
                    <div className="text-xs text-stone-600">Gợi ý danh mục và rà soát thông tin còn thiếu</div>
                  </div>
                </div>
                <Button type="button" size="sm" variant="outline" disabled={isAnalyzing} onClick={() => void analyzeProduct()}>
                  <Sparkles className="mr-2 size-4"/>{isAnalyzing ? "Đang rà soát…" : "Rà soát & gợi ý danh mục"}
                </Button>
                {analysis && <div className="mt-3 space-y-2 rounded-xl bg-white/80 p-3 text-xs text-stone-700">
                  <div className="flex flex-wrap items-center gap-2"><span>Danh mục gợi ý: <b>{analysis.suggested_category}</b></span><Button type="button" size="sm" variant="ghost" className="h-7" onClick={applySuggestedCategory}>Dùng danh mục</Button></div>
                  {analysis.warnings.length ? <ul className="list-disc space-y-1 pl-4">{analysis.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul> : <p>Thông tin cơ bản đã đầy đủ để chuyển sang bước kiểm duyệt.</p>}
                  <p className="text-[11px] text-stone-500">{analysis.engine.startsWith("gemini:") ? "Được Gemini rà soát" : "Kiểm tra dự phòng theo quy tắc"}. {analysis.disclaimer}</p>
                </div>}
              </div>
            </Card>

            <div className="flex gap-2">
              <Button type="submit" disabled={isSaving || photos.length < 2} size="lg" className="flex-1 h-12 bg-green-600 hover:bg-green-700 shadow-lg shadow-green-600/30 disabled:opacity-50">
                <Plus className="size-5 mr-2" /> {isSaving ? "Đang lưu…" : "Lưu sản phẩm"}
              </Button>
              <Button type="button" variant="outline" size="lg" className="h-12 px-6" onClick={() => navigate("seller-products")}>
                Hủy
              </Button>
            </div>
          </div>

          {/* Sidebar info */}
          <div className="lg:col-span-1">
            <Card className="p-5 sticky top-32">
              <h3 className="font-bold mb-3 flex items-center gap-2">
                <Sparkles className="size-4 text-purple-600" /> Quy trình sau khi gửi
              </h3>
              <ol className="space-y-3 text-sm">
                {[
                  { t: "1. Lưu sản phẩm", d: "Thông tin được lưu vào gian hàng của bạn" },
                  { t: "2. Kiểm tra nội dung", d: "Bạn tự rà soát thông tin và chứng nhận trước khi đăng" },
                  { t: "3. Hiển thị", d: "Sản phẩm được mở bán ngay sau khi lưu" },
                  { t: "4. Cập nhật", d: "Bạn có thể chỉnh sửa hoặc ẩn sản phẩm trong danh sách sản phẩm" },
                ].map((s, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <CheckCircle2 className="size-4 text-green-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-xs">{s.t}</div>
                      <div className="text-xs text-stone-500">{s.d}</div>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="mt-4 pt-4 border-t border-stone-100 bg-amber-50 rounded-xl p-3 text-xs text-stone-700">
                <AlertTriangle className="size-4 text-amber-600 inline mr-1" />
                Nền tảng chưa kiểm định độc lập nguồn gốc hoặc chứng nhận; người bán chịu trách nhiệm với thông tin đã khai báo.
              </div>
            </Card>
          </div>
        </form>
      </div>
    </SellerLayout>
  );
}
