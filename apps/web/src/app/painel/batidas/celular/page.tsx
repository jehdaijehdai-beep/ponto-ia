import { ArrowLeft, Fingerprint, KeyRound, MapPin, ShieldAlert, Smartphone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TIPOS, type TipoMarcacao } from "@/components/quiosque/tipos";
import { Aviso } from "@/components/ui/aviso";
import { exigirPerfil, OPERAM } from "@/lib/auth/dal";
import { DIA_REGEX, diaNoFuso, formatarDia, somarDias } from "@/lib/batidas";
import { MOTIVOS, ordenarMotivos } from "@/lib/celular-conferencia";

export const metadata: Metadata = { title: "Batidas pelo celular para conferir" };

type Linha = {
  marcacao_id: string;
  funcionario_id: string;
  nome: string;
  filial: string;
  data_hora: string;
  fuso: string;
  tipo: TipoMarcacao;
  confirmacao: "senha" | "digital";
  situacao: string;
  distancia_m: number | null;
  precisao_m: number | null;
  ip_cidade: string | null;
  latitude: number | null;
  longitude: number | null;
  motivos: string[];
};

const metros = (m: number) => (m >= 1000 ? `${(m / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km` : `${m} m`);

export default async function PaginaBatidasCelular({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string; filial?: string }> }) {
  const { supabase, empresa } = await exigirPerfil(OPERAM);
  const sp = await searchParams;
  const hoje = diaNoFuso(new Date());
  const ate = sp.ate && DIA_REGEX.test(sp.ate) && sp.ate <= hoje ? sp.ate : hoje;
  const minimo = somarDias(ate, -92);
  const de = sp.de && DIA_REGEX.test(sp.de) && sp.de <= ate && sp.de >= minimo ? sp.de : somarDias(ate, -29);
  const filialId = sp.filial && /^[0-9a-f-]{36}$/i.test(sp.filial) ? sp.filial : "";

  const [{ data: filiais }, { data, error }] = await Promise.all([
    supabase.from("filiais").select("id, nome").eq("empresa_id", empresa.empresa_id).eq("ativo", true).order("nome"),
    supabase.rpc("batidas_celular_suspeitas", { p_empresa: empresa.empresa_id, p_de: de, p_ate: ate, p_filial: filialId || null }),
  ]);
  const linhas = (data ?? []) as Linha[];
  const fortes = linhas.filter((l) => l.motivos.some((m) => MOTIVOS[m as keyof typeof MOTIVOS]?.forte)).length;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href="/painel/batidas" className="mb-2 inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" /> Batidas
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Smartphone className="size-6" aria-hidden="true" /> Batidas pelo celular para conferir
        </h1>
        <p className="mt-1 max-w-3xl text-muted-foreground">
          Sinais de que a localização pode não ser verdadeira (por exemplo, aplicativo que finge o GPS). A batida continua valendo: a lista só mostra o que vale conversar com o funcionário.
        </p>
      </div>

      <form className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          De
          <input name="de" type="date" defaultValue={de} min={minimo} max={hoje} className="min-h-11 rounded-lg border border-border bg-card px-3 font-normal" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Até
          <input name="ate" type="date" defaultValue={ate} max={hoje} className="min-h-11 rounded-lg border border-border bg-card px-3 font-normal" />
        </label>
        {(filiais?.length ?? 0) > 1 && (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Filial
            <select name="filial" defaultValue={filialId} className="min-h-11 rounded-lg border border-border bg-card px-3 font-normal">
              <option value="">Todas</option>
              {filiais!.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" className="min-h-11 cursor-pointer rounded-lg border border-border bg-card px-4 font-semibold hover:bg-muted">
          Filtrar
        </button>
        <p className="text-sm text-muted-foreground">Até 3 meses por vez.</p>
      </form>

      {error ? (
        <Aviso tipo="erro">Não foi possível carregar a lista agora. Tente de novo.</Aviso>
      ) : linhas.length === 0 ? (
        <Aviso tipo="sucesso">
          Nenhuma batida pelo celular para conferir entre {formatarDia(de, { dateStyle: "short" })} e {formatarDia(ate, { dateStyle: "short" })}.
        </Aviso>
      ) : (
        <>
          <p className="text-sm" role="status">
            <strong>{linhas.length}</strong> {linhas.length === 1 ? "batida para conferir" : "batidas para conferir"}
            {fortes > 0 && (
              <>
                , <strong>{fortes}</strong> com sinal forte de localização falsa
              </>
            )}
            {linhas.length === 500 && " (mostrando as 500 mais recentes)"}.
          </p>
          <ul className="flex flex-col gap-3">
            {linhas.map((l) => {
              const quando = new Date(l.data_hora);
              const hora = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: l.fuso }).format(quando);
              const mes = new Intl.DateTimeFormat("en-CA", { timeZone: l.fuso }).format(quando).slice(0, 7);
              const motivos = ordenarMotivos(l.motivos);
              return (
                <li key={l.marcacao_id} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Link href={`/painel/batidas/funcionario/${l.funcionario_id}?mes=${mes}`} className="font-semibold hover:underline">
                        {l.nome}
                      </Link>
                      <p className="text-sm text-muted-foreground">
                        {TIPOS[l.tipo]?.rotulo ?? l.tipo} · {hora} · {l.filial}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
                      {l.confirmacao === "digital" ? <Fingerprint className="size-3.5" aria-hidden="true" /> : <KeyRound className="size-3.5" aria-hidden="true" />}
                      {l.confirmacao === "digital" ? "digital" : "senha e selfie"}
                    </span>
                  </div>
                  <ul className="flex flex-col gap-1.5">
                    {motivos.map((m) => (
                      <li key={m} className="flex items-start gap-2 text-sm">
                        <ShieldAlert className={`mt-0.5 size-4 shrink-0 ${MOTIVOS[m].forte ? "text-red-700" : "text-orange-700"}`} aria-hidden="true" />
                        <span>
                          <strong>{MOTIVOS[m].rotulo}{MOTIVOS[m].forte ? " (sinal forte)" : ""}.</strong> {MOTIVOS[m].explicacao}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {l.distancia_m !== null && <span>A {metros(l.distancia_m)} da filial</span>}
                    {l.precisao_m !== null && <span>Precisão de {metros(l.precisao_m)}</span>}
                    {l.ip_cidade && <span>Internet em {l.ip_cidade}</span>}
                    {l.latitude !== null && l.longitude !== null && (
                      <a
                        href={`https://www.openstreetmap.org/?mlat=${l.latitude}&mlon=${l.longitude}#map=17/${l.latitude}/${l.longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-1 font-semibold text-primary hover:underline"
                      >
                        <MapPin className="size-3.5" aria-hidden="true" /> Ver no mapa
                      </a>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
