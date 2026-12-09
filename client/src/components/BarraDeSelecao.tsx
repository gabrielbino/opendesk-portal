import type { ReactNode } from "react";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Barra de AÇÕES EM LOTE — aparece quando há linhas marcadas numa tabela. Faixa CLARA na cor da
 * seleção (teal-50 com borda e filete teal, o mesmo filete da linha marcada de `dataTable.ts`): diz
 * que o próximo clique vale para N linhas sem competir com a tabela. Uma versão em teal-600 cheio
 * chegou a ir para a tela e pesava demais (nov/2026) — o destaque forte fica na LINHA, não aqui.
 *
 * O painel entrega só as ações (`children`); contagem, "desmarcar" e o "marcar todos do filtro"
 * (o checkbox do cabeçalho marca a PÁGINA) moram aqui, iguais em toda tabela.
 */
export default function BarraDeSelecao({
  rotulo,
  onLimpar,
  marcarTodos,
  ocupado,
  children,
  className,
}: {
  /** "18 produtos marcados" — já concordado (`contar`). */
  rotulo: string;
  onLimpar: () => void;
  /** Oferece marcar tudo o que o filtro exibe (omitido quando já está tudo marcado). */
  marcarTodos?: { rotulo: string; onClick: () => void };
  ocupado?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Ações nos marcados"
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-teal-200 bg-teal-50/80 p-2 pl-3 text-teal-950 shadow-[inset_4px_0_0_0_#0d9488] dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-100 lg:flex-row lg:flex-wrap lg:items-center",
        ocupado && "opacity-80",
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-1 text-sm">
        <span className="font-semibold tabular-nums text-teal-900 dark:text-teal-100">{rotulo}</span>
        {marcarTodos && (
          <button
            type="button"
            onClick={marcarTodos.onClick}
            className="text-xs font-medium text-teal-700 underline-offset-2 hover:underline dark:text-teal-300"
          >
            {marcarTodos.rotulo}
          </button>
        )}
        <button
          type="button"
          onClick={onLimpar}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" /> Desmarcar
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 lg:ml-auto">{children}</div>
    </div>
  );
}
