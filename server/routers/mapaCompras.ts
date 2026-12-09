import { z } from "zod";
import * as XLSX from "xlsx";
import { TRPCError } from "@trpc/server";

import { ACTIONS, MODULES } from "@shared/permissions";
import { hojeSP } from "@shared/datas";
import { celulaDia, larguraDasColunas } from "@shared/planilha";
import {
  CURVAS,
  REGIOES_MAPA,
  chaveDoFornecedor,
  itensDoPedido,
  listarFornecedores,
  mesesDasVendas,
  montarMapa,
  montarMapaUnificado,
  recortarProdutos,
  type Curva,
  type FornecedorMapa,
  type LinhaMapa,
  type ProdutoMapa,
  type RegiaoMapa,
} from "@shared/mapaCompras";
import { protectedProcedure, router } from "../_core/trpc";
import { requirePermission } from "../permissionMiddleware";
import { fetchMapaComprasEntradas, fetchMapaComprasProdutos } from "../erpQueries";

/**
 * Gestão de Negócios → **Mapa de Compras**. Pass-through AO VIVO da consulta 1041 (sem tabela):
 * o catálogo da região fica em cache e cada chamada recorta o fornecedor. A conta do mapa é pura
 * (`@shared/mapaCompras`) e roda no navegador; a exportação a refaz aqui com os mesmos dados.
 * Ver docs/mapa-compras-handoff.md.
 */
const M = MODULES.MAPA_COMPRAS;

/** A 1041 leva ~4s e o dado muda ao longo do dia; 10 min equilibra as duas coisas. */
const CACHE_TTL_MS = 10 * 60_000;
/** Piso do "Atualizar": sem ele, um clique repetido viraria uma consulta pesada por clique. */
const ATUALIZAR_MIN_MS = 60_000;

type Catalogo = { produtos: ProdutoMapa[]; atualizadoEm: number };
const cache = new Map<RegiaoMapa, Catalogo>();
const emAndamento = new Map<RegiaoMapa, Promise<Catalogo>>();

async function catalogo(regiao: RegiaoMapa, forcar = false): Promise<Catalogo> {
  const atual = cache.get(regiao);
  const idade = atual ? Date.now() - atual.atualizadoEm : Infinity;
  if (atual && idade < (forcar ? ATUALIZAR_MIN_MS : CACHE_TTL_MS)) return atual;

  /* Duas telas abrindo juntas não disparam duas consultas. */
  const pendente = emAndamento.get(regiao);
  if (pendente) return pendente;

  const busca = fetchMapaComprasProdutos(regiao)
    .then((produtos) => {
      const novo = { produtos, atualizadoEm: Date.now() };
      cache.set(regiao, novo);
      return novo;
    })
    .finally(() => emAndamento.delete(regiao));
  emAndamento.set(regiao, busca);
  return busca;
}

const regiaoSchema = z.enum(REGIOES_MAPA as [RegiaoMapa, ...RegiaoMapa[]]);
const dias = z.number().int().min(0).max(999);

const parametrosSchema = z.object({
  prazo: dias,
  tipo: z.enum(["linear", "curva"]),
  diasLinear: dias.nullable(),
  /* Objeto com as 4 chaves opcionais (e não `z.record` com enum, que exigiria todas). */
  diasPorCurva: z.object(
    Object.fromEntries(CURVAS.map((c) => [c, dias.nullable().optional()])) as Record<Curva, z.ZodOptional<z.ZodNullable<typeof dias>>>,
  ),
});

const recorteSchema = z.object({
  regiao: regiaoSchema,
  /** Chaves dos fornecedores (ver `chaveDoFornecedor`) — um ou mais. */
  fornecedores: z.array(z.string().min(1).max(200)).min(1).max(200),
  fabricantes: z.array(z.string().max(200)).max(500).default([]),
});

/** Valores digitados na tela, por código do produto (chave de objeto JSON é sempre texto). */
const porCodigo = <T extends z.ZodTypeAny>(valor: T) => z.record(z.string().regex(/^\d+$/), valor);
const paraNumeros = <V>(r: Record<string, V>) =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [Number(k), v])) as Record<number, V>;

