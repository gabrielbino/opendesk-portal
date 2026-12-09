import { and, desc, eq, gt, gte, inArray, lt, sql } from "drizzle-orm";

import { estaAtivoAgora, normalizarAgenda } from "@shared/agenda";
import { diaSP, inicioDoDia, type DiaIso } from "@shared/datas";
import { agruparPedidos } from "@shared/pedidosCortados";
import {
  RETENCAO_AVISOS_DIAS,
  TIPOS_CORTE,
  avisosDaRegra,
  mensagemWhatsApp,
  politicasDosMonitores,
  semRepetidos,
  type AvisoPedido,
  type ConfigMonitor,
  type TipoCorte,
} from "@shared/pedidosCortadosMonitor";
import { comercialCorteAviso, comercialCorteAvisoVisto, comercialCorteMonitor } from "../drizzle/schema";
import { enfileirarWhatsApp } from "./contatosStore";
import { getDb } from "./db";
import { somaSql } from "./db/sqlAgregados";
import { fetchPedidosCortadosPorPolitica } from "./erpQueries";

/**
 * Comercial → Pedidos Cortados → **monitoramento por política** (o "cérebro" no servidor).
 *
 * A cada verificação (job a cada 5 min), os monitoramentos dentro da janela fazem UMA chamada à API
 * com a união das políticas deles; cada um filtra o que é seu pela regra pura, registra os pedidos
 * que ainda não tinha visto e avisa só esses — em tela (para quem foi escolhido) e numa mensagem
 * única de WhatsApp. Ver docs/pedidos-cortados-handoff.md.
 *
 * **Linha de base**: ao criar o monitoramento, mudar as políticas ou o tipo de corte, ou religá-lo,
 * os cortes de HOJE que já existiam são registrados sem aviso — "avisa a partir de agora", e não uma
 * rajada com o dia inteiro. Ela roda fora da janela também: monitoramento salvo às 7h com janela
 * das 8h avisa às 8h o que for cortado entre 7h e 8h, mas não o que já estava lá às 7h.
 */

async function db() {
  const conn = await getDb();
  if (!conn) throw new Error("Banco de dados indisponível.");
  return conn;
}

type Conexao = Awaited<ReturnType<typeof db>>;

export interface Monitor extends ConfigMonitor {
  id: number;
  ativo: boolean;
  basePendente: boolean;
}

const numeros = (v: unknown): number[] =>
  Array.isArray(v) ? Array.from(new Set(v.filter((n): n is number => Number.isInteger(n) && n > 0))) : [];
const textos = (v: unknown): string[] =>
  Array.isArray(v) ? Array.from(new Set(v.filter((s): s is string => typeof s === "string" && s.trim() !== "").map((s) => s.trim()))) : [];

function paraMonitor(r: typeof comercialCorteMonitor.$inferSelect): Monitor {
  const agenda = normalizarAgenda(r);
  return {
    id: r.id,
    nome: r.nome,
    ativo: r.ativo,
    basePendente: r.basePendente,
    politicaIds: numeros(r.politicaIds),
    tipos: textos(r.tipos).filter((t): t is TipoCorte => (TIPOS_CORTE as readonly string[]).includes(t)),
    ...agenda,
    destinatarioIds: numeros(r.destinatarioIds),
    destinoIds: numeros(r.destinoIds),
  };
}

/* O alerta em tela é consultado a cada 30s por TODO usuário logado; quase todos não são
   destinatários de nada, e para eles a resposta sai daqui sem tocar na tabela de avisos. */
let cacheAtivos: { at: number; lista: Monitor[] } | null = null;
const CACHE_ATIVOS_MS = 15_000;

async function monitoresAtivos(conn: Conexao): Promise<Monitor[]> {
  const agora = Date.now();
  if (cacheAtivos && agora - cacheAtivos.at < CACHE_ATIVOS_MS) return cacheAtivos.lista;
  const rows = await conn.select().from(comercialCorteMonitor).where(eq(comercialCorteMonitor.ativo, true));
  cacheAtivos = { at: agora, lista: rows.map(paraMonitor) };
  return cacheAtivos.lista;
}

/* ─────────────────────────────────────── Configuração ─────────────────────────────────────── */

/** Todos os monitoramentos, com quantos pedidos cada um já avisou hoje. */
export async function listarMonitores(agora = new Date()) {
  const conn = await db();
  const rows = await conn.select().from(comercialCorteMonitor).orderBy(comercialCorteMonitor.nome);
  const contagens = await conn
    .select({ monitorId: comercialCorteAviso.monitorId, n: somaSql(sql`COUNT(*)`) })
    .from(comercialCorteAviso)
    .where(and(eq(comercialCorteAviso.silencioso, false), gte(comercialCorteAviso.detectadoEm, new Date(inicioDoDia(agora)))))
    .groupBy(comercialCorteAviso.monitorId);
  const porMonitor = new Map(contagens.map((c) => [c.monitorId, c.n]));
  return rows.map((r) => ({ ...paraMonitor(r), avisosHoje: porMonitor.get(r.id) ?? 0 }));
}

