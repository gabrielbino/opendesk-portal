/**
 * Regras de **retenção do chat de suporte** — quanto tempo uma conversa fica guardada.
 *
 * Decisão do negócio (set/2026): o chat é ferramenta de atendimento, não arquivo. O histórico serve
 * para retomar o assunto nos dias seguintes, e depois disso vira massa de dados sem dono — com
 * nome de gente e texto solto dentro. Por isso a conversa **se apaga sozinha**, e quem precisa
 * guardar precisa dizer que precisa.
 *
 * Três estados, e só três:
 *
 * | Estado | Quando some |
 * |---|---|
 * | comum | 3 dias depois da **última mensagem** |
 * | **fixada** | nunca — fica até ser excluída ou desmarcada |
 * | desmarcada | 1 dia depois de ter sido desmarcada |
 *
 * ⚠️ O prazo comum conta da última MENSAGEM, não da abertura: conversa que continua viva não pode
 * evaporar no meio do assunto só porque começou há três dias.
 *
 * ⚠️ Desmarcar dá **1 dia, sempre** — mesmo numa conversa de hoje, que pelo prazo comum ainda teria
 * três. É de propósito: desmarcar é o gesto de "não preciso mais disto", e o dia que sobra existe
 * para desfazer um clique errado, não para prorrogar. Remarcar devolve a conversa ao estado
 * "salva" e desarma o prazo.
 *
 * Testadas em `server/chatRetencao.test.ts`.
 */

const DIA_MS = 86_400_000;

/** Dias de guarda de uma conversa comum, contados da última mensagem. */
export const RETENCAO_DIAS = 3;

/** Dias de sobrevida depois de a conversa ser desmarcada — janela para desfazer o clique. */
export const RETENCAO_APOS_DESMARCAR_DIAS = 1;

/** O que a regra precisa saber de uma conversa. Espelha `chat_conversas`. */
export interface ConversaRetencao {
  /** Marcada para ficar salva. */
  fixada: boolean;
  /** Quando deixou de ser fixada. `null` = nunca foi desmarcada. */
  desmarcadaEm: number | null;
  /** Última mensagem (epoch-ms). `null` = conversa sem mensagem nenhuma. */
  lastMessageAt: number | null;
  createdAt: number;
}

/**
 * Instante em que a conversa deve sumir — ou `null` quando **não deve**, por estar fixada.
 *
 * Devolver o instante (e não um booleano) é o que permite a tela avisar ANTES: "esta conversa
 * some amanhã" é informação acionável; descobrir que sumiu, não.
 */
export function prazoDeExclusao(conversa: ConversaRetencao): number | null {
  if (conversa.fixada) return null;
  if (conversa.desmarcadaEm != null) {
    return conversa.desmarcadaEm + RETENCAO_APOS_DESMARCAR_DIAS * DIA_MS;
  }
  return (conversa.lastMessageAt ?? conversa.createdAt) + RETENCAO_DIAS * DIA_MS;
}

/** A conversa já passou do prazo? É o que o job de limpeza pergunta. */
export function deveExcluir(conversa: ConversaRetencao, agora: number): boolean {
  const prazo = prazoDeExclusao(conversa);
  return prazo != null && prazo <= agora;
}

/**
 * Frase curta para a tela: o que acontece com esta conversa e quando.
 *
 * Em pt-BR e sem data absoluta de propósito — "some amanhã" se entende num relance; "some em
 * 16/09/2026 às 10:03" obriga a fazer a conta de cabeça.
 */
export function rotuloDeRetencao(conversa: ConversaRetencao, agora: number): string {
  const prazo = prazoDeExclusao(conversa);
  if (prazo == null) return "Salva — não expira";

  const restante = prazo - agora;
  if (restante <= 0) return "Será apagada na próxima limpeza";
  if (restante < DIA_MS) return "Some em menos de 1 dia";

  const dias = Math.round(restante / DIA_MS);
  return dias === 1 ? "Some em 1 dia" : `Some em ${dias} dias`;
}

/**
 * Estado da conversa depois de marcar/desmarcar — as duas colunas mudam juntas e sempre.
 *
 * ⚠️ Marcar **limpa** `desmarcadaEm`: sem isso, marcar de novo uma conversa que já tinha sido
 * desmarcada deixaria a bomba-relógio de 1 dia armada por baixo da marcação, e ela sumiria mesmo
 * estando marcada — o pior tipo de bug de retenção, o que só aparece quando o dado já se foi.
 */
export function alternarFixada(fixar: boolean, agora: number): {
  fixada: boolean;
  desmarcadaEm: number | null;
} {
  return fixar ? { fixada: true, desmarcadaEm: null } : { fixada: false, desmarcadaEm: agora };
}
