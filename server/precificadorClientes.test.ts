import { describe, expect, it } from "vitest";

import {
  apenasDigitos,
  casaCliente,
  normalizarBusca,
  type ClienteIndexado,
} from "./precificadorFontes";

/**
 * Busca de clientes do Precificador. A base tem **mais de 10 mil linhas** e é cheia de acento e de
 * razões sociais parecidas ("… - MATRIZ" / "… - FILIAL"), então o casamento precisa aceitar o jeito
 * como o operador digita: sem acento, por código, ou colando o CNPJ com máscara.
 */

/**
 * Monta a linha indexada do mesmo jeito que `listarClientes` faz na carga: a tela recebe só
 * código + razão social; o CNPJ fica no índice do servidor, apenas para a busca.
 */
function indexar(codigo: number, nome: string, cnpj: string): ClienteIndexado {
  return {
    opcao: { codigo, descricao: nome },
    texto: normalizarBusca(nome),
    cnpj,
    codigo: String(codigo),
  };
}

const DEMOFARMA = indexar(10, "FARMACIA DEMOFARMA LTDA - MATRIZ", "09052033000150");
const SAO_JOSE = indexar(1234, "DROGARIA SÃO JOSÉ LTDA", "11222333000144");

describe("normalizarBusca", () => {
  it("tira acento e caixa", () => {
    expect(normalizarBusca("FARMÁCIA SÃO JOSÉ")).toBe("farmacia sao jose");
    expect(normalizarBusca("Chapecó")).toBe("chapeco");
  });

  it("aceita nulo/indefinido sem quebrar", () => {
    expect(normalizarBusca(null)).toBe("");
    expect(normalizarBusca(undefined)).toBe("");
  });
});

describe("apenasDigitos", () => {
  it("limpa a máscara do CNPJ", () => {
    expect(apenasDigitos("09.052.033/0001-50")).toBe("09052033000150");
  });
});

describe("casaCliente", () => {
  it("termo vazio devolve tudo (prévia da lista)", () => {
    expect(casaCliente("", DEMOFARMA)).toBe(true);
    expect(casaCliente("   ", DEMOFARMA)).toBe(true);
  });

  it("acha pela razão social ignorando acento", () => {
    expect(casaCliente("sao jose", SAO_JOSE)).toBe(true);
    expect(casaCliente("SÃO JOSÉ", SAO_JOSE)).toBe(true);
    expect(casaCliente("drogaria", SAO_JOSE)).toBe(true);
    expect(casaCliente("jose", SAO_JOSE)).toBe(true);
  });

  it("casa palavras fora de ordem (todas precisam existir)", () => {
    expect(casaCliente("jose drogaria", SAO_JOSE)).toBe(true);
    expect(casaCliente("drogaria DEMOFARMA", SAO_JOSE)).toBe(false);
  });

  it("NÃO busca por cidade — ela não vai no payload nem no índice", () => {
    expect(casaCliente("piratuba", DEMOFARMA)).toBe(false);
  });

  it("o payload leva só código e razão social (sem CNPJ, sem cidade)", () => {
    expect(DEMOFARMA.opcao).toEqual({ codigo: 10, descricao: "FARMACIA DEMOFARMA LTDA - MATRIZ" });
    expect(DEMOFARMA.opcao).not.toHaveProperty("detalhe");
  });

  it("acha pelo código", () => {
    expect(casaCliente("1234", SAO_JOSE)).toBe(true);
    expect(casaCliente("10", DEMOFARMA)).toBe(true);
  });

  it("acha pelo CNPJ, com ou sem máscara", () => {
    expect(casaCliente("09052033000150", DEMOFARMA)).toBe(true);
    expect(casaCliente("09.052.033/0001-50", DEMOFARMA)).toBe(true);
    expect(casaCliente("052033", DEMOFARMA)).toBe(true); // trecho do meio
  });

  it("não confunde CNPJ de um com o outro", () => {
    expect(casaCliente("09052033000150", SAO_JOSE)).toBe(false);
  });

  it("termo que não existe não casa", () => {
    expect(casaCliente("Beta", DEMOFARMA)).toBe(false);
  });

  it("distingue MATRIZ de FILIAL pelo próprio texto", () => {
    const filial = indexar(11, "FARMACIA DEMOFARMA LTDA - FILIAL", "09052033000230");
    expect(casaCliente("DEMOFARMA matriz", DEMOFARMA)).toBe(true);
    expect(casaCliente("DEMOFARMA matriz", filial)).toBe(false);
    expect(casaCliente("DEMOFARMA filial", filial)).toBe(true);
  });
});

describe("desempenho com base grande", () => {
  it("filtra 10 mil linhas indexadas em poucos milissegundos", () => {
    const base: ClienteIndexado[] = Array.from({ length: 10_000 }, (_, i) =>
      indexar(i + 1, `FARMACIA EXEMPLO ${i} LTDA`, String(i).padStart(14, "0")),
    );
    const inicio = performance.now();
    const achados = base.filter((c) => casaCliente("exemplo 4242", c));
    const ms = performance.now() - inicio;
    expect(achados).toHaveLength(1);
    // Folga grande: o objetivo é travar regressão (ex.: normalizar dentro do laço).
    expect(ms).toBeLessThan(150);
  });
});
