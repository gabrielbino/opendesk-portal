/**
 * **Avaliações do chat de suporte** (`chat_avaliacoes`) — leitura agregada.
 *
 * A funcionalidade existia inteira e era **invisível**: a modal de 5 estrelas, o endpoint de envio e
 * a tabela estavam prontos, mas nenhuma tela mostrava o resultado — e, por causa do bug do
 * encerramento (ver `shared/chatFila.ts`), a modal nunca chegava a abrir. Corrigido aquele, este
 * módulo é o que faz o dado virar informação.
 *
 * ⚠️ Agrega em **SQL**, não em memória. As funções antigas (`getChatRatingsStats`,
 * `getAllChatRatings`, `getOperatorAverageRating`) faziam `select()` da tabela inteira e somavam em
 * JavaScript, sem recorte de período — a mesma patologia já corrigida em `ticketEvaluations.stats`,
 * que carregava tudo para contar quatro cartões. Aqui o banco conta.
 *
 * ⚠️ Nada de `sql<T>`: os conversores de `sqlAgregados` tipam **e** convertem (ver o gotcha no
 * CLAUDE.md — `AVG` volta string pelo driver, `COUNT` volta number).
 */

import { and, desc, eq, isNotNull, sql } from "drizzle-orm";

import { chatRatings } from "../../drizzle/schema";
import { getDb } from "../db";
import { janelaDoIntervalo } from "@shared/suporteIndicadores";
import type { IntervaloData } from "@shared/suporteFiltros";
import { naJanela, numeroSql, somaSql, textoSql } from "./sqlAgregados";

/** Notas possíveis. A distribuição sempre sai com as cinco, inclusive as zeradas. */
const NOTAS = [1, 2, 3, 4, 5] as const;

export interface ResumoAvaliacoesChat {
  total: number;
  /** `null` quando não há avaliação no período — 0 diria "péssimo", que é outra coisa. */
  media: number | null;
  distribuicao: { nota: number; total: number }[];
  porAtendente: {
    operatorId: number;
    operatorName: string;
    media: number | null;
    total: number;
    comentarios: number;
  }[];
}

async function conn() {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados não configurado (DATABASE_URL ausente).");
  return db;
}

/** Cartões, distribuição por nota e ranking por atendente — tudo na janela escolhida. */
export async function resumoAvaliacoesChat(
  intervalo?: IntervaloData,
): Promise<ResumoAvaliacoesChat> {
  const db = await conn();
  const janela = janelaDoIntervalo(intervalo, Date.now());
  const dentro = naJanela(chatRatings.createdAt, janela);

  const [geral, porNota, porAtendente] = await Promise.all([
    db
      .select({
        total: somaSql(sql`COUNT(*)`),
        media: numeroSql(sql`AVG(${chatRatings.rating})`),
      })
      .from(chatRatings)
      .where(dentro),
    db
      /* Colunas de GROUP BY vão direto — o drizzle já tipa a coluna; os conversores de
         `sqlAgregados` são para EXPRESSÕES, onde o driver decide o tipo por conta própria. */
      .select({ nota: chatRatings.rating, total: somaSql(sql`COUNT(*)`) })
      .from(chatRatings)
      .where(dentro)
      .groupBy(chatRatings.rating),
    db
      .select({
        operatorId: chatRatings.operatorId,
        operatorName: textoSql(sql`MAX(${chatRatings.operatorName})`),
        media: numeroSql(sql`AVG(${chatRatings.rating})`),
        total: somaSql(sql`COUNT(*)`),
        /* `COUNT` de coluna anulável já ignora NULL; o `NULLIF` tira também o comentário vazio,
           que a modal grava como string em branco quando a pessoa digita e apaga. */
        comentarios: somaSql(sql`COUNT(NULLIF(TRIM(${chatRatings.comment}), ''))`),
      })
      .from(chatRatings)
      .where(dentro)
      .groupBy(chatRatings.operatorId)
      .orderBy(desc(sql`COUNT(*)`)),
  ]);

  const contagem = new Map(porNota.map((l) => [Number(l.nota), l.total]));

  return {
    total: geral[0]?.total ?? 0,
    media: geral[0]?.media ?? null,
    /* As cinco notas SEMPRE, na ordem — a barra de distribuição precisa das faixas vazias para o
       operador enxergar o que NÃO aconteceu ("nenhuma nota 1" é informação). */
    distribuicao: NOTAS.map((nota) => ({ nota, total: contagem.get(nota) ?? 0 })),
    porAtendente: porAtendente.map((l) => ({
      operatorId: l.operatorId,
      operatorName: l.operatorName ?? "—",
      media: l.media,
      total: l.total,
      comentarios: l.comentarios,
    })),
  };
}

export interface FiltroListaAvaliacoes {
  intervalo?: IntervaloData;
  /** Recorte por atendente — é o que as contagens do bloco por-atendente abrem. */
  operatorId?: number | null;
  /** Só as que têm comentário: é onde está o texto que explica a nota. */
  soComentario?: boolean;
  page: number;
  pageSize: number;
}

export interface AvaliacaoChat {
  id: number;
  conversationId: number;
  operatorId: number;
  operatorName: string;
  rating: number;
  comment: string | null;
  createdAt: number;
}

/**
 * Histórico paginado.
 *
 * ⚠️ **Sem o nome de quem avaliou.** A coluna `userName` existe na tabela, mas não sobe para a tela:
 * é a mesma regra da aba de Avaliações de chamado — sigilo do avaliador é o que sustenta a
 * sinceridade da nota. Quem precisa tratar um caso específico chega por outro caminho.
 */
export async function listarAvaliacoesChat(
  f: FiltroListaAvaliacoes,
): Promise<{ itens: AvaliacaoChat[]; total: number }> {
  const db = await conn();
  const janela = janelaDoIntervalo(f.intervalo, Date.now());

  const condicoes = [naJanela(chatRatings.createdAt, janela)];
  if (f.operatorId != null) condicoes.push(eq(chatRatings.operatorId, f.operatorId));
  if (f.soComentario) {
    condicoes.push(isNotNull(chatRatings.comment));
    condicoes.push(sql`TRIM(${chatRatings.comment}) <> ''`);
  }
  const onde = and(...condicoes);

  const [linhas, contagem] = await Promise.all([
    db
      .select({
        id: chatRatings.id,
        conversationId: chatRatings.conversationId,
        operatorId: chatRatings.operatorId,
        operatorName: chatRatings.operatorName,
        rating: chatRatings.rating,
        comment: chatRatings.comment,
        createdAt: chatRatings.createdAt,
      })
      .from(chatRatings)
      .where(onde)
      .orderBy(desc(chatRatings.createdAt))
      .limit(f.pageSize)
      .offset((f.page - 1) * f.pageSize),
    db.select({ total: somaSql(sql`COUNT(*)`) }).from(chatRatings).where(onde),
  ]);

  return { itens: linhas, total: contagem[0]?.total ?? 0 };
}

/**
 * Já existe avaliação para esta conversa?
 *
 * `submitChatRating` insere sem checar e devolve a PRIMEIRA linha da conversa — ou seja, uma segunda
 * avaliação entrava na tabela e a resposta mostrava a antiga, sem ninguém perceber. Uma conversa,
 * uma nota.
 */
export async function jaAvaliada(conversationId: number): Promise<boolean> {
  const db = await conn();
  const linhas = await db
    .select({ id: chatRatings.id })
    .from(chatRatings)
    .where(eq(chatRatings.conversationId, conversationId))
    .limit(1);
  return linhas.length > 0;
}
