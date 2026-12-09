import { describe, expect, it } from "vitest";

import { paraNumeroBr, paraTextoBr, sanitizarNumeroBr } from "@/lib/numeroBr";

/**
 * Regras de digitação de número em pt-BR (usadas pelo `NumericInput`).
 * O caso que motivou tudo: digitar "0,2" / "2,50" / "0,20" sem o campo comer a vírgula.
 */

describe("paraNumeroBr", () => {
  it("vazio é null (campo limpo)", () => {
    expect(paraNumeroBr("")).toBeNull();
    expect(paraNumeroBr("   ")).toBeNull();
  });

  it("digitação em andamento não vira número (não emite ainda)", () => {
    expect(paraNumeroBr(",")).toBeUndefined();
    expect(paraNumeroBr("-")).toBeUndefined();
    expect(paraNumeroBr("abc")).toBeUndefined();
  });

  it("converte decimal com vírgula", () => {
    expect(paraNumeroBr("0,2")).toBe(0.2);
    expect(paraNumeroBr("0,20")).toBe(0.2);
    expect(paraNumeroBr("2,50")).toBe(2.5);
    expect(paraNumeroBr("12,5")).toBe(12.5);
  });

  it("'0,' já vale zero (mas o campo mantém a vírgula na tela)", () => {
    expect(paraNumeroBr("0,")).toBe(0);
  });

  it("aceita inteiro e negativo", () => {
    expect(paraNumeroBr("4")).toBe(4);
    expect(paraNumeroBr("-3,5")).toBe(-3.5);
  });
});

describe("paraTextoBr — casas fixas", () => {
  it("completa os zeros à direita quando as casas são informadas", () => {
    expect(paraTextoBr(12, 2)).toBe("12,00");
    expect(paraTextoBr(6.7, 2)).toBe("6,70");
    expect(paraTextoBr(6.676, 2)).toBe("6,68"); // arredonda, não trunca
    /* ⚠️ Meio exato depende da representação binária: o literal 6.675 é 6,67499… e cai para baixo,
       enquanto 4,45 × 1,5 (mesmo "6,675" na conta real) é 6,67500…1 e sobe. O importante é que a
       exibição e o `arredondar` do shared usem a MESMA regra — e usam. */
    expect(paraTextoBr(6.675, 2)).toBe("6,67");
    expect(paraTextoBr(4.45 * 1.5, 2)).toBe("6,68");
    expect(paraTextoBr(-3.5, 2)).toBe("-3,50");
  });

  it("vazio continua vazio", () => {
    expect(paraTextoBr(null, 2)).toBe("");
  });

  it("sem casas, mantém o comportamento antigo", () => {
    expect(paraTextoBr(12)).toBe("12");
  });
});

describe("paraTextoBr", () => {
  it("usa vírgula como separador", () => {
    expect(paraTextoBr(0.2)).toBe("0,2");
    expect(paraTextoBr(2.5)).toBe("2,5");
    expect(paraTextoBr(-3.5)).toBe("-3,5");
  });

  it("null vira string vazia", () => {
    expect(paraTextoBr(null)).toBe("");
  });

  it("zero não é tratado como vazio", () => {
    expect(paraTextoBr(0)).toBe("0");
  });
});

describe("sanitizarNumeroBr", () => {
  it("preserva a vírgula durante a digitação", () => {
    expect(sanitizarNumeroBr("0,")).toBe("0,");
    expect(sanitizarNumeroBr("0,2")).toBe("0,2");
    expect(sanitizarNumeroBr("2,50")).toBe("2,50");
  });

  it("ponto digitado vira vírgula", () => {
    expect(sanitizarNumeroBr("2.50")).toBe("2,50");
  });

  it("mantém só a primeira vírgula", () => {
    expect(sanitizarNumeroBr("1,2,3")).toBe("1,23");
  });

  it("limita as casas decimais", () => {
    expect(sanitizarNumeroBr("1,2345")).toBe("1,23");
    expect(sanitizarNumeroBr("1,2345", 3)).toBe("1,234");
    expect(sanitizarNumeroBr("1,99", 0)).toBe("1");
  });

  it("descarta letras e símbolos", () => {
    expect(sanitizarNumeroBr("R$ 2,50")).toBe("2,50");
    expect(sanitizarNumeroBr("12,5%")).toBe("12,5");
  });

  it("só aceita o sinal de menos quando permitido, e na 1ª posição", () => {
    expect(sanitizarNumeroBr("-3,5")).toBe("3,5");            // negativo não permitido (padrão)
    expect(sanitizarNumeroBr("-3,5", 2, true)).toBe("-3,5");  // permitido
    expect(sanitizarNumeroBr("3-5", 2, true)).toBe("35");     // menos no meio é descartado
  });
});

describe("ida e volta (o que o campo faz a cada tecla)", () => {
  const digitar = (texto: string) => paraNumeroBr(sanitizarNumeroBr(texto));

  it("20 centavos", () => {
    expect(digitar("0,20")).toBe(0.2);
  });

  it("sequência de teclas de '2,50' nunca perde a vírgula", () => {
    expect(sanitizarNumeroBr("2")).toBe("2");
    expect(sanitizarNumeroBr("2,")).toBe("2,");
    expect(sanitizarNumeroBr("2,5")).toBe("2,5");
    expect(sanitizarNumeroBr("2,50")).toBe("2,50");
    expect(digitar("2,50")).toBe(2.5);
  });

  it("o zero à direita sobrevive no texto, mesmo valendo 2,5", () => {
    const texto = sanitizarNumeroBr("2,50");
    expect(texto).toBe("2,50");
    expect(paraNumeroBr(texto)).toBe(2.5);
    // paraTextoBr(2.5) seria "2,5" — por isso o componente NÃO reescreve o texto enquanto digita.
    expect(paraTextoBr(2.5)).toBe("2,5");
  });
});
