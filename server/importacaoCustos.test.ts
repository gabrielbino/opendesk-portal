import { describe, expect, it } from "vitest";
import { COLUNAS_CUSTO, casarCustos, lerPlanilhaCustos } from "@shared/importacaoCustos";

/* Regras da importação de custos por planilha — compartilhada por Mapa de Compras e Formação de
   Preço (shared/importacaoCustos.ts). */

const catalogo = [
  { codigo: 13, ean: "7899095203532" },
  { codigo: 820, ean: "0789671420080" },
  { codigo: 77, ean: null },
];

describe("importação de custos — leitura", () => {
  it("acha as colunas pelo nome (acento e caixa não importam) e ignora as outras", () => {
    const r = lerPlanilhaCustos([
      ["Relatório de custos"],
      ["Produto", "CODIGO DO PRODUTO OU EAN", "custo"],
      ["Cisteil", 13, 6.5],
      ["", "", ""],
      ["Torsilax", "789671420080", "R$ 25,67"],
    ]);
    expect(r.erro).toBeUndefined();
    expect(r.linhas.map((l) => [l.linha, l.chave, l.custo])).toEqual([
      [3, "13", 6.5],
      [5, "789671420080", 25.67],
    ]);
  });

  it("sem as duas colunas, recusa o arquivo dizendo quais são", () => {
    expect(lerPlanilhaCustos([["EAN", "Preço"]]).erro).toContain(COLUNAS_CUSTO.chave);
  });

  it("zero, negativo e texto não são custo", () => {
    const { linhas } = lerPlanilhaCustos([
      [COLUNAS_CUSTO.chave, COLUNAS_CUSTO.custo],
      [1, 0],
      [2, -3],
      [3, "abc"],
    ]);
    expect(linhas.map((l) => l.custo)).toEqual([null, null, null]);
  });
});

describe("importação de custos — casamento", () => {
  it("casa pelo EAN (sem o zero que o Excel come) ou pelo código; separa o que não casa e o sem custo", () => {
    const { linhas } = lerPlanilhaCustos([
      [COLUNAS_CUSTO.chave, COLUNAS_CUSTO.custo],
      ["789671420080", "25,67"],
      [13, ""],
      [999999, 4],
      [77, "3,10"],
    ]);
    const r = casarCustos(linhas, catalogo);
    expect(r.custos).toEqual({ 820: 25.67, 77: 3.1 });
    expect(r.aplicados).toBe(2);
    expect(r.semCusto.map((l) => l.chave)).toEqual(["13"]);
    expect(r.naoEncontradas.map((l) => l.chave)).toEqual(["999999"]);
    expect(r.recusadas).toEqual([]);
  });

  it("chave repetida: a primeira ocorrência manda", () => {
    const { linhas } = lerPlanilhaCustos([
      [COLUNAS_CUSTO.chave, COLUNAS_CUSTO.custo],
      [13, 5],
      [13, 9],
    ]);
    expect(casarCustos(linhas, catalogo).custos).toEqual({ 13: 5 });
  });

  it("produto que o painel não aceita vira RECUSADA, não 'não encontrada' — o código está certo", () => {
    const { linhas } = lerPlanilhaCustos([
      [COLUNAS_CUSTO.chave, COLUNAS_CUSTO.custo],
      [13, 5],
      [820, 7],
    ]);
    const r = casarCustos(linhas, catalogo, (codigo) => codigo !== 13);
    expect(r.custos).toEqual({ 820: 7 });
    expect(r.recusadas.map((l) => l.chave)).toEqual(["13"]);
    expect(r.naoEncontradas).toEqual([]);
  });
});
