/**
 * Camada compartilhada de "agenda" — janela de dias da semana + faixa de horário.
 *
 * Lógica PURA (só usa Intl), então serve tanto o servidor (o "cérebro" decide se deve
 * monitorar/alertar agora) quanto o cliente (o componente AgendaConfig e a descrição
 * legível). É a fonte ÚNICA do cálculo "está ativo agora?", para não duplicar a lógica
 * de fuso/dia-da-semana em cada módulo.
 *
 * Consumidores atuais: submódulo "Monitor de Integrações" (Indicadores) — só monitora nos
 * dias marcados e dentro da janela de horário. Reutilizável por qualquer módulo com a
 * mesma necessidade (o Envio de Parcial pode migrar para cá no futuro).
 *
 * Decisões (ver docs/monitor-arquivos-handoff.md):
 *  - Fuso FIXO America/Sao_Paulo, via `shared/datas.ts` (fonte única do calendário do negócio —
 *    a VM roda em UTC, mas a regra é sempre hora local de SC/RS).
 *  - SEM feriado: a agenda é só dias-da-semana + horário (combinado com o time).
 *  - `horaFim` é EXCLUSIVO no topo da hora: janela [horaInicio:00, horaFim:00). Ex.: 8→18
 *    = ativo das 08:00 às 17:59:59. Para 24h use horaInicio=0, horaFim=24.
 *
 * O componente de UI equivalente é client/src/components/AgendaConfig.tsx.
 */

import { partesSP } from "./datas";

/** Configuração de janela de operação. `diasSemana`: 0=domingo … 6=sábado (padrão JS getDay). */
export type Agenda = {
  diasSemana: number[];
  /** Hora inicial da janela (0–24), inclusiva. */
  horaInicio: number;
  /** Hora final da janela (0–24), exclusiva no topo da hora. */
  horaFim: number;
};

/** Rótulos curtos dos dias, indexados por 0=dom … 6=sáb. */
export const DIAS_SEMANA_LABEL = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

/** Nomes por extenso (para a modal de Regras / descrição legível). */
export const DIAS_SEMANA_NOME = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
] as const;

/**
 * DIAS DA SEMANA DE UM AVISO (nov/2026, aviso de recebimento e aviso dos Layouts Integração): os dias
 * em que o aviso manda mensagem. No banco, `NULL` = todos os dias — é o valor dos avisos criados
 * antes da escolha existir, e por isso "todos marcados" também se grava como `NULL`.
 */
export const TODOS_OS_DIAS = [0, 1, 2, 3, 4, 5, 6];

/** Os dias gravados como lista para a tela: `NULL`/vazio vira todos. */
export function diasOuTodos(dias: number[] | null | undefined): number[] {
  return dias && dias.length ? dias : TODOS_OS_DIAS;
}

/** Os dias escolhidos como vão ao banco: válidos, sem repetição, ordenados; os 7 viram `NULL`. */
export function diasParaGravar(dias: number[]): number[] | null {
  const limpos = Array.from(new Set(dias.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort((a, b) => a - b);
  return limpos.length === TODOS_OS_DIAS.length ? null : limpos;
}

/** O aviso manda mensagem neste instante? Pelo dia da semana em SP; `NULL`/vazio = todos os dias. */
export function avisaNoDia(dias: number[] | null | undefined, quando: Date = new Date()): boolean {
  return diasOuTodos(dias).includes(partesSP(quando).diaSemana);
}

/** "todos os dias" · "seg a sex" · "sáb, dom" — para a lista de avisos. */
export function descreverDias(dias: number[] | null | undefined): string {
  const d = diasOuTodos(dias);
  if (d.length === 7) return "todos os dias";
  if (d.join() === "1,2,3,4,5") return "seg a sex";
  return d.map((n) => DIAS_SEMANA_LABEL[n].toLowerCase()).join(", ");
}

/** Normaliza uma agenda vinda do banco (JSON) para valores seguros. */
export function normalizarAgenda(a: Partial<Agenda> | null | undefined): Agenda {
  const dias = Array.isArray(a?.diasSemana)
    ? Array.from(new Set(a!.diasSemana.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort()
    : [];
  const clampHora = (h: unknown, fallback: number) =>
    typeof h === "number" && Number.isFinite(h) ? Math.min(24, Math.max(0, Math.trunc(h))) : fallback;
  return {
    diasSemana: dias,
    horaInicio: clampHora(a?.horaInicio, 0),
    horaFim: clampHora(a?.horaFim, 24),
  };
}

/**
 * A agenda está ativa no instante `quando` (default agora), no fuso de São Paulo?
 * - Dia da semana precisa estar marcado em `diasSemana`.
 * - Minuto do dia precisa estar em [horaInicio:00, horaFim:00).
 * - `diasSemana` vazio ⇒ nunca ativo (nada marcado = não monitora).
 */
export function estaAtivoAgora(agenda: Partial<Agenda> | null | undefined, quando: Date = new Date()): boolean {
  const a = normalizarAgenda(agenda);
  if (a.diasSemana.length === 0) return false;
  const { hora, minuto, diaSemana } = partesSP(quando);
  if (!a.diasSemana.includes(diaSemana)) return false;
  const minutoDoDia = hora * 60 + minuto;
  return minutoDoDia >= a.horaInicio * 60 && minutoDoDia < a.horaFim * 60;
}

/** "HH:MM" de um horário de parede (hora:minuto já em fuso SP). Ex.: (8, 0) → "08:00". */
export function formatarHoraMinuto(hora: number, minuto: number): string {
  const h = Math.min(23, Math.max(0, Math.trunc(hora)));
  const m = Math.min(59, Math.max(0, Math.trunc(minuto)));
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * O dia da semana de `quando` (fuso SP) está marcado na agenda? (Só o DIA, ignora a faixa de
 * horário.) Usado pelo modo 'geracao': a janela de uma lista é 00:00→horário-alvo, então o
 * gate é só por dia — a faixa `horaInicio/horaFim` vale para o modo 'pedidos'.
 */
export function diaMarcado(agenda: Partial<Agenda> | null | undefined, quando: Date = new Date()): boolean {
  const a = normalizarAgenda(agenda);
  if (a.diasSemana.length === 0) return false;
  return a.diasSemana.includes(partesSP(quando).diaSemana);
}

/** Descrição legível da agenda em pt-BR (para Regras / tooltip). Ex.: "Seg, Ter, Qua, Qui, Sex · 08:00–18:00". */
export function descreverAgenda(agenda: Partial<Agenda> | null | undefined): string {
  const a = normalizarAgenda(agenda);
  if (a.diasSemana.length === 0) return "Nenhum dia marcado (inativo)";
  const dias =
    a.diasSemana.length === 7 ? "Todos os dias" : a.diasSemana.map((d) => DIAS_SEMANA_LABEL[d]).join(", ");
  const hh = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
  const janela = a.horaInicio === 0 && a.horaFim >= 24 ? "24h" : `${hh(a.horaInicio)}–${hh(a.horaFim)}`;
  return `${dias} · ${janela}`;
}
