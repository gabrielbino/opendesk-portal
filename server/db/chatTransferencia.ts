/**
 * **Transferir um atendimento para outro atendente.**
 *
 * O atendimento muda de dono; a conversa, não. O novo atendente entra como participante e lê tudo
 * o que já foi dito — transferir sem o histórico obrigaria o solicitante a repetir o problema para
 * a segunda pessoa, que é a parte ruim de ser transferido em qualquer lugar.
 *
 * ⚠️ O anterior **continua participante**. Ele não aparece mais em "Meus atendimentos" (isso segue
 * o `assignedOperatorId` da fila), mas a conversa continua no Histórico dele: ele participou, e
 * apagá-la da vista de quem atendeu metade do caso destrói registro por nenhum ganho.
 */

import { and, eq, inArray, sql } from "drizzle-orm";

import {
  chatConversations,
  chatMessages,
  chatParticipants,
  chatQueue,
  operatorAvailability,
} from "../../drizzle/schema";
import { getDb } from "../db";

/** Por que a transferência não aconteceu — o router traduz cada caso num erro tRPC. */
export type FalhaTransferencia = "sem-banco" | "nao-e-seu" | "sem-conversa";

export interface TransferenciaOk {
  ok: true;
  conversationId: number;
}

export async function transferirAtendimento(entrada: {
  queueId: number;
  deOperadorId: number;
  deOperadorNome: string;
  paraOperadorId: number;
  paraOperadorNome: string;
}): Promise<TransferenciaOk | { ok: false; motivo: FalhaTransferencia }> {
  const db = await getDb();
  if (!db) return { ok: false, motivo: "sem-banco" };

  const agora = Date.now();

  /**
   * Reivindica a troca de dono na MESMA condição que autoriza: só sai daqui com linha afetada quem
   * de fato é o atendente atual deste atendimento vivo.
   *
   * É a mesma lição do `acceptChatFromQueue`: ler-e-depois-escrever deixa a janela em que dois
   * cliques (ou dois dispositivos) transferem o mesmo atendimento para pessoas diferentes, e o
   * segundo sobrescreveria o primeiro sem que nada reclamasse.
   */
  const reivindicacao = await db
    .update(chatQueue)
    .set({ assignedOperatorId: entrada.paraOperadorId, assignedOperatorName: entrada.paraOperadorNome })
    .where(
      and(
        eq(chatQueue.id, entrada.queueId),
        eq(chatQueue.assignedOperatorId, entrada.deOperadorId),
        inArray(chatQueue.status, ["assigned", "in_progress"]),
      ),
    );
  if (reivindicacao[0].affectedRows === 0) return { ok: false, motivo: "nao-e-seu" };

  try {
    const [entrada_] = await db
      .select({ conversationId: chatQueue.conversationId })
      .from(chatQueue)
      .where(eq(chatQueue.id, entrada.queueId))
      .limit(1);

    const conversationId = entrada_?.conversationId ?? null;
    if (!conversationId) throw new Error("atendimento sem conversa");

    /**
     * ⚠️ O novo atendente entra com o histórico **já lido** — e é a mensagem da transferência, e só
     * ela, que fica por ler.
     *
     * A participação nasce com `lastReadAt` nulo, e a contagem de não-lidas é "tudo que veio depois
     * dele": quem recebia um atendimento de 14 mensagens levava um selo com **14**, como se tivesse
     * 14 coisas para responder. O que ele precisa saber é UMA: "este atendimento agora é seu". O
     * histórico continua todo ali para ser lido — o que ele não faz é cobrar.
     *
     * `agora - 1` porque a mensagem de sistema é gravada em `agora`, e a contagem usa `>`: assim
     * tudo que é anterior à transferência fica lido e ela, não.
     */
    const lidoAte = agora - 1;

    /* Participação do novo atendente: pode já existir se ele atendeu esta conversa antes (uma
       transferência de volta) — nesse caso é REATIVAR, não inserir de novo, senão a conversa
       ganharia duas linhas dele e ele apareceria duplicado na lista de participantes. */
    const [participacao] = await db
      .select({ id: chatParticipants.id })
      .from(chatParticipants)
      .where(
        and(
          eq(chatParticipants.conversationId, conversationId),
          eq(chatParticipants.userId, entrada.paraOperadorId),
        ),
      )
      .limit(1);

    if (participacao) {
      await db
        .update(chatParticipants)
        .set({
          leftAt: null,
          userName: entrada.paraOperadorNome,
          role: "operator",
          lastReadAt: lidoAte,
        })
        .where(eq(chatParticipants.id, participacao.id));
    } else {
      await db.insert(chatParticipants).values({
        conversationId,
        userId: entrada.paraOperadorId,
        userName: entrada.paraOperadorNome,
        role: "operator",
        lastReadAt: lidoAte,
        joinedAt: agora,
      });
    }

    /* O registro fica na conversa, à vista dos dois lados: quem pediu ajuda precisa saber que
       passou a falar com outra pessoa, e o novo atendente entra vendo por que chegou aqui.
       `senderId` é quem AGIU — assim o selo de não-lidas não cobra o autor do próprio gesto. */
    await db.insert(chatMessages).values({
      conversationId,
      senderId: entrada.deOperadorId,
      senderName: "Sistema",
      senderRole: "system",
      content: `${entrada.deOperadorNome} transferiu o atendimento para ${entrada.paraOperadorNome}`,
      messageType: "system",
      createdAt: agora,
    });

    await db
      .update(chatConversations)
      .set({ lastMessageAt: agora, updatedAt: agora })
      .where(eq(chatConversations.id, conversationId));

    /* A carga acompanha o dono: sem isto o anterior ficaria ocupando uma vaga que não usa mais (e
       podendo estourar a capacidade do time no papel), e o novo receberia acima do limite dele.
       `GREATEST(...,0)` porque contador que já esteja zerado por um encerramento mal contado não
       pode virar negativo — daí em diante ele aceitaria atendimento para sempre. */
    await db
      .update(operatorAvailability)
      .set({
        currentActiveChats: sql`GREATEST(${operatorAvailability.currentActiveChats} - 1, 0)`,
        updatedAt: agora,
      })
      .where(eq(operatorAvailability.operatorId, entrada.deOperadorId));

    await db
      .update(operatorAvailability)
      .set({
        currentActiveChats: sql`${operatorAvailability.currentActiveChats} + 1`,
        lastActiveAt: agora,
        updatedAt: agora,
      })
      .where(eq(operatorAvailability.operatorId, entrada.paraOperadorId));

    return { ok: true, conversationId };
  } catch (erro) {
    console.error("[Database] Falha ao transferir atendimento:", erro);
    /* Devolve o atendimento a quem o tinha. Sem isto, uma falha no meio deixaria o atendimento com
       o novo dono sem que ele tivesse sido avisado, e some da lista do antigo: ninguém atendendo,
       e o solicitante esperando resposta de um chat que mudou de mãos pela metade. */
    await db
      .update(chatQueue)
      .set({
        assignedOperatorId: entrada.deOperadorId,
        assignedOperatorName: entrada.deOperadorNome,
      })
      .where(
        and(
          eq(chatQueue.id, entrada.queueId),
          eq(chatQueue.assignedOperatorId, entrada.paraOperadorId),
        ),
      )
      .catch((e) => console.error("[Database] Falha ao desfazer a transferência:", e));
    return { ok: false, motivo: "sem-conversa" };
  }
}
