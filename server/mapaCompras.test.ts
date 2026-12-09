import { describe, expect, it } from "vitest";
import {
  aChegar,
  classificarCurvas,
  diasCurvaDoPrazo,
  diasLinearDoPrazo,
  diasRessuprimento,
  itensDoPedido,
  listarFornecedores,
  mediaMensal,
  mesesDasVendas,
  montarMapa,
  PARAMETROS_PADRAO,
  recortarProdutos,
  semaforo,
  sugestaoDeCompra,
  diasAteVencer,
  emCaixasFechadas,
  faltaParaCobrir,
  montarMapaUnificado,
  necessidadeConjunta,
  totaisDasLinhas,
  unirFornecedores,
  type ProdutoMapa,
} from "@shared/mapaCompras";
import { comZeros, semOsCodigos } from "../client/src/components/mapaCompras/rascunho";

function produto(p: Partial<ProdutoMapa> & { codigo: number }): ProdutoMapa {
  return {
    ean: "", refFabricante: "", descricao: `Produto ${p.codigo}`, codFornecedor: 1, fornecedor: "FORN",
    fabricante: "FAB", qtdCaixa: 1, precoFabrica: 0, pmc: 0, precoUltEntrada: 1, dataUltEntrada: null,
    estoque: 0, pedidoCompra: 0, emTransito: 0, vendas: [0, 0, 0, 0, 0, 0], vendaMesAtual: 0,
    lote: "", validadeLote: null, estoqueLote: null,
    ...p,
  };
}

describe("média", () => {
  it("soma os meses −5 a −1 e divide por 5, para baixo; o −6 não entra", () => {
    // Produto 17 de SC, medido na 1041: a planilha dava 59 (dividia pelos 4 meses com venda).
    expect(mediaMensal([999, 58, 78, 86, 16, 0])).toBe(47);
  });

  it("mês zerado conta — a planilha ignorava e inflava quem vende pouco", () => {
    // Produto 928 do RS: vendeu 26 num mês só. A planilha sugeria comprar 26 por mês.
    expect(mediaMensal([0, 0, 26, 0, 0, 0])).toBe(5);
    expect(mediaMensal([0, 0, 0, 0, 0, 0])).toBe(0);
  });
});

describe("meses das vendas", () => {
  /* Instante em UTC escolhido para cair num dia diferente em SP: 01/11 01:00 UTC = 31/10 22:00 em SP. */
  it("nomeia −6…−1 pelo calendário de São Paulo, não pelo UTC", () => {
    expect(mesesDasVendas(Date.UTC(2026, 10, 1, 1, 0)).map((m) => m.rotulo)).toEqual([
      "abr.", "maio", "jun.", "jul.", "ago.", "set.",
    ]);
  });

  it("atravessa a virada do ano e põe o ano certo no nome completo", () => {
    const meses = mesesDasVendas(Date.UTC(2027, 1, 15, 12, 0)); // fevereiro de 2027
    expect(meses.map((m) => m.completo)).toEqual(["ago/2026", "set/2026", "out/2026", "nov/2026", "dez/2026", "jan/2027"]);
  });
});

describe("pedido × trânsito", () => {
  it("o pedido em aberto já inclui o faturado, então o trânsito sai dele", () => {
    expect(aChegar({ pedidoCompra: 11000, emTransito: 5000 })).toEqual({ pedido: 6000, transito: 5000 });
  });
  it("trânsito maior que o pedido não deixa pedido negativo", () => {
    expect(aChegar({ pedidoCompra: 0, emTransito: 108 })).toEqual({ pedido: 0, transito: 108 });
  });
});

describe("curva ABCD", () => {
  const curvasDe = (medias: number[]) => {
    const m = classificarCurvas(medias.map((media, i) => ({ codigo: i + 1, media })));
    return medias.map((_, i) => m.get(i + 1));
  };

  it("classifica pelo acumulado: A até 30%, B até 60%, C até 80%, D acima", () => {
    expect(curvasDe(Array(10).fill(10))).toEqual(["A", "A", "A", "B", "B", "B", "C", "C", "D", "D"]);
  });

  it("ordena pela média, da maior para a menor, independente da ordem de entrada", () => {
    const m = classificarCurvas([{ codigo: 1, media: 1 }, { codigo: 2, media: 97 }, { codigo: 3, media: 2 }]);
    expect(m.get(2)).toBe("A");
  });

  it("como a planilha: 1º sempre A, 2º no máximo B, 3º no máximo C", () => {
    // Um item com 90% do volume: pelo acumulado puro, os seguintes já cairiam em D.
    expect(curvasDe([90, 5, 3, 2])).toEqual(["A", "B", "C", "D"]);
  });

  it("conjunto sem venda não tem curva (e não sugere nada)", () => {
    expect(curvasDe([0, 0])).toEqual([null, null]);
  });
});

