import { cn } from "@/lib/utils";

/**
 * Selo da **curva ABC** de venda (últimos 60 dias) — A, B ou C, com a cor contextual do projeto.
 *
 * A cor não é enfeite: numa tabela de 244 produtos o operador varre a coluna procurando os "A"
 * (giro alto, onde o preço importa mais) e os "C" (cauda, onde há folga). Uma letra preta no meio
 * de doze colunas de número se perde.
 *
 * Curva desconhecida (produto **sem venda** na janela da consulta) mostra "—", e não "C": são
 * coisas diferentes, e inventar C mentiria para quem decide preço olhando esta coluna.
 */
const CORES: Record<string, string> = {
  A: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  B: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  C: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

const AJUDA: Record<string, string> = {
  A: "Curva A — maior peso na venda dos últimos 60 dias",
  B: "Curva B — peso intermediário na venda dos últimos 60 dias",
  C: "Curva C — cauda da venda dos últimos 60 dias",
};

export default function CurvaTag({ valor }: { valor: string | null | undefined }) {
  const curva = valor?.trim().toUpperCase();
  if (!curva) {
    return (
      <span className="text-sm text-slate-400" title="Sem venda nos últimos 60 dias">
        —
      </span>
    );
  }
  return (
    <span
      title={AJUDA[curva] ?? `Curva ${curva}`}
      className={cn(
        "inline-flex h-6 min-w-6 items-center justify-center rounded px-1.5 text-xs font-bold",
        CORES[curva] ?? "bg-slate-200 text-slate-700",
      )}
    >
      {curva}
    </span>
  );
}
