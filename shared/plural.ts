/**
 * Concordância de número em pt-BR — para nunca mais escrever "item(ns)" nem "1 disponíveis".
 *
 * O padrão `(s)`/`(ns)` era usado no projeto para fugir da concordância, mas polui a frase justo
 * onde o operador lê o resultado de uma ação ("Excluir 4 item(ns) da precificação?"). Estas duas
 * funções resolvem os dois casos que aparecem na UI — e nos textos que o servidor gera (avisos do
 * sino, mensagens de WhatsApp), por isso moram em `shared/` (o cliente reexporta de
 * `client/src/lib/plural.ts`).
 *
 * **Zero vai no plural** ("0 itens"), como manda o português — só o 1 é singular. Vale para
 * contagens; se algum dia surgir um caso de "0 item" intencional, escreva a frase à mão.
 */

/** Só a palavra concordada — quando o número está em outro elemento (ex.: `<strong>4</strong>`). */
export function plural(n: number, singular: string, pluralForma: string): string {
  return n === 1 ? singular : pluralForma;
}

/** Número + palavra concordada: `contar(1, "item", "itens")` → "1 item"; `contar(4, …)` → "4 itens". */
export function contar(n: number, singular: string, pluralForma: string): string {
  return `${n} ${plural(n, singular, pluralForma)}`;
}