describe("dias de ressuprimento", () => {
  it("linear: até 45 dias de prazo dá 30; acima, prazo − 25%, para baixo", () => {
    expect(diasLinearDoPrazo(30)).toBe(30);
    expect(diasLinearDoPrazo(45)).toBe(30);
    expect(diasLinearDoPrazo(60)).toBe(45);
    expect(diasLinearDoPrazo(90)).toBe(67);
  });

  it("curva: até 30 aumenta pela taxa; acima reduz", () => {
    expect(diasCurvaDoPrazo(30, "A")).toBe(34);
    expect(diasCurvaDoPrazo(30, "D")).toBe(30);
    expect(diasCurvaDoPrazo(60, "A")).toBe(51);
    expect(diasCurvaDoPrazo(60, "D")).toBe(45);
  });

  it("valor digitado vale no lugar do calculado, no modo certo", () => {
    expect(diasRessuprimento({ ...PARAMETROS_PADRAO, diasLinear: 70 }, "C")).toBe(70);
    expect(diasRessuprimento({ ...PARAMETROS_PADRAO, tipo: "curva", diasPorCurva: { B: 40 } }, "B")).toBe(40);
    expect(diasRessuprimento({ ...PARAMETROS_PADRAO, tipo: "curva", diasPorCurva: { B: 40 } }, "A")).toBe(34);
    expect(diasRessuprimento(PARAMETROS_PADRAO, null)).toBeNull();
  });
});

describe("sugestão", () => {
  it("falta para cobrir os dias, arredondada para BAIXO na caixa", () => {
    // 600/mês × 30 dias = 600; tem 100 → faltam 500; caixa 24 → 20 caixas = 480.
    expect(sugestaoDeCompra(600, 30, 100, 24)).toBe(480);
  });
  it("falta menor que uma caixa não vira pedido", () => {
    expect(sugestaoDeCompra(20, 30, 0, 24)).toBe(0);
  });
  it("estoque sobrando, sem média ou sem dias: zero", () => {
    expect(sugestaoDeCompra(100, 30, 500, 1)).toBe(0);
    expect(sugestaoDeCompra(0, 30, 0, 1)).toBe(0);
    expect(sugestaoDeCompra(100, null, 0, 1)).toBe(0);
  });
  it("caixa sem cadastro vale 1 unidade", () => {
    expect(sugestaoDeCompra(30, 30, 0, 0)).toBe(30);
  });
});

describe("semáforo", () => {
  it("FARMA: verde 55–65, amarelo 45–55, vermelho fora (inclusive estoque demais)", () => {
    expect(semaforo(55, "FARMA")).toBe("verde");
    expect(semaforo(65, "FARMA")).toBe("verde");
    expect(semaforo(50, "FARMA")).toBe("amarelo");
    expect(semaforo(44, "FARMA")).toBe("vermelho");
    expect(semaforo(66, "FARMA")).toBe("vermelho");
  });
  it("HB: verde 25–35", () => {
    expect(semaforo(30, "HB")).toBe("verde");
    expect(semaforo(22, "HB")).toBe("amarelo");
    expect(semaforo(null, "HB")).toBeNull();
  });
});