/** A regra (o QUE se olha) mudou? Mudar só o nome, a janela ou quem recebe não refaz a linha de base. */
function regraMudou(antes: Monitor, depois: ConfigMonitor): boolean {
  const chave = (xs: readonly (string | number)[]) => xs.map(String).sort().join(",");
  return chave(antes.politicaIds) !== chave(depois.politicaIds) || chave(antes.tipos) !== chave(depois.tipos);
}

/** Cria ou altera. Devolve se a linha de base ficou pendente (o chamador a roda em seguida). */
export async function salvarMonitor(input: ConfigMonitor & { id?: number }, userId: number) {
  const conn = await db();
  const agenda = normalizarAgenda(input);
  const valores = {
    nome: input.nome.trim(),
    politicaIds: numeros(input.politicaIds),
    tipos: input.tipos,
    diasSemana: agenda.diasSemana,
    horaInicio: agenda.horaInicio,
    horaFim: agenda.horaFim,
    destinatarioIds: numeros(input.destinatarioIds),
    destinoIds: numeros(input.destinoIds),
  };
  cacheAtivos = null;

  if (input.id == null) {
    const [res] = await conn.insert(comercialCorteMonitor).values({ ...valores, ativo: true, basePendente: true, criadoPorId: userId });
    return { id: res.insertId, basePendente: true };
  }

  const [atual] = await conn.select().from(comercialCorteMonitor).where(eq(comercialCorteMonitor.id, input.id)).limit(1);
  if (!atual) throw new Error("Monitoramento não encontrado.");
  const basePendente = atual.basePendente || regraMudou(paraMonitor(atual), input);
  await conn.update(comercialCorteMonitor).set({ ...valores, basePendente }).where(eq(comercialCorteMonitor.id, input.id));
  return { id: input.id, basePendente };
}

/** Liga/desliga. Religar refaz a linha de base: o que foi cortado enquanto estava desligado não vira rajada. */
export async function definirAtivo(id: number, ativo: boolean) {
  const conn = await db();
  cacheAtivos = null;
  await conn
    .update(comercialCorteMonitor)
    .set(ativo ? { ativo, basePendente: true } : { ativo })
    .where(eq(comercialCorteMonitor.id, id));
  return { basePendente: ativo };
}

export async function excluirMonitor(id: number) {
  const conn = await db();
  cacheAtivos = null;
  await conn.delete(comercialCorteMonitor).where(eq(comercialCorteMonitor.id, id));
}

/* ─────────────────────────────────────── Verificação ─────────────────────────────────────── */

const cortar = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);

/** Registra os avisos que o monitoramento ainda não tinha e devolve SÓ esses. */
async function registrarNovos(conn: Conexao, monitorId: number, avisos: AvisoPedido[], silencioso: boolean, hoje: DiaIso) {
  if (avisos.length === 0) return [];
  const dataDe = (a: AvisoPedido) => a.dataPedido ?? hoje;
  const existentes = await conn
    .select({ chave: comercialCorteAviso.chavePedido, data: comercialCorteAviso.dataPedido })
    .from(comercialCorteAviso)
    .where(and(eq(comercialCorteAviso.monitorId, monitorId), inArray(comercialCorteAviso.chavePedido, avisos.map((a) => a.chave))));
  const ja = new Set(existentes.map((e) => `${e.chave}|${e.data}`));
  const novos = avisos.filter((a) => !ja.has(`${a.chave}|${dataDe(a)}`));
  if (novos.length === 0) return [];
  /* O UNIQUE (monitor, pedido, dia) é a última palavra: se duas verificações se cruzarem (o job e a
     linha de base disparada pelo Salvar), a segunda não duplica nem falha. */
  await conn
    .insert(comercialCorteAviso)
    .values(
      novos.map((a) => ({
        monitorId,
        chavePedido: cortar(a.chave, 120),
        dataPedido: dataDe(a),
        silencioso,
        origem: a.origem,
        cnpj: a.cnpj,
        razaoSocial: cortar(a.razaoSocial, 120),
        codigoPedidoCliente: cortar(a.codigoPedidoCliente, 50),
        estados: cortar(a.estados.join(","), 20),
        politicas: cortar(a.politicas.join(","), 255),
        status: a.status,
        itensCortados: a.itensCortados,
        valorCortado: a.valorCortado.toFixed(2),
        motivo: a.motivo ? cortar(a.motivo, 255) : null,
      })),
    )
    .onDuplicateKeyUpdate({ set: { monitorId: sql`${comercialCorteAviso.monitorId}` } });
  return novos;
}

export interface ResultadoVerificacao {
  monitores: number;
  linhasDeBase: number;
  avisados: number;
  mensagensWhatsApp: number;
  motivo?: string;
}

/**
 * Uma rodada: os monitoramentos ativos dentro da janela (ou com linha de base pendente, que roda a
 * qualquer hora) contra os cortes de HOJE. `apenasId` restringe a um monitoramento — é como o Salvar
 * faz a linha de base na hora, sem esperar o job.
 */
