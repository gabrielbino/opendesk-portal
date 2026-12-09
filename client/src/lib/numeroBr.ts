/**
 * Conversão de número em **pt-BR** para campos de digitação (vírgula decimal).
 *
 * Separado do componente para poder ser testado (ver `server/numeroBr.test.ts`) e reaproveitado
 * por qualquer campo numérico. Não formata milhar de propósito: é entrada de dados, não exibição
 * (para exibir, use `formatCurrency`/`formatNumber` de `@/lib/utils`).
 */

/** Número → texto pt-BR. `null` vira string vazia. */
export function paraTextoBr(v: number | null, casas?: number): string {
  if (v == null) return "";
  /* Com `casas`, completa os zeros à direita: 12 → "12,00". Serve para o campo ficar com o
     mesmo número de decimais que o valor terá no banco, em vez de "12" na tela e 12,00 gravado. */
  return (casas == null ? String(v) : v.toFixed(casas)).replace(".", ",");
}

/**
 * Texto pt-BR → número.
 *  • `null`      = campo vazio;
 *  • `undefined` = digitação **em andamento** (ex.: `"0,"`, `"-"`, `","`) — não emitir ainda.
 */
export function paraNumeroBr(texto: string): number | null | undefined {
  const t = texto.trim();
  if (t === "") return null;
  if (t === "," || t === "-" || t === "-,") return undefined;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Mantém só dígitos e UMA vírgula, limitando as casas decimais. Ponto digitado vira vírgula.
 * O sinal de menos sobrevive apenas na 1ª posição e apenas quando negativos são permitidos.
 */
export function sanitizarNumeroBr(bruto: string, decimais = 2, permiteNegativo = false): string {
  const negativo = permiteNegativo && bruto.trim().startsWith("-");
  let s = bruto.replace(/[^\d.,]/g, "").replace(/\./g, ",");
  const i = s.indexOf(",");
  if (i >= 0) {
    s = s.slice(0, i + 1) + s.slice(i + 1).replace(/,/g, "");
    const [inteira, decimal = ""] = s.split(",");
    s = decimais > 0 ? `${inteira},${decimal.slice(0, decimais)}` : inteira;
  }
  return negativo ? `-${s}` : s;
}