describe("montarMapa", () => {
  const produtos = [
    produto({ codigo: 1, vendas: [0, 300, 300, 300, 300, 300], estoque: 100, qtdCaixa: 10, precoUltEntrada: 2 }),
    produto({ codigo: 2, vendas: [0, 100, 100, 100, 100, 100], estoque: 0, pedidoCompra: 50, emTransito: 20, qtdCaixa: 1, precoUltEntrada: 5 }),
  ];

  it("calcula a linha inteira e os totais", () => {
    const mapa = montarMapa(produtos, PARAMETROS_PADRAO);
    const [a, b] = mapa.linhas;
    expect(a).toMatchObject({ media: 300, curva: "A", dias: 30, sugestao: 200, unidades: 200, total: 400, editada: false });
    // Produto 2: pedido 50 − trânsito 20 = 30; disponível 30 + 20 = 50; falta 100 − 50 = 50.
    expect(b).toMatchObject({ media: 100, pedido: 30, transito: 20, sugestao: 50, total: 250 });
    expect(mapa.totais).toMatchObject({ unidades: 250, valor: 650, skus: 2, tipoMeta: "HB" });
    // A custo: (100×2 + 50×5) ÷ (300×2 + 100×5) × 30.
    expect(mapa.totais.diasValorAtual).toBeCloseTo((450 / 1100) * 30);
  });

  it("quantidade digitada vale no lugar da sugestão — inclusive zero", () => {
    const mapa = montarMapa(produtos, PARAMETROS_PADRAO, { 1: 0, 2: 7 });
    expect(mapa.linhas.map((l) => [l.unidades, l.editada])).toEqual([[0, true], [7, true]]);
    expect(itensDoPedido(mapa).map((l) => l.produto.codigo)).toEqual([2]);
  });

  it("Zerar sugestões: o pedido fica vazio, o que estava em zero não vira 'alterado', e o resto do rascunho fica", () => {
    const comSugestaoZero = [...produtos, produto({ codigo: 3, estoque: 999 })];
    const antes = montarMapa(comSugestaoZero, PARAMETROS_PADRAO, { 99: 5 });
    const comQuantidade = antes.linhas.filter((l) => l.unidades > 0).map((l) => l.produto.codigo);
    const digitadas = comZeros({ 99: 5 }, comQuantidade);
    /* O 99 é de outro fornecedor, fora da tela: zerar não o apaga. */
    expect(digitadas).toEqual({ 1: 0, 2: 0, 99: 5 });
    const depois = montarMapa(comSugestaoZero, PARAMETROS_PADRAO, digitadas);
    expect(itensDoPedido(depois)).toHaveLength(0);
    expect(depois.linhas.map((l) => [l.produto.codigo, l.editada])).toEqual([[1, true], [2, true], [3, false]]);
    /* E "Voltar às sugestões" devolve exatamente o pedido de antes. */
    const voltou = montarMapa(comSugestaoZero, PARAMETROS_PADRAO, semOsCodigos(digitadas, new Set([1, 2, 3])));
    expect(voltou.totais).toEqual(antes.totais);
  });
});

describe("fornecedores e recorte", () => {
  const catalogo = [
    produto({ codigo: 1, codFornecedor: 10, fornecedor: "TEUTO", fabricante: "TEUTO-GEN" }),
    produto({ codigo: 2, codFornecedor: 10, fornecedor: "TEUTO", fabricante: "TEUTO-SIM" }),
    produto({ codigo: 3, codFornecedor: 20, fornecedor: "GEOLAB", fabricante: "GEOLAB-SIM" }),
    produto({ codigo: 4, codFornecedor: null, fornecedor: "" }),
  ];

  it("lista fornecedores com rótulo da planilha e os fabricantes de cada um", () => {
    const lista = listarFornecedores(catalogo);
    expect(lista.map((f) => f.rotulo)).toEqual(["(sem fornecedor)", "GEOLAB - 20", "TEUTO - 10"]);
    expect(lista.find((f) => f.codigo === 10)?.fabricantes).toEqual(["TEUTO-GEN", "TEUTO-SIM"]);
  });

  it("recorta por um ou mais fornecedores e, se marcados, pelos fabricantes", () => {
    expect(recortarProdutos(catalogo, ["10"]).map((p) => p.codigo)).toEqual([1, 2]);
    expect(recortarProdutos(catalogo, ["10", "20"]).map((p) => p.codigo)).toEqual([1, 2, 3]);
    expect(recortarProdutos(catalogo, ["10", "20"], ["TEUTO-SIM", "GEOLAB-SIM"]).map((p) => p.codigo)).toEqual([2, 3]);
  });
});

describe("custo digitado", () => {
  const p = produto({ codigo: 1, vendas: [0, 30, 30, 30, 30, 30], qtdCaixa: 1, precoUltEntrada: 2 });

  it("vale no lugar do último preço de entrada, e o total acompanha", () => {
    const [l] = montarMapa([p], PARAMETROS_PADRAO, {}, { 1: 3.5 }).linhas;
    expect(l).toMatchObject({ custo: 3.5, custoEditado: true, unidades: 30, total: 105 });
    expect(l.produto.precoUltEntrada).toBe(2);
  });

  it("zero ou negativo não é custo: volta ao último preço de entrada", () => {
    expect(montarMapa([p], PARAMETROS_PADRAO, {}, { 1: 0 }).linhas[0]).toMatchObject({ custo: 2, custoEditado: false });
  });
});


