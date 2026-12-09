/**
 * CNPJ: só dígitos, validação pelos dígitos verificadores e formatação.
 *
 * Saiu de `shared/repasses.ts` quando o Pescador passou a exibir o CNPJ do cliente do pedido
 * (set/2026) — segundo consumidor, então camada própria em vez de um módulo importar do outro.
 */

export const soDigitos = (v: string) => v.replace(/\D/g, "");

function digitoVerificador(base: string, pesos: number[]): number {
  const soma = pesos.reduce((acc, peso, i) => acc + Number(base[i]) * peso, 0);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** CNPJ com 14 dígitos e os dois verificadores certos (aceita com ou sem pontuação). */
export function cnpjValido(valor: string): boolean {
  const d = soDigitos(valor);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const pesos = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = digitoVerificador(d, pesos);
  const d2 = digitoVerificador(d.slice(0, 12) + d1, [6, ...pesos]);
  return d.endsWith(`${d1}${d2}`);
}

/**
 * Máscara PROGRESSIVA para campo de digitação: formata o que já foi digitado ("11.222.3") e corta
 * em 14 dígitos. Diferente de `formatarCnpj`, que só formata o CNPJ completo.
 */
export function mascaraCnpj(valor: string): string {
  return soDigitos(valor)
    .slice(0, 14)
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

/** `"09589145000225"` → `"09.589.145/0002-25"`. Sem 14 dígitos, volta como veio. */
export function formatarCnpj(valor: string): string {
  const d = soDigitos(valor);
  return d.length === 14
    ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
    : valor;
}
