import type { Request, Response } from "express";
import { contagemDoAlerta, decidirAlerta } from "@shared/fornecedoresClassificacao";

import { isScheduledAuthorized } from "./_core/cronAuth";
import {
  configDaLinha,
  enfileirarAviso,
  enfileirarResolvido,
  gravarEstadoAlerta,
  lerConfigAlerta,
  montarPainel,
  pendenciasDoPainel,
} from "./fornecedoresClassificacao";
import { erpApiConfigurada } from "./erpApi";

/**
 * Scheduled handler: alerta por WhatsApp da **Classificação de Fornecedores**.
 *
 * O cron chama a cada 5 min, o dia inteiro (`*\/5 * * * *`); quem decide se manda é a configuração
 * do painel (`decidirAlerta`): agenda no fuso de SP, intervalo entre avisos e o "resolvido" quando
 * as pendências zeram. Uma mensagem por rodada, nunca uma por fornecedor.
 *
 * A consulta dos produtos tem cache de 30 min; o que muda com o trabalho da curadoria (categorias e
 * decisões) vem do banco a cada rodada — classificar o último fornecedor dispara o "resolvido" na
 * rodada seguinte, sem esperar o cache.
 *
 * Path: POST /api/scheduled/fornecedores-classificacao-alerta
 */
export async function fornecedoresAlertaHandler(req: Request, res: Response) {
  try {
    if (!(await isScheduledAuthorized(req))) return res.status(403).json({ error: "cron-only" });

    const linha = await lerConfigAlerta();
    if (linha.id == null) return res.json({ ok: true, skipped: "sem configuração" });
    const cfg = configDaLinha(linha);
    const estado = {
      avisadoEm: linha.avisadoEm ? new Date(linha.avisadoEm).getTime() : null,
      ultimoEnvioEm: linha.ultimoEnvioEm ? new Date(linha.ultimoEnvioEm).getTime() : null,
    };
    /* Desligado ou sem destino não consulta o ERP (a regra sai antes da contagem). */
    if (!cfg.ativo || cfg.destinoIds.length === 0) {
      if (estado.avisadoEm != null) await gravarEstadoAlerta(linha.id, { avisadoEm: null, ultimoEnvioEm: null });
      return res.json({ ok: true, skipped: cfg.ativo ? "sem destinos" : "inativo" });
    }
    if (!erpApiConfigurada()) return res.json({ ok: true, skipped: "API do ERP não configurada" });

    const pend = pendenciasDoPainel(await montarPainel());
    const qtd = contagemDoAlerta(cfg, pend);
    const agora = new Date();
    const decisao = decidirAlerta(cfg, estado, qtd, agora);

    switch (decisao.acao) {
      case "avisar": {
        const enviados = await enfileirarAviso(cfg, pend, { repeticao: decisao.repeticao });
        if (enviados === 0) return res.json({ ok: true, qtd, enviado: false, motivo: "destinos inativos" });
        await gravarEstadoAlerta(linha.id, {
          avisadoEm: estado.avisadoEm != null ? new Date(estado.avisadoEm) : agora,
          ultimoEnvioEm: agora,
          ultimoEnvioQtd: qtd,
        });
        return res.json({ ok: true, qtd, enviado: true, repeticao: decisao.repeticao, destinos: enviados });
      }
      case "resolvido": {
        const enviados = await enfileirarResolvido(cfg.destinoIds);
        await gravarEstadoAlerta(linha.id, { avisadoEm: null, ultimoEnvioEm: agora, ultimoEnvioQtd: 0 });
        return res.json({ ok: true, resolvido: true, destinos: enviados });
      }
      case "limpar":
        await gravarEstadoAlerta(linha.id, { avisadoEm: null, ultimoEnvioEm: estado.ultimoEnvioEm ? new Date(estado.ultimoEnvioEm) : null });
        return res.json({ ok: true, limpo: true });
      default:
        return res.json({ ok: true, qtd, skipped: decisao.motivo });
    }
  } catch (error) {
    console.error("[FornecedoresAlerta] Handler error:", error);
    return res.status(500).json({ error: error instanceof Error ? error.message : "Unknown error" });
  }
}
