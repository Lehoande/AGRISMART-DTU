import type { NextConfig } from "next";

const isVercel = process.env.VERCEL === "1";
const configuredBackend = process.env.AGRISMART_BACKEND_URL?.trim();

if (isVercel && !configuredBackend) {
  throw new Error("Set AGRISMART_BACKEND_URL to the deployed HTTPS AgriSmart API origin in Vercel.");
}

const backend = (configuredBackend || "http://127.0.0.1:4000").replace(/\/+$/, "");
let backendUrl: URL;
try {
  backendUrl = new URL(backend);
} catch {
  throw new Error("AGRISMART_BACKEND_URL must be an absolute HTTP(S) URL.");
}

if (!["http:", "https:"].includes(backendUrl.protocol) || backendUrl.username || backendUrl.password) {
  throw new Error("AGRISMART_BACKEND_URL must be an HTTP(S) URL without embedded credentials.");
}

const isLocalBackend = ["localhost", "127.0.0.1", "::1"].includes(backendUrl.hostname.replace(/^\[|\]$/g, ""));
if (isVercel && (backendUrl.protocol !== "https:" || isLocalBackend)) {
  throw new Error("AGRISMART_BACKEND_URL on Vercel must use HTTPS and point to a deployed API, not localhost.");
}

const nextConfig: NextConfig = {
  reactStrictMode: false,
  allowedDevOrigins: ["192.168.1.170", "192.168.11.240", "192.168.110.53", "192.168.33.115"],
  async rewrites() {
    return [
      { source: "/backend/api/:path*", destination: `${backend}/api/:path*` },
    ];
  },
};

export default nextConfig;
