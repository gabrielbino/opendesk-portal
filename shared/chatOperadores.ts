/**
 * **Quem está atendendo, de verdade** — as regras puras do estado de um operador do chat.
 *
 * O painel mostrava o estado **declarado** (o interruptor "estou disponível"), e declarado não é
 * estado: quem se marcava disponível e fechava o portal continuava aparecendo em verde para o resto
 * do time e para quem pedia ajuda. A fila então esperava por alguém que não estava lá — e o pior é
 * que ninguém percebia, porque a tela concordava consigo mesma.
 *
 * Aqui o estado exibido nasce de duas fontes: o que a pessoa declarou **e** a presença no portal
 * (o heartbeat de `sys_status_online`, o mesmo que alimenta "usuários online").
 */

export type StatusOperador = "available" | "busy" | "away" | "offline";

/**
 * Por quanto tempo um heartbeat ainda conta como "está no portal".
 *
 * Igual à janela que o resto do portal já usa para presença (o cliente pulsa a cada 60s, então 2
 * minutos tolera um pulso perdido sem declarar ausente quem está ali).
 */
export const JANELA_PRESENCA_MS = 2 * 60_000;

/** A pessoa está com o portal aberto agora? `null` = nunca pulsou ou já se desconectou. */
export function estaPresente(ultimaAtividadeEm: number | null, agora: number): boolean {
  if (ultimaAtividadeEm == null) return false;
  return agora - ultimaAtividadeEm < JANELA_PRESENCA_MS;
}

/**
 * O estado que a tela mostra: o declarado, corrigido pela presença.
 *
 * ⚠️ Ausente, e não offline, para quem sumiu com o interruptor ligado: **"offline" é uma decisão**
 * ("não quero atender agora") e sobrescrevê-la apagaria a intenção da pessoa. "Ausente" é o que de
 * fato aconteceu — ela quer atender, só não está na frente do computador. Por isso também o estado
 * declarado **não é alterado no banco**: quem volta encontra o interruptor como deixou, sem ter de
 * se marcar disponível de novo a cada café.
 */
export function statusEfetivo(
  declarado: string,
  ultimaAtividadeEm: number | null,
  agora: number,
): StatusOperador {
  if (declarado === "offline") return "offline";
  if (declarado === "away") return "away";
  const conhecido: StatusOperador = declarado === "busy" ? "busy" : "available";
  return estaPresente(ultimaAtividadeEm, agora) ? conhecido : "away";
}

/** Ordem de exibição: primeiro quem pode atender, por último quem está fora. */
export const PRIORIDADE_STATUS: Record<StatusOperador, number> = {
  available: 0,
  busy: 1,
  away: 2,
  offline: 3,
};

/** O mínimo para decidir se alguém pode receber um atendimento transferido. */
export interface CandidatoTransferencia {
  operatorId: number;
  isAvailableForChat: boolean;
  status: string;
  currentActiveChats: number;
  maxConcurrentChats: number;
}

/**
 * **Para quem dá para transferir um atendimento.**
 *
 * As mesmas três condições de `getAvailableOperators` (disponível, no estado `available` — que já
 * vem corrigido pela presença — e com capacidade sobrando), mais "não sou eu".
 *
 * ⚠️ Mora aqui porque as DUAS pontas precisam da mesma resposta: a tela monta a lista com ela e o
 * servidor recusa com ela. Se divergissem, o atendente escolheria um nome e tomaria um erro — ou,
 * pior, a transferência passaria para quem já fechou o portal e o solicitante ficaria falando
 * sozinho, agora sem ninguém responsável.
 */
export function podeReceberTransferencia(
  candidato: CandidatoTransferencia,
  deQuemId: number,
): boolean {
  return (
    candidato.operatorId !== deQuemId &&
    candidato.isAvailableForChat &&
    candidato.status === "available" &&
    candidato.currentActiveChats < candidato.maxConcurrentChats
  );
}

/** Quantos em cada estado — a mesma contagem para os selos do painel e para o resumo da API. */
export function contarPorStatus(
  operadores: { status: string }[],
): Record<StatusOperador, number> {
  const contagem: Record<StatusOperador, number> = { available: 0, busy: 0, away: 0, offline: 0 };
  for (const op of operadores) {
    const chave = (op.status in contagem ? op.status : "offline") as StatusOperador;
    contagem[chave] += 1;
  }
  return contagem;
}
