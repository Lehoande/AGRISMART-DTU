"use client";

import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function PasswordInput({ className, wrapperClassName, ...props }: Omit<ComponentProps<typeof Input>, "type"> & {
  wrapperClassName?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={cn("relative", wrapperClassName)}>
      <Input {...props} type={visible ? "text" : "password"} className={cn("pr-12", className)} />
      <button type="button" onClick={() => setVisible(value => !value)}
        aria-label={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-md text-stone-500 hover:text-stone-800 focus-visible:ring-2 focus-visible:ring-green-600">
        {visible ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
      </button>
    </div>
  );
}
