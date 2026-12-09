/**
 * Router do submódulo Repasses (Gestão de Negócios → Contratos). Ver docs/repasses-handoff.md.
 *
 * Validação: os schemas de shared/repasses.ts — os MESMOS que o formulário usa antes de enviar.
 * Exclusão em dois tempos: quem tem `Excluir` e não é admin PEDE (o contrato sai do painel e os
 * admins são avisados no sino); o admin confirma (fica só o registro + histórico) ou recusa.
 */
import { TRPCError } from "@trpc/server";
import * as XLSX from "xlsx";
import { z } from "zod";

import { hojeSP } from "@shared/datas";
import { celulaDataHora, celulaDia, larguraDasColunas } from "@shared/planilha";

import { ACTIONS, MODULES } from "@shared/permissions";
import {
  camposEditaveisSchema,
  contratoRepasseSchema,
  ESTADOS,
  GRUPOS,
  MENSAGEM_VIGENCIA,
  motivoSchema,
  vigenciaCoerente,
} from "@shared/repasses";
import { adminProcedure, protectedProcedure, router } from "../_core/trpc";
import { notificarAdmins } from "../_core/notification";
import { createNotification } from "../db";
import {
  atualizarContratoRepasse,
  createContratoRepasse,
  excluirContratoDefinitivo,
  getContratoRepasseById,
  getLogsContrato,
  listContratosRepasse,
  recusarExclusaoContrato,
  solicitarExclusaoContrato,
  type Ator,
} from "../db/repasses";
import { apurarContrato, fecharApuracao, getApuracao, listarApuracoesDoMes } from "../db/repassesApuracao";
import { getRegrasDoContrato } from "../db/repassesRegras";
import { logError } from "../errorLogger";
import { requirePermission } from "../permissionMiddleware";
import { ehChaveDePdfRepasse } from "../repassesArquivo";
import { storageRemover } from "../storage";

/** Link do aviso no sino: abre o painel já com o contrato em foco. */
const rotaDoContrato = (id: number) => `/contratos/repasses?contrato=${id}`;

const idSchema = z.object({ id: z.number().int().positive() });

/** Chave de PDF só se emitida pelo upload do repasse (a consumação no banco confere o resto). */
const contratoSchema = contratoRepasseSchema.refine(
  (d) => !d.pdfFileKey || ehChaveDePdfRepasse(d.pdfFileKey),
  { message: "Arquivo inválido — envie o PDF novamente.", path: ["pdfFileKey"] },
);

type Usuario = { id: number; name: string | null } | null;
const ator = (user: Usuario): Ator => ({ id: user?.id ?? null, name: user?.name ?? null });

/** Mês da apuração, "2026-10". */
const mesSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mês no formato AAAA-MM.");

/**
 * Tira do storage um PDF que deixou de ser usado. Melhor esforço, depois do commit: o dado do
 * contrato já está salvo, e um arquivo órfão é incômodo, não motivo para desfazer a operação.
 */
async function descartarPdf(chave: string | null | undefined, contratoId: number) {
  if (!chave) return;
  try {
    await storageRemover(chave);
  } catch (error) {
    await logError({ module: "repasses", operation: "descartarPdf", error, context: { contratoId, chave } });
  }
}

/** Avisa no sino quem pediu a exclusão (se não foi o próprio admin que decidiu). */
async function avisarSolicitante(
  solicitanteId: number | null | undefined,
  decisorId: number | null,
  aviso: { title: string; message: string; actionUrl: string },
) {
  if (!solicitanteId || solicitanteId === decisorId) return;
  try {
    await createNotification({ userId: solicitanteId, type: "system", ...aviso });
  } catch (error) {
    await logError({ module: "repasses", operation: "avisarSolicitante", error, context: { solicitanteId } });
  }
}

/** Erro inesperado vira log + mensagem genérica; erro de regra (TRPCError) sobe como está. */
async function comLog<T>(
  operacao: string,
  user: Usuario,
  contexto: Record<string, unknown>,
  fn: () => Promise<T>,
) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    await logError({
      module: "repasses",
      operation: operacao,
      error,
      context: contexto,
      userId: user?.id ?? null,
      userName: user?.name ?? null,
    });
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Falha ao salvar o contrato. Tente novamente.",
    });
  }
}

