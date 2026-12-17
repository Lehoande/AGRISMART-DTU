"use client";
import { create } from "zustand";
import type { Product } from "@/lib/agri-data";

export type CartItem = {
  product: Product;
  quantity: number;
};

type CartStore = {
  items: CartItem[];
  promoCode: string | null;
  promoPercent: number;
  promoSellerId: number | null;
  promoTarget: "items" | "shipping";
  isOpen: boolean;
  addItem: (product: Product, quantity?: number, openCart?: boolean) => void;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  setPromotion: (code: string | null, percent?: number, sellerId?: number | null, target?: "items" | "shipping") => void;
  setOpen: (open: boolean) => void;
  getTotalItems: () => number;
  getTotalPrice: () => number;
  getPromotionDiscount: (shipping: number) => number;
};

export const useCart = create<CartStore>((set, get) => ({
  items: [],
  promoCode: null,
  promoPercent: 0,
  promoSellerId: null,
  promoTarget: "items",
  isOpen: false,
  addItem: (product, quantity = 1, openCart = true) => {
    const maxStock = Number.isFinite(product.stock) && product.stock > 0 ? Math.floor(product.stock) : 0;
    if (maxStock <= 0) return;
    const safeAdd = Math.max(1, Math.floor(Number.isFinite(quantity) ? quantity : 1));
    const items = get().items;
    const existing = items.find((i) => i.product.id === product.id);
    if (existing) {
      const nextQty = Math.min(maxStock, existing.quantity + safeAdd);
      set({
        items: items.map((i) =>
          i.product.id === product.id
            ? { ...i, product, quantity: nextQty }
            : i
        ),
        isOpen: openCart,
      });
    } else {
      set({ items: [...items, { product, quantity: Math.min(maxStock, safeAdd) }], isOpen: openCart });
    }
  },
  removeItem: (productId) =>
    set({ items: get().items.filter((i) => i.product.id !== productId) }),
  updateQuantity: (productId, quantity) => {
    const parsed = Math.floor(Number(quantity));
    if (!Number.isFinite(parsed)) return;
    set({
      items: get().items.map((i) => {
        if (i.product.id !== productId) return i;
        const maxStock = Number.isFinite(i.product.stock) && i.product.stock > 0 ? Math.floor(i.product.stock) : 1;
        return { ...i, quantity: Math.min(maxStock, Math.max(1, parsed)) };
      }),
    });
  },
  clearCart: () => set({ items: [], isOpen: false, promoCode: null, promoPercent: 0, promoSellerId: null, promoTarget: "items" }),
  setPromotion: (promoCode, promoPercent = 0, promoSellerId = null, promoTarget = "items") => set({ promoCode, promoPercent, promoSellerId, promoTarget }),
  setOpen: (open) => set({ isOpen: open }),
  getTotalItems: () => get().items.reduce((sum, i) => sum + i.quantity, 0),
  getPromotionDiscount: (shipping) => {
    const { items, promoPercent, promoSellerId, promoTarget } = get();
    if (promoTarget === "shipping") return Math.min(shipping, Math.round(shipping * promoPercent / 100));
    const eligibleTotal = items.reduce((total, item) =>
      promoSellerId === null || Number(item.product.sellerId) === Number(promoSellerId)
        ? total + item.product.price * item.quantity : total, 0);
    return Math.round(eligibleTotal * promoPercent / 100);
  },
  getTotalPrice: () =>
    get().items.reduce((sum, i) => sum + i.product.price * i.quantity, 0),
}));
