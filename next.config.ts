import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
