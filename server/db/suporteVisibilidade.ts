/**
 * Guarda de acesso a UM chamado — a ponte entre a regra pura (`shared/suporteVisibilidade.ts`) e
 * o banco.
 *
 * Todo endpoint que recebe um `ticketId` do cliente passa por aqui. Antes, só a listagem aplicava
 * a regra; qualquer busca direta por id a contornava.
 */

import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import { tickets, users } from "../../drizzle/schema";
import { podeVerChamado, type QuemPergunta } from "@shared/suporteVisibilidade";

/**
 * O chamado existe e esta pessoa pode vê-lo? Lança FORBIDDEN quando não.
 *
 * Atenção: chamado inexistente e chamado de outro grupo devolvem a MESMA mensagem. Responder
 * "não existe" para um e "sem permissão" para o outro transformaria o endpoint num detector de
 * quais ids existem — e, com os ids sendo sequenciais, isso é o mapa do volume de chamados da
 * empresa para qualquer funcionário.
 */
export async function exigirAcessoAoChamado(
  quem: QuemPergunta | null | undefined,
  ticketId: number,
): Promise<void> {
  if (!quem) throw new TRPCError({ code: "UNAUTHORIZED" });

  const negar = () =>
    new TRPCError({ code: "FORBIDDEN", message: "Chamado não encontrado ou fora do seu acesso." });

  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });

  /* Uma consulta só: o chamado e o grupo de quem o abriu. O join é LEFT porque o autor pode ter
     sido excluído do portal — e um chamado órfão não deve virar erro de banco. */
  const linhas = await db
    .select({
      createdById: tickets.createdById,
      criadorGroupId: users.groupId,
    })
    .from(tickets)
    .leftJoin(users, eq(users.id, tickets.createdById))
    .where(eq(tickets.id, ticketId))
    .limit(1);

  if (linhas.length === 0) throw negar();
  if (!podeVerChamado(quem, linhas[0])) throw negar();
}
