import { useState } from "react";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink, TRPCClientError } from "@trpc/client";
import superjson from "superjson";
import { Redirect, Route, Router, Switch } from "wouter";

import ErrorBoundary from "@/components/ErrorBoundary";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { trpcCliente } from "@/lib/trpcCliente";
import { CLIENTE_SEM_SESSAO, ENDPOINT_CLIENTE, TELAS_CLIENTE } from "@shared/portalCliente";
import { BASE_PORTAL_CLIENTE, caminhoCliente } from "./basePortal";
import ClienteEntrar from "./ClienteEntrar";
import ClienteInicio from "./ClienteInicio";
import ClienteRedefinirSenha from "./ClienteRedefinirSenha";

/** Códigos em que tentar de novo não muda a resposta — só faz a pessoa esperar para ver o erro. */
const SEM_NOVA_TENTATIVA = new Set([
  "UNAUTHORIZED",
  "FORBIDDEN",
  "BAD_REQUEST",
  "NOT_FOUND",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "TOO_MANY_REQUESTS",
]);

function deveTentarDeNovo(tentativas: number, erro: unknown): boolean {
  if (erro instanceof TRPCClientError && SEM_NOVA_TENTATIVA.has(erro.data?.code)) return false;
  return tentativas < 2;
}

/**
 * Raiz do PORTAL DO CLIENTE — montada pelo `main.tsx` em `/cliente/*`, no lugar da aplicação interna.
 *
 * Tem `QueryClient` e cliente tRPC próprios. Assim o `Router` interno (que espera o `auth.me`), os
 * alertas e o chat dos colaboradores nunca rodam para o cliente, e a sessão perdida manda para
 * `/cliente/entrar` — nunca para o login dos colaboradores.
 *
 * Sem o `retryLink` da aplicação interna: aqui as mutações mandam e-mail e contam tentativas de
 * senha, e repeti-las sozinho reenviaria código e queimaria tentativa. Consultas repetem pouco e
 * só o que não for determinístico.
 */
export default function PortalClienteRaiz() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: deveTentarDeNovo, refetchOnWindowFocus: false },
          mutations: { retry: false },
        },
        queryCache: new QueryCache({
          onError: (erro) => {
            if (erro instanceof TRPCClientError && erro.message === CLIENTE_SEM_SESSAO) {
              window.location.href = caminhoCliente(TELAS_CLIENTE.entrar);
            }
          },
        }),
      }),
  );
  const [cliente] = useState(() =>
    trpcCliente.createClient({
      links: [
        httpBatchLink({
          url: ENDPOINT_CLIENTE,
          transformer: superjson,
          fetch: (input, init) => globalThis.fetch(input, { ...(init ?? {}), credentials: "include" }),
        }),
      ],
    }),
  );

  return (
    <trpcCliente.Provider client={cliente} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <ErrorBoundary>
          <ThemeProvider defaultTheme="light">
            <Toaster />
            {/* Base vazia no endereço dos clientes (portal na raiz), `/cliente` nos outros. */}
            <Router base={BASE_PORTAL_CLIENTE}>
              <Switch>
                <Route path={TELAS_CLIENTE.entrar} component={ClienteEntrar} />
                <Route path={TELAS_CLIENTE.primeiroAcesso} component={ClienteEntrar} />
                <Route path={TELAS_CLIENTE.redefinir} component={ClienteRedefinirSenha} />
                <Route path={TELAS_CLIENTE.inicio} component={ClienteInicio} />
                <Route>
                  <Redirect to={TELAS_CLIENTE.inicio} />
                </Route>
              </Switch>
            </Router>
          </ThemeProvider>
        </ErrorBoundary>
      </QueryClientProvider>
    </trpcCliente.Provider>
  );
}
