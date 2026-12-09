import type { Request, Response } from "express";

import { isScheduledAuthorized } from "./_core/cronAuth";
import { grafanaConfigurado } from "./grafanaApi";
import { verificarAvisos } from "./infraestruturaAviso";
import { carregarInfraestrutura } from "./infraestruturaFontes";
import { registrarHistorico } from "./infraestruturaHistorico";

/**
 * Scheduled handler do Monitoramento de Infraestrutura: grava o HISTÓRICO de falhas/reativações
 * (sempre, com ou sem aviso configurado) e dispara os avisos por WhatsApp. O Grafana é lido uma vez
 * por rodada (a foto em cache serve aos dois).
 *
 * Path: POST /api/scheduled/infraestrutura-aviso  (a cada 2 min — deploy/cron-scheduled)
 */
export async function infraestruturaAvisoHandler(req: Request, res: Response) {
  try {
    if (!(await isScheduledAuthorized(req))) {
      return res.status(403).json({ error: "cron-only" });
    }
    if (!grafanaConfigurado()) return res.json({ ok: true, ignorado: "GRAFANA_* ausente" });
    /* O histórico não pode cair junto com um aviso com problema (nem o contrário). */
    let historico: { abertos: number; fechados: number } | { erro: string };
    try {
      historico = await registrarHistorico(await carregarInfraestrutura());
    } catch (e) {
      console.error("[InfraestruturaAviso] histórico:", e);
      historico = { erro: e instanceof Error ? e.message : String(e) };
    }
    const resultado = await verificarAvisos();
    return res.json({ ok: true, ...resultado, historico, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("[InfraestruturaAviso] Handler error:", error);
    return res
      .status(500)
      .json({ error: error instanceof Error ? error.message : "Unknown error" });
  }
}
