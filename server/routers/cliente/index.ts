/**
 * Roteador do PORTAL DO CLIENTE, montado em `/api/cliente/trpc` — separado do `appRouter` interno.
 *
 * Regra: todo endpoint com dado de loja (hoje, `financeiro`) nasce sobre o `lojaProcedure`. Só
 * `acesso`, `sessao` e `senha` têm porta pública. A trava em `server/portalCliente.test.ts` varre
 * esta pasta.
 */

import { routerCliente } from "../../_core/trpcCliente";
import { acessoRouter } from "./acesso";
import { senhaRouter, sessaoRouter } from "./conta";
import { financeiroRouter } from "./financeiro";

export const clienteRouter = routerCliente({
  acesso: acessoRouter,
  sessao: sessaoRouter,
  senha: senhaRouter,
  financeiro: financeiroRouter,
});

export type ClienteRouter = typeof clienteRouter;
