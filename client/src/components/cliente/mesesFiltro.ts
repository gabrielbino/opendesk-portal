/**
 * Mês de um dia, para o filtro "por mês" dos painéis do cliente (boletos e notas). Aritmética de
 * TEXTO sobre o `DiaIso` — sem `Date`, então sem fuso: o dia 30/11 é de novembro em qualquer máquina.
 */

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** `"2026-11-27"` → `"2026-11"`; sem data, `null`. */
export function mesDoDia(dia: string | null | undefined): string | null {
  return dia && /^\d{4}-\d{2}/.test(dia) ? dia.slice(0, 7) : null;
}

/** `"2026-11"` → `"nov/2026"`. */
export function rotuloDoMes(mes: string): string {
  const [ano, m] = mes.split("-");
  return `${MESES[Number(m) - 1] ?? m}/${ano}`;
}
