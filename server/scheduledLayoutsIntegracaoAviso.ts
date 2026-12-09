import type { Request, Response } from "express";

import { isScheduledAuthorized } from "./_core/cronAuth";
import { verificarAvisos } from "./layoutsIntegracaoAviso";
import { avisarRecebidos } from "./layoutsRecebimento";

/**
 * Scheduled handler: avisos por WhatsApp dos Layouts Integração (atraso + "recebido pelo cliente"). Cada chamada é uma rodada de
 * `verificarAvisos` (lê a 1051 uma vez e dispara o que cada aviso ligado tiver a dizer).
 *
 * Path: POST /api/scheduled/layouts-integracao-aviso  (a cada 5 min — deploy/cron-scheduled)
 */
export async function layoutsIntegracaoAvisoHandler(req: Request, res: Response) {
  try {
    if (!(await isScheduledAuthorized(req))) {
      return res.status(403).json({ error: "cron-only" });
    }
    const resultado = await verificarAvisos();
    /* Rede de segurança do aviso de "recebido" (o caminho normal é a ingestão do coletor). */
    const recebidos = await avisarRecebidos();
    return res.json({ ok: true, ...resultado, recebidosAvisados: recebidos.avisados, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("[LayoutsIntegracaoAviso] Handler error:", error);
    return res.status(500).json({ error: error instanceof Error ? error.message : "Unknown error" });
  }
}
