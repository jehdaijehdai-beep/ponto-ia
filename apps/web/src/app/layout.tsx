import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { connection } from "next/server";
import { DefinicoesLogo } from "@/components/marca/logo";
import "./globals.css";

// next/font baixa a fonte no build e serve do próprio domínio (CSP font-src 'self').
const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Ponto.IA", template: "%s · Ponto.IA" },
  description: "Ponto eletrônico inteligente (REP-P) para empresas.",
  robots: { index: false, follow: false },
  icons: { icon: "/icone-192.png", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Ponto.IA", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b4d31",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // CSP com nonce por requisição exige renderização dinâmica em todas as páginas.
  await connection();
  return (
    <html lang="pt-BR" className={jakarta.variable}>
      <body className="min-h-dvh antialiased">
        <DefinicoesLogo />
        {children}
      </body>
    </html>
  );
}
