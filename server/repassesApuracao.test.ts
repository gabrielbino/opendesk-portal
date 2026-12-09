/**
 * Apuração mensal do repasse (shared/repassesApuracao.ts): períodos, leitura das consultas do ERP,
 * itens e devoluções. As travas pegam falhas SILENCIOSAS — a apuração devolve número plausível e
 * errado: compra de fora da vigência entrando, devolução sumindo entre dois meses, devolução abatendo
 * a linha errada.
 */
import { describe, expect, it } from "vitest";

import {
  devolucoesNovas,
  lerCompra,
  lerDevolucao,
  montarItens,
  periodoDoMes,
  periodosDoContrato,
  politicaDaOrigem,
  type CompraErp,
  type DevolucaoErp,
} from "@shared/repassesApuracao";

const LOJA = "09401416000196";

function compra(p: Partial<CompraErp>): CompraErp {
  return { cnpj: LOJA, serie: "1", nota: 1, emissao: "2026-10-10", codProduto: 2998, descricao: "MELATOMAX", codFabricante: 10, politica: "6 SC ECOFITUS FARMARCAS", valor: 100, ...p };
}
function devolucao(p: Partial<DevolucaoErp>): DevolucaoErp {
  return { cnpj: LOJA, protocolo: 219623, nota: 111, entrada: "2026-10-30", motivo: "EDD", codProduto: 2998, valor: 40.8, serieOrigem: null, notaOrigem: null, ...p };
}
const classif = () => ({ classe: "ALIMENTO_SUPLEMENTO" as const, codFabricante: 10, descricao: "MELATOMAX" });

describe("períodos do contrato", () => {
  it("mensal: cada mês da vigência, recortando o mês parcial", () => {
    const p = periodosDoContrato("2026-07-15", "2026-09-30", "mensal");
    expect(p.map((x) => [x.inicio, x.fim, x.rotulo])).toEqual([
      ["2026-07-15", "2026-07-31", "jul/2026"],
      ["2026-08-01", "2026-08-31", "ago/2026"],
      ["2026-09-01", "2026-09-30", "set/2026"],
    ]);
  });

  it("trimestral: três meses a partir do início da vigência (Morada)", () => {
    const p = periodosDoContrato("2026-04-01", "2026-06-30", "trimestral");
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ inicio: "2026-04-01", fim: "2026-06-30", rotulo: "abr/2026 a jun/2026" });
    expect(p[0].meses).toHaveLength(3);
    expect(periodoDoMes(p, "2026-05")?.inicio).toBe("2026-04-01");
    expect(periodoDoMes(p, "2026-07")).toBeNull();
  });
});

describe("leitura das consultas", () => {
  it("lê a linha real da repasses_compras e recusa a incompleta", () => {
    const r = lerCompra(
      { qtd: 6, valor: 32.94, dat_emissao: "2026-08-18", cod_cliente: 10308, seq_item: 1, descricao: "GT CETOCONAZOL", politica: "3 SC ESPECIAL.", cod_produto: 8036, serie: "1", pedido: 8792968, cod_estabe: 1, cod_fabricante: 41, nota: 1675843, dat_pedido: "2026-08-17" },
      "93.487.326/0001-76",
    );
    expect(r).toMatchObject({ cnpj: "93487326000176", nota: 1675843, emissao: "2026-08-18", codProduto: 8036, politica: "3 SC ESPECIAL.", valor: 32.94 });
    expect(lerCompra({ valor: 1, nota: 1, dat_emissao: "2026-08-18" }, LOJA)).toBeNull();
  });

  it("lê a linha real da repasses_devolucoes, com ou sem a nota de origem", () => {
    const r = lerDevolucao({ protocolo: 219623, qtd: 3, dat_entrada: "2026-10-30", cod_produto: 2998, valor: 40.8, cod_estabe: 1, cod_motivo: "EDD", nota: 111 }, LOJA);
    expect(r).toMatchObject({ protocolo: 219623, entrada: "2026-10-30", motivo: "EDD", valor: 40.8, notaOrigem: null });
    expect(lerDevolucao({ protocolo: 1, dat_entrada: "2026-10-30", cod_produto: 2, valor: 1, nota_origem: 1711821, serie_origem: "1" }, LOJA)?.notaOrigem).toBe(1711821);
  });
});

