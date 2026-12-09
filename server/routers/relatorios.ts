import { z } from "zod";
import * as XLSX from "xlsx";
import { TRPCError } from "@trpc/server";

import { ACTIONS, MODULES } from "@shared/permissions";
import { protectedProcedure, router } from "../_core/trpc";
import { requirePermission } from "../permissionMiddleware";
import { formatarDataBr, hojeSP } from "@shared/datas";
import { celulaDia, larguraDasColunas } from "@shared/planilha";
import {
  COLUNAS_EXPORT,
  MAX_LINHAS_EXPORT,
  periodoLivrePara,
  REGIOES,
  validarPeriodo,
  type RegiaoRelatorio,
} from "@shared/relatoriosVendas";
import {
  colherLinhasDetalhe,
  listarFabricantes,
  montarRelatorioVendas,
  prepararBloco,
} from "../relatoriosVendasFontes";
import {
  COLUNAS_EXPORT_ESTOQUE,
  linhasResumo,
  totalizarEstoque,
} from "@shared/relatoriosEstoque";
import { montarEstoque } from "../relatoriosEstoqueFontes";
import {
  colunasParaExportar,
  ESTABELECIMENTOS_QUARENTENA,
  RUA_MAX,
  ZONAS_MAX,
  chaveDoLote,
  motivoParaNaoPesquisar,
  siglaDoEstab,
} from "@shared/quarentenaERP";
import { catalogoDoEstab, listarZonas, montarQuarentenaERP } from "../relatoriosQuarentenaERPFontes";
import { colunasParaExportar as colunasProdutosParaExportar } from "@shared/produtosERP";
import { carregarProdutosERP } from "../relatoriosProdutosERPFontes";
import { gerarPdfProdutosERP } from "../relatoriosProdutosERPPdf";

/** Estabelecimento da consulta 1062/1063. */
const estabQuarentenaSchema = z
  .number()
  .int()
  .refine((v) => ESTABELECIMENTOS_QUARENTENA.some((e) => e.valor === v), "Estabelecimento inválido.");

/**
 * Estabelecimento, zonas e termo da pesquisa — escolhidos na tela (uma consulta por zona). A regra de
 * "precisa de filtro" (`motivoParaNaoPesquisar`) é a MESMA da tela, recusada aqui também: a tela só
 * desabilita o botão, e chamada direta à API passaria.
 */
const parametrosQuarentenaSchema = z.object({
  estab: estabQuarentenaSchema,
  zonas: z.array(z.number().int().min(1).max(RUA_MAX)).max(ZONAS_MAX),
  fabricantes: z.array(z.string().max(120)).max(1_000).default([]),
  produtos: z.array(z.number().int()).max(10_000).default([]),
});
const exigirFiltroQuarentena = (
  v: { zonas: number[]; fabricantes: string[]; produtos: number[] },
  ctx: z.RefinementCtx,
) => {
  const motivo = motivoParaNaoPesquisar(new Set(v.zonas).size, v);
  if (motivo) ctx.addIssue({ code: "custom", path: ["zonas"], message: motivo });
};

/* Derivado do registro (região nova = 1 linha em REGIOES), mas com o tipo LITERAL preservado: um
   `as [string, ...]` apagaria os literais e o schema devolveria `string`, obrigando um cast em cada
   chamada do servidor — que é onde um valor inválido passaria despercebido. */
const regiaoSchema = z.enum(
  REGIOES.map((r) => r.valor) as unknown as [RegiaoRelatorio, ...RegiaoRelatorio[]],
);

/** Seleção do relatório. O período é validado à parte, por `exigirPeriodo` (depende de quem pede). */
const selecaoSchema = z.object({
  regiao: regiaoSchema,
  /* Teto igual ao tamanho do cadastro medido (138), com folga: lista maior que o cadastro só pode
     vir de chamada malformada. */
  fabricantes: z.array(z.number().int()).min(1).max(500),
  de: z.number().int(),
  ate: z.number().int(),
});

