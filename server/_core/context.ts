import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { User } from "../../drizzle/schema";
import { sdk } from "./sdk";
import { comPermissoesEfetivas } from "../permissoesEfetivas";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
};

export async function createContext(
  opts: CreateExpressContextOptions
): Promise<TrpcContext> {
  let user: User | null = null;

  try {
    user = await sdk.authenticateRequest(opts.req);
    /*
      Resolve grupo + individual AQUI, uma vez por requisição. Daqui para dentro,
      `ctx.user.permissions` é a permissão EFETIVA — é o que o `requirePermission` confere e o que
      o `auth.me` devolve para a tela, pelo mesmo objeto. Ver `server/permissoesEfetivas.ts`.
    */
    user = await comPermissoesEfetivas(user);
  } catch (error) {
    // Authentication is optional for public procedures.
    user = null;
  }

  return {
    req: opts.req,
    res: opts.res,
    user,
  };
}
