/**
 * Retenção do chat de suporte — a limpeza que aplica `shared/chatRetencao.ts` no banco.
 *
 * A regra de PRAZO é pura e testada no shared; aqui mora só o "como": traduzir os dois prazos em
 * SQL e apagar a conversa com o que pende dela (mensagens e participantes).
 *
 * ⚠️ O filtro é feito em SQL, não em JS. Trazer as conversas para decidir uma a uma custaria a
 * tabela inteira em memória a cada passada — e esta é a rotina que roda para sempre, todo dia.
 */
import { and, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

import { getDb } from "../db";
import { chatConversations, chatMessages, chatParticipants } from "../../drizzle/schema";
import { somaSql } from "./sqlAgregados";
import { RETENCAO_APOS_DESMARCAR_DIAS, RETENCAO_DIAS } from "@shared/chatRetencao";

const DIA_MS = 86_400_000;

export interface ResultadoRetencao {
  /** Conversas apagadas nesta passada. */
  conversas: number;
  mensagens: number;
  participantes: number;
  /** Quantas ficaram de fora por estarem marcadas — o número que prova que a marcação funciona. */
  fixadas: number;
}

/**
 * Apaga o que passou do prazo. Idempotente: a segunda passada do mesmo dia remove 0.
 *
 * Em lote (`inArray`) e não uma a uma: são três DELETEs no total, independentemente de quantas
 * conversas venceram.
 */
export async function aplicarRetencaoChat(agora = Date.now()): Promise<ResultadoRetencao> {
  const db = await getDb();
  if (!db) return { conversas: 0, mensagens: 0, participantes: 0, fixadas: 0 };

  const limiteComum = agora - RETENCAO_DIAS * DIA_MS;
  const limiteDesmarcada = agora - RETENCAO_APOS_DESMARCAR_DIAS * DIA_MS;

  /*
    Espelha `prazoDeExclusao`:
      • fixada  → nunca (fica fora do WHERE por inteiro);
      • desmarcada → 1 dia depois da desmarcação;
      • comum   → 3 dias depois da última mensagem (ou da abertura, quando não houve mensagem).
  */
  const vencidas = await db
    .select({ id: chatConversations.id })
    .from(chatConversations)
    .where(
      and(
        eq(chatConversations.fixada, false),
        or(
          and(
            isNotNull(chatConversations.desmarcadaEm),
            lte(chatConversations.desmarcadaEm, limiteDesmarcada),
          ),
          and(
            isNull(chatConversations.desmarcadaEm),
            sql`COALESCE(${chatConversations.lastMessageAt}, ${chatConversations.createdAt}) <= ${limiteComum}`,
          ),
        ),
      ),
    );

  const [contagemFixadas] = await db
    .select({ n: somaSql(sql`COUNT(*)`) })
    .from(chatConversations)
    .where(eq(chatConversations.fixada, true));
  const fixadas = contagemFixadas?.n ?? 0;

  const ids = vencidas.map((c) => c.id);
  if (ids.length === 0) return { conversas: 0, mensagens: 0, participantes: 0, fixadas };

  /* Filhos antes do pai: mensagem órfã não aparece em lugar nenhum, mas continua na tabela, no
     backup e na contagem. */
  const msgs = await db.delete(chatMessages).where(inArray(chatMessages.conversationId, ids));
  const parts = await db
    .delete(chatParticipants)
    .where(inArray(chatParticipants.conversationId, ids));
  const convs = await db.delete(chatConversations).where(inArray(chatConversations.id, ids));

  return {
    conversas: (convs as unknown as [{ affectedRows: number }])[0].affectedRows,
    mensagens: (msgs as unknown as [{ affectedRows: number }])[0].affectedRows,
    participantes: (parts as unknown as [{ affectedRows: number }])[0].affectedRows,
    fixadas,
  };
}
