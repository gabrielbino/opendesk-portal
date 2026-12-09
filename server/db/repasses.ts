/**
 * Banco do submódulo Repasses. Regras de domínio em shared/repasses.ts; ver docs/repasses-handoff.md.
 *
 * Invariantes que este arquivo garante:
 * - a SITUAÇÃO (Vigente · A vencer · Vencido) é calculada na leitura, com o "hoje" de São Paulo;
 * - toda alteração grava HISTÓRICO com a foto anterior, na mesma transação da alteração;
 * - contrato EXCLUÍDO é invisível (fica só o registro + histórico); contrato com exclusão PENDENTE
 *   só aparece para admin e não aceita edição;
 * - `pdfFileKey` só é gravada se veio do upload do repasse (consome `repasses_upload_pendente`).
 */
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, isNull, like, lt, or, type SQL } from "drizzle-orm";

import {
  contratosRepasse,
  contratosRepasseFiliais,
  contratosRepasseLog,
  contratosRepasseTaxas,
  repassesUploadPendente,
} from "../../drizzle/schema";
import { hojeSP } from "@shared/datas";
import {
  situacaoDoContrato,
  soDigitos,
  type AcaoLog,
  type Estado,
  type Grupo,
  type Situacao,
} from "@shared/repasses";
import { getDb } from "../db";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** Leitura dentro ou fora de transação. */
type Conexao = Db | Tx;

export interface Ator {
  id: number | null;
  name: string | null;
}

// ==================================================================
// DTOs
// ==================================================================
export interface TaxaRepasseDTO {
  categoria: string;
  percentual: number;
}

export interface ExclusaoPendenteDTO {
  solicitadaEm: number;
  solicitadaPorId: number | null;
  solicitadaPorNome: string | null;
  motivo: string | null;
}

export interface ContratoRepasseDTO {
  id: number;
  codigo: string | null;
  apelidoInterno: string | null;
  parceiro: string;
  cnpj: string;
  estado: Estado;
  grupo: Grupo;
  /** Derivada da vigência no "hoje" de SP — nunca lida de coluna. */
  situacao: Situacao;
  /** Negativo = vencido há N dias. */
  diasParaVencer: number;
  gatilhoMensal: number;
  vigenciaInicio: string;
  vigenciaFim: string;
  observacoes: string | null;
  pdfFileName: string | null;
  /**
   * Há PDF guardado? A chave do storage NÃO sai do servidor: o arquivo só é servido pela rota
   * `/api/repasses/:id/pdf`, que confere a permissão do módulo (ver server/repassesArquivo.ts).
   */
  temPdf: boolean;
  /** Pedido de exclusão aguardando o admin (só admin chega a ver contrato nesse estado). */
  exclusaoPendente: ExclusaoPendenteDTO | null;
  createdById: number | null;
  createdByName: string | null;
  updatedById: number | null;
  updatedByName: string | null;
  createdAt: number;
  updatedAt: number;
  taxas: TaxaRepasseDTO[];
  filiais: string[];
}

export interface ContratoRepasseFilters {
  estado?: Estado;
  grupo?: Grupo;
  search?: string;
  /** Contratos com exclusão pendente entram? (Só admin — quem decide sobre eles.) */
  incluirPendentes?: boolean;
}

/** Campos que a edição e a renovação gravam (já validados por shared/repasses.ts). */
export interface CamposContrato {
  apelidoInterno: string | null;
  estado: Estado;
  grupo: Grupo;
  gatilhoMensal: number;
  vigenciaInicio: string;
  vigenciaFim: string;
  observacoes: string | null;
  taxas: TaxaRepasseDTO[];
  filiais: string[];
}

/** Criação e renovação trazem também a identidade e o PDF. */
export interface ContratoCompleto extends CamposContrato {
  parceiro: string;
  cnpj: string;
  pdfFileName: string | null;
  pdfFileKey?: string | null;
}

// ==================================================================
// Leitura
// ==================================================================
async function banco(): Promise<Db> {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
  return db;
}

const naoEncontrado = () =>
  new TRPCError({ code: "NOT_FOUND", message: "Contrato não encontrado." });

