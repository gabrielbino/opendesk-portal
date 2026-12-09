import { LogIn, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ContaDemo } from "@shared/demo";

/**
 * Cartão "Demonstração" das telas de login: mostra as contas públicas da instância demo e entra com
 * um clique. Só aparece quando o servidor está em DEMO_MODE (a lista vem dele; fora disso é `null`).
 * Reutilizado pelo portal interno e pelo Portal do Cliente.
 */
export default function ContasDemo({
  contas,
  onEntrar,
  entrando,
}: {
  contas: ContaDemo[] | null | undefined;
  onEntrar: (conta: ContaDemo) => void;
  entrando?: boolean;
}) {
  if (!contas?.length) return null;
  return (
    <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
      <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
        <Sparkles size={15} /> Demonstração com dados fictícios
      </div>
      <p className="mb-3 text-xs leading-relaxed">
        A base é restaurada todo dia. Entre com a conta abaixo — nenhum cadastro é necessário.
      </p>
      <div className="space-y-2">
        {contas.map((c) => (
          <div key={c.email} className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 text-xs">
              <div className="font-medium">{c.rotulo}</div>
              <div className="break-all font-mono opacity-80">
                {c.email} · {c.senha}
              </div>
            </div>
            <Button type="button" size="sm" disabled={entrando} onClick={() => onEntrar(c)}>
              <LogIn size={14} className="mr-1" /> Entrar
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
