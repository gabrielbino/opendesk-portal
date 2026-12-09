import { describe, expect, it } from "vitest";

import {
  COLUNAS_PLANILHA,
  MAX_LINHAS_PLANILHA,
  acharColunas,
  casarPorEan,
  lerPlanilhaEans,
} from "@shared/precificadorImportacao";
import { normalizarEan } from "@shared/planilha";

/* Cabeçalho padrão, reusado nos casos de leitura. */
const CAB = ["EAN", "Preço Venda Liquido"];

describe("normalizarEan", () => {
  it("fica só com os dígitos", () => {
    expect(normalizarEan("789.1234-567 895")).toBe("7891234567895");
  });

  it("derruba zeros à esquerda dos dois lados da comparação", () => {
    // O caso real: UPC-A de 12 dígitos preenchido para EAN-13 (29 produtos no catálogo de SC).
    expect(normalizarEan("0789123456789")).toBe("789123456789");
    expect(normalizarEan("789123456789")).toBe("789123456789");
  });

  it("aceita número vindo do Excel sem virar notação científica", () => {
    // 13 dígitos cabem num inteiro exato do JS, então String() não usa expoente.
    expect(normalizarEan(7891234567895)).toBe("7891234567895");
  });

  it("vazio, nulo e texto sem dígito viram string vazia (nunca chave de busca)", () => {
    expect(normalizarEan(null)).toBe("");
    expect(normalizarEan(undefined)).toBe("");
    expect(normalizarEan("   ")).toBe("");
    expect(normalizarEan("sem código")).toBe("");
    // Só zeros não é um EAN: sobra string vazia, e não "0".
    expect(normalizarEan("0000")).toBe("");
  });
});

describe("acharColunas", () => {
  it("acha as duas colunas independentemente da ORDEM", () => {
    /* Ordem trocada é caso legítimo; POSIÇÃO é que não vale como identificação — casar por posição
       faria uma planilha invertida importar preço como código de barras, calada. */
    expect(acharColunas(["Preço Venda Liquido", "EAN"])).toEqual({ ean: 1, preco: 0, extras: [] });
  });

  it("tolera acento, caixa e espaço a mais — é o MESMO nome escrito por um humano", () => {
    expect(acharColunas(["  ean  ", "PREÇO   VENDA   LÍQUIDO"])).toEqual({
      ean: 0,
      preco: 1,
      extras: [],
    });
  });

  it("a grafia OFICIAL é aceita, e a acentuada também", () => {
    /* `COLUNAS_PLANILHA` é o que o modelo escreve e a tela promete — recusá-lo seria o portal
       rejeitar o próprio arquivo. "Líquido" com acento é a mesma intenção e continua valendo. */
    expect(acharColunas([COLUNAS_PLANILHA.ean, COLUNAS_PLANILHA.preco])).not.toBeNull();
    expect(acharColunas(["EAN", "Preço Venda Líquido"])).not.toBeNull();
  });

  it("sinônimo NÃO é aceito — o contrato é o que a tela escreve", () => {
    /* Havia lista de sinônimos ("codigo de barras", "gtin", "preco venda"…), retirada a pedido em
       set/2026: aceitar calado o que a tela não promete ensina um formato que ninguém escreveu. */
    expect(acharColunas(["Código de Barras", COLUNAS_PLANILHA.preco])).toBeNull();
    expect(acharColunas(["EAN", "Preço de Venda Liquido"])).toBeNull();
    expect(acharColunas(["GTIN", "Preço venda"])).toBeNull();
  });

  it("exige as DUAS — só uma não é cabeçalho", () => {
    expect(acharColunas(["EAN", "Quantidade"])).toBeNull();
    expect(acharColunas([])).toBeNull();
  });

  it("relata a coluna a mais em vez de ignorá-la", () => {
    expect(acharColunas(["Filial", "Preço Venda Liquido", "EAN"])?.extras).toEqual(["Filial"]);
  });

  it("célula vazia à direita não conta como coluna", () => {
    /* Planilha sobra à direita o tempo todo; tratar isso como "coluna a mais" recusaria arquivo bom. */
    expect(acharColunas(["EAN", "Preço Venda Líquido", "", null, undefined])?.extras).toEqual([]);
  });
});