async function hidratar(
  conn: Conexao,
  rows: (typeof contratosRepasse.$inferSelect)[],
): Promise<ContratoRepasseDTO[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const [taxas, filiais] = await Promise.all([
    conn
      .select()
      .from(contratosRepasseTaxas)
      .where(inArray(contratosRepasseTaxas.contratoId, ids))
      .orderBy(contratosRepasseTaxas.ordem),
    conn
      .select()
      .from(contratosRepasseFiliais)
      .where(inArray(contratosRepasseFiliais.contratoId, ids))
      .orderBy(contratosRepasseFiliais.ordem),
  ]);

  /* A ordem é a que a pessoa digitou (coluna `ordem`), não alfabética. */
  const taxasPor = new Map<number, TaxaRepasseDTO[]>();
  for (const t of taxas) {
    const lista = taxasPor.get(t.contratoId) ?? [];
    lista.push({ categoria: t.categoria, percentual: Number(t.percentual) });
    taxasPor.set(t.contratoId, lista);
  }
  const filiaisPor = new Map<number, string[]>();
  for (const f of filiais) {
    const lista = filiaisPor.get(f.contratoId) ?? [];
    lista.push(f.nome);
    filiaisPor.set(f.contratoId, lista);
  }

  const hoje = hojeSP();
  return rows.map((r) => ({
    id: r.id,
    codigo: r.codigo,
    apelidoInterno: r.apelidoInterno,
    parceiro: r.parceiro,
    cnpj: r.cnpj,
    estado: r.estado,
    grupo: r.grupo,
    ...situacaoDoContrato(r.vigenciaFim, hoje),
    gatilhoMensal: Number(r.gatilhoMensal),
    vigenciaInicio: r.vigenciaInicio,
    vigenciaFim: r.vigenciaFim,
    observacoes: r.observacoes,
    pdfFileName: r.pdfFileName,
    temPdf: Boolean(r.pdfFileKey),
    exclusaoPendente:
      r.exclusaoSolicitadaEm != null
        ? {
            solicitadaEm: r.exclusaoSolicitadaEm,
            solicitadaPorId: r.exclusaoSolicitadaPorId,
            solicitadaPorNome: r.exclusaoSolicitadaPorNome,
            motivo: r.exclusaoMotivo,
          }
        : null,
    createdById: r.createdById,
    createdByName: r.createdByName,
    updatedById: r.updatedById,
    updatedByName: r.updatedByName,
    createdAt: Number(r.createdAt),
    updatedAt: Number(r.updatedAt),
    taxas: taxasPor.get(r.id) ?? [],
    filiais: filiaisPor.get(r.id) ?? [],
  }));
}

export async function listContratosRepasse(
  filtros: ContratoRepasseFilters,
): Promise<ContratoRepasseDTO[]> {
  const db = await banco();
  const condicoes: SQL[] = [isNull(contratosRepasse.excluidoEm)];
  if (!filtros.incluirPendentes) condicoes.push(isNull(contratosRepasse.exclusaoSolicitadaEm));
  if (filtros.estado) condicoes.push(eq(contratosRepasse.estado, filtros.estado));
  if (filtros.grupo) condicoes.push(eq(contratosRepasse.grupo, filtros.grupo));
  const termo = filtros.search?.trim();
  if (termo) {
    const busca = [
      like(contratosRepasse.parceiro, `%${termo}%`),
      like(contratosRepasse.apelidoInterno, `%${termo}%`),
    ];
    if (soDigitos(termo).length >= 2) busca.push(like(contratosRepasse.cnpj, `%${termo}%`));
    condicoes.push(or(...busca)!);
  }
  const rows = await db
    .select()
    .from(contratosRepasse)
    .where(and(...condicoes))
    .orderBy(desc(contratosRepasse.updatedAt));
  return hidratar(db, rows);
}

/** Contrato vivo (não excluído), ou `null`. */
async function lerContrato(conn: Conexao, id: number): Promise<ContratoRepasseDTO | null> {
  const rows = await conn
    .select()
    .from(contratosRepasse)
    .where(and(eq(contratosRepasse.id, id), isNull(contratosRepasse.excluidoEm)))
    .limit(1);
  const [dto] = await hidratar(conn, rows);
  return dto ?? null;
}

