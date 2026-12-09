import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";

import { diaSP, inicioDoDia } from "@shared/datas";
import type { LayoutIntegracao } from "@shared/layoutsIntegracao";
import {
  CATEGORIA_CARD_LAYOUT,
  chaveDaOrigem,
  payloadCardRecebido,
  recebimentoDoLayout,
  type OrigemFtp,
  type Recebimento,
} from "@shared/layoutsRecebimento";
import { avisaNoDia, diasParaGravar } from "@shared/agenda";
import { enfileirarWhatsApp } from "./contatosStore";
import { carregarLayoutsIntegracao } from "./layoutsIntegracaoFontes";
import { indicadoresFtpExclusao, indicadoresLayoutRecebimento, indicadoresLayoutRecebimentoEnvio } from "../drizzle/schema";
import { getDb } from "./db";
import { dataSql, somaSql } from "./db/sqlAgregados";

/**
 * Indicadores → Layouts Integração → **confirmação de recebimento pelo FTP** (servidor).
 *
 * O coletor da VM lê o log do FTP do IIS e manda as exclusões (`DELE … 250`) para
 * `POST /api/monitor-arquivos/ftp/exclusoes`; aqui elas viram registro de auditoria e, cruzadas com a
 * configuração de cada card (usuário + pasta do FTP), dizem se o cliente já buscou o arquivo da
 * última exportação. Regras em `shared/layoutsRecebimento.ts`. Ver docs/indicadores-handoff.md.
 */

/** Exclusões guardadas por 90 dias — o bastante para auditoria do trimestre; o log do IIS rotaciona antes. */
const RETENCAO_DIAS = 90;

async function db() {
  const conn = await getDb();
  if (!conn) throw new Error("Banco de dados indisponível.");
  return conn;
}

/**
 * Grava as exclusões de um lote do coletor. Repetido (lote reenviado) é descartado pela UNIQUE via
 * `INSERT IGNORE`, e o `affectedRows` conta só as novas. ⚠️ Não use `ON DUPLICATE KEY UPDATE` aqui:
 * o mysql2 liga FOUND_ROWS, e o duplicado também conta como "afetado" — a contagem mentiria.
 * A poda roda junto — sem cron próprio.
 */
export async function registrarExclusoes(lote: { ocorridoEm: Date; usuario: string; pasta: string; arquivo: string }[]) {
  const conn = await db();
  let novas = 0;
  for (let i = 0; i < lote.length; i += 500) {
    const [r] = await conn.insert(indicadoresFtpExclusao).ignore().values(lote.slice(i, i + 500));
    novas += Number((r as { affectedRows?: number }).affectedRows ?? 0);
  }
  await conn
    .delete(indicadoresFtpExclusao)
    .where(lt(indicadoresFtpExclusao.ocorridoEm, new Date(Date.now() - RETENCAO_DIAS * 86_400_000)));
  return { recebidas: lote.length, novas };
}

/* ─────────────────────────────── Configuração por card ─────────────────────────────── */

export async function listarRecebimentos() {
  const conn = await db();
  return conn.select().from(indicadoresLayoutRecebimento).orderBy(indicadoresLayoutRecebimento.layoutChave);
}

/** Liga (ou atualiza) a confirmação de UM card — uma linha por card (UNIQUE na chave). */
export async function salvarRecebimento(
  layoutChave: string,
  origens: OrigemFtp[],
  aviso: { avisarWhatsApp: boolean; destinoIds: number[]; dias: number[] },
  userId: number,
) {
  const conn = await db();
  const unicas = Array.from(new Map(origens.map((o) => [chaveDaOrigem(o), { usuario: o.usuario.trim(), pasta: o.pasta.trim() }])).values());
  const destinoIds = Array.from(new Set(aviso.destinoIds));
  const campos = { origens: unicas, ativo: true, avisarWhatsApp: aviso.avisarWhatsApp, destinoIds, dias: diasParaGravar(aviso.dias) };
  await conn
    .insert(indicadoresLayoutRecebimento)
    .values({ layoutChave, ...campos, criadoPorId: userId })
    .onDuplicateKeyUpdate({ set: campos });
}

export async function excluirRecebimento(layoutChave: string) {
  const conn = await db();
  await conn.delete(indicadoresLayoutRecebimento).where(eq(indicadoresLayoutRecebimento.layoutChave, layoutChave));
}

/**
 * Usuários e pastas do FTP com exclusão nos últimos dias — as opções da configuração, para ninguém
 * digitar caminho de cabeça. Mais usados primeiro.
 */
export async function origensSugeridas(dias = 14) {
  const conn = await db();
  return conn
    .select({
      usuario: indicadoresFtpExclusao.usuario,
      pasta: indicadoresFtpExclusao.pasta,
      exclusoes: somaSql(sql`COUNT(*)`),
      ultimaEm: dataSql(sql`MAX(${indicadoresFtpExclusao.ocorridoEm})`),
    })
    .from(indicadoresFtpExclusao)
    .where(gte(indicadoresFtpExclusao.ocorridoEm, new Date(Date.now() - dias * 86_400_000)))
    .groupBy(indicadoresFtpExclusao.usuario, indicadoresFtpExclusao.pasta)
    .orderBy(desc(sql`COUNT(*)`))
    .limit(500);
}

