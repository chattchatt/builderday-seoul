import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room Santa 🎅 — a snowy 3D copy of this room: throw snowballs, send gifts",
  description:
    "Builder Day Seoul in 3D, and it is snowing. Sit where you really are, hold up your phone to look around, then throw snowballs or send gifts by reindeer to anyone online. Live on Supabase Realtime.",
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
