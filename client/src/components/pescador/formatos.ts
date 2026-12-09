/** Formatadores do Pescador (Triagem, modal do produto e comparativo). "—" é o vazio de toda tabela. */

export const brl = (n: number | null | undefined) =>
  n == null || Number.isNaN(Number(n))
    ? "—"
    : Number(n).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

export const intFmt = (n: number | null | undefined) =>
  n == null || Number.isNaN(Number(n)) ? "—" : Number(n).toLocaleString("pt-BR");

export const dec = (n: number | null | undefined, digits = 2) =>
  n == null || Number.isNaN(Number(n))
    ? "—"
    : Number(n).toLocaleString("pt-BR", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });

/** Percentual com 2 casas (o padrão da Formação de Preço) — vazio vira "—" (nunca "—%"). */
export const pct = (n: number | null | undefined, digits = 2) =>
  n == null || Number.isNaN(Number(n)) ? "—" : `${dec(n, digits)}%`;

/** Cor contextual da MC% (limites definidos pela área): <10% vermelho, 10–12,5% âmbar, >12,5% verde. */
export function corMc(perc: number | null): string {
  if (perc == null) return "";
  if (perc < 10) return "text-rose-600 font-semibold";
  if (perc <= 12.5) return "text-amber-600";
  return "text-emerald-700";
}
