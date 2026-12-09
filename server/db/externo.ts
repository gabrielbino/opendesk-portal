/**
 * Camada de dados do PORTAL DO CLIENTE — contas, vínculos com lojas, pendência do primeiro acesso
 * e token do "esqueci a senha". Tabelas `externo_*`, fora de `sys_usuarios` (ver o comentário em
 * `drizzle/schema.ts` e docs/portal-externo.md).
 *
 * Compare-and-set com `const [r] = await …; r.affectedRows`: no mysql2 a contagem mora no primeiro
 * elemento do resultado (ver a trava em `server/bancoConvencoes.test.ts`).
 */

import { and, desc, eq, inArray, isNull, like, lt, notInArray, or, sql } from "drizzle-orm";

import {
  externoConta,
  externoPagador,
  externoPendencia,
  externoSenhaToken,
  externoVinculo,
  type ExternoContaRow,
  type ExternoPagadorRow,
  type ExternoVinculoRow,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { normalizarEmail, type PendenciaParaDecisao } from "../../shared/cadastroVerificacao";
import type { ContadorEnvio } from "../../shared/envioThrottle";
import {
  CONCLUIR_CONTA_MIN,
  type DecisaoVinculo,
  type MotivoSuspensao,
} from "../../shared/portalCliente";
import { somaSql } from "./sqlAgregados";

async function conn() {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");
  return db;
}

// ─── Conta ───────────────────────────────────────────────────────────────────

export type Conta = ExternoContaRow;

export async function getContaPorEmail(email: string): Promise<Conta | null> {
  const db = await conn();
  const [l] = await db
    .select()
    .from(externoConta)
    .where(eq(externoConta.email, normalizarEmail(email)))
    .limit(1);
  return l ?? null;
}

export async function getContaPorId(id: number): Promise<Conta | null> {
  const db = await conn();
  const [l] = await db.select().from(externoConta).where(eq(externoConta.id, id)).limit(1);
  return l ?? null;
}

export async function criarConta(dados: {
  email: string;
  nome: string;
  passwordHash: string;
  /** Campanha que trouxe a conta, já validada (`origemDaCampanha`). Só a criação grava. */
  origem: string | null;
}): Promise<Conta> {
  const db = await conn();
  await db.insert(externoConta).values({
    email: normalizarEmail(dados.email),
    nome: dados.nome.trim(),
    passwordHash: dados.passwordHash,
    origem: dados.origem,
  });
  const conta = await getContaPorEmail(dados.email);
  if (!conta) throw new Error("Conta criada e não encontrada em seguida.");
  return conta;
}

/**
 * Troca a senha e **derruba as sessões** da conta, no mesmo UPDATE: nunca existe um instante em
 * que a senha nova vale e o cookie antigo também.
 */
export async function trocarSenhaConta(id: number, passwordHash: string): Promise<void> {
  const db = await conn();
  await db
    .update(externoConta)
    .set({ passwordHash, versaoSessao: sql`${externoConta.versaoSessao} + 1` })
    .where(eq(externoConta.id, id));
}

export async function registrarAcessoConta(id: number): Promise<void> {
  const db = await conn();
  await db.update(externoConta).set({ ultimoAcessoEm: new Date() }).where(eq(externoConta.id, id));
}

/** Desabilita e derruba as sessões abertas (decisão de out/2026: desabilitar tem de valer já). */
export async function desabilitarConta(id: number, porId: number): Promise<boolean> {
  const db = await conn();
  const [r] = await db
    .update(externoConta)
    .set({
      ativo: false,
      desabilitadoEm: new Date(),
      desabilitadoPorId: porId,
      versaoSessao: sql`${externoConta.versaoSessao} + 1`,
    })
    .where(eq(externoConta.id, id));
  return r.affectedRows > 0;
}

export async function reabilitarConta(id: number): Promise<boolean> {
  const db = await conn();
  const [r] = await db
    .update(externoConta)
    .set({ ativo: true, desabilitadoEm: null, desabilitadoPorId: null })
    .where(eq(externoConta.id, id));
  return r.affectedRows > 0;
}

// ─── Acesso conta ↔ cliente pagador ──────────────────────────────────────────

export type Pagador = ExternoPagadorRow;

export async function listarPagadores(contaId: number): Promise<Pagador[]> {
  const db = await conn();
  return db
    .select()
    .from(externoPagador)
    .where(eq(externoPagador.contaId, contaId))
    .orderBy(externoPagador.fantasia, externoPagador.razaoSocial);
}

export async function getPagadorPorId(id: number): Promise<Pagador | null> {
  const db = await conn();
  const [l] = await db.select().from(externoPagador).where(eq(externoPagador.id, id)).limit(1);
  return l ?? null;
}

/**
 * Liga o pagador à conta (ou religa um suspenso). Upsert pela UNIQUE (conta, pagador): refazer o
 * primeiro acesso de um pagador suspenso não cria uma segunda linha, só o reativa com o e-mail novo.
 */
export async function ligarPagador(dados: {
  contaId: number;
  codPagador: number;
  cnpj: string;
  razaoSocial: string;
  fantasia: string;
  emailCadastro: string;
  agora: number;
}): Promise<Pagador> {
  const db = await conn();
  const linha = {
    contaId: dados.contaId,
    codPagador: dados.codPagador,
    cnpj: dados.cnpj,
    razaoSocial: dados.razaoSocial,
    fantasia: dados.fantasia,
    emailCadastro: normalizarEmail(dados.emailCadastro),
    situacao: "ativo" as const,
    motivoSuspensao: null,
    verificadoEm: dados.agora,
    suspensoEm: null,
  };
  await db.insert(externoPagador).values(linha).onDuplicateKeyUpdate({ set: linha });
  const [l] = await db
    .select()
    .from(externoPagador)
    .where(and(eq(externoPagador.contaId, dados.contaId), eq(externoPagador.codPagador, dados.codPagador)))
    .limit(1);
  if (!l) throw new Error("Pagador ligado e não encontrado em seguida.");
  return l;
}

/**
 * Grava o resultado de uma revalidação contra o ERP. Com cadastro em mãos, renova também os nomes
 * (a foto do ERP); sem cadastro (sumiu da view), mantém os nomes que havia.
 */
export async function gravarRevalidacaoPagador(
  pagadorId: number,
  decisao: DecisaoVinculo,
  cadastro: { razaoSocial: string; fantasia: string } | null,
  agora: number,
): Promise<void> {
  const db = await conn();
  const nomes = cadastro ? { razaoSocial: cadastro.razaoSocial, fantasia: cadastro.fantasia } : {};
  if (decisao.situacao === "ativo") {
    await db
      .update(externoPagador)
      .set({ ...nomes, situacao: "ativo", motivoSuspensao: null, suspensoEm: null, verificadoEm: agora })
      .where(eq(externoPagador.id, pagadorId));
    return;
  }
  await db
    .update(externoPagador)
    .set({
      ...nomes,
      situacao: "suspenso",
      motivoSuspensao: decisao.motivo satisfies MotivoSuspensao,
      /* Mantém a data da PRIMEIRA suspensão — revalidar de novo não a empurra para frente. */
      suspensoEm: sql`COALESCE(${externoPagador.suspensoEm}, ${agora})`,
      verificadoEm: agora,
    })
    .where(eq(externoPagador.id, pagadorId));
}

// ─── Lojas do pagador (espelho do ERP) ───────────────────────────────────────

export type Vinculo = ExternoVinculoRow;

/** Lote do upsert: o maior grupo tem 1.220 lojas, e um INSERT só com todas passaria do razoável. */
const LOTE_ESPELHO = 500;

/**
 * Deixa as lojas do pagador na conta IGUAIS às que ele paga no ERP agora: as que vieram entram (ou
 * têm os nomes renovados), as que saíram do grupo saem. Em lote — nunca uma consulta por loja.
 *
 * O upsert é pela UNIQUE (conta, CNPJ): loja que trocou de pagador entre dois pagadores da MESMA
 * conta muda de dono aqui, sem duplicar.
 */
export async function espelharLojasDoPagador(
  contaId: number,
  pagadorId: number,
  lojas: { cnpj: string; codCliente: number | null; razaoSocial: string; fantasia: string }[],
): Promise<void> {
  const db = await conn();
  await db.transaction(async (tx) => {
    for (let i = 0; i < lojas.length; i += LOTE_ESPELHO) {
      const linhas = lojas.slice(i, i + LOTE_ESPELHO).map((l) => ({
        contaId,
        pagadorId,
        cnpj: l.cnpj,
        codCliente: l.codCliente,
        razaoSocial: l.razaoSocial,
        fantasia: l.fantasia,
      }));
      await tx
        .insert(externoVinculo)
        .values(linhas)
        .onDuplicateKeyUpdate({
          set: {
            pagadorId: sql`VALUES(${externoVinculo.pagadorId})`,
            codCliente: sql`VALUES(${externoVinculo.codCliente})`,
            razaoSocial: sql`VALUES(${externoVinculo.razaoSocial})`,
            fantasia: sql`VALUES(${externoVinculo.fantasia})`,
          },
        });
    }
    const cnpjs = lojas.map((l) => l.cnpj);
    await tx
      .delete(externoVinculo)
      .where(
        and(
          eq(externoVinculo.pagadorId, pagadorId),
          cnpjs.length > 0 ? notInArray(externoVinculo.cnpj, cnpjs) : undefined,
        ),
      );
  });
}

/** As lojas da conta, de todos os pagadores. */
export async function listarLojas(contaId: number): Promise<Vinculo[]> {
  const db = await conn();
  return db
    .select()
    .from(externoVinculo)
    .where(eq(externoVinculo.contaId, contaId))
    .orderBy(externoVinculo.fantasia, externoVinculo.razaoSocial, externoVinculo.cnpj);
}

export async function getLojaDaConta(contaId: number, cnpj: string): Promise<Vinculo | null> {
  const db = await conn();
  const [l] = await db
    .select()
    .from(externoVinculo)
    .where(and(eq(externoVinculo.contaId, contaId), eq(externoVinculo.cnpj, cnpj)))
    .limit(1);
  return l ?? null;
}

// ─── Pendência do primeiro acesso ────────────────────────────────────────────

export type Pendencia = PendenciaParaDecisao & {
  id: number;
  cnpj: string;
  email: string;
  codCliente: number | null;
  razaoSocial: string;
  fantasia: string;
  codigoHash: string;
  verificadaEm: number | null;
};

export async function getPendencia(cnpj: string): Promise<Pendencia | null> {
  const db = await conn();
  const [l] = await db
    .select()
    .from(externoPendencia)
    .where(eq(externoPendencia.cnpj, cnpj))
    .limit(1);
  if (!l) return null;
  return {
    id: l.id,
    cnpj: l.cnpj,
    email: l.email,
    codCliente: l.codCliente,
    razaoSocial: l.razaoSocial,
    fantasia: l.fantasia,
    codigoHash: l.codigoHash,
    expiraEm: Number(l.expiraEm),
    tentativas: l.tentativas,
    verificadaEm: l.verificadaEm === null ? null : Number(l.verificadaEm),
    ultimoEnvioEm: Number(l.ultimoEnvioEm),
    enviosNaJanela: l.enviosNaJanela,
    janelaEnvioEm: Number(l.janelaEnvioEm),
  };
}

/**
 * Grava (ou substitui) a pendência do CNPJ. Código novo zera as tentativas e a conferência — elas
 * pertencem ao código que saiu, não à loja.
 */
export async function salvarPendencia(dados: {
  cnpj: string;
  email: string;
  codCliente: number | null;
  razaoSocial: string;
  fantasia: string;
  codigoHash: string;
  expiraEm: number;
  ultimoEnvioEm: number;
  enviosNaJanela: number;
  janelaEnvioEm: number;
}): Promise<void> {
  const db = await conn();
  const linha = {
    ...dados,
    email: normalizarEmail(dados.email),
    tentativas: 0,
    verificadaEm: null,
  };
  await db.insert(externoPendencia).values(linha).onDuplicateKeyUpdate({ set: linha });
}

/** Conta mais uma tentativa errada (compare-and-set — ver `registrarTentativa` do cadastro). */
export async function registrarTentativaPendencia(id: number, tentativasLidas: number): Promise<boolean> {
  const db = await conn();
  const [r] = await db
    .update(externoPendencia)
    .set({ tentativas: tentativasLidas + 1 })
    .where(and(eq(externoPendencia.id, id), eq(externoPendencia.tentativas, tentativasLidas)));
  return r.affectedRows > 0;
}

export async function marcarPendenciaVerificada(id: number, agora: number): Promise<void> {
  const db = await conn();
  await db.update(externoPendencia).set({ verificadaEm: agora }).where(eq(externoPendencia.id, id));
}

export async function removerPendencia(id: number): Promise<void> {
  const db = await conn();
  await db.delete(externoPendencia).where(eq(externoPendencia.id, id));
}

/**
 * Apaga pendências que não servem mais, de carona no pedido de código (sem cron — mesma escolha do
 * cadastro interno). Uma pendência já CONFERIDA vive até o fim da janela de criar a conta, mesmo
 * com o código vencido: apagá-la ali tiraria a conta de quem só estava escolhendo a senha.
 */
export async function limparPendenciasExpiradas(agora: number): Promise<void> {
  const db = await conn();
  const limiteConclusao = agora - CONCLUIR_CONTA_MIN * 60_000;
  await db
    .delete(externoPendencia)
    .where(
      and(
        lt(externoPendencia.expiraEm, agora),
        or(isNull(externoPendencia.verificadaEm), lt(externoPendencia.verificadaEm, limiteConclusao)),
      ),
    );
}

// ─── Token do "esqueci a senha" ──────────────────────────────────────────────

export type TokenSenhaCliente = ContadorEnvio & {
  id: number;
  contaId: number;
  tokenHash: string;
  expiraEm: number;
  usadoEm: number | null;
};

function lerToken(l: typeof externoSenhaToken.$inferSelect): TokenSenhaCliente {
  return {
    id: l.id,
    contaId: l.contaId,
    tokenHash: l.tokenHash,
    expiraEm: Number(l.expiraEm),
    usadoEm: l.usadoEm === null ? null : Number(l.usadoEm),
    ultimoEnvioEm: Number(l.ultimoEnvioEm),
    enviosNaJanela: l.enviosNaJanela,
    janelaEnvioEm: Number(l.janelaEnvioEm),
  };
}

export async function getTokenDaConta(contaId: number): Promise<TokenSenhaCliente | null> {
  const db = await conn();
  const [l] = await db
    .select()
    .from(externoSenhaToken)
    .where(eq(externoSenhaToken.contaId, contaId))
    .limit(1);
  return l ? lerToken(l) : null;
}

export async function getTokenPorHash(tokenHash: string): Promise<TokenSenhaCliente | null> {
  const db = await conn();
  const [l] = await db
    .select()
    .from(externoSenhaToken)
    .where(eq(externoSenhaToken.tokenHash, tokenHash))
    .limit(1);
  return l ? lerToken(l) : null;
}

/** Upsert por conta: pedir de novo invalida o link anterior. */
export async function salvarTokenDaConta(dados: {
  contaId: number;
  tokenHash: string;
  expiraEm: number;
  ultimoEnvioEm: number;
  enviosNaJanela: number;
  janelaEnvioEm: number;
}): Promise<void> {
  const db = await conn();
  const linha = { ...dados, usadoEm: null };
  await db.insert(externoSenhaToken).values(linha).onDuplicateKeyUpdate({ set: linha });
}

/** Consome o token só se ainda estiver livre — a trava contra dois envios simultâneos. */
export async function consumirTokenDaConta(id: number, agora: number): Promise<boolean> {
  const db = await conn();
  const [r] = await db
    .update(externoSenhaToken)
    .set({ usadoEm: agora })
    .where(and(eq(externoSenhaToken.id, id), isNull(externoSenhaToken.usadoEm)));
  return r.affectedRows > 0;
}

export async function limparTokensExpirados(agora: number): Promise<void> {
  const db = await conn();
  await db.delete(externoSenhaToken).where(lt(externoSenhaToken.expiraEm, agora));
}

// ─── Administração (tela de Contas de clientes) ──────────────────────────────

export type SituacaoContaFiltro = "todas" | "ativas" | "desabilitadas";

export type ContaParaAdmin = {
  id: number;
  email: string;
  nome: string;
  ativo: boolean;
  criadoEm: Date;
  ultimoAcessoEm: Date | null;
  desabilitadoEm: Date | null;
  /** Campanha que trouxe a conta (`nf` = folheto da nota fiscal); `null` = sem campanha. */
  origem: string | null;
  pagadores: {
    cnpj: string;
    razaoSocial: string;
    fantasia: string;
    situacao: "ativo" | "suspenso";
    motivoSuspensao: string | null;
    /** Quantas lojas ele paga (o espelho do ERP da última revalidação). */
    lojas: number;
  }[];
};

/**
 * Lista paginada com os pagadores de cada conta e quantas lojas cada um paga. Três consultas (a
 * página, os pagadores dela e a contagem de lojas), nunca uma por conta. A busca alcança e-mail,
 * nome e o CNPJ/razão social/fantasia do pagador **e das lojas** — quem administra procura pelo que
 * tem na mão, e na maioria das vezes é o nome de uma farmácia.
 */
export async function listarContasParaAdmin(filtro: {
  busca: string;
  situacao: SituacaoContaFiltro;
  pagina: number;
  porPagina: number;
}): Promise<{ itens: ContaParaAdmin[]; total: number }> {
  const db = await conn();
  const condicoes = [];
  if (filtro.situacao === "ativas") condicoes.push(eq(externoConta.ativo, true));
  if (filtro.situacao === "desabilitadas") condicoes.push(eq(externoConta.ativo, false));

  const termo = filtro.busca.trim();
  if (termo) {
    const padrao = `%${termo.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const digitos = termo.replace(/\D/g, "");
    const contasDaLoja = db
      .select({ id: externoVinculo.contaId })
      .from(externoVinculo)
      .where(
        or(
          like(externoVinculo.razaoSocial, padrao),
          like(externoVinculo.fantasia, padrao),
          digitos.length >= 3 ? like(externoVinculo.cnpj, `%${digitos}%`) : undefined,
        ),
      );
    /* O pagador suspenso pode não ter lojas espelhadas — a busca o alcança pela própria linha. */
    const contasDoPagador = db
      .select({ id: externoPagador.contaId })
      .from(externoPagador)
      .where(
        or(
          like(externoPagador.razaoSocial, padrao),
          like(externoPagador.fantasia, padrao),
          digitos.length >= 3 ? like(externoPagador.cnpj, `%${digitos}%`) : undefined,
        ),
      );
    condicoes.push(
      or(
        like(externoConta.email, padrao),
        like(externoConta.nome, padrao),
        inArray(externoConta.id, contasDaLoja),
        inArray(externoConta.id, contasDoPagador),
      ),
    );
  }

  const onde = condicoes.length > 0 ? and(...condicoes) : undefined;

  const [{ total }] = await db.select({ total: somaSql(sql`COUNT(*)`) }).from(externoConta).where(onde);

  const contas = await db
    .select()
    .from(externoConta)
    .where(onde)
    .orderBy(desc(externoConta.criadoEm), desc(externoConta.id))
    .limit(filtro.porPagina)
    .offset((filtro.pagina - 1) * filtro.porPagina);

  const ids = contas.map((c) => c.id);
  const pagadores = ids.length
    ? await db
        .select()
        .from(externoPagador)
        .where(inArray(externoPagador.contaId, ids))
        .orderBy(externoPagador.fantasia, externoPagador.razaoSocial)
    : [];
  const contagens = pagadores.length
    ? await db
        .select({ pagadorId: externoVinculo.pagadorId, lojas: somaSql(sql`COUNT(*)`) })
        .from(externoVinculo)
        .where(inArray(externoVinculo.pagadorId, pagadores.map((p) => p.id)))
        .groupBy(externoVinculo.pagadorId)
    : [];
  const lojasPorPagador = new Map(contagens.map((c) => [c.pagadorId, c.lojas]));

  return {
    total,
    itens: contas.map((c) => ({
      id: c.id,
      email: c.email,
      nome: c.nome,
      ativo: c.ativo,
      criadoEm: c.criadoEm,
      ultimoAcessoEm: c.ultimoAcessoEm,
      desabilitadoEm: c.desabilitadoEm,
      origem: c.origem,
      pagadores: pagadores
        .filter((p) => p.contaId === c.id)
        .map((p) => ({
          cnpj: p.cnpj,
          razaoSocial: p.razaoSocial,
          fantasia: p.fantasia,
          situacao: p.situacao,
          motivoSuspensao: p.motivoSuspensao,
          lojas: lojasPorPagador.get(p.id) ?? 0,
        })),
    })),
  };
}
