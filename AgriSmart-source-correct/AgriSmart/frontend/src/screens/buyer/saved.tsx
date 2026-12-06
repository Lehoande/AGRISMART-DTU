"use client";

import { deferEffect } from "@/lib/defer-effect";
import { useEffect, useState } from "react";
import { BuyerHeader } from "@/components/agri/buyer-header";
import { Button } from "@/components/ui/button";
import { getApiProducts, getBuyerSaved, setBuyerSaved, type ApiProduct, type BuyerSaved } from "@/lib/api-client";
import { mapApiProduct } from "@/lib/product-mapper";
import { formatPrice } from "@/lib/agri-data";
import { useNav } from "@/lib/nav-store";

export function BuyerSavedPage() {
  const navigate = useNav(state => state.navigate);
  const [saved, setSaved] = useState<BuyerSaved | null>(null);
  const [catalog, setCatalog] = useState<ApiProduct[]>([]);
  const [shopId, setShopId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => deferEffect(() => {
    let active = true;
    setError("");
    void Promise.all([getBuyerSaved(), getApiProducts()]).then(([data, products]) => {
      if (active) { setSaved(data); setCatalog(products); }
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Chưa tải được mục Đã lưu."); });
    return () => { active = false; };
  }), [reload]);

  async function remove(kind: "products" | "shops", id: number) {
    setBusy(true); setError("");
    try {
      await setBuyerSaved(kind, id, false);
      if (kind === "shops" && shopId === id) setShopId(null);
      setSaved(current => current && (kind === "shops" ? { ...current, shops: current.shops.filter(row => row.id !== id) }
        : { ...current, products: current.products.filter(value => value !== id) }));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Chưa bỏ lưu được."); }
    finally { setBusy(false); }
  }

  const products = catalog.filter(row => shopId === null ? saved?.products.includes(row.id) : row.seller_id === shopId).map(mapApiProduct);
  return <div className="min-h-screen bg-stone-50"><BuyerHeader />
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-8">
      <div className="flex items-center justify-between gap-3"><h1 className="text-3xl font-bold">Đã lưu</h1>
        <Button variant="outline" disabled={busy} onClick={() => setReload(value => value + 1)}>Đồng bộ lại</Button></div>
      {!!error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!saved && !error && <p className="text-sm">Đang tải…</p>}
      {!!saved && <>
        <section className="space-y-3 rounded-xl border bg-white p-4">
          <h2 className="font-bold">Gian hàng đang theo dõi</h2>
          {!saved.shops.length && <p className="text-sm text-stone-500">Bạn chưa theo dõi gian hàng nào.</p>}
          {saved.shops.map(shop => <div key={shop.id} className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant={shopId === shop.id ? "default" : "outline"}
              onClick={() => setShopId(current => current === shop.id ? null : shop.id)}>{shop.name}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove("shops", shop.id)}>Bỏ theo dõi</Button>
          </div>)}
        </section>
        <section className="space-y-3 rounded-xl border bg-white p-4">
          <h2 className="font-bold">{shopId ? saved.shops.find(shop => shop.id === shopId)?.name : "Sản phẩm yêu thích"}</h2>
          {!products.length && <p className="text-sm text-stone-500">Chưa có sản phẩm đang bán trong danh sách này.</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{products.map(product => <article key={product.id} className="space-y-2 rounded-lg border p-3">
            <button type="button" className="block w-full text-left" onClick={() => navigate("buyer-product-detail", { productId: product.id })}>
              <img src={product.image} alt="" className="mb-2 aspect-video w-full rounded-lg object-cover" />
              <b>{product.name}</b>
            </button>
            <p className="text-sm text-green-800">{formatPrice(product.price)} / {product.unit}</p>
            {shopId === null && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove("products", Number(product.id))}>Bỏ lưu</Button>}
          </article>)}</div>
        </section>
      </>}
    </main>
  </div>;
}