export async function getContratoRepasseById(id: number): Promise<ContratoRepasseDTO | null> {
  return lerContrato(await banco(), id);
}

/**
 * Chave e nome do PDF de um contrato vivo — SÓ para o servidor (rota de download e limpeza do
 * storage). Nunca devolva isto ao cliente: a chave é o que protege o arquivo nas rotas genéricas.
 */
export async function getPdfDoContrato(
  id: number,
): Promise<{ pdfFileKey: string; pdfFileName: string | null } | null> {
  const db = await banco();
  const [row] = await db
    .select({ pdfFileKey: contratosRepasse.pdfFileKey, pdfFileName: contratosRepasse.pdfFileName })
    .from(contratosRepasse)
    .where(and(eq(contratosRepasse.id, id), isNull(contratosRepasse.excluidoEm)))
    .limit(1);
  return row?.pdfFileKey ? { pdfFileKey: row.pdfFileKey, pdfFileName: row.pdfFileName } : null;
}

export async function getLogsContrato(contratoId: number) {
  const db = await banco();
  return db
    .select()
    .from(contratosRepasseLog)
    .where(eq(contratosRepasseLog.contratoId, contratoId))
    .orderBy(desc(contratosRepasseLog.createdAt));
}

// ==================================================================
// Escrita — peças internas
// ==================================================================
async function gravarLog(
  tx: Tx,
  entrada: {
    contratoId: number;
    acao: AcaoLog;
    motivo?: string | null;
    dadosAnteriores?: unknown;
    ator: Ator;
  },
) {
  await tx.insert(contratosRepasseLog).values({
    contratoId: entrada.contratoId,
    acao: entrada.acao,
    motivo: entrada.motivo ?? null,
    dadosAnteriores: entrada.dadosAnteriores ?? null,
    userId: entrada.ator.id,
    userName: entrada.ator.name,
    createdAt: Date.now(),
  });
}

async function substituirFilhas(tx: Tx, contratoId: number, dados: CamposContrato) {
  await tx.delete(contratosRepasseTaxas).where(eq(contratosRepasseTaxas.contratoId, contratoId));
  await tx.delete(contratosRepasseFiliais).where(eq(contratosRepasseFiliais.contratoId, contratoId));
  if (dados.taxas.length > 0) {
    await tx.insert(contratosRepasseTaxas).values(
      dados.taxas.map((t, ordem) => ({
        contratoId,
        categoria: t.categoria,
        percentual: String(t.percentual),
        ordem,
      })),
    );
  }
  if (dados.filiais.length > 0) {
    await tx
      .insert(contratosRepasseFiliais)
      .values(dados.filiais.map((nome, ordem) => ({ contratoId, nome, ordem })));
  }
}

const linhasAfetadas = (resultado: unknown) =>
  (resultado as { affectedRows?: number } | undefined)?.affectedRows ?? 0;

/**
 * A chave veio do upload do repasse e ainda não foi usada? Consome o registro. Sem isto, o cliente
 * poderia gravar qualquer chave com a forma certa — inclusive a do PDF de OUTRO contrato.
 */
async function consumirUpload(tx: Tx, pdfFileKey: string) {
  const [resultado] = await tx
    .delete(repassesUploadPendente)
    .where(eq(repassesUploadPendente.pdfFileKey, pdfFileKey));
  if (linhasAfetadas(resultado) !== 1) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "O PDF enviado expirou ou é inválido — envie o arquivo novamente.",
    });
  }
}

const camposDoCabecalho = (dados: CamposContrato) => ({
  apelidoInterno: dados.apelidoInterno,
  estado: dados.estado,
  grupo: dados.grupo,
  gatilhoMensal: String(dados.gatilhoMensal),
  vigenciaInicio: dados.vigenciaInicio,
  vigenciaFim: dados.vigenciaFim,
  observacoes: dados.observacoes,
});

const ehCompleto = (dados: CamposContrato | ContratoCompleto): dados is ContratoCompleto =>
  "parceiro" in dados;

