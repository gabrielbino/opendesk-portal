import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DIAS_UTEIS_JANELA,
  agruparEmPedidos,
  assinaturaPoliticas,
  diasCarregados,
  ehDiaUtil,
  idsDePoliticas,
  planoDaCarga,
  ultimosDiasUteis,
  type PedidoApiLinha,
} from "../shared/pescadorPedidosCarga";
import { motivoDoItem } from "../shared/pedidosEletronicos";

const linha = (o: Partial<PedidoApiLinha>): PedidoApiLinha => ({
  dataPedido: "2026-09-29",
  cnpjCliente: "92422557000210",
  codigoPedidoCliente: "0058390265",
  numeroDesdobramento: 1,
  numeroPedidoVenda: "0",
  valorTotalPedido: 21.51,
  motivoRejeicaoPedido: null,
  codInterno: "8397",
  ean: "7896112144892",
  descricao: "FERRONIL",
  fabricante: "TEUTO",
  politica: "KA SC ALFA MED 63D",
  idPolCom: 88372,
  qtdSolicitada: 1,
  qtdAtendida: 1,
  statusAtendimento: "APROVADO",
  motivoRejeicaoItem: null,
  precoUnitarioPedido: 4.73,
  descontoPedidoPerc: 74.29,
  valorTotalItemPedido: 4.73,
  valorAtendidoItem: 4.73,
  numeroNota: null,
  qtdFaturada: 0,
  ...o,
});

describe("carga dos pedidos do Pescador — janela de dias úteis", () => {
  it("dia útil é segunda a sexta", () => {
    expect(ehDiaUtil("2026-09-28")).toBe(true); // segunda
    expect(ehDiaUtil("2026-10-02")).toBe(true); // sexta
    expect(ehDiaUtil("2026-10-03")).toBe(false); // sábado
    expect(ehDiaUtil("2026-10-04")).toBe(false); // domingo
  });

  it("a janela tem 15 dias úteis, terminando hoje, sem fim de semana", () => {
    const j = ultimosDiasUteis("2026-09-29", DIAS_UTEIS_JANELA);
    expect(j).toHaveLength(15);
    expect(j[0]).toBe("2026-09-09");
    expect(j.at(-1)).toBe("2026-09-29");
    expect(j.every(ehDiaUtil)).toBe(true);
  });

  it("1ª carga (nada gravado): busca a janela inteira numa chamada", () => {
    const p = planoDaCarga("2026-09-29", new Set());
    expect(p).toMatchObject({ inicioJanela: "2026-09-09", de: "2026-09-09", ate: "2026-09-29" });
    expect(p.dias).toHaveLength(15);
  });

  it("dia normal: rebusca só o dia útil anterior e hoje", () => {
    const carregados = new Set(ultimosDiasUteis("2026-09-29", 15));
    const p = planoDaCarga("2026-09-30", carregados);
    expect(p.de).toBe("2026-09-29");
    expect(p.dias).toEqual(["2026-09-29", "2026-09-30"]);
  });

  it("segunda-feira: rebusca a SEXTA e hoje, nunca o fim de semana", () => {
    const carregados = new Set(ultimosDiasUteis("2026-10-02", 15));
    const p = planoDaCarga("2026-10-05", carregados);
    expect(p.dias).toEqual(["2026-10-02", "2026-10-05"]);
  });

  it("buraco no meio da janela é preenchido — a chamada vai do buraco até hoje", () => {
    const carregados = new Set(ultimosDiasUteis("2026-09-29", 15).filter((d) => d !== "2026-09-22"));
    const p = planoDaCarga("2026-09-30", carregados);
    expect(p.de).toBe("2026-09-22");
    expect(p.dias[0]).toBe("2026-09-22");
    expect(p.dias.at(-1)).toBe("2026-09-30");
  });

  it("TRAVA: dia carregado sem pedidos (feriado) conta como carregado — não é rebuscado para sempre", () => {
    // O controle é por DIA carregado, não por existir pedido gravado. Sem isso, um feriado no meio
    // da janela puxaria a chamada de volta até ele em toda carga, por 15 dias úteis.
    // Aqui o dia 15/09 é o "feriado": está no controle (foi carregado) mesmo sem nenhum pedido.
    const janela = ultimosDiasUteis("2026-09-29", 15);
    expect(janela).toContain("2026-09-15");
    const p = planoDaCarga("2026-09-30", new Set(janela));
    expect(p.dias).toEqual(["2026-09-29", "2026-09-30"]);
  });

  it("o que sai da janela é o que vem antes de inicioJanela", () => {
    expect(planoDaCarga("2026-09-30", new Set()).inicioJanela).toBe("2026-09-10");
  });
});