describe("sugestão: falta crua × caixa", () => {
  /** O exemplo da modal de Regras (GP TADALAFILA 5MG, medido no mapa em out/2026). */
  it("média 691, disponível 316, 30 dias, caixa 90 → falta 375 → 4 caixas = 360", () => {
    expect(faltaParaCobrir(691, 30, 316)).toBe(375);
    expect(emCaixasFechadas(375, 90)).toBe(360);
    expect(sugestaoDeCompra(691, 30, 316, 90)).toBe(360);
  });

  it("falta zero quando o disponível cobre, sem média ou sem dias", () => {
    expect(faltaParaCobrir(941, 30, 1435)).toBe(0);
    expect(faltaParaCobrir(0, 30, 0)).toBe(0);
    expect(faltaParaCobrir(100, null, 0)).toBe(0);
  });
});

describe("totais", () => {
  it("totaisDasLinhas reproduz os totais do montarMapa", () => {
    const mapa = montarMapa(
      [produto({ codigo: 1, vendas: [0, 30, 30, 30, 30, 30], estoque: 5, precoUltEntrada: 2 }), produto({ codigo: 2, vendas: [0, 9, 9, 9, 9, 9], estoque: 40, precoUltEntrada: 7 })],
      PARAMETROS_PADRAO,
    );
    expect(totaisDasLinhas(mapa.linhas, PARAMETROS_PADRAO.prazo)).toEqual(mapa.totais);
  });
});

describe("visão unificada (SC + RS)", () => {
  const sc = [
    produto({ codigo: 1, vendas: [0, 100, 100, 100, 100, 100], estoque: 10, qtdCaixa: 10, precoUltEntrada: 2 }),
    produto({ codigo: 2, vendas: [0, 50, 50, 50, 50, 50], estoque: 0, qtdCaixa: 10, precoUltEntrada: 3 }),
    produto({ codigo: 3, vendas: [0, 5, 5, 5, 5, 5], estoque: 0, qtdCaixa: 10 }),
  ];
  const rs = [
    produto({ codigo: 1, vendas: [0, 10, 10, 10, 10, 10], estoque: 0, qtdCaixa: 10, precoUltEntrada: 2.5 }),
    produto({ codigo: 2, vendas: [0, 200, 200, 200, 200, 200], estoque: 900, qtdCaixa: 10, precoUltEntrada: 3 }),
    produto({ codigo: 4, vendas: [0, 30, 30, 30, 30, 30], estoque: 0, qtdCaixa: 10 }),
  ];
  const vazio = { SC: {}, RS: {} };
  const un = montarMapaUnificado({ SC: sc, RS: rs }, PARAMETROS_PADRAO, vazio, vazio);

  /**
   * 🔒 O Unificado **é** as duas abas lado a lado: cada estado com sua média, sua curva e sua
   * sugestão. Se alguém "consolidar" a conta (somar vendas e estoque antes de calcular), os números
   * desta aba deixam de bater com os das abas SC e RS — sem erro nenhum na tela.
   */
  it("o mapa de cada estado é idêntico ao da aba do estado", () => {
    expect(un.porRegiao.SC).toEqual(montarMapa(sc, PARAMETROS_PADRAO));
    expect(un.porRegiao.RS).toEqual(montarMapa(rs, PARAMETROS_PADRAO));
  });

  it("a curva é de cada estado: o mesmo produto pode ter curvas diferentes", () => {
    const p1 = un.linhas.find((u) => u.codigo === 1)!;
    expect(p1.regioes.SC?.curva).toBe("A");
    expect(p1.regioes.RS?.curva).not.toBe("A");
  });

  it("produto que só existe num estado tem a outra região ausente", () => {
    expect(un.linhas.find((u) => u.codigo === 3)!.regioes.RS).toBeUndefined();
    expect(un.linhas.find((u) => u.codigo === 4)!.regioes.SC).toBeUndefined();
    expect(un.linhas).toHaveLength(4);
  });

  it("disponível e cobertura do conjunto somam os dois estados", () => {
    const p2 = un.linhas.find((u) => u.codigo === 2)!;
    expect(p2.disponivelConjunto).toBe(900);
    expect(p2.mediaConjunta).toBe(250);
    expect(p2.coberturaConjunta).toBeCloseTo(900 / (250 / 30), 6);
  });

  it("os totais do conjunto saem das linhas dos dois estados", () => {
    expect(un.totais).toEqual(totaisDasLinhas([...un.porRegiao.SC.linhas, ...un.porRegiao.RS.linhas], PARAMETROS_PADRAO.prazo));
    expect(un.totais.valor).toBeCloseTo(un.porRegiao.SC.totais.valor + un.porRegiao.RS.totais.valor, 6);
  });

  it("quantidade e custo digitados valem no estado em que foram digitados", () => {
    const comDigitada = montarMapaUnificado({ SC: sc, RS: rs }, PARAMETROS_PADRAO, { SC: { 1: 7 }, RS: {} }, { SC: {}, RS: { 1: 9 } });
    const p1 = comDigitada.linhas.find((u) => u.codigo === 1)!;
    expect(p1.regioes.SC?.unidades).toBe(7);
    expect(p1.regioes.RS?.editada).toBe(false);
    expect(p1.regioes.RS?.custo).toBe(9);
    expect(p1.regioes.SC?.custo).toBe(2);
  });
});

