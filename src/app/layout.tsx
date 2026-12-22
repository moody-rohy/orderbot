import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "OrderBot — chat ordering for Malaysian SMEs",
  description:
    "Customers order on Telegram or WhatsApp in English or Bahasa Melayu; owners see every order live on a dashboard.",
  // Installed on a phone's home screen (see app/manifest.ts).
  appleWebApp: { capable: true, title: "OrderBot", statusBarStyle: "black-translucent" },
  icons: { icon: { url: "/icon.svg", type: "image/svg+xml", sizes: "any" }, apple: "/pwa-icon/192" },
};

export const viewport: Viewport = { themeColor: "#0a4f35" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