describe("carga dos pedidos do Pescador — motivo de rejeição", () => {
  it("item com motivo próprio fica com o dele", () => {
    expect(motivoDoItem({ statusAtendimento: "PARCIAL", motivoRejeicaoItem: "Falta de Estoque", motivoRejeicaoPedido: "X" })).toBe("Falta de Estoque");
  });

  it("rejeitado total sem motivo no item herda o do pedido", () => {
    expect(
      motivoDoItem({ statusAtendimento: "REJEITADO TOTAL", motivoRejeicaoItem: null, motivoRejeicaoPedido: "NAO ATINGIU VALOR MINIMO" }),
    ).toBe("NAO ATINGIU VALOR MINIMO");
  });

  it("TRAVA: aprovado ou parcial NÃO herda o motivo do pedido (o motivo não é dele)", () => {
    // Medido em set/2026: 8 itens aprovados em pedidos com motivo "ERRO DE DIGITAÇÃO". Herdar
    // poria esses itens nos chips de rejeição com um motivo que o ERP nunca deu a eles.
    for (const status of ["APROVADO", "PARCIAL"]) {
      expect(motivoDoItem({ statusAtendimento: status, motivoRejeicaoItem: null, motivoRejeicaoPedido: "ERRO DE DIGITAÇÃO" })).toBeNull();
    }
  });

  it("rejeitado total sem motivo em lugar nenhum fica sem motivo", () => {
    expect(motivoDoItem({ statusAtendimento: "REJEITADO TOTAL", motivoRejeicaoItem: null, motivoRejeicaoPedido: null })).toBeNull();
  });
});

describe("carga dos pedidos do Pescador — agrupamento", () => {
  it("linhas do mesmo pedido viram um pedido com vários itens, e o motivo final vai no item", () => {
    const { pedidos } = agruparEmPedidos(
      [
        linha({ codInterno: "1", statusAtendimento: "REJEITADO TOTAL", qtdAtendida: 0, motivoRejeicaoPedido: "NAO ATINGIU VALOR MINIMO" }),
        linha({ codInterno: "2", statusAtendimento: "REJEITADO TOTAL", qtdAtendida: 0, motivoRejeicaoPedido: "NAO ATINGIU VALOR MINIMO" }),
        linha({ codigoPedidoCliente: "OUTRO", codInterno: "3" }),
      ],
      ["2026-09-29"],
    );
    expect(pedidos).toHaveLength(2);
    const p = pedidos.find((x) => x.cabecalho.codigoPedidoCliente === "0058390265")!;
    expect(p.itens.map((i) => i.motivoRejeicaoItem)).toEqual(["NAO ATINGIU VALOR MINIMO", "NAO ATINGIU VALOR MINIMO"]);
  });

  it("desdobramentos do mesmo pedido do cliente são pedidos diferentes", () => {
    const { pedidos } = agruparEmPedidos([linha({ numeroDesdobramento: 1 }), linha({ numeroDesdobramento: 2 })], ["2026-09-29"]);
    expect(pedidos).toHaveLength(2);
  });

  it("TRAVA: linha de dia fora do plano é descartada — gravá-la a deixaria fora da próxima substituição", () => {
    const r = agruparEmPedidos(
      [linha({}), linha({ dataPedido: "2026-09-27", codigoPedidoCliente: "DOMINGO" }), linha({ cnpjCliente: null, codigoPedidoCliente: null })],
      ["2026-09-29"],
    );
    expect(r.pedidos).toHaveLength(1);
    expect(r.foraDosDias).toBe(1);
    expect(r.semChave).toBe(1);
  });
});

describe("carga do Pescador — políticas no controle de dias", () => {
  it("a assinatura não depende de ordem, espaço ou repetição — reordenar o parâmetro não recarrega a janela", () => {
    expect(assinaturaPoliticas("88372, 88371")).toBe("88371,88372");
    expect(assinaturaPoliticas("88371,88372,88371")).toBe("88371,88372");
    /* Ordem NUMÉRICA, não de texto: "9" antes de "10". */
    expect(assinaturaPoliticas("10, 9")).toBe("9,10");
    expect(idsDePoliticas("88372, abc, , 88371")).toEqual([88371, 88372]);
  });

  it("dia carregado com OUTRA lista de políticas conta como faltando — incluir uma política recarrega a janela inteira", () => {
    const controle = [
      { dia: "2026-10-20", politicas: "88372" },
      { dia: "2026-10-21", politicas: "88371,88372" },
      /* Carregado antes da coluna existir: sem a marca, não dá para saber com quais políticas. */
      { dia: "2026-10-19", politicas: null },
    ];
    expect([...diasCarregados(controle, "88371,88372")]).toEqual(["2026-10-21"]);
    /* E o plano rebusca todos os dias que não casam. */
    const plano = planoDaCarga("2026-10-21", diasCarregados(controle, "88371,88372"));
    expect(plano.dias).toHaveLength(DIAS_UTEIS_JANELA);
  });
});

describe("carga da Triagem — nunca pela metade", () => {
  const fonte = readFileSync(new URL("../server/pescadorApiSync.ts", import.meta.url), "utf8");

  it("apaga e regrava numa TRANSAÇÃO", () => {
    /* Sem ela, apagar a tabela e regravar em lotes deixou a Triagem com 2.000 de 4.048 produtos em
       out/2026: os 4 primeiros lotes entraram, o 5º falhou, e a tela mostrava meia carga sem erro. */
    const corpo = fonte.slice(fonte.indexOf("async function carregarTriagem"));
    expect(corpo).toMatch(/db\.transaction\(async \(tx\) => \{\s*await tx\.delete\(pescadorTriagem\)/);
    expect(fonte).not.toMatch(/\bdb\.delete\(pescadorTriagem\)/);
  });

  it("duas cargas da Triagem nunca se cruzam (fila)", () => {
    expect(fonte).toMatch(/export function syncPescadorTriagem\(\) \{\s*return emSerie\("triagem", carregarTriagem\);/);
  });
});
