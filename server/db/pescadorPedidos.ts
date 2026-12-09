import { and, asc, desc, eq, gte, inArray, isNotNull, lte, ne, or, sql, type SQL } from "drizzle-orm";

import { pescadorPedidos, pescadorPedidosDia, pescadorPedidosItens } from "../../drizzle/schema";
import { getDb } from "../db";
import { dataSql, numeroSql, somaSql, textoSqlNulavel } from "./sqlAgregados";
import {
  STATUS_ITEM,
  recortaItens,
  statusDoPedido,
  type ColunaTabelaPedidos,
  type FiltrosPedidos,
} from "@shared/pescadorPedidos";

/**
 * Consultas da aba Pedidos do Pescador. Até out/2026 a aba recebia a janela inteira (pedido × item)
 * e filtrava no navegador, com teto de 25 mil linhas — e com a política 88371 a janela passou a ter
 * 48 mil: a aba já vinha cortada, e com mais redes ficaria inviável. Agora filtro, KPIs, agrupamento
 * e paginação acontecem aqui, e a tela recebe só a página.
 *
 * As regras são as mesmas que a tela aplicava (`shared/pescadorPedidos.ts`), escritas em SQL:
 * KPIs por SKU DISTINTO, opções dos filtros do universo inteiro, motivos do recorte sem o próprio
 * filtro de motivo, rejeitados primeiro na visão por item. Conferido contra a versão do navegador
 * nas 48.351 linhas de dev, em vários recortes, antes de ela sair.
 */

async function db() {
  const conn = await getDb();
  if (!conn) throw new Error("Banco de dados indisponível.");
  return conn;
}

const it = pescadorPedidosItens;
const pe = pescadorPedidos;
const juncao = eq(it.pedidoId, pe.id);

/* ─────────────────────────────────────── Filtros ─────────────────────────────────────── */

/**
 * O recorte. A busca olha produto (código, descrição, EAN) e pedido (nº de venda e do cliente) —
 * quem chega com o número de um pedido na mão quer achá-lo sem trocar de campo. Acento e caixa não
 * importam: a colação das tabelas (utf8mb4_unicode_ci) já compara "genérico" = "GENERICO".
 */
function condicoes(f: FiltrosPedidos, opcoes: { semMotivo?: boolean } = {}): SQL | undefined {
  const c: (SQL | undefined)[] = [
    f.politica ? eq(it.politica, f.politica) : undefined,
    f.status.length ? inArray(it.statusAtendimento, [...f.status]) : undefined,
    !opcoes.semMotivo && f.motivos.length ? inArray(it.motivoRejeicaoItem, [...f.motivos]) : undefined,
    f.lojas.length ? inArray(pe.cnpjCliente, [...f.lojas]) : undefined,
    f.de ? gte(pe.dataPedido, f.de) : undefined,
    f.ate ? lte(pe.dataPedido, f.ate) : undefined,
  ];
  const termo = f.busca.trim();
  if (termo) {
    const like = `%${termo}%`;
    c.push(
      or(
        sql`${it.codInterno} LIKE ${like}`,
        sql`${it.descricao} LIKE ${like}`,
        sql`${it.ean} LIKE ${like}`,
        sql`${pe.numeroPedidoVenda} LIKE ${like}`,
        sql`${pe.codigoPedidoCliente} LIKE ${like}`,
      ),
    );
  }
  const validas = c.filter((x): x is SQL => x !== undefined);
  return validas.length ? and(...validas) : undefined;
}

/* ─────────────────────────────────────── Opções e resumo ─────────────────────────────────────── */

/** Ordem de leitura dos status (o que exige ação primeiro) — a mesma de `STATUS_ITEM`. */
const ordemDoStatus = (col: SQL) =>
  sql`CASE ${col} ${sql.join(STATUS_ITEM.map((s, i) => sql`WHEN ${s} THEN ${i}`), sql` `)} ELSE 9 END`;

/**
 * Opções de cada filtro com o nº de linhas de cada valor, do universo INTEIRO (lista que encolhe a
 * cada marcação deixa o operador sem como voltar atrás), mais a janela guardada.
 */
