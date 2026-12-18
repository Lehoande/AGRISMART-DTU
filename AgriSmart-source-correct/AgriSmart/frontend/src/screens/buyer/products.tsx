"use client";
import { useState, useMemo, useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Sliders,
  Truck,
  LayoutGrid,
  Home as HomeIcon,
  ChevronRight,
  Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type Product } from "@/lib/agri-data";
import { ProductCard } from "@/components/agri/product-card";
import { useNav } from "@/lib/nav-store";
import { BuyerHeader } from "@/components/agri/buyer-header";
import { getApiCategories, getApiProductsPage, getApiProductFilters, type ApiCategory, type ApiProductPageFilters } from "@/lib/api-client";
import { mapApiProduct } from "@/lib/product-mapper";

type Tab = "all" | "organic" | "ocop" | "vietgap" | "globalgap";

const certs = [
  { id: "organic", label: "ORGANIC", desc: "Người bán khai báo", className: "badge-organic" },
  { id: "vietgap", label: "VietGAP", desc: "Người bán khai báo", className: "badge-vietgap" },
  { id: "ocop", label: "OCOP", desc: "Người bán khai báo", className: "badge-ocop" },
  { id: "globalgap", label: "GlobalGAP", desc: "Người bán khai báo", className: "badge-globalgap" },
];

