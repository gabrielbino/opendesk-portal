import { ehDiaIso, formatarDataBr, formatarDataBrCurta, hojeSP, somarDias } from "@shared/datas";
import { celulaDia, larguraDasColunas } from "@shared/planilha";
import {
  COM_MOVIMENTO,
  FUNIS_TRIAGEM,
  FAIXAS_ESTOQUE,
  KPIS_TRIAGEM,
  ORDENAVEIS_TRIAGEM,
  PREMISSA_KEYS,
  SEM_VALOR,
  STATUS_ACOMPANHAMENTO,
  VALORES_FAIXA_ESTOQUE,
  simularLinha,
  type ColunaComFunil,
  type FaixaEstoque,
  type OpcaoFunil,
  type OrdenavelTriagem,
} from "@shared/pescadorTriagem";
import { z } from "zod";
import * as XLSX from "xlsx";
import type { AnyMySqlColumn } from "drizzle-orm/mysql-core";
import { TRPCError } from "@trpc/server";
import { and, asc, count, desc, eq, gte, isNotNull, lte, or, sql, type SQL } from "drizzle-orm";

import { ACTIONS, MODULES } from "@shared/permissions";
import { protectedProcedure, router } from "../_core/trpc";
import { requirePermission } from "../permissionMiddleware";
import { getDb } from "../db";
import { funilSql } from "../db/funilSql";
import { somaSql } from "../db/sqlAgregados";
import { estadoDaAtualizacao, iniciarAtualizacao, loadMcParams, salvarPoliticaAtiva } from "../pescadorApiSync";
import { POLITICAS_PESCADOR, politicaAtiva, politicaCarregada, politicaPorId } from "@shared/pescadorPoliticas";
import {
  ORDENAVEIS_HISTORICO,
  carregarTolerancia,
  janelaHistorico,
  linhasParaExportar,
  listarHistorico,
  resumoHistorico,
  salvarTolerancia,
  serieDoProduto,
} from "../db/pescadorHistorico";
import { linhasDoGrupo, listarPedidos, opcoesPedidos, resumoPedidos } from "../db/pescadorPedidos";
import { COLUNAS_TABELA_PEDIDOS } from "@shared/pescadorPedidos";
import {
  ROTULO_SITUACAO,
  SITUACOES_PRECO,
  TOLERANCIA_MAXIMA,
  diferencaUnitaria,
  problemaNaTolerancia,
  situacaoPreco,
} from "@shared/pescadorHistorico";
import {
  pescadorHistorico,
  pescadorHistoricoDia,
  pescadorMeta,
  pescadorPedidos,
  pescadorPedidosDia,
  pescadorPedidosItens,
  pescadorTriagem,
} from "../../drizzle/schema";

/* ─── Schemas ────────────────────────────────────────────────────────────── */

const politicaSchema = z.string().min(1).max(96);
const valoresSchema = z.array(z.string().max(200)).max(2000).optional();

/**
 * Filtros da Triagem — os mesmos para a tabela, o comparativo, os KPIs e o export.
 * Os campos de funil (ver `FUNIS_TRIAGEM`) são listas: OU dentro da coluna, E entre colunas.
 */
const filtrosBaseSchema = z.object({
  politicas: valoresSchema,
  fornecedores: valoresSchema,
  /** Pode conter `SEM_VALOR` (curva em branco). */
  curvas: valoresSchema,
  /** Status de venda, `SEM_VALOR` e/ou `COM_MOVIMENTO`. */
  acompanhamentos: valoresSchema,
  estoques: z.array(z.enum(VALORES_FAIXA_ESTOQUE)).optional(),
  /** Atalho de KPI (ver `KPIS_TRIAGEM`). */
  kpi: z.enum(KPIS_TRIAGEM).optional(),
  busca: z.string().optional(),
});

const triagemFiltersSchema = filtrosBaseSchema.extend({
  /** Restringe a um conjunto de códigos (usado pelo drill-down do comparativo). */
  codInternosIn: z.array(z.string()).optional(),
  /** Paginação */
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(10).max(500).default(50),
  sortBy: z.enum(ORDENAVEIS_TRIAGEM).optional(),
  sortDir: z.enum(["asc", "desc"]).default("asc"),
});

/** Filtros do comparativo 7×7 (mesmos da Triagem, sem paginação nem o filtro do drill-down). */
const comparativoFiltersSchema = filtrosBaseSchema;

const diaOpcional = z.string().refine(ehDiaIso, "Data inválida.").optional();
/** Filtros da aba Histórico — os mesmos para a lista, os KPIs e a exportação. */
const historicoFiltrosSchema = z.object({
  de: diaOpcional,
  ate: diaOpcional,
  busca: z.string().max(100).optional(),
  codInterno: z.string().max(32).optional(),
  situacoes: z.array(z.enum(SITUACOES_PRECO)).max(SITUACOES_PRECO.length).optional(),
});
const historicoListaSchema = historicoFiltrosSchema.extend({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(10).max(200).default(50),
  sortBy: z.enum(ORDENAVEIS_HISTORICO).optional(),
  sortDir: z.enum(["asc", "desc"]).default("desc"),
});