export async function opcoesPedidos() {
  const conn = await db();
  const contagem = (col: typeof it.statusAtendimento | typeof it.motivoRejeicaoItem | typeof it.politica | typeof pe.cnpjCliente) =>
    conn
      .select({ value: col, contagem: somaSql(sql`COUNT(*)`) })
      .from(it)
      .innerJoin(pe, juncao)
      .where(and(isNotNull(col), ne(col, "")))
      .groupBy(col)
      .orderBy(desc(sql`COUNT(*)`), asc(col));
  const [status, motivos, lojas, politicas, [janela], [controle]] = await Promise.all([
    contagem(it.statusAtendimento),
    contagem(it.motivoRejeicaoItem),
    contagem(pe.cnpjCliente),
    contagem(it.politica),
    conn
      .select({
        primeiroDia: textoSqlNulavel(sql`DATE_FORMAT(MIN(${pe.dataPedido}), '%Y-%m-%d')`),
        ultimoDia: textoSqlNulavel(sql`DATE_FORMAT(MAX(${pe.dataPedido}), '%Y-%m-%d')`),
      })
      .from(pe),
    conn.select({ atualizadoEm: dataSql(sql`MAX(${pescadorPedidosDia.carregadoEm})`) }).from(pescadorPedidosDia),
  ]);
  const ordem = (v: string) => {
    const i = (STATUS_ITEM as readonly string[]).indexOf(v);
    return i < 0 ? 9 : i;
  };
  const texto = (l: { value: string | null; contagem: number }) => ({ value: String(l.value), contagem: l.contagem });
  const dia = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : null);
  return {
    status: status.map(texto).sort((a, b) => ordem(a.value) - ordem(b.value)),
    motivos: motivos.map(texto),
    lojas: lojas.map(texto),
    politicas: politicas.map(texto).sort((a, b) => a.value.localeCompare(b.value, "pt-BR")),
    primeiroDia: dia(janela?.primeiroDia),
    ultimoDia: dia(janela?.ultimoDia),
    atualizadoEm: controle?.atualizadoEm ?? null,
  };
}

/** Quantos chips de motivo a aba mostra. */
const LIMITE_MOTIVOS = 6;

/**
 * KPIs do recorte por SKU DISTINTO (um produto rejeitado em 30 pedidos conta 1 em "com rejeição"; um
 * SKU pode estar nas três contagens — elas não somam o total) e os principais motivos.
 *
 * Os motivos seguem TODOS os filtros menos o próprio motivo: contados sobre o recorte já filtrado por
 * motivo, marcar um chip sumia com os outros e não havia como marcar o segundo.
 */
export async function resumoPedidos(f: FiltrosPedidos) {
  const conn = await db();
  const cod = it.codInterno;
  const st = it.statusAtendimento;
  const [[k], motivos] = await Promise.all([
    conn
      .select({
        linhas: somaSql(sql`COUNT(*)`),
        pedidos: somaSql(sql`COUNT(DISTINCT ${it.pedidoId})`),
        skus: somaSql(sql`COUNT(DISTINCT ${cod})`),
        aprovados: somaSql(sql`COUNT(DISTINCT CASE WHEN ${st} = 'APROVADO' THEN ${cod} END)`),
        parciais: somaSql(sql`COUNT(DISTINCT CASE WHEN ${st} = 'PARCIAL' THEN ${cod} END)`),
        /* Todo status que não é aprovado nem parcial conta como rejeição, inclusive o vazio — a mesma
           régua de antes. */
        rejeitados: somaSql(
          sql`COUNT(DISTINCT CASE WHEN ${st} IS NULL OR ${st} NOT IN ('APROVADO', 'PARCIAL') THEN ${cod} END)`,
        ),
      })
      .from(it)
      .innerJoin(pe, juncao)
      .where(condicoes(f)),
    conn
      .select({
        motivo: it.motivoRejeicaoItem,
        skus: somaSql(sql`COUNT(DISTINCT ${cod})`),
        linhas: somaSql(sql`COUNT(*)`),
      })
      .from(it)
      .innerJoin(pe, juncao)
      .where(and(condicoes(f, { semMotivo: true }), isNotNull(it.motivoRejeicaoItem), ne(it.motivoRejeicaoItem, "")))
      .groupBy(it.motivoRejeicaoItem)
      .orderBy(desc(sql`COUNT(DISTINCT ${cod})`), desc(sql`COUNT(*)`), asc(it.motivoRejeicaoItem))
      .limit(LIMITE_MOTIVOS),
  ]);
  return {
    kpis: {
      linhas: k?.linhas ?? 0,
      pedidos: k?.pedidos ?? 0,
      skus: k?.skus ?? 0,
      aprovados: k?.aprovados ?? 0,
      parciais: k?.parciais ?? 0,
      rejeitados: k?.rejeitados ?? 0,
    },
    motivos: motivos.map((m) => ({ motivo: String(m.motivo), skus: m.skus, linhas: m.linhas })),
  };
}

