/**
 * tRPC do PORTAL DO CLIENTE — instância, contexto e procedures PRÓPRIOS, montados em
 * `/api/cliente/trpc`.
 *
 * Instância separada da interna de propósito: o contexto daqui só conhece a conta do cliente, e os
 * builders internos (`protectedProcedure`, `adminProcedure`, `requirePermission`) não existem neste
 * roteador. Não há como um endpoint do cliente "esquecer" um gate interno, nem como uma sessão de
 * cliente chegar a um endpoint interno.
 *
 * As duas portas de um painel do cliente:
 * - `contaProcedure`: sessão válida (conta existe, ativa, versão da sessão bate).
 * - `lojaProcedure`: além disso, o `cnpj` do input é uma loja da conta, paga por um pagador ATIVO
 *   da conta — é a invariante "cada um vê só o seu". Todo painel com dado de loja nasce sobre ele
 *   (trava em `server/portalCliente.test.ts`).
 */

import { initTRPC, TRPCError } from "@trpc/server";
import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import superjson from "superjson";
import { z } from "zod";

import { CLIENTE_SEM_SESSAO, TEXTO_SUSPENSAO, type MotivoSuspensao } from "@shared/portalCliente";
import { getContaPorId, type Conta } from "../db/externo";
import { lerCookieCliente, verificarSessaoCliente } from "./sessaoCliente";
import { lojaDaConta } from "../portalClienteAcesso";

export type ContextoCliente = CreateExpressContextOptions & { conta: Conta | null };

/**
 * Resolve a conta do cookie. Conta desabilitada ou com a versão de sessão trocada (senha
 * redefinida, conta desabilitada) vale como "sem sessão" — o cookie velho para de abrir portas na
 * hora, não daqui a 30 dias.
 */
export async function criarContextoCliente(opts: CreateExpressContextOptions): Promise<ContextoCliente> {
  let conta: Conta | null = null;
  try {
    const sessao = await verificarSessaoCliente(lerCookieCliente(opts.req));
    if (sessao) {
      const achada = await getContaPorId(sessao.contaId);
      if (achada && achada.ativo && achada.versaoSessao === sessao.versao) conta = achada;
    }
  } catch (erro) {
    console.error("[Portal do Cliente] Falha ao resolver a sessão:", erro);
  }
  return { ...opts, conta };
}

const t = initTRPC.context<ContextoCliente>().create({ transformer: superjson });

export const routerCliente = t.router;
export const publicoClienteProcedure = t.procedure;

export const contaProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.conta) throw new TRPCError({ code: "UNAUTHORIZED", message: CLIENTE_SEM_SESSAO });
  return next({ ctx: { ...ctx, conta: ctx.conta } });
});

export const lojaProcedure = contaProcedure
  .input(z.object({ cnpj: z.string().regex(/^\d{14}$/) }))
  .use(async ({ ctx, input, next }) => {
    /* Mesma resposta para "não é sua" e "não existe": respostas diferentes contariam quais CNPJs
       têm conta no portal. */
    const achado = await lojaDaConta(ctx.conta.id, input.cnpj, Date.now());
    if (!achado) throw new TRPCError({ code: "FORBIDDEN", message: "Loja não encontrada na sua conta." });

    const { loja, pagador } = achado;
    if (pagador.situacao !== "ativo") {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: TEXTO_SUSPENSAO[(pagador.motivoSuspensao ?? "sem-cadastro") as MotivoSuspensao],
      });
    }
    return next({ ctx: { ...ctx, loja, pagador } });
  });
