/** Textos dos planos (puros: usados no servidor e no navegador). */
type Limites = { limite_funcionarios: number | null; limite_filiais: number | null; limite_tablets: number | null; whatsapp: boolean; aparencia: boolean; biometria?: boolean };

const qtd = (n: number | null, um: string, varios: string) => (n === null ? `${varios} sem limite` : `até ${n} ${n === 1 ? um : varios}`);

export function resumoPlano(p: Limites): string {
  const lista = [p.whatsapp && "WhatsApp", p.aparencia && "login personalizado", p.biometria && "biometria facial"].filter(Boolean) as string[];
  const modulos = lista.length > 1 ? `${lista.slice(0, -1).join(", ")} e ${lista.at(-1)}` : (lista[0] ?? "");
  return [qtd(p.limite_funcionarios, "funcionário", "funcionários"), qtd(p.limite_filiais, "filial", "filiais"), qtd(p.limite_tablets, "tablet", "tablets"), modulos ? `com ${modulos}` : "sem módulos extras"].join(", ");
}
