import { EsqueletoPagina } from "@/components/ui/esqueleto";

/** Resposta imediata ao trocar de tela no Meu ponto. */
export default function CarregandoPortal() {
  return (
    <div className="mx-auto w-full max-w-lg px-4 py-6">
      <EsqueletoPagina cartoes={2} linhas={5} />
    </div>
  );
}