/** Nome de aba do Excel: até 31 caracteres e sem `[]:*?/\`. */
const nomeDeAba = (texto: string) => texto.replace(/[[\]:*?/\\]/g, " ").slice(0, 31).trim();

const r2 = (n: number) => Math.round(n * 100) / 100;
/* Custo com 4 casas: o último preço de entrada vem assim do ERP (12,4231), e arredondar para 2
   mudaria o total da linha em relação ao que a tela mostra. */
const r4 = (n: number) => Math.round(n * 10_000) / 10_000;
const diaInteiro = (n: number | null) => (n == null ? "" : Math.round(n));

/**
 * Aba(s) IMPORTAR ERP: as 5 colunas que se colam na tabela de importação do ERP, por
 * quantidade. **Uma por fornecedor** — colar dois fornecedores na mesma importação geraria UM pedido
 * no ERP. No Unificado, uma por estado também (`estado`), pelo mesmo motivo: cada pedido é de um
 * estabelecimento.
 */
function abasERP(
  wb: XLSX.WorkBook,
  pedido: LinhaMapa[],
  fornecedores: FornecedorMapa[],
  abasUsadas: Set<string>,
  estado?: RegiaoMapa,
) {
  const cab = ["CSD", "VENDA", "COMPRA", "PEDIDO", "DESC. SIST."];
  const varios = fornecedores.length > 1;
  for (const f of fornecedores) {
    const itens = pedido.filter((l) => chaveDoFornecedor(l.produto) === f.chave);
    /* No Unificado o estado sem itens daquele fornecedor não gera aba: seria um pedido vazio. */
    if ((varios || estado) && itens.length === 0) continue;
    const linhas = itens
      .sort((a, b) => b.unidades - a.unidades || a.produto.codigo - b.produto.codigo)
      .map((l) => [l.produto.codigo, r4(l.custo), r4(l.custo), l.unidades, 0]);
    const ws = XLSX.utils.aoa_to_sheet([cab, ...linhas]);
    ws["!cols"] = larguraDasColunas(cab, linhas);
    const prefixo = estado ? `ERP ${estado}` : "ERP";
    let aba = varios ? nomeDeAba(`${prefixo} ${f.nome}`) : estado ? prefixo : "Importar ERP";
    for (let n = 2; abasUsadas.has(aba); n++) aba = nomeDeAba(`${prefixo} ${n} ${f.nome}`);
    abasUsadas.add(aba);
    XLSX.utils.book_append_sheet(wb, ws, aba);
  }
}

/** As colunas do lote mais curto, iguais nas duas exportações (data como DATA de verdade). */
const CAB_LOTE = ["Validade lote", "Lote", "Estoque lote"];
const colunasDoLote = (p: ProdutoMapa) => [celulaDia(p.validadeLote), p.lote, p.estoqueLote ?? ""];
/* Larguras fixas da aba Mapa: a data precisa de folga (coluna estreita mostra "#####"). */
const LARGURAS_MAPA = { EAN: 16, Produto: 48, Fabricante: 22, "Validade lote": 13 };

