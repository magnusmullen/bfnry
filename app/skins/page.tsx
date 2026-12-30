import type { Metadata } from "next";
import { SkinLab } from "./SkinLab";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Skin Lab — BFNRY", description: "Paint your own Minecraft skin in 3D, then download it." };

export default function SkinsPage() {
  return <SkinLab />;
}
