import { and, asc, desc, eq, gte, isNotNull, lte, or, sql, type SQL } from "drizzle-orm";

import { parametros, pescadorHistorico, pescadorHistoricoDia } from "../../drizzle/schema";
import { getDb } from "../db";
import { dataSql, numeroSql, somaSql, textoSqlNulavel } from "./sqlAgregados";
import {
  CHAVE_TOLERANCIA,
  lerTolerancia,
  serieDiaria,
  type SituacaoPreco,
} from "@shared/pescadorHistorico";

/**
 * Consultas da aba Histórico do Pescador. A situação de cada venda (na política, acima, abaixo,
 * política sem preço) é calculada AQUI, no SQL, com a mesma conta em CENTAVOS da regra pura
 * `situacaoPreco` — assim o filtro, os KPIs e a exportação contam exatamente o que a tela pinta.
 * Trava em `server/pescadorHistorico.test.ts`.
 */

async function db() {
  const conn = await getDb();
  if (!conn) throw new Error("Banco de dados indisponível.");
  return conn;
}

/* ─────────────────────────────────────── Tolerância ─────────────────────────────────────── */

export async function carregarTolerancia(): Promise<number> {
  const conn = await db();
  const [r] = await conn.select({ valor: parametros.valor }).from(parametros).where(eq(parametros.chave, CHAVE_TOLERANCIA)).limit(1);
  return lerTolerancia(r?.valor);
}

/** Grava a tolerância (a validação já passou no router). Cria a linha se o deploy ainda não criou. */
export async function salvarTolerancia(valor: number, quem: string) {
  const conn = await db();
  await conn
    .insert(parametros)
    .values({
      chave: CHAVE_TOLERANCIA,
      valor: valor.toFixed(2),
      tipo: "number",
      modulo: "pescador",
      descricao: "Histórico · Diferença em R$ por unidade a partir da qual a venda conta como fora da política (acima deste valor)",
      updatedBy: quem,
    })
    .onDuplicateKeyUpdate({ set: { valor: valor.toFixed(2), updatedBy: quem } });
}

/* ─────────────────────────────────────── Situação no SQL ─────────────────────────────────────── */

const h = pescadorHistorico;
const semPolitica = sql`(${h.precoPoliticaVenda} IS NULL OR ${h.precoPoliticaVenda} <= 0)`;
const difCentavos = sql`(ROUND(${h.precoLiquido} * 100) - ROUND(${h.precoPoliticaVenda} * 100))`;

/** Condição SQL de uma situação — espelho de `situacaoPreco` (tolerância em centavos inteiros). */
export function condicaoSituacao(s: SituacaoPreco, tolerancia: number): SQL {
  const tol = Math.round(tolerancia * 100);
  switch (s) {
    case "sem_politica":
      return semPolitica;
    case "acima":
      return sql`(NOT ${semPolitica} AND ${difCentavos} > ${tol})`;
    case "abaixo":
      return sql`(NOT ${semPolitica} AND ${difCentavos} < ${-tol})`;
    case "ok":
      return sql`(NOT ${semPolitica} AND (${h.precoLiquido} IS NULL OR ${difCentavos} BETWEEN ${-tol} AND ${tol}))`;
  }
}

/* ─────────────────────────────────────── Filtros ─────────────────────────────────────── */

export interface FiltrosHistorico {
  de?: string;
  ate?: string;
  /** Produto (código/EAN/descrição), lote, nota ou nº do pedido. */
  busca?: string;
  /** Um produto só (o gráfico de evolução). */
  codInterno?: string;
  /** Vazio = todas. */
  situacoes?: SituacaoPreco[];
}

/** Condições SEM a situação — a base dos KPIs e das contagens por situação (que não podem encolher
 *  quando se marca uma situação, senão os chips perdem o número das outras). */
