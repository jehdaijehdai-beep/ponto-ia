import { Clock3, ShieldCheck } from "lucide-react";
import { LogoPontoIA } from "@/components/marca/logo";
import type { Branding } from "@/lib/branding";

type Props = {
  branding: Branding | null;
  titulo: string;
  subtitulo?: string;
  children: React.ReactNode;
};

/**
 * Layout das telas de autenticação.
 * Desktop: marca da empresa à esquerda, formulário à direita.
 * Celular: uma coluna, logo no topo.
 */
export function LoginShell({ branding, titulo, subtitulo, children }: Props) {
  const estiloMarca = branding
    ? ({ "--marca": branding.corPrimaria, "--marca-texto": branding.corTextoPrimaria } as React.CSSProperties)
    : undefined;
  const nome = branding?.nome ?? "Ponto.IA";
  const mensagem = branding?.mensagem ?? "Ponto eletrônico inteligente, seguro e dentro da lei.";

  return (
    <div style={estiloMarca} className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Painel da marca */}
      <aside
        className="relative hidden overflow-hidden bg-primary text-on-primary lg:flex lg:flex-col lg:justify-between lg:p-12"
        aria-label={`Marca ${nome}`}
      >
        {branding?.fundoUrl && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={branding.fundoUrl} alt="" className="absolute inset-0 size-full object-cover" />
            <div className="absolute inset-0 bg-primary/80" aria-hidden="true" />
          </>
        )}
        <div className="relative">
          <Logo branding={branding} grande />
        </div>
        <div className="relative max-w-md">
          <p className="text-3xl leading-tight font-semibold text-balance">{mensagem}</p>
        </div>
        <p className="relative flex items-center gap-2 text-sm opacity-90">
          <ShieldCheck className="size-4" aria-hidden="true" />
          Conexão protegida · Ponto.IA
        </p>
      </aside>

      {/* Formulário */}
      <main className="flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo branding={branding} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{titulo}</h1>
          {subtitulo && <p className="mt-2 text-[15px] text-muted-foreground">{subtitulo}</p>}
          <div className="mt-8">{children}</div>
          {branding && (
            <p className="mt-10 text-center text-xs text-muted-foreground">
              Tecnologia <span className="font-semibold">Ponto.IA</span>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

function Logo({ branding, grande }: { branding: Branding | null; grande?: boolean }) {
  if (branding?.logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={branding.logoUrl}
        alt={branding.nome}
        className={grande ? "h-14 w-auto max-w-[240px] object-contain" : "h-10 w-auto max-w-[180px] object-contain"}
      />
    );
  }
  if (!branding) {
    // Login do próprio Ponto.IA (sem empresa no endereço): a marca do Ponto.IA.
    return (
      <div className="flex items-center gap-3">
        <LogoPontoIA className={grande ? "size-12" : "size-10"} />
        <span className={`font-bold tracking-tight ${grande ? "text-2xl" : "text-xl text-foreground"}`}>Ponto.IA</span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3">
      <span
        className={`flex items-center justify-center rounded-xl ${
          grande ? "size-12 bg-on-primary/15" : "size-10 bg-primary text-on-primary"
        }`}
      >
        <Clock3 className={grande ? "size-7" : "size-6"} aria-hidden="true" />
      </span>
      <span className={`font-bold tracking-tight ${grande ? "text-2xl" : "text-xl text-foreground"}`}>
        {branding?.nome ?? "Ponto.IA"}
      </span>
    </div>
  );
}
