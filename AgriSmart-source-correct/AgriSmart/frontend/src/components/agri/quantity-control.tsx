"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";

type QuantityControlProps = {
  value: number;
  max: number;
  onChange: (nextQuantity: number) => void;
  onLimitMessage?: (message: string | null) => void;
  size?: "sm" | "md";
  productName?: string;
};

/**
 * Quantity stepper with direct keyboard numeric input, bounded to [1, max].
 */
export function QuantityControl({
  value,
  max,
  onChange,
  onLimitMessage,
  size = "md",
  productName,
}: QuantityControlProps) {
  const safeMax = Number.isFinite(max) && max > 0 ? Math.floor(max) : 1;
  const safeValue = Math.min(safeMax, Math.max(1, Math.floor(value || 1)));
  const [draft, setDraft] = useState(String(safeValue));
  const [previousValue, setPreviousValue] = useState(safeValue);
  if (previousValue !== safeValue) {
    setPreviousValue(safeValue);
    setDraft(String(safeValue));
  }

  const commitQuantity = (next: number) => {
    const clamped = Math.min(safeMax, Math.max(1, Math.floor(next)));
    setDraft(String(clamped));
    if (clamped !== safeValue) {
      onChange(clamped);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (raw === "") {
      setDraft("");
      onLimitMessage?.(null);
      return;
    }

    if (raw.includes("-")) {
      onLimitMessage?.("Số lượng phải lớn hơn 0.");
    }

    const digits = raw.replace(/\D/g, "");
    if (digits === "") {
      setDraft("");
      return;
    }

    const parsed = parseInt(digits, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDraft("1");
      onChange(1);
      onLimitMessage?.("Số lượng tối thiểu là 1.");
      return;
    }

    if (parsed > safeMax) {
      setDraft(String(safeMax));
      onChange(safeMax);
      onLimitMessage?.(`Chỉ còn ${safeMax} sản phẩm trong kho.`);
      return;
    }

    onLimitMessage?.(null);
    setDraft(String(parsed));
    if (parsed !== safeValue) {
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    if (draft.trim() === "") {
      setDraft(String(safeValue));
      onLimitMessage?.(null);
      return;
    }
    const parsed = parseInt(draft, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      commitQuantity(1);
      onLimitMessage?.("Số lượng tối thiểu là 1.");
      return;
    }
    if (parsed > safeMax) {
      commitQuantity(safeMax);
      onLimitMessage?.(`Chỉ còn ${safeMax} sản phẩm trong kho.`);
      return;
    }
    commitQuantity(parsed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (["-", "+", "e", "E", ".", ","].includes(e.key)) {
      e.preventDefault();
      if (e.key === "-") {
        onLimitMessage?.("Không thể nhập số âm.");
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (safeValue >= safeMax) {
        onLimitMessage?.(`Chỉ còn ${safeMax} sản phẩm trong kho.`);
      } else {
        onLimitMessage?.(null);
        commitQuantity(safeValue + 1);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (safeValue <= 1) {
        onLimitMessage?.("Số lượng tối thiểu là 1.");
      } else {
        onLimitMessage?.(null);
        commitQuantity(safeValue - 1);
      }
      return;
    }
    if (e.key === "Enter") {
      e.currentTarget.blur();
    }
  };

  const isSmall = size === "sm";

  return (
    <div
      className={
        isSmall
          ? "inline-flex items-center bg-white border border-stone-200 rounded-md overflow-hidden"
          : "inline-flex items-center bg-white border border-stone-200 rounded-lg overflow-hidden shadow-xs"
      }
    >
      <button
        type="button"
        disabled={safeValue <= 1}
        aria-label={productName ? `Giảm số lượng ${productName}` : "Giảm số lượng"}
        onClick={() => {
          onLimitMessage?.(null);
          commitQuantity(safeValue - 1);
        }}
        className={
          isSmall
            ? "size-6 flex items-center justify-center bg-stone-50 hover:bg-stone-100 text-stone-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            : "size-8 flex items-center justify-center hover:bg-stone-100 text-stone-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        }
      >
        <Minus className={isSmall ? "size-3" : "size-3.5"} />
      </button>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={productName ? `Số lượng ${productName}` : "Số lượng sản phẩm"}
        value={draft}
        onChange={handleInputChange}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        onFocus={(e) => e.currentTarget.select()}
        className={
          isSmall
            ? "w-9 h-6 text-center font-semibold text-xs text-stone-900 bg-transparent border-x border-stone-200 focus:outline-none focus:bg-green-50/60"
            : "w-12 h-8 text-center font-bold text-sm text-stone-900 bg-transparent border-x border-stone-200 focus:outline-none focus:bg-green-50/60"
        }
      />
      <button
        type="button"
        disabled={safeValue >= safeMax}
        aria-label={productName ? `Tăng số lượng ${productName}` : "Tăng số lượng"}
        onClick={() => {
          if (safeValue >= safeMax) {
            onLimitMessage?.(`Chỉ còn ${safeMax} sản phẩm trong kho.`);
            return;
          }
          onLimitMessage?.(null);
          commitQuantity(safeValue + 1);
        }}
        className={
          isSmall
            ? "size-6 flex items-center justify-center bg-stone-50 hover:bg-stone-100 text-stone-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            : "size-8 flex items-center justify-center hover:bg-stone-100 text-stone-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        }
      >
        <Plus className={isSmall ? "size-3" : "size-3.5"} />
      </button>
    </div>
  );
}
