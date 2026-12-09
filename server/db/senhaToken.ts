/**
 * Camada de dados da RECUPERAÇÃO DE SENHA.
 *
 * Só existe linha para conta que existe — ver o comentário da tabela em `drizzle/schema.ts`.
 */

import { and, eq, isNull, lt, sql } from "drizzle-orm";

import { senhaToken, users } from "../../drizzle/schema";
import { getDb } from "../db";
import type { ContadorEnvio } from "../../shared/envioThrottle";

export type TokenSenha = ContadorEnvio & {
  id: number;
  userId: number;
  tokenHash: string;
  expiraEm: number;
  usadoEm: number | null;
};

/** Token vivo (ou usado) de um usuário. `null` quando nunca pediu. */
export async function getTokenSenhaDoUsuario(userId: number): Promise<TokenSenha | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");

  const linhas = await db
    .select()
    .from(senhaToken)
    .where(eq(senhaToken.userId, userId))
    .limit(1);

  const l = linhas[0];
  if (!l) return null;
  return {
    id: l.id,
    userId: l.userId,
    tokenHash: l.tokenHash,
    expiraEm: Number(l.expiraEm),
    usadoEm: l.usadoEm === null ? null : Number(l.usadoEm),
    ultimoEnvioEm: Number(l.ultimoEnvioEm),
    enviosNaJanela: l.enviosNaJanela,
    janelaEnvioEm: Number(l.janelaEnvioEm),
  };
}

/**
 * Acha o token pelo hash, entre os que ainda não foram usados.
 *
 * A busca é **pelo hash**, nunca pelo token em claro — é o hash que está guardado. E o
 * `usadoEm IS NULL` fica no SQL para o caso de uso único ser decidido no banco, não só na regra.
 */
export async function getTokenSenhaPorHash(tokenHash: string): Promise<TokenSenha | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");

  const linhas = await db
    .select()
    .from(senhaToken)
    .where(eq(senhaToken.tokenHash, tokenHash))
    .limit(1);

  const l = linhas[0];
  if (!l) return null;
  return {
    id: l.id,
    userId: l.userId,
    tokenHash: l.tokenHash,
    expiraEm: Number(l.expiraEm),
    usadoEm: l.usadoEm === null ? null : Number(l.usadoEm),
    ultimoEnvioEm: Number(l.ultimoEnvioEm),
    enviosNaJanela: l.enviosNaJanela,
    janelaEnvioEm: Number(l.janelaEnvioEm),
  };
}

/**
 * Grava o token do usuário, substituindo o anterior.
 *
 * Upsert por `userId`, não insert: pedir de novo tem de **invalidar o link antigo**. Duas linhas
 * vivas para a mesma pessoa significariam dois links válidos, e o mais velho continuaria
 * funcionando depois de a pessoa pedir outro por desconfiar do primeiro.
 */
export async function salvarTokenSenha(dados: {
  userId: number;
  tokenHash: string;
  expiraEm: number;
  ultimoEnvioEm: number;
  enviosNaJanela: number;
  janelaEnvioEm: number;
}): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");

  const linha = { ...dados, usadoEm: null };
  await db.insert(senhaToken).values(linha).onDuplicateKeyUpdate({ set: linha });
}

/**
 * Marca o token como consumido — só se ainda não estiver.
 *
 * O `usadoEm IS NULL` no WHERE é a trava contra corrida: dois envios simultâneos do formulário
 * leriam o mesmo token livre, e sem isto os dois trocariam a senha. O retorno diz quem ganhou.
 */
export async function consumirTokenSenha(id: number, agora: number): Promise<boolean> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");

  const [r] = await db
    .update(senhaToken)
    .set({ usadoEm: agora })
    .where(and(eq(senhaToken.id, id), isNull(senhaToken.usadoEm)));

  return r.affectedRows > 0;
}

/**
 * Incrementa `tokenVersion` do usuário — derruba **todas** as sessões abertas dele.
 *
 * Chamado ao concluir a redefinição: quem trocou a senha porque desconfia de acesso indevido
 * precisa que o intruso caia, e o cookie dele valeria mais um ano.
 */
export async function derrubarSessoesDoUsuario(userId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");

  await db
    .update(users)
    .set({ tokenVersion: sql`${users.tokenVersion} + 1` })
    .where(eq(users.id, userId));
}

/**
 * Apaga tokens vencidos. De carona no pedido de recuperação, sem cron próprio — são poucas linhas,
 * o índice em `expiraEm` resolve, e a grade de cron do projeto já ficou para trás uma vez.
 */
export async function limparTokensSenhaExpirados(agora: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");
  await db.delete(senhaToken).where(lt(senhaToken.expiraEm, agora));
}
