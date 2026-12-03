"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

type FoodSafetyPreviewModalProps = {
  preview: { url: string; mimeType: string; title: string } | null;
  onClose: () => void;
};

/**
 * Displays a fetched Blob URL for a food safety certificate (image or PDF) and revokes it on close.
 */
export function FoodSafetyPreviewModal({ preview, onClose }: FoodSafetyPreviewModalProps) {
  useEffect(() => {
    const url = preview?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [preview?.url]);

  if (!preview) return null;

  const isPdf = preview.mimeType === "application/pdf";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="relative flex w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <h3 className="font-bold text-stone-900 truncate">{preview.title}</h3>
          <Button type="button" size="sm" variant="ghost" onClick={onClose} aria-label="Đóng xem trước">
            <X className="size-4" />
          </Button>
        </div>
        <div className="flex-1 overflow-auto bg-stone-100 p-4 flex items-center justify-center">
          {isPdf ? (
            <iframe
              src={preview.url}
              title={preview.title}
              className="h-[72vh] w-full rounded-lg border bg-white"
            />
          ) : (
            <img
              src={preview.url}
              alt={preview.title}
              className="max-h-[72vh] max-w-full rounded-lg object-contain shadow"
            />
          )}
        </div>
      </div>
    </div>
  );
}
