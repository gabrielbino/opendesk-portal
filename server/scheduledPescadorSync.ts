import type { Request, Response } from "express";
import { isScheduledAuthorized } from "./_core/cronAuth";
import { syncPescador } from "./pescadorApiSync";

type Partes = Parameters<typeof syncPescador>[0];

/**
 * Handlers agendados do Pescador. Cada um roda só as suas partes; o botão Atualizar roda todas.
 *
 *   POST /api/scheduled/pescador-sync          → Triagem (4×/dia, ver deploy/cron-scheduled)
 *   POST /api/scheduled/pescador-pedidos-sync  → Pedidos e Histórico (07:45 e 15:15 BRT — o nome
 *                                                ficou o de antes para não mexer na grade da VM)
 *
 * Responde 500 quando a parte falha, para o erro aparecer no log do agendador.
 */
function handler(nome: string, partes: Partes) {
  return async (req: Request, res: Response) => {
    try {
      if (!(await isScheduledAuthorized(req))) {
        return res.status(403).json({ error: "cron-only" });
      }
      const result = await syncPescador(partes);
      console.log(`[${nome}]`, JSON.stringify(result));
      return res.status(result.ok ? 200 : 500).json({ ...result, timestamp: new Date().toISOString() });
    } catch (error) {
      console.error(`[${nome}] Handler error:`, error);
      return res.status(500).json({
        error: error instanceof Error ? error.message : "Unknown error",
        timestamp: new Date().toISOString(),
      });
    }
  };
}

export const pescadorSyncHandler = handler("PescadorSync", { triagem: true, pedidos: false, historico: false });
export const pescadorPedidosSyncHandler = handler("PescadorPedidosSync", { triagem: false, pedidos: true, historico: true });
