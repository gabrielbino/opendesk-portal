/**
 * Regras da aba Pedidos do Pescador que valem nas duas pontas (testadas em
 * `server/pescadorPedidos.test.ts`).
 *
 * Desde out/2026 o recorte, os KPIs, os agrupamentos e a paginação acontecem no SERVIDOR
 * (`server/db/pescadorPedidos.ts`): até então a aba baixava a janela inteira e filtrava no navegador,
 * e com a política 88371 a janela passou de 48 mil linhas — acima do teto de 25 mil que a aba
 * recebia. Aqui fica só o que a tela e o servidor precisam dizer do mesmo jeito.
 *
 * Status reais do ERP: APROVADO | PARCIAL | REJEITADO TOTAL.
 */
import type { DiaIso } from "./datas";

/* ─── Status ────────────────────────────────────────────────────────────── */

/** Em ordem de leitura: o que exige ação (rejeitado) primeiro — o servidor ordena por esta lista. */
export const STATUS_ITEM = ["REJEITADO TOTAL", "PARCIAL", "APROVADO"] as const;
export type StatusItem = (typeof STATUS_ITEM)[number];

export const ROTULO_STATUS: Record<StatusItem, string> = {
  "REJEITADO TOTAL": "Rejeitado",
  PARCIAL: "Parcial",
  APROVADO: "Aprovado",
};

/**
 * Status de um pedido pelas contagens dos itens (no recorte): sem rejeitado = aprovado; só
 * rejeitados = rejeitado; misto = parcial.
 */
export function statusDoPedido(aprovados: number, rejeitados: number): StatusItem {
  return rejeitados === 0 ? "APROVADO" : aprovados === 0 ? "REJEITADO TOTAL" : "PARCIAL";
}

/* ─── Filtros ───────────────────────────────────────────────────────────── */

export interface FiltrosPedidos {
  /** Política (null = todas). */
  politica: string | null;
  /** Vazio = todos (OU dentro de cada lista, E entre elas). */
  status: readonly string[];
  motivos: readonly string[];
  lojas: readonly string[];
  /** Período pelo dia do pedido, inclusivo nas duas pontas. */
  de: DiaIso | null;
  ate: DiaIso | null;
  /** Produto (código, descrição, EAN) ou pedido (nº de venda ou do cliente). */
  busca: string;
}

export const FILTROS_VAZIOS: FiltrosPedidos = {
  politica: null,
  status: [],
  motivos: [],
  lojas: [],
  de: null,
  ate: null,
  busca: "",
};

/**
 * Filtros que recortam ITENS (e não pedidos inteiros): com eles, o total de um pedido fica parcial
 * e a visão por pedido mostra o valor do recorte ao lado do total do pedido.
 */
export const recortaItens = (f: FiltrosPedidos) => f.status.length > 0 || f.motivos.length > 0 || f.busca.trim() !== "";

/* ─── Visão Tabela ──────────────────────────────────────────────────────── */

/** Colunas da visão Tabela — a tela desenha, o servidor ordena; o `Record` do servidor cobra as duas. */
export const COLUNAS_TABELA_PEDIDOS = [
  "data",
  "pedido",
  "loja",
  "cod",
  "descricao",
  "politica",
  "sol",
  "atend",
  "status",
  "motivo",
  "preco",
  "total",
  "atendido",
] as const;
export type ColunaTabelaPedidos = (typeof COLUNAS_TABELA_PEDIDOS)[number];
