import { z } from "zod";

import { ACTIONS, MODULES } from "@shared/permissions";
import { BASES_RECORTE, type BaseRecorte } from "@shared/suporteIndicadores";
import { protectedProcedure, router } from "../_core/trpc";
import { requirePermission } from "../permissionMiddleware";
import { filtrosChamadoSchema } from "./filtrosChamadoSchema";
import { intervaloSchema } from "./intervaloSchema";
import {
  getIndicadoresGerais,
  getIndicadoresPessoais,
  getOpcoesFiltro,
  listarChamadosDoRecorte,
} from "../db/suporteIndicadores";

/**
 * Indicadores do Suporte — duas visões com escopos de acesso diferentes:
 *
 *  • `meus` — **qualquer usuário autenticado**, e o escopo vem do `ctx.user.id`, nunca do input:
 *    não existe como pedir os números de outra pessoa por aqui.
 *  • `gerais` / `opcoes` / `chamados` — exigem `suporte_indicadores`, a permissão concedível por
 *    grupo (diretor vê sem ser admin do portal). É a visão que expõe nota e feedback por
 *    atendente, e o drill-down que lista os chamados por trás de cada número.
 */
/*
  A janela é um **intervalo** (`{de, ate}` em epoch-ms), não um preset: os presets existem na tela
  e o cliente os converte antes de enviar, então "01/08 a 31/08" e "últimos 30 dias" chegam aqui do
  mesmo jeito. O schema saiu para `intervaloSchema.ts` quando a aba Avaliações passou a usar o
  mesmo contrato (set/2026).
*/

export const suporteIndicadoresRouter = router({
  /** Visão pessoal. Escopo = o próprio usuário, por construção. */
  meus: protectedProcedure
    .input(z.object({ intervalo: intervaloSchema }).optional())
    .query(async ({ ctx, input }) => {
      return await getIndicadoresPessoais(ctx.user.id, input?.intervalo);
    }),

  /** Visão geral do time — gated pela permissão, não pelo role. */
  gerais: protectedProcedure
    .use(requirePermission(MODULES.SUPORTE_INDICADORES, ACTIONS.READ))
    .input(z.object({ intervalo: intervaloSchema, filtros: filtrosChamadoSchema }).optional())
    .query(async ({ input }) => {
      return await getIndicadoresGerais(input?.intervalo, input?.filtros ?? {});
    }),

  /**
   * Opções da barra de filtros. Do universo inteiro (não do resultado filtrado), senão o valor
   * escolhido desapareceria da lista e não daria para desmarcar.
   */
  opcoes: protectedProcedure
    .use(requirePermission(MODULES.SUPORTE_INDICADORES, ACTIONS.READ))
    .query(async () => {
      return await getOpcoesFiltro();
    }),

  /** Drill-down: os chamados por trás de um número, no mesmo recorte que o gerou. */
  chamados: protectedProcedure
    .use(requirePermission(MODULES.SUPORTE_INDICADORES, ACTIONS.READ))
    .input(
      z.object({
        intervalo: intervaloSchema,
        filtros: filtrosChamadoSchema,
        base: z.enum(BASES_RECORTE as unknown as [BaseRecorte, ...BaseRecorte[]]),
        pagina: z.number().int().min(1).default(1),
        /* Teto de 100: acima disso a modal vira dump e o payload deixa de ser barato. */
        tamanho: z.number().int().min(5).max(100).default(20),
      }),
    )
    .query(async ({ input }) => {
      return await listarChamadosDoRecorte(
        input.intervalo,
        input.filtros,
        input.base,
        input.pagina,
        input.tamanho,
      );
    }),
});
