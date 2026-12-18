"use client";
import { deferEffect } from "@/lib/defer-effect";
import { useEffect, useState } from "react";
import { ChevronRight, Heart, Minus, Play, Plus, Share2, ShoppingCart, Sprout, Star, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useCart } from "@/lib/cart-store";
import { useNav } from "@/lib/nav-store";
import { formatPrice, STANDARD_SHIPPING_FEE, FREE_SHIPPING_THRESHOLD } from "@/lib/agri-data";
import { ProductCard } from "@/components/agri/product-card";
import { BuyerSellerChatButton } from "@/components/agri/buyer-seller-chat";
import { BuyerHeader } from "@/components/agri/buyer-header";
import {
  getApiProduct, getApiProducts, getProductReviews, productPhotoEndpoint, productReviewImageEndpoint, resolveProductVideoUrl,
  getAuthToken, getBuyerSaved, setBuyerSaved, recordStoreVisit, type BuyerSaved, type ProductReview, type ApiProduct,
} from "@/lib/api-client";
import { mapApiProduct } from "@/lib/product-mapper";
import type { Product } from "@/lib/agri-data";

export function BuyerProductDetailPage() {
  const productId = useNav((s) => s.selectedProductId);
  const navigate = useNav((s) => s.navigate);
  const { toast } = useToast();
  const addItem = useCart((s) => s.addItem);
  const setCartOpen = useCart((s) => s.setOpen);
  const [qty, setQty] = useState(1);
  const [media, setMedia] = useState<number | "video">(1);
  const [videoError, setVideoError] = useState(false);
  const [variantId, setVariantId] = useState("");
  const [variants, setVariants] = useState<{ id: number; name: string; price: number; unit: string; stock: number; variant_label: string }[]>([]);
  const [saved, setSaved] = useState<BuyerSaved | null>(null);
  const [saving, setSaving] = useState(false);
  const cartItems = useCart(state => state.items);
  const [loadedProduct, setLoadedProduct] = useState<{ id: string; product: Product; row: ApiProduct } | null>(null);
  const [catalog, setCatalog] = useState<ApiProduct[]>([]);
  const [reviews, setReviews] = useState<{ items: ProductReview[]; error?: boolean } | null>(null);
  const [reviewFilter, setReviewFilter] = useState("all");
  const [reviewPage, setReviewPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => deferEffect(() => {
    if (!productId || !/^\d+$/.test(productId)) { setLoadError("Mã sản phẩm không hợp lệ."); setLoading(false); return; }
    let active = true;
    setLoading(true);
    setQty(1);
    setMedia(1);
    setReviews(null);
    setReviewFilter("all");
    setReviewPage(1);
    setVideoError(false);
    setVariantId("");
    getProductReviews(productId).then(items => { if (active) setReviews({ items }); })
      .catch(() => { if (active) setReviews({ items: [], error: true }); });
    getApiProduct(productId).then((row) => {
      if (!active) return;
      const product = mapApiProduct(row);
      setLoadedProduct({ id: productId, product, row });
      setVariants(row.variants ?? []);
      setLoadError("");
    }).catch((reason: unknown) => { if (active) setLoadError(reason instanceof Error ? reason.message : "Không tải được sản phẩm."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }), [productId]);

  useEffect(() => {
    let active = true;
    const row = loadedProduct?.row;
    if (!row) return () => { active = false; };
    const params = row.seller_id != null
      ? { sellerId: Number(row.seller_id), limit: 24, offset: 0 }
      : { category: row.category_slug || undefined, limit: 24, offset: 0 };
    getApiProducts(params).then(rows => { if (active) setCatalog(rows); }).catch(() => {});
    return () => { active = false; };
  }, [loadedProduct?.row?.id, loadedProduct?.row?.seller_id, loadedProduct?.row?.category_slug]);

  useEffect(() => {
    if (!getAuthToken()) return;
    let active = true;
    void getBuyerSaved().then(result => { if (active) setSaved(result); }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!loadedProduct?.product.sellerId || !loadedProduct.row?.id) return;
    void recordStoreVisit(Number(loadedProduct.product.sellerId), Number(loadedProduct.row.id)).catch(() => {});
  }, [loadedProduct?.product.sellerId, loadedProduct?.row?.id]);

  const product = loadedProduct?.id === productId ? loadedProduct.product : null;

  if (loading) return <div className="min-h-screen bg-stone-50"><BuyerHeader/><div className="mx-auto max-w-7xl px-4 py-12 text-sm text-stone-500">Đang tải thông tin sản phẩm…</div></div>;
  if (!product || loadError) return <div className="min-h-screen bg-stone-50"><BuyerHeader/><div className="mx-auto max-w-3xl px-4 py-12"><div role="alert" className="rounded-2xl border bg-white p-6 text-stone-700">{loadError || "Không tìm thấy sản phẩm đang bán."}<Button className="mt-4 block" variant="outline" onClick={() => navigate("buyer-products")}>Quay lại sản phẩm</Button></div></div></div>;

  const row = loadedProduct?.row;
  const videoUrl = resolveProductVideoUrl(row?.video_url);
  const showingVideo = media === "video" && !!videoUrl;
  const showPhotoPlaceholder = ({ currentTarget }: React.SyntheticEvent<HTMLImageElement>) => {
    currentTarget.onerror = null;
    currentTarget.src = "/product-placeholder.svg";
    currentTarget.classList.add("object-contain", "p-8");
  };
  const photos = Number(row?.photo_count) || 0;
  const photoUrl = (position: number) => photos && row
    ? productPhotoEndpoint(row.variant_parent_id ?? row.id, position)
    : product.image;
  const otherProducts = catalog.filter(item => String(item.id) !== product.id);
  const shopProducts = product.sellerId ? otherProducts.filter(item => item.seller_id === product.sellerId).slice(0, 6).map(mapApiProduct) : [];
  const categoryProducts = otherProducts.filter(item => row?.category_id && item.category_id === row.category_id);
  const relatedProducts = (categoryProducts.length ? categoryProducts : otherProducts).slice(0, 8).map(mapApiProduct);
  const reviewItems = reviews?.items ?? [];
  const reviewFilters = [
    { id: "all", label: "Tất cả", count: reviewItems.length },
    ...[5, 4, 3, 2, 1].map(star => ({ id: String(star), label: `${star} sao`, count: reviewItems.filter(review => Number(review.rating) === star).length })),
    { id: "comment", label: "Có nhận xét", count: reviewItems.filter(review => review.comment?.trim()).length },
    { id: "photo", label: "Có ảnh", count: reviewItems.filter(review => review.has_image).length },
  ];
  const filteredReviews = reviewItems.filter(review => {
    if (reviewFilter === "all") return true;
    if (reviewFilter === "photo") return !!review.has_image;
    if (reviewFilter === "comment") return !!review.comment?.trim();
    return Number(review.rating) === Number(reviewFilter);
  });
  const reviewPages = Math.ceil(filteredReviews.length / 5);
  const variant = variants.find(option => String(option.id) === variantId);
  const selected = variant ? { ...product, id: String(variant.id), name: variant.name, price: Number(variant.price),
    stock: Number(variant.stock), unit: variant.unit, oldPrice: undefined } : product;
  const alreadyInCart = cartItems.find(item => item.product.id === selected.id)?.quantity ?? 0;
  const remaining = Math.max(0, Number(selected.stock) - alreadyInCart);
  const quantity = Math.min(qty, remaining);

  const handleAdd = () => {
    if (!quantity) return;
    addItem(selected, quantity);
    toast({ title: "Đã thêm vào giỏ hàng", description: `${selected.name} × ${quantity}` });
  };

  const handleBuyNow = () => {
    if (!quantity) return;
    setCartOpen(false);
    addItem(selected, quantity, false);
    navigate("buyer-checkout");
  };

  const toggleSaved = async (kind: "products" | "shops", id: number, exists: boolean) => {
    setSaving(true);
    try {
      await setBuyerSaved(kind, id, !exists);
      setSaved(await getBuyerSaved());
    } catch (reason) {
      toast({ title: "Chưa cập nhật được mục Đã lưu", description: reason instanceof Error ? reason.message : "Hãy thử lại.", variant: "destructive" });
    } finally { setSaving(false); }
  };
  const liked = saved?.products.includes(Number(product.id)) ?? false;
  const following = saved?.shops.some(shop => shop.id === Number(product.sellerId)) ?? false;

  const handleShare = async () => {
    const shareUrl = new URL("/", window.location.origin);
    shareUrl.searchParams.set("product", product.id);
    const url = shareUrl.href;
    try {
      if (navigator.share) await navigator.share({ title: product.name, text: `Xem ${product.name} trên AgriSmart`, url });
      else { await navigator.clipboard.writeText(url); toast({ title: "Đã sao chép liên kết sản phẩm" }); }
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") toast({ title: "Không thể chia sẻ liên kết", description: error.message, variant: "destructive" });
    }
  };

  const specs = [
    ["Danh mục", product.categoryLabel], ["Nơi thu hoạch", row?.origin],
    ["Vùng sản xuất", row?.region], ["Ngày thu hoạch", product.harvestDate],
    ["Điều kiện bảo quản", product.storageCondition], ["Mã truy xuất", product.batchId],
    ["Chứng nhận do người bán khai báo", product.certLabel],
  ];

  return (
    <div className="min-h-screen bg-stone-100 pb-16 text-stone-900">
      <BuyerHeader />
      <main className="mx-auto max-w-7xl space-y-5 px-3 pb-8 pt-4 sm:px-5">
        <nav aria-label="Đường dẫn" className="flex flex-wrap items-center gap-2 text-sm text-stone-600">
          <button onClick={() => navigate("buyer-home")} className="text-green-800 hover:underline">Trang chủ</button>
          <ChevronRight className="size-3" />
          <button className="text-green-800 hover:underline" onClick={() => navigate("buyer-products", { category: row?.category_slug ?? undefined })}>{product.categoryLabel}</button>
          <ChevronRight className="size-3" />
          <span className="font-medium">{product.name}</span>
        </nav>

        <section className="grid gap-5 rounded-xl border border-stone-200 bg-white p-4 sm:p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-8">
          <div className="min-w-0 space-y-3">
            <div className="aspect-square overflow-hidden rounded-lg bg-stone-50">
              {showingVideo && videoUrl ? (
                videoError ? <p role="alert" className="grid h-full place-items-center bg-stone-900 p-6 text-center text-white">Không phát được video. Hãy chọn ảnh hoặc thử mở lại video.</p>
                  : <video src={videoUrl} poster={photoUrl(1)} controls playsInline preload="metadata" aria-label={`Video ${product.name}`}
                      className="h-full w-full bg-black object-contain" onError={() => setVideoError(true)} />
              ) : <img src={photoUrl(typeof media === "number" ? media : 1)} alt={product.name} className="h-full w-full object-contain" onError={showPhotoPlaceholder} />}
            </div>
            {(photos > 1 || videoUrl) && <div className="flex gap-2 overflow-x-auto p-0.5" aria-label="Ảnh và video sản phẩm">
              {Array.from({ length: Math.max(1, photos) }, (_, index) => index + 1).map(position => (
                <button key={position} type="button" aria-label={`Xem ảnh ${position}`} aria-pressed={media === position} onClick={() => setMedia(position)}
                  className="size-16 shrink-0 overflow-hidden rounded-md border border-stone-200 bg-stone-50 aria-pressed:border-green-700 aria-pressed:ring-1 aria-pressed:ring-green-700">
                  <img src={photoUrl(position)} alt="" loading="lazy" className="h-full w-full object-cover" onError={showPhotoPlaceholder} />
                </button>
              ))}
              {videoUrl && <button type="button" aria-pressed={showingVideo} onClick={() => { setVideoError(false); setMedia("video"); }}
                className="grid size-16 shrink-0 place-content-center justify-items-center gap-1 rounded-md border border-stone-200 bg-green-50 text-xs font-semibold text-green-800 aria-pressed:border-green-700 aria-pressed:ring-1 aria-pressed:ring-green-700"><Play className="size-4" />Video</button>}
            </div>}
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" size="sm" onClick={() => void handleShare()}><Share2 className="size-4" />Chia sẻ</Button>
              {saved && <Button variant="ghost" size="sm" disabled={saving} aria-pressed={liked}
                onClick={() => void toggleSaved("products", Number(product.id), liked)}><Heart className={liked ? "size-4 fill-green-700 text-green-700" : "size-4"} />{liked ? "Đã lưu" : "Lưu yêu thích"}</Button>}
            </div>
          </div>

          <div className="space-y-5">
            <div>
              <span className="inline-flex items-center gap-1 rounded-md bg-green-50 px-2 py-1 text-xs font-semibold text-green-800"><Sprout className="size-3.5" />{product.categoryLabel}</span>
              <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{product.name}</h1>
              <a href="#danh-gia" className="mt-3 inline-flex items-center gap-2 text-sm text-green-800 hover:underline">
                <Star className="size-4 fill-amber-400 text-amber-500" />
                {product.reviews > 0 ? `${product.rating.toFixed(1)} · ${product.reviews} đánh giá` : "Chưa có đánh giá"}
              </a>
            </div>

            <div className="flex flex-wrap items-baseline gap-3 rounded-lg bg-green-50 px-4 py-4">
              <strong className="text-3xl tracking-tight text-green-800">{formatPrice(selected.price)}</strong>
              <span className="text-sm text-stone-600">/ {selected.unit}</span>
              {selected.oldPrice && <del className="text-sm text-stone-500">{formatPrice(selected.oldPrice)}</del>}
            </div>

            <div className="grid gap-2 border-b border-stone-100 pb-4 text-sm sm:grid-cols-[7rem_1fr]">
              <span className="text-stone-500">Vận chuyển</span>
              <div><p className="flex items-center gap-2 font-medium text-green-800"><Truck className="size-4" />{formatPrice(STANDARD_SHIPPING_FEE)} phí giao tiêu chuẩn</p>
                <p className="mt-1 text-stone-600">Miễn phí giao hàng cho đơn từ {formatPrice(FREE_SHIPPING_THRESHOLD)}.</p></div>
            </div>

            {!!variants.length && <div className="grid items-start gap-2 sm:grid-cols-[7rem_1fr]">
              <span className="text-sm text-stone-500">Quy cách</span>
              <div className="flex flex-wrap gap-2">
                {[{ id: "", label: product.unit, stock: product.stock }, ...variants.map(option => ({ id: String(option.id), label: option.variant_label, stock: option.stock }))].map(option => (
                  <Button key={option.id} size="sm" variant={variantId === option.id ? "default" : "outline"} aria-pressed={variantId === option.id}
                    onClick={() => { setVariantId(option.id); setQty(1); }}>{option.label}{option.stock > 0 ? "" : " · Hết hàng"}</Button>
                ))}
              </div>
            </div>}
            <div className="grid items-center gap-2 sm:grid-cols-[7rem_1fr]">
              <span className="text-sm text-stone-500">Số lượng</span>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center overflow-hidden rounded-md border border-stone-200">
                  <button aria-label="Giảm số lượng" disabled={quantity <= 1} onClick={() => setQty(quantity - 1)} className="grid size-9 place-items-center hover:bg-stone-100 disabled:opacity-40"><Minus className="size-4" /></button>
                  <span className="w-10 border-x border-stone-200 text-center text-sm font-semibold">{quantity}</span>
                  <button aria-label="Tăng số lượng" disabled={quantity >= remaining} onClick={() => setQty(quantity + 1)} className="grid size-9 place-items-center hover:bg-stone-100 disabled:opacity-40"><Plus className="size-4" /></button>
                </div>
                <span className="text-sm text-stone-600">{selected.stock > 0 ? `Còn ${selected.stock} ${selected.unit}` : "Hết hàng"}</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button size="lg" variant="outline" disabled={!quantity} onClick={handleAdd} className="border-green-700 text-green-800 hover:bg-green-50"><ShoppingCart className="size-4" />Thêm vào giỏ</Button>
              <Button size="lg" disabled={!quantity} onClick={handleBuyNow} className="bg-green-800 text-white hover:bg-green-900">Mua ngay</Button>
            </div>
          </div>
        </section>

        <section aria-label="Gian hàng" className="flex flex-wrap items-center gap-3 rounded-xl border border-stone-200 bg-white px-5 py-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-green-100 text-green-800"><Store className="size-6" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-stone-500">Gian hàng</p>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold">{product.seller}</h2>
              {row?.food_safety_status === "verified" && (
                <span className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2.5 py-0.5 text-xs font-semibold text-green-700">
                  Chứng chỉ ATTP: Đã xác minh
                </span>
              )}
              {row?.food_safety_status === "pending" && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  Chứng chỉ ATTP: Chờ duyệt
                </span>
              )}
              {row?.food_safety_status === "rejected" && (
                <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                  Chứng chỉ ATTP: Bị từ chối
                </span>
              )}
              {row?.product_food_safety_status === "verified" && (
                <span className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2.5 py-0.5 text-xs font-semibold text-green-700">
                  Minh chứng ATTP sản phẩm: Đã xác minh
                </span>
              )}
              {row?.product_food_safety_status === "pending" && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  Minh chứng ATTP sản phẩm: Đang xem xét
                </span>
              )}
            </div>
          </div>
          {!!product.sellerId && (
            <a href={`/gian-hang/${product.sellerId}`} className="rounded-md border border-green-200 px-3 py-2 text-sm font-medium text-green-800 hover:bg-green-50">
              Xem gian hàng
            </a>
          )}
          {!!product.sellerId && <BuyerSellerChatButton size="sm" variant="outline" productId={Number(product.id)}
            sellerId={Number(product.sellerId)}>Chat với người bán</BuyerSellerChatButton>}
          {!!shopProducts.length && <a href="#san-pham-gian-hang" className="text-sm font-semibold text-green-800 hover:underline">Xem sản phẩm của gian hàng</a>}
          {saved && !!product.sellerId && <Button variant="outline" size="sm" disabled={saving} aria-pressed={following} onClick={() => void toggleSaved("shops", Number(product.sellerId), following)}>{following ? "Đang theo dõi" : "Theo dõi gian hàng"}</Button>}
        </section>

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="min-w-0 space-y-5">
            <section className="rounded-xl border border-stone-200 bg-white p-4 sm:p-6">
              <h2 className="rounded-md bg-stone-100 px-4 py-3 text-base font-bold">Chi tiết sản phẩm</h2>
              <dl className="divide-y divide-stone-100 py-3 text-sm">
                {specs.map(([label, value]) => <div key={label} className="grid gap-1 px-3 py-3 sm:grid-cols-[12rem_1fr]"><dt className="text-stone-500">{label}</dt><dd className="break-words">{value || "Chưa cập nhật"}</dd></div>)}
              </dl>
              <h2 className="rounded-md bg-stone-100 px-4 py-3 text-base font-bold">Mô tả sản phẩm</h2>
              <p className="whitespace-pre-wrap break-words px-3 py-4 text-sm leading-7 text-stone-700">{product.desc}</p>
            </section>

            <section id="danh-gia" className="scroll-mt-24 rounded-xl border border-stone-200 bg-white p-4 sm:p-6">
              <h2 className="mb-4 text-lg font-bold">Đánh giá sản phẩm</h2>
              {reviews === null ? <p className="text-sm text-stone-500">Đang tải đánh giá…</p>
                : reviews.error ? <p role="alert" className="text-sm text-stone-600">Chưa tải được đánh giá.</p>
                : !reviewItems.length ? <p className="text-sm text-stone-600">Sản phẩm chưa có đánh giá.</p> : <>
                  <div className="flex flex-wrap items-center gap-4 rounded-lg bg-green-50 p-4">
                    <div className="shrink-0 text-green-900"><strong className="text-2xl">{product.rating.toFixed(1)}</strong><span className="text-sm"> / 5</span></div>
                    <div className="flex flex-wrap gap-2">{reviewFilters.map(filter => (
                      <Button key={filter.id} size="sm" variant={reviewFilter === filter.id ? "default" : "outline"} aria-pressed={reviewFilter === filter.id}
                        onClick={() => { setReviewFilter(filter.id); setReviewPage(1); }}>{filter.label} ({filter.count})</Button>
                    ))}</div>
                  </div>
                  {!filteredReviews.length && <p className="py-5 text-sm text-stone-500">Không có đánh giá phù hợp.</p>}
                  <ul className="divide-y divide-stone-100">
                    {filteredReviews.slice((reviewPage - 1) * 5, reviewPage * 5).map(review => (
                      <li key={review.id} className="space-y-2 py-4 text-sm">
                        <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="flex flex-wrap items-center gap-2"><strong>{review.customer_name}</strong>{!!review.verified_purchase && <span className="rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-800">Đã mua và nhận hàng</span>}</span><time dateTime={review.created_at} className="text-xs text-stone-500">{new Date(review.created_at).toLocaleDateString("vi-VN")}</time></div>
                        <span className="flex gap-0.5" aria-label={`${review.rating} trên 5 sao`}>{[1, 2, 3, 4, 5].map(star => <Star key={star} aria-hidden className={star <= review.rating ? "size-4 fill-amber-400 text-amber-500" : "size-4 text-stone-300"} />)}</span>
                        {!!review.comment && <p className="whitespace-pre-wrap break-words text-stone-700">{review.comment}</p>}
                        {!!review.has_image && <a href={productReviewImageEndpoint(product.id, review.id)} target="_blank" rel="noreferrer"><img src={productReviewImageEndpoint(product.id, review.id)} alt="Ảnh từ đánh giá" loading="lazy" className="mt-2 size-20 rounded-md object-cover" /></a>}
                      </li>
                    ))}
                  </ul>
                  {reviewPages > 1 && <div className="flex items-center justify-center gap-3 text-sm">
                    <Button size="sm" variant="outline" disabled={reviewPage === 1} onClick={() => setReviewPage(page => page - 1)}>Trước</Button>
                    <span aria-live="polite">{reviewPage} / {reviewPages}</span>
                    <Button size="sm" variant="outline" disabled={reviewPage === reviewPages} onClick={() => setReviewPage(page => page + 1)}>Sau</Button>
                  </div>}
                </>}
            </section>
          </div>

          {!!relatedProducts.length && <aside className="rounded-xl border border-stone-200 bg-white p-4">
            <h2 className="mb-3 font-bold">{categoryProducts.length ? "Nông sản cùng loại" : "Nông sản đang bán"}</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-1">
              {relatedProducts.slice(0, 4).map(item => (
                <button key={item.id} onClick={() => navigate("buyer-product-detail", { productId: item.id })} className="flex min-w-0 flex-col gap-2 rounded-md p-2 text-left text-sm hover:bg-green-50 lg:flex-row">
                  <img src={item.image} alt="" loading="lazy" className="aspect-square w-full rounded-md bg-stone-50 object-cover lg:size-16 lg:shrink-0" />
                  <span className="min-w-0"><span className="line-clamp-2">{item.name}</span><strong className="mt-1 block text-green-800">{formatPrice(item.price)}</strong></span>
                </button>
              ))}
            </div>
          </aside>}
        </div>

        {!!shopProducts.length && <section id="san-pham-gian-hang" className="scroll-mt-24">
          <h2 className="mb-3 text-lg font-bold">Sản phẩm khác của gian hàng</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{shopProducts.map(item => <ProductCard key={item.id} product={item} />)}</div>
        </section>}
        {!!relatedProducts.length && <section>
          <h2 className="mb-3 text-lg font-bold">Có thể bạn quan tâm</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{relatedProducts.map(item => <ProductCard key={item.id} product={item} />)}</div>
        </section>}
      </main>
    </div>
  );
}
