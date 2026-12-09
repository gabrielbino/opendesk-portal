/**
 * Administração → Contas de clientes (portal do cliente). Só admin, como o resto da Administração.
 *
 * Desabilitar derruba as sessões abertas da conta na hora (`versaoSessao`). Não há "ligar loja" nem
 * "criar conta" aqui de propósito: o vínculo só nasce da prova de posse (código no e-mail do
 * cadastro), e uma liberação manual seria uma porta que não passa por ela. E-mail errado no
 * cadastro se corrige no ERP (decisão de out/2026, docs/portal-externo.md).
 */

import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { origemDaCampanha } from "@shared/portalCliente";
import { campanhasParaListar } from "@shared/portalClienteCampanha";
import { janelaDoIntervalo } from "@shared/suporteIndicadores";
import { adminProcedure, router } from "../_core/trpc";
import { desabilitarConta, listarContasParaAdmin, reabilitarConta } from "../db/externo";
import { listarCampanhasComMovimento, resumoDaCampanha } from "../db/externoCampanha";
import { intervaloSchema } from "./intervaloSchema";

export const contasClienteRouter = router({
  /**
   * As campanhas de divulgação para o seletor da aba Campanhas: as que têm movimento e as
   * conhecidas por nome (mesmo zeradas), com leituras e contas de sempre.
   */
  campanhas: adminProcedure.query(async () => campanhasParaListar(await listarCampanhasComMovimento())),

  /** O funil, os deltas e a série diária de uma campanha no intervalo escolhido. */
  campanha: adminProcedure
    .input(z.object({ origem: z.string().max(20), intervalo: intervaloSchema }))
    .query(({ input }) => {
      const origem = origemDaCampanha(input.origem);
      if (!origem) throw new TRPCError({ code: "BAD_REQUEST", message: "Campanha inválida." });
      return resumoDaCampanha(origem, janelaDoIntervalo(input.intervalo, Date.now()));
    }),

  listar: adminProcedure
    .input(
      z.object({
        busca: z.string().max(120).default(""),
        situacao: z.enum(["todas", "ativas", "desabilitadas"]).default("todas"),
        pagina: z.number().int().min(1).default(1),
        porPagina: z.number().int().min(1).max(100).default(20),
      }),
    )
    .query(({ input }) => listarContasParaAdmin(input)),

  desabilitar: adminProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
    if (!(await desabilitarConta(input.id, ctx.user.id))) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Conta não encontrada." });
    }
    return { success: true as const };
  }),

  reabilitar: adminProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ input }) => {
    if (!(await reabilitarConta(input.id))) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Conta não encontrada." });
    }
    return { success: true as const };
  }),
});