describe("política da venda de origem", () => {
  it("usa a nota de origem quando a consulta traz", () => {
    const compras = [compra({ nota: 1711821, politica: "1 SC OL TEUTO" }), compra({ nota: 1711900, emissao: "2026-10-25", politica: "3 SC ESPECIAL" })];
    expect(politicaDaOrigem(devolucao({ notaOrigem: 1711821 }), compras)).toEqual({ politica: "1 SC OL TEUTO", origem: "nota_de_origem" });
  });

  /* TRAVA: a venda de origem nunca é posterior à devolução. */
  it("trava: sem nota de origem, a última compra ATÉ a devolução — nunca uma depois", () => {
    const compras = [
      compra({ emissao: "2026-10-01", politica: "A" }),
      compra({ emissao: "2026-10-29", politica: "B" }),
      compra({ emissao: "2026-10-31", politica: "DEPOIS" }),
    ];
    expect(politicaDaOrigem(devolucao({}), compras)).toEqual({ politica: "B", origem: "ultima_compra" });
    expect(politicaDaOrigem(devolucao({ codProduto: 1 }), compras).origem).toBe("nao_encontrada");
  });
});

describe("itens do período", () => {
  const out = periodosDoContrato("2026-07-01", "2026-12-31", "mensal").find((p) => p.rotulo === "out/2026")!;

  it("soma por loja × produto × política e só o que foi emitido no mês", () => {
    const r = montarItens(
      out,
      [compra({ valor: 10 }), compra({ valor: 5.5, nota: 2 }), compra({ emissao: "2026-09-30", valor: 999 }), compra({ politica: "OL X", valor: 1 })],
      [],
      classif,
    );
    expect(r.meses[0].map((i) => [i.politica, i.valor])).toEqual([
      ["6 SC ECOFITUS FARMARCAS", 15.5],
      ["OL X", 1],
    ]);
  });

  /* TRAVA: compra do dia 30, devolução no dia 1º — entra no mês da ENTRADA e acha a origem na folga. */
  it("trava: devolução entra no mês da entrada e abate a linha da venda de outubro", () => {
    const nov = periodosDoContrato("2026-07-01", "2026-12-31", "mensal").find((p) => p.rotulo === "nov/2026")!;
    const compras = [compra({ emissao: "2026-10-30", politica: "1 SC OL TEUTO" })];
    const dev = [devolucao({ entrada: "2026-11-02" })];
    expect(montarItens(out, compras, dev, classif).devolucoes).toEqual([]);
    const r = montarItens(nov, compras, dev, classif);
    expect(r.meses[0]).toHaveLength(1);
    expect(r.meses[0][0]).toMatchObject({ valor: 0, devolucao: 40.8, politica: "1 SC OL TEUTO", protocolo: 219623 });
    expect(r.devolucoes[0].origemPolitica).toBe("ultima_compra");
  });

  it("acerto de período fechado cai no primeiro mês do período aberto", () => {
    const tri = periodosDoContrato("2026-10-01", "2026-12-31", "trimestral")[0];
    const r = montarItens(tri, [], [devolucao({ entrada: "2026-09-20", acertoDe: "set/2026" })], classif);
    expect(r.meses.map((m) => m.length)).toEqual([1, 0, 0]);
    expect(r.meses[0][0].acertoDe).toBe("set/2026");
  });
});

describe("conferência depois do fechamento", () => {
  it("acha o protocolo novo com entrada no período fechado", () => {
    const set = { inicio: "2026-09-01", fim: "2026-09-30" };
    const atuais = [devolucao({ protocolo: 1, entrada: "2026-09-10" }), devolucao({ protocolo: 2, entrada: "2026-09-29" }), devolucao({ protocolo: 3, entrada: "2026-10-01" })];
    expect(devolucoesNovas([1], atuais, set).map((d) => d.protocolo)).toEqual([2]);
  });
});
