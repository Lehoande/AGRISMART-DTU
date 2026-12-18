"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, MapPin, Search, ShieldCheck, ShoppingBasket, Sprout, Star, Store } from "lucide-react";
import { BuyerSellerChatButton } from "@/components/agri/buyer-seller-chat";
import { useToast } from "@/hooks/use-toast";
import { formatPrice, type Product } from "@/lib/agri-data";
import { getApiProducts, getBuyerSaved, getPublicStore, getPublicStorePromotions, recordStoreVisit, setBuyerSaved, type PublicStorePromotion } from "@/lib/api-client";
import { useCart } from "@/lib/cart-store";
import { mapApiProduct } from "@/lib/product-mapper";

type ShopData = {
  store: Awaited<ReturnType<typeof getPublicStore>>;
  products: Product[];
  promotions: PublicStorePromotion[];
};

const pageSize = 20;

function searchKey(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/đ/g, "d");
}

function ShopProduct({ product }: { product: Product }) {
  const addItem = useCart(state => state.addItem);
  const { toast } = useToast();
  return (
    <article className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card hover:border-green-600">
      <Link href={`/?product=${encodeURIComponent(product.id)}`} className="flex flex-1 flex-col">
        {/* Product images come from the catalog and may use a seller's image host. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={product.image} alt={product.name} loading="lazy" className="aspect-square w-full bg-muted object-cover"
          onError={event => {
            if (!event.currentTarget.src.endsWith("/product-placeholder.svg")) event.currentTarget.src = "/product-placeholder.svg";
          }} />
        <div className="flex flex-1 flex-col gap-2 px-3 pt-3">
          <h3 className="line-clamp-2 min-h-10 text-sm font-semibold leading-5 text-card-foreground group-hover:text-green-800">{product.name}</h3>
          {(product.certLabel === "ATTP đã xác minh" || (product.batchId && product.batchId !== "Chưa có mã truy xuất")) && <div className="flex flex-wrap gap-1">
            {product.certLabel === "ATTP đã xác minh" && <span className="rounded-full bg-green-50 px-2 py-1 text-[10px] font-semibold text-green-800">ATTP đã xác minh</span>}
            {product.batchId && product.batchId !== "Chưa có mã truy xuất" && <span title={`Mã truy xuất: ${product.batchId}`} className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-900">Mã truy xuất · {product.batchId}</span>}
          </div>}
          <p className="text-sm font-bold text-green-800 sm:text-base">{formatPrice(product.price)} <span className="text-xs font-normal text-stone-600">/ {product.unit}</span>
            {product.oldPrice && product.oldPrice > product.price && <span className="ml-2 text-xs font-medium text-stone-500 line-through">{formatPrice(product.oldPrice)}</span>}
          </p>
        </div>
      </Link>
      <div className="flex min-h-11 items-center justify-between gap-2 px-3 pb-1">
        <div className="min-w-0">
          {product.reviews > 0 ? (
            <span className="inline-flex items-center gap-1 text-xs text-stone-700"><Star aria-hidden="true" className="size-3 fill-amber-500 text-amber-600" /> {product.rating.toFixed(1)} ({product.reviews})</span>
          ) : <span className="text-xs text-stone-600">Chưa có đánh giá</span>}
          <span className={`block text-[10px] font-medium ${product.stock > 0 || product.hasVariants ? "text-green-800" : "text-stone-600"}`}>{product.stock > 0 ? "Còn hàng" : product.hasVariants ? "Còn quy cách" : "Hết hàng"}</span>
          {!!product.soldCount && <span className="block text-[10px] text-stone-600">Đã mua {product.soldCount.toLocaleString("vi-VN")}</span>}
        </div>
        {product.hasVariants ? (
          <Link href={`/?product=${encodeURIComponent(product.id)}`} aria-label={`Chọn quy cách ${product.name}`}
            className="rounded-full bg-secondary px-3 py-2 text-xs font-semibold text-secondary-foreground hover:bg-green-100">Chọn quy cách</Link>
        ) : <button type="button" aria-label={`Thêm ${product.name} vào giỏ`} disabled={product.stock <= 0}
          className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-secondary-foreground hover:bg-green-100 disabled:opacity-40"
          onClick={() => { addItem(product); toast({ title: "Đã thêm vào giỏ hàng", description: product.name }); }}>
          <ShoppingBasket aria-hidden="true" className="size-4" />
        </button>}
      </div>
    </article>
  );
}

export function PublicShop({ sellerId }: { sellerId: number }) {
  const { toast } = useToast();
  const [data, setData] = useState<ShopData | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [region, setRegion] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(1);
  const [followed, setFollowed] = useState<boolean | null>(null);
  const [followBusy, setFollowBusy] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([getPublicStore(sellerId), getApiProducts({ sellerId }), getPublicStorePromotions(sellerId)])
      .then(([store, products, promotions]) => {
        if (!active) return;
        setData({ store, products: products.map(mapApiProduct), promotions });
        void recordStoreVisit(sellerId).catch(() => {});
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Chưa tải được gian hàng.");
      });
    return () => { active = false; };
  }, [sellerId, retry]);

  useEffect(() => {
    let active = true;
    getBuyerSaved().then(saved => {
      if (active) setFollowed(saved.shops.some(shop => Number(shop.id) === Number(sellerId)));
    }).catch(() => { if (active) setFollowed(null); });
    return () => { active = false; };
  }, [sellerId]);

  const products = data?.products ?? [];
  const bestSellers = [...products].filter(product => Number(product.soldCount || 0) > 0)
    .sort((a, b) => Number(b.soldCount || 0) - Number(a.soldCount || 0)).slice(0, 6);
  const newestProducts = [...products].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()).slice(0, 6);
  const categories = [...new Set(products.map(product => product.categoryLabel).filter(Boolean))];
  const regions = [...new Set(products.map(product => product.regionLabel).filter(Boolean))];
  const filtered = products.filter(product =>
    (!category || product.categoryLabel === category) && (!region || product.regionLabel === region)
    && (!inStockOnly || product.stock > 0)
    && (!minPrice || product.price >= Number(minPrice)) && (!maxPrice || product.price <= Number(maxPrice))
    && searchKey(product.name).includes(searchKey(query)));
  if (sort === "price-asc") filtered.sort((a, b) => a.price - b.price);
  if (sort === "price-desc") filtered.sort((a, b) => b.price - a.price);
  if (sort === "rating") filtered.sort((a, b) => b.rating - a.rating || b.reviews - a.reviews);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const reviewed = products.reduce((sum, product) => sum + product.reviews, 0);
  const rating = reviewed ? products.reduce((sum, product) => sum + product.rating * product.reviews, 0) / reviewed : null;
  const grid = "grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5";

  async function toggleFollow() {
    if (followBusy) return;
    setFollowBusy(true);
    try {
      const next = followed !== true;
      await setBuyerSaved("shops", sellerId, next);
      setFollowed(next);
      toast({ title: next ? "Đã theo dõi gian hàng" : "Đã bỏ theo dõi gian hàng" });
    } catch (reason) {
      toast({ title: "Chưa cập nhật được theo dõi", description: reason instanceof Error ? reason.message : "Hãy đăng nhập rồi thử lại.", variant: "destructive" });
    } finally { setFollowBusy(false); }
  }

  async function copyPromotion(code: string) {
    try {
      if (!navigator.clipboard) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(code);
      toast({ title: "Đã sao chép mã ưu đãi", description: code });
    } catch {
      toast({ title: "Mã ưu đãi", description: `Nhập mã ${code} khi thanh toán.` });
    }
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="bg-sidebar text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-9 gap-y-3 px-4 py-4 sm:px-6">
          <Link href="/?view=buyer" className="inline-flex shrink-0 items-center gap-2 text-lg font-bold">
            <Sprout aria-hidden="true" className="size-6 text-amber-400" /> AgriSmart
          </Link>
          <form role="search" className="flex w-full gap-1 rounded-xl bg-card p-1 text-card-foreground sm:w-auto sm:flex-1"
            onSubmit={event => {
              event.preventDefault();
              setQuery(input.trim());
              setPage(1);
              document.getElementById("tat-ca-san-pham")?.scrollIntoView({ block: "start" });
            }}>
            <input value={input} onChange={event => setInput(event.target.value)} aria-label="Tìm trong gian hàng"
              placeholder="Tìm trong gian hàng" className="min-w-0 flex-1 rounded-lg px-3 py-2 text-sm outline-offset-[-2px]" />
            <button type="submit" className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 text-sm font-semibold text-green-950 hover:bg-amber-400">
              <Search aria-hidden="true" className="size-4" /> <span className="hidden sm:inline">Tìm</span><span className="sr-only sm:hidden">Tìm</span>
            </button>
          </form>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {error ? (
          <div className="rounded-xl border bg-card p-5">
            <p role="alert">{error}</p>
            <button type="button" className="mt-3 font-semibold text-green-800 hover:underline"
              onClick={() => { setError(""); setRetry(value => value + 1); }}>Thử lại</button>
          </div>
        ) : !data ? (
          <div role="status" aria-label="Đang tải gian hàng" className="motion-safe:animate-pulse space-y-5">
            <div className="h-40 rounded-2xl bg-stone-200" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Array.from({ length: 8 }, (_, index) => <div key={index} className="overflow-hidden rounded-xl border bg-card">
                <div className="aspect-square bg-stone-200" /><div className="space-y-2 p-3"><div className="h-4 w-4/5 rounded bg-stone-200" /><div className="h-4 w-2/5 rounded bg-stone-200" /></div>
              </div>)}
            </div>
            <span className="sr-only">Đang mở gian hàng…</span>
          </div>
        ) : (
          <>
            <section className="overflow-hidden rounded-2xl border border-border bg-card">
              <div className="grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                <div className="relative flex min-h-44 flex-wrap items-center gap-4 bg-gradient-to-r from-green-900 via-green-800 to-green-700 bg-cover bg-center px-5 py-6 text-white sm:px-7"
                  style={data.store.cover_image_url ? { backgroundImage: `linear-gradient(90deg, rgba(8,60,34,.94), rgba(13,105,56,.74)), url("${data.store.cover_image_url}")` } : undefined}>
                  <span aria-hidden="true" className="relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-full border-2 border-white/80 bg-amber-500 text-green-950">
                    <Sprout className="size-7" />
                    {data.store.logo_url && <img src={data.store.logo_url} alt="" className="absolute inset-0 size-full object-cover" onError={event => { event.currentTarget.style.display = "none"; }} />}
                  </span>
                  <h1 className="min-w-0 flex-1 text-2xl font-bold leading-tight sm:text-3xl">{data.store.name}</h1>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={followBusy} aria-pressed={followed === true}
                      className="min-h-10 rounded-lg bg-amber-400 px-4 text-sm font-semibold text-green-950 hover:bg-amber-300 disabled:opacity-60"
                      onClick={() => void toggleFollow()}>{followBusy ? "Đang cập nhật…" : followed ? "Đang theo dõi" : "Theo dõi gian hàng"}</button>
                    <BuyerSellerChatButton productId={products[0] ? Number(products[0].id) : undefined} sellerId={sellerId} variant="secondary" size="sm">Chat với cửa hàng</BuyerSellerChatButton>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-5 text-sm sm:px-7">
                  <span><strong>{products.length}</strong> sản phẩm</span>
                  <span><strong>{Number(data.store.follower_count).toLocaleString("vi-VN")}</strong> người theo dõi</span>
                  {rating !== null && <span className="inline-flex items-center gap-1"><Star aria-hidden="true" className="size-4 fill-amber-500 text-amber-600" /> <strong>{rating.toFixed(1)}</strong> · {reviewed} đánh giá</span>}
                  <span className="inline-flex items-center gap-1 text-stone-700"><MapPin aria-hidden="true" className="size-4 text-green-700" /> {data.store.farm_address}</span>
                  {data.store.created_at && <span className="inline-flex items-center gap-1 text-stone-700"><CalendarDays aria-hidden="true" className="size-4 text-green-700" /> Mở từ {new Date(data.store.created_at).toLocaleDateString("vi-VN")}</span>}
                  {!!data.store.food_safety_verified && (
                    <span className="inline-flex items-center gap-2 text-green-900"><ShieldCheck aria-hidden="true" className="size-4" /> Chứng chỉ ATTP đã xác minh</span>
                  )}
                  {data.store.description && <p className="w-full max-w-3xl text-stone-700">{data.store.description}</p>}
                </div>
              </div>
            </section>

            <nav aria-label="Mục trong gian hàng" className="sticky top-0 z-20 -mx-4 mt-3 flex gap-2 overflow-x-auto border-y border-border bg-background/95 px-4 py-2 shadow-sm backdrop-blur sm:-mx-6 sm:px-6">
              {!!bestSellers.length && <a href="#ban-chay" className="shrink-0 rounded-full px-3 py-2 text-sm font-semibold text-green-900 hover:bg-green-50">Bán chạy</a>}
              {!!newestProducts.length && <a href="#moi-cap-nhat" className="shrink-0 rounded-full px-3 py-2 text-sm font-semibold text-green-900 hover:bg-green-50">Mới cập nhật</a>}
              {products.some(product => product.reviews > 0) && <a href="#noi-bat" className="shrink-0 rounded-full px-3 py-2 text-sm font-semibold text-green-900 hover:bg-green-50">Đánh giá cao</a>}
              {!!data.promotions.length && <a href="#uu-dai" className="shrink-0 rounded-full px-3 py-2 text-sm font-semibold text-green-900 hover:bg-green-50">Ưu đãi</a>}
              <a href="#tat-ca-san-pham" className="shrink-0 rounded-full px-3 py-2 text-sm font-semibold text-green-900 hover:bg-green-50">Tất cả sản phẩm</a>
            </nav>

            {!!data.promotions.length && <section id="uu-dai" className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5">
              <h2 className="text-lg font-bold text-green-950">Ưu đãi đang áp dụng tại gian hàng</h2>
              <div className="mt-3 flex flex-wrap gap-3">
                {data.promotions.map(promo => <div key={promo.code} className="flex min-w-52 flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3">
                  <div><p className="font-bold text-green-900">Giảm {Number(promo.discount_percent)}%</p>
                    <p className="text-sm text-stone-700">Mã <strong>{promo.code}</strong>{promo.ends_on ? ` · đến ${new Date(`${promo.ends_on}T00:00:00`).toLocaleDateString("vi-VN")}` : ""}</p></div>
                  <button type="button" className="min-h-10 rounded-lg bg-green-700 px-3 text-sm font-semibold text-white hover:bg-green-800"
                    onClick={() => void copyPromotion(promo.code)}>
                    Sao chép mã
                  </button>
                </div>)}
              </div>
              <p className="mt-2 text-xs text-stone-600">Mã giảm trên mặt hàng của gian hàng; kiểm tra điều kiện áp dụng khi thanh toán.</p>
            </section>}

            {!!bestSellers.length && <section id="ban-chay" className="mt-8 scroll-mt-4" aria-labelledby="shop-best-sellers">
              <h2 id="shop-best-sellers" className="mb-3 text-xl font-bold">Bán chạy tại gian hàng</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {bestSellers.map(product => <ShopProduct key={product.id} product={product} />)}
              </div>
            </section>}

            {!!newestProducts.length && <section id="moi-cap-nhat" className="mt-8 scroll-mt-4" aria-labelledby="shop-newest">
              <h2 id="shop-newest" className="mb-3 text-xl font-bold">Mới cập nhật</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {newestProducts.map(product => <ShopProduct key={product.id} product={product} />)}
              </div>
            </section>}

            {!!products.some(product => product.reviews > 0) && <section id="noi-bat" className="mt-8 scroll-mt-4" aria-labelledby="shop-featured">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 id="shop-featured" className="text-xl font-bold">Được đánh giá cao</h2>
                <a href="#tat-ca-san-pham" className="inline-flex items-center gap-1 text-sm font-semibold text-green-900 hover:underline">
                  Xem tất cả <ArrowUpRight aria-hidden="true" className="size-4" />
                </a>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[...products].filter(product => product.reviews > 0).sort((a, b) => b.rating - a.rating || b.reviews - a.reviews).slice(0, 6).map(product => <ShopProduct key={product.id} product={product} />)}
              </div>
            </section>}

            <section id="tat-ca-san-pham" className="mt-9 grid scroll-mt-4 gap-4 md:grid-cols-[10rem_minmax(0,1fr)]" aria-labelledby="shop-products">
              <aside className="rounded-xl border border-border bg-card p-3 md:self-start">
                <div className="space-y-3">
                  <div><label htmlFor="shop-category" className="mb-2 block text-sm font-semibold">Danh mục</label>
                    <select id="shop-category" value={category} onChange={event => { setCategory(event.target.value); setPage(1); }}
                      className="min-h-10 w-full rounded-md border border-border bg-card px-2 py-2 text-sm">
                      <option value="">Tất cả</option>{categories.map(item => <option key={item} value={item}>{item}</option>)}
                    </select>
                  </div>
                  <div><label htmlFor="shop-region" className="mb-2 block text-sm font-semibold">Vùng miền</label>
                    <select id="shop-region" value={region} onChange={event => { setRegion(event.target.value); setPage(1); }}
                      className="min-h-10 w-full rounded-md border border-border bg-card px-2 py-2 text-sm">
                      <option value="">Tất cả vùng</option>{regions.map(item => <option key={item} value={item}>{item}</option>)}
                    </select>
                  </div>
                  <fieldset><legend className="mb-2 text-sm font-semibold">Khoảng giá (đ)</legend>
                    <div className="flex gap-2">
                      <input aria-label="Giá thấp nhất" inputMode="numeric" type="number" min="0" placeholder="Từ" value={minPrice}
                        onChange={event => { setMinPrice(event.target.value); setPage(1); }} className="min-h-10 min-w-0 w-1/2 rounded-md border border-border px-2 text-sm" />
                      <input aria-label="Giá cao nhất" inputMode="numeric" type="number" min="0" placeholder="Đến" value={maxPrice}
                        onChange={event => { setMaxPrice(event.target.value); setPage(1); }} className="min-h-10 min-w-0 w-1/2 rounded-md border border-border px-2 text-sm" />
                    </div>
                  </fieldset>
                  <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" checked={inStockOnly} onChange={event => { setInStockOnly(event.target.checked); setPage(1); }} />
                    Chỉ xem sản phẩm còn hàng
                  </label>
                  {(category || region || minPrice || maxPrice || inStockOnly) && <button type="button" className="min-h-10 text-sm font-semibold text-green-900 hover:underline"
                    onClick={() => { setCategory(""); setRegion(""); setMinPrice(""); setMaxPrice(""); setInStockOnly(false); setPage(1); }}>Xóa bộ lọc</button>}
                </div>
              </aside>
              <div className="min-w-0">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
                  <div>
                    <h2 id="shop-products" className="text-lg font-bold">{query ? `Kết quả cho “${query}”` : "Tất cả sản phẩm"} · {filtered.length}</h2>
                    {query && <button type="button" className="text-sm text-green-900 hover:underline"
                      onClick={() => { setQuery(""); setInput(""); setPage(1); }}>Xóa tìm kiếm</button>}
                  </div>
                  <select value={sort} aria-label="Sắp xếp sản phẩm" onChange={event => { setSort(event.target.value); setPage(1); }}
                    className="rounded-md border border-border bg-card px-2 py-2 text-sm">
                    <option value="recent">Mới nhất</option>
                    <option value="rating">Đánh giá cao</option>
                    <option value="price-asc">Giá thấp đến cao</option>
                    <option value="price-desc">Giá cao đến thấp</option>
                  </select>
                </div>
                {(category || region || minPrice || maxPrice || inStockOnly || query) && <div className="mb-3 flex flex-wrap items-center gap-2" aria-label="Bộ lọc đang áp dụng">
                  {query && <button type="button" className="rounded-full border border-green-200 bg-green-50 px-3 py-1.5 text-xs font-semibold text-green-900" onClick={() => { setQuery(""); setInput(""); setPage(1); }}>Từ khóa: {query} ×</button>}
                  {category && <button type="button" className="rounded-full border border-green-200 bg-green-50 px-3 py-1.5 text-xs font-semibold text-green-900" onClick={() => { setCategory(""); setPage(1); }}>{category} ×</button>}
                  {region && <button type="button" className="rounded-full border border-green-200 bg-green-50 px-3 py-1.5 text-xs font-semibold text-green-900" onClick={() => { setRegion(""); setPage(1); }}>{region} ×</button>}
                  {(minPrice || maxPrice) && <button type="button" className="rounded-full border border-green-200 bg-green-50 px-3 py-1.5 text-xs font-semibold text-green-900" onClick={() => { setMinPrice(""); setMaxPrice(""); setPage(1); }}>Khoảng giá ×</button>}
                  {inStockOnly && <button type="button" className="rounded-full border border-green-200 bg-green-50 px-3 py-1.5 text-xs font-semibold text-green-900" onClick={() => { setInStockOnly(false); setPage(1); }}>Còn hàng ×</button>}
                </div>}
                {filtered.length ? (
                  <div className={grid}>
                    {filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(product => <ShopProduct key={product.id} product={product} />)}
                  </div>
                ) : products.length ? <div className="rounded-xl border border-border bg-card p-6 text-center">
                  <Store aria-hidden="true" className="mx-auto size-9 text-green-800" />
                  <p className="mt-2 font-semibold text-stone-800">Không tìm thấy sản phẩm phù hợp</p>
                  <p className="mt-1 text-sm text-stone-600">Thử đổi từ khóa hoặc xóa bớt bộ lọc.</p>
                  <button type="button" className="mt-3 min-h-10 font-semibold text-green-900 hover:underline"
                    onClick={() => { setQuery(""); setInput(""); setCategory(""); setRegion(""); setMinPrice(""); setMaxPrice(""); setInStockOnly(false); setPage(1); }}>Xóa tìm kiếm và bộ lọc</button>
                </div> : <div className="rounded-xl border border-dashed border-green-300 bg-green-50 p-7 text-center sm:p-10">
                  <Store aria-hidden="true" className="mx-auto size-10 text-green-800" />
                  <h3 className="mt-3 text-lg font-bold text-green-950">Gian hàng đang chuẩn bị sản phẩm</h3>
                  <p className="mx-auto mt-2 max-w-lg text-sm text-stone-700">Theo dõi cửa hàng để biết khi có nông sản mới, hoặc khám phá sản phẩm từ các gian hàng khác trên AgriSmart.</p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button type="button" disabled={followBusy} onClick={() => void toggleFollow()}
                      className="min-h-11 rounded-lg bg-green-700 px-4 text-sm font-semibold text-white hover:bg-green-800 disabled:opacity-60">{followed ? "Đang theo dõi gian hàng" : "Theo dõi gian hàng"}</button>
                    <Link href="/?view=buyer" className="inline-flex min-h-11 items-center rounded-lg border border-green-700 px-4 text-sm font-semibold text-green-900 hover:bg-white">Khám phá nông sản</Link>
                  </div>
                </div>}
                {totalPages > 1 && <nav aria-label="Phân trang sản phẩm" className="mt-5 flex items-center justify-center gap-3 text-sm">
                  <button type="button" aria-label="Trang trước" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}
                    className="rounded-lg border bg-card p-2 disabled:opacity-40"><ChevronLeft aria-hidden="true" className="size-4" /></button>
                  <span>Trang {currentPage} / {totalPages}</span>
                  <button type="button" aria-label="Trang sau" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}
                    className="rounded-lg border bg-card p-2 disabled:opacity-40"><ChevronRight aria-hidden="true" className="size-4" /></button>
                </nav>}
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
