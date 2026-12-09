/**
 * Camada de dados do CADASTRO PENDENTE de verificação (set/2026).
 *
 * Guarda o que foi preenchido no formulário entre "pedi o código" e "digitei o código". Só depois
 * da confirmação isso vira usuário — ver o comentário da tabela em `drizzle/schema.ts`.
 */

import { and, eq, lt } from "drizzle-orm";

import { cadastroPendente } from "../../drizzle/schema";
import { getDb } from "../db";
import type { PendenciaParaDecisao } from "../../shared/cadastroVerificacao";
import { normalizarEmail } from "../../shared/cadastroVerificacao";

export type Pendencia = PendenciaParaDecisao & {
  id: number;
  email: string;
  name: string;
  passwordHash: string;
  departmentId: number | null;
  codigoHash: string;
};

/** Busca a pendência de um e-mail. `null` quando não há. */
export async function getCadastroPendente(email: string): Promise<Pendencia | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");

  const linhas = await db
    .select()
    .from(cadastroPendente)
    .where(eq(cadastroPendente.email, normalizarEmail(email)))
    .limit(1);

  const l = linhas[0];
  if (!l) return null;
  return {
    id: l.id,
    email: l.email,
    name: l.name,
    passwordHash: l.passwordHash,
    departmentId: l.departmentId,
    codigoHash: l.codigoHash,
    expiraEm: Number(l.expiraEm),
    tentativas: l.tentativas,
    ultimoEnvioEm: Number(l.ultimoEnvioEm),
    enviosNaJanela: l.enviosNaJanela,
    janelaEnvioEm: Number(l.janelaEnvioEm),
  };
}

/**
 * Grava a pendência do e-mail, substituindo a anterior se houver.
 *
 * É **upsert por e-mail**, não insert: pedir o código de novo tem de reaproveitar a mesma linha,
 * senão a UNIQUE estouraria e o operador veria um erro de banco por ter clicado duas vezes. E o
 * `tentativas` volta a zero junto com o código novo — as tentativas pertencem ao código que
 * queimou, não ao e-mail.
 */
export async function salvarCadastroPendente(dados: {
  email: string;
  name: string;
  passwordHash: string;
  departmentId?: number | null;
  codigoHash: string;
  expiraEm: number;
  ultimoEnvioEm: number;
  enviosNaJanela: number;
  janelaEnvioEm: number;
}): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");

  const linha = {
    email: normalizarEmail(dados.email),
    name: dados.name,
    passwordHash: dados.passwordHash,
    departmentId: dados.departmentId ?? null,
    codigoHash: dados.codigoHash,
    expiraEm: dados.expiraEm,
    tentativas: 0,
    ultimoEnvioEm: dados.ultimoEnvioEm,
    enviosNaJanela: dados.enviosNaJanela,
    janelaEnvioEm: dados.janelaEnvioEm,
  };

  await db.insert(cadastroPendente).values(linha).onDuplicateKeyUpdate({ set: linha });
}

/**
 * Conta mais uma tentativa errada.
 *
 * O `WHERE` repete o `tentativas` lido (compare-and-set). Sem isso, dois pedidos simultâneos
 * com o mesmo chute leriam `1` e gravariam `2` os dois — e o terceiro chute ainda estaria
 * disponível. O retorno diz se a contagem pegou.
 */
export async function registrarTentativa(id: number, tentativasLidas: number): Promise<boolean> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");

  const [r] = await db
    .update(cadastroPendente)
    .set({ tentativas: tentativasLidas + 1 })
    .where(and(eq(cadastroPendente.id, id), eq(cadastroPendente.tentativas, tentativasLidas)));

  return r.affectedRows > 0;
}

/** Remove a pendência (após confirmar, ou ao desistir). */
export async function removerCadastroPendente(id: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");
  await db.delete(cadastroPendente).where(eq(cadastroPendente.id, id));
}

/**
 * Apaga pendências vencidas.
 *
 * Chamado de carona em cada pedido de código, **sem cron próprio**: são poucas linhas, o índice em
 * `expiraEm` resolve, e a grade de cron deste projeto já ficou para trás uma vez (ver CLAUDE.md,
 * cron da retenção do precificador). Um job a menos para alguém esquecer de agendar.
 */
export async function limparCadastrosExpirados(agora: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");
  await db.delete(cadastroPendente).where(lt(cadastroPendente.expiraEm, agora));
}
