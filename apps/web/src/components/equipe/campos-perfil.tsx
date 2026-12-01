"use client";

import { useState } from "react";
import { DESCRICAO_PERFIL, type PerfilUsuario } from "@/lib/perfis";


type Props = {
  meuPerfil: PerfilUsuario;
  filiais: { id: string; nome: string }[];
  perfilInicial?: PerfilUsuario;
  filiaisIniciais?: string[] | null;
};

/** Escolha do perfil + filiais permitidas (só para RH e Gestor). */
export function CamposPerfil({ meuPerfil, filiais, perfilInicial = "gestor", filiaisIniciais = null }: Props) {
  const [perfil, setPerfil] = useState<PerfilUsuario>(perfilInicial);
  const [todas, setTodas] = useState(!filiaisIniciais || filiaisIniciais.length === 0);
  const opcoes = (Object.keys(DESCRICAO_PERFIL) as PerfilUsuario[]).filter((p) => p !== "dono" || meuPerfil === "dono");
  const usaFiliais = perfil === "rh" || perfil === "gestor";

  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Perfil de acesso</legend>
        {opcoes.map((p) => (
          <label
            key={p}
            className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
              perfil === p ? "border-primary bg-muted" : "border-border hover:bg-muted/60"
            }`}
          >
            <input
              type="radio"
              name="perfil"
              value={p}
              checked={perfil === p}
              onChange={() => setPerfil(p)}
              className="mt-1 size-5 shrink-0 accent-[var(--marca)]"
            />
            <span>
              <span className="block text-sm font-semibold">{DESCRICAO_PERFIL[p].rotulo}</span>
              <span className="block text-sm text-muted-foreground">{DESCRICAO_PERFIL[p].descricao}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {usaFiliais && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Filiais que pode acompanhar</legend>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} className="size-5 shrink-0 accent-[var(--marca)]" />
            <span className="text-sm">Todas as filiais (inclusive as que forem criadas depois)</span>
          </label>
          {!todas && (
            <div className="grid gap-1 rounded-lg border border-border p-3 sm:grid-cols-2">
              {filiais.map((f) => (
                <label key={f.id} className="flex min-h-11 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    name="filiais"
                    value={f.id}
                    defaultChecked={filiaisIniciais?.includes(f.id)}
                    className="size-5 shrink-0 accent-[var(--marca)]"
                  />
                  <span className="text-sm">{f.nome}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
      )}
    </>
  );
}
