import { createTRPCReact } from "@trpc/react-query";
import type { ClienteRouter } from "../../../server/routers/cliente";

/**
 * Cliente tRPC do PORTAL DO CLIENTE (`/api/cliente/trpc`). Tipado só com o roteador do cliente: a
 * tela do cliente não enxerga — nem por tipo — os endpoints internos.
 */
export const trpcCliente = createTRPCReact<ClienteRouter>();
