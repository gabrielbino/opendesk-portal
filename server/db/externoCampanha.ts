/**
 * Dados do MEDIDOR DE CAMPANHAS do Portal do Cliente (nov/2026) — o funil de cada campanha de
 * divulgação em Administração → Contas de clientes → Campanhas. As regras puras (funil, série,
 * dia civil) estão em `shared/portalClienteCampanha.ts`; aqui só gravação e agregação em SQL.
 *
 * ⚠️ Dia civil sempre por `FLOOR((ms + OFFSET_SP_MS) / 86400000)` sobre epoch-ms — nunca
 * `DATE()`/`FROM_UNIXTIME()`, que dependem do fuso da sessão do MySQL. Coluna `timestamp` entra
 * como `UNIX_TIMESTAMP(col) * 1000`, que devolve o instante verdadeiro em qualquer fuso.
 */

import { and, eq, isNotNull, sql, type SQL } from "drizzle-orm";

import { externoCampanhaEvento, externoConta } from "../../drizzle/schema";
import {
  OFFSET_SP_MS,
  diaDoNumero,
  inicioDaSerie,
  serieDaCampanha,
  type CampanhaResumo,
  type ContagemCampanha,
  type EtapaCampanha,
  type PontoCampanha,
} from "../../shared/portalClienteCampanha";
import { diaSP, type DiaIso } from "../../shared/datas";
import { janelaAnteriorDaJanela, type Janela } from "../../shared/suporteIndicadores";
import { getDb } from "../db";
import { naJanela, somaSql, textoSql } from "./sqlAgregados";

async function conn() {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");
  return db;
}

/** Instante de criação da conta em epoch-ms, independente do fuso da sessão. */
const CONTA_CRIADA_MS = sql`(UNIX_TIMESTAMP(${externoConta.criadoEm}) * 1000)`;

function numeroDoDia(ms: SQL | typeof externoCampanhaEvento.criadoEm): SQL<number> {
  return somaSql(sql`FLOOR((${ms} + ${OFFSET_SP_MS}) / 86400000)`);
}

/**
 * Registra que um aparelho chegou a uma etapa. Repetir não faz nada (UNIQUE + no-op): vale o
 * primeiro registro, e é ele que data a etapa no gráfico.
 */
export async function registrarEtapaCampanha(p: {
  origem: string;
  etapa: EtapaCampanha;
  visitante: string;
  agora: number;
}): Promise<void> {
  const db = await conn();
  await db
    .insert(externoCampanhaEvento)
    .values({ origem: p.origem, etapa: p.etapa, visitante: p.visitante, criadoEm: p.agora })
    .onDuplicateKeyUpdate({ set: { origem: p.origem } });
}

/** As campanhas com movimento: leituras (de sempre) e contas criadas por elas. */
export async function listarCampanhasComMovimento(): Promise<CampanhaResumo[]> {
  const db = await conn();
  const [leituras, contas] = await Promise.all([
    db
      .select({ origem: externoCampanhaEvento.origem, qtd: somaSql(sql`COUNT(*)`) })
      .from(externoCampanhaEvento)
      .where(eq(externoCampanhaEvento.etapa, "leitura"))
      .groupBy(externoCampanhaEvento.origem),
    db
      .select({ origem: textoSql(sql`${externoConta.origem}`), qtd: somaSql(sql`COUNT(*)`) })
      .from(externoConta)
      .where(isNotNull(externoConta.origem))
      .groupBy(externoConta.origem),
  ]);
  const porOrigem = new Map<string, CampanhaResumo>();
  const de = (origem: string) => {
    let c = porOrigem.get(origem);
    if (!c) porOrigem.set(origem, (c = { origem, leituras: 0, contas: 0 }));
    return c;
  };
  for (const l of leituras) de(l.origem).leituras = l.qtd;
  for (const c of contas) de(c.origem).contas = c.qtd;
  return Array.from(porOrigem.values());
}

export interface ContagemNoPeriodo extends ContagemCampanha {
  /** Todas as contas criadas no período, de qualquer origem (base da participação). */
  contasNoPeriodo: number;
}

async function contagem(origem: string, janela: Janela): Promise<ContagemNoPeriodo> {
  const db = await conn();
  const [[eventos], [contas]] = await Promise.all([
    db
      .select({
        leituras: somaSql(sql`COALESCE(SUM(${externoCampanhaEvento.etapa} = 'leitura'), 0)`),
        pedidos: somaSql(sql`COALESCE(SUM(${externoCampanhaEvento.etapa} = 'pedido_codigo'), 0)`),
      })
      .from(externoCampanhaEvento)
      .where(and(eq(externoCampanhaEvento.origem, origem), naJanela(externoCampanhaEvento.criadoEm, janela))),
    db
      .select({
        daCampanha: somaSql(sql`COALESCE(SUM(${externoConta.origem} = ${origem}), 0)`),
        total: somaSql(sql`COUNT(*)`),
      })
      .from(externoConta)
      .where(naJanela(CONTA_CRIADA_MS, janela)),
  ]);
  return {
    leituras: eventos?.leituras ?? 0,
    pedidos: eventos?.pedidos ?? 0,
    contas: contas?.daCampanha ?? 0,
    contasNoPeriodo: contas?.total ?? 0,
  };
}

async function serie(origem: string, janela: Janela): Promise<PontoCampanha[]> {
  const db = await conn();
  const diaLeitura = numeroDoDia(externoCampanhaEvento.criadoEm);
  const diaConta = numeroDoDia(CONTA_CRIADA_MS);
  const [leituras, contas] = await Promise.all([
    db
      .select({ dia: diaLeitura, qtd: somaSql(sql`COUNT(*)`) })
      .from(externoCampanhaEvento)
      .where(
        and(
          eq(externoCampanhaEvento.origem, origem),
          eq(externoCampanhaEvento.etapa, "leitura"),
          naJanela(externoCampanhaEvento.criadoEm, janela),
        ),
      )
      .groupBy(sql`1`),
    db
      .select({ dia: diaConta, qtd: somaSql(sql`COUNT(*)`) })
      .from(externoConta)
      .where(and(eq(externoConta.origem, origem), naJanela(CONTA_CRIADA_MS, janela)))
      .groupBy(sql`1`),
  ]);
  const paraMapa = (linhas: { dia: number; qtd: number }[]) =>
    new Map<DiaIso, number>(linhas.map((l) => [diaDoNumero(l.dia), l.qtd]));
  const mapaLeituras = paraMapa(leituras);
  const mapaContas = paraMapa(contas);
  const dias = [...Array.from(mapaLeituras.keys()), ...Array.from(mapaContas.keys())].sort();
  return serieDaCampanha({
    inicio: inicioDaSerie({ de: janela.de, ate: janela.ate, primeiroDia: dias[0] ?? null }),
    fim: diaSP(janela.ate),
    leituras: mapaLeituras,
    contas: mapaContas,
  });
}

/**
 * O painel de uma campanha no período: o funil, a mesma contagem no período ANTERIOR do mesmo
 * tamanho (base dos deltas; `null` em "todo o histórico") e a série diária. Todas as consultas em
 * paralelo e agregadas no banco — nenhuma linha de evento sobe para o processo.
 */
export async function resumoDaCampanha(origem: string, janela: Janela) {
  const anterior = janelaAnteriorDaJanela(janela);
  const [atual, base, pontos] = await Promise.all([
    contagem(origem, janela),
    anterior ? contagem(origem, anterior) : Promise.resolve(null),
    serie(origem, janela),
  ]);
  return { atual, anterior: base, serie: pontos };
}
