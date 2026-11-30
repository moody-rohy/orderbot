import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "OrderBot — chat ordering for Malaysian SMEs",
  description:
    "Customers order on Telegram or WhatsApp in English or Bahasa Melayu; owners see every order live on a dashboard.",
};

export const viewport: Viewport = { themeColor: "#15803d" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
