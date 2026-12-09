import { describe, expect, it } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { condicaoSituacao } from "./db/pescadorHistorico";
import {
  TOLERANCIA_PADRAO,
  diferencaUnitaria,
  lerTolerancia,
  linhasDaCarga,
  problemaNaTolerancia,
  serieDiaria,
  situacaoPreco,
  type HistoricoApiLinha,
} from "@shared/pescadorHistorico";

function linha(o: Partial<HistoricoApiLinha>): HistoricoApiLinha {
  return {
    estabelecimento: "1", numeroNota: "1000", serieNota: "1", seqItem: 1, dataEmissao: "2026-10-01", pedidoVenda: null,
    cnpjCliente: null, codigoPedidoCliente: null, codInterno: "15709", ean: null, descricao: "PRODUTO", fabricante: null,
    politica: "POL", idPolCom: 88372, embalagem: null, codLote: "L1", loteVencimento: null, qtdFaturada: 1, precoBruto: 10,
    descontoPerc: 0, precoLiquido: 10, valorStUnitario: 0, precoFinal: 10, valorTotalItem: 10, precoPoliticaVenda: 10,
    descontoPoliticaPerc: 0, precoPoliticaHoje: 10, ...o,
  };
}

describe("situacaoPreco", () => {
  it("divergência é diferença ESTRITAMENTE acima da tolerância (R$ 0,01 de diferença não conta)", () => {
    expect(situacaoPreco(10.01, 10, 0.01)).toBe("ok");
    expect(situacaoPreco(9.99, 10, 0.01)).toBe("ok");
    expect(situacaoPreco(10.02, 10, 0.01)).toBe("acima");
    expect(situacaoPreco(9.98, 10, 0.01)).toBe("abaixo");
  });

  it("compara em centavos: ruído de ponto flutuante não vira divergência", () => {
    /* 27,46 × (1 − 93,19%) = 1,870374 — o caso real do Tramadol. */
    expect(situacaoPreco(1.87, 27.46 * (1 - 0.9319), 0.01)).toBe("ok");
    expect(situacaoPreco(0.1 + 0.2, 0.3, 0)).toBe("ok");
  });

  it("com tolerância zero, 1 centavo já é divergência (era o arredondamento que o padrão absorve)", () => {
    expect(situacaoPreco(10.01, 10, 0)).toBe("acima");
  });

  it("política sem preço na venda NUNCA é 'na política' — é o caso que mais importa mostrar", () => {
    expect(situacaoPreco(7.21, 0, 0.01)).toBe("sem_politica");
    expect(situacaoPreco(7.21, null, 100)).toBe("sem_politica");
  });

  it("a tolerância vale para os dois lados", () => {
    expect(situacaoPreco(10.5, 10, 0.5)).toBe("ok");
    expect(situacaoPreco(9.5, 10, 0.5)).toBe("ok");
    expect(situacaoPreco(9.49, 10, 0.5)).toBe("abaixo");
  });
});