export async function verificarMonitores(agora = new Date(), apenasId?: number): Promise<ResultadoVerificacao> {
  const conn = await db();
  /* Limpeza de carona: o aviso só serve para não repetir (o dia) e para o "hoje" da tela. */
  await conn.delete(comercialCorteAviso).where(lt(comercialCorteAviso.detectadoEm, new Date(agora.getTime() - RETENCAO_AVISOS_DIAS * 86_400_000)));

  cacheAtivos = null;
  const daVez = (await monitoresAtivos(conn)).filter(
    (m) => (apenasId == null || m.id === apenasId) && (m.basePendente || estaAtivoAgora(m, agora)),
  );
  const r: ResultadoVerificacao = { monitores: daVez.length, linhasDeBase: 0, avisados: 0, mensagensWhatsApp: 0 };
  if (daVez.length === 0) return { ...r, motivo: "nenhum monitoramento na janela" };

  const hoje = diaSP(agora.getTime());
  const itens = await fetchPedidosCortadosPorPolitica({ politicaIds: politicasDosMonitores(daVez), dataIni: hoje, dataFim: hoje });
  const pedidos = agruparPedidos(itens);

  for (const m of daVez) {
    const novos = await registrarNovos(conn, m.id, avisosDaRegra(pedidos, m), m.basePendente, hoje);
    if (m.basePendente) {
      await conn.update(comercialCorteMonitor).set({ basePendente: false }).where(eq(comercialCorteMonitor.id, m.id));
      r.linhasDeBase++;
      continue;
    }
    if (novos.length === 0) continue;
    r.avisados += novos.length;
    if (m.destinoIds.length > 0 && (await enfileirarWhatsApp(m.destinoIds, mensagemWhatsApp(m.nome, novos))) > 0) {
      r.mensagensWhatsApp++;
    }
  }
  cacheAtivos = null;
  return r;
}

/* ─────────────────────────────────────── Alerta em tela ─────────────────────────────────────── */

/** Quantos pedidos o cartão em tela lista; o resto vira "e mais N". */
const AVISOS_NO_CARTAO = 8;

export interface AvisoEmTela extends AvisoPedido {
  id: number;
  monitor: string;
  detectadoEm: number;
}

/**
 * Os cortes de hoje que a pessoa ainda não viu, dos monitoramentos em que ela é destinatária. Fechar
 * o alerta marca "visto até aqui" (`marcarVistos`); um corte novo volta a acender.
 */
export async function avisosParaUsuario(userId: number, agora = new Date()): Promise<{ total: number; ultimoId: number; avisos: AvisoEmTela[] }> {
  const vazio = { total: 0, ultimoId: 0, avisos: [] };
  const conn = await db();
  const meus = (await monitoresAtivos(conn)).filter((m) => m.destinatarioIds.includes(userId));
  if (meus.length === 0) return vazio;

  const [visto] = await conn
    .select({ ate: comercialCorteAvisoVisto.vistoAteId })
    .from(comercialCorteAvisoVisto)
    .where(eq(comercialCorteAvisoVisto.userId, userId))
    .limit(1);
  const rows = await conn
    .select()
    .from(comercialCorteAviso)
    .where(
      and(
        inArray(comercialCorteAviso.monitorId, meus.map((m) => m.id)),
        eq(comercialCorteAviso.silencioso, false),
        gt(comercialCorteAviso.id, visto?.ate ?? 0),
        gte(comercialCorteAviso.detectadoEm, new Date(inicioDoDia(agora))),
      ),
    )
    .orderBy(desc(comercialCorteAviso.id))
    .limit(200);
  if (rows.length === 0) return vazio;

  const nomes = new Map(meus.map((m) => [m.id, m.nome]));
  const avisos = semRepetidos(
    rows.map((a) => ({
      id: a.id,
      monitor: nomes.get(a.monitorId) ?? "",
      detectadoEm: a.detectadoEm.getTime(),
      chave: a.chavePedido,
      dataPedido: a.dataPedido as DiaIso,
      origem: a.origem === "CFV" ? ("CFV" as const) : ("ELETRONICO" as const),
      cnpj: a.cnpj,
      razaoSocial: a.razaoSocial,
      codigoPedidoCliente: a.codigoPedidoCliente,
      estados: a.estados ? a.estados.split(",") : [],
      politicas: a.politicas ? a.politicas.split(",") : [],
      status: a.status === "PARCIAL" ? ("PARCIAL" as const) : ("REJEITADO TOTAL" as const),
      itensCortados: a.itensCortados,
      valorCortado: Number(a.valorCortado),
      motivo: a.motivo,
    })),
  );
  return { total: avisos.length, ultimoId: rows[0].id, avisos: avisos.slice(0, AVISOS_NO_CARTAO) };
}

/** "Vi até aqui." Nunca volta para trás (duas abas abertas fechando fora de ordem). */
export async function marcarVistos(userId: number, ateId: number) {
  const conn = await db();
  await conn
    .insert(comercialCorteAvisoVisto)
    .values({ userId, vistoAteId: ateId })
    .onDuplicateKeyUpdate({ set: { vistoAteId: sql`GREATEST(${comercialCorteAvisoVisto.vistoAteId}, ${ateId})` } });
}
