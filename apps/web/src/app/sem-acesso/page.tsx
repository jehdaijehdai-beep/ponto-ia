import type { Metadata } from "next";
import { sair } from "@/app/login/actions";
import { LoginShell } from "@/components/login/login-shell";
import { Aviso } from "@/components/ui/aviso";
import { exigirUsuario } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Sem acesso" };

export default async function PaginaSemAcesso() {
  await exigirUsuario();
  return (
    <LoginShell branding={null} titulo="Sem acesso a empresas">
      <Aviso tipo="alerta">
        Sua conta não está vinculada a nenhuma empresa ativa. Peça ao administrador da sua empresa para enviar um
        convite.
      </Aviso>
      <form action={sair} className="mt-6">
        <button type="submit" className="min-h-11 w-full cursor-pointer rounded-lg border border-border font-semibold hover:bg-muted">
          Sair
        </button>
      </form>
    </LoginShell>
  );
}
