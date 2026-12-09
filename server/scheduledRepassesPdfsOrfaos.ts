import type { Request, Response } from "express";

import { isScheduledAuthorized } from "./_core/cronAuth";
import { listarUploadsOrfaos, removerUploadPendente } from "./db/repasses";
import { storageRemover } from "./storage";

/** Tempo que um PDF enviado pode esperar ser ligado a um contrato antes de ser descartado. */
const PRAZO_ORFAO_MS = 24 * 60 * 60 * 1000;

/**
 * Scheduled handler: **PDFs de contrato de repasse que ninguém usou**.
 *
 * O PDF sobe ANTES do contrato ser salvo (a tela precisa do arquivo guardado para abrir o
 * formulário). Quem cancela o cadastro, fecha a aba ou desiste da renovação deixa o arquivo no
 * storage sem contrato nenhum — e a decisão do negócio é não guardar nada à toa. Todo upload fica
 * em `repasses_upload_pendente` até o contrato o consumir; o que passar de 24h sai daqui.
 *
 * Ordem: storage primeiro, registro depois. Se a remoção do arquivo falhar, o registro fica e a
 * próxima rodada tenta de novo — o inverso deixaria arquivo sem ninguém que o lembrasse.
 *
 * Idempotente: rodar de novo no mesmo dia remove 0.
 *
 * Path: POST /api/scheduled/repasses-pdfs-orfaos
 * Grade: 1x/dia de madrugada (`40 6 * * *` UTC = 03:40 BRT) — ver docs/runbook-operacoes.md.
 */
export async function repassesPdfsOrfaosHandler(req: Request, res: Response) {
  try {
    if (!(await isScheduledAuthorized(req))) {
      return res.status(403).json({ error: "cron-only" });
    }

    const orfaos = await listarUploadsOrfaos(Date.now() - PRAZO_ORFAO_MS);
    let removidos = 0;
    const falhas: string[] = [];
    for (const chave of orfaos) {
      try {
        await storageRemover(chave);
        await removerUploadPendente(chave);
        removidos++;
      } catch (error) {
        falhas.push(`${chave}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const result = { encontrados: orfaos.length, removidos, falhas: falhas.length };
    if (falhas.length) console.warn("[RepassesPdfsOrfaos] falhas:", falhas.slice(0, 10));
    console.log("[RepassesPdfsOrfaos]", JSON.stringify(result));
    return res.json({ ...result, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("[RepassesPdfsOrfaos] Handler error:", error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : "Unknown error",
      timestamp: new Date().toISOString(),
    });
  }
}
