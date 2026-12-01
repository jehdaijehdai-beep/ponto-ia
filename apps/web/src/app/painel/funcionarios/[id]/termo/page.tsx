import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BotaoImprimir } from "@/components/funcionarios/botao-imprimir";
import { exigirPerfil } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Termo de consentimento" };

function formatarCnpj(c: string) {
  return c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c;
}

/** Termo de consentimento para uso da imagem (LGPD, art. 11) — para imprimir e assinar. */
export default async function TermoConsentimento({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, empresa } = await exigirPerfil(["dono", "admin", "rh"]);

  const [{ data: f }, { data: e }, { data: versao }] = await Promise.all([
    supabase.from("funcionarios").select("nome, cpf_mascarado").eq("id", id).eq("empresa_id", empresa.empresa_id).maybeSingle(),
    supabase.from("empresas").select("razao_social, cnpj").eq("id", empresa.empresa_id).single(),
    supabase.rpc("versao_termo_imagem"),
  ]);
  if (!f || !e) notFound();

  return (
    <article className="mx-auto max-w-3xl rounded-xl border border-border bg-white p-8 text-[15px] leading-relaxed text-slate-900 print:border-0 print:p-0">
      <div className="mb-6 flex justify-end print:hidden">
        <BotaoImprimir />
      </div>
      <h1 className="text-center text-xl font-bold">TERMO DE CONSENTIMENTO PARA USO DE IMAGEM NO REGISTRO DE PONTO</h1>
      <p className="mt-1 text-center text-sm text-slate-600">Lei Geral de Proteção de Dados — Lei nº 13.709/2018 · versão {String(versao)}</p>

      <section className="mt-8 space-y-4">
        <p>
          Eu, <strong>{f.nome}</strong>, CPF {f.cpf_mascarado}, empregado(a) de <strong>{e.razao_social}</strong>, CNPJ{" "}
          {formatarCnpj(e.cnpj)} (&quot;Empresa&quot;), declaro que fui informado(a) de forma clara sobre o tratamento da minha
          imagem facial, que é dado pessoal sensível, e <strong>autorizo</strong> o seu uso nas condições abaixo.
        </p>
        <h2 className="font-bold">1. Finalidade</h2>
        <p>
          A foto de cadastro e as fotos tiradas no momento de cada registro de ponto serão usadas <strong>exclusivamente</strong> para
          confirmar a minha identidade nas marcações de ponto e prevenir fraudes (por exemplo, um colega registrando o ponto no meu
          lugar). Futuramente poderão ser usadas para reconhecimento facial no tablet de ponto, com a mesma finalidade.
        </p>
        <h2 className="font-bold">2. Alternativa sem imagem</h2>
        <p>
          Este consentimento é <strong>opcional</strong>. Se eu não autorizar, continuo registrando o ponto normalmente por PIN, sem
          qualquer prejuízo ou penalidade.
        </p>
        <h2 className="font-bold">3. Quem acessa e como é protegido</h2>
        <p>
          As imagens ficam armazenadas de forma criptografada e privada no sistema Ponto.IA (operador dos dados), em servidores no
          Brasil. Somente pessoas autorizadas da Empresa (RH, gestores e administradores) podem visualizá-las, e cada visualização
          fica registrada. As imagens não serão compartilhadas com terceiros nem usadas para outra finalidade.
        </p>
        <h2 className="font-bold">4. Prazo de guarda</h2>
        <p>
          As fotos dos registros de ponto são guardadas pelo mesmo prazo legal dos registros de jornada. A foto de cadastro é apagada
          quando eu revogar este consentimento ou quando o meu contrato de trabalho terminar e não houver mais obrigação legal de guarda.
        </p>
        <h2 className="font-bold">5. Meus direitos</h2>
        <p>
          Posso, a qualquer momento e sem custo, revogar este consentimento, pedir acesso às minhas imagens ou a correção dos meus dados,
          procurando o RH da Empresa. A revogação apaga a foto de cadastro e não afeta os registros feitos antes dela.
        </p>
      </section>

      <section className="mt-10 space-y-8">
        <p>Marque uma opção:</p>
        <p>( &nbsp; ) <strong>AUTORIZO</strong> o uso da minha imagem nas condições acima.</p>
        <p>( &nbsp; ) <strong>NÃO AUTORIZO</strong> — vou registrar o ponto apenas por PIN.</p>
        <p className="pt-6">Local e data: ______________________________, ____/____/________</p>
        <div className="grid gap-10 pt-8 sm:grid-cols-2">
          <div className="border-t border-slate-900 pt-2 text-center text-sm">
            {f.nome}
            <br />
            Assinatura do(a) empregado(a)
          </div>
          <div className="border-t border-slate-900 pt-2 text-center text-sm">
            {e.razao_social}
            <br />
            Responsável pela Empresa
          </div>
        </div>
      </section>
      <p className="mt-10 text-xs text-slate-500">
        Modelo fornecido pelo Ponto.IA. Recomenda-se a revisão pelo jurídico da Empresa e a conferência com a convenção coletiva.
      </p>
    </article>
  );
}
