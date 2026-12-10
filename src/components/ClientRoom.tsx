"use client";

import dynamic from "next/dynamic";

const SnowFight = dynamic(() => import("@/components/SnowFight"), { ssr: false });

export default function ClientRoom() {
  return <SnowFight />;
}
