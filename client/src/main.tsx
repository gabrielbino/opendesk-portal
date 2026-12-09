import { trpc } from "@/lib/trpc";
import { UNAUTHED_ERR_MSG } from '@shared/const';
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink, TRPCClientError } from "@trpc/client";
import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { EH_PORTAL_CLIENTE } from "./pages/cliente/basePortal";
import superjson from "superjson";
import App from "./App";
import { getLoginUrl } from "./const";
import { createRetryLink } from "./lib/retryLink";
import "./index.css";

const queryClient = new QueryClient();

const redirectToLoginIfUnauthorized = (error: unknown) => {
  if (!(error instanceof TRPCClientError)) return;
  if (typeof window === "undefined") return;

  const isUnauthorized = error.message === UNAUTHED_ERR_MSG;

  if (!isUnauthorized) return;

  window.location.href = getLoginUrl();
};

queryClient.getQueryCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    redirectToLoginIfUnauthorized(error);
    console.error("[API Query Error]", error);
  }
});

queryClient.getMutationCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.mutation.state.error;
    redirectToLoginIfUnauthorized(error);
    console.error("[API Mutation Error]", error);
  }
});

const trpcClient = trpc.createClient({
  links: [
    createRetryLink({
      maxRetries: 5,
      initialDelayMs: 1000,
      maxDelayMs: 30000,
      backoffMultiplier: 2,
    }),
    httpBatchLink({
      url: "/api/trpc",
      transformer: superjson,
      fetch(input, init) {
        return globalThis.fetch(input, {
          ...(init ?? {}),
          credentials: "include",
        });
      },
    }),
  ],
});

/*
  Portal do Cliente: `/cliente/*` monta OUTRA aplicação, carregada sob demanda, com cliente tRPC e
  cache próprios (docs/portal-externo.md). Assim nada da aplicação interna — o `Router` que espera o
  `auth.me`, os alertas, o chat — roda para o cliente, e o código do cliente não pesa para quem é
  colaborador.
*/
const PortalClienteRaiz = lazy(() => import("./pages/cliente/PortalClienteRaiz"));

createRoot(document.getElementById("root")!).render(
  EH_PORTAL_CLIENTE ? (
    <Suspense fallback={null}>
      <PortalClienteRaiz />
    </Suspense>
  ) : (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </trpc.Provider>
  )
);
