import { describe, expect, it } from "vitest";

import {
  COLUNAS_OCULTAS_PADRAO,
  COLUNAS_PRODUTOS,
  SEM_LINHA,
  aplicarEstoque,
  naAba,
  aplicarFiltroProdutos,
  casaBuscaProduto,
  categoriaDaLinha,
  colunasParaExportar,
  descreverFiltros,
  lerProdutosERP,
  resumoProdutos,
  textoDaColunaProduto,
} from "@shared/produtosERP";

/* Linha real da 1064 (30/11/2026), resumida. */
const BRONTEK = {
  Cod_Produto: 1,
  Descricao: "BRONTEK XAROPE PED 5MG 120ML (ACEBROFILINA)",
  Fabricante: 22,
  Linha: "MEDICAMENTOS GRP 60",
  SubLinha: "SIMILAR",
  Principio: "ACEBROFILINA",
  Cod_Barra: "7899095203600",
  Cod_NCM: "30049039",
  Unidade_Venda: "UN",
  Caixa_Fechada: 24,
  Preco_Venda: 0,
  Sta_AbcValFat: "F",
  Controlado: 0,
  Prc_Fabric17: 20.88,
  Prc_MaxCon17: 28.78,
  Prc_Fabric175: 0,
};
const NOMES = new Map([[22, "GEOLAB-SIM"], [7, "NESTLE"]]);
const ler = (linhas: Record<string, unknown>[]) => lerProdutosERP(linhas, NOMES);

describe("Produtos ERP — leitura da 1064", () => {
  it("normaliza a linha: fabricante pelo NOME do cadastro (a 1064 traz só o código), preços por alíquota", () => {
    const [p] = ler([BRONTEK]);
    expect(p).toMatchObject({
      codigo: 1, fabricanteCodigo: 22, fabricante: "GEOLAB-SIM", linha: "MEDICAMENTOS GRP 60",
      categoria: "Medicamento", ean: "7899095203600", caixa: 24, controlado: false,
    });
    expect([p.pf["17"], p.pmc["17"], p.pf["175"]]).toEqual([20.88, 28.78, 0]);
  });

  it("fabricante sem nome no cadastro aparece pelo código, não some do filtro", () => {
    const [p] = ler([{ ...BRONTEK, Fabricante: 999 }]);
    expect(p.fabricante).toBe("Fabricante 999");
  });

  it("linha sem código de produto é descartada", () => {
    expect(ler([{ ...BRONTEK, Cod_Produto: null }])).toEqual([]);
  });
});

describe("Produtos ERP — categoria pela linha", () => {
  it("🔒 o começo do nome decide; o 'GRP 60/28/63' não muda a categoria", () => {
    expect(categoriaDaLinha("MEDICAMENTOS GRP 28")).toBe("Medicamento");
    expect(categoriaDaLinha("ALIMENTO GRP 63")).toBe("Alimento");
    expect(categoriaDaLinha("ALIMENTO")).toBe("Alimento");
    expect(categoriaDaLinha("PERFUMARIA GRP 60")).toBe("Perfumaria");
    expect(categoriaDaLinha("ACESSORIOS GRP 28")).toBe("Acessórios");
    expect(categoriaDaLinha("ACESSÓRIOS")).toBe("Acessórios");
    expect(categoriaDaLinha("BRINDE GRP 28")).toBe("Outros");
    expect(categoriaDaLinha("AMOSTRA")).toBe("Outros");
    expect(categoriaDaLinha("")).toBe("Sem linha");
    expect(categoriaDaLinha(null)).toBe("Sem linha");
  });
});

describe("Produtos ERP — filtros e busca", () => {
  const produtos = ler([
    BRONTEK,
    { ...BRONTEK, Cod_Produto: 2, Fabricante: 7, Linha: "ALIMENTO GRP 63", Descricao: "NAN 400G", Principio: "" },
    { ...BRONTEK, Cod_Produto: 3, Linha: "", Descricao: "SEM LINHA" },
  ]);
  const nenhum = { fabricantes: [], linhas: [], categorias: [] };

  it("fabricante E linha E categoria; vazio não filtra", () => {
    expect(aplicarFiltroProdutos(produtos, nenhum)).toHaveLength(3);
    expect(aplicarFiltroProdutos(produtos, { ...nenhum, fabricantes: ["GEOLAB-SIM"] }).map((p) => p.codigo)).toEqual([1, 3]);
    expect(aplicarFiltroProdutos(produtos, { ...nenhum, categorias: ["Alimento"] }).map((p) => p.codigo)).toEqual([2]);
    expect(aplicarFiltroProdutos(produtos, { ...nenhum, linhas: [SEM_LINHA] }).map((p) => p.codigo)).toEqual([3]);
    expect(aplicarFiltroProdutos(produtos, { fabricantes: ["NESTLE"], linhas: [], categorias: ["Medicamento"] })).toEqual([]);
  });

  it("busca por código, descrição, princípio, fabricante ou EAN, sem acento e sem caixa", () => {
    const [b] = produtos;
    expect(casaBuscaProduto(b, "acebrofilína")).toBe(true);
    expect(casaBuscaProduto(b, "geolab")).toBe(true);
    expect(casaBuscaProduto(b, "7899095203600")).toBe(true);
    expect(casaBuscaProduto(b, "nan")).toBe(false);
    expect(casaBuscaProduto(b, "  ")).toBe(true);
  });

  it("resumo: produtos, fabricantes, medicamentos e alimentos", () => {
    expect(resumoProdutos(produtos)).toMatchObject({ produtos: 3, fabricantes: 2, medicamentos: 1, alimentos: 1 });
  });
});

