import { describe, expect, it } from "vitest";
import {
  consolidarEstoque,
  estabelecimentoDaApi,
  filtrarPorSituacao,
  lerLinhasEstoque,
  linhasResumo,
  mapearColunas,
  normalizarNomeColuna,
  percentualQuarentena,
  quarentenaPorEstabelecimento,
  topQuarentena,
  totalizarEstoque,
  unitario,
  type LinhaEstoqueApi,
} from "@shared/relatoriosEstoque";

/* Linhas reais da 1048 (19/10/2026), produto 1 nas duas empresas (`fantasia` ilustrativo). */
const BRONTEK_SC = {
  vl_quar_cm: 39.96, codigo: 1, qt_total: 51, qt_disponivel: 45, Cod_EAN: "7899095203600", vl_disp_cm: 299.7, qt_quarentena: 6,
  vl_total_vv: 1064.88, vl_disp_vv: 939.6, vl_quar_vv: 125.28, empresa: "SC", vl_total_cm: 339.66,
  descricao: "BRONTEK XAROPE PED 5MG 120ML (ACEBROFILINA)", fantasia: "BRAERP",
};
const BRONTEK_RS = {
  vl_quar_cm: 126.72, codigo: 1, qt_total: 39, qt_disponivel: 21, Cod_EAN: "7899095203600", vl_disp_cm: 147.84, qt_quarentena: 18,
  vl_total_vv: 804.18, vl_disp_vv: 433.02, vl_quar_vv: 371.16, empresa: "RS", vl_total_cm: 274.56,
  descricao: "BRONTEK XAROPE PED 5MG 120ML (ACEBROFILINA)", fantasia: "BRAERP",
};

function ler(linhas: Record<string, unknown>[]) {
  const { mapa, faltando } = mapearColunas(Object.keys(linhas[0]));
  expect(faltando).toEqual([]);
  return lerLinhasEstoque(linhas, mapa);
}

const linha = (p: Partial<LinhaEstoqueApi> & { codigo: number }): LinhaEstoqueApi => ({
  estabelecimento: "SC",
  produto: `Produto ${p.codigo}`,
  fabricante: "",
  ean: "",
  qtdTotal: 0,
  qtdDisponivel: 0,
  qtdQuarentena: 0,
  custoTotal: 0,
  custoDisponivel: 0,
  custoQuarentena: 0,
  vendaTotal: 0,
  vendaDisponivel: 0,
  vendaQuarentena: 0,
  ...p,
});

describe("leitura da 1048", () => {
  it("casa as colunas reais, ignorando caixa, acento, espaço, _ e BOM", () => {
    expect(normalizarNomeColuna("﻿Qtd Disponível")).toBe("qtddisponivel");
    expect(mapearColunas(["﻿empresa", "CODIGO", ...Object.keys(BRONTEK_SC).filter((c) => c !== "empresa" && c !== "codigo")]).faltando).toEqual([]);
  });

  /* 🔒 Trava: o disponível NÃO vem pronto — é qt_total − qt_quarentena. Ler qt_total como
     disponível contaria a quarentena duas vezes, com números plausíveis na tela. */
  it("lê as três quantidades e os valores como a consulta manda (sem multiplicar nem subtrair)", () => {
    const { linhas } = ler([BRONTEK_SC]);
    expect(linhas[0]).toMatchObject({
      estabelecimento: "SC", codigo: 1, ean: "7899095203600", fabricante: "BRAERP",
      qtdTotal: 51, qtdDisponivel: 45, qtdQuarentena: 6,
      custoTotal: 339.66, custoDisponivel: 299.7, custoQuarentena: 39.96,
      vendaTotal: 1064.88, vendaDisponivel: 939.6, vendaQuarentena: 125.28,
    });
  });

  /* 🔒 Trava: o disponível vem de `qt_disponivel`, não de `qt_total` — trocar os dois contaria a
     quarentena duas vezes, com números plausíveis na tela. */
  it("disponível é a coluna própria, não o total", () => {
    const { linhas } = ler([{ ...BRONTEK_SC, qt_disponivel: 7 }]);
    expect(linhas[0].qtdDisponivel).toBe(7);
  });

  /* 🔒 Trava: coluna de valor faltando tem de ser APONTADA, não virar zero — zeraria um card
     inteiro com cara de estoque vazio. */
  it("aponta os obrigatórios que faltam em vez de supor zero", () => {
    expect(mapearColunas(["empresa", "codigo", "qt_total", "qt_quarentena", "vl_disp_cm"]).faltando).toEqual([
      "qtdDisponivel", "custoTotal", "custoQuarentena", "vendaTotal", "vendaDisponivel", "vendaQuarentena",
    ]);
  });

  it("reconhece o estabelecimento por sigla ou código, e só esses", () => {
    expect(["SC", "sc", " SC ", 1, "1"].map(estabelecimentoDaApi)).toEqual(["SC", "SC", "SC", "SC", "SC"]);
    expect(["RS", 2].map(estabelecimentoDaApi)).toEqual(["RS", "RS"]);
    expect(["PR", 3, "", null].map(estabelecimentoDaApi)).toEqual([null, null, null, null]);
  });

  /* 🔒 Trava: linha de empresa desconhecida não some calada — volta para virar erro. */
  it("descarta linha sem código e devolve a empresa desconhecida", () => {
    const { linhas, estabelecimentosDesconhecidos } = ler([
      BRONTEK_SC,
      { ...BRONTEK_SC, codigo: null },
      { ...BRONTEK_SC, codigo: 9, empresa: "PR" },
    ]);
    expect(linhas.map((l) => l.codigo)).toEqual([1]);
    expect(estabelecimentosDesconhecidos).toEqual(["PR"]);
  });
});

