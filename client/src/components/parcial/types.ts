import type { inferRouterOutputs } from "@trpc/server";

import type { AppRouter } from "../../../../server/routers";

/**
 * Tipos e utilitários compartilhados do submódulo "Envio de Parcial".
 * Fonte única — tipos derivados do tRPC (nada de `any`) e os helpers de formatação/rotulagem
 * usados pelos cards (status, contato, filtro).
 */
export type RO = inferRouterOutputs<AppRouter>;
export type EnvioData = RO["parcial"]["listEnvios"][number];
export type Vinculo = RO["parcial"]["listVinculos"][number];
export type Contato = RO["parcial"]["listContatos"][number];

export type StatusBot =
  | "iniciando"
  | "rodando"
  | "pausado"
  | "aguardando_qr"
  | "reconectando"
  | "erro_banco";

/** Rótulo + tom (KpiCard) de cada status do bot. */
export const STATUS_META: Record<StatusBot, { label: string; tone: "default" | "success" | "warning" | "danger" }> = {
  iniciando: { label: "Iniciando", tone: "default" },
  rodando: { label: "Rodando", tone: "success" },
  pausado: { label: "Pausado", tone: "warning" },
  aguardando_qr: { label: "Aguardando QR", tone: "default" },
  reconectando: { label: "Reconectando", tone: "warning" },
  erro_banco: { label: "Erro de banco", tone: "danger" },
};

export const NIVEL_CLS: Record<string, string> = {
  ok: "text-emerald-600",
  info: "text-blue-600",
  warn: "text-amber-600",
  erro: "text-red-600",
};
export const NIVEL_ICONE: Record<string, string> = { ok: "✓", info: "ℹ", warn: "⚠", erro: "✘" };

const TZ = "America/Sao_Paulo";

/** "22/10 14:03" no fuso de São Paulo (— quando vazio). Intl+timeZone = correto em qualquer runtime. */
export function fmtDataHora(v: unknown): string {
  if (!v) return "—";
  const d = new Date(v as string);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

/** "14:03" (SP) — para o selo de frescor. null se vazio/inválido. */
export function fmtHoraMin(v: unknown): string | null {
  if (!v) return null;
  const d = new Date(v as string);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(d);
}

/** Horas oferecidas como botões para os horários fixos (06h–22h). */
export const HORAS_SELECIONAVEIS = Array.from({ length: 17 }, (_, i) => i + 6);
export const fmtHora = (h: number) => `${String(h).padStart(2, "0")}h`;

/** "5547999998888" → "+55 (47) 99999-8888" (best effort). */
export function fmtNumero(ident: string): string {
  const d = (ident ?? "").replace(/\D/g, "");
  if (d.length < 12) return ident;
  const ddi = d.slice(0, 2);
  const ddd = d.slice(2, 4);
  const resto = d.slice(4);
  const meio =
    resto.length === 9
      ? `${resto.slice(0, 5)}-${resto.slice(5)}`
      : resto.length === 8
        ? `${resto.slice(0, 4)}-${resto.slice(4)}`
        : resto;
  return `+${ddi} (${ddd}) ${meio}`;
}

/** Resumo legível do filtro de um vínculo (para o badge). */
export function resumoFiltro(v: { filtroTipo: string; filtroValores: string[] | null }): string {
  if (v.filtroTipo === "todos") return "Painel completo";
  const valores = v.filtroValores ?? [];
  if (valores.length === 0) return "Sem áreas selecionadas";
  return valores.join(" · ");
}