/* ─────────────────────────────── Situação dos cards ─────────────────────────────── */

/**
 * Recebimento de cada card com a confirmação ligada, cruzando as exclusões com a última exportação
 * de cada layout. Uma consulta só ao banco (todos os usuários configurados, janela curta).
 */
export async function recebimentosDosLayouts(layouts: LayoutIntegracao[]): Promise<Record<string, Recebimento>> {
  const conn = await db();
  const configs = (await listarRecebimentos()).filter((c) => c.ativo);
  if (configs.length === 0) return {};
  const usuarios = Array.from(new Set(configs.flatMap((c) => c.origens.map((o) => o.usuario))));
  /* Só o dia de hoje (Brasília) conta — ver `recebimentoDoLayout`. */
  const agora = Date.now();
  const desde = new Date(inicioDoDia(agora));
  const linhas = await conn
    .select({
      ocorridoEm: indicadoresFtpExclusao.ocorridoEm,
      usuario: indicadoresFtpExclusao.usuario,
      pasta: indicadoresFtpExclusao.pasta,
      arquivo: indicadoresFtpExclusao.arquivo,
    })
    .from(indicadoresFtpExclusao)
    .where(and(inArray(indicadoresFtpExclusao.usuario, usuarios), gte(indicadoresFtpExclusao.ocorridoEm, desde)));
  const exclusoes = linhas.map((l) => ({ ...l, ocorridoEm: l.ocorridoEm.getTime() }));
  const porChave = new Map(layouts.map((l) => [l.chave, l]));
  const saida: Record<string, Recebimento> = {};
  for (const c of configs) {
    const l = porChave.get(c.layoutChave);
    if (l) saida[c.layoutChave] = recebimentoDoLayout(c.origens, exclusoes, l.ultimaEm, agora);
  }
  return saida;
}

/* ─────────────────────────────── Aviso único no WhatsApp ─────────────────────────────── */

/**
 * Manda a IMAGEM do card no WhatsApp quando ele vira "recebido" — **uma única vez por card por dia**
 * (Brasília). Registra (card, dia) ANTES de enfileirar, com `INSERT IGNORE` na UNIQUE: duas
 * verificações cruzadas (a ingestão do coletor e o job de 5 min) não mandam duas vezes; se a fila
 * falhar, o pior caso é um aviso a menos, nunca repetido.
 *
 * Chamada logo depois de cada lote de exclusões do coletor (≈1 min após o cliente buscar) e pelo job
 * dos avisos de atraso como rede de segurança.
 */
export async function avisarRecebidos(agora = Date.now()): Promise<{ avisados: number }> {
  const conn = await db();
  /* Dia desmarcado: nem registra o envio. O recebimento vale só para o dia, então não há o que
     guardar para depois. */
  const configs = (await listarRecebimentos()).filter(
    (c) => c.ativo && c.avisarWhatsApp && (c.destinoIds?.length ?? 0) > 0 && avisaNoDia(c.dias, new Date(agora)),
  );
  if (configs.length === 0) return { avisados: 0 };
  const { layouts } = await carregarLayoutsIntegracao();
  const recebimentos = await recebimentosDosLayouts(layouts);
  const porChave = new Map(layouts.map((l) => [l.chave, l]));
  const dia = diaSP(agora);
  let avisados = 0;
  for (const c of configs) {
    const r = recebimentos[c.layoutChave];
    const layout = porChave.get(c.layoutChave);
    if (!r || r.situacao !== "recebido" || r.em == null || !layout) continue;
    const [res] = await conn
      .insert(indicadoresLayoutRecebimentoEnvio)
      .ignore()
      .values({ layoutChave: c.layoutChave, dia, recebidoEm: new Date(r.em) });
    if (Number((res as { affectedRows?: number }).affectedRows ?? 0) === 0) continue; // já avisado hoje
    await enfileirarWhatsApp(c.destinoIds ?? [], JSON.stringify(payloadCardRecebido(layout, r, agora)), CATEGORIA_CARD_LAYOUT);
    avisados++;
  }
  return { avisados };
}

/** Envia a imagem do card escolhido agora, sem registrar — botão "Testar" da configuração. */
export async function testarAvisoRecebido(layoutChave: string, destinoIds: number[]) {
  const { layouts } = await carregarLayoutsIntegracao();
  const layout = layouts.find((l) => l.chave === layoutChave);
  if (!layout) throw new Error("Esse layout não aparece mais na consulta 1051.");
  const agora = Date.now();
  /* Usa o recebimento real de hoje, se já houver; senão, um exemplo — o teste é do canal e do desenho. */
  const r = (await recebimentosDosLayouts(layouts))[layoutChave];
  const exemplo: Recebimento =
    r?.situacao === "recebido" ? r : { situacao: "recebido", em: agora, usuario: "(teste)", arquivos: 1 };
  const payload = payloadCardRecebido(layout, exemplo, agora);
  return { enviados: await enfileirarWhatsApp(destinoIds, JSON.stringify({ ...payload, caption: `[TESTE] ${payload.caption}` }), CATEGORIA_CARD_LAYOUT) };
}