/* ─────────────────────────────────────── Linhas ─────────────────────────────────────── */

/** As colunas de uma linha (pedido × item) — a MESMA forma nas três visões e no detalhe. */
const COLUNAS_LINHA = {
  itemId: it.id,
  codInterno: it.codInterno,
  ean: it.ean,
  descricao: it.descricao,
  fabricante: it.fabricante,
  politica: it.politica,
  qtdSolicitada: it.qtdSolicitada,
  qtdAtendida: it.qtdAtendida,
  statusAtendimento: it.statusAtendimento,
  motivoRejeicaoItem: it.motivoRejeicaoItem,
  precoUnitarioPedido: it.precoUnitarioPedido,
  valorTotalItemPedido: it.valorTotalItemPedido,
  valorAtendidoItem: it.valorAtendidoItem,
  pedidoId: pe.id,
  dataPedido: pe.dataPedido,
  numeroPedidoVenda: pe.numeroPedidoVenda,
  codigoPedidoCliente: pe.codigoPedidoCliente,
  cnpjCliente: pe.cnpjCliente,
  valorTotalPedido: pe.valorTotalPedido,
};

type Ordem = { coluna: ColunaTabelaPedidos; dir: "asc" | "desc" };

/**
 * Coluna de ordenação da visão Tabela. Código, pedido e CNPJ são texto com dígitos: ordenam pelo
 * comprimento e depois pelo texto, que é a ordem numérica ("99" antes de "100"), como a tela fazia.
 * O `Record` sobre a lista fechada cobra a coluna de toda chave nova.
 */
const ORDEM_TABELA: Record<ColunaTabelaPedidos, { col: SQL; numero: boolean; digitos?: boolean }> = {
  data: { col: sql`${pe.dataPedido}`, numero: true },
  pedido: { col: sql`${pe.numeroPedidoVenda}`, numero: false, digitos: true },
  loja: { col: sql`${pe.cnpjCliente}`, numero: false, digitos: true },
  cod: { col: sql`${it.codInterno}`, numero: false, digitos: true },
  descricao: { col: sql`${it.descricao}`, numero: false },
  politica: { col: sql`${it.politica}`, numero: false },
  sol: { col: sql`${it.qtdSolicitada}`, numero: true },
  atend: { col: sql`${it.qtdAtendida}`, numero: true },
  status: { col: sql`${it.statusAtendimento}`, numero: false },
  motivo: { col: sql`${it.motivoRejeicaoItem}`, numero: false },
  preco: { col: sql`${it.precoUnitarioPedido}`, numero: true },
  total: { col: sql`${it.valorTotalItemPedido}`, numero: true },
  atendido: { col: sql`${it.valorAtendidoItem}`, numero: true },
};

/** Vazio sempre no fim, nos dois sentidos; o desempate (mais recente primeiro) deixa a página estável. */
function ordemTabela(o: Ordem): SQL[] {
  const { col, numero, digitos } = ORDEM_TABELA[o.coluna];
  /* `= ''` só em texto: numa coluna numérica o MySQL converte '' para 0, e todo zero iria para o fim. */
  const vazio = numero ? sql`(${col} IS NULL)` : sql`(${col} IS NULL OR ${col} = '')`;
  const sentido = (x: SQL) => (o.dir === "asc" ? asc(x) : desc(x));
  return [
    asc(vazio),
    ...(digitos ? [sentido(sql`CHAR_LENGTH(${col})`)] : []),
    sentido(col),
    desc(pe.dataPedido),
    desc(it.id),
  ];
}