/** Teto da exportação do Histórico — 15 dias úteis da ALFA dão ~35 mil itens (out/2026). */
const MAX_LINHAS_EXPORT_HISTORICO = 60_000;

/** Filtros da aba Pedidos — os mesmos para os KPIs, a lista e o detalhe de um grupo. */
const textoFiltro = z.string().max(255);
const pedidosFiltrosSchema = z.object({
  politica: politicaSchema.nullable(),
  status: z.array(textoFiltro).max(10),
  motivos: z.array(textoFiltro).max(200),
  lojas: z.array(textoFiltro).max(2000),
  de: z.string().refine(ehDiaIso, "Data inválida.").nullable(),
  ate: z.string().refine(ehDiaIso, "Data inválida.").nullable(),
  busca: z.string().max(100),
});
const pedidosListaSchema = z.object({
  filtros: pedidosFiltrosSchema,
  visao: z.enum(["item", "pedido", "tabela"]),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(10).max(200).default(20),
  /** Ordem da visão Tabela (as outras têm ordem própria). */
  ordem: z.enum(COLUNAS_TABELA_PEDIDOS).default("data"),
  dir: z.enum(["asc", "desc"]).default("desc"),
});
const grupoPedidosSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("item"), cod: z.string().min(1).max(32), status: textoFiltro, motivo: textoFiltro }),
  z.object({ tipo: z.literal("pedido"), pedidoId: z.number().int().positive() }),
]);

/* ─── Helpers ────────────────────────────────────────────────────────────── */

/** Garante DB conectado e devolve a instância. */
async function db() {
  const conn = await getDb();
  if (!conn) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco de dados indisponível." });
  }
  return conn;
}

/** Campos de filtro compartilhados entre a Triagem, o comparativo, os KPIs e o export. */
type TriagemFilters = z.infer<typeof filtrosBaseSchema> & { codInternosIn?: string[] };

/**
 * "Vendeu ≥1 em algum dos 7 dias úteis COMPLETOS" — exclui o dia corrente (D1) quando ele é hoje
 * (senão a manhã sem venda sujaria); nesse caso usa D2–D8, senão D1–D7.
 */
function comMovimentoSql(): SQL {
  const t = pescadorTriagem;
  return sql`(CASE WHEN DATE(${t.dataD1}) = ${hojeSP()}
    THEN (${t.vendaD2} + ${t.vendaD3} + ${t.vendaD4} + ${t.vendaD5} + ${t.vendaD6} + ${t.vendaD7} + ${t.vendaD8})
    ELSE (${t.vendaD1} + ${t.vendaD2} + ${t.vendaD3} + ${t.vendaD4} + ${t.vendaD5} + ${t.vendaD6} + ${t.vendaD7}) END) > 0`;
}

/** Condição de uma faixa de estoque. */
function faixaEstoqueSql(valor: FaixaEstoque): SQL {
  const f = FAIXAS_ESTOQUE.find((x) => x.value === valor)!;
  const e = pescadorTriagem.estoqueSc;
  return f.max == null ? sql`${e} >= ${f.min}` : sql`${e} BETWEEN ${f.min} AND ${f.max}`;
}

/** Constrói lista de condições WHERE da Triagem a partir dos filtros. */
function buildTriagemWhere(input: TriagemFilters): SQL[] {
  const t = pescadorTriagem;
  const conds: (SQL | undefined)[] = [
    funilSql(t.politica, input.politicas, SEM_VALOR),
    funilSql(t.fornecedor, input.fornecedores, SEM_VALOR),
    funilSql(t.curvaAbc, input.curvas, SEM_VALOR),
    funilSql(t.acompanhamento, input.acompanhamentos, SEM_VALOR, { [COM_MOVIMENTO]: comMovimentoSql() }),
    input.estoques?.length ? or(...input.estoques.map(faixaEstoqueSql)) : undefined,
  ];

  if (input.codInternosIn && input.codInternosIn.length > 0) {
    conds.push(sql`${t.codInterno} IN (${sql.join(input.codInternosIn.map((c) => sql`${c}`), sql`, `)})`);
  }

  switch (input.kpi) {
    case "caiu":
      conds.push(eq(t.acompanhamento, "Caiu"));
      break;
    case "sem_giro":
      conds.push(eq(t.qtdVendidaMes, 0));
      break;
    case "vencendo_30":
      conds.push(isNotNull(t.loteVencimento));
      conds.push(gte(t.loteVencimento, hojeSP()));
      conds.push(lte(t.loteVencimento, somarDias(hojeSP(), 30)));
      break;
  }

  if (input.busca && input.busca.trim()) {
    const term = `%${input.busca.trim()}%`;
    conds.push(
      or(
        sql`${t.codInterno} LIKE ${term}`,
        sql`${t.ean} LIKE ${term}`,
        sql`${t.descricao} LIKE ${term}`,
        sql`${t.fabricante} LIKE ${term}`,
        sql`${t.fornecedor} LIKE ${term}`,
      ),
    );
  }

  return conds.filter((c): c is SQL => c !== undefined);
}

