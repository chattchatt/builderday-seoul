import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room Santa 🎅 — look around the room in 3D, send gifts by reindeer",
  description:
    "Builder Day Seoul in 3D. Sit where you really are, hold up your phone to look around, and send gifts by reindeer to anyone online. Secret Santa mode included. Live on Supabase Realtime.",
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
