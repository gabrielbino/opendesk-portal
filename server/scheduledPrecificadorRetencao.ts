import type { Request, Response } from "express";

import { isScheduledAuthorized } from "./_core/cronAuth";
import { aplicarRetencao } from "./db/precificador";

/**
 * Scheduled handler: **retenção do Precificador** — mantém no banco apenas os últimos 60 dias de
 * operação (janela em `RETENCAO_DIAS`, shared/precificador.ts). No 61º dia a precificação mais antiga
 * sai; contas correntes, parâmetros e itens saem por ON DELETE CASCADE.
 *
 * Idempotente: rodar mais de uma vez no mesmo dia não muda nada (o segundo passe remove 0).
 *
 * Path: POST /api/scheduled/precificador-retencao
 * Grade sugerida: 1x/dia de madrugada (ex.: `10 3 * * *`) — ver docs/runbook-operacoes.md.
 */
export async function precificadorRetencaoHandler(req: Request, res: Response) {
  try {
    if (!(await isScheduledAuthorized(req))) {
      return res.status(403).json({ error: "cron-only" });
    }

    const result = await aplicarRetencao();
    console.log("[PrecificadorRetencao]", JSON.stringify(result));
    return res.json({ ...result, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("[PrecificadorRetencao] Handler error:", error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : "Unknown error",
      timestamp: new Date().toISOString(),
    });
  }
}
