import { z } from "zod";
import * as XLSX from "xlsx";
import { TRPCError } from "@trpc/server";

import { ACTIONS, MODULES } from "@shared/permissions";
import {
  CATEGORIAS_FORNECEDOR,
  CATEGORIAS_PRODUTO,
  COLUNAS_MODELO,
  INTERVALO_MIN,
  MAX_LINHAS_PLANILHA,
  MOTIVOS_PENDENCIA,
  ROTULO_ORIGEM,
  problemaNoAlerta,
  rotuloCategoria,
  rotuloCurto,
  rotuloTipo,
  type CategoriaFornecedor,
  type CategoriaProduto,
} from "@shared/fornecedoresClassificacao";
import { hojeSP } from "@shared/datas";
import { larguraDasColunas } from "@shared/planilha";
import { protectedProcedure, router } from "../_core/trpc";
import { requirePermission } from "../permissionMiddleware";
import {
  configDaLinha,
  definirCategorias,
  desfazerDecisoes,
  enfileirarAviso,
  enfileirarResolvido,
  gravarDecisoes,
  lerConfigAlerta,
  listarHistorico,
  montarPainel,
  pendenciasDoPainel,
  removerCategoria,
  salvarConfigAlerta,
} from "../fornecedoresClassificacao";

const M = MODULES.FORNECEDORES_CLASSIFICACAO;
/* Ler = ver; Criar = importar planilha; Editar = classificar à mão, curadoria e alerta;
   Excluir = tirar a categoria de um fornecedor ou desfazer uma decisão. */
const ler = requirePermission(M, ACTIONS.READ);
const criar = requirePermission(M, ACTIONS.CREATE);
const editar = requirePermission(M, ACTIONS.UPDATE);
const excluir = requirePermission(M, ACTIONS.DELETE);

const categoriaFornecedor = z.enum(CATEGORIAS_FORNECEDOR.map((c) => c.valor) as [CategoriaFornecedor, ...CategoriaFornecedor[]]);
const categoriaProduto = z.enum(CATEGORIAS_PRODUTO.map((c) => c.valor) as [CategoriaProduto, ...CategoriaProduto[]]);
const codigo = z.number().int().positive();

const configSchema = z
  .object({
    ativo: z.boolean(),
    destinoIds: z.array(z.number().int().positive()).max(50),
    diasSemana: z.array(z.number().int().min(0).max(6)).max(7),
    horaInicio: z.number().int().min(0).max(23),
    horaFim: z.number().int().min(1).max(24),
    intervaloMin: z.number().int().min(INTERVALO_MIN.min).max(INTERVALO_MIN.max),
    avisarFornecedores: z.boolean(),
    avisarCuradoria: z.boolean(),
    avisarResolvido: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const problema = problemaNoAlerta(v);
    if (problema) ctx.addIssue({ code: "custom", message: problema });
  });

function planilha(abas: Array<{ nome: string; linhas: unknown[][]; fixas?: Record<string, number> }>, arquivo: string) {
  const wb = XLSX.utils.book_new();
  for (const a of abas) {
    const ws = XLSX.utils.aoa_to_sheet(a.linhas);
    ws["!cols"] = larguraDasColunas(a.linhas[0] as string[], a.linhas.slice(1), a.fixas);
    XLSX.utils.book_append_sheet(wb, ws, a.nome);
  }
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return { base64: buffer.toString("base64"), filename: `${arquivo}_${hojeSP()}.xlsx` };
}

