import type { Metadata } from "next";
import { TextureLab } from "./TextureLab";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Texture Lab — BFNRY", description: "Draw pixel art textures that repeat without seams, then download them." };

export default function TexturesPage() {
  return <TextureLab />;
}
