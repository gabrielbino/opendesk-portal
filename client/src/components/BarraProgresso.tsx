import { Loader2 } from "lucide-react";

/**
 * Progresso REAL de uma busca feita em partes — não uma barra indeterminada.
 *
 * Busca de dezenas de segundos sem saber quanto falta faz o operador concluir que travou e clicar de
 * novo. Quem chama percorre as partes (Vendas por Fabricante: fatias do período; Estoque por
 * Endereço: grupos de zonas) e informa quantas terminaram; o denominador sai da mesma regra que
 * divide o trabalho, então a barra nunca discorda do que está sendo feito.
 */
export default function BarraProgresso({
  feito,
  total,
  titulo,
  rodape = "A busca é feita em partes, para não sobrecarregar a consulta.",
}: {
  feito: number;
  total: number;
  titulo: string;
  rodape?: string;
}) {
  const pct = total > 0 ? (feito / total) * 100 : 0;
  return (
    <div
      className="space-y-2 rounded-xl border border-border bg-card p-4"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={feito}
      aria-label={titulo}
    >
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-600" />
          <span className="truncate">{titulo}</span>
        </span>
        <span className="shrink-0 tabular-nums text-muted-foreground">
          {total > 0 ? `${Math.min(feito + 1, total)} de ${total}` : ""}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-teal-600 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">{rodape}</p>
    </div>
  );
}