function condicoesBase(f: FiltrosHistorico): SQL[] {
  const c: (SQL | undefined)[] = [
    f.de ? gte(h.dataEmissao, f.de) : undefined,
    f.ate ? lte(h.dataEmissao, f.ate) : undefined,
    f.codInterno ? eq(h.codInterno, f.codInterno) : undefined,
  ];
  const termo = f.busca?.trim();
  if (termo) {
    const like = `%${termo}%`;
    c.push(
      or(
        eq(h.codInterno, termo),
        sql`${h.ean} LIKE ${like}`,
        sql`${h.descricao} LIKE ${like}`,
        sql`${h.codLote} LIKE ${like}`,
        eq(h.numeroNota, termo),
        eq(h.pedidoVenda, termo),
        eq(h.codigoPedidoCliente, termo),
      ),
    );
  }
  return c.filter((x): x is SQL => x !== undefined);
}

function condicoes(f: FiltrosHistorico, tolerancia: number): SQL | undefined {
  const c = condicoesBase(f);
  if (f.situacoes?.length) c.push(or(...f.situacoes.map((s) => condicaoSituacao(s, tolerancia)))!);
  return c.length ? and(...c) : undefined;
}

/* ─────────────────────────────────────── Leituras ─────────────────────────────────────── */

export const ORDENAVEIS_HISTORICO = ["dataEmissao", "descricao", "diferenca", "impacto", "qtdFaturada"] as const;
export type OrdenavelHistorico = (typeof ORDENAVEIS_HISTORICO)[number];

const COLUNA_ORDEM: Record<OrdenavelHistorico, SQL | typeof h.dataEmissao> = {
  dataEmissao: h.dataEmissao,
  descricao: sql`${h.descricao}`,
  diferenca: sql`(${h.precoLiquido} - ${h.precoPoliticaVenda})`,
  impacto: sql`((${h.precoLiquido} - ${h.precoPoliticaVenda}) * ${h.qtdFaturada})`,
  qtdFaturada: sql`${h.qtdFaturada}`,
};

/** Linhas da página + total. Desempate fixo (nota, item) para a paginação ser estável. */
export async function listarHistorico(
  f: FiltrosHistorico,
  tolerancia: number,
  pag: { page: number; pageSize: number; sortBy?: OrdenavelHistorico; sortDir: "asc" | "desc" },
) {
  const conn = await db();
  const where = condicoes(f, tolerancia);
  const col = COLUNA_ORDEM[pag.sortBy ?? "dataEmissao"];
  const [tot] = await conn.select({ n: somaSql(sql`COUNT(*)`) }).from(h).where(where);
  const rows = await conn
    .select()
    .from(h)
    .where(where)
    .orderBy(pag.sortDir === "asc" ? asc(col) : desc(col), desc(h.numeroNota), asc(h.seqItem))
    .limit(pag.pageSize)
    .offset((pag.page - 1) * pag.pageSize);
  return { rows, total: tot?.n ?? 0 };
}

/** Todas as linhas do filtro (exportação), com teto. */
export async function linhasParaExportar(f: FiltrosHistorico, tolerancia: number, teto: number) {
  const conn = await db();
  return conn
    .select()
    .from(h)
    .where(condicoes(f, tolerancia))
    .orderBy(desc(h.dataEmissao), desc(h.numeroNota), asc(h.seqItem))
    .limit(teto + 1);
}

/**
 * KPIs do recorte (período + busca + produto, SEM a situação): totais e, por situação, itens,
 * produtos distintos e o impacto em R$ (diferença × quantidade — positivo = a ALFA pagou a mais;
 * em "política sem preço", o valor vendido sem referência).
 */
