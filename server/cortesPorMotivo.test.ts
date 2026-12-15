import { describe, expect, it } from "vitest";
import { detalharCortes } from "@shared/cortesPorMotivo";
import type { ItemPedido } from "@shared/pedidosCortados";

const item = (p: Partial<ItemPedido>): ItemPedido =>
  ({
    dataPedido: "2026-12-15",
    estado: "SC",
    cnpj: "1",
    razaoSocial: "Loja 1",
    grupoCliente: "",
    origem: "ELETRONICO",
    layout: "REDE ALFA",
    codigoPedidoCliente: "P1",
    numeroDesdobramento: 1,
    numeroPedidoVenda: "V1",
    motivoRejeicaoPedido: null,
    codProduto: 1,
    ean: "",
    descricao: "Prod",
    fabricante: "Fab",
    idPolCom: 0,
    idPolComPedido: null,
    politica: "",
    qtdSolicitada: 10,
    qtdAtendida: 0,
    qtdCortada: 10,
    statusAtendimento: "REJEITADO TOTAL",
    motivoRejeicaoItem: "PRODUTO SEM ESTOQUE",
    precoUnitario: 10,
    descontoPerc: 0,
    valorSolicitado: 100,
    valorAtendido: 0,
    numeroNota: null,
    qtdFaturada: 0,
    ...p,
  }) as ItemPedido;

describe("detalharCortes", () => {
  it("agrupa por motivo com valor, itens e pedidos, maior valor primeiro", () => {
    const r = detalharCortes(
      [
        item({}),
        item({ codProduto: 2, valorSolicitado: 50 }),
        item({
          codigoPedidoCliente: "P2",
          motivoRejeicaoItem: "ESTOQUE INSUFICIENTE",
          valorSolicitado: 300,
          valorAtendido: 100,
          statusAtendimento: "PARCIAL",
        }),
      ],
      "rede alfa",
      "UNIFICADO",
    );
    expect(r.totais).toEqual({ valorCortado: 350, itens: 3, pedidos: 2 });
    expect(r.motivos.map((m) => [m.motivo, m.valorCortado, m.itens, m.pedidos])).toEqual([
      ["ESTOQUE INSUFICIENTE", 200, 1, 1],
      ["PRODUTO SEM ESTOQUE", 150, 2, 1],
    ]);
    expect(r.pedidos[0].numero).toBe("P2");
  });

  it("filtra layout, região e itens aprovados; sem motivo vira o rótulo padrão", () => {
    const r = detalharCortes(
      [
        item({ layout: "OUTRA" }),
        item({ estado: "RS" }),
        item({ statusAtendimento: "APROVADO" }),
        item({
          motivoRejeicaoItem: null,
          codigoPedidoCliente: "P9",
          statusAtendimento: "PARCIAL",
          valorAtendido: 40,
        }),
      ],
      "REDE ALFA",
      "SC",
    );
    expect(r.totais.itens).toBe(1);
    expect(r.motivos[0].motivo).toBe("Sem motivo informado");
  });

  it("limita a lista de pedidos aos de maior valor", () => {
    const itens = [1, 2, 3].map((n) =>
      item({ codigoPedidoCliente: `P${n}`, valorSolicitado: n * 10 }),
    );
    const r = detalharCortes(itens, "REDE ALFA", "UNIFICADO", 2);
    expect(r.pedidos.map((p) => p.numero)).toEqual(["P3", "P2"]);
    expect(r.pedidosTruncados).toBe(true);
    expect(r.totais.pedidos).toBe(3);
  });
});
