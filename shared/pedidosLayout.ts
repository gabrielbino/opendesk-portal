/**
 * Réguas do painel Pedidos por Layout compartilhadas entre a TELA e a IMAGEM do aviso de recebimento
 * (shared/avisoRecebimento.ts) — as duas mostram o índice de corte e o mesmo "corte alto", e duas
 * cópias do limite divergiriam na primeira mudança.
 */

/** Limiar (%) a partir do qual o índice de corte é considerado "alto" (card Atenção e faixa da imagem). */
export const CORTE_ALTO = 20;

/** Taxa de corte = cortados ÷ (aceitos + cortados), em %. Serve p/ qtd OU valor. */
export const taxaCorte = (aceito: number, cortado: number): number => {
  const total = aceito + cortado;
  return total > 0 ? (cortado / total) * 100 : 0;
};
