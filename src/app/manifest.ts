import type { MetadataRoute } from "next";

/** Installable dashboard (Add to Home Screen): opens straight on the live orders, full screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OrderBot dashboard",
    short_name: "OrderBot",
    description: "Live chat orders for your shop.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0a4f35",
    theme_color: "#0a4f35",
    icons: [
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