export const fornecedoresClassificacaoRouter = router({
  /** Produtos ativos classificados + resumo por fornecedor (cabe no cliente: ~4.500 linhas). */
  painel: protectedProcedure
    .use(ler)
    .input(z.object({ forcar: z.boolean().optional() }).optional())
    .query(({ input }) => montarPainel(input?.forcar ?? false)),

  /** Categoria de um ou vários fornecedores pela tela (modal ou seleção em lote na tabela). */
  definirCategoria: protectedProcedure
    .use(editar)
    .input(z.object({ itens: z.array(z.object({ codFabricante: codigo, categoria: categoriaFornecedor })).min(1).max(1000) }))
    .mutation(({ input, ctx }) => definirCategorias(input.itens, ctx.user.id, "manual")),

  removerCategoria: protectedProcedure
    .use(excluir)
    .input(z.object({ codFabricante: codigo }))
    .mutation(async ({ input, ctx }) => ({ removido: await removerCategoria(input.codFabricante, ctx.user.id) })),

  /**
   * Grava o que a planilha trouxe — o navegador já mostrou a prévia, mas o servidor refaz a
   * comparação (`definirCategorias`) e recusa código desconhecido.
   */
  importar: protectedProcedure
    .use(criar)
    .input(
      z.object({
        arquivo: z.string().max(200),
        itens: z.array(z.object({ codFabricante: codigo, categoria: categoriaFornecedor })).min(1).max(MAX_LINHAS_PLANILHA),
      }),
    )
    .mutation(({ input, ctx }) => definirCategorias(input.itens, ctx.user.id, "planilha", input.arquivo)),

  /** Curadoria: confirma categoria (e Genéricos e Similares, no medicamento) de um ou vários produtos. */
  decidir: protectedProcedure
    .use(editar)
    .input(
      z.object({
        itens: z
          .array(z.object({ codProduto: codigo, categoria: categoriaProduto, genericoSimilar: z.boolean().nullable() }))
          .min(1)
          .max(10_000),
      }),
    )
    .mutation(({ input, ctx }) => gravarDecisoes(input.itens, ctx.user.id)),

  desfazerDecisao: protectedProcedure
    .use(excluir)
    .input(z.object({ codProdutos: z.array(codigo).min(1).max(10_000) }))
    .mutation(async ({ input, ctx }) => ({ desfeitos: await desfazerDecisoes(input.codProdutos, ctx.user.id) })),

  historico: protectedProcedure
    .use(ler)
    .input(
      z.object({
        alvo: z.enum(["fornecedor", "produto"]).optional(),
        chave: codigo.optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(10).max(200).default(50),
      }),
    )
    .query(({ input }) => listarHistorico(input)),

  /**
   * Modelo da planilha JÁ PREENCHIDO com o cadastro vigente (Código · Fabricante · Fornecedor ·
   * Categoria), mais a aba com as categorias aceitas. Serve também de exportação dos fornecedores.
   */
  modeloXlsx: protectedProcedure.use(ler).mutation(async () => {
    const { fornecedores } = await montarPainel();
    const linhas: unknown[][] = [
      [...COLUNAS_MODELO],
      ...fornecedores
        .slice()
        .sort((a, b) => a.fabricante.localeCompare(b.fabricante, "pt-BR"))
        .map((f) => [f.codFabricante, f.fabricante, f.fornecedor, f.categoria ? rotuloCategoria(f.categoria) : ""]),
    ];
    const ajuda: unknown[][] = [
      ["Categoria (escreva assim)", "O que significa"],
      ...CATEGORIAS_FORNECEDOR.map((c) => [
        c.rotulo,
        c.valor === "NAO_MEDICAMENTO"
          ? "Fornecedor sem medicamento: a subcategoria de cada produto (alimento, higiene, correlato) sai do NCM; o que o NCM chamar de medicamento vai para a curadoria."
          : "Todos os produtos do fornecedor nesta categoria; produto cujo NCM sugerir outra vai para a curadoria.",
      ]),
      [],
      ["Código = código do FABRICANTE no ERP (o que o produto carrega). Não mude esta coluna."],
      ["Categoria em branco não apaga a categoria atual: para tirar, use o portal."],
    ];
    return planilha(
      [
        { nome: "Fornecedores", linhas },
        { nome: "Categorias aceitas", linhas: ajuda, fixas: { "Categoria (escreva assim)": 40, "O que significa": 120 } },
      ],
      "classificacao_fornecedores",
    );
  }),

  /** Produtos do recorte exibido (`codigos`, na ordem da tela) ou todos. */
  exportarProdutos: protectedProcedure
    .use(ler)
    .input(z.object({ codigos: z.array(codigo).max(20_000).optional() }))
    .mutation(async ({ input }) => {
      const { produtos } = await montarPainel();
      const porCodigo = new Map(produtos.map((p) => [p.codigo, p]));
      const escolhidos = input.codigos ? input.codigos.flatMap((c) => porCodigo.get(c) ?? []) : produtos;
      if (escolhidos.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Nada a exportar." });
      const cab = [
        "Código",
        "Produto",
        "Cód. fabricante",
        "Fabricante",
        "Fornecedor",
        "Categoria",
        "Origem",
        "Sugestão",
        "Motivo da sugestão",
        "Tipo do medicamento",
        "Genéricos e Similares",
        "Pendências",
        "Categoria no ERP",
        "NCM",
        "Classe tributária",
        "Venda 90 dias (R$)",
      ];
      const corpo = escolhidos.map((p) => [
        p.codigo,
        p.descricao,
        p.codFabricante ?? "",
        p.fabricante,
        p.fornecedor,
        p.categoria ? rotuloCurto(p.categoria) : "",
        p.origem ? ROTULO_ORIGEM[p.origem] : "",
        p.sugestao.categoria ? rotuloCurto(p.sugestao.categoria) : "",
        p.sugestao.motivo,
        p.tipo ? rotuloTipo(p.tipo) : "",
        p.genericoSimilar == null ? "" : p.genericoSimilar ? "Sim" : "Não",
        p.pendencias.map((m) => MOTIVOS_PENDENCIA[m]).join(" · "),
        p.categoriaErp,
        p.ncm,
        p.claTri,
        Math.round(p.venda90d * 100) / 100,
      ]);
      return planilha([{ nome: "Produtos", linhas: [cab, ...corpo] }], "classificacao_produtos");
    }),

  /* ─────────────── Alerta por WhatsApp ─────────────── */

  alerta: protectedProcedure.use(ler).query(async () => {
    const c = await lerConfigAlerta();
    return {
      ...configDaLinha(c),
      avisadoEm: c.avisadoEm ? new Date(c.avisadoEm).getTime() : null,
      ultimoEnvioEm: c.ultimoEnvioEm ? new Date(c.ultimoEnvioEm).getTime() : null,
      ultimoEnvioQtd: c.ultimoEnvioQtd,
    };
  }),

  salvarAlerta: protectedProcedure
    .use(editar)
    .input(configSchema)
    .mutation(async ({ input, ctx }) => {
      await salvarConfigAlerta({ ...input, diasSemana: Array.from(new Set(input.diasSemana)).sort((a, b) => a - b) }, ctx.user.id);
      return { ok: true };
    }),

  /**
   * Manda AGORA, para os contatos da modal, a mensagem real marcada como teste — ou o "resolvido"
   * de teste quando não há pendência (o canal precisa ser testável no dia em que está tudo certo).
   * Não grava nada nem mexe no estado do episódio.
   */
  testarAlerta: protectedProcedure
    .use(editar)
    .input(
      z.object({
        destinoIds: z.array(z.number().int().positive()).min(1).max(50),
        avisarFornecedores: z.boolean(),
        avisarCuradoria: z.boolean(),
      }),
    )
    .mutation(async ({ input }) => {
      const pend = pendenciasDoPainel(await montarPainel(true));
      const cfg = { ...configDaLinha(await lerConfigAlerta()), ...input };
      const enviados = await enfileirarAviso(cfg, pend, { teste: true }, input.destinoIds);
      if (enviados > 0) return { enviados, pendente: true };
      return { enviados: await enfileirarResolvido(input.destinoIds, true), pendente: false };
    }),
});
