import type { SituacaoLayout } from "@shared/layoutsIntegracao";

/**
 * Aparência de cada situação dos Layouts Integração — registro ÚNICO para card, grade e KPIs, no
 * conceito de cor aprovado pelo negócio: verde normal · laranja em risco · vermelho atrasada · cinza
 * sem agendamento. Situação nova = 1 entrada aqui (o TS obriga, pelo `Record`).
 */
export const ESTILO_SITUACAO: Record<
  SituacaoLayout,
  { rotulo: string; faixa: string; barra: string; texto: string; selo: string; ponto: string; icone: string; fundo?: string }
> = {
  em_dia: {
    rotulo: "Normal",
    faixa: "border-l-emerald-500",
    barra: "bg-emerald-500",
    texto: "text-emerald-700 dark:text-emerald-400",
    selo: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
    ponto: "bg-emerald-500",
    icone: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400",
  },
  em_risco: {
    rotulo: "Em risco",
    faixa: "border-l-orange-500",
    barra: "bg-orange-500",
    texto: "text-orange-600 dark:text-orange-400",
    selo: "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300",
    ponto: "bg-orange-500",
    icone: "bg-orange-50 text-orange-600 dark:bg-orange-950/40 dark:text-orange-400",
  },
  atrasada: {
    rotulo: "Atrasada",
    faixa: "border-l-red-500",
    barra: "bg-red-500",
    texto: "text-red-600 dark:text-red-400",
    selo: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300",
    ponto: "bg-red-500",
    icone: "bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400",
    fundo: "bg-red-50/40 dark:bg-red-950/20",
  },
  sem_agendamento: {
    rotulo: "Sem agendamento",
    faixa: "border-l-slate-300 dark:border-l-slate-600",
    barra: "bg-slate-300",
    texto: "text-muted-foreground",
    selo: "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300",
    ponto: "bg-slate-400",
    icone: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
  },
};
