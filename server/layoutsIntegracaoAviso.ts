import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";

import {
  layoutsParaAvisar,
  mensagemDoAviso,
  type ConfigAvisoLayout,
  type EnvioRegistrado,
} from "@shared/layoutsIntegracaoAviso";
import { avisaNoDia, diasParaGravar } from "@shared/agenda";
import { indicadoresLayoutAviso, indicadoresLayoutAvisoEnvio } from "../drizzle/schema";
import { enfileirarWhatsApp } from "./contatosStore";
import { getDb } from "./db";
import { somaSql } from "./db/sqlAgregados";
import { carregarLayoutsIntegracao } from "./layoutsIntegracaoFontes";

/**
 * Indicadores → Layouts Integração → **avisos por WhatsApp** (o "cérebro" no servidor).
 *
 * A cada verificação (job a cada 5 min), UMA leitura da consulta 1051 (a mesma foto em cache da
 * tela) serve a todos os avisos ligados; cada um escolhe, pela regra pura `layoutsParaAvisar`, os
 * layouts atrasados além do limite que ainda não avisou (ou cuja repetição venceu), registra o
 * atraso e manda UMA mensagem. Ver docs/indicadores-handoff.md.
 *
 * Atraso é CONDIÇÃO, não acontecimento: ao criar um aviso, o que já está atrasado entra na próxima
 * verificação — não há "linha de base" como nos Pedidos Cortados.
 */

/** Registros de atraso mais velhos que isto são apagados pelo próprio job (o atraso já acabou). */
const RETENCAO_ENVIOS_DIAS = 7;

async function db() {
  const conn = await getDb();
  if (!conn) throw new Error("Banco de dados indisponível.");
  return conn;
}

const normalizar = (c: ConfigAvisoLayout) => ({
  nome: c.nome.trim(),
  layoutChaves: Array.from(new Set(c.layoutChaves)),
  limiteMin: Math.trunc(c.limiteMin),
  recorrente: c.recorrente,
  repetirMin: Math.trunc(c.repetirMin),
  destinoIds: Array.from(new Set(c.destinoIds)),
  dias: diasParaGravar(c.dias),
});

/** Lista com quantos layouts cada aviso avisou hoje (últimas 24h) — o selo da lista. */
export async function listarAvisos() {
  const conn = await db();
  const avisos = await conn.select().from(indicadoresLayoutAviso).orderBy(desc(indicadoresLayoutAviso.ativo), indicadoresLayoutAviso.nome);
  const contagens = await conn
    .select({ avisoId: indicadoresLayoutAvisoEnvio.avisoId, total: somaSql(sql`COUNT(*)`) })
    .from(indicadoresLayoutAvisoEnvio)
    .where(sql`${indicadoresLayoutAvisoEnvio.ultimoEnvioEm} >= NOW() - INTERVAL 1 DAY`)
    .groupBy(indicadoresLayoutAvisoEnvio.avisoId);
  const porAviso = new Map(contagens.map((c) => [c.avisoId, c.total]));
  return avisos.map((a) => ({ ...a, avisados24h: porAviso.get(a.id) ?? 0 }));
}

export async function salvarAviso(input: ConfigAvisoLayout & { id?: number }, userId: number) {
  const conn = await db();
  const c = normalizar(input);
  if (input.id) {
    await conn.update(indicadoresLayoutAviso).set(c).where(eq(indicadoresLayoutAviso.id, input.id));
    return { id: input.id };
  }
  const [r] = await conn.insert(indicadoresLayoutAviso).values({ ...c, ativo: true, criadoPorId: userId });
  return { id: Number((r as { insertId: number }).insertId) };
}

export async function definirAtivo(id: number, ativo: boolean) {
  const conn = await db();
  await conn.update(indicadoresLayoutAviso).set({ ativo }).where(eq(indicadoresLayoutAviso.id, id));
}

/** Apaga o aviso e, pela FK em cascata, o registro dos atrasos dele. */
export async function excluirAviso(id: number) {
  const conn = await db();
  await conn.delete(indicadoresLayoutAviso).where(eq(indicadoresLayoutAviso.id, id));
}

