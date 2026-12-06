"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight, Search, ShieldCheck, ShoppingBasket, Sprout, Star } from "lucide-react";
import { BuyerSellerChatButton } from "@/components/agri/buyer-seller-chat";
import { useToast } from "@/hooks/use-toast";
import { formatPrice, type Product } from "@/lib/agri-data";
import { getApiProducts, getPublicStore, recordStoreVisit } from "@/lib/api-client";
import { useCart } from "@/lib/cart-store";
import { mapApiProduct } from "@/lib/product-mapper";

type ShopData = {
  store: Awaited<ReturnType<typeof getPublicStore>>;
  products: Product[];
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
          <p className="text-sm font-bold text-green-800 sm:text-base">{formatPrice(product.price)} <span className="text-xs font-normal text-stone-600">/ {product.unit}</span></p>
        </div>
      </Link>
      <div className="flex min-h-11 items-center justify-between gap-2 px-3 pb-1">
        {product.reviews > 0 ? (
          <span className="inline-flex items-center gap-1 text-xs text-stone-700"><Star aria-hidden="true" className="size-3 fill-amber-500 text-amber-600" /> {product.rating.toFixed(1)} ({product.reviews})</span>
        ) : <span className="text-xs text-stone-600">{product.stock > 0 ? "Còn hàng" : "Hết hàng"}</span>}
        <button type="button" aria-label={`Thêm ${product.name} vào giỏ`} disabled={product.stock <= 0}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-secondary-foreground hover:bg-green-100 disabled:opacity-40"
          onClick={() => { addItem(product); toast({ title: "Đã thêm vào giỏ hàng", description: product.name }); }}>
          <ShoppingBasket aria-hidden="true" className="size-4" />
        </button>
      </div>
    </article>
  );
}

export function PublicShop({ sellerId }: { sellerId: number }) {
  const [data, setData] = useState<ShopData | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    Promise.all([getPublicStore(sellerId), getApiProducts({ sellerId })])
      .then(([store, products]) => {
        if (!active) return;
        setData({ store, products: products.map(mapApiProduct) });
        void recordStoreVisit(sellerId).catch(() => {});
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Chưa tải được gian hàng.");
      });
    return () => { active = false; };
  }, [sellerId, retry]);

  const products = data?.products ?? [];
  const categories = [...new Set(products.map(product => product.categoryLabel).filter(Boolean))];
  const filtered = products.filter(product =>
    (!category || product.categoryLabel === category) && searchKey(product.name).includes(searchKey(query)));
  if (sort === "price-asc") filtered.sort((a, b) => a.price - b.price);
  if (sort === "price-desc") filtered.sort((a, b) => b.price - a.price);
  if (sort === "rating") filtered.sort((a, b) => b.rating - a.rating || b.reviews - a.reviews);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const reviewed = products.reduce((sum, product) => sum + product.reviews, 0);
  const rating = reviewed ? products.reduce((sum, product) => sum + product.rating * product.reviews, 0) / reviewed : null;
  const grid = "grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5";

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
          <p role="status" className="text-stone-600">Đang mở gian hàng…</p>
        ) : (
          <>
            <section className="overflow-hidden rounded-2xl border border-border bg-card">
              <div className="grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                <div className="flex flex-wrap items-center gap-4 bg-gradient-to-r from-green-900 via-green-800 to-green-700 px-5 py-6 text-white sm:px-7">
                  <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-full bg-amber-500 text-green-950">
                    <Sprout className="size-7" />
                  </span>
                  <h1 className="min-w-0 flex-1 text-2xl font-bold leading-tight sm:text-3xl">{data.store.name}</h1>
                  {products[0] && <BuyerSellerChatButton productId={Number(products[0].id)} sellerId={sellerId} variant="secondary" size="sm">Chat</BuyerSellerChatButton>}
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-5 text-sm sm:px-7">
                  <span><strong>{products.length}</strong> sản phẩm</span>
                  {rating !== null && <span className="inline-flex items-center gap-1"><Star aria-hidden="true" className="size-4 fill-amber-500 text-amber-600" /> <strong>{rating.toFixed(1)}</strong> · {reviewed} đánh giá</span>}
                  {!!data.store.food_safety_verified && (
                    <span className="inline-flex items-center gap-2 text-green-900"><ShieldCheck aria-hidden="true" className="size-4" /> Chứng chỉ ATTP đã xác minh</span>
                  )}
                </div>
              </div>
              <nav aria-label="Mục trong gian hàng" className="flex flex-wrap gap-5 border-t border-border px-5 py-3 text-sm font-semibold text-green-900">
                {products.length > 0 && <a href="#noi-bat" className="hover:underline">Nổi bật</a>}
                <a href="#tat-ca-san-pham" className="hover:underline">Tất cả sản phẩm</a>
              </nav>
            </section>

            {!!products.length && <section id="noi-bat" className="mt-8 scroll-mt-4" aria-labelledby="shop-featured">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 id="shop-featured" className="text-xl font-bold">Sản phẩm nổi bật</h2>
                <a href="#tat-ca-san-pham" className="inline-flex items-center gap-1 text-sm font-semibold text-green-900 hover:underline">
                  Xem tất cả <ArrowUpRight aria-hidden="true" className="size-4" />
                </a>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[...products].sort((a, b) => b.reviews - a.reviews).slice(0, 6).map(product => <ShopProduct key={product.id} product={product} />)}
              </div>
            </section>}

            <section id="tat-ca-san-pham" className="mt-9 grid scroll-mt-4 gap-4 md:grid-cols-[10rem_minmax(0,1fr)]" aria-labelledby="shop-products">
              <aside className="rounded-xl border border-border bg-card p-3 md:self-start">
                <label htmlFor="shop-category" className="mb-2 block text-sm font-semibold">Danh mục</label>
                <select id="shop-category" value={category} onChange={event => { setCategory(event.target.value); setPage(1); }}
                  className="w-full rounded-md border border-border bg-card px-2 py-2 text-sm">
                  <option value="">Tất cả</option>
                  {categories.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </aside>
              <div className="min-w-0">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
                  <div>
                    <h2 id="shop-products" className="text-lg font-bold">{query ? `Kết quả cho “${query}”` : "Tất cả sản phẩm"}</h2>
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
                {filtered.length ? (
                  <div className={grid}>
                    {filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(product => <ShopProduct key={product.id} product={product} />)}
                  </div>
                ) : <p className="rounded-xl border border-border bg-card p-5 text-stone-600">
                  {products.length ? "Không tìm thấy sản phẩm phù hợp." : "Gian hàng chưa có sản phẩm đang bán."}
                </p>}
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
