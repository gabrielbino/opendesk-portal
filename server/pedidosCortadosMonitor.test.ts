import { describe, expect, it } from "vitest";
import { agruparPedidos, type ItemPedido } from "@shared/pedidosCortados";
import {
  PEDIDOS_POR_MENSAGEM,
  avisoDoPedido,
  avisosDaRegra,
  mensagemWhatsApp,
  pedidoNaRegra,
  politicasDosMonitores,
  problemaNoMonitor,
  semRepetidos,
  type ConfigMonitor,
} from "@shared/pedidosCortadosMonitor";

function item(o: Partial<ItemPedido>): ItemPedido {
  return {
    dataPedido: "2026-10-13", estado: "SC", cnpj: "11222333000181", razaoSocial: "FARMACIA TESTE LTDA",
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

const config = (o: Partial<ConfigMonitor> = {}): ConfigMonitor => ({
  nome: "Redes SC", politicaIds: [10], tipos: ["REJEITADO TOTAL", "PARCIAL"], diasSemana: [1, 2, 3, 4, 5],
  horaInicio: 8, horaFim: 18, destinatarioIds: [1], destinoIds: [], ...o,
});

describe("pedidoNaRegra", () => {
  const total = agruparPedidos([rejeitado({ codigoPedidoCliente: "T" })])[0];
  const parcial = agruparPedidos([item({ codigoPedidoCliente: "P" }), rejeitado({ codigoPedidoCliente: "P", codProduto: 2 })])[0];

  it("respeita o tipo de corte marcado", () => {
    expect(pedidoNaRegra(total, { politicaIds: [10], tipos: ["REJEITADO TOTAL"] })).toBe(true);
    expect(pedidoNaRegra(parcial, { politicaIds: [10], tipos: ["REJEITADO TOTAL"] })).toBe(false);
    expect(pedidoNaRegra(parcial, { politicaIds: [10], tipos: ["PARCIAL"] })).toBe(true);
  });

  it("pedido 100% atendido nunca entra, mesmo que a consulta o traga", () => {
    const atendido = agruparPedidos([item({})])[0];
    expect(pedidoNaRegra(atendido, { politicaIds: [10], tipos: ["REJEITADO TOTAL", "PARCIAL"] })).toBe(false);
  });

  it("compara pelo ID da política, não pelo código", () => {
    /* O código pode até ser igual ao número de outra política; quem decide é o id. */
    const p = agruparPedidos([rejeitado({ idPolCom: 88372, politica: "10" })])[0];
    expect(pedidoNaRegra(p, { politicaIds: [88372], tipos: ["REJEITADO TOTAL"] })).toBe(true);
    expect(pedidoNaRegra(p, { politicaIds: [10], tipos: ["REJEITADO TOTAL"] })).toBe(false);
  });

  it("item rejeitado sem política (id 0) conta pela política do cabeçalho", () => {
    const p = agruparPedidos([rejeitado({ idPolCom: 0, idPolComPedido: 88372 })])[0];
    expect(p.idPoliticas).toEqual([88372]);
    expect(pedidoNaRegra(p, { politicaIds: [88372], tipos: ["REJEITADO TOTAL"] })).toBe(true);
    /* Sem o cabeçalho (busca por CNPJ), o id 0 não vira política nenhuma. */
    expect(agruparPedidos([rejeitado({ idPolCom: 0 })])[0].idPoliticas).toEqual([]);
  });

  it("pedido com mais de uma política entra se QUALQUER uma for monitorada", () => {
    const misto = agruparPedidos([rejeitado({ idPolCom: 10 }), rejeitado({ idPolCom: 20, codProduto: 2 })])[0];
    expect(pedidoNaRegra(misto, { politicaIds: [20], tipos: ["REJEITADO TOTAL"] })).toBe(true);
  });
});

describe("avisos", () => {
  it("o aviso leva o cliente, o motivo mais frequente e o valor cortado em centavos", () => {
    const [p] = agruparPedidos([
      rejeitado({ motivoRejeicaoItem: "Falta de estoque", valorSolicitado: 10.005 }),
      rejeitado({ codProduto: 2, motivoRejeicaoItem: "Falta de estoque" }),
      rejeitado({ codProduto: 3, motivoRejeicaoItem: "Produto bloqueado" }),
    ]);
    expect(avisoDoPedido(p)).toMatchObject({
      cnpj: "11222333000181",
      razaoSocial: "FARMACIA TESTE LTDA",
      status: "REJEITADO TOTAL",
      itensCortados: 3,
      valorCortado: 50.01,
      motivo: "Falta de estoque",
    });
  });

  it("cada monitoramento enxerga só as suas políticas", () => {
    const pedidos = agruparPedidos([
      rejeitado({ codigoPedidoCliente: "1", idPolCom: 10 }),
      rejeitado({ codigoPedidoCliente: "2", idPolCom: 20 }),
    ]);
    expect(avisosDaRegra(pedidos, { politicaIds: [20], tipos: ["REJEITADO TOTAL"] }).map((a) => a.codigoPedidoCliente)).toEqual(["2"]);
  });

  it("uma chamada à API serve todos: a união das políticas, sem repetir", () => {
    expect(politicasDosMonitores([{ politicaIds: [88372, 10], tipos: [] }, { politicaIds: [10, 4879], tipos: [] }])).toEqual([10, 4879, 88372]);
  });

  it("o mesmo pedido vindo de dois monitoramentos aparece uma vez só em tela", () => {
    const a = { chave: "E|1|0001", dataPedido: "2026-10-13" as const };
    expect(semRepetidos([a, { ...a }, { ...a, dataPedido: "2026-10-12" as const }])).toHaveLength(2);
  });
});

describe("mensagem de WhatsApp", () => {
  const avisos = Array.from({ length: PEDIDOS_POR_MENSAGEM + 3 }, (_, n) =>
    avisoDoPedido(agruparPedidos([rejeitado({ codigoPedidoCliente: String(n + 1) })])[0])!,
  );

  it("é UMA mensagem por verificação, com o excedente resumido", () => {
    const msg = mensagemWhatsApp("Redes SC", avisos);
    expect(msg).toContain(`${avisos.length} pedidos novos com corte`);
    expect(msg.match(/^• /gm)).toHaveLength(PEDIDOS_POR_MENSAGEM);
    expect(msg).toContain("E mais 3 pedidos");
  });

  it("um pedido só fala no singular e não promete 'mais'", () => {
    const msg = mensagemWhatsApp("Redes SC", avisos.slice(0, 1));
    expect(msg).toContain("1 pedido novo com corte");
    expect(msg).not.toContain("E mais");
  });
});

describe("problemaNoMonitor", () => {
  it("aceita a configuração completa", () => {
    expect(problemaNoMonitor(config())).toBeNull();
  });

  it("exige nome, política, tipo, dia e janela coerente", () => {
    expect(problemaNoMonitor(config({ nome: "  " }))).toMatch(/nome/);
    expect(problemaNoMonitor(config({ politicaIds: [] }))).toMatch(/política/);
    expect(problemaNoMonitor(config({ tipos: [] }))).toMatch(/tipo/);
    expect(problemaNoMonitor(config({ diasSemana: [] }))).toMatch(/dia/);
    expect(problemaNoMonitor(config({ horaInicio: 18, horaFim: 8 }))).toMatch(/horário/);
  });

  it("monitoramento sem ninguém para avisar é recusado (rodaria e não diria nada a ninguém)", () => {
    expect(problemaNoMonitor(config({ destinatarioIds: [], destinoIds: [] }))).toMatch(/quem é avisado/);
    expect(problemaNoMonitor(config({ destinatarioIds: [], destinoIds: [7] }))).toBeNull();
  });
});
