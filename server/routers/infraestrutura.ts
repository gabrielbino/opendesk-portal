import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { NOME_AVISO_MAX, problemaNoAviso } from "@shared/infraestruturaAviso";
import { adminProcedure, router } from "../_core/trpc";
import { grafanaConfigurado } from "../grafanaApi";
import { carregarInfraestrutura } from "../infraestruturaFontes";
import { consultarHistorico } from "../infraestruturaHistorico";
import { PERIODOS_HISTORICO } from "@shared/infraestruturaHistorico";
import {
  definirAtivo,
  excluirAviso,
  listarAvisos,
  salvarAviso,
  testarWhatsApp,
} from "../infraestruturaAviso";

const avisoSchema = z
  .object({
    id: z.number().int().positive().optional(),
    nome: z.string().max(NOME_AVISO_MAX),
    itens: z.array(z.string().max(400)).max(500),
    limiteMin: z.number().int(),
    recorrente: z.boolean(),
    repetirMin: z.number().int(),
    avisarRetorno: z.boolean(),
    destinoIds: z.array(z.number().int().positive()).max(200),
  })
  .superRefine((v, ctx) => {
    const problema = problemaNoAviso(v);
    if (problema) ctx.addIssue({ code: "custom", message: problema });
  });

/**
 * Administração → Monitoramento — leitura do Grafana do provedor de TI + avisos por WhatsApp. Só admin,
 * como todo o módulo de Administração (a tela tem `AdminGuard`; aqui é o gate que vale).
 */
export const infraestruturaRouter = router({
  monitoramento: adminProcedure
    .input(z.object({ forcar: z.boolean().optional() }).optional())
    .query(async ({ input }) => {
      if (!grafanaConfigurado()) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Monitoramento não configurado no servidor (GRAFANA_URL e credencial).",
        });
      }
      try {
        return await carregarInfraestrutura(input?.forcar ?? false);
      } catch (e) {
        console.error("[infraestrutura] Grafana indisponível:", e);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "O Grafana do monitoramento não respondeu. Tente de novo em instantes.",
        });
      }
    }),

  /** Histórico de falhas e reativações (até 90 dias) — a modal de Estatísticas. */
  historico: adminProcedure
    .input(
      z.object({
        dias: z
          .number()
          .int()
          .refine(
            (d) => (PERIODOS_HISTORICO as readonly number[]).includes(d),
            "Período inválido.",
          ),
      }),
    )
    .query(({ input }) => consultarHistorico(input.dias as (typeof PERIODOS_HISTORICO)[number])),

  avisos: adminProcedure.query(() => listarAvisos()),

  salvarAviso: adminProcedure
    .input(avisoSchema)
    .mutation(({ input, ctx }) => salvarAviso(input, ctx.user.id)),

  definirAvisoAtivo: adminProcedure
    .input(z.object({ id: z.number().int().positive(), ativo: z.boolean() }))
    .mutation(({ input }) => definirAtivo(input.id, input.ativo)),

  excluirAviso: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ input }) => excluirAviso(input.id)),

  testarAviso: adminProcedure
    .input(
      z.object({
        nome: z.string().max(NOME_AVISO_MAX),
        destinoIds: z.array(z.number().int().positive()).min(1),
      }),
    )
    .mutation(({ input }) => testarWhatsApp(input.nome, input.destinoIds)),
});
