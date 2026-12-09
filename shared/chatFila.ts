/**
 * Chat de suporte — **estados da fila e o que cada transição significa**.
 *
 * Existe porque o ciclo de vida do atendimento era decidido em dois lugares que precisavam
 * concordar e não concordavam:
 *
 *  • o BANCO escolhia quais status `getMyStatus` devolve (`getUserQueueStatus`);
 *  • a TELA de quem pediu atendimento esperava ver `completed` ali para avisar que acabou e abrir a
 *    avaliação.
 *
 * 🐛 A lista do banco não incluía `completed`: assim que o atendimento era finalizado, o endpoint
 * passava a devolver `null` e o ramo "acabou" da tela **nunca executava**. O solicitante ficava com
 * a janela eternamente "conectada", numa conversa já resolvida, e **a modal de avaliação nunca
 * abria** — o chat jamais produziu uma avaliação sequer, embora a tela, o endpoint e a tabela
 * existissem. O modo de falhar era mudo: nada quebrava, só não acontecia.
 *
 * Por isso as duas listas moram aqui, uma derivada da outra, e há teste travando a relação.
 * Regras testadas em `server/chatFila.test.ts`.
 */

/** Todos os status que uma entrada da fila pode ter (espelha a coluna `status` de `chat_fila`). */
export const STATUS_FILA = [
  "waiting",
  "assigned",
  "in_progress",
  "completed",
  "cancelled",
] as const;
export type StatusFila = (typeof STATUS_FILA)[number];

/**
 * Estados em que o pedido de atendimento está **vivo** — é o que "estou na fila" significa.
 * `addToQueue` usa esta lista para recusar entrada duplicada.
 */
export const STATUS_VIVOS = ["waiting", "assigned", "in_progress"] as const;

/**
 * Estados que `getMyStatus` **devolve ao solicitante**: os vivos **mais `completed`**.
 *
 * ⚠️ `completed` está aqui de propósito, e é a correção do bug descrito no topo. Um atendimento
 * recém-encerrado ainda tem uma última coisa a dizer a quem pediu — que acabou, e que dá para
 * avaliar. Sumir do retorno no instante em que termina é esconder exatamente o evento que a tela
 * precisa ver.
 *
 * `cancelled` continua fora: quem cancela é o próprio solicitante saindo da fila, que já sabe.
 */
export const STATUS_ACOMPANHADOS = [...STATUS_VIVOS, "completed"] as const;

/** O que mudou no atendimento, do ponto de vista de quem pediu. `null` = nada que mereça aviso. */
export type TransicaoFila = "iniciou" | "encerrou" | null;

const ehVivo = (s: StatusFila | null): boolean =>
  s != null && (STATUS_VIVOS as readonly string[]).includes(s);

/**
 * O que aconteceu entre duas leituras do status — a base do aviso ao solicitante.
 *
 * É uma função da TRANSIÇÃO, não do estado atual, e isso é o ponto: a consulta é um polling de 3s
 * que devolve o mesmo status indefinidamente, então reagir ao estado empilharia o mesmo toast a
 * cada resposta (foi o bug do "Um operador aceitou seu atendimento!" repetido).
 *
 * ⚠️ **A primeira leitura nunca é transição.** Com `anterior = null` — abrir o portal, recarregar a
 * página, reabrir o painel — nada é anunciado: encontrar um atendimento em andamento não é o mesmo
 * que ele ter começado agora, e encontrar um encerrado de ontem não é ele ter acabado agora. Sem
 * isso, recarregar a tela no meio de um atendimento reexibia "um operador aceitou", e passar a
 * devolver `completed` faria a avaliação de um atendimento antigo abrir sozinha no próximo login.
 * É a mesma regra do aviso de mensagem nova, que também não alerta na carga inicial.
 */
export function transicaoDaFila(
  anterior: StatusFila | null,
  atual: StatusFila | null,
): TransicaoFila {
  if (atual === "in_progress" && (anterior === "waiting" || anterior === "assigned")) {
    return "iniciou";
  }
  if (atual === "completed" && ehVivo(anterior)) return "encerrou";
  return null;
}
