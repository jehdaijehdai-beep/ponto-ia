import { ArrowLeftRight, KeyRound, LogOut } from "lucide-react";
import Link from "next/link";
import { sair } from "@/app/login/actions";
import { LogoPontoIA } from "@/components/marca/logo";
import { NavPainel, type GrupoMenu, type ItemMenu } from "@/components/painel/nav-painel";
import { exigirPainel, PODE_GERENCIAR, type PerfilUsuario } from "@/lib/auth/dal";
import { obterBranding } from "@/lib/branding";
import { meuPlano } from "@/lib/plano";

const ROTULO_PERFIL = { dono: "Dono", admin: "Administrador", rh: "RH", gestor: "Gestor", contador: "Contador" } as const;

/** Menu agrupado por perfil. O contador só consulta (batidas, horas, fechamento, fiscalização e feriados). */
function menuDo(perfil: PerfilUsuario): GrupoMenu[] {
  const ve = (lista: PerfilUsuario[], item: ItemMenu) => (lista.includes(perfil) ? [item] : []);
  const rh: PerfilUsuario[] = ["dono", "admin", "rh"];
  if (perfil === "contador") {
    return [
      { titulo: "Dia a dia", itens: [{ href: "/painel", rotulo: "Visão geral", icone: "visao" }, { href: "/painel/batidas", rotulo: "Batidas", icone: "batidas" }] },
      {
        titulo: "Horas",
        itens: [
          { href: "/painel/horas", rotulo: "Horas do mês", icone: "horas" },
          { href: "/painel/banco-horas", rotulo: "Banco de horas", icone: "banco" },
          { href: "/painel/fechamento", rotulo: "Fechamento", icone: "fechamento" },
          { href: "/painel/fiscalizacao", rotulo: "Fiscalização", icone: "fiscalizacao" },
        ],
      },
      { titulo: "Consulta", itens: [{ href: "/painel/feriados", rotulo: "Feriados", icone: "feriados" }] },
    ];
  }
  return [
    {
      titulo: "Dia a dia",
      itens: [
        { href: "/painel", rotulo: "Visão geral", icone: "visao" },
        { href: "/painel/batidas", rotulo: "Batidas", icone: "batidas" },
        { href: "/painel/escala", rotulo: "Escala", icone: "escala" },
        { href: "/painel/atestados", rotulo: "Atestados e correções", icone: "atestados" },
      ],
    },
    {
      titulo: "Horas",
      itens: [
        { href: "/painel/horas", rotulo: "Horas do mês", icone: "horas" },
        { href: "/painel/banco-horas", rotulo: "Banco de horas", icone: "banco" },
        ...ve(rh, { href: "/painel/fechamento", rotulo: "Fechamento", icone: "fechamento" }),
        ...ve(rh, { href: "/painel/fiscalizacao", rotulo: "Fiscalização", icone: "fiscalizacao" }),
      ],
    },
    {
      titulo: "Pessoas",
      itens: [{ href: "/painel/funcionarios", rotulo: "Funcionários", icone: "funcionarios" }, ...ve(PODE_GERENCIAR, { href: "/painel/equipe", rotulo: "Equipe do painel", icone: "equipe" })],
    },
    {
      titulo: "Configurações",
      itens: [
        ...ve(PODE_GERENCIAR, { href: "/painel/filiais", rotulo: "Filiais", icone: "filiais" }),
        { href: "/painel/tablets", rotulo: "Tablets", icone: "tablets" },
        { href: "/painel/feriados", rotulo: "Feriados", icone: "feriados" },
        ...ve(rh, { href: "/painel/adequacao", rotulo: "Regras e EC 141", icone: "adequacao" }),
        { href: "/painel/notificacoes", rotulo: "Notificações", icone: "notificacoes" },
        ...ve(PODE_GERENCIAR, { href: "/painel/whatsapp", rotulo: "WhatsApp", icone: "whatsapp" }),
        ...ve(PODE_GERENCIAR, { href: "/painel/aparencia", rotulo: "Aparência da empresa", icone: "aparencia" }),
      ],
    },
  ];
}

/** Conta suspensa pela Evolution: só o aviso, os fechamentos e os arquivos da fiscalização. */
function menuSuspensa(perfil: PerfilUsuario, cancelada: boolean): GrupoMenu[] {
  const docs: PerfilUsuario[] = ["dono", "admin", "rh", "contador"];
  return [
    {
      titulo: cancelada ? "Conta cancelada" : "Conta suspensa",
      itens: [
        { href: "/painel/conta-suspensa", rotulo: "Situação da conta", icone: "visao" },
        ...(docs.includes(perfil)
          ? ([
              { href: "/painel/fechamento", rotulo: "Fechamento", icone: "fechamento" },
              { href: "/painel/fiscalizacao", rotulo: "Fiscalização", icone: "fiscalizacao" },
            ] as ItemMenu[])
          : []),
      ],
    },
  ];
}

