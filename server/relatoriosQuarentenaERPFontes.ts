/**
 * **Relatórios → Estoque por Endereço** (chave técnica `quarentena-erp`) — fontes de dados.
 *
 * Pass-through AO VIVO da consulta 1062, sem tabela. Estabelecimento e ZONAS são parâmetros da tela.
 * ⚠️ A API recusa lista no `cod_rua` (o parâmetro está cadastrado como número), então há UMA consulta
 * por zona, em paralelo, e o resultado é juntado aqui — com cada lote marcado com a sua zona, que a
 * 1062 não devolve. O cache é POR (estabelecimento, zona): somar uma zona à seleção consulta só ela.
 * Ver docs/relatorios-handoff.md.
 */

import { TRPCError } from "@trpc/server";

import {
  aplicarFiltroPesquisa,
  juntarZonas,
  siglaDoEstab,
  zonasDoEstab,
  type FiltroPesquisa,
  type LoteQuarentena,
  type ProdutoCatalogo,
  type ZonaArmazem,
} from "@shared/quarentenaERP";
import { erpApiConfigurada } from "./erpApi";
import { fetchQuarentenaERP, fetchZonasArmazem } from "./erpQueries";
import { montarEstoque } from "./relatoriosEstoqueFontes";

/**
 * Catálogo de fabricantes/produtos para os filtros da PESQUISA — a consulta 1048 do estado (a mesma do
 * Estoque × Quarentena, com o cache dela). A 1062 só responde depois das zonas, então as opções vêm
 * daqui. Medido em 26/11/2026: cobre 5.270 dos 5.272 produtos que aparecem nas zonas de SC e 4.138
 * dos 4.143 do RS, com o nome do fabricante IDÊNTICO nas duas consultas — o produto que falta segue
 * alcançável pelo filtro de fabricante.
 */
export async function catalogoDoEstab(estab: number): Promise<ProdutoCatalogo[]> {
  const { itens } = await montarEstoque(siglaDoEstab(estab) === "RS" ? "RS" : "SC");
  return itens
    .map((i) => ({ codigo: i.codigo, produto: i.produto, fabricante: i.fabricante }))
    .sort((a, b) => a.produto.localeCompare(b.produto, "pt-BR"));
}

function exigirApi() {
  if (!erpApiConfigurada()) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A API do ERP não está configurada neste ambiente." });
  }
}

/* ─── Zonas (consulta 1063) — cadastro que quase não muda: 1 hora de cache, uma carga para todos ─── */

const ZONAS_TTL_MS = 60 * 60_000;
let zonasCache: { zonas: ZonaArmazem[]; em: number } | null = null;
let zonasEmAndamento: Promise<ZonaArmazem[]> | null = null;

/** As zonas do estabelecimento, para o seletor da tela. */
export async function listarZonas(estab: number): Promise<ZonaArmazem[]> {
  exigirApi();
  if (!zonasCache || Date.now() - zonasCache.em >= ZONAS_TTL_MS) {
    zonasEmAndamento ??= fetchZonasArmazem()
      .then((zonas) => {
        zonasCache = { zonas, em: Date.now() };
        return zonas;
      })
      .finally(() => (zonasEmAndamento = null));
    await zonasEmAndamento;
  }
  return zonasDoEstab(zonasCache!.zonas, estab);
}

/* ─── Lotes (consulta 1062), uma consulta por zona ─── */

type Lotes = Omit<LoteQuarentena, "zona" | "zonaNome">[];
type Carga = { lotes: Lotes; atualizadoEm: number };

/** A quarentena muda ao longo do dia; 5 min equilibra frescor e custo (a consulta leva ~1s). */
const CACHE_TTL_MS = 5 * 60_000;
/** Piso do "Atualizar": clique repetido não vira uma consulta por clique. */
const ATUALIZAR_MIN_MS = 30_000;
/** Teto de (estabelecimento, zona) guardados — o mais antigo sai primeiro. */
const MAX_ENTRADAS = 200;
/**
 * Consultas simultâneas à API num pedido com várias zonas ("marcar todas" em SC = 41 consultas).
 * 6 equilibra tempo de resposta e carga no ERP; a API do ERP é compartilhada com os outros painéis.
 */
const CONCORRENCIA = 6;

const cache = new Map<string, Carga>();
const emAndamento = new Map<string, Promise<Carga>>();

async function cargaDaZona(estab: number, zona: number, forcar: boolean): Promise<Carga> {
  const chave = `${estab}|${zona}`;
  const guardada = cache.get(chave);
  const idade = guardada ? Date.now() - guardada.atualizadoEm : Infinity;
  if (guardada && idade < (forcar ? ATUALIZAR_MIN_MS : CACHE_TTL_MS)) return guardada;

  /* Duas telas pedindo a mesma zona juntas não disparam duas consultas. */
  const pendente = emAndamento.get(chave);
  if (pendente) return pendente;
  const promessa = fetchQuarentenaERP(estab, zona)
    .then((lotes) => {
      const carga = { lotes, atualizadoEm: Date.now() };
      cache.delete(chave);
      if (cache.size >= MAX_ENTRADAS) cache.delete(cache.keys().next().value as string);
      cache.set(chave, carga);
      return carga;
    })
    .finally(() => emAndamento.delete(chave));
  emAndamento.set(chave, promessa);
  return promessa;
}

/**
 * Os lotes das zonas pedidas, juntos e marcados com a zona. O filtro de fabricante/produto é aplicado
 * AQUI, no servidor: com muitas zonas a resposta cairia de ~17 mil lotes para os procurados.
 * `atualizadoEm` é o da zona MAIS ANTIGA no cache — o selo de frescor da tela não pode prometer mais
 * do que a parte mais velha.
 */
export async function montarQuarentenaERP(
  estab: number,
  zonas: readonly number[],
  forcar = false,
  filtro: FiltroPesquisa = { fabricantes: [], produtos: [] },
): Promise<{ lotes: LoteQuarentena[]; atualizadoEm: number }> {
  exigirApi();
  const unicas = Array.from(new Set(zonas)).sort((a, b) => a - b);

  const cargas: Carga[] = new Array(unicas.length);
  let proxima = 0;
  async function trabalhador() {
    while (proxima < unicas.length) {
      const i = proxima++;
      cargas[i] = await cargaDaZona(estab, unicas[i], forcar);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA, unicas.length) }, trabalhador));

  /* O nome da zona é enfeite da grade: se o cadastro (1063) falhar, os lotes saem com o código. */
  const nomes = new Map<number, string>();
  try {
    for (const z of await listarZonas(estab)) nomes.set(z.codigo, z.descricao);
  } catch (e) {
    console.warn("[EstoquePorEndereco] cadastro de zonas indisponível:", e instanceof Error ? e.message : e);
  }

  const lotes = juntarZonas(unicas.map((zona, i) => ({ zona, lotes: cargas[i].lotes })), nomes);
  return {
    lotes: aplicarFiltroPesquisa(lotes, filtro),
    atualizadoEm: cargas.length ? Math.min(...cargas.map((c) => c.atualizadoEm)) : Date.now(),
  };
}
