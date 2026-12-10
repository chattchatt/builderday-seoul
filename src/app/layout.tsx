import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room Santa 🎅 — send a gift by reindeer to anyone in this room",
  description:
    "Tap your seat on the Builder Day Seoul map (AB180, 20F) and send gifts by reindeer to anyone online right now. Go secret Santa if you like. Live on Supabase Realtime.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#0e1626",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