const ATALHOS: ItemMenu[] = [
  { href: "/painel", rotulo: "Início", icone: "visao" },
  { href: "/painel/batidas", rotulo: "Batidas", icone: "batidas" },
  { href: "/painel/horas", rotulo: "Horas", icone: "horas" },
  { href: "/painel/atestados", rotulo: "Atestados", icone: "atestados" },
];
const ATALHOS_CONTADOR: ItemMenu[] = [ATALHOS[0], ATALHOS[1], ATALHOS[2], { href: "/painel/fechamento", rotulo: "Fechamento", icone: "fechamento" }];

const itemConta = "flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-sm font-medium text-lateral-texto hover:bg-lateral-hover hover:text-white";

export default async function LayoutPainel({ children }: { children: React.ReactNode }) {
  const { empresa, empresas, email } = await exigirPainel({ permitirSuspensa: true });

  // As cores do painel são sempre as do Ponto.IA. Com a Aparência liberada no plano e logo enviado,
  // o topo do menu mostra a logo da empresa (o Ponto.IA vai para o rodapé do menu).
  const branding = empresa.slug ? await obterBranding(empresa.slug) : null;
  const logoEmpresa = branding?.logoUrl ?? null;
  const marca = logoEmpresa ? (
    <Link href="/painel" className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg" aria-label={`${empresa.nome_exibicao}, visão geral`}>
      {/* Fundo branco: a logo da empresa aparece bem sobre o menu escuro, seja ela clara ou escura. */}
      <span className="flex h-11 max-w-28 shrink-0 items-center justify-center rounded-lg bg-white px-1.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoEmpresa} alt="" className="max-h-9 w-auto max-w-full object-contain" />
      </span>
      <span className="block min-w-0 truncate text-sm leading-tight font-semibold text-white">{empresa.nome_exibicao}</span>
    </Link>
  ) : (
    <Link href="/painel" className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg" aria-label={`Ponto.IA — ${empresa.nome_exibicao}, visão geral`}>
      <LogoPontoIA className="size-9 shrink-0" />
      <span className="min-w-0">
        <span className="block text-[15px] leading-tight font-bold text-white">
          Ponto<span className="text-lima">.IA</span>
        </span>
        <span className="block truncate text-xs leading-tight text-lateral-texto">{empresa.nome_exibicao}</span>
      </span>
    </Link>
  );

  const conta = (
    <div className="flex flex-col gap-0.5">
      <p className="truncate px-3 pb-1.5 text-xs text-lateral-texto/70" title={email}>
        {ROTULO_PERFIL[empresa.perfil]} · {email}
      </p>
      {empresas.length > 1 && (
        <Link href="/escolher-empresa" className={itemConta}>
          <ArrowLeftRight className="size-[18px]" aria-hidden="true" /> Trocar empresa
        </Link>
      )}
      <Link href="/painel/sessoes" className={itemConta}>
        <KeyRound className="size-[18px]" aria-hidden="true" /> Minhas sessões
      </Link>
      <form action={sair}>
        <button type="submit" className={itemConta}>
          <LogOut className="size-[18px]" aria-hidden="true" /> Sair
        </button>
      </form>
      {logoEmpresa && (
        <p className="flex items-center gap-1.5 px-3 pt-2 text-[11px] text-lateral-texto/70">
          <LogoPontoIA className="size-4 shrink-0" /> Tecnologia{" "}
          <span className="font-semibold text-lateral-texto">
            Ponto<span className="text-lima">.IA</span>
          </span>
        </p>
      )}
    </div>
  );

  const suspensa = empresa.status !== "ativa";
  const plano = await meuPlano(empresa.empresa_id);
  // Módulos fora do plano saem do menu (a tela também avisa, se alguém abrir pelo endereço).
  const foraDoPlano = new Set([...(plano && !plano.whatsapp ? ["/painel/whatsapp"] : []), ...(plano && !plano.aparencia ? ["/painel/aparencia"] : [])]);
  const grupos = (suspensa ? menuSuspensa(empresa.perfil, empresa.status === "cancelada") : menuDo(empresa.perfil)).map((g) => ({ ...g, itens: g.itens.filter((i) => !foraDoPlano.has(i.href)) }));
  const atalhos = suspensa ? grupos[0].itens : empresa.perfil === "contador" ? ATALHOS_CONTADOR : ATALHOS;

  return (
    <div className="min-h-dvh">
      <NavPainel grupos={grupos} atalhos={atalhos} marca={marca} conta={conta} />
      <div className="lg:pl-64">
        <main className="mx-auto max-w-7xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 lg:px-8 lg:pb-10 print:p-0">{children}</main>
      </div>
    </div>
  );
}
