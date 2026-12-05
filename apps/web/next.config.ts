import type { NextConfig } from "next";

// Cabeçalhos de segurança fixos. A CSP (com nonce por requisição) é definida em src/proxy.ts.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  // Painel 100% autenticado e com CSP por nonce: todas as páginas são dinâmicas.
  poweredByHeader: false,
  experimental: {
    // Logo + imagem de fundo (até 1 MB cada) + margem do multipart.
    serverActions: { bodySizeLimit: "2.5mb" },
  },
  turbopack: {
    // Reconhecimento facial: sempre a versão de navegador (a de Node exige o TensorFlow nativo).
    // O pacote não exporta esse arquivo pelo caminho do pacote, por isso o caminho relativo.
    resolveAlias: {
      "@vladmandic/human": "./node_modules/@vladmandic/human/dist/human.esm.js",
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Câmera liberada SOMENTE na tela do quiosque (selfie e rosto) e na ficha do funcionário (cadastro do rosto pelo RH).
      {
        source: "/quiosque",
        headers: [{ key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" }],
      },
      {
        source: "/painel/funcionarios/:id",
        headers: [{ key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" }],
      },
    ];
  },
};

export default nextConfig;