export function BuyerProductsPage() {
  const initialCategory = useNav((s) => s.selectedCategory);
  const initialSearchQuery = useNav((s) => s.selectedSearchQuery);
  const saveSearchQuery = useNav((s) => s.setSearchQuery);
  const navigate = useNav((s) => s.navigate);
  const [activeTab, setActiveTab] = useState<Tab>("all");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(
    initialCategory === "raucu" ? "rau-cu" : initialCategory === "traicay" ? "trai-cay" : initialCategory === "nongsan" ? null : initialCategory,
  );
  const [selectedRegions, setSelectedRegions] = useState<string[]>([]);
  const [selectedCerts, setSelectedCerts] = useState<string[]>([]);
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<"popular" | "price-asc" | "price-desc" | "new">("popular");
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<ApiCategory[]>([]);
  const [regions, setRegions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [requestVersion, setRequestVersion] = useState(0);
  const [filtersError, setFiltersError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([getApiCategories(), getApiProductFilters()]).then(([categoryRows, productFilters]) => {
      if (!active) return;
      setCategories(categoryRows);
      setRegions(productFilters.regions || []);
      setFiltersError("");
    }).catch((error: unknown) => {
      if (active) setFiltersError(error instanceof Error ? error.message : "Không tải được bộ lọc sản phẩm.");
    });
    return () => { active = false; };
  }, []);

  const pageFilters: ApiProductPageFilters = {
    search: searchQuery.trim() || undefined,
    category: selectedCategory || undefined,
    maxPrice: maxPrice ?? undefined,
    certification: activeTab === "all" ? undefined : activeTab,
    certifications: selectedCerts,
    regions: selectedRegions,
    sort: sortBy === "price-asc" ? "price_asc" : sortBy === "price-desc" ? "price_desc" : sortBy === "popular" ? "popular" : undefined,
  };
  const filterKey = JSON.stringify(pageFilters);
  const latestFilterKey = useRef(filterKey);
  latestFilterKey.current = filterKey;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    setCatalogProducts([]);
    setHasMore(false);
    setLoadingMore(false);
    const timer = setTimeout(() => {
      getApiProductsPage({ ...pageFilters, limit: 24, offset: 0 }).then((page) => {
      if (!active) return;
      setCatalogProducts(page.items.map(mapApiProduct));
      setHasMore(page.hasMore);
    }).catch((error: unknown) => {
      if (active) setLoadError(error instanceof Error ? error.message : "Không tải được danh mục và sản phẩm.");
    }).finally(() => { if (active) setLoading(false); });
    }, searchQuery.trim() ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  // pageFilters is represented by filterKey so each visible filter reloads from the server.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestVersion, filterKey]);

  const [previousSearchQuery, setPreviousSearchQuery] = useState(initialSearchQuery);
  if (previousSearchQuery !== initialSearchQuery) {
    setPreviousSearchQuery(initialSearchQuery);
    setSearchQuery(initialSearchQuery);
  }

  const filtered = useMemo(() => catalogProducts, [catalogProducts]);
  const maxAvailablePrice = Math.max(0, ...catalogProducts.map((product) => product.price));

  const loadMore = async () => {
    if (loadingMore || loading || !hasMore) return;
    const requestedFilterKey = filterKey;
    setLoadingMore(true);
    try {
      const page = await getApiProductsPage({ ...pageFilters, limit: 24, offset: catalogProducts.length });
      if (latestFilterKey.current !== requestedFilterKey) return;
      setCatalogProducts((current) => [...current, ...page.items.map(mapApiProduct)]);
      setHasMore(page.hasMore);
    } catch (error) {
      if (latestFilterKey.current === requestedFilterKey) {
        setLoadError(error instanceof Error ? error.message : "Không tải thêm được sản phẩm.");
      }
    } finally {
      if (latestFilterKey.current === requestedFilterKey) setLoadingMore(false);
    }
  };

  const toggleRegion = (id: string) =>
    setSelectedRegions((prev) => (prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]));
  const toggleCert = (id: string) =>
    setSelectedCerts((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  const resetFilters = () => {
    setActiveTab("all");
    setSelectedCategory(null);
    setSelectedRegions([]);
    setSelectedCerts([]);
    setMaxPrice(null);
    setSearchQuery("");
    saveSearchQuery("");
  };

  return (
    <div className="min-h-screen bg-stone-50 pb-20 lg:pb-12">
      <BuyerHeader />

      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-xs text-stone-500 mb-6">
          <button onClick={() => navigate("buyer-home")} className="flex items-center gap-1 hover:text-green-600">
            <HomeIcon className="size-3.5" /> Trang chủ
          </button>
          <ChevronRight className="size-3" />
          <span className="text-stone-900 font-semibold">Sản phẩm</span>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div>
            <span className="text-green-600 font-bold text-xs uppercase tracking-wider">
              Nông sản & Trái cây
            </span>
            <h1 className="text-3xl font-bold">{searchQuery.trim() ? `Kết quả tìm kiếm: “${searchQuery.trim()}”` : "Tất cả sản phẩm"}</h1>
            <p className="text-sm text-stone-500 mt-1">
              Sản phẩm do các gian hàng đăng bán; thông tin truy xuất do người bán cung cấp.
            </p>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-2 md:pb-0">
            {([
              { id: "all", label: "Tất cả" },
              { id: "organic", label: "🌱 Hữu cơ" },
              { id: "ocop", label: "🏆 OCOP" },
              { id: "vietgap", label: "✅ VietGAP" },
              { id: "globalgap", label: "🌍 GlobalGAP" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition whitespace-nowrap ${
                  activeTab === tab.id
                    ? "bg-green-600 text-white shadow"
                    : "bg-white text-stone-600 hover:bg-stone-100 border border-stone-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Sidebar */}
          <aside aria-label="Bộ lọc sản phẩm" tabIndex={0} className="sticky top-32 hidden h-fit max-h-[calc(100dvh-9rem)] space-y-6 overflow-y-auto overscroll-y-contain rounded-2xl border border-stone-200 bg-white p-5 shadow-sm lg:block">
            <div className="flex items-center justify-between pb-3 border-b border-stone-100">
              <h3 className="font-bold text-base flex items-center">
                <Sliders className="size-4 mr-2 text-green-600" /> Bộ lọc
              </h3>
              <button onClick={resetFilters} className="text-xs text-green-600 hover:underline">
                Xóa lọc
              </button>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-stone-400" />
              <Input
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); saveSearchQuery(e.target.value); }}
                placeholder="Tìm sản phẩm..."
                className="pl-10 h-10"
              />
            </div>

            {/* Categories */}
            <div>
              <h4 className="font-semibold text-xs uppercase text-stone-500 mb-3 tracking-wider">Danh mục</h4>
              <div className="space-y-1.5 text-sm">
                <button
                  onClick={() => setSelectedCategory(null)}
                  className={`block w-full text-left px-2 py-1.5 rounded-lg transition ${
                    !selectedCategory ? "bg-green-50 text-green-700 font-semibold" : "hover:bg-stone-50"
                  }`}
                >
                  Tất cả danh mục
                </button>
                {categories.map((c) => (
                  <button
                    key={c.slug}
                    onClick={() => setSelectedCategory(c.slug)}
                    className={`block w-full text-left px-2 py-1.5 rounded-lg transition ${
                      selectedCategory === c.slug ? "bg-green-50 text-green-700 font-semibold" : "hover:bg-stone-50"
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-xs uppercase text-stone-500 mb-3 tracking-wider">Vùng miền</h4>
              <div className="space-y-2 text-sm">
                {regions.map((region) => (
                  <label key={region} className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedRegions.includes(region)}
                      onChange={() => toggleRegion(region)}
                      className="rounded text-green-600 focus:ring-green-500 size-4"
                    />
                    <span>{region}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-xs uppercase text-stone-500 mb-3 tracking-wider">Tiêu chuẩn</h4>
              <div className="space-y-2 text-sm">
                {certs.map((c) => (
                  <label key={c.id} className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedCerts.includes(c.id)}
                      onChange={() => toggleCert(c.id)}
                      className="rounded text-green-600 focus:ring-green-500 size-4"
                    />
                    <span className={`${c.className} text-[10px] text-white px-1.5 py-0.5 rounded font-bold`}>
                      {c.label}
                    </span>
                    <span>{c.desc}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-xs uppercase text-stone-500 mb-3 tracking-wider">Khoảng giá</h4>
              <input
                type="range"
                min={0}
                max={Math.max(maxAvailablePrice, 1)}
                step={10000}
                value={maxPrice ?? maxAvailablePrice}
                onChange={(e) => setMaxPrice(Number(e.target.value) >= maxAvailablePrice ? null : Number(e.target.value))}
                className="w-full accent-green-600"
              />
              <div className="flex justify-between text-xs text-stone-500 mt-2 font-medium">
                <span>0đ</span>
                <span className="text-green-700 font-bold">
                  {maxPrice === null ? "Tất cả mức giá" : `Tối đa: ${new Intl.NumberFormat("vi-VN").format(maxPrice)}đ`}
                </span>
              </div>
            </div>

            <div className="bg-gradient-to-br from-green-50 to-green-100 p-4 rounded-xl border border-green-200 text-center">
              <Truck className="size-8 text-green-600 mx-auto mb-2" />
              <h5 className="font-bold text-sm text-[#14532d]">Phí giao hàng</h5>
              <p className="text-xs text-stone-600 mt-1">Phí vận chuyển được tính theo cấu hình khi thanh toán.</p>
            </div>
          </aside>

          {/* Product grid */}
          <div className="lg:col-span-3">
            <div className="flex items-center justify-between mb-4 bg-white p-3 rounded-xl border border-stone-200">
              <p className="text-sm text-stone-500">
              Đã tải <span className="font-bold text-stone-900">{filtered.length}</span> sản phẩm{hasMore ? " · còn sản phẩm khác" : ""}
              </p>
              <div className="flex items-center gap-2">
                <label className="text-xs text-stone-500">Danh mục:
                  <select aria-label="Lọc sản phẩm theo danh mục" value={selectedCategory || ""} onChange={(e) => setSelectedCategory(e.target.value || null)} className="ml-1 max-w-36 rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-green-500 sm:max-w-none">
                    <option value="">Tất cả</option>
                    {categories.map((category) => <option key={category.id} value={category.slug}>{category.name}</option>)}
                  </select>
                </label>
                <span className="text-xs text-stone-500">Sắp xếp:</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="text-xs font-semibold border border-stone-200 rounded-lg px-3 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-green-500"
                >
                  <option value="popular">Phổ biến nhất</option>
                  <option value="new">Mới nhất</option>
                  <option value="price-asc">Giá: Thấp → Cao</option>
                  <option value="price-desc">Giá: Cao → Thấp</option>
                </select>
              </div>
            </div>

            {selectedCategory && (
              <div className="mb-4">
                <Badge
                  variant="secondary"
                  className="bg-green-100 text-green-700 cursor-pointer"
                  onClick={() => setSelectedCategory(null)}
                >
                  {categories.find((c) => c.slug === selectedCategory)?.name} ✕
                </Badge>
              </div>
            )}

            {filtersError && <p role="status" className="mb-3 text-xs text-amber-700">Một số bộ lọc chưa tải được: {filtersError}</p>}
            {loadError ? <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700"><p>Không thể tải dữ liệu sản phẩm: {loadError}</p><Button type="button" variant="outline" className="mt-3" onClick={() => { setLoadError(""); setLoading(true); setRequestVersion(version => version + 1); }}>Thử lại</Button></div> : loading ? <div className="rounded-2xl border bg-white p-8 text-center text-sm text-stone-500">Đang tải sản phẩm từ cửa hàng…</div> : filtered.length === 0 ? (
              <div className="py-16 text-center text-stone-500 bg-white rounded-2xl border border-stone-200">
                <LayoutGrid className="size-12 mx-auto text-stone-300 mb-3" />
                <p className="font-semibold">{catalogProducts.length ? "Không tìm thấy sản phẩm phù hợp" : "Chưa có sản phẩm đang bán"}</p>
                <button onClick={resetFilters} className="mt-3 text-xs text-green-600 font-bold underline">
                  Xóa bộ lọc
                </button>
              </div>
            ) : (
              <motion.div layout className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
                <AnimatePresence mode="popLayout">
                  {filtered.map((p) => (
                    <ProductCard key={p.id} product={p} />
                  ))}
                </AnimatePresence>
              </motion.div>
            )}
            {!loading && !loadError && filtered.length > 0 && hasMore && (
              <div className="mt-8 flex justify-center">
                <Button type="button" variant="outline" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? "Đang tải thêm…" : "Tải thêm sản phẩm"}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