export const repassesRouter = router({
  list: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.READ))
    .input(
      z
        .object({
          estado: z.enum(ESTADOS).optional(),
          grupo: z.enum(GRUPOS).optional(),
          search: z.string().max(200).optional(),
        })
        .optional(),
    )
    .query(({ ctx, input }) =>
      /* Pendentes de exclusão só para admin: é quem decide sobre eles; para os demais já saíram. */
      listContratosRepasse({ ...input, incluirPendentes: ctx.user?.role === "admin" }),
    ),

  getById: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.READ))
    .input(idSchema)
    .query(async ({ input }) => {
      const contrato = await getContratoRepasseById(input.id);
      if (!contrato) throw new TRPCError({ code: "NOT_FOUND", message: "Contrato não encontrado." });
      return contrato;
    }),

  /**
   * Planilha dos contratos que a tela mostra (ou dos selecionados), na ORDEM exibida — os ids vêm
   * do cliente e o conteúdo é relido do banco, então ninguém exporta o que não pode ver.
   */
  exportXlsx: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.READ))
    .input(z.object({ ids: z.array(z.number().int().positive()).max(5000) }))
    .mutation(async ({ ctx, input }) => {
      const todos = await listContratosRepasse({ incluirPendentes: ctx.user?.role === "admin" });
      const porId = new Map(todos.map((c) => [c.id, c]));
      const contratos = input.ids.map((id) => porId.get(id)).filter((c) => c != null);

      const cabecalho = [
        "Parceiro", "Apelido", "CNPJ", "Estado", "Grupo", "Situação", "Início", "Fim", "Dias p/ vencer",
        "Gatilho mensal (R$)", "Taxas", "Filiais", "Observações", "PDF", "Cadastrado por", "Cadastrado em",
        "Alterado por", "Alterado em",
      ];
      const linhas = contratos.map((c) => [
        c.parceiro,
        c.apelidoInterno ?? "",
        c.cnpj,
        c.estado,
        c.grupo,
        c.exclusaoPendente ? "Exclusão pendente" : c.situacao,
        celulaDia(c.vigenciaInicio),
        celulaDia(c.vigenciaFim),
        c.diasParaVencer,
        c.gatilhoMensal,
        c.taxas.map((t) => `${t.categoria}: ${t.percentual.toLocaleString("pt-BR")}%`).join("; "),
        c.filiais.join("; "),
        c.observacoes ?? "",
        c.temPdf ? "Sim" : "Não",
        c.createdByName ?? "",
        celulaDataHora(c.createdAt),
        c.updatedByName ?? "",
        celulaDataHora(c.updatedAt),
      ]);
      const planilha = XLSX.utils.aoa_to_sheet([cabecalho, ...linhas]);
      planilha["!cols"] = larguraDasColunas(cabecalho, linhas, { Parceiro: 36, Observações: 40, Taxas: 40 });
      const livro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(livro, planilha, "Repasses");
      const buffer = XLSX.write(livro, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return { base64: buffer.toString("base64"), filename: `repasses_${hojeSP()}.xlsx` };
    }),

  getLogs: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.READ))
    .input(z.object({ contratoId: z.number().int().positive() }))
    .query(({ input }) => getLogsContrato(input.contratoId)),

  /** Regras estruturadas do contrato (null = ainda sem), com selos e conflitos de escopo. */
  getRegras: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.READ))
    .input(z.object({ contratoId: z.number().int().positive() }))
    .query(({ input }) => getRegrasDoContrato(input.contratoId)),

  /* ── Apuração (nov/2026, passo 2) ── */

  /** Contratos com vigência no mês, com a apuração em vigor de cada um. */
  apuracoesDoMes: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.READ))
    .input(z.object({ mes: mesSchema }))
    .query(({ input }) => listarApuracoesDoMes(input.mes)),

  /** A apuração com a memória inteira (passos, linhas, itens, devoluções, regra usada). */
  getApuracao: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.READ))
    .input(z.object({ id: z.number().int().positive() }))
    .query(({ input }) => getApuracao(input.id)),

  /** Apura (de novo) o período que contém o mês. Grava uma linha nova; a anterior vira histórico. */
  apurar: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.UPDATE))
    .input(z.object({ contratoId: z.number().int().positive(), mes: mesSchema }))
    .mutation(({ ctx, input }) =>
      comLog("apurarRepasse", ctx.user, input, () => apurarContrato(input.contratoId, input.mes, ator(ctx.user))),
    ),

  /** Fecha o período: a apuração em vigor vira a definitiva. */
  fecharApuracao: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.UPDATE))
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ ctx, input }) => fecharApuracao(input.id, ator(ctx.user))),

  create: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.CREATE))
    .input(contratoSchema)
    .mutation(({ ctx, input }) =>
      comLog("createContrato", ctx.user, { parceiro: input.parceiro }, () =>
        createContratoRepasse(input, ator(ctx.user)),
      ),
    ),

  /** Edição dos campos editáveis (a identidade — parceiro e CNPJ — muda só na renovação). */
  update: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.UPDATE))
    .input(
      z.object({
        id: z.number().int().positive(),
        data: camposEditaveisSchema.refine(vigenciaCoerente, {
          message: MENSAGEM_VIGENCIA,
          path: ["vigenciaFim"],
        }),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { contrato } = await comLog("updateContrato", ctx.user, { contratoId: input.id }, () =>
        atualizarContratoRepasse(input.id, input.data, ator(ctx.user), { acao: "edicao" }),
      );
      return contrato;
    }),

  /** Renovação/aditivo: novo PDF + dados revisados + motivo; o PDF anterior sai do storage. */
  renewContract: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.UPDATE))
    .input(
      z.object({
        id: z.number().int().positive(),
        motivo: motivoSchema,
        data: contratoSchema.refine((d) => Boolean(d.pdfFileKey), {
          message: "Envie o novo PDF do contrato.",
          path: ["pdfFileKey"],
        }),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { contrato, pdfDescartado } = await comLog(
        "renewContract",
        ctx.user,
        { contratoId: input.id },
        () =>
          atualizarContratoRepasse(input.id, input.data, ator(ctx.user), {
            acao: "atualizacao",
            motivo: input.motivo,
          }),
      );
      await descartarPdf(pdfDescartado, input.id);
      return contrato;
    }),

  /**
   * Pedido de exclusão de quem NÃO é admin. Admin exclui direto (`excluir`) — pedir para si mesmo
   * aprovar seria um passo sem ninguém do outro lado.
   */
  solicitarExclusao: protectedProcedure
    .use(requirePermission(MODULES.REPASSES, ACTIONS.DELETE))
    .input(idSchema.extend({ motivo: motivoSchema }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user?.role === "admin") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Admin exclui direto — use Excluir definitivamente.",
        });
      }
      const contrato = await solicitarExclusaoContrato(input.id, ator(ctx.user), input.motivo);
      await notificarAdmins({
        title: "Exclusão de contrato aguardando você",
        content: `${ctx.user?.name ?? "Um usuário"} pediu a exclusão do contrato de repasse de ${contrato.parceiro} (${contrato.cnpj}). Motivo: ${input.motivo}`,
        actionUrl: rotaDoContrato(input.id),
      });
      return { success: true } as const;
    }),

  recusarExclusao: adminProcedure
    .input(idSchema.extend({ motivo: z.string().trim().max(1000).optional() }))
    .mutation(async ({ ctx, input }) => {
      const antes = await recusarExclusaoContrato(input.id, ator(ctx.user), input.motivo || null);
      await avisarSolicitante(antes.exclusaoPendente?.solicitadaPorId, ctx.user.id, {
        title: "Exclusão de contrato recusada",
        message: `O contrato de ${antes.parceiro} continua ativo.${input.motivo ? ` Motivo: ${input.motivo}` : ""}`,
        actionUrl: rotaDoContrato(input.id),
      });
      return { success: true } as const;
    }),

  /** Exclusão definitiva (admin): fica só o registro + histórico; PDF, taxas e filiais saem. */
  excluir: adminProcedure
    .input(idSchema.extend({ motivo: z.string().trim().max(1000).optional() }))
    .mutation(async ({ ctx, input }) => {
      const { antes, pdfFileKey } = await excluirContratoDefinitivo(
        input.id,
        ator(ctx.user),
        input.motivo || null,
      );
      await descartarPdf(pdfFileKey, input.id);
      await avisarSolicitante(antes.exclusaoPendente?.solicitadaPorId, ctx.user.id, {
        title: "Exclusão de contrato confirmada",
        message: `O contrato de ${antes.parceiro} foi excluído.`,
        /* Excluído não abre mais: o link leva ao painel. */
        actionUrl: "/contratos/repasses",
      });
      return { success: true } as const;
    }),
});