export interface ResultadoVerificacao {
  avisosLigados: number;
  mensagens: number;
  layoutsAvisados: number;
}

/** Uma rodada: lê a 1051 uma vez e dispara o que cada aviso ligado tiver a dizer. */
export async function verificarAvisos(agora = Date.now()): Promise<ResultadoVerificacao> {
  const conn = await db();
  await conn
    .delete(indicadoresLayoutAvisoEnvio)
    .where(lt(indicadoresLayoutAvisoEnvio.ultimoEnvioEm, new Date(agora - RETENCAO_ENVIOS_DIAS * 86_400_000)));

  /* A 1051 é lida SEMPRE, mesmo sem aviso ligado: a leitura é o que grava a última exportação vista
     de cada layout (reenvio solicitado). Sem isto, de madrugada e sem ninguém com a tela aberta, um
     layout de hora em hora zerado contaria o atraso de uma exportação vista horas antes (27/11/2026). */
  const { layouts } = await carregarLayoutsIntegracao();
  const avisos = await conn.select().from(indicadoresLayoutAviso).where(eq(indicadoresLayoutAviso.ativo, true));
  const resultado: ResultadoVerificacao = { avisosLigados: avisos.length, mensagens: 0, layoutsAvisados: 0 };
  if (avisos.length === 0) return resultado;
  const registros = await conn
    .select()
    .from(indicadoresLayoutAvisoEnvio)
    .where(inArray(indicadoresLayoutAvisoEnvio.avisoId, avisos.map((a) => a.id)));

  for (const aviso of avisos) {
    /* Dia desmarcado: pula sem registrar o atraso, senão ele contaria como "já avisado" e o aviso
       sem recorrência nunca chegaria no dia marcado seguinte. */
    if (!avisaNoDia(aviso.dias, new Date(agora))) continue;
    const envios: EnvioRegistrado[] = registros
      .filter((r) => r.avisoId === aviso.id)
      .map((r) => ({ layoutChave: r.layoutChave, proximaEm: r.proximaEm, ultimoEnvioEm: r.ultimoEnvioEm.getTime() }));
    const avisados = layoutsParaAvisar(aviso, layouts, envios, agora);
    if (avisados.length === 0) continue;

    /* Registra ANTES de enfileirar: se a fila falhar, o pior caso é um aviso a menos, nunca uma
       rajada repetida a cada 5 minutos. */
    for (const { layout, repeticao } of avisados) {
      if (repeticao) {
        await conn
          .update(indicadoresLayoutAvisoEnvio)
          .set({ ultimoEnvioEm: new Date(agora), envios: sql`${indicadoresLayoutAvisoEnvio.envios} + 1` })
          .where(
            and(
              eq(indicadoresLayoutAvisoEnvio.avisoId, aviso.id),
              eq(indicadoresLayoutAvisoEnvio.layoutChave, layout.chave),
              eq(indicadoresLayoutAvisoEnvio.proximaEm, layout.proximaEm!),
            ),
          );
      } else {
        /* A UNIQUE (aviso, layout, próximo) torna o "uma vez por atraso" garantido mesmo com duas
           verificações cruzadas: a segunda inserção não faz nada. */
        await conn
          .insert(indicadoresLayoutAvisoEnvio)
          .values({ avisoId: aviso.id, layoutChave: layout.chave, proximaEm: layout.proximaEm!, ultimoEnvioEm: new Date(agora) })
          .onDuplicateKeyUpdate({ set: { avisoId: aviso.id } });
      }
    }
    await enfileirarWhatsApp(aviso.destinoIds, mensagemDoAviso(aviso.nome, avisados), avisados.every((a) => a.repeticao) ? "realerta" : "alerta");
    resultado.mensagens++;
    resultado.layoutsAvisados += avisados.length;
  }
  return resultado;
}

/** Envia uma mensagem de teste aos contatos escolhidos (botão "Testar" do editor). */
export async function testarWhatsApp(nome: string, destinoIds: number[]) {
  const texto = `🔔 [TESTE] Aviso de Layouts Integração — ${nome.trim() || "sem nome"}. Se você recebeu, o canal está ok.`;
  return { enviados: await enfileirarWhatsApp(destinoIds, texto) };
}