export const mapaComprasRouter = router({
  /** Fornecedores do catálogo da região (para o seletor), com os fabricantes de cada um. */
  fornecedores: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(z.object({ regiao: regiaoSchema }))
    .query(async ({ input }) => {
      const { produtos, atualizadoEm } = await catalogo(input.regiao);
      return { fornecedores: listarFornecedores(produtos), atualizadoEm };
    }),

  /** Produtos dos fornecedores escolhidos (e dos fabricantes marcados, se houver). */
  produtos: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(recorteSchema)
    .query(async ({ input }) => {
      const { produtos, atualizadoEm } = await catalogo(input.regiao);
      return { produtos: recortarProdutos(produtos, input.fornecedores, input.fabricantes), atualizadoEm };
    }),

  /** Busca o catálogo de novo na API (respeitando o piso de 1 min). */
  atualizar: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(z.object({ regiao: regiaoSchema }))
    .mutation(async ({ input }) => {
      const { atualizadoEm } = await catalogo(input.regiao, true);
      return { atualizadoEm };
    }),

  /** Notas de compra do produto nos últimos ~12 meses — ao vivo, um produto por vez. */
  entradas: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(z.object({ regiao: regiaoSchema, codigo: z.number().int().positive() }))
    .query(({ input }) => fetchMapaComprasEntradas(input.regiao, input.codigo)),

  /**
   * Planilha do pedido: abas "Pedido" (o detalhamento), "Importar ERP" (as colunas da tabela
   * de importação do ERP — UMA por fornecedor, porque cada fornecedor é um pedido no ERP) e "Mapa"
   * com todas as linhas. Refaz a conta com `montarMapa` sobre o mesmo catálogo em cache, com as
   * quantidades e os custos digitados — a planilha é a tela, não uma segunda versão dela.
   */
  exportar: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(
      recorteSchema.extend({
        parametros: parametrosSchema,
        /** Quantidades digitadas na tela, por código. */
        digitadas: porCodigo(z.number().int().min(0).max(10_000_000)),
        /** Custos digitados ou importados, por código. */
        custos: porCodigo(z.number().positive().max(10_000_000)).default({}),
      }),
    )
    .mutation(async ({ input }) => {
      const { produtos, atualizadoEm } = await catalogo(input.regiao);
      const recorte = recortarProdutos(produtos, input.fornecedores, input.fabricantes);
      if (!recorte.length) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Nenhum produto destes fornecedores na região." });
      }
      const fornecedores = listarFornecedores(recorte);
      const varios = fornecedores.length > 1;
      const mapa = montarMapa(recorte, input.parametros, paraNumeros(input.digitadas), paraNumeros(input.custos));
      const pedido = itensDoPedido(mapa);
      const empresa = `OPENDESK ${input.regiao}`;
      const rotuloDe = new Map(fornecedores.map((f) => [f.chave, f.rotulo]));
      const fornecedorDe = (p: ProdutoMapa) => rotuloDe.get(chaveDoFornecedor(p)) ?? p.fornecedor;

      const wb = XLSX.utils.book_new();

      /* Aba PEDIDO: cabeçalho do pedido + itens, como a planilha antiga; com mais de um fornecedor,
         cada item diz de qual é. */
      const cabPedido = [
        ...(varios ? ["Fornecedor"] : []),
        "EAN", "Cód.", "Ref. Fabr.", "Produto", "R$ Custo", "Un. Ped.", "R$ Tot. Pedido",
      ];
      const linhasPedido = pedido.map((l) => [
        ...(varios ? [fornecedorDe(l.produto)] : []),
        l.produto.ean, l.produto.codigo, l.produto.refFabricante, l.produto.descricao,
        r4(l.custo), l.unidades, r2(l.total),
      ]);
      const vazias = varios ? [""] : [];
      const wsPedido = XLSX.utils.aoa_to_sheet([
        ["DETALHAMENTO DO PEDIDO DE COMPRA"],
        [],
        ["Empresa", empresa],
        [varios ? "Fornecedores" : "Fornecedor", fornecedores.map((f) => f.rotulo).join(" · ")],
        ["Prazo", `${input.parametros.prazo} DIAS`],
        ["Número do pedido", ""],
        [],
        cabPedido,
        ...linhasPedido,
        [...vazias, "", "", "", "TOTAL", "", mapa.totais.unidades, r2(mapa.totais.valor)],
      ]);
      wsPedido["!cols"] = larguraDasColunas(cabPedido, linhasPedido, { EAN: 16, Produto: 48, Fornecedor: 28 });
      XLSX.utils.book_append_sheet(wb, wsPedido, "Pedido");

      abasERP(wb, pedido, fornecedores, new Set<string>());

      /* Aba MAPA: tudo o que a tela mostra, para conferência. */
      const cabMapa = [
        "Fornecedor", "Código", "EAN", "Produto", "Fabricante", "PF", "PMC",
        /* Meses pela data do catálogo (a mesma referência da consulta), com o ano: "set/2026". */
        ...mesesDasVendas(atualizadoEm).map((m) => m.completo), "Mês atual", "Média",
        "Estoque", "Pedido", "Trânsito", ...CAB_LOTE, "R$ Últ. Entrada", "R$ Custo usado", "Curva",
        "Cob. atual (dias)", "Dias ressup.", "Sugestão", "Un. Ped.", "Cx", "R$ Tot. Pedido", "Cob. c/ pedido (dias)",
      ];
      const linhasMapa = mapa.linhas.map((l) => [
        fornecedorDe(l.produto), l.produto.codigo, l.produto.ean, l.produto.descricao, l.produto.fabricante,
        r2(l.produto.precoFabrica), r2(l.produto.pmc), ...l.produto.vendas, l.produto.vendaMesAtual, l.media,
        l.produto.estoque, l.pedido, l.transito, ...colunasDoLote(l.produto), r4(l.produto.precoUltEntrada),
        r4(l.custo), l.curva ?? "", diaInteiro(l.coberturaAtual), l.dias ?? "", l.sugestao, l.unidades,
        l.produto.qtdCaixa, r2(l.total), diaInteiro(l.coberturaComPedido),
      ]);
      const wsMapa = XLSX.utils.aoa_to_sheet([cabMapa, ...linhasMapa]);
      wsMapa["!cols"] = larguraDasColunas(cabMapa, linhasMapa, { ...LARGURAS_MAPA, Fornecedor: 28 });
      XLSX.utils.book_append_sheet(wb, wsMapa, "Mapa");

      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      const nome = varios
        ? `${fornecedores.length}_fornecedores`
        : fornecedores[0].nome.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "fornecedor";
      return {
        base64: buffer.toString("base64"),
        filename: `mapa_compras_${input.regiao}_${nome}_${hojeSP()}.xlsx`,
        itens: pedido.length,
      };
    }),

  /**
   * Planilha da visão **Unificada**: "Pedido" com os itens dos dois estados (coluna Estado e um total
   * por estado), "ERP SC/RS" — uma importação por estado E por fornecedor, porque cada pedido no
   * ERP é de um estabelecimento — e "Mapa" com as duas linhas de cada produto, como a tela. Refaz a
   * conta com `montarMapaUnificado` sobre os dois catálogos em cache.
   */
  exportarUnificado: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(
      z.object({
        fornecedores: recorteSchema.shape.fornecedores,
        fabricantes: recorteSchema.shape.fabricantes,
        parametros: parametrosSchema,
        digitadas: z.object({ SC: porCodigo(z.number().int().min(0).max(10_000_000)), RS: porCodigo(z.number().int().min(0).max(10_000_000)) }),
        custos: z.object({ SC: porCodigo(z.number().positive().max(10_000_000)), RS: porCodigo(z.number().positive().max(10_000_000)) }),
      }),
    )
    .mutation(async ({ input }) => {
      const [sc, rs] = await Promise.all([catalogo("SC"), catalogo("RS")]);
      const recortes = {
        SC: recortarProdutos(sc.produtos, input.fornecedores, input.fabricantes),
        RS: recortarProdutos(rs.produtos, input.fornecedores, input.fabricantes),
      };
      if (!recortes.SC.length && !recortes.RS.length) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Nenhum produto destes fornecedores em SC nem no RS." });
      }
      const mapa = montarMapaUnificado(
        recortes,
        input.parametros,
        { SC: paraNumeros(input.digitadas.SC), RS: paraNumeros(input.digitadas.RS) },
        { SC: paraNumeros(input.custos.SC), RS: paraNumeros(input.custos.RS) },
      );
      const fornecedores = listarFornecedores([...recortes.SC, ...recortes.RS]);
      const varios = fornecedores.length > 1;
      const rotuloDe = new Map(fornecedores.map((f) => [f.chave, f.rotulo]));
      const fornecedorDe = (p: ProdutoMapa) => rotuloDe.get(chaveDoFornecedor(p)) ?? p.fornecedor;
      const pedidos = { SC: itensDoPedido(mapa.porRegiao.SC), RS: itensDoPedido(mapa.porRegiao.RS) };
      const wb = XLSX.utils.book_new();

      /* Aba PEDIDO: os itens de SC e depois os do RS, cada um com o seu total, e o total geral. */
      const cabPedido = ["Estado", ...(varios ? ["Fornecedor"] : []), "EAN", "Cód.", "Ref. Fabr.", "Produto", "R$ Custo", "Un. Ped.", "R$ Tot. Pedido"];
      const vazias = varios ? [""] : [];
      const linhasPedido: (string | number)[][] = [];
      for (const r of REGIOES_MAPA) {
        for (const l of pedidos[r]) {
          linhasPedido.push([
            r, ...(varios ? [fornecedorDe(l.produto)] : []), l.produto.ean, l.produto.codigo, l.produto.refFabricante,
            l.produto.descricao, r4(l.custo), l.unidades, r2(l.total),
          ]);
        }
        const t = mapa.porRegiao[r].totais;
        linhasPedido.push([`TOTAL ${r}`, ...vazias, "", "", "", "", "", t.unidades, r2(t.valor)]);
      }
      const wsPedido = XLSX.utils.aoa_to_sheet([
        ["DETALHAMENTO DO PEDIDO DE COMPRA — SC + RS"],
        [],
        ["Empresa", "OPENDESK SC + RS"],
        [varios ? "Fornecedores" : "Fornecedor", fornecedores.map((f) => f.rotulo).join(" · ")],
        ["Prazo", `${input.parametros.prazo} DIAS`],
        [],
        cabPedido,
        ...linhasPedido,
        ["TOTAL SC + RS", ...vazias, "", "", "", "", "", mapa.totais.unidades, r2(mapa.totais.valor)],
      ]);
      wsPedido["!cols"] = larguraDasColunas(cabPedido, linhasPedido, { EAN: 16, Produto: 48, Fornecedor: 28, Estado: 14 });
      XLSX.utils.book_append_sheet(wb, wsPedido, "Pedido");

      const abasUsadas = new Set<string>();
      for (const r of REGIOES_MAPA) abasERP(wb, pedidos[r], fornecedores, abasUsadas, r);

      /* Aba MAPA: duas linhas por produto (SC e RS), com o estoque e a cobertura do conjunto em
         cada uma — repetidos de propósito, para o filtro do Excel por estado não perder o total. */
      const meses = mesesDasVendas(sc.atualizadoEm).slice(1);
      const cabMapa = [
        "Estado", ...(varios ? ["Fornecedor"] : []), "Código", "EAN", "Produto", "Fabricante", "Cx",
        ...meses.map((m) => m.completo), "Mês atual", "Média", "Estoque", "Pedido", "Trânsito", ...CAB_LOTE,
        "Cob. local (dias)", "Estoque SC+RS", "Cob. SC+RS (dias)", "R$ Custo usado", "Curva", "Dias ressup.",
        "Sugestão", "Un. Ped.", "R$ Tot. Pedido", "Cob. c/ pedido (dias)",
      ];
      const linhasMapa: unknown[][] = [];
      const ordenadas = [...mapa.linhas].sort((a, b) => b.mediaConjunta - a.mediaConjunta || a.codigo - b.codigo);
      for (const u of ordenadas) {
        for (const r of REGIOES_MAPA) {
          const l = u.regioes[r];
          if (!l) continue;
          linhasMapa.push([
            r, ...(varios ? [fornecedorDe(l.produto)] : []), l.produto.codigo, l.produto.ean, l.produto.descricao,
            l.produto.fabricante, l.produto.qtdCaixa, ...l.produto.vendas.slice(1), l.produto.vendaMesAtual, l.media,
            l.produto.estoque, l.pedido, l.transito, ...colunasDoLote(l.produto), diaInteiro(l.coberturaAtual),
            u.disponivelConjunto, diaInteiro(u.coberturaConjunta), r4(l.custo), l.curva ?? "", l.dias ?? "",
            l.sugestao, l.unidades, r2(l.total), diaInteiro(l.coberturaComPedido),
          ]);
        }
      }
      const wsMapa = XLSX.utils.aoa_to_sheet([cabMapa, ...linhasMapa]);
      wsMapa["!cols"] = larguraDasColunas(cabMapa, linhasMapa, { ...LARGURAS_MAPA, Fornecedor: 28 });
      XLSX.utils.book_append_sheet(wb, wsMapa, "Mapa");

      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      const nome = varios
        ? `${fornecedores.length}_fornecedores`
        : fornecedores[0].nome.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "fornecedor";
      return {
        base64: buffer.toString("base64"),
        filename: `mapa_compras_SC_RS_${nome}_${hojeSP()}.xlsx`,
        itens: pedidos.SC.length + pedidos.RS.length,
      };
    }),
});