// ==================================================================
// Escrita — operações
// ==================================================================
export async function createContratoRepasse(
  dados: ContratoCompleto,
  ator: Ator,
): Promise<ContratoRepasseDTO> {
  const db = await banco();
  const id = await db.transaction(async (tx) => {
    const agora = Date.now();
    if (dados.pdfFileKey) await consumirUpload(tx, dados.pdfFileKey);
    const [resultado] = await tx.insert(contratosRepasse).values({
      ...camposDoCabecalho(dados),
      parceiro: dados.parceiro,
      cnpj: dados.cnpj,
      pdfFileName: dados.pdfFileKey ? dados.pdfFileName : null,
      pdfFileKey: dados.pdfFileKey ?? null,
      createdById: ator.id,
      createdByName: ator.name,
      updatedById: ator.id,
      updatedByName: ator.name,
      createdAt: agora,
      updatedAt: agora,
    });
    const novoId = (resultado as unknown as { insertId: number }).insertId;
    await substituirFilhas(tx, novoId, dados);
    await gravarLog(tx, { contratoId: novoId, acao: "criacao", ator });
    return novoId;
  });
  const criado = await getContratoRepasseById(id);
  if (!criado) throw new Error("Falha ao recuperar o contrato criado.");
  return criado;
}

/**
 * Edição (só os campos editáveis) ou renovação (tudo, com novo PDF e motivo). Grava o histórico com
 * a foto ANTERIOR na mesma transação.
 *
 * Devolve a chave do PDF que deixou de ser usada, para o chamador tirá-la do storage DEPOIS do
 * commit — apagar arquivo dentro da transação deixaria o contrato apontando para o nada se ela
 * fosse desfeita.
 */
export async function atualizarContratoRepasse(
  id: number,
  dados: CamposContrato | ContratoCompleto,
  ator: Ator,
  log: { acao: "edicao" | "atualizacao"; motivo?: string | null },
): Promise<{ contrato: ContratoRepasseDTO; pdfDescartado: string | null }> {
  const db = await banco();
  const pdfDescartado = await db.transaction(async (tx) => {
    const antes = await lerContrato(tx, id);
    if (!antes) throw naoEncontrado();
    if (antes.exclusaoPendente) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Este contrato tem exclusão pendente — aguarde a decisão do admin.",
      });
    }
    const [linha] = await tx
      .select({ pdfFileKey: contratosRepasse.pdfFileKey })
      .from(contratosRepasse)
      .where(eq(contratosRepasse.id, id));

    const novoPdf =
      ehCompleto(dados) && dados.pdfFileKey && dados.pdfFileKey !== linha.pdfFileKey
        ? { pdfFileKey: dados.pdfFileKey, pdfFileName: dados.pdfFileName }
        : null;
    if (novoPdf) await consumirUpload(tx, novoPdf.pdfFileKey);

    await tx
      .update(contratosRepasse)
      .set({
        ...camposDoCabecalho(dados),
        ...(ehCompleto(dados) ? { parceiro: dados.parceiro, cnpj: dados.cnpj } : {}),
        ...(novoPdf ?? {}),
        updatedById: ator.id,
        updatedByName: ator.name,
        updatedAt: Date.now(),
      })
      .where(eq(contratosRepasse.id, id));
    await substituirFilhas(tx, id, dados);
    await gravarLog(tx, {
      contratoId: id,
      acao: log.acao,
      motivo: log.motivo,
      dadosAnteriores: antes,
      ator,
    });
    return novoPdf ? linha.pdfFileKey : null;
  });
  const contrato = await getContratoRepasseById(id);
  if (!contrato) throw naoEncontrado();
  return { contrato, pdfDescartado };
}

/**
 * Pedido de exclusão de quem não é admin. O contrato sai do painel na hora; nada é apagado até o
 * admin confirmar. A condição no `WHERE` torna o pedido atômico: dois cliques não viram dois pedidos.
 */
