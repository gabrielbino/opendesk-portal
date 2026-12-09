/**
 * Conversão de número em formato brasileiro — camada **compartilhada**.
 *
 * Mora aqui, e não em `server/erpQueries.ts` (onde nasceu, para ler as respostas da API do ERP),
 * porque as regras puras que rodam nas DUAS pontas precisam dela: a leitura da planilha de preços do
 * Precificador (`shared/precificadorImportacao.ts`) converte o que o operador digitou no Excel, e
 * `shared` não pode importar de `server`. Duplicar a função seria criar duas definições de "o que é
 * um número" no mesmo projeto.
 */

/**
 * "9,5" → 9.5 · "192,63157" → 192.63157 · "1.234,56" → 1234.56 · "" → null.
 *
 * A vírgula é o sinal de que o texto está em pt-BR: havendo vírgula, os pontos são separador de
 * milhar e saem. Sem vírgula, o ponto é decimal (é como a API devolve) e o texto vai direto ao
 * `Number` — por isso "1234.56" e "1234,56" dão o mesmo resultado, e "1.234" dá 1.234 (mil duzentos
 * e trinta e quatro só com a vírgula presente).
 */
export function parseNumeroBr(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  let s = String(value).trim();
  if (!s) return null;
  if (s.includes(",")) {
    // Vírgula é decimal → pontos são separador de milhar.
    s = s.replace(/\./g, "").replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
