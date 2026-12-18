"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Heart, MapPin, RefreshCw, Search, ShieldCheck, Sprout, Store, Undo2 } from "lucide-react";
import { deferEffect } from "@/lib/defer-effect";
import { BuyerHeader } from "@/components/agri/buyer-header";
import { Button } from "@/components/ui/button";
import { getApiProducts, getBuyerSaved, getPublicStore, setBuyerSaved, type ApiProduct, type BuyerSaved } from "@/lib/api-client";
import { mapApiProduct } from "@/lib/product-mapper";
import { formatPrice } from "@/lib/agri-data";
import { useNav } from "@/lib/nav-store";

type StoreSummary = Awaited<ReturnType<typeof getPublicStore>>;
type UndoEntry = { kind: "products" | "shops"; id: number; label: string; shop?: BuyerSaved["shops"][number] };
type SavedTab = "products" | "shops";

export function BuyerSavedPage() {
  const navigate = useNav(state => state.navigate);
  const [saved, setSaved] = useState<BuyerSaved | null>(null);
  const [catalog, setCatalog] = useState<ApiProduct[]>([]);
  const [storeInfo, setStoreInfo] = useState<Record<number, StoreSummary>>({});
  const [tab, setTab] = useState<SavedTab>("products");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("recent");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [undo, setUndo] = useState<UndoEntry | null>(null);

  useEffect(() => deferEffect(() => {
    let active = true;
    setError("");
    setStoreInfo({});
    void getBuyerSaved().then(async data => {
      const ids = data.products;
      const chunks = Array.from({ length: Math.ceil(ids.length / 100) }, (_, index) => ids.slice(index * 100, index * 100 + 100));
      const products = chunks.length ? (await Promise.all(chunks.map(chunk => getApiProducts({ ids: chunk })))).flat() : [];
      if (!active) return;
      setSaved(data);
      setCatalog(products);
      void Promise.all(data.shops.map(async shop => {
        try { return [shop.id, await getPublicStore(shop.id)] as const; }
        catch { return null; }
      })).then(rows => {
        if (active) setStoreInfo(Object.fromEntries(rows.filter((row): row is NonNullable<typeof row> => row !== null)));
      });
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Chưa tải được mục Đã lưu."); });
    return () => { active = false; };
  }), [reload]);

  useEffect(() => {
    if (!undo) return;
    const timeout = window.setTimeout(() => setUndo(null), 8000);
    return () => window.clearTimeout(timeout);
  }, [undo]);

  async function remove(kind: UndoEntry["kind"], id: number, label: string, shop?: UndoEntry["shop"]) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await setBuyerSaved(kind, id, false);
      setSaved(current => current && (kind === "shops"
        ? { ...current, shops: current.shops.filter(row => row.id !== id) }
        : { ...current, products: current.products.filter(value => value !== id) }));
      setUndo({ kind, id, label, ...(shop ? { shop } : {}) });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Chưa bỏ lưu được. Hãy thử lại.");
    } finally { setBusy(false); }
  }

  async function undoRemove() {
    if (!undo || busy) return;
    setBusy(true);
    setError("");
    try {
      await setBuyerSaved(undo.kind, undo.id, true);
      setSaved(current => current && (undo.kind === "shops"
        ? { ...current, shops: [undo.shop ?? { id: undo.id, name: undo.label }, ...current.shops] }
        : { ...current, products: [undo.id, ...current.products] }));
      setUndo(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Chưa hoàn tác được. Hãy thử lại.");
    } finally { setBusy(false); }
  }

  const normalizedQuery = query.trim().toLocaleLowerCase("vi-VN");
  const favoriteProducts = useMemo(() => {
    const rows = catalog.filter(row => saved?.products.includes(row.id)).map(mapApiProduct)
      .filter(product => !normalizedQuery || `${product.name} ${product.categoryLabel} ${product.regionLabel} ${product.seller}`.toLocaleLowerCase("vi-VN").includes(normalizedQuery));
    if (sort === "price-asc") rows.sort((a, b) => a.price - b.price);
    if (sort === "price-desc") rows.sort((a, b) => b.price - a.price);
    if (sort === "rating") rows.sort((a, b) => b.rating - a.rating || b.reviews - a.reviews);
    if (sort === "recent") rows.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    return rows;
  }, [catalog, normalizedQuery, saved, sort]);

  const followedShops = useMemo(() => (saved?.shops ?? []).filter(shop => {
    if (!normalizedQuery) return true;
    const info = storeInfo[shop.id];
    return `${shop.name} ${info?.farm_address ?? ""} ${info?.description ?? ""}`.toLocaleLowerCase("vi-VN").includes(normalizedQuery);
  }).sort((a, b) => a.name.localeCompare(b.name, "vi")), [normalizedQuery, saved, storeInfo]);

  const countProducts = saved?.products.length ?? 0;
  const countShops = saved?.shops.length ?? 0;

  return <div className="min-h-screen bg-stone-50"><BuyerHeader />
    <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm font-medium text-green-800">Bộ sưu tập của bạn</p><h1 className="text-3xl font-bold">Đã lưu</h1></div>
        <Button variant="outline" disabled={busy} onClick={() => setReload(value => value + 1)}>
          <RefreshCw aria-hidden="true" className="mr-2 size-4" /> Đồng bộ lại
        </Button>
      </div>

      {!!error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!saved && !error && <div role="status" className="grid gap-4 sm:grid-cols-2">
        {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-48 animate-pulse rounded-xl border bg-white" />)}
        <span className="sr-only">Đang tải danh sách đã lưu…</span>
      </div>}

      {saved && <>
        <div role="tablist" aria-label="Danh sách đã lưu" className="grid grid-cols-2 gap-2 rounded-xl border bg-white p-2 sm:flex sm:w-fit">
          <button type="button" role="tab" aria-selected={tab === "products"} onClick={() => setTab("products")}
            className={`flex min-h-12 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold ${tab === "products" ? "bg-green-700 text-white" : "text-stone-700 hover:bg-green-50"}`}>
            <Heart aria-hidden="true" className="size-4" /> Sản phẩm <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs">{countProducts}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === "shops"} onClick={() => setTab("shops")}
            className={`flex min-h-12 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold ${tab === "shops" ? "bg-green-700 text-white" : "text-stone-700 hover:bg-green-50"}`}>
            <Store aria-hidden="true" className="size-4" /> Gian hàng <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs">{countShops}</span>
          </button>
        </div>

        <section role="tabpanel" className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-xl font-bold">{tab === "products" ? "Sản phẩm yêu thích" : "Gian hàng đang theo dõi"}</h2>
              <p className="mt-1 text-sm text-stone-600">{tab === "products" ? `${countProducts} sản phẩm đã lưu` : `${countShops} gian hàng đang theo dõi`}</p></div>
            {tab === "products" && <label className="flex min-h-10 items-center gap-2 rounded-lg border px-3 sm:min-w-56">
              <span className="sr-only">Sắp xếp sản phẩm</span>
              <select aria-label="Sắp xếp sản phẩm đã lưu" value={sort} onChange={event => setSort(event.target.value)} className="w-full bg-transparent py-2 text-sm outline-none">
                <option value="recent">Mới cập nhật</option><option value="rating">Đánh giá cao</option>
                <option value="price-asc">Giá thấp đến cao</option><option value="price-desc">Giá cao đến thấp</option>
              </select>
            </label>}
          </div>

          <label className="flex min-h-11 items-center gap-2 rounded-lg border border-stone-200 px-3 focus-within:border-green-600 focus-within:ring-2 focus-within:ring-green-100">
            <Search aria-hidden="true" className="size-4 text-stone-500" />
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder={tab === "products" ? "Tìm sản phẩm, danh mục, gian hàng…" : "Tìm gian hàng hoặc địa chỉ…"}
              className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" />
            {query && <button type="button" aria-label="Xóa tìm kiếm" onClick={() => setQuery("")} className="text-stone-500 hover:text-green-800">×</button>}
          </label>

          {tab === "products" ? (favoriteProducts.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {favoriteProducts.map(product => <article key={product.id} className="group overflow-hidden rounded-xl border border-stone-200 bg-white transition hover:-translate-y-0.5 hover:border-green-300 hover:shadow-md">
              <button type="button" className="block w-full text-left" onClick={() => navigate("buyer-product-detail", { productId: product.id })}>
                <img src={product.image} alt={product.name} loading="lazy" className="aspect-[4/3] w-full bg-stone-100 object-cover" onError={event => { event.currentTarget.src = "/product-placeholder.svg"; }} />
                <div className="space-y-1.5 p-3"><h3 className="line-clamp-2 min-h-10 font-semibold text-stone-900 group-hover:text-green-800">{product.name}</h3>
                  <p className="text-xs text-stone-500">{[product.regionLabel, product.categoryLabel].filter(Boolean).join(" · ")}</p>
                  <p className="font-bold text-green-800">{formatPrice(product.price)} <span className="text-xs font-normal text-stone-500">/ {product.unit}</span></p>
                  <p className="text-xs text-stone-600">{product.stock > 0 ? `Còn ${product.stock} ${product.unit}` : product.hasVariants ? "Còn quy cách" : "Tạm hết hàng"}</p>
                </div>
              </button>
              <div className="flex items-center justify-between border-t px-3 py-2">
                {product.sellerId ? <Link href={`/gian-hang/${product.sellerId}`} className="max-w-[70%] truncate text-xs font-medium text-green-800 hover:underline">{product.seller}</Link>
                  : <span className="max-w-[70%] truncate text-xs text-stone-600">{product.seller}</span>}
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove("products", Number(product.id), product.name)}>Bỏ lưu</Button>
              </div>
            </article>)}
          </div> : <EmptySaved title={normalizedQuery ? "Không tìm thấy sản phẩm" : countProducts ? "Không có sản phẩm đang bán" : "Chưa có sản phẩm yêu thích"}
            message={normalizedQuery ? "Thử từ khóa khác." : countProducts ? "Các sản phẩm đã lưu hiện không được mở bán hoặc không còn hiển thị." : "Lưu sản phẩm bạn quan tâm để tìm lại nhanh ở đây."}
            action="Khám phá nông sản" onAction={() => navigate("buyer-products")} />) : followedShops.length ? <div className="grid gap-3 md:grid-cols-2">
            {followedShops.map(shop => {
              const info = storeInfo[shop.id];
              const shopProducts = catalog.filter(product => Number(product.seller_id) === Number(shop.id));
              return <article key={shop.id} className="flex min-w-0 flex-col gap-4 rounded-xl border border-stone-200 p-4 transition hover:border-green-300 hover:shadow-sm sm:flex-row sm:items-center">
                <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-full border border-green-100 bg-green-50 text-green-800">
                  {info?.logo_url ? <img src={info.logo_url} alt="" className="size-full object-cover" onError={event => { event.currentTarget.style.display = "none"; }} /> : <Sprout aria-hidden="true" className="size-8" />}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="truncate font-bold text-stone-900">{shop.name}</h3>
                  <p className="text-sm text-stone-600">{shopProducts.length} sản phẩm đang bán</p>
                  {info?.farm_address && <p className="flex items-center gap-1 truncate text-xs text-stone-500"><MapPin aria-hidden="true" className="size-3 shrink-0" />{info.farm_address}</p>}
                  {!!info?.food_safety_verified && <p className="inline-flex items-center gap-1 text-xs font-semibold text-green-800"><ShieldCheck aria-hidden="true" className="size-3.5" />Đã xác minh ATTP</p>}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button asChild size="sm"><Link href={`/gian-hang/${shop.id}`}>Xem gian hàng <ArrowUpRight aria-hidden="true" className="ml-1 size-4" /></Link></Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void remove("shops", shop.id, shop.name, shop)}>Bỏ theo dõi</Button>
                </div>
              </article>;
            })}
          </div> : <EmptySaved title={normalizedQuery ? "Không tìm thấy gian hàng" : "Chưa theo dõi gian hàng nào"}
            message={normalizedQuery ? "Thử tìm theo tên khác hoặc địa chỉ." : "Theo dõi gian hàng để quay lại xem sản phẩm và thông tin mới."}
            action="Khám phá nông sản" onAction={() => navigate("buyer-products")} />}
        </section>
      </>}

      {undo && <div role="status" className="fixed inset-x-4 bottom-5 z-40 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-xl bg-stone-900 px-4 py-3 text-white shadow-xl">
        <span className="text-sm">Đã bỏ lưu “{undo.label}”.</span>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void undoRemove()}><Undo2 aria-hidden="true" className="mr-2 size-4" /> Hoàn tác</Button>
      </div>}
    </main>
  </div>;
}

function EmptySaved({ title, message, action, onAction }: { title: string; message: string; action: string; onAction: () => void }) {
  return <div className="rounded-xl border border-dashed border-green-200 bg-green-50/60 px-5 py-10 text-center">
    <div className="mx-auto grid size-14 place-items-center rounded-full bg-white text-green-800 shadow-sm"><Heart aria-hidden="true" className="size-6" /></div>
    <h3 className="mt-3 text-lg font-bold text-stone-900">{title}</h3>
    <p className="mx-auto mt-1 max-w-md text-sm text-stone-600">{message}</p>
    <Button className="mt-4" onClick={onAction}><Store aria-hidden="true" className="mr-2 size-4" />{action}</Button>
  </div>;
}
