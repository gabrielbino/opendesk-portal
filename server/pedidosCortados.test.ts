import { describe, expect, it } from "vitest";
import { diaSP } from "@shared/datas";
import {
  DIAS_PARA_TRAS,
  PRESETS_PERIODO_PEDIDOS,
  primeiroDiaPermitido,
  SEM_MOTIVO,
  FILTROS_VAZIOS,
  agruparPedidos,
  contarMotivos,
  filtrarPedidos,
  motivoDoCorte,
  problemaNoPeriodo,
  resumir,
  statusDosItens,
  type ItemPedido,
} from "@shared/pedidosCortados";

function item(o: Partial<ItemPedido>): ItemPedido {
  return {
    dataPedido: "2026-10-08", estado: "SC", cnpj: "11222333000181", razaoSocial: "FARMACIA TESTE LTDA",
    grupoCliente: "SC TESTE", origem: "ELETRONICO", layout: "TESTE", codigoPedidoCliente: "0001",
    numeroDesdobramento: 1, numeroPedidoVenda: "500", motivoRejeicaoPedido: null, codProduto: 1, ean: "7890000000001",
    descricao: "PRODUTO", fabricante: "FAB", idPolCom: 10, idPolComPedido: null, politica: "POL A", qtdSolicitada: 10, qtdAtendida: 10,
    qtdCortada: 0, statusAtendimento: "APROVADO", motivoRejeicaoItem: null, precoUnitario: 2, descontoPerc: 0,
    valorSolicitado: 20, valorAtendido: 20, numeroNota: null, qtdFaturada: 0,
    ...o,
  };
}

const rejeitado = (o: Partial<ItemPedido>) =>
  item({ qtdAtendida: 0, qtdCortada: 10, statusAtendimento: "REJEITADO TOTAL", valorAtendido: 0, ...o });

describe("agruparPedidos", () => {
  it("junta os desdobramentos no MESMO pedido do cliente, cada um com o seu nº de venda", () => {
    const pedidos = agruparPedidos([
      item({ numeroDesdobramento: 1, numeroPedidoVenda: "500", codProduto: 1 }),
      rejeitado({ numeroDesdobramento: 2, numeroPedidoVenda: "0", codProduto: 2, motivoRejeicaoPedido: "NAO ATINGIU VALOR MINIMO" }),
    ]);
    expect(pedidos).toHaveLength(1);
    const [p] = pedidos;
    expect(p.desdobramentos.map((d) => [d.numero, d.numeroPedidoVenda, d.status])).toEqual([
      [1, "500", "APROVADO"],
      [2, "0", "REJEITADO TOTAL"],
    ]);
    /* Um desdobramento atendido + um rejeitado: o pedido é parcial. */
    expect(p.status).toBe("PARCIAL");
    expect(p.totais).toMatchObject({ itens: 2, itensCortados: 1, valorSolicitado: 40, valorAtendido: 20, valorCortado: 20 });
  });

  it("pedido eletrônico e CFV com o mesmo número são pedidos diferentes", () => {
    const pedidos = agruparPedidos([item({ origem: "ELETRONICO" }), rejeitado({ origem: "CFV" })]);
    expect(pedidos).toHaveLength(2);
  });

  it("dentro do desdobramento, os itens cortados vêm primeiro", () => {
    const [p] = agruparPedidos([item({ codProduto: 1, descricao: "A" }), rejeitado({ codProduto: 2, descricao: "B" })]);
    expect(p.desdobramentos[0].itens.map((i) => i.codProduto)).toEqual([2, 1]);
  });

  it("ordena do pedido mais recente para o mais antigo", () => {
    const pedidos = agruparPedidos([
      rejeitado({ codigoPedidoCliente: "1", dataPedido: "2026-10-01" }),
      rejeitado({ codigoPedidoCliente: "2", dataPedido: "2026-10-08" }),
    ]);
    expect(pedidos.map((p) => p.codigoPedidoCliente)).toEqual(["2", "1"]);
  });
});

describe("status", () => {
  it("todos rejeitados = rejeitado total; todos atendidos = atendido; mistura = parcial", () => {
    expect(statusDosItens([rejeitado({}), rejeitado({})])).toBe("REJEITADO TOTAL");
    expect(statusDosItens([item({}), item({})])).toBe("APROVADO");
    expect(statusDosItens([item({}), rejeitado({})])).toBe("PARCIAL");
    expect(statusDosItens([item({ statusAtendimento: "PARCIAL" })])).toBe("PARCIAL");
  });
});

