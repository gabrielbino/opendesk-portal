import type { Request, Response } from "express";
import { decidirDisparo } from "@shared/cadastroFiscal";

import { isScheduledAuthorized } from "./_core/cronAuth";
import { enfileirarAlerta, lerConfigAlerta, listarProdutosFiscais, marcarEnvio } from "./cadastroFiscal";
import { erpApiConfigurada } from "./erpApi";

/**
 * Scheduled handler: alerta por WhatsApp do relatório **Cadastro Fiscal - Produto**.
 *
 * O cron chama de hora em hora, o dia inteiro (`0 * * * *`), e QUEM decide se é hora de checar é
 * a agenda salva no painel (padrão seg–sex, 08h–18h com a das 18h incluída), no fuso de SP — a VM
 * roda em UTC, e escrever a janela no próprio cron a deslocaria 3h e a tiraria do alcance da tela.
 *
 * Se a consulta 1040 devolver produto, enfileira UMA mensagem por destino (`monarq_wa_outbox` →
 * gateway da VM). Lista vazia = nada a fazer: sem mensagem de "tudo certo" (decisão do negócio).
 * A hora enviada fica gravada, então o cron repetido na mesma hora não manda de novo.
 *
 * Path: POST /api/scheduled/cadastro-fiscal-alerta
 */
export async function cadastroFiscalAlertaHandler(req: Request, res: Response) {
  try {
    if (!(await isScheduledAuthorized(req))) {
      return res.status(403).json({ error: "cron-only" });
    }

    const agora = new Date();
    const cfg = await lerConfigAlerta();
    if (cfg.id == null) return res.json({ ok: true, skipped: "sem configuração" });

    const destinoIds = Array.isArray(cfg.destinoIds) ? cfg.destinoIds : [];
    const decisao = decidirDisparo({ ...cfg, destinoIds }, agora);
    if (!decisao.consultar) return res.json({ ok: true, skipped: decisao.motivo });
    const { hora } = decisao;

    if (!erpApiConfigurada()) return res.json({ ok: true, skipped: "API do ERP não configurada" });

    /* `forcar`: o alerta tem de refletir o cadastro AGORA, não o que a tela leu há um minuto. */
    const { produtos } = await listarProdutosFiscais(true);
    if (produtos.length === 0) return res.json({ ok: true, produtos: 0 });

    const enviados = await enfileirarAlerta(produtos, destinoIds);
    if (enviados === 0) return res.json({ ok: true, produtos: produtos.length, enviado: false, motivo: "destinos inativos" });

    await marcarEnvio(cfg.id, hora, produtos.length);
    return res.json({ ok: true, produtos: produtos.length, enviado: true, destinos: enviados, hora });
  } catch (error) {
    console.error("[CadastroFiscalAlerta] Handler error:", error);
    return res.status(500).json({ error: error instanceof Error ? error.message : "Unknown error" });
  }
}
