import type { Metadata } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { AIChatWidget } from "@/components/agri/ai-chat-widget";

const beVietnam = Be_Vietnam_Pro({
  variable: "--font-inter",
  subsets: ["latin", "vietnamese"],
  weight: ["300", "400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "AgriSmart - Nông Sản Minh Bạch, Mua Bán An Tâm",
  description:
    "AgriSmart - Nền tảng kết nối người bán/nông dân với người mua nông sản và trái cây minh bạch, an toàn và tiện lợi.",
  keywords: [
    "AgriSmart",
    "nông sản sạch",
    "trái cây tươi",
    "truy xuất nguồn gốc",
    "kiểm định chất lượng",
    "đóng gói nông sản",
  ],
  authors: [{ name: "AgriSmart Team" }],
  icons: { icon: "/icon.svg?v=2", shortcut: "/icon.svg?v=2" },
  openGraph: {
    title: "AgriSmart - Nông Sản Minh Bạch, Mua Bán An Tâm",
    description: "Nền tảng kết nối nông sản và trái cây tươi sạch minh bạch.",
    siteName: "AgriSmart",
    type: "website",
    locale: "vi_VN",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body
        className={`${beVietnam.variable} antialiased bg-background text-foreground`}
      >
        {children}
        <Toaster />
        <AIChatWidget />
      </body>
    </html>
  );
}
