import type { Request, Response } from "express";

import { isScheduledAuthorized } from "./_core/cronAuth";
import { enviarBackupDoDia } from "./backupRemoto";

/**
 * Scheduled handler: **cópia remota do backup do banco** (Cloudflare R2, criptografada).
 *
 * Roda depois do `mysqldump` da VM (05:30 UTC): pega o dump mais recente, criptografa, envia,
 * confere, aplica a retenção e mede o uso do plano gratuito. Idempotente — rodar de novo no mesmo dia
 * não reenvia. Ver docs/backup-remoto.md.
 *
 * Path: POST /api/scheduled/backup-remoto
 * Grade: `15 6 * * *` (UTC) = 03:15 BRT — ver deploy/cron-scheduled.
 */
export async function backupRemotoHandler(req: Request, res: Response) {
  try {
    if (!(await isScheduledAuthorized(req))) {
      return res.status(403).json({ error: "cron-only" });
    }
    const result = await enviarBackupDoDia();
    console.log("[BackupRemoto]", JSON.stringify(result));
    return res.status(result.ok ? 200 : 500).json({ ...result, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("[BackupRemoto] Handler error:", error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : "Unknown error",
      timestamp: new Date().toISOString(),
    });
  }
}
