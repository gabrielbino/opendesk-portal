import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Cabeçalho de coluna ordenável PADRÃO das tabelas de dados (Superestocados, Validades
 * Curtas, Rupturas, futuros). Vai DENTRO do `<th>` do header escuro (`bg-slate-900`).
 *
 * A direção aparece na PRÓPRIA seta (↑ crescente, ↓ decrescente, em teal), que tem a mesma largura
 * ativa ou não. ⚠️ Era um texto "ASC"/"DESC" ao lado da seta (até out/2026): o cabeçalho crescia NO
 * CLIQUE e, numa coluna de largura travada, invadia a vizinha — ordenar quebrava o layout.
 *
 * O rótulo não quebra linha (`whitespace-nowrap`): a coluna é que se ajusta a ele (ver
 * `ColunaCabecalho` → `registrarPiso`). Se ainda assim faltar espaço, trunca com reticências e o
 * texto inteiro fica no `title`.
 *
 * O `<th>` continua sendo do painel (largura/sticky/frozen); este componente é só o gatilho.
 */
export interface SortableHeaderProps {
  label: string;
  /** É a coluna atualmente ordenada? */
  active: boolean;
  /** Direção atual (só relevante quando `active`). */
  direction: "asc" | "desc";
  /** Alterna a ordenação desta coluna. */
  onSort: () => void;
  /** Alinhamento do rótulo (numéricos à direita, centralizados quando a coluna é center). Default "left". */
  align?: "left" | "center" | "right";
}

const ALIGN_CLASS: Record<"left" | "center" | "right", string> = {
  left: "justify-start text-left",
  center: "justify-center text-center",
  right: "justify-end text-right",
};

/** Marca o rótulo, para quem precisa medir o quanto ele pede (`ColunaCabecalho`). */
export const ATRIBUTO_ROTULO = "data-rotulo";

export default function SortableHeader({ label, active, direction, onSort, align = "left" }: SortableHeaderProps) {
  const Seta = !active ? ArrowUpDown : direction === "asc" ? ArrowUp : ArrowDown;
  const sentido = direction === "asc" ? "crescente" : "decrescente";
  return (
    <button
      type="button"
      onClick={onSort}
      aria-label={active ? `Ordenado por ${label}, ${sentido}. Inverter` : `Ordenar por ${label}`}
      title={active ? `${label} — ordem ${sentido}` : label}
      className={cn(
        "flex min-w-0 max-w-full items-center gap-1.5 rounded-lg px-1 py-0.5 text-xs font-semibold transition hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40",
        ALIGN_CLASS[align],
      )}
    >
      <span {...{ [ATRIBUTO_ROTULO]: "" }} className="min-w-0 truncate whitespace-nowrap">
        {label}
      </span>
      <Seta className={cn("h-3 w-3 shrink-0", active ? "text-teal-200" : "opacity-70")} />
    </button>
  );
}