export type VisaoPedidos = "item" | "pedido" | "tabela";

/** Uma página da visão escolhida + o total dela (grupos na visão por item/pedido, linhas na tabela). */
export async function listarPedidos(
  f: FiltrosPedidos,
  pag: { visao: VisaoPedidos; page: number; pageSize: number; ordem: Ordem },
) {
  const conn = await db();
  const where = condicoes(f);
  const offset = (pag.page - 1) * pag.pageSize;

  if (pag.visao === "tabela") {
    const [[tot], linhas] = await Promise.all([
      conn.select({ n: somaSql(sql`COUNT(*)`) }).from(it).innerJoin(pe, juncao).where(where),
      conn
        .select(COLUNAS_LINHA)
        .from(it)
        .innerJoin(pe, juncao)
        .where(where)
        .orderBy(...ordemTabela(pag.ordem))
        .limit(pag.pageSize)
        .offset(offset),
    ]);
    return { visao: "tabela" as const, total: tot?.n ?? 0, linhas, porItem: null, porPedido: null };
  }

  if (pag.visao === "item") {
    /* Um grupo por SKU × status × motivo. Status e motivo vazios viram '' para agrupar juntos (e
       para a chave do grupo poder voltar no pedido das linhas dele). */
    const status = sql`COALESCE(${it.statusAtendimento}, '')`;
    const motivo = sql`COALESCE(${it.motivoRejeicaoItem}, '')`;
    const valor = sql`SUM(COALESCE(${it.valorTotalItemPedido}, 0))`;
    const pedidos = sql`COUNT(DISTINCT ${it.pedidoId})`;
    const [[tot], grupos] = await Promise.all([
      conn
        .select({ n: somaSql(sql`COUNT(DISTINCT ${it.codInterno}, ${status}, ${motivo})`) })
        .from(it)
        .innerJoin(pe, juncao)
        .where(where),
      conn
        .select({
          cod: it.codInterno,
          status: textoSqlNulavel(status),
          motivo: textoSqlNulavel(motivo),
          descricao: textoSqlNulavel(sql`MAX(${it.descricao})`),
          fabricante: textoSqlNulavel(sql`MAX(${it.fabricante})`),
          politica: textoSqlNulavel(sql`MAX(${it.politica})`),
          ean: textoSqlNulavel(sql`MAX(${it.ean})`),
          pedidos: somaSql(pedidos),
          qtdSolicitada: somaSql(sql`SUM(COALESCE(${it.qtdSolicitada}, 0))`),
          qtdAtendida: somaSql(sql`SUM(COALESCE(${it.qtdAtendida}, 0))`),
          valor: numeroSql(valor),
          valorAtendido: numeroSql(sql`SUM(COALESCE(${it.valorAtendidoItem}, 0))`),
        })
        .from(it)
        .innerJoin(pe, juncao)
        .where(where)
        .groupBy(it.codInterno, status, motivo)
        /* `MIN(...)`: o status é constante no grupo, mas o `ONLY_FULL_GROUP_BY` do MySQL recusa o
           CASE sobre a expressão agrupada fora de um agregado. */
        .orderBy(asc(sql`MIN(${ordemDoStatus(status)})`), desc(pedidos), desc(valor), asc(it.codInterno), asc(status), asc(motivo))
        .limit(pag.pageSize)
        .offset(offset),
    ]);
    return {
      visao: "item" as const,
      total: tot?.n ?? 0,
      linhas: null,
      porItem: grupos.map((g) => ({
        ...g,
        status: g.status ?? "",
        motivo: g.motivo ?? "",
        valor: g.valor ?? 0,
        valorAtendido: g.valorAtendido ?? 0,
        chave: `${g.cod}|${g.status ?? ""}|${g.motivo ?? ""}`,
      })),
      porPedido: null,
    };
  }

  /* Visão por pedido: um grupo por pedido (pelo `id` do portal — o nº de venda vem "0" nos
     rejeitados), mais recente primeiro. O status sai das contagens, pela MESMA regra da tela. */
  const [[tot], grupos] = await Promise.all([
    conn.select({ n: somaSql(sql`COUNT(DISTINCT ${it.pedidoId})`) }).from(it).innerJoin(pe, juncao).where(where),
    conn
      .select({
        pedidoId: pe.id,
        dataPedido: textoSqlNulavel(sql`DATE_FORMAT(MAX(${pe.dataPedido}), '%Y-%m-%d')`),
        numeroPedidoVenda: textoSqlNulavel(sql`MAX(${pe.numeroPedidoVenda})`),
        codigoPedidoCliente: textoSqlNulavel(sql`MAX(${pe.codigoPedidoCliente})`),
        cnpjCliente: textoSqlNulavel(sql`MAX(${pe.cnpjCliente})`),
        valorPedido: numeroSql(sql`MAX(${pe.valorTotalPedido})`),
        itens: somaSql(sql`COUNT(*)`),
        aprovados: somaSql(sql`SUM(CASE WHEN ${it.statusAtendimento} = 'APROVADO' THEN 1 ELSE 0 END)`),
        rejeitados: somaSql(sql`SUM(CASE WHEN ${it.statusAtendimento} = 'REJEITADO TOTAL' THEN 1 ELSE 0 END)`),
        valorRecorte: numeroSql(sql`SUM(COALESCE(${it.valorTotalItemPedido}, 0))`),
        atendidoRecorte: numeroSql(sql`SUM(COALESCE(${it.valorAtendidoItem}, 0))`),
      })
      .from(it)
      .innerJoin(pe, juncao)
      .where(where)
      .groupBy(pe.id)
      .orderBy(desc(sql`MAX(${pe.dataPedido})`), desc(pe.id))
      .limit(pag.pageSize)
      .offset(offset),
  ]);
  const parcial = recortaItens(f);
  return {
    visao: "pedido" as const,
    total: tot?.n ?? 0,
    linhas: null,
    porItem: null,
    porPedido: grupos.map((g) => {
      const valorRecorte = g.valorRecorte ?? 0;
      const valorPedido = g.valorPedido ?? 0;
      return {
        ...g,
        dataPedido: g.dataPedido ? String(g.dataPedido).slice(0, 10) : null,
        valorRecorte,
        valorPedido,
        atendidoRecorte: g.atendidoRecorte ?? 0,
        status: statusDoPedido(g.aprovados, g.rejeitados),
        recortado: parcial && valorRecorte + 0.01 < valorPedido,
      };
    }),
  };
}

