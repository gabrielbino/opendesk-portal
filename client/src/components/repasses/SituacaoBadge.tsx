import { Trash2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatarDataHoraBr } from "@shared/datas";
import type { Situacao } from "@shared/repasses";
import type { Contrato } from "./contratoTela";

/** Cores por situação — as mesmas nos selos, nos KPIs e na modal de regras. */
export const ESTILO_SITUACAO: Record<Situacao, { selo: string; ponto: string }> = {
  Vigente: {
    selo: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
    ponto: "bg-emerald-500",
  },
  "A vencer": {
    selo: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
    ponto: "bg-amber-500",
  },
  Vencido: {
    selo: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900",
    ponto: "bg-rose-500",
  },
};

const SELO = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset";

export function SituacaoBadge({ situacao }: { situacao: Situacao }) {
  const estilo = ESTILO_SITUACAO[situacao];
  return (
    <span className={cn(SELO, estilo.selo)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", estilo.ponto)} />
      {situacao}
    </span>
  );
}

/** Selo do contrato com exclusão pendente (só admin chega a vê-lo) — no hover, quem pediu e por quê. */
export function ExclusaoPendenteBadge({ pedido }: { pedido: NonNullable<Contrato["exclusaoPendente"]> }) {
  return (
    <span
      className={cn(SELO, ESTILO_SITUACAO.Vencido.selo)}
      title={`Pedido por ${pedido.solicitadaPorNome ?? "—"} em ${formatarDataHoraBr(pedido.solicitadaEm)}${
        pedido.motivo ? ` — ${pedido.motivo}` : ""
      }`}
    >
      <Trash2 className="h-3 w-3" />
      Exclusão pendente
    </span>
  );
}

/** Selo da linha: exclusão pendente tem precedência sobre a situação. */
export function SeloDoContrato({ contrato }: { contrato: Contrato }) {
  if (contrato.exclusaoPendente) return <ExclusaoPendenteBadge pedido={contrato.exclusaoPendente} />;
  return contrato.situacao ? <SituacaoBadge situacao={contrato.situacao} /> : null;
}