describe("motivo do corte", () => {
  it("item rejeitado sem motivo herda o do pedido; sem nenhum dos dois, vira 'sem motivo'", () => {
    expect(motivoDoCorte(rejeitado({ motivoRejeicaoPedido: "NAO ATINGIU VALOR MINIMO" }))).toBe("NAO ATINGIU VALOR MINIMO");
    expect(motivoDoCorte(rejeitado({ motivoRejeicaoItem: "Falta de Estoque", motivoRejeicaoPedido: "X" }))).toBe("Falta de Estoque");
    expect(motivoDoCorte(rejeitado({}))).toBe(SEM_MOTIVO);
  });

  it("o chip 'sem motivo' e o filtro enxergam o mesmo item (clicar no chip não dá lista vazia)", () => {
    const pedidos = agruparPedidos([rejeitado({})]);
    expect(contarMotivos(pedidos)).toEqual([{ motivo: SEM_MOTIVO, itens: 1 }]);
    expect(filtrarPedidos(pedidos, { ...FILTROS_VAZIOS, motivos: [SEM_MOTIVO] })).toHaveLength(1);
  });

  it("os chips contam só itens cortados — item atendido num pedido com motivo não conta", () => {
    const pedidos = agruparPedidos([
      item({ motivoRejeicaoPedido: "ERRO" }),
      rejeitado({ codProduto: 2, motivoRejeicaoItem: "Falta de Estoque" }),
    ]);
    expect(contarMotivos(pedidos)).toEqual([{ motivo: "Falta de Estoque", itens: 1 }]);
  });
});

describe("filtrarPedidos", () => {
  const pedidos = agruparPedidos([
    rejeitado({ codigoPedidoCliente: "A1", numeroPedidoVenda: "777", estado: "SC", descricao: "DIPIRONA SÓDICA" }),
    item({ codigoPedidoCliente: "B2", estado: "RS", codProduto: 9 }),
    item({ codigoPedidoCliente: "B2", estado: "RS", codProduto: 10, statusAtendimento: "PARCIAL", qtdAtendida: 5, valorAtendido: 10 }),
  ]);

  it("filtra por status e UF", () => {
    expect(filtrarPedidos(pedidos, { ...FILTROS_VAZIOS, status: ["PARCIAL"] }).map((p) => p.codigoPedidoCliente)).toEqual(["B2"]);
    expect(filtrarPedidos(pedidos, { ...FILTROS_VAZIOS, estados: ["SC"] }).map((p) => p.codigoPedidoCliente)).toEqual(["A1"]);
  });

  it("a busca acha pelo nº de venda, pelo código e pela descrição sem acento", () => {
    const achar = (busca: string) => filtrarPedidos(pedidos, { ...FILTROS_VAZIOS, busca }).map((p) => p.codigoPedidoCliente);
    expect(achar("777")).toEqual(["A1"]);
    expect(achar("10")).toEqual(["B2"]);
    expect(achar("dipirona sodica")).toEqual(["A1"]);
  });
});

describe("resumir", () => {
  it("soma pedidos, cortes e o % atendido sobre o VALOR", () => {
    const r = resumir(agruparPedidos([rejeitado({ codigoPedidoCliente: "1" }), item({ codigoPedidoCliente: "2" })]));
    expect(r).toMatchObject({ pedidos: 2, rejeitadosTotal: 1, itensCortados: 1, valorSolicitado: 40, valorAtendido: 20, valorCortado: 20 });
    expect(r.percentualAtendido).toBe(50);
  });

  it("sem valor solicitado não há % (não é 0%)", () => {
    expect(resumir([]).percentualAtendido).toBeNull();
  });
});

describe("período: dia vigente + 7 dias para trás", () => {
  const hoje = "2026-10-09";

  it("aceita de hoje até 7 dias para trás, e recusa o 8º", () => {
    expect(DIAS_PARA_TRAS).toBe(7);
    expect(problemaNoPeriodo("2026-10-02", hoje, hoje)).toBeNull();
    expect(problemaNoPeriodo(hoje, hoje, hoje)).toBeNull();
    expect(problemaNoPeriodo("2026-10-01", hoje, hoje)).toMatch(/7 dias para trás \(a partir de 02\/10\)/);
  });

  it("é janela ANCORADA em hoje: intervalo curto no passado também é recusado", () => {
    expect(problemaNoPeriodo("2026-09-01", "2026-09-02", hoje)).toMatch(/para trás/);
  });

  it("recusa futuro e intervalo invertido", () => {
    expect(problemaNoPeriodo("2026-10-05", "2026-10-10", hoje)).toMatch(/futuro/);
    expect(problemaNoPeriodo("2026-10-08", "2026-10-05", hoje)).toMatch(/anterior/);
  });

  it("todo atalho do seletor cabe na regra (atalho que a tela recusa não pode existir)", () => {
    /* 23h em SP já é o dia seguinte em UTC: o atalho tem de contar os dias de SP. */
    for (const agora of [Date.UTC(2026, 9, 9, 15, 0), Date.UTC(2026, 9, 10, 2, 0)]) {
      for (const p of PRESETS_PERIODO_PEDIDOS) {
        const { de, ate } = p.intervalo(agora);
        expect(problemaNoPeriodo(diaSP(de), diaSP(ate), diaSP(agora)), p.rotulo).toBeNull();
      }
    }
    const maisLargo = PRESETS_PERIODO_PEDIDOS[PRESETS_PERIODO_PEDIDOS.length - 1].intervalo(Date.UTC(2026, 9, 9, 15, 0));
    expect(diaSP(maisLargo.de)).toBe(primeiroDiaPermitido("2026-10-09"));
  });
});