/**
 * Teto do detalhe de um grupo. Medido em out/2026: o 1º grupo por item (um SKU rejeitado em quase
 * todos os pedidos da janela) tinha ~2.000 linhas e 480 KB — pesado para baixar ao clicar e para
 * desenhar numa tabela sem paginação. Acima do teto a tela avisa e o filtro refina.
 */
const TETO_LINHAS_GRUPO = 500;

/**
 * As linhas de UM grupo, no recorte — o que aparece ao expandir. Buscadas só ao expandir: mandar as
 * linhas de todos os grupos da página faria cada página pesar o que a aba inteira pesava antes.
 */
export async function linhasDoGrupo(
  f: FiltrosPedidos,
  grupo: { tipo: "item"; cod: string; status: string; motivo: string } | { tipo: "pedido"; pedidoId: number },
) {
  const conn = await db();
  const doGrupo =
    grupo.tipo === "pedido"
      ? eq(pe.id, grupo.pedidoId)
      : and(
          eq(it.codInterno, grupo.cod),
          sql`COALESCE(${it.statusAtendimento}, '') = ${grupo.status}`,
          sql`COALESCE(${it.motivoRejeicaoItem}, '') = ${grupo.motivo}`,
        );
  const linhas = await conn
    .select(COLUNAS_LINHA)
    .from(it)
    .innerJoin(pe, juncao)
    .where(and(condicoes(f), doGrupo))
    .orderBy(grupo.tipo === "pedido" ? asc(it.descricao) : desc(pe.dataPedido), desc(it.id))
    .limit(TETO_LINHAS_GRUPO + 1);
  const truncado = linhas.length > TETO_LINHAS_GRUPO;
  return { linhas: truncado ? linhas.slice(0, TETO_LINHAS_GRUPO) : linhas, truncado };
}