export async function resumoHistorico(f: FiltrosHistorico, tolerancia: number) {
  const conn = await db();
  const base = condicoesBase(f);
  const where = base.length ? and(...base) : undefined;
  /* Impacto = diferença × quantidade. Sem política na venda não há diferença a medir (comparar com
     zero daria a venda inteira como "impacto"): ali o número é o VALOR vendido sem referência. */
  const porSituacao = (s: SituacaoPreco) => ({
    [`${s}_itens`]: somaSql(sql`SUM(CASE WHEN ${condicaoSituacao(s, tolerancia)} THEN 1 ELSE 0 END)`),
    [`${s}_produtos`]: somaSql(sql`COUNT(DISTINCT CASE WHEN ${condicaoSituacao(s, tolerancia)} THEN ${h.codInterno} END)`),
    [`${s}_impacto`]: numeroSql(
      s === "sem_politica"
        ? sql`SUM(CASE WHEN ${condicaoSituacao(s, tolerancia)} THEN ${h.valorTotalItem} END)`
        : sql`SUM(CASE WHEN ${condicaoSituacao(s, tolerancia)} THEN (${h.precoLiquido} - ${h.precoPoliticaVenda}) * ${h.qtdFaturada} END)`,
    ),
  });
  const [r] = (await conn
    .select({
      itens: somaSql(sql`COUNT(*)`),
      notas: somaSql(sql`COUNT(DISTINCT ${h.estabelecimento}, ${h.numeroNota}, ${h.serieNota})`),
      produtos: somaSql(sql`COUNT(DISTINCT ${h.codInterno})`),
      unidades: somaSql(sql`SUM(${h.qtdFaturada})`),
      valor: numeroSql(sql`SUM(${h.valorTotalItem})`),
      ...porSituacao("acima"),
      ...porSituacao("abaixo"),
      ...porSituacao("sem_politica"),
      ...porSituacao("ok"),
    })
    .from(h)
    .where(where)) as unknown as Record<string, number | null>[];
  const sit = (s: SituacaoPreco) => ({
    itens: Number(r?.[`${s}_itens`] ?? 0),
    produtos: Number(r?.[`${s}_produtos`] ?? 0),
    impacto: Math.round(Number(r?.[`${s}_impacto`] ?? 0) * 100) / 100,
  });
  return {
    itens: Number(r?.itens ?? 0),
    notas: Number(r?.notas ?? 0),
    produtos: Number(r?.produtos ?? 0),
    unidades: Number(r?.unidades ?? 0),
    valor: Math.round(Number(r?.valor ?? 0) * 100) / 100,
    situacoes: { acima: sit("acima"), abaixo: sit("abaixo"), sem_politica: sit("sem_politica"), ok: sit("ok") },
  };
}

/** Janela guardada (primeiro e último dia carregados) e a hora da carga mais recente. */
export async function janelaHistorico() {
  const conn = await db();
  const [r] = await conn
    .select({
      de: textoSqlNulavel(sql`MIN(${pescadorHistoricoDia.dia})`),
      ate: textoSqlNulavel(sql`MAX(${pescadorHistoricoDia.dia})`),
      atualizadoEm: dataSql(sql`MAX(${pescadorHistoricoDia.carregadoEm})`),
    })
    .from(pescadorHistoricoDia);
  const dia = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : null);
  return { de: dia(r?.de), ate: dia(r?.ate), atualizadoEm: r?.atualizadoEm ?? null };
}

/** Evolução diária de UM produto no período — o gráfico. */
export async function serieDoProduto(codInterno: string, de?: string, ate?: string) {
  const conn = await db();
  const linhas = await conn
    .select({
      dataEmissao: h.dataEmissao,
      qtdFaturada: h.qtdFaturada,
      precoLiquido: h.precoLiquido,
      precoPoliticaVenda: h.precoPoliticaVenda,
    })
    .from(h)
    .where(and(eq(h.codInterno, codInterno), isNotNull(h.precoLiquido), de ? gte(h.dataEmissao, de) : undefined, ate ? lte(h.dataEmissao, ate) : undefined));
  return serieDiaria(
    linhas.map((l) => ({
      dataEmissao: l.dataEmissao ? String(l.dataEmissao).slice(0, 10) : null,
      qtdFaturada: Number(l.qtdFaturada ?? 0),
      precoLiquido: l.precoLiquido,
      precoPoliticaVenda: l.precoPoliticaVenda,
    })),
  );
}