/**
 * O período é validado **aqui também**, e não só na tela: a regra do mês corrente é de negócio, e
 * uma chamada direta à API (ou uma aba aberta antes do deploy) pediria um período que ninguém
 * autorizou — e, pior, um que a consulta levaria minutos para recusar.
 *
 * ⚠️ Saiu do `superRefine` do schema em nov/2026 porque passou a depender de QUEM pede (admin tem
 * período livre — `periodoLivrePara`), e o schema não enxerga a sessão. Toda procedure que recebe
 * `selecaoSchema` chama esta função; esquecê-la abriria o período livre para todos, calado.
 */
function exigirPeriodo(input: { de: number; ate: number }, user: { role: string }) {
  const erro = validarPeriodo(input, Date.now(), { livre: periodoLivrePara(user) });
  if (erro) throw new TRPCError({ code: "BAD_REQUEST", message: erro.mensagem });
}

export const relatoriosRouter = router({
  /** Fabricantes para a 1ª etapa (consulta 1034 — 138 linhas, cabe inteira no cliente). */
  fabricantes: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_VENDAS_FABRICANTE, ACTIONS.READ))
    .input(z.object({ forcar: z.boolean().optional() }).optional())
    .query(async ({ input }) => listarFabricantes(input?.forcar ?? false)),

  /**
   * Prepara UM bloco. O cliente chama em sequência para ter progresso real ("mês 4 de 12") em vez
   * de uma requisição única de minutos, que morreria no timeout do proxy antes de responder.
   */
  prepararBloco: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_VENDAS_FABRICANTE, ACTIONS.READ))
    .input(selecaoSchema.and(z.object({ indice: z.number().int().min(0), forcar: z.boolean().optional() })))
    .mutation(async ({ input, ctx }) => {
      exigirPeriodo(input, ctx.user);
      return prepararBloco(input);
    }),

  /** O relatório do período inteiro: KPIs, tops e série mensal já prontos (alguns KB). */
  montar: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_VENDAS_FABRICANTE, ACTIONS.READ))
    .input(selecaoSchema.and(z.object({ forcar: z.boolean().optional() })))
    .mutation(async ({ input, ctx }) => {
      exigirPeriodo(input, ctx.user);
      return montarRelatorioVendas(input);
    }),

  /**
   * Planilha **detalhada**, linha a linha.
   *
   * `mutation` e não `query` de propósito: o client usa `httpBatchLink`, que manda query por GET com
   * o input na URL — e a seleção pode ter centenas de códigos de fabricante.
   */
  exportXlsx: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_VENDAS_FABRICANTE, ACTIONS.READ))
    .input(selecaoSchema)
    .mutation(async ({ input, ctx }) => {
      exigirPeriodo(input, ctx.user);
      const { linhas, total, excedeu, falhas } = await colherLinhasDetalhe({
        ...input,
        limite: MAX_LINHAS_EXPORT,
      });

      if (excedeu) {
        throw new TRPCError({
          code: "PAYLOAD_TOO_LARGE",
          message:
            `O detalhe tem ${total.toLocaleString("pt-BR")} linhas e o limite da planilha é ` +
            `${MAX_LINHAS_EXPORT.toLocaleString("pt-BR")}. Reduza o período ou a lista de fabricantes.`,
        });
      }

      const cabecalho = COLUNAS_EXPORT.map((c) => c.rotulo);
      const corpo = linhas.map((l) =>
        COLUNAS_EXPORT.map((c) =>
          "formato" in c && c.formato === "dia" ? celulaDia(String(l[c.campo] ?? "")) : (l[c.campo] ?? ""),
        ),
      );

      const ws = XLSX.utils.aoa_to_sheet([cabecalho, ...corpo]);
      /* Largura pelos primeiros mil: medir as 300 mil linhas inteiras só para o `!cols` não paga. */
      ws["!cols"] = larguraDasColunas(cabecalho, corpo.slice(0, 1000));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Vendas");
      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

      const periodo = `${formatarDataBr(input.de)}-${formatarDataBr(input.ate)}`.replace(/\//g, "");
      return {
        base64: buffer.toString("base64"),
        filename: `vendas_por_fabricante_${input.regiao}_${periodo}.xlsx`,
        linhas: linhas.length,
        falhas,
      };
    }),

  /* ───────────── Estoque Disponível × Quarentena (consulta 1048) ───────────── */

  /** Estoque por produto da visão (SC, RS ou Unificado = fusão dos dois). Sem período: é foto do agora. */
  estoque: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_ESTOQUE_QUARENTENA, ACTIONS.READ))
    .input(z.object({ regiao: regiaoSchema, forcar: z.boolean().optional() }))
    .query(async ({ input }) => montarEstoque(input.regiao, input.forcar ?? false)),

  /**
   * Planilha do que está em tela: `codigos` = o recorte filtrado/selecionado; ausente = tudo.
   * `mutation` porque a lista de códigos pode ter milhares de itens (query vai por GET).
   * Os valores são refeitos aqui das MESMAS regras da tela (`@shared/relatoriosEstoque`).
   */
  exportEstoqueXlsx: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_ESTOQUE_QUARENTENA, ACTIONS.READ))
    .input(z.object({ regiao: regiaoSchema, codigos: z.array(z.number().int()).max(50_000).optional() }))
    .mutation(async ({ input }) => {
      const { itens } = await montarEstoque(input.regiao);
      const filtro = input.codigos ? new Set(input.codigos) : null;
      const recorte = filtro ? itens.filter((i) => filtro.has(i.codigo)) : itens;

      const wb = XLSX.utils.book_new();

      const resumo = XLSX.utils.aoa_to_sheet(linhasResumo(totalizarEstoque(recorte)));
      resumo["!cols"] = [{ wch: 26 }, { wch: 14 }, { wch: 18 }, { wch: 18 }];
      XLSX.utils.book_append_sheet(wb, resumo, "Resumo");

      const cabecalho = COLUNAS_EXPORT_ESTOQUE.map((c) => c.rotulo);
      const corpo = recorte.map((i) => COLUNAS_EXPORT_ESTOQUE.map((c) => c.valor(i) ?? ""));
      const ws = XLSX.utils.aoa_to_sheet([cabecalho, ...corpo]);
      ws["!cols"] = larguraDasColunas(cabecalho, corpo.slice(0, 1000));
      ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: corpo.length, c: cabecalho.length - 1 } }) };
      XLSX.utils.book_append_sheet(wb, ws, "Estoque");

      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return {
        base64: buffer.toString("base64"),
        filename: `estoque_disponivel_quarentena_${input.regiao}_${hojeSP()}.xlsx`,
        linhas: recorte.length,
      };
    }),

  /* ───────────── Estoque por Endereço (consultas 1062 e 1063; chave técnica "quarentena-erp") ───────────── */

  /** Zonas do armazém do estabelecimento (consulta 1063) — as opções do seletor de zonas. */
  zonasArmazem: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_QUARENTENA_ERP, ACTIONS.READ))
    .input(z.object({ estab: estabQuarentenaSchema }))
    .query(async ({ input }) => listarZonas(input.estab)),

  /** Os lotes das zonas escolhidas no estabelecimento escolhido. Sem período: é foto do agora. */
  quarentenaERP: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_QUARENTENA_ERP, ACTIONS.READ))
    .input(parametrosQuarentenaSchema.extend({ forcar: z.boolean().optional() }).superRefine(exigirFiltroQuarentena))
    .query(async ({ input }) => montarQuarentenaERP(input.estab, input.zonas, input.forcar ?? false, input)),

  /** Fabricantes e produtos do estado (consulta 1048) — as opções dos filtros da pesquisa. */
  catalogoEstoquePorEndereco: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_QUARENTENA_ERP, ACTIONS.READ))
    .input(z.object({ estab: estabQuarentenaSchema }))
    .query(async ({ input }) => catalogoDoEstab(input.estab)),

  /**
   * Planilha do que está em tela: `chaves` = os lotes exibidos (busca + funis), na ordem exibida;
   * ausente = todos. `mutation` porque a lista pode ser longa demais para um GET.
   */
  exportQuarentenaERPXlsx: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_QUARENTENA_ERP, ACTIONS.READ))
    .input(
      parametrosQuarentenaSchema
        .extend({
          chaves: z.array(z.string().max(300)).max(50_000).optional(),
          /* As colunas como estão na tela (ordem do operador, sem as ocultas). */
          colunas: z.array(z.string().max(40)).max(50).optional(),
        })
        .superRefine(exigirFiltroQuarentena),
    )
    .mutation(async ({ input }) => {
      const { lotes } = await montarQuarentenaERP(input.estab, input.zonas, false, input);
      let recorte = lotes;
      if (input.chaves) {
        const porChave = new Map(lotes.map((l) => [chaveDoLote(l), l]));
        recorte = input.chaves.flatMap((c) => porChave.get(c) ?? []);
      }
      if (recorte.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Nada a exportar." });
      }

      const colunas = colunasParaExportar(input.colunas);
      const cabecalho = colunas.map((c) => c.rotulo);
      /* Vencimento como DATA de verdade (celulaDia), números como número. */
      const corpo = recorte.map((l) =>
        colunas.map((c) => (c.key === "vencimento" ? celulaDia(l.vencimento) : c.planilha(l))),
      );
      const ws = XLSX.utils.aoa_to_sheet([cabecalho, ...corpo]);
      ws["!cols"] = larguraDasColunas(cabecalho, corpo.slice(0, 1000));
      ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: corpo.length, c: cabecalho.length - 1 } }) };
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Estoque por Endereço");
      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return {
        base64: buffer.toString("base64"),
        filename: `estoque_por_endereco_${siglaDoEstab(input.estab)}_zona${[...input.zonas].sort((a, b) => a - b).join("-").slice(0, 60)}_${hojeSP()}.xlsx`,
        linhas: recorte.length,
      };
    }),

  /* ─── Produtos Cadastrados (chave técnica produtos-erp; consulta 1064, pass-through com cache de 10 min) ─── */

  /** O cadastro inteiro; filtros, busca, funis e ordem rodam na tela. `forcar` = botão Atualizar. */
  produtosERP: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_PRODUTOS_ERP, ACTIONS.READ))
    .input(z.object({ forcar: z.boolean().optional() }).optional())
    .query(({ input }) => carregarProdutosERP(input?.forcar ?? false)),

  /**
   * Excel e PDF do que está em tela: `codigos` = os produtos exibidos, na ordem da tela (ausente =
   * todos); `colunas` = as visíveis, na ordem da tela; `filtros` só descreve o recorte no PDF.
   * `mutation` porque a lista pode ser longa demais para um GET.
   */
  exportProdutosERP: protectedProcedure
    .use(requirePermission(MODULES.RELATORIOS_PRODUTOS_ERP, ACTIONS.READ))
    .input(
      z.object({
        formato: z.enum(["xlsx", "pdf"]),
        codigos: z.array(z.number().int()).max(20_000).optional(),
        colunas: z.array(z.string().max(40)).max(80).optional(),
        filtros: z.string().max(1_000).default(""),
      }),
    )
    .mutation(async ({ input }) => {
      const { produtos } = await carregarProdutosERP();
      let recorte = produtos;
      if (input.codigos) {
        const porCodigo = new Map(produtos.map((p) => [p.codigo, p]));
        recorte = input.codigos.flatMap((c) => porCodigo.get(c) ?? []);
      }
      if (recorte.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Nada a exportar." });
      const colunas = colunasProdutosParaExportar(input.colunas);
      const nome = `produtos_cadastrados_${hojeSP()}`;

      if (input.formato === "pdf") {
        const buffer = gerarPdfProdutosERP({ produtos: recorte, colunas, filtros: input.filtros, emitidoEm: new Date() });
        return { base64: buffer.toString("base64"), filename: `${nome}.pdf`, linhas: recorte.length };
      }
      const cabecalho = colunas.map((c) => c.rotulo);
      const corpo = recorte.map((p) => colunas.map((c) => c.planilha(p)));
      const ws = XLSX.utils.aoa_to_sheet([cabecalho, ...corpo]);
      ws["!cols"] = larguraDasColunas(cabecalho, corpo.slice(0, 1000));
      ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: corpo.length, c: cabecalho.length - 1 } }) };
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Produtos Cadastrados");
      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return { base64: buffer.toString("base64"), filename: `${nome}.xlsx`, linhas: recorte.length };
    }),
});