export async function solicitarExclusaoContrato(
  id: number,
  ator: Ator,
  motivo: string,
): Promise<ContratoRepasseDTO> {
  const db = await banco();
  return db.transaction(async (tx) => {
    const antes = await lerContrato(tx, id);
    if (!antes) throw naoEncontrado();
    const [resultado] = await tx
      .update(contratosRepasse)
      .set({
        exclusaoSolicitadaEm: Date.now(),
        exclusaoSolicitadaPorId: ator.id,
        exclusaoSolicitadaPorNome: ator.name,
        exclusaoMotivo: motivo,
      })
      .where(and(eq(contratosRepasse.id, id), isNull(contratosRepasse.exclusaoSolicitadaEm)));
    if (linhasAfetadas(resultado) !== 1) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "A exclusão deste contrato já foi pedida.",
      });
    }
    await gravarLog(tx, { contratoId: id, acao: "exclusao_solicitada", motivo, ator });
    return antes;
  });
}

/** O admin recusa o pedido: o contrato volta ao painel. Devolve a foto (com quem pediu). */
export async function recusarExclusaoContrato(
  id: number,
  ator: Ator,
  motivo: string | null,
): Promise<ContratoRepasseDTO> {
  const db = await banco();
  return db.transaction(async (tx) => {
    const antes = await lerContrato(tx, id);
    if (!antes) throw naoEncontrado();
    if (!antes.exclusaoPendente) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Não há pedido de exclusão para este contrato.",
      });
    }
    await tx
      .update(contratosRepasse)
      .set({
        exclusaoSolicitadaEm: null,
        exclusaoSolicitadaPorId: null,
        exclusaoSolicitadaPorNome: null,
        exclusaoMotivo: null,
      })
      .where(eq(contratosRepasse.id, id));
    await gravarLog(tx, { contratoId: id, acao: "exclusao_recusada", motivo, ator });
    return antes;
  });
}

/**
 * Exclusão definitiva (admin). Fica só o REGISTRO do contrato + o histórico, com a foto completa
 * dos dados no log; saem taxas, filiais e o PDF. O cabeçalho fica porque o histórico aponta para
 * ele (FK) — e fica invisível em toda leitura (`excluidoEm`).
 *
 * Devolve a foto anterior e a chave do PDF (para o chamador apagar do storage depois do commit).
 */
export async function excluirContratoDefinitivo(
  id: number,
  ator: Ator,
  motivo: string | null,
): Promise<{ antes: ContratoRepasseDTO; pdfFileKey: string | null }> {
  const db = await banco();
  return db.transaction(async (tx) => {
    const antes = await lerContrato(tx, id);
    if (!antes) throw naoEncontrado();
    const [linha] = await tx
      .select({ pdfFileKey: contratosRepasse.pdfFileKey })
      .from(contratosRepasse)
      .where(eq(contratosRepasse.id, id));

    await tx.delete(contratosRepasseTaxas).where(eq(contratosRepasseTaxas.contratoId, id));
    await tx.delete(contratosRepasseFiliais).where(eq(contratosRepasseFiliais.contratoId, id));
    await tx
      .update(contratosRepasse)
      .set({ excluidoEm: Date.now(), excluidoPorId: ator.id, excluidoPorNome: ator.name, pdfFileKey: null })
      .where(eq(contratosRepasse.id, id));
    await gravarLog(tx, {
      contratoId: id,
      acao: "exclusao",
      motivo: motivo ?? antes.exclusaoPendente?.motivo ?? null,
      dadosAnteriores: antes,
      ator,
    });
    return { antes, pdfFileKey: linha.pdfFileKey };
  });
}

// ==================================================================
// PDFs enviados e ainda não ligados a contrato
// ==================================================================
export async function registrarUploadPendente(pdfFileKey: string, userId: number | null) {
  const db = await banco();
  await db.insert(repassesUploadPendente).values({ pdfFileKey, userId, createdAt: Date.now() });
}

/** Uploads que ninguém ligou a contrato até `antesDe` (cadastro cancelado, aba fechada). */
export async function listarUploadsOrfaos(antesDe: number, limite = 500): Promise<string[]> {
  const db = await banco();
  const rows = await db
    .select({ pdfFileKey: repassesUploadPendente.pdfFileKey })
    .from(repassesUploadPendente)
    .where(lt(repassesUploadPendente.createdAt, antesDe))
    .limit(limite);
  return rows.map((r) => r.pdfFileKey);
}

export async function removerUploadPendente(pdfFileKey: string) {
  const db = await banco();
  await db.delete(repassesUploadPendente).where(eq(repassesUploadPendente.pdfFileKey, pdfFileKey));
}
