import type { Request, Response } from "express";

import { isScheduledAuthorized } from "./_core/cronAuth";
import { aplicarRetencaoChat } from "./db/chatRetencao";

/**
 * Scheduled handler: **retenção do chat de suporte**.
 *
 * Apaga conversa comum 3 dias depois da última mensagem e conversa desmarcada 1 dia depois da
 * desmarcação; conversa **marcada** não é tocada. As regras estão em `shared/chatRetencao.ts`,
 * com testes — aqui é só o gatilho.
 *
 * Idempotente: rodar mais de uma vez no mesmo dia remove 0 na segunda passada.
 *
 * Path: POST /api/scheduled/chat-retencao
 * Grade sugerida: 1x/dia de madrugada (ex.: `20 3 * * *`) — ver docs/runbook-operacoes.md.
 */
export async function chatRetencaoHandler(req: Request, res: Response) {
  try {
    if (!(await isScheduledAuthorized(req))) {
      return res.status(403).json({ error: "cron-only" });
    }

    const result = await aplicarRetencaoChat();
    console.log("[ChatRetencao]", JSON.stringify(result));
    return res.json({ ...result, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("[ChatRetencao] Handler error:", error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : "Unknown error",
      timestamp: new Date().toISOString(),
    });
  }
}
