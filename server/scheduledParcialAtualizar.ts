import type { Request, Response } from "express";
import { estaAtivoAgora, type Agenda } from "@shared/agenda";

import { isScheduledAuthorized } from "./_core/cronAuth";
import { getEnviosHabilitados, solicitarAtualizacao } from "./parcialControlPlane";

/**
 * Scheduled handler: recálculo PERIÓDICO dos dados do Envio de Parcial (médias/RCAs/previews) a
 * partir da base, SEM enviar no WhatsApp. É o MESMO caminho do botão "Atualizar", disparado pelo cron.
 *
 * ⚠️ O portal NÃO consulta o banco do ERP (só o bot, na rede interna, alcança) — diferente dos outros
 * painéis, cujo cron sincroniza no próprio portal. Aqui o endpoint só MARCA cada envio habilitado com
 * `forcarAtualizacao` (flag em memória); o bot, no próximo heartbeat (~3s), roda o `apenasAtualizar` e
 * republica médias/RCAs/previews (sem enviar). Mantém os RCAs frescos entre os envios agendados.
 *
 * Gateado por janela (dias úteis, 07h–20h fuso SP) p/ não rodar de madrugada/fim de semana.
 *
 * Path: POST /api/scheduled/parcial-atualizar  (sugerido: a cada 30 min no horário comercial).
 */
const JANELA: Agenda = { diasSemana: [1, 2, 3, 4, 5], horaInicio: 7, horaFim: 20 };

export async function parcialAtualizarHandler(req: Request, res: Response) {
  try {
    if (!(await isScheduledAuthorized(req))) {
      return res.status(403).json({ error: "cron-only" });
    }

    const agora = new Date();
    if (!estaAtivoAgora(JANELA, agora)) {
      return res.json({ ok: true, skipped: "fora da janela" });
    }

    const envios = await getEnviosHabilitados();
    for (const e of envios) solicitarAtualizacao(e.id);

    return res.json({ ok: true, envios: envios.length, timestamp: agora.toISOString() });
  } catch (error) {
    console.error("[ParcialAtualizar] Handler error:", error);
    return res.status(500).json({ error: error instanceof Error ? error.message : "Unknown error" });
  }
}
