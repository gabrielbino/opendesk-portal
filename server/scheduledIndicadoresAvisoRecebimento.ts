import type { Request, Response } from "express";

import { isScheduledAuthorized } from "./_core/cronAuth";
import { enviarResumoDoDia, lerAvisosRecebimento } from "./avisoRecebimentoPedidos";

/**
 * Scheduled handler: LEITURA do aviso de recebimento de pedidos por layout (Pedidos por Layout).
 *
 * Roda a CADA MINUTO: soma as chegadas de cada layout coberto por aviso ativo e, quando o total do
 * layout fica parado pelo silêncio do aviso, enfileira UMA mensagem de WhatsApp com o total do lote.
 * Sem aviso ativo, não consulta a API. Na mesma leitura sai o RESUMO DO DIA do painel (todos os
 * layouts), uma vez por dia na hora marcada. Ver server/avisoRecebimentoPedidos.ts.
 *
 * Path: POST /api/scheduled/indicadores-aviso-recebimento  (cron `* * * * *`)
 */
export async function indicadoresAvisoRecebimentoHandler(req: Request, res: Response) {
  try {
    if (!(await isScheduledAuthorized(req))) {
      return res.status(403).json({ error: "cron-only" });
    }
    const resultado = await lerAvisosRecebimento();
    const resumo = await enviarResumoDoDia();
    return res.json({ ok: true, ...resultado, resumo });
  } catch (error) {
    console.error("[IndicadoresAvisoRecebimento] Handler error:", error);
    return res.status(500).json({ error: error instanceof Error ? error.message : "Unknown error" });
  }
}