describe("consolidação", () => {
  it("a aba de uma empresa só enxerga as linhas dela", () => {
    const { linhas } = ler([BRONTEK_SC, BRONTEK_RS]);
    expect(consolidarEstoque(linhas, ["SC"])[0]).toMatchObject({ qtdDisponivel: 45, custoDisponivel: 299.7, estabelecimentos: ["SC"] });
    expect(consolidarEstoque(linhas, ["RS"])[0]).toMatchObject({ qtdDisponivel: 21, custoDisponivel: 147.84, estabelecimentos: ["RS"] });
  });

  /* 🔒 Trava: o Unificado soma os VALORES de cada empresa (custos diferentes: 6,66 em SC, 7,04 em
     RS). Quantidade somada × um custo só daria outro número com a tela respondendo normalmente. */
  it("Unificado soma quantidades e valores das duas empresas", () => {
    const { linhas } = ler([BRONTEK_SC, BRONTEK_RS]);
    const [i] = consolidarEstoque(linhas, ["SC", "RS"]);
    expect(i).toMatchObject({
      estabelecimentos: ["RS", "SC"],
      qtdTotal: 90, qtdDisponivel: 66, qtdQuarentena: 24, custoTotal: 614.22, vendaTotal: 1869.06,
      custoDisponivel: 447.54, custoQuarentena: 166.68, vendaDisponivel: 1372.62, vendaQuarentena: 496.44,
    });
  });

  it("descarta produto sem estoque nenhum", () => {
    expect(consolidarEstoque([linha({ codigo: 1 })], ["SC"])).toEqual([]);
  });

  it("totais e resumo batem com a soma dos itens", () => {
    const itens = consolidarEstoque(
      [
        linha({ codigo: 1, qtdTotal: 3, qtdDisponivel: 3, custoTotal: 0.3, custoDisponivel: 0.3, vendaTotal: 0.6, vendaDisponivel: 0.6 }),
        linha({ codigo: 2, qtdTotal: 4, qtdQuarentena: 4, custoTotal: 4.4, custoQuarentena: 4.4, vendaTotal: 8, vendaQuarentena: 8 }),
      ],
      ["SC"],
    );
    const t = totalizarEstoque(itens);
    expect(t).toMatchObject({ produtos: 2, produtosEmQuarentena: 1, qtdDisponivel: 3, qtdQuarentena: 4, custoDisponivel: 0.3, custoQuarentena: 4.4 });
    expect(linhasResumo(t)[1]).toEqual(["Total", 7, 4.7, 8.6]);
    expect(filtrarPorSituacao(itens, "quarentena").map((i) => i.codigo)).toEqual([2]);
  });
});

