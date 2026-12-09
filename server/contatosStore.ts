import { and, eq, inArray } from "drizzle-orm";

import { getDb } from "./db";
import { monarqDestino, monarqWaOutbox } from "../drizzle/schema";

/** Conta WhatsApp fixa da base compartilhada (o gateway em produção). */
const WA_CONTA = "monitor";

/**
 * Upsert de um destino WhatsApp na base compartilhada (`monarq_destino`), idempotente por
 * conta+tipo+identificador. Fonte ÚNICA usada pelo router `contatos` E pelo Perfil do usuário
 * (WhatsApp corporativo → passa a aparecer no `ContatoPicker` de todos os painéis).
 * Contato = E.164 (só dígitos); grupo = nome ou id `@g.us`.
 */
export async function upsertContato(input: {
  tipo: "contato" | "grupo";
  identificador: string;
  nome: string;
}): Promise<{ id: number } | null> {
  const conn = await getDb();
  if (!conn) return null;

  const identificador =
    input.tipo === "contato" ? input.identificador.replace(/\D/g, "") : input.identificador.trim();
  if (!identificador) throw new Error("Identificador inválido.");
  const nome = input.nome.trim();

  const existente = await conn
    .select({ id: monarqDestino.id })
    .from(monarqDestino)
    .where(
      and(
        eq(monarqDestino.waContaId, WA_CONTA),
        eq(monarqDestino.tipo, input.tipo),
        eq(monarqDestino.identificador, identificador),
      ),
    )
    .limit(1);
  if (existente[0]) {
    await conn.update(monarqDestino).set({ nome, ativo: true }).where(eq(monarqDestino.id, existente[0].id));
    return { id: existente[0].id };
  }

  const res = await conn.insert(monarqDestino).values({
    waContaId: WA_CONTA,
    tipo: input.tipo,
    identificador,
    nome,
    ativo: true,
    universal: false,
  });
  return { id: Number((res as unknown as { insertId?: number }).insertId ?? 0) };
}

/**
 * Enfileira UMA mensagem para cada destino ATIVO da lista (`monarq_wa_outbox`, drenada pelo gateway
 * da conta 'monitor'). Ponto único dos alertas que mandam o mesmo texto a contatos escolhidos na
 * base compartilhada (Alerta CFV, Pedidos Cortados). Devolve quantos foram enfileirados — zero
 * quando a lista está vazia ou todos os destinos foram desativados.
 */
export async function enfileirarWhatsApp(
  destinoIds: readonly number[],
  mensagem: string,
  /**
   * `card_layout` = imagem do card dos Layouts Integração; `card_infra` = imagem dos cards do alerta do
   * Monitoramento. Nas duas o gateway desenha o PNG a partir do JSON.
   */
  categoria: "alerta" | "realerta" | "card_layout" | "card_infra" | "recebimento" | "resumo_layouts" = "alerta",
): Promise<number> {
  if (destinoIds.length === 0) return 0;
  const conn = await getDb();
  if (!conn) throw new Error("Banco de dados indisponível.");
  const destinos = await conn
    .select({ tipo: monarqDestino.tipo, identificador: monarqDestino.identificador })
    .from(monarqDestino)
    .where(and(inArray(monarqDestino.id, [...destinoIds]), eq(monarqDestino.ativo, true)));
  if (destinos.length === 0) return 0;
  await conn.insert(monarqWaOutbox).values(
    destinos.map((d) => ({ waContaId: WA_CONTA, tipo: d.tipo, identificador: d.identificador, mensagem, categoria })),
  );
  return destinos.length;
}