/**
 * Opções de um funil com a contagem de cada valor, nas linhas da FACETA (`onde` = os filtros das
 * outras colunas). Sem `onde`, o universo inteiro da carga.
 */
async function opcoesDaColuna(coluna: AnyMySqlColumn, onde?: SQL): Promise<OpcaoFunil[]> {
  const conn = await db();
  const linhas = await conn
    .select({ valor: coluna, contagem: count() })
    .from(pescadorTriagem)
    .where(onde)
    .groupBy(coluna)
    .orderBy(asc(coluna));
  let vazio = 0;
  const opcoes: OpcaoFunil[] = [];
  for (const l of linhas) {
    const v = l.valor == null ? "" : String(l.valor).trim();
    if (v === "") vazio += Number(l.contagem);
    else opcoes.push({ value: v, label: v, contagem: Number(l.contagem) });
  }
  if (vazio > 0) opcoes.push({ value: SEM_VALOR, label: "(vazio)", contagem: vazio });
  return opcoes;
}

/** Coluna de cada chave ordenável — o `Record` sobre a lista fechada faz o TS cobrar a coluna de
 *  toda chave nova (ver `ORDENAVEIS_TRIAGEM`). */
const SORTABLE_TRIAGEM_COLUMNS: Record<OrdenavelTriagem, AnyMySqlColumn | SQL> = {
  codInterno: pescadorTriagem.codInterno,
  ean: pescadorTriagem.ean,
  descricao: pescadorTriagem.descricao,
  fornecedor: pescadorTriagem.fornecedor,
  estoqueSc: pescadorTriagem.estoqueSc,
  curvaAbc: pescadorTriagem.curvaAbc,
  acompanhamento: pescadorTriagem.acompanhamento,
  precoUnitario: pescadorTriagem.precoUnitario,
  percMc: pescadorTriagem.percMc,
  /* ⚠️ A coluna Markup da tela é pelo CUSTO MÉDIO (a regra da Formação de Preço); a coluna `markup`
     da consulta é pela ÚLTIMA COMPRA. Ordenar por ela punha a tabela numa ordem que não é a do
     número exibido. */
  markup: sql`CASE WHEN ${pescadorTriagem.vlrCustoMedio} > 0 THEN ${pescadorTriagem.precoUnitario} / ${pescadorTriagem.vlrCustoMedio} END`,
  giroEstoque: pescadorTriagem.giroEstoque,
  codLote: pescadorTriagem.codLote,
  loteVencimento: pescadorTriagem.loteVencimento,
  vlrCustoMedio: pescadorTriagem.vlrCustoMedio,
  descontoPerc: pescadorTriagem.descontoPerc,
  qtdVendidaMes: pescadorTriagem.qtdVendidaMes,
  qtdVendidaMesAnterior: pescadorTriagem.qtdVendidaMesAnterior,
  loteEstoque: pescadorTriagem.loteEstoque,
  politica: pescadorTriagem.politica,
};

/** Ordenação da Triagem, com o código como desempate (a paginação precisa de ordem estável). */
function ordemTriagem(sortBy: OrdenavelTriagem | undefined, sortDir: "asc" | "desc") {
  const col = SORTABLE_TRIAGEM_COLUMNS[sortBy ?? "codInterno"];
  return [sortDir === "desc" ? desc(col) : asc(col), asc(pescadorTriagem.codInterno)];
}

/** Teto do export — a triagem inteira de hoje cabe com folga; acima disso algo está errado. */
const MAX_LINHAS_EXPORT = 20_000;

/* ─── Router ─────────────────────────────────────────────────────────────── */