describe("detalhe por estabelecimento (modal do produto)", () => {
  it("o Unificado guarda cada empresa separada e o total bate com a soma", () => {
    const { linhas } = ler([BRONTEK_SC, BRONTEK_RS]);
    const [i] = consolidarEstoque(linhas, ["SC", "RS"]);
    expect(i.porEstabelecimento.map((p) => [p.estabelecimento, p.qtdDisponivel, p.custoQuarentena])).toEqual([
      ["RS", 21, 126.72],
      ["SC", 45, 39.96],
    ]);
    const soma = i.porEstabelecimento.reduce((s, p) => s + p.custoDisponivel, 0);
    expect(soma).toBeCloseTo(i.custoDisponivel, 2);
  });

  it("% em quarentena é sobre as unidades do total, e unitário sem quantidade é indefinido", () => {
    expect(percentualQuarentena({ qtdTotal: 51, qtdQuarentena: 6 })).toBeCloseTo(11.76, 2);
    expect(percentualQuarentena({ qtdTotal: 0, qtdQuarentena: 0 })).toBeNull();
    expect(unitario(299.7, 45)).toBeCloseTo(6.66, 2);
    expect(unitario(10, 0)).toBeNull();
  });
});

describe("top 5 da quarentena", () => {
  const itens = consolidarEstoque(
    [
      linha({ codigo: 1, produto: "A", fabricante: "F1", qtdTotal: 10, qtdQuarentena: 10, custoQuarentena: 100 }),
      linha({ codigo: 2, produto: "B", fabricante: "F1", qtdTotal: 5, qtdQuarentena: 5, custoQuarentena: 300 }),
      linha({ codigo: 3, produto: "C", fabricante: "F2", qtdTotal: 99, qtdQuarentena: 99, custoQuarentena: 350 }),
      linha({ codigo: 4, produto: "D", fabricante: "F3", qtdTotal: 8, qtdDisponivel: 8, custoDisponivel: 9999 }),
    ],
    ["SC"],
  );

  /* 🔒 Trava: o ranking é pelo CUSTO em quarentena, não pela quantidade — senão o produto C (99 un.
     baratas) e o fabricante F2 passariam à frente com dinheiro parado menor. */
  it("ordena fabricantes por custo somado e ignora quem não tem quarentena", () => {
    expect(topQuarentena(itens, "fabricante")).toEqual([
      { chave: "F1", rotulo: "F1", valor: 400, qtd: 15 },
      { chave: "F2", rotulo: "F2", valor: 350, qtd: 99 },
    ]);
  });

  it("produto vai pelo código e respeita o limite", () => {
    expect(topQuarentena(itens, "produto", 2).map((t) => [t.chave, t.rotulo, t.valor])).toEqual([
      ["3", "C", 350],
      ["2", "B", 300],
    ]);
  });
});

describe("pizza da quarentena por estabelecimento", () => {
  /* 🔒 Trava: a fatia é a parcela de CADA empresa, não a linha consolidada — no Unificado o produto
     1 tem SC e RS juntos, e a pizza precisa separá-los. */
  it("divide o custo em quarentena entre SC e RS e o percentual fecha 100", () => {
    const { linhas } = ler([BRONTEK_SC, BRONTEK_RS]);
    const fatias = quarentenaPorEstabelecimento(consolidarEstoque(linhas, ["SC", "RS"]));
    expect(fatias.map((f) => [f.estabelecimento, f.qtd, f.custo, f.venda])).toEqual([
      ["RS", 18, 126.72, 371.16],
      ["SC", 6, 39.96, 125.28],
    ]);
    expect(fatias[0].percentual).toBeCloseTo((126.72 / 166.68) * 100, 6);
    expect(fatias.reduce((s, f) => s + f.percentual, 0)).toBeCloseTo(100, 6);
  });

  it("estabelecimento sem quarentena fica de fora", () => {
    const itens = consolidarEstoque([linha({ codigo: 1, qtdTotal: 5, qtdDisponivel: 5, custoDisponivel: 10 })], ["SC"]);
    expect(quarentenaPorEstabelecimento(itens)).toEqual([]);
  });
});
