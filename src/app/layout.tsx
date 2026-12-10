import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "룸드롭 — 이 방 아무에게나 짤 날리기",
  description:
    "Builder Day 서울 AB180 20층 지도에 내 자리를 찍고, 아이폰·안드로이드 상관없이 이 방 사람에게 짤을 드롭하세요. Supabase Realtime으로 실시간.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#14161a",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
