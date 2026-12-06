import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: false,
  allowedDevOrigins: ["192.168.33.115"],
  async rewrites() {
    const backend = (process.env.AGRISMART_BACKEND_URL || "http://127.0.0.1:4000").replace(/\/$/, "");
    return [
      { source: "/backend/api/:path*", destination: `${backend}/api/:path*` },
    ];
  },
};

export default nextConfig;