describe("situação no SQL (filtro, KPIs e planilha)", () => {
  const consulta = (s: Parameters<typeof condicaoSituacao>[0], tol: number) => new MySqlDialect().sqlToQuery(condicaoSituacao(s, tol));

  it("a tolerância chega à consulta em CENTAVOS inteiros, como na regra pura", () => {
    /* Em reais, `0.01` comparado com a diferença em centavos marcaria quase toda venda como fora
       da política — e a tela continuaria respondendo normalmente. Verificado contra o banco de dev
       em out/2026: SQL e `situacaoPreco` contaram igual nas tolerâncias 0, 0,01, 0,50 e 2,00. */
    expect(consulta("acima", 0.01).params).toContain(1);
    expect(consulta("abaixo", 0.5).params).toContain(-50);
    expect(consulta("ok", 2).params).toEqual(expect.arrayContaining([-200, 200]));
    expect(consulta("acima", 0.01).sql).toMatch(/ROUND\(.*\* 100\)/);
  });

  it("'sem preço na venda' não depende da tolerância e entra nas outras como exclusão", () => {
    expect(consulta("sem_politica", 5).params).toEqual([]);
    for (const s of ["acima", "abaixo", "ok"] as const) expect(consulta(s, 0.01).sql).toMatch(/NOT \(/);
  });
});

describe("diferencaUnitaria", () => {
  it("praticado − política, em reais; sem política não há diferença a medir", () => {
    expect(diferencaUnitaria(39.89, 37.99)).toBe(1.9);
    expect(diferencaUnitaria(7.21, 0)).toBeNull();
  });
});

describe("tolerância", () => {
  it("lê o parâmetro gravado e volta ao padrão quando ele não é um valor válido (NaN calaria tudo)", () => {
    expect(lerTolerancia("0.05")).toBe(0.05);
    expect(lerTolerancia("0,10")).toBe(0.1);
    expect(lerTolerancia("")).toBe(TOLERANCIA_PADRAO);
    expect(lerTolerancia("abc")).toBe(TOLERANCIA_PADRAO);
    expect(lerTolerancia("-1")).toBe(TOLERANCIA_PADRAO);
    expect(lerTolerancia(undefined)).toBe(TOLERANCIA_PADRAO);
  });

  it("recusa negativo, acima do teto e mais de 2 casas", () => {
    expect(problemaNaTolerancia(0)).toBeNull();
    expect(problemaNaTolerancia(1.5)).toBeNull();
    expect(problemaNaTolerancia(-0.01)).toMatch(/negativa/);
    expect(problemaNaTolerancia(1000)).toMatch(/até/);
    expect(problemaNaTolerancia(0.015)).toMatch(/2 casas/);
  });
});

describe("linhasDaCarga", () => {
  it("fica só o que está no intervalo regravado, e sem repetir a chave da nota", () => {
    const r = linhasDaCarga(
      [
        linha({ dataEmissao: "2026-10-01" }),
        linha({ dataEmissao: "2026-10-01" }),
        linha({ dataEmissao: "2026-10-01", seqItem: 2 }),
        linha({ dataEmissao: "2026-10-01", estabelecimento: "2" }),
        linha({ dataEmissao: "2026-09-30", seqItem: 3 }),
        linha({ dataEmissao: null, seqItem: 4 }),
      ],
      "2026-10-01",
      "2026-10-02",
    );
    /* Mesma nota em outro estabelecimento NÃO é repetida (a chave tem o estabelecimento). */
    expect(r.validas).toHaveLength(3);
    expect(r.repetidas).toBe(1);
    expect(r.foraDoIntervalo).toBe(2);
  });

  it("nota emitida no sábado dentro do intervalo entra (a carga regrava o intervalo contínuo)", () => {
    expect(linhasDaCarga([linha({ dataEmissao: "2026-10-03" })], "2026-10-01", "2026-10-05").validas).toHaveLength(1);
  });
});

describe("serieDiaria", () => {
  it("um ponto por dia, com média PONDERADA pela quantidade", () => {
    const s = serieDiaria([
      linha({ dataEmissao: "2026-10-02", qtdFaturada: 1, precoLiquido: 20, precoPoliticaVenda: 10 }),
      linha({ dataEmissao: "2026-10-01", qtdFaturada: 9, precoLiquido: 10, precoPoliticaVenda: 10 }),
      linha({ dataEmissao: "2026-10-01", qtdFaturada: 1, precoLiquido: 20, precoPoliticaVenda: 10 }),
    ]);
    expect(s.map((p) => p.dia)).toEqual(["2026-10-01", "2026-10-02"]);
    expect(s[0]).toMatchObject({ praticado: 11, politica: 10, menor: 10, maior: 20, quantidade: 10 });
  });

  it("dia só com política sem preço fica sem a linha da política (não desenha zero)", () => {
    expect(serieDiaria([linha({ precoPoliticaVenda: 0 })])[0].politica).toBeNull();
  });
});
