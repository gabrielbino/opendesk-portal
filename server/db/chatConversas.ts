/**
 * **Conversas do chat de suporte** — a lista que alimenta o Histórico.
 *
 * Substitui `getUserConversations`, que fazia **N+1**: para cada conversa, três consultas
 * (participantes, não-lidas, última mensagem) e um `Promise<any[]>` no retorno. Com a retenção de 3
 * dias a lista é curta, então não doía — mas o custo crescia com o uso, e o `any` apagava justamente
 * os campos de que a tela depende.
 *
 * Aqui são **quatro consultas, independentes do tamanho da lista**, e o retorno é tipado.
 */

import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { STATUS_VIVOS } from "@shared/chatFila";
import {
  chatConversations,
  chatMessages,
  chatParticipants,
  chatQueue,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { somaSql } from "./sqlAgregados";

export interface ConversaDoUsuario {
  id: number;
  /** Primeiros caracteres da dúvida inicial — é como a pessoa reconhece a conversa na lista. */
  title: string | null;
  status: string;
  createdAt: number;
  lastMessageAt: number | null;
  /* Estado da retenção: a tela monta o rótulo com `rotuloDeRetencao` (shared). */
  fixada: boolean;
  desmarcadaEm: number | null;
  /** Quantas mensagens de OUTROS chegaram depois da minha última leitura. */
  naoLidas: number;
  /** Quem mais participou (sem mim) — em atendimento, o outro lado do balcão. */
  outros: string[];
}

/**
 * As conversas em que o usuário participa, da mais recente para a mais antiga.
 *
 * ⚠️ Escopada pelo próprio usuário (não recebe id de fora): é o que a torna segura sem depender da
 * guarda de conversa — ninguém lista o histórico alheio porque não há como pedir o de outro.
 */
export async function listarConversasDoUsuario(userId: number): Promise<ConversaDoUsuario[]> {
  const db = await getDb();
  if (!db) return [];

  const minhas = await db
    .select({
      conversationId: chatParticipants.conversationId,
      lastReadAt: chatParticipants.lastReadAt,
    })
    .from(chatParticipants)
    .where(and(eq(chatParticipants.userId, userId), isNull(chatParticipants.leftAt)));

  if (minhas.length === 0) return [];
  const ids = minhas.map((m) => m.conversationId);

  const [conversas, participantes, naoLidas] = await Promise.all([
    db
      .select()
      .from(chatConversations)
      .where(inArray(chatConversations.id, ids))
      .orderBy(desc(chatConversations.lastMessageAt)),
    db
      .select({
        conversationId: chatParticipants.conversationId,
        userId: chatParticipants.userId,
        userName: chatParticipants.userName,
      })
      .from(chatParticipants)
      .where(and(inArray(chatParticipants.conversationId, ids), isNull(chatParticipants.leftAt))),
    /**
     * Não-lidas por conversa, numa consulta só.
     *
     * O corte é o `lastReadAt` **daquela** conversa, que varia linha a linha — daí o `innerJoin`
     * com a minha participação em vez de um `WHERE` com valor fixo. `COALESCE` porque quem nunca
     * abriu a conversa tem `lastReadAt` nulo, e `NULL` compararia falso com tudo (zero não-lidas
     * justamente em quem não leu nada).
     */
    db
      .select({
        conversationId: chatMessages.conversationId,
        total: somaSql(sql`COUNT(*)`),
      })
      .from(chatMessages)
      .innerJoin(
        chatParticipants,
        and(
          eq(chatParticipants.conversationId, chatMessages.conversationId),
          eq(chatParticipants.userId, userId),
          isNull(chatParticipants.leftAt),
        ),
      )
      .where(
        and(
          inArray(chatMessages.conversationId, ids),
          eq(chatMessages.isDeleted, false),
          ne(chatMessages.senderId, userId),
          sql`${chatMessages.createdAt} > COALESCE(${chatParticipants.lastReadAt}, 0)`,
        ),
      )
      .groupBy(chatMessages.conversationId),
  ]);

  const outrosPorConversa = new Map<number, string[]>();
  for (const p of participantes) {
    if (p.userId === userId) continue;
    outrosPorConversa.set(p.conversationId, [
      ...(outrosPorConversa.get(p.conversationId) ?? []),
      p.userName,
    ]);
  }
  const naoLidasPorConversa = new Map(naoLidas.map((n) => [n.conversationId, n.total]));

  return conversas.map((c) => ({
    id: c.id,
    title: c.title ?? null,
    status: c.status,
    createdAt: c.createdAt,
    lastMessageAt: c.lastMessageAt ?? null,
    fixada: Boolean(c.fixada),
    desmarcadaEm: c.desmarcadaEm ?? null,
    naoLidas: naoLidasPorConversa.get(c.id) ?? 0,
    outros: outrosPorConversa.get(c.id) ?? [],
  }));
}

/** Uma conversa viva com mensagem esperando por mim. */
export interface ConversaComNaoLidas {
  conversationId: number;
  naoLidas: number;
  /** Sou eu quem ATENDE esta conversa? Decide de qual botão é o selo (e de quem é a bola). */
  atendendo: boolean;
}

/**
 * **O que está esperando resposta minha**, em todas as conversas vivas — com o chat FECHADO.
 *
 * Existe porque o aviso de mensagem nova dependia da conversa estar montada na tela: o atendente
 * que fechava a janela (sem encerrar) parava de consultar, e o solicitante seguia escrevendo para
 * ninguém. O selo do botão flutuante contava a **fila de espera**, que é outra coisa — quem já foi
 * aceito não está mais nela.
 *
 * Consulta de selo, então é enxuta de propósito: duas leituras, sem títulos nem participantes, e
 * **escopada pelo próprio usuário** (não recebe id de fora, como o resto desta camada).
 *
 * ⚠️ Mensagem de SISTEMA conta. "Fulano transferiu o atendimento para você" é exatamente o tipo de
 * coisa que precisa aparecer num selo — e a de quem age (`senderId`) é filtrada como qualquer
 * outra, então ninguém é avisado do próprio gesto.
 *
 * ⚠️ **Participar não basta: a bola tem de ser minha.** Só contam as conversas em que sou o
 * solicitante ou o atendente ATUAL. Quem transfere continua participante (a conversa fica no
 * histórico dele, e isso é proposital) — mas seguir recebendo bipe e selo de um atendimento que
 * passou para outra pessoa é cobrança por algo que não é mais dele, e não teria fim.
 */
export async function contarNaoLidasDoUsuario(userId: number): Promise<ConversaComNaoLidas[]> {
  const db = await getDb();
  if (!db) return [];

  const [naoLidas, minhas] = await Promise.all([
    /* Mesma mecânica de não-lidas da lista acima: o corte é o `lastReadAt` DAQUELA conversa (daí o
       join com a minha participação), com `COALESCE` para quem nunca abriu. */
    db
      .select({
        conversationId: chatMessages.conversationId,
        total: somaSql(sql`COUNT(*)`),
      })
      .from(chatMessages)
      .innerJoin(
        chatParticipants,
        and(
          eq(chatParticipants.conversationId, chatMessages.conversationId),
          eq(chatParticipants.userId, userId),
          isNull(chatParticipants.leftAt),
        ),
      )
      .innerJoin(chatConversations, eq(chatConversations.id, chatMessages.conversationId))
      .where(
        and(
          /* Conversa encerrada não cobra resposta: o selo é sobre atendimento em curso. */
          ne(chatConversations.status, "resolved"),
          eq(chatMessages.isDeleted, false),
          ne(chatMessages.senderId, userId),
          sql`${chatMessages.createdAt} > COALESCE(${chatParticipants.lastReadAt}, 0)`,
        ),
      )
      .groupBy(chatMessages.conversationId),
    /* De quais conversas vivas eu sou dono — como solicitante ou como atendente do momento. É o
       mesmo `chatQueue` que responde as duas coisas, então é uma leitura só. */
    db
      .select({
        conversationId: chatQueue.conversationId,
        operadorId: chatQueue.assignedOperatorId,
      })
      .from(chatQueue)
      .where(
        and(
          inArray(chatQueue.status, [...STATUS_VIVOS]),
          or(eq(chatQueue.userId, userId), eq(chatQueue.assignedOperatorId, userId)),
        ),
      ),
  ]);

  const souDono = new Map<number, boolean>();
  for (const m of minhas) {
    if (m.conversationId != null) souDono.set(m.conversationId, m.operadorId === userId);
  }

  return naoLidas
    .filter((n) => souDono.has(n.conversationId))
    .map((n) => ({
      conversationId: n.conversationId,
      naoLidas: n.total,
      atendendo: souDono.get(n.conversationId) === true,
    }));
}
