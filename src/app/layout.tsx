import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Snowball Room ❄️ — this room in 3D: walk around and snowball everyone",
  description:
    "The Builder Day Seoul room rebuilt in 3D, and it is snowing. Spawn, walk with arrow keys or the on-screen pad, and snowball the roaming bots and everyone online. Live on Supabase Realtime.",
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