describe("lerPlanilhaEans", () => {
  it("lê as linhas úteis e numera como o Excel numera", () => {
    const r = lerPlanilhaEans([CAB, ["7891234567895", "12,99"], ["7891234567901", "8.50"]]);
    expect(r.erro).toBeUndefined();
    expect(r.linhas).toEqual([
      { linha: 2, eanOriginal: "7891234567895", ean: "7891234567895", preco: 12.99, precoOriginal: "12,99" },
      { linha: 3, eanOriginal: "7891234567901", ean: "7891234567901", preco: 8.5, precoOriginal: "8.50" },
    ]);
  });

  it("acha o cabeçalho mesmo com título e linha em branco antes", () => {
    const r = lerPlanilhaEans([["Tabela de preços setembro"], [], CAB, ["789", "10"]]);
    expect(r.linhas).toHaveLength(1);
    // A numeração continua sendo a do arquivo, não a da grade.
    expect(r.linhas[0]!.linha).toBe(4);
  });

  it("RECUSA o arquivo sem cabeçalho em vez de supor a ordem das colunas", () => {
    const r = lerPlanilhaEans([["7891234567895", "12,99"]]);
    expect(r.linhas).toEqual([]);
    expect(r.erro).toContain("EAN");
  });

  it("RECUSA o arquivo com coluna a mais, e NOMEIA a intrusa", () => {
    /* "Nada mais nada menos" (set/2026): a coluna extra nunca atrapalhou o casamento, que é por
       nome — o que se recusa é o contrato frouxo. A mensagem precisa dizer QUAL coluna sobra: num
       arquivo de 4 mil linhas, "formato inválido" vira tentativa e erro. */
    const r = lerPlanilhaEans([["Filial", ...CAB], ["SC", "789", "10"]]);
    expect(r.linhas).toEqual([]);
    expect(r.erro).toContain("Filial");
  });

  it("a planilha de 'não encontrados' VOLTA a ser importável — ela sai com as mesmas 2 colunas", () => {
    /* `ResumoImportacao` gera exatamente este cabeçalho. A 3ª coluna que ele tinha ("Linha da
       planilha") saiu em set/2026 justamente por isto: com a leitura recusando coluna a mais, ela
       transformava o arquivo de crítica em beco sem saída — o operador corrigia o cadastro e não
       podia subir de volta o arquivo que o portal tinha acabado de lhe dar. */
    const r = lerPlanilhaEans([
      [COLUNAS_PLANILHA.ean, COLUNAS_PLANILHA.preco],
      ["7891234567895", "12,99"],
    ]);
    expect(r.erro).toBeUndefined();
    expect(r.linhas).toHaveLength(1);
  });

  it("aceita o arquivo exatamente como a tela promete", () => {
    const r = lerPlanilhaEans([
      [COLUNAS_PLANILHA.ean, COLUNAS_PLANILHA.preco],
      ["7891234567895", "12,99"],
    ]);
    expect(r.erro).toBeUndefined();
    expect(r.linhas).toHaveLength(1);
  });

  it("ignora linha totalmente vazia (sobra no fim da planilha)", () => {
    const r = lerPlanilhaEans([CAB, ["789", "10"], [], ["", ""], [null, undefined]]);
    expect(r.linhas).toHaveLength(1);
    expect(r.semEan).toBe(0);
  });

  it("conta a linha que tem preço mas nenhum dígito no EAN", () => {
    const r = lerPlanilhaEans([CAB, ["sem código", "10"], ["789", "10"]]);
    expect(r.linhas).toHaveLength(1);
    expect(r.semEan).toBe(1);
  });

  it("EAN repetido na planilha: a PRIMEIRA ocorrência manda", () => {
    const r = lerPlanilhaEans([CAB, ["789", "10,00"], ["0789", "99,00"]]);
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0]!.preco).toBe(10);
  });

  it("preço ilegível vira null, sem derrubar a linha", () => {
    const r = lerPlanilhaEans([CAB, ["789", "a combinar"], ["790", ""]]);
    expect(r.linhas.map((l) => l.preco)).toEqual([null, null]);
    expect(r.linhas[0]!.precoOriginal).toBe("a combinar");
  });

  it("entende o formato brasileiro com milhar", () => {
    const r = lerPlanilhaEans([CAB, ["789", "1.234,56"]]);
    expect(r.linhas[0]!.preco).toBe(1234.56);
  });
});

describe("casarPorEan", () => {
  const catalogo = [
    { cdProduto: 820, codigoBarra: "7891234567895" },
    { cdProduto: 821, codigoBarra: "0789123456789" }, // com zero à esquerda, como no cadastro real
    { cdProduto: 822, codigoBarra: "" }, // sem EAN: nunca vira chave
  ];

  const ler = (linhas: unknown[][]) => lerPlanilhaEans([CAB, ...linhas]).linhas;

  it("casa pelo EAN normalizado, nos dois sentidos do zero à esquerda", () => {
    const r = casarPorEan(catalogo, ler([["789123456789", "10,00"]]));
    expect(r.itens).toEqual([{ cdProduto: 821, preco: 10, linha: 2 }]);
    expect(r.naoEncontrados).toEqual([]);
  });

  it("EAN que a base não conhece vira crítica, com a linha do arquivo", () => {
    const r = casarPorEan(catalogo, ler([["7899999999999", "10,00"]]));
    expect(r.itens).toEqual([]);
    expect(r.naoEncontrados.map((l) => [l.eanOriginal, l.linha])).toEqual([["7899999999999", 2]]);
  });

  it("preço ausente, zero ou negativo: o produto ENTRA e a linha vai para a crítica", () => {
    const r = casarPorEan(catalogo, ler([["7891234567895", ""], ["789123456789", "0"]]));
    expect(r.itens.map((i) => [i.cdProduto, i.preco])).toEqual([
      [820, null],
      [821, null],
    ]);
    expect(r.semPreco).toHaveLength(2);
    expect(r.naoEncontrados).toEqual([]);
  });

  it("produto sem código de barras não é alcançado por EAN vazio", () => {
    // Uma linha com EAN em branco nem chega ao casamento (lerPlanilhaEans a descarta antes).
    const r = casarPorEan(catalogo, ler([["", "10"]]));
    expect(r.itens).toEqual([]);
  });

  it("um EAN em mais de um produto traz TODOS, com o mesmo preço", () => {
    const duplicado = [...catalogo, { cdProduto: 999, codigoBarra: "7891234567895" }];
    const r = casarPorEan(duplicado, ler([["7891234567895", "10,00"]]));
    expect(r.itens.map((i) => i.cdProduto).sort()).toEqual([820, 999]);
    expect(r.itens.every((i) => i.preco === 10)).toBe(true);
  });

  it("preserva a ordem da planilha", () => {
    const r = casarPorEan(catalogo, ler([["789123456789", "1"], ["7891234567895", "2"]]));
    expect(r.itens.map((i) => i.cdProduto)).toEqual([821, 820]);
  });

  it("o teto de linhas é alto o bastante para a planilha real (~4 mil)", () => {
    expect(MAX_LINHAS_PLANILHA).toBeGreaterThanOrEqual(4000);
  });
});
