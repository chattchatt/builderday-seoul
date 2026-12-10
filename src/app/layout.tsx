import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "이 방의 산타 🎅 — 지금 접속한 사람에게 루돌프로 선물 보내기",
  description:
    "Builder Day 서울 AB180 20층 지도에 내 자리를 찍고, 지금 접속한 사람에게 루돌프로 선물을 보내세요. 몰래 산타도 돼요. Supabase Realtime으로 실시간.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#0e1626",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
