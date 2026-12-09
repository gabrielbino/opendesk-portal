import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

export interface MetricaGrupo {
  rotulo: string;
  valor: string;
  className?: string;
}

/**
 * Uma linha agrupada que expande — as visões "por item" e "por pedido" da aba Pedidos.
 *
 * Mobile-first: no celular o título ocupa a linha inteira, os selos vêm logo abaixo, depois as
 * métricas numa grade de 3 e o valor por último; do `sm` em diante título+selos, métricas e valor
 * ficam lado a lado.
 *
 * ⚠️ Os SELOS moram no bloco do título, não na coluna do valor: ali eles dividiam uma largura fixa
 * com o valor, e um motivo longo ("Vencimento do Lote Menor que Exigido") transbordava para a
 * esquerda POR CIMA das métricas. No bloco do título a largura é a que sobra (`flex-1 min-w-0`), e o
 * selo quebra de linha ou trunca. As métricas têm largura fixa para as colunas alinharem entre um
 * cartão e outro — é uma lista para comparar de cima a baixo.
 */
export default function GrupoExpansivel({
  aberto,
  onToggle,
  titulo,
  subtitulo,
  metricas,
  selo,
  valor,
  valorNota,
  children,
}: {
  aberto: boolean;
  onToggle: () => void;
  titulo: ReactNode;
  subtitulo?: ReactNode;
  metricas: MetricaGrupo[];
  selo?: ReactNode;
  valor: string;
  /** Linha discreta sob o valor (ex.: "de R$ 191,23 no pedido"). */
  valorNota?: string;
  /** Conteúdo expandido. */
  children?: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-card">
      <button
        type="button"
        aria-expanded={aberto}
        onClick={onToggle}
        className="flex w-full flex-col gap-2 px-3 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none sm:flex-row sm:items-center sm:gap-4 sm:px-4 dark:hover:bg-slate-900/40"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <ChevronRight
            className={cn("mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform", aberto && "rotate-90")}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-foreground">{titulo}</div>
            {subtitulo && <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{subtitulo}</div>}
            {selo && <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5">{selo}</div>}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 pl-6 text-left sm:flex sm:shrink-0 sm:gap-3 sm:pl-0 sm:text-center">
          {metricas.map((m) => (
            <div key={m.rotulo} className="min-w-0 sm:w-16">
              <div className="truncate text-[10px] uppercase tracking-wide text-slate-400">{m.rotulo}</div>
              <div className={cn("text-sm font-semibold tabular-nums", m.className)}>{m.valor}</div>
            </div>
          ))}
        </div>

        <div className="min-w-0 pl-6 text-left sm:w-40 sm:shrink-0 sm:pl-0 sm:text-right">
          <div className="truncate text-sm font-bold tabular-nums">{valor}</div>
          {valorNota && (
            <div className="truncate text-[10px] text-slate-400" title={valorNota}>
              {valorNota}
            </div>
          )}
        </div>
      </button>
      {aberto && <div className="border-t border-slate-100 bg-slate-50/50 dark:bg-slate-900/20">{children}</div>}
    </div>
  );
}
