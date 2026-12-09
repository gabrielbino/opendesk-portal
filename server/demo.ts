import { TRPCError } from "@trpc/server";

import { CONTA_DEMO_CLIENTE, CONTA_DEMO_PORTAL, ehContaDemo, MENSAGEM_CONTA_DEMO } from "@shared/demo";
import { ENV } from "./_core/env";

/** No modo demo, recusa alterações de cadastro da conta pública (a senha dela está na tela de login). */
export function recusarSeContaDemo(email: string | null | undefined): void {
  if (ENV.demoMode && ehContaDemo(email)) {
    throw new TRPCError({ code: "FORBIDDEN", message: MENSAGEM_CONTA_DEMO });
  }
}

/** O que a tela de login mostra no modo demo — `null` fora dele (a tela não desenha nada). */
export function contasDemoPublicas(qual: "portal" | "cliente") {
  if (!ENV.demoMode) return null;
  return qual === "portal" ? [CONTA_DEMO_PORTAL] : [CONTA_DEMO_CLIENTE];
}
