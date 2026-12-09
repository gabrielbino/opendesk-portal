/**
 * **Relatórios → Estoque Disponível × Quarentena** — fontes de dados.
 *
 * Pass-through AO VIVO da consulta 1048, sem tabela. A consulta não recebe parâmetro e devolve SC e
 * RS juntos, então há **uma** carga em cache e as três abas são recortes dela: trocar de aba nunca
 * vai à API, e o Unificado é a mesma consolidação com os dois estabelecimentos.
 */

import { TRPCError } from "@trpc/server";

import { estabelecimentosDa, type RegiaoRelatorio } from "@shared/relatoriosVendas";
import { consolidarEstoque, type ItemEstoque, type LinhaEstoqueApi } from "@shared/relatoriosEstoque";
import { erpApiConfigurada } from "./erpApi";
import { fetchEstoqueQuarentena } from "./erpQueries";

/** Estoque muda ao longo do dia; 10 min equilibra frescor e custo da consulta (padrão do Mapa de Compras). */
const CACHE_TTL_MS = 10 * 60_000;
/** Piso do "Atualizar": clique repetido não vira uma consulta por clique. */
const ATUALIZAR_MIN_MS = 60_000;

type Carga = { linhas: LinhaEstoqueApi[]; atualizadoEm: number };
let cache: Carga | null = null;
let emAndamento: Promise<Carga> | null = null;

async function carga(forcar: boolean): Promise<Carga> {
  const idade = cache ? Date.now() - cache.atualizadoEm : Infinity;
  if (cache && idade < (forcar ? ATUALIZAR_MIN_MS : CACHE_TTL_MS)) return cache;

  /* Duas telas abrindo juntas não disparam duas consultas. */
  if (emAndamento) return emAndamento;
  emAndamento = fetchEstoqueQuarentena()
    .then((linhas) => (cache = { linhas, atualizadoEm: Date.now() }))
    .finally(() => (emAndamento = null));
  return emAndamento;
}

export async function montarEstoque(
  regiao: RegiaoRelatorio,
  forcar = false,
): Promise<{ itens: ItemEstoque[]; atualizadoEm: number }> {
  if (!erpApiConfigurada()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "A API do ERP não está configurada neste ambiente.",
    });
  }
  const { linhas, atualizadoEm } = await carga(forcar);
  return { itens: consolidarEstoque(linhas, estabelecimentosDa(regiao)), atualizadoEm };
}
