/**
 * Carga do HISTÓRICO de preço do Pescador via API do ERP (consulta `pescador_historico`, 1047).
 *
 * Mesmo modelo da carga dos Pedidos (`pescadorPedidosSync.ts`), e o mesmo PLANO de dias
 * (`planoDaCarga`): janela móvel de 15 dias úteis guardada dia a dia; cada carga rebusca os dois
 * últimos dias úteis (nota faturada depois entra) e os buracos, e regrava o intervalo inteiro numa
 * TRANSAÇÃO — a API é chamada antes de qualquer escrita, então uma falha deixa a carga anterior
 * intacta.
 *
 * Diferença para os Pedidos: o intervalo é substituído por DATA DE EMISSÃO contínua (inclusive
 * sábado/domingo, se houver nota emitida), e não só pelos dias úteis do plano — nota de sábado não
 * é descartada, e fica dentro do intervalo que a próxima carga regrava.
 */

import { and, eq, gte, lt, lte, sql } from "drizzle-orm";

import { getDb } from "./db";
import { pescadorHistorico, pescadorHistoricoDia } from "../drizzle/schema";
import { erpApiConfigurada } from "./erpApi";
import { fetchPescadorHistorico } from "./erpQueries";
import { emSerie, mensagem } from "./cargaEmSerie";
import type { RedePescador } from "./pescadorPedidosSync";
import { hojeSP, type DiaIso } from "@shared/datas";
import { assinaturaPoliticas, diasCarregados, planoDaCarga } from "@shared/pescadorPedidosCarga";
import { linhasDaCarga } from "@shared/pescadorHistorico";

const LOTE = 500;
const corta = (s: string | null, n: number) => (s == null ? null : s.slice(0, n));

export interface ResultadoCargaHistorico {
  rede: string;
  de: DiaIso;
  ate: DiaIso;
  linhasRecebidas: number;
  itens: number;
  descartadas: { foraDoIntervalo: number; repetidas: number };
}

async function carregarRede(r: RedePescador, hoje: DiaIso): Promise<ResultadoCargaHistorico> {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível para carregar o histórico do Pescador.");

  const assinatura = assinaturaPoliticas(r.idPolCom);
  const controle = await db
    .select({ dia: pescadorHistoricoDia.dia, politicas: pescadorHistoricoDia.politicas })
    .from(pescadorHistoricoDia)
    .where(eq(pescadorHistoricoDia.rede, r.rede));
  const plano = planoDaCarga(hoje, diasCarregados(controle, assinatura));

  const recebidas = await fetchPescadorHistorico({ dataIni: plano.de, dataFim: plano.ate, idPolCom: r.idPolCom });
  const { validas, foraDoIntervalo, repetidas } = linhasDaCarga(recebidas, plano.de, plano.ate);

  await db.transaction(async (tx) => {
    /* 1) O intervalo inteiro sai e entra de novo — inclusive o fim de semana que estiver dentro. */
    await tx
      .delete(pescadorHistorico)
      .where(
        and(eq(pescadorHistorico.rede, r.rede), gte(pescadorHistorico.dataEmissao, plano.de), lte(pescadorHistorico.dataEmissao, plano.ate)),
      );

    /* 2) Itens. */
    for (let i = 0; i < validas.length; i += LOTE) {
      await tx.insert(pescadorHistorico).values(
        validas.slice(i, i + LOTE).map((l) => ({
          rede: r.rede,
          estabelecimento: corta(l.estabelecimento, 16) ?? "1",
          numeroNota: corta(l.numeroNota, 64) ?? "",
          serieNota: corta(l.serieNota, 16),
          seqItem: l.seqItem,
          dataEmissao: l.dataEmissao,
          pedidoVenda: corta(l.pedidoVenda, 64),
          cnpjCliente: corta(l.cnpjCliente, 14),
          codigoPedidoCliente: corta(l.codigoPedidoCliente, 64),
          codInterno: corta(l.codInterno, 32) ?? "",
          ean: corta(l.ean, 32),
          descricao: corta(l.descricao, 255),
          fabricante: corta(l.fabricante, 128),
          politica: corta(l.politica, 96),
          idPolCom: l.idPolCom,
          embalagem: corta(l.embalagem, 32),
          codLote: corta(l.codLote, 64),
          loteVencimento: l.loteVencimento,
          qtdFaturada: l.qtdFaturada,
          precoBruto: l.precoBruto,
          descontoPerc: l.descontoPerc,
          precoLiquido: l.precoLiquido,
          valorStUnitario: l.valorStUnitario,
          precoFinal: l.precoFinal,
          valorTotalItem: l.valorTotalItem,
          precoPoliticaVenda: l.precoPoliticaVenda,
          descontoPoliticaPerc: l.descontoPoliticaPerc,
          precoPoliticaHoje: l.precoPoliticaHoje,
        })),
      );
    }

    /* 3) Controle: todo dia útil do plano fica marcado, inclusive o que veio sem nota. */
    const agora = new Date();
    await tx
      .insert(pescadorHistoricoDia)
      .values(
        plano.dias.map((dia) => ({
          rede: r.rede,
          dia,
          itens: validas.filter((l) => l.dataEmissao === dia).length,
          carregadoEm: agora,
          politicas: assinatura,
        })),
      )
      .onDuplicateKeyUpdate({
        set: {
          itens: sql`VALUES(${pescadorHistoricoDia.itens})`,
          carregadoEm: sql`VALUES(${pescadorHistoricoDia.carregadoEm})`,
          politicas: sql`VALUES(${pescadorHistoricoDia.politicas})`,
        },
      });

    /* 4) Retenção: sai o que ficou antes da janela. */
    await tx
      .delete(pescadorHistorico)
      .where(and(eq(pescadorHistorico.rede, r.rede), lt(pescadorHistorico.dataEmissao, plano.inicioJanela)));
    await tx
      .delete(pescadorHistoricoDia)
      .where(and(eq(pescadorHistoricoDia.rede, r.rede), lt(pescadorHistoricoDia.dia, plano.inicioJanela)));
  });

  return {
    rede: r.rede,
    de: plano.de,
    ate: plano.ate,
    linhasRecebidas: recebidas.length,
    itens: validas.length,
    descartadas: { foraDoIntervalo, repetidas },
  };
}

/** Carrega o histórico de cada rede; uma rede que falha não impede as outras. */
export async function syncPescadorHistorico(redes: readonly RedePescador[], hoje: DiaIso = hojeSP()) {
  if (!erpApiConfigurada()) {
    throw new Error("API do ERP não configurada (defina ERP_API_URL, ERP_API_USER, ERP_API_SENHA).");
  }
  const resultados: Array<ResultadoCargaHistorico | { rede: string; erro: string }> = [];
  for (const r of redes) {
    try {
      resultados.push(await emSerie(`historico:${r.rede}`, () => carregarRede(r, hoje)));
    } catch (e) {
      console.error(`[PescadorHistorico] ${r.rede}:`, e);
      resultados.push({ rede: r.rede, erro: mensagem(e) });
    }
  }
  return { ok: resultados.every((x) => !("erro" in x)), resultados };
}