describe("pedir por um estado só (necessidade conjunta)", () => {
  /**
   * 🔒 Soma as faltas CRUAS e só então arredonda: 6 + 6 = 12 → uma caixa de 10. Somar as sugestões
   * já arredondadas (0 + 0) perderia a caixa que as duas faltas completam juntas.
   */
  it("soma as faltas antes de arredondar na caixa", () => {
    const sc = [produto({ codigo: 1, vendas: [0, 6, 6, 6, 6, 6], qtdCaixa: 10 })];
    const rs = [produto({ codigo: 1, vendas: [0, 6, 6, 6, 6, 6], qtdCaixa: 10 })];
    const u = montarMapaUnificado({ SC: sc, RS: rs }, PARAMETROS_PADRAO, { SC: {}, RS: {} }, { SC: {}, RS: {} }).linhas[0];
    expect(u.regioes.SC?.sugestao).toBe(0);
    expect(u.regioes.RS?.sugestao).toBe(0);
    expect(necessidadeConjunta(u)).toBe(10);
  });

  /** 🔒 A sobra de um estado NÃO abate a falta do outro: isso seria regra de transferência, não definida. */
  it("a sobra de um estado não reduz a necessidade do outro", () => {
    const sc = [produto({ codigo: 1, vendas: [0, 30, 30, 30, 30, 30], qtdCaixa: 1 })];
    const rs = [produto({ codigo: 1, vendas: [0, 30, 30, 30, 30, 30], estoque: 1000, qtdCaixa: 1 })];
    const u = montarMapaUnificado({ SC: sc, RS: rs }, PARAMETROS_PADRAO, { SC: {}, RS: {} }, { SC: {}, RS: {} }).linhas[0];
    expect(necessidadeConjunta(u)).toBe(30);
  });
});

describe("fornecedores das duas regiões", () => {
  it("une pela chave, junta os fabricantes e ordena pelo nome", () => {
    const f = (chave: string, nome: string, produtos: number, fabricantes: string[]) => ({
      chave, codigo: Number(chave), nome, rotulo: `${nome} - ${chave}`, produtos, fabricantes,
    });
    const unidos = unirFornecedores([
      [f("2", "EMS", 40, ["EMS"]), f("1", "ACHE", 10, ["ACHE"])],
      [f("2", "EMS", 42, ["GERMED"]), f("3", "BIOLAB", 5, ["BIOLAB"])],
    ]);
    expect(unidos.map((x) => x.nome)).toEqual(["ACHE", "BIOLAB", "EMS"]);
    const ems = unidos.find((x) => x.chave === "2")!;
    expect(ems.fabricantes).toEqual(["EMS", "GERMED"]);
    expect(ems.produtos).toBe(42);
  });
});

describe("validade do lote mais curto", () => {
  it("dias até vencer pelo calendário (negativo = vencido); sem lote, null", () => {
    expect(diasAteVencer("2026-10-20", "2026-10-14")).toBe(6);
    expect(diasAteVencer("2026-10-10", "2026-10-14")).toBe(-4);
    expect(diasAteVencer(null, "2026-10-14")).toBeNull();
  });
});
