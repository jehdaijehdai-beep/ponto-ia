import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { slugDoHost } from "@/lib/tenant";

// Rotas que exigem usuário logado (checagem otimista; a autorização real
// acontece no servidor via DAL + RLS no banco).
const ROTAS_PROTEGIDAS = ["/painel", "/evolution", "/escolher-empresa", "/login/2fa", "/redefinir-senha"];

function montarCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV === "development";
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const turnstile = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ? " https://challenges.cloudflare.com" : "";
  return `
    default-src 'self';
    script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}${turnstile};
    style-src 'self' 'unsafe-inline';
    img-src 'self' blob: data: ${supabase};
    font-src 'self';
    connect-src 'self' ${supabase}${isDev ? " ws: wss:" : ""}${turnstile};
    frame-src 'self'${turnstile};
    object-src 'none';
    base-uri 'self';
    form-action 'self';
    frame-ancestors 'none';
    ${isDev ? "" : "upgrade-insecure-requests;"}
  `
    .replace(/\s{2,}/g, " ")
    .trim();
}

export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = montarCsp(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  // Nunca confiar num x-empresa-slug vindo do cliente.
  requestHeaders.delete("x-empresa-slug");
  const slug = slugDoHost(request.headers.get("host"), process.env.NEXT_PUBLIC_APP_DOMAIN ?? "");
  if (slug) requestHeaders.set("x-empresa-slug", slug);

  const criarResposta = () => NextResponse.next({ request: { headers: requestHeaders } });
  let response = criarResposta();

  // Renova a sessão do Supabase (tokens curtos de 15 min).
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          requestHeaders.set("cookie", request.cookies.toString());
          response = criarResposta();
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
        },
      },
    },
  );

  const { data } = await supabase.auth.getClaims();
  const logado = !!data?.claims?.sub;

  const { pathname } = request.nextUrl;
  // Portal do funcionário: tudo em /meu-ponto exige login, menos a entrada e o link de primeiro acesso.
  const portalProtegido =
    (pathname === "/meu-ponto" || pathname.startsWith("/meu-ponto/")) &&
    !pathname.startsWith("/meu-ponto/entrar") &&
    !pathname.startsWith("/meu-ponto/primeiro-acesso/");
  if (!logado && (portalProtegido || ROTAS_PROTEGIDAS.some((r) => pathname === r || pathname.startsWith(`${r}/`)))) {
    const url = request.nextUrl.clone();
    url.pathname = portalProtegido ? "/meu-ponto/entrar" : "/login";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    redirect.headers.set("Content-Security-Policy", csp);
    return redirect;
  }

  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|webp|svg|ico|woff2?)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
