import type { MetadataRoute } from "next";

// Permite instalar o painel na tela inicial do celular (necessário para notificações no iPhone).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Ponto.IA — Painel",
    short_name: "Ponto.IA",
    description: "Painel de gestão de ponto e notificações das batidas.",
    start_url: "/painel",
    scope: "/",
    display: "standalone",
    background_color: "#F8FAFC",
    theme_color: "#0b4d31",
    lang: "pt-BR",
    icons: [
      { src: "/icone-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icone-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icone-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
