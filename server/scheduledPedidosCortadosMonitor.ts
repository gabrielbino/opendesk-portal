import type { Request, Response } from "express";

import { isScheduledAuthorized } from "./_core/cronAuth";
import { verificarMonitores } from "./pedidosCortadosMonitor";

/**
 * Scheduled handler: monitoramento por política dos Pedidos Cortados. Cada chamada é uma rodada de
 * `verificarMonitores` — a janela de cada monitoramento é conferida lá dentro (fuso SP), então
 * chamar fora do horário não faz nada além da limpeza e das linhas de base pendentes.
 *
 * Path: POST /api/scheduled/pedidos-cortados-monitor  (a cada 5 min — deploy/cron-scheduled)
 */
export async function pedidosCortadosMonitorHandler(req: Request, res: Response) {
  try {
    if (!(await isScheduledAuthorized(req))) {
      return res.status(403).json({ error: "cron-only" });
    }
    const resultado = await verificarMonitores();
    return res.json({ ok: true, ...resultado, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("[PedidosCortadosMonitor] Handler error:", error);
    return res.status(500).json({ error: error instanceof Error ? error.message : "Unknown error" });
  }
}
