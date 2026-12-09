import { jsPDF } from "jspdf";
import { describe, expect, it } from "vitest";

import { FICHA_VAZIA, type Equipment } from "@shared/inventarioMapa";
import {
  COLUNAS_INVENTARIO,
  COLUNAS_INVENTARIO_PADRAO,
  colunasEscolhidas,
} from "@shared/inventarioRelatorio";
import { larguraDasColunas } from "@shared/pdfRelatorio";

const PC: Equipment = {
  id: "eq_1",
  tipo: "Computador",
  setorId: null,
  posicao: { x: 0, y: 0 },
  geral: {
    nome: "GUICHE-02",
    patrimonio: "1234",
    mac: "AA:BB",
    sistemaOperacional: "Windows 10",
    responsavel: "",
    departamento: "Fiscal",
    status: "Manutencao",
  },
  ficha: { ...FICHA_VAZIA, memoriaGB: 8 },
  perifericos: [
    { id: "p1", tipo: "Monitor", descricao: "LG 22", patrimonio: "99" },
    { id: "p2", tipo: "Nobreak", descricao: "", patrimonio: "" },
  ],
};

describe("Relatório do Mapa de Inventário — colunas", () => {
  it("o padrão são as 8 colunas que o relatório sempre teve", () => {
    expect(COLUNAS_INVENTARIO_PADRAO).toEqual([
      "nome", "patrimonio", "mac", "so", "responsavel", "departamento", "status", "perifericos",
    ]);
  });

  it("escolhidas saem na ordem do registro; chave desconhecida é ignorada", () => {
    expect(colunasEscolhidas(["ip", "x", "nome"]).map((c) => c.key)).toEqual(["nome", "ip"]);
  });

  it("🔒 sem nenhuma coluna válida volta ao padrão — relatório sem coluna não existe", () => {
    expect(colunasEscolhidas([]).map((c) => c.key)).toEqual(COLUNAS_INVENTARIO_PADRAO);
    expect(colunasEscolhidas(null).map((c) => c.key)).toEqual(COLUNAS_INVENTARIO_PADRAO);
    expect(colunasEscolhidas(["lixo"]).map((c) => c.key)).toEqual(COLUNAS_INVENTARIO_PADRAO);
  });

  it("texto das células: status com acento, periféricos numa linha, memória desconhecida vazia", () => {
    const t = (k: string, eq = PC) => COLUNAS_INVENTARIO.find((c) => c.key === k)!.texto(eq);
    expect(t("status")).toBe("Manutenção");
    expect(t("perifericos")).toBe("Monitor - LG 22 (99); Nobreak");
    expect(t("memoria")).toBe("8");
    expect(t("memoria", { ...PC, ficha: FICHA_VAZIA })).toBe("");
  });

  it("chaves únicas", () => {
    const chaves = COLUNAS_INVENTARIO.map((c) => c.key);
    expect(new Set(chaves).size).toBe(chaves.length);
  });
});

describe("PDF padrão — cada célula em uma linha", () => {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

  it("🔒 as colunas cabem na largura e cada uma comporta o maior texto dela na letra escolhida", () => {
    const cab = ["Nome", "Descrição"];
    const corpo = [["A", "TEXTO MÉDIO DE UMA DESCRIÇÃO"], ["BBBBBB", "X"]];
    const { letra, larguras } = larguraDasColunas(doc, cab, corpo, 277);
    expect(letra).toBe(8);
    expect(larguras.reduce((a, b) => a + b, 0)).toBeCloseTo(277, 5);
    doc.setFontSize(letra);
    expect(larguras[1]).toBeGreaterThan(doc.getTextWidth("TEXTO MÉDIO DE UMA DESCRIÇÃO"));
  });

  it("texto que não cabe nem na letra mínima: a letra para em 4,5 e as largas são aparadas no espaço", () => {
    const longo = "X".repeat(400);
    const { letra, larguras } = larguraDasColunas(doc, ["Curta", "Longa", "Longa 2"], [["1", longo, longo]], 277);
    expect(letra).toBe(4.5);
    expect(larguras.reduce((a, b) => a + b, 0)).toBeCloseTo(277, 5);
    expect(larguras[1]).toBeCloseTo(larguras[2], 5);
    expect(larguras[0]).toBeLessThan(larguras[1]);
  });
});