describe("Produtos ERP — colunas, Excel e PDF como a tela", () => {
  it("🔒 exportação na ORDEM da tela e só as visíveis; desconhecida ou repetida é ignorada", () => {
    expect(colunasParaExportar(["ean", "codigo", "ean", "x"]).map((c) => c.key)).toEqual(["ean", "codigo"]);
  });

  it("sem coluna válida volta às visíveis por padrão (as 16 primeiras do registro)", () => {
    const padrao = colunasParaExportar(undefined).map((c) => c.key);
    expect(padrao).toHaveLength(16);
    expect(padrao.slice(-2)).toEqual(["estoqueSC", "estoqueRS"]);
    expect(padrao.slice(0, 3)).toEqual(["codigo", "descricao", "fabricante"]);
    expect(padrao.some((k) => COLUNAS_OCULTAS_PADRAO.includes(k))).toBe(false);
  });

  it("toda coluna do registro tem chave única, e todo PF/PMC das 12 alíquotas existe", () => {
    const chaves = COLUNAS_PRODUTOS.map((c) => c.key);
    expect(new Set(chaves).size).toBe(chaves.length);
    expect(chaves.filter((k) => k.startsWith("pf"))).toHaveLength(12);
    expect(chaves.filter((k) => k.startsWith("pmc"))).toHaveLength(12);
  });

  it("texto exibido: moeda com 2 casas, controlado como Sim/Não, PF 17,5% rotulado com vírgula", () => {
    const [p] = ler([{ ...BRONTEK, Controlado: 1 }]);
    expect(textoDaColunaProduto(p, "pf17")).toBe("20,88");
    expect(textoDaColunaProduto(p, "controlado")).toBe("Sim");
    expect(COLUNAS_PRODUTOS.find((c) => c.key === "pf175")?.rotulo).toBe("PF 17,5%");
  });

  it("descrição dos filtros para o cabeçalho do PDF", () => {
    expect(descreverFiltros({ fabricantes: [], linhas: [], categorias: [] })).toBe("Sem filtros — todos os produtos");
    expect(descreverFiltros({ fabricantes: ["A", "B", "C", "D"], linhas: [], categorias: ["Alimento"], busca: "nan" })).toBe(
      'Fabricante: A, B, C e mais 1 · Categoria: Alimento · Busca: "nan"',
    );
  });
});

describe("Produtos Cadastrados — SC × RS pelo estoque", () => {
  const produtos = aplicarEstoque(
    ler([
      BRONTEK,
      { ...BRONTEK, Cod_Produto: 2 },
      { ...BRONTEK, Cod_Produto: 3 },
      { ...BRONTEK, Cod_Produto: 4 },
    ]),
    new Map([[1, 10], [2, 5]]),
    new Map([[1, 3], [3, 7]]),
  );
  const daAba = (aba: "SC" | "RS" | "UNIFICADO") => produtos.filter((p) => naAba(p, aba)).map((p) => p.codigo);

  it("🔒 SC = com estoque em SC; RS = com estoque no RS; Unificado = todos, inclusive sem estoque", () => {
    expect(daAba("SC")).toEqual([1, 2]);
    expect(daAba("RS")).toEqual([1, 3]);
    expect(daAba("UNIFICADO")).toEqual([1, 2, 3, 4]);
  });

  it("estoque de cada estado na coluna; sem estoque fica vazio, não zero", () => {
    expect([produtos[0].estoqueSC, produtos[0].estoqueRS]).toEqual([10, 3]);
    expect([produtos[3].estoqueSC, produtos[3].estoqueRS]).toEqual([null, null]);
    expect(textoDaColunaProduto(produtos[3], "estoqueSC")).toBe("");
  });

  it("a aba entra na descrição dos filtros do PDF", () => {
    expect(descreverFiltros({ fabricantes: [], linhas: [], categorias: [], aba: "RS" })).toBe("Com estoque em RS");
    expect(descreverFiltros({ fabricantes: [], linhas: [], categorias: [], aba: "UNIFICADO" })).toBe("Sem filtros — todos os produtos");
  });
});
