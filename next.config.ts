import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  async headers() {
    const headers = securityHeaders({
      dev: process.env.NODE_ENV === "development",
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL,
    });
    return [{ source: "/:path*", headers }];
  },
  // Every page in this app is per-request data (orders, menus, sessions), so we
  // use the classic dynamic rendering model instead of Cache Components.
  cacheComponents: false,
  // Keeps screen recordings of the demo clean.
  devIndicators: false,
  // Settings can carry a DuitNow QR image (≤ 1 MB, checked in the action) plus the other fields.
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
