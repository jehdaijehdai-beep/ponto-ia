import { Camera, KeyRound, List, ScanFace } from "lucide-react";
import type { Metadata } from "next";
import { TIPOS, type TipoMarcacao } from "@/components/quiosque/tipos";
import { exigirPainel } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Batidas" };

const METODO = {
  pin: { rotulo: "PIN", icone: KeyRound },
  nome_foto: { rotulo: "Nome + foto", icone: List },
  facial: { rotulo: "Facial", icone: ScanFace },
  qr: { rotulo: "QR Code", icone: KeyRound },
} as const;

type Linha = {
  id: string;
  nsr: number;
  tipo: TipoMarcacao;
  data_hora: string;
  fuso: string;
  metodo_identificacao: keyof typeof METODO;
  foto_path: string | null;
  filial_id: string;
  funcionarios: { nome: string } | null;
  dispositivos: { nome: string } | null;
};

export default async function PaginaBatidas({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  const { supabase, empresa, usuarioId } = await exigirPainel();
  const { dia: diaParam } = await searchParams;
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const dia = diaParam && /^\d{4}-\d{2}-\d{2}$/.test(diaParam) ? diaParam : hoje;

  // Janela larga (UTC-5 a UTC-2) para cobrir os fusos do Brasil; o filtro exato é feito abaixo.
  const inicio = new Date(`${dia}T00:00:00-02:00`).toISOString();
  const fim = new Date(`${dia}T23:59:59-05:00`).toISOString();

  const { data, error } = await supabase
    .from("marcacoes")
    .select("id, nsr, tipo, data_hora, fuso, metodo_identificacao, foto_path, filial_id, funcionarios(nome), dispositivos(nome)")
    .eq("empresa_id", empresa.empresa_id)
    .gte("data_hora", inicio)
    .lte("data_hora", fim)
    .order("data_hora", { ascending: false })
    .limit(500);

  const batidas = ((data ?? []) as unknown as Linha[]).filter(
    (b) => new Intl.DateTimeFormat("en-CA", { timeZone: b.fuso }).format(new Date(b.data_hora)) === dia,
  );

  // Fotos: links assinados de 5 minutos (bucket privado; o Storage confere a filial).
  const caminhos = batidas.map((b) => b.foto_path).filter((p): p is string => !!p);
  const urls = new Map<string, string>();
  if (caminhos.length) {
    const { data: assinadas } = await supabase.storage.from("selfies").createSignedUrls(caminhos, 300);
    for (const a of assinadas ?? []) if (a.path && a.signedUrl) urls.set(a.path, a.signedUrl);
    // LGPD: registra quem visualizou fotos de funcionários.
    await supabase.from("log_acesso_dados").insert({
      empresa_id: empresa.empresa_id,
      usuario_id: usuarioId,
      entidade: "marcacoes.foto",
      entidade_id: dia,
      campo: `${caminhos.length} foto(s)`,
      motivo: "Conferência de batidas no painel",
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Batidas</h1>
          <p className="mt-1 text-muted-foreground">
            {batidas.length} registro(s) em {new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${dia}T12:00:00Z`))}
          </p>
        </div>
        <form className="flex items-end gap-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="dia" className="text-sm font-medium">Dia</label>
            <input id="dia" name="dia" type="date" defaultValue={dia} max={hoje} className="min-h-11 rounded-lg border border-border bg-card px-3" />
          </div>
          <button type="submit" className="min-h-11 cursor-pointer rounded-lg border border-border bg-card px-4 font-semibold hover:bg-muted">
            Ver
          </button>
        </form>
      </div>

      {error && <p className="text-destructive">Não foi possível carregar as batidas.</p>}

      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {batidas.map((b) => {
          const tipo = TIPOS[b.tipo];
          const Icone = tipo.icone;
          const metodo = METODO[b.metodo_identificacao] ?? METODO.pin;
          const IconeMetodo = metodo.icone;
          const quando = new Date(b.data_hora);
          const foto = b.foto_path ? urls.get(b.foto_path) : undefined;
          return (
            <li key={b.id} className="flex gap-4 rounded-xl border border-border bg-card p-4">
              <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                {foto ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={foto} alt={`Foto de ${b.funcionarios?.nome ?? "funcionário"} na batida NSR ${b.nsr}`} className="size-full object-cover" />
                ) : (
                  <Camera className="size-7 text-muted-foreground" aria-label="Sem foto" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{b.funcionarios?.nome ?? "—"}</p>
                <p className="mt-1 flex items-center gap-2">
                  <span style={{ backgroundColor: tipo.cor }} className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold text-white uppercase">
                    <Icone className="size-3.5" aria-hidden="true" /> {tipo.rotulo}
                  </span>
                  <span className="text-lg font-bold tabular-nums">
                    {new Intl.DateTimeFormat("pt-BR", { timeStyle: "medium", timeZone: b.fuso }).format(quando)}
                  </span>
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span>{new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", timeZone: b.fuso }).format(quando)}</span>
                  <span>· NSR {b.nsr}</span>
                  <span className="inline-flex items-center gap-1">
                    · <IconeMetodo className="size-3" aria-hidden="true" /> {metodo.rotulo}
                  </span>
                  {b.dispositivos?.nome && <span>· {b.dispositivos.nome}</span>}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      {batidas.length === 0 && !error && (
        <p className="rounded-xl border border-border bg-card px-5 py-10 text-center text-muted-foreground">Nenhuma batida neste dia.</p>
      )}
    </div>
  );
}
