"use client";

import dynamic from "next/dynamic";

const Room3D = dynamic(() => import("@/components/Room3D"), { ssr: false });

export default function ClientRoom() {
  return <Room3D />;
}
