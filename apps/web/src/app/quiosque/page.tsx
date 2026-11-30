import type { Metadata, Viewport } from "next";
import { Quiosque } from "@/components/quiosque/quiosque";

export const metadata: Metadata = { title: "Registro de ponto" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false };

// Tela do tablet. Sem login de usuário: o tablet se identifica pelo token do pareamento.
export default function PaginaQuiosque() {
  return <Quiosque />;
}