export const pescadorRouter = router({
  /** Metadados da última carga: versão, data de geração, totais. */
  getMeta: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .query(async () => {
      const conn = await db();
      const rows = await conn.select().from(pescadorMeta).orderBy(desc(pescadorMeta.geradoEm)).limit(1);
      return rows[0] ?? null;
    }),

  /**
   * KPIs agregados da Triagem (respeitando o funil de política, se houver), numa consulta só.
   * Usados nos cards clicáveis: queda, sem giro, vencendo ≤30d.
   */
  getKpis: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(z.object({ politicas: valoresSchema }))
    .query(async ({ input }) => {
      const conn = await db();
      const t = pescadorTriagem;
      const [r] = await conn
        .select({
          total: somaSql(sql`COUNT(*)`),
          caiu: somaSql(sql`SUM(CASE WHEN ${t.acompanhamento} = 'Caiu' THEN 1 ELSE 0 END)`),
          semGiro: somaSql(sql`SUM(CASE WHEN ${t.qtdVendidaMes} = 0 THEN 1 ELSE 0 END)`),
          vencendo30: somaSql(
            sql`SUM(CASE WHEN ${t.loteVencimento} BETWEEN ${hojeSP()} AND ${somarDias(hojeSP(), 30)} THEN 1 ELSE 0 END)`,
          ),
        })
        .from(t)
        .where(funilSql(t.politica, input.politicas, SEM_VALOR));
      return {
        total: r?.total ?? 0,
        caiu: r?.caiu ?? 0,
        semGiro: r?.semGiro ?? 0,
        vencendo30: r?.vencendo30 ?? 0,
      };
    }),

  /** Lista paginada da Triagem com filtros. */
  getTriagem: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(triagemFiltersSchema)
    .query(async ({ input }) => {
      const conn = await db();
      const conds = buildTriagemWhere(input);
      const whereExpr = conds.length > 0 ? and(...conds) : undefined;


      const [totalRow] = await conn
        .select({ total: count() })
        .from(pescadorTriagem)
        .where(whereExpr);

      const rows = await conn
        .select()
        .from(pescadorTriagem)
        .where(whereExpr)
        .orderBy(...ordemTriagem(input.sortBy, input.sortDir))
        .limit(input.pageSize)
        .offset((input.page - 1) * input.pageSize);

      return {
        rows,
        total: Number(totalRow?.total ?? 0),
        page: input.page,
        pageSize: input.pageSize,
      };
    }),

  /** Distinct values de campos usados em filtros (curvas ABC, políticas, origens). */
  /**
   * **Exportar .xlsx** — mesma regra dos painéis de estoque: os **selecionados** ou, sem seleção,
   * **todo o conjunto filtrado** (não só a página na tela, que era o que o CSV antigo levava).
   *
   * A simulação vai junto: o Pç un. editado e as premissas sobrescritas chegam no input e passam
   * pela MESMA `simularLinha` da tela, para a planilha dizer o que o operador está vendo.
   * Todas as colunas saem sempre — "Ver mais colunas" é um ajuste de tela, não de planilha.
   */
  exportXlsx: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(
      triagemFiltersSchema.omit({ page: true, pageSize: true }).extend({
        ids: z.array(z.number().int()).max(MAX_LINHAS_EXPORT).optional(),
        /** Pç un. simulado por linha (id → preço; `null` = campo apagado). */
        precos: z.record(z.string(), z.number().nullable()).optional(),
        premissas: z.partialRecord(z.enum(PREMISSA_KEYS), z.number()).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const conn = await db();
      const conds = buildTriagemWhere(input);
      if (input.ids?.length) {
        conds.push(sql`${pescadorTriagem.id} IN (${sql.join(input.ids.map((id) => sql`${id}`), sql`, `)})`);
      }
      const rows = await conn
        .select()
        .from(pescadorTriagem)
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(...ordemTriagem(input.sortBy, input.sortDir))
        .limit(MAX_LINHAS_EXPORT + 1);
      if (rows.length > MAX_LINHAS_EXPORT) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `O filtro atual passa de ${MAX_LINHAS_EXPORT.toLocaleString("pt-BR")} linhas — refine antes de exportar.`,
        });
      }

      const premissas = input.premissas ?? {};
      const dias = Array.from({ length: 15 }, (_, i) => i + 1);
      const primeira = rows[0] as Record<string, unknown> | undefined;
      const headers = [
        "Cód.", "EAN", "Descrição", "Fornecedor", "Estoque", "ABC", "Acomp.",
        ...dias.map((d) => {
          const dia = primeira?.[`dataD${d}`] as string | null | undefined;
          return `Vd ${dia ? formatarDataBrCurta(String(dia).slice(0, 10)) : `D${d}`}`;
        }),
        "Pç últ. venda", "Pç un.", "MC %", "Markup %", "Giro", "Cód. Lote", "Vencim.",
        "Custo méd.", "Desc %", "Vd mês", "Vd mês ant.", "Estoq. lote", "Embalagem", "Política",
      ];
      const linhas = rows.map((r) => {
        const editado = input.precos?.[String(r.id)];
        const sim = simularLinha(r, editado, premissas);
        const bruto = r as unknown as Record<string, number | null>;
        return [
          r.codInterno, r.ean, r.descricao, r.fornecedor ?? "", r.estoqueSc, r.curvaAbc ?? "",
          r.acompanhamento ?? "",
          ...dias.map((d) => bruto[`vendaD${d}`] ?? 0),
          r.precoPraticado ?? "", sim.preco ?? "", sim.percMc ?? "", sim.markup ?? "",
          r.giroEstoque ?? r.giroMes ?? "", r.codLote ?? "",
          celulaDia(r.loteVencimento),
          r.vlrCustoMedio ?? "", r.descontoPerc ?? "", r.qtdVendidaMes ?? 0,
          r.qtdVendidaMesAnterior ?? 0, r.loteEstoque ?? 0, r.embalagem ?? "", r.politica,
        ];
      });

      const ws = XLSX.utils.aoa_to_sheet([headers, ...linhas]);
      ws["!cols"] = larguraDasColunas(headers, linhas, { Descrição: 40, Fornecedor: 28 });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Triagem");
      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return { base64: buffer.toString("base64"), filename: `pescador_triagem_${hojeSP()}.xlsx` };
    }),

  /**
   * Opções dos funis da tabela, com a contagem de cada valor pela **faceta** (nov/2026, padrão das
   * tabelas do projeto — ver `linhasDaFaceta`): cada funil conta com TODOS os outros filtros da tela
   * aplicados (funis, busca, KPI, drill-down) e sem o dele — senão marcar um valor apagaria os
   * vizinhos do mesmo funil. O valor marcado que zerar continua na lista (o `ColunaFiltro` o repõe
   * com 0). Uma chave por coluna com funil (`FUNIS_TRIAGEM`).
   */
  getTriagemFacets: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(filtrosBaseSchema.extend({ codInternosIn: z.array(z.string()).optional() }).optional())
    .query(async ({ input }): Promise<{ funis: Record<ColunaComFunil, OpcaoFunil[]> }> => {
      const conn = await db();
      const t = pescadorTriagem;
      const filtros: TriagemFilters = input ?? {};
      /** Os filtros da tela SEM o do funil `coluna`. */
      const semOFunil = (coluna: ColunaComFunil): SQL | undefined => {
        const conds = buildTriagemWhere({ ...filtros, [FUNIS_TRIAGEM[coluna]]: undefined });
        return conds.length ? and(...conds) : undefined;
      };
      const contasDaFaceta = (coluna: ColunaComFunil, campos: Record<string, SQL>) =>
        conn
          .select(Object.fromEntries(Object.entries(campos).map(([k, cond]) => [k, somaSql(sql`SUM(CASE WHEN ${cond} THEN 1 ELSE 0 END)`)])))
          .from(t)
          .where(semOFunil(coluna));
      const [politica, fornecedor, abc, acompBruto, [movimento], [faixas]] = await Promise.all([
        opcoesDaColuna(t.politica, semOFunil("politica")),
        opcoesDaColuna(t.fornecedor, semOFunil("fornecedor")),
        opcoesDaColuna(t.curvaAbc, semOFunil("abc")),
        opcoesDaColuna(t.acompanhamento, semOFunil("acomp")),
        contasDaFaceta("acomp", { comMovimento: comMovimentoSql() }),
        contasDaFaceta("estoqueSc", Object.fromEntries(FAIXAS_ESTOQUE.map((f) => [f.value, faixaEstoqueSql(f.value)]))),
      ]);
      const c = { ...(movimento as Record<string, number> | undefined), ...(faixas as Record<string, number> | undefined) };
      /* Status na ordem do painel (`STATUS_ACOMPANHAMENTO`), não alfabética; "Com movimento" no topo. */
      const ordem = (v: string) => {
        const i = (STATUS_ACOMPANHAMENTO as readonly string[]).indexOf(v);
        return v === SEM_VALOR ? 999 : i < 0 ? 500 : i;
      };
      const acomp = [
        { value: COM_MOVIMENTO, label: "Com movimento", contagem: c?.comMovimento ?? 0 },
        ...acompBruto.sort((a, b) => ordem(a.value) - ordem(b.value)),
      ];
      const estoqueSc = FAIXAS_ESTOQUE.map((f) => ({ value: f.value, label: f.label, contagem: c?.[f.value] ?? 0 }));
      return { funis: { politica, fornecedor, abc, acomp, estoqueSc } };
    }),

  /**
   * Comparativo 7×7: sobre TODO o conjunto filtrado, agrega venda dos 7 dias úteis mais
   * recentes × os 7 anteriores (14 dias completos, excluindo o dia corrente). Devolve os
   * totais (itens/unidades/valor aprox./MC gerada) e, por categoria de movimento, a lista de
   * códigos p/ o drill-down filtrar a tabela. Valor = unidades × preço atual (aprox., até a
   * API de pedidos trazer o valor real); MC gerada = unidades × MC por unidade (estimada).
   */
  getComparativo7x7: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(comparativoFiltersSchema)
    .query(async ({ input }) => {
      const conn = await db();
      const conds = buildTriagemWhere(input);
      const rows = await conn
        .select()
        .from(pescadorTriagem)
        .where(conds.length > 0 ? and(...conds) : undefined);

      // Exclui o dia corrente (D1) quando ele é hoje — mesma regra do status.
      const hojeSp = hojeSP();
      const dataD1 = rows[0]?.dataD1 ? String(rows[0].dataD1).slice(0, 10) : null;
      const base = dataD1 === hojeSp ? 1 : 0; // índice do 1º dia útil COMPLETO (0-based)

      const somaBucket = (row: Record<string, unknown>, from: number) => {
        let s = 0;
        for (let i = from; i < from + 7; i++) s += Number(row[`vendaD${i + 1}`] ?? 0);
        return s;
      };

      type Ag = {
        codInterno: string; ean: string; descricao: string; fabricante: string | null;
        recente: number; anterior: number; recValor: number; antValor: number; recMc: number; antMc: number;
      };
      const porCod = new Map<string, Ag>();
      for (const r of rows as unknown as Record<string, any>[]) {
        const rec = somaBucket(r, base);
        const ant = somaBucket(r, base + 7);
        if (rec === 0 && ant === 0) continue; // sem venda nos 14 dias → fora do comparativo
        const preco = Number(r.precoPraticado ?? 0);
        const mcUn = Number(r.mc ?? 0);
        const key = String(r.codInterno);
        let a = porCod.get(key);
        if (!a) {
          a = { codInterno: key, ean: String(r.ean), descricao: String(r.descricao), fabricante: r.fabricante ?? null,
            recente: 0, anterior: 0, recValor: 0, antValor: 0, recMc: 0, antMc: 0 };
          porCod.set(key, a);
        }
        a.recente += rec; a.anterior += ant;
        a.recValor += rec * preco; a.antValor += ant * preco;
        a.recMc += rec * mcUn; a.antMc += ant * mcUn;
      }
      const itens = Array.from(porCod.values());
      const soma = (sel: (i: Ag) => number) => itens.reduce((s, i) => s + sel(i), 0);

      const totais = {
        recente: { itens: itens.filter((i) => i.recente > 0).length, unidades: soma((i) => i.recente), valor: soma((i) => i.recValor), mcGerada: soma((i) => i.recMc) },
        anterior: { itens: itens.filter((i) => i.anterior > 0).length, unidades: soma((i) => i.anterior), valor: soma((i) => i.antValor), mcGerada: soma((i) => i.antMc) },
      };

      const cats = { entraram: [] as Ag[], deixou: [] as Ag[], aceleraram: [] as Ag[], desaceleraram: [] as Ag[], mantidos: [] as Ag[] };
      const classifica = (i: Ag): keyof typeof cats => {
        if (i.recente > 0 && i.anterior === 0) return "entraram";
        if (i.anterior > 0 && i.recente === 0) return "deixou";
        if (i.recente > i.anterior) return "aceleraram";
        if (i.recente < i.anterior) return "desaceleraram";
        return "mantidos";
      };
      for (const i of itens) cats[classifica(i)].push(i);
      // Ordena cada categoria pela maior perda (anterior − recente), depois por valor perdido.
      for (const k of Object.keys(cats) as Array<keyof typeof cats>) {
        cats[k].sort((a, b) => (b.anterior - b.recente) - (a.anterior - a.recente) || (b.antValor - b.recValor) - (a.antValor - a.recValor));
      }

      const categorias = Object.fromEntries(
        (Object.keys(cats) as Array<keyof typeof cats>).map((k) => [k, {
          count: cats[k].length,
          codInternos: cats[k].map((i) => i.codInterno),
        }]),
      );

      return {
        base,
        janela: { recente: [base + 1, base + 7] as [number, number], anterior: [base + 8, base + 14] as [number, number] },
        totais,
        categorias,
      };
    }),

  /** Drill-down: tudo o que temos sobre um produto (cod_interno + política). */
  getProdutoDetalhe: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(z.object({
      codInterno: z.string().min(1),
      politica: politicaSchema.optional(),
    }))
    .query(async ({ input }) => {
      const conn = await db();
      const triagemConds: SQL[] = [eq(pescadorTriagem.codInterno, input.codInterno)];
      if (input.politica) {
        triagemConds.push(eq(pescadorTriagem.politica, input.politica));
      }
      const triagemRows = await conn
        .select()
        .from(pescadorTriagem)
        .where(and(...triagemConds));

      const pedidosRows = await conn
        .select({
          item: pescadorPedidosItens,
          pedido: pescadorPedidos,
        })
        .from(pescadorPedidosItens)
        .innerJoin(pescadorPedidos, eq(pescadorPedidosItens.pedidoId, pescadorPedidos.id))
        .where(eq(pescadorPedidosItens.codInterno, input.codInterno))
        .orderBy(desc(pescadorPedidos.dataPedido))
        .limit(50);

      const historicoRows = await conn
        .select()
        .from(pescadorHistorico)
        .where(eq(pescadorHistorico.codInterno, input.codInterno))
        .orderBy(desc(pescadorHistorico.dataEmissao))
        .limit(100);

      if (triagemRows.length === 0 && pedidosRows.length === 0 && historicoRows.length === 0) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Produto não encontrado em nenhuma das consultas." });
      }

      return {
        triagem: triagemRows,
        pedidos: pedidosRows,
        historico: historicoRows,
        tolerancia: await carregarTolerancia(),
      };
    }),

  /**
   * Um pedido inteiro — o drill-down da aba Pedidos da modal do produto: cabeçalho + TODOS os itens
   * (não só o do produto que abriu). Pelo `id` do portal, porque o nº do pedido de venda vem "0" nos
   * rejeitados (mais da metade da base de dev) e não identifica nada.
   */
  getPedido: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(z.object({ pedidoId: z.number().int().positive() }))
    .query(async ({ input }) => {
      const conn = await db();
      const [pedido] = await conn
        .select()
        .from(pescadorPedidos)
        .where(eq(pescadorPedidos.id, input.pedidoId))
        .limit(1);
      if (!pedido) throw new TRPCError({ code: "NOT_FOUND", message: "Pedido não encontrado na carga atual." });
      const itens = await conn
        .select()
        .from(pescadorPedidosItens)
        .where(eq(pescadorPedidosItens.pedidoId, input.pedidoId))
        .orderBy(asc(pescadorPedidosItens.descricao))
        .limit(500);
      return { pedido, itens };
    }),

  /*
   * Aba Pedidos — tudo resolvido no servidor (`server/db/pescadorPedidos.ts`): a tela recebe a
   * página, não a janela. Até out/2026 a aba baixava a janela inteira (teto de 25 mil linhas) e
   * filtrava no navegador; com a 88371 a janela tem 48 mil e já vinha cortada.
   *
   * Status reais do ERP: 'APROVADO' | 'PARCIAL' | 'REJEITADO TOTAL'.
   */

  /** Opções dos filtros (universo inteiro, com contagem) + a janela guardada e a hora da carga. */
  getPedidosOpcoes: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .query(() => opcoesPedidos()),

  /** KPIs e principais motivos do recorte — à parte da lista para trocar de página não refazê-los. */
  getPedidosResumo: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(pedidosFiltrosSchema)
    .query(({ input }) => resumoPedidos(input)),

  /** Uma página da visão escolhida (por item, por pedido ou tabela). */
  getPedidos: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(pedidosListaSchema)
    .query(({ input }) =>
      listarPedidos(input.filtros, {
        visao: input.visao,
        page: input.page,
        pageSize: input.pageSize,
        ordem: { coluna: input.ordem, dir: input.dir },
      }),
    ),

  /** As linhas de um grupo, no recorte — buscadas ao expandir. */
  getPedidosLinhas: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(z.object({ filtros: pedidosFiltrosSchema, grupo: grupoPedidosSchema }))
    .query(({ input }) => linhasDoGrupo(input.filtros, input.grupo)),

  /**
   * Aba Histórico: a página da lista, os KPIs do recorte, a janela guardada e a tolerância vigente,
   * numa chamada só — os quatro precisam concordar (a situação de cada linha sai da MESMA tolerância
   * que os KPIs contaram).
   */
  getHistorico: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(historicoListaSchema)
    .query(async ({ input }) => {
      const tolerancia = await carregarTolerancia();
      const [{ rows, total }, resumo, janela] = await Promise.all([
        listarHistorico(input, tolerancia, input),
        resumoHistorico(input, tolerancia),
        janelaHistorico(),
      ]);
      return { rows, total, page: input.page, pageSize: input.pageSize, resumo, janela, tolerancia };
    }),

  /** Evolução diária de um produto (praticado × política da venda) — o gráfico da aba. */
  getHistoricoSerie: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(z.object({ codInterno: z.string().min(1).max(32), de: diaOpcional, ate: diaOpcional }))
    .query(({ input }) => serieDoProduto(input.codInterno, input.de, input.ate)),

  /**
   * Ajusta a tolerância da divergência (R$ por unidade). É de quem EDITA o Pescador — muda o que
   * a aba chama de "fora da política" para todo mundo. Também editável em Admin → Parâmetros.
   */
  setToleranciaHistorico: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.UPDATE))
    .input(z.object({ valor: z.number().min(0).max(TOLERANCIA_MAXIMA) }))
    .mutation(async ({ ctx, input }) => {
      const problema = problemaNaTolerancia(input.valor);
      if (problema) throw new TRPCError({ code: "BAD_REQUEST", message: problema });
      await salvarTolerancia(input.valor, ctx.user.name ?? ctx.user.email ?? "usuário " + ctx.user.id);
      return { tolerancia: input.valor };
    }),

  /** Planilha do recorte da aba (mesmos filtros), com a situação calculada pela mesma tolerância. */
  exportHistorico: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .input(historicoFiltrosSchema)
    .mutation(async ({ input }) => {
      const tolerancia = await carregarTolerancia();
      const rows = await linhasParaExportar(input, tolerancia, MAX_LINHAS_EXPORT_HISTORICO);
      if (rows.length > MAX_LINHAS_EXPORT_HISTORICO) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "O filtro atual passa de " + MAX_LINHAS_EXPORT_HISTORICO.toLocaleString("pt-BR") + " linhas — refine antes de exportar.",
        });
      }
      const r2 = (n: number | null) => (n == null ? "" : Math.round(n * 100) / 100);
      const cab = [
        "Emissão", "Nota", "Série", "Item", "Pedido de venda", "Pedido do cliente", "CNPJ", "Código", "EAN", "Produto",
        "Fabricante", "Política", "Lote", "Vencimento do lote", "Qtd", "Preço bruto", "Desconto %", "Praticado",
        "Política na venda", "Desconto da política %", "Política hoje", "Diferença/un.", "Impacto R$", "Situação", "Valor do item",
      ];
      const linhas = rows.map((r) => {
        const dif = diferencaUnitaria(r.precoLiquido, r.precoPoliticaVenda);
        return [
          celulaDia(r.dataEmissao), r.numeroNota, r.serieNota ?? "", r.seqItem, r.pedidoVenda ?? "", r.codigoPedidoCliente ?? "",
          r.cnpjCliente ?? "", r.codInterno, r.ean ?? "", r.descricao ?? "", r.fabricante ?? "", r.politica ?? "",
          r.codLote ?? "", celulaDia(r.loteVencimento), r.qtdFaturada ?? 0, r2(r.precoBruto), r2(r.descontoPerc),
          r2(r.precoLiquido), r2(r.precoPoliticaVenda), r2(r.descontoPoliticaPerc), r2(r.precoPoliticaHoje),
          dif ?? "", dif == null ? "" : r2(dif * (r.qtdFaturada ?? 0)),
          ROTULO_SITUACAO[situacaoPreco(r.precoLiquido, r.precoPoliticaVenda, tolerancia)], r2(r.valorTotalItem),
        ];
      });
      const periodo = (input.de ? formatarDataBr(input.de) : "início da janela") + " a " + (input.ate ? formatarDataBr(input.ate) : "hoje");
      const topo = [
        ["HISTÓRICO DE PREÇO — PESCADOR"],
        ["Período", periodo],
        ["Tolerância", "diferença acima de R$ " + tolerancia.toFixed(2).replace(".", ",") + " por unidade"],
        [],
      ];
      const ws = XLSX.utils.aoa_to_sheet([...topo, cab, ...linhas]);
      ws["!cols"] = larguraDasColunas(cab, linhas, { Produto: 44, Situação: 26 });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Histórico");
      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return { base64: buffer.toString("base64"), filename: "pescador_historico_" + hojeSP() + ".xlsx", linhas: rows.length };
    }),

  /**
   * Dispara a atualização de Triagem, Pedidos e Histórico (as mesmas rotinas dos agendamentos) e
   * volta NA HORA — a carga roda em segundo plano e a tela acompanha por `getAtualizacao`.
   */
  sync: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.UPDATE))
    .mutation(() => iniciarAtualizacao()),

  /**
   * A política em análise e de qual política são os dados de cada aba agora. Na troca, as três
   * partes carregam em paralelo e uma pode falhar — a tela usa isto para nunca apresentar dado de
   * uma política como se fosse da outra.
   */
  getPolitica: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .query(async () => {
      const conn = await db();
      const [mc, [meta], pedidos, historico] = await Promise.all([
        loadMcParams(),
        conn.select({ idPolCom: pescadorMeta.idPolCom }).from(pescadorMeta).orderBy(desc(pescadorMeta.geradoEm)).limit(1),
        conn.selectDistinct({ politicas: pescadorPedidosDia.politicas }).from(pescadorPedidosDia),
        conn.selectDistinct({ politicas: pescadorHistoricoDia.politicas }).from(pescadorHistoricoDia),
      ]);
      return {
        ativa: politicaAtiva(mc.idPolCom),
        opcoes: POLITICAS_PESCADOR,
        carregada: {
          triagem: politicaCarregada(meta ? [meta.idPolCom] : []),
          pedidos: politicaCarregada(pedidos.map((p) => p.politicas)),
          historico: politicaCarregada(historico.map((p) => p.politicas)),
        },
      };
    }),

  /**
   * Troca a política em análise e dispara a carga dela em segundo plano: os dados da anterior são
   * SUBSTITUÍDOS nas três abas (uma política por vez). De quem EDITA o Pescador — muda o painel
   * de todo mundo.
   */
  trocarPolitica: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.UPDATE))
    .input(z.object({ idPolCom: z.number().int().refine((id) => politicaPorId(id) != null, "Política fora da lista do Pescador.") }))
    .mutation(async ({ ctx, input }) => {
      /* Trocar no meio de uma carga gravaria a política nova enquanto a carga velha ainda escreve a
         antiga — o painel terminaria misturado. */
      if (estadoDaAtualizacao().rodando) {
        throw new TRPCError({ code: "CONFLICT", message: "Há uma atualização em andamento — aguarde ela terminar para trocar de política." });
      }
      await salvarPoliticaAtiva(input.idPolCom, ctx.user.name ?? ctx.user.email ?? `usuário ${ctx.user.id}`);
      return iniciarAtualizacao();
    }),

  /** Estado da atualização em segundo plano — de leitura: quem abre a tela no meio vê que ela roda. */
  getAtualizacao: protectedProcedure
    .use(requirePermission(MODULES.PESCADOR, ACTIONS.READ))
    .query(() => estadoDaAtualizacao()),
});
