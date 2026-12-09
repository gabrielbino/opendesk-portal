import { describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { memoriaCalculo } from "../shared/precificador";
import { calcMarkup, calcMc, COM_MOVIMENTO, memoriaMc, SEM_VALOR, simularLinha } from "../shared/pescadorTriagem";
import { funilSql } from "./db/funilSql";
import { pescadorTriagem } from "../drizzle/schema";

const dialeto = new MySqlDialect();
const texto = (s: SQL | undefined) => (s ? dialeto.sqlToQuery(s) : undefined);

describe("funil de coluna resolvido no servidor (funilSql)", () => {
  const col = pescadorTriagem.fornecedor;

  it("nada marcado = não filtra", () => {
    expect(funilSql(col, undefined, SEM_VALOR)).toBeUndefined();
    expect(funilSql(col, [], SEM_VALOR)).toBeUndefined();
  });

  it("valores comuns viram IN com parâmetros (nunca texto colado)", () => {
    const q = texto(funilSql(col, ["ACME", "EMS"], SEM_VALOR))!;
    expect(q.sql).toMatch(/in \(\?, \?\)/i);
    expect(q.params).toEqual(["ACME", "EMS"]);
  });

  it("trava: só \"(vazio)\" marcado FILTRA pelos vazios — nunca vira \"não filtre\"", () => {
    /* O modo de falhar é silencioso: sem o ramo da sentinela a lista sairia vazia, e vazio é
       "mostre tudo" — marcar "(vazio)" traria o catálogo inteiro com a tela respondendo normal. */
    const q = texto(funilSql(col, [SEM_VALOR], SEM_VALOR));
    expect(q).toBeDefined();
    expect(q!.sql).toMatch(/is null/i);
    expect(q!.params).not.toContain(SEM_VALOR);
  });

  it("valor + vazio + opção extra entram no MESMO OU", () => {
    const extra = sql`1 = 1`;
    const q = texto(funilSql(pescadorTriagem.acompanhamento, ["Caiu", SEM_VALOR, COM_MOVIMENTO], SEM_VALOR, { [COM_MOVIMENTO]: extra }))!;
    expect(q.sql).toMatch(/ in \(\?\)/i);
    expect(q.sql).toMatch(/is null/i);
    expect(q.sql).toMatch(/1 = 1/);
    expect(q.sql).toMatch(/ or /i);
    expect(q.params).toEqual(["Caiu"]);
  });
});

/* Linha típica: 30% de despesas somadas e custo médio de R$ 5,00. */
const linha = {
  percIcms: 17,
  percPis: 1.65,
  percCofins: 7.6,
  percComissao: 3.75,
  percFrete: 0,
  percInvestEmp: 0,
  percAssociativismo: 0,
  percPerdasVencidos: 0,
  percContratos: 0,
  vlrCustoMedio: 5,
  precoUnitario: 10,
  /* Valor da CONSULTA — de propósito diferente da conta, para ver quem manda sem simulação. */
  percMc: 19.9,
};

describe("memória da MC (memoriaMc) — produto 32578, o caso validado em 28/09/2026", () => {
  const sabonete = {
    percIcms: 12, percPis: 0, percCofins: 0, percComissao: 4, percFrete: 4,
    percInvestEmp: 0, percAssociativismo: 0, percPerdasVencidos: 1, percContratos: 0.5,
    vlrCustoMedio: 1.9536,
  };
  const resultado = (custo: number) =>
    memoriaMc({ ...sabonete, vlrCustoMedio: custo }, 2.69, {})[0]!.passos.find((p) => p.resultado)!.valor;

  it("com o custo da consulta 15 (4 casas) a MC é 5,88% — o 5,9% do Pescador com 1 casa", () => {
    expect(resultado(1.9536)).toBe(5.88);
  });

  it("com o custo de 2 casas da 1026 (1,95) a MESMA conta dá 6,01% — o número da Formação de Preço", () => {
    /* A diferença entre os painéis é o custo, não a fórmula. */
    expect(resultado(1.95)).toBe(6.01);
  });

  it("trava: nas mesmas entradas, a memória é IDÊNTICA à da Formação de Preço (linhas, textos e valores)", () => {
    /* As duas modais explicam a mesma conta; se um dos lados mudar o texto, a ordem ou um valor, o
       operador volta a ver duas memórias diferentes para o mesmo produto. */
    const pescador = memoriaMc({ ...sabonete, vlrCustoMedio: 1.95 }, 3.7, { comissao: 1.5 });
    const formacao = memoriaCalculo(
      { vlVenda: 3.7, vlCusto: 1.95 },
      { pcIcms: 12, pcPisCofins: 0, pcComissao: 1.5, pcExtra: 1.5, pcFrete: 4 } as never,
    );
    for (const titulo of ["Margem de contribuição (MC %)", "Markup"]) {
      const a = pescador.find((b) => b.titulo === titulo)!;
      const b = formacao.find((x) => x.titulo === titulo)!;
      expect(a.formula).toBe(b.formula);
      expect(a.passos).toEqual(b.passos);
    }
  });

  it("custo com mais de 2 casas diz a precisão da consulta", () => {
    const custo = memoriaMc(sabonete, 2.69, {})[0]!.passos.find((p) => p.rotulo === "Custo médio comercial");
    expect(custo?.detalhe).toBe("1,9536 na consulta");
  });

  it("com repasse, a base aparece no rótulo (preço − repasse) e o % é o nominal sobre ela", () => {
    const icms = memoriaMc({ ...sabonete, percRepasse: 10, percIcms: 10.8 }, 10, {})[0]!.passos.find((p) => p.rotulo === "ICMS");
    expect(icms).toMatchObject({ detalhe: "12% de 9,00 (preço − repasse)", valor: 1.08 });
  });

  it("premissa sobrescrita entra na memória", () => {
    const frete = memoriaMc(sabonete, 2.69, { frete: 1 })[0]!.passos.find((p) => p.rotulo === "Frete");
    expect(frete).toMatchObject({ detalhe: "1% de 2,69", valor: 0.03 });
  });
});

describe("MC do Pescador (shared/pescadorTriagem)", () => {
  it("MC = preço × (1 − Σperc) − custo médio", () => {
    const { valor, perc } = calcMc(10, linha, {});
    expect(valor).toBeCloseTo(10 * (1 - 0.3) - 5, 10);
    expect(perc).toBeCloseTo(20, 10);
  });

  it("premissa sobrescrita substitui a da linha (não soma)", () => {
    const { perc } = calcMc(10, { ...linha, percFrete: 2 }, { frete: 1 });
    expect(perc).toBeCloseTo(19, 10);
  });

  it("sem preço não há MC nem markup", () => {
    expect(calcMc(null, linha, {})).toEqual({ valor: null, perc: null });
    expect(calcMarkup(0, 5)).toBeNull();
    expect(calcMarkup(10, null)).toBeNull();
  });

  it("sem simulação, a MC% é a da consulta — a tela não reconstrói o número da base", () => {
    const sim = simularLinha(linha, undefined, {});
    expect(sim.simulada).toBe(false);
    expect(sim.percMc).toBe(19.9);
    expect(sim.preco).toBe(10);
    expect(sim.markup).toBeCloseTo(100, 10);
  });

  it("preço editado recalcula MC% e markup pelo preço novo", () => {
    const sim = simularLinha(linha, 20, {});
    expect(sim.simulada).toBe(true);
    expect(sim.percMc).toBeCloseTo(((20 * 0.7 - 5) / 20) * 100, 10);
    expect(sim.markup).toBeCloseTo(300, 10);
  });

  it("campo de preço apagado (null) é simulação sem preço — não volta ao original", () => {
    const sim = simularLinha(linha, null, {});
    expect(sim.simulada).toBe(true);
    expect(sim.preco).toBeNull();
    expect(sim.percMc).toBeNull();
  });

  it("premissa de comissão SUBSTITUI a comissão do produto (não soma)", () => {
    // linha: comissão 3,75%; premissa 4% → MC cai 0,25 p.p.
    const base = calcMc(10, linha, {}).perc!;
    expect(calcMc(10, linha, { comissao: 4 }).perc!).toBeCloseTo(base - 0.25, 10);
  });

  it("trava: comissão e frete sobrescritos incidem sobre a BASE (preço × fator de repasse), como na consulta", () => {
    /* A consulta faz comissão = preço·(1−repasse)·%; somar a premissa crua daria MC menor que a da
       consulta em todo produto com repasse — e a tela seguiria respondendo normalmente. */
    const comRepasse = { ...linha, percRepasse: 10, percComissao: 0, percFrete: 0 };
    const semNada = calcMc(10, comRepasse, {}).perc!;
    expect(calcMc(10, comRepasse, { comissao: 4 }).perc!).toBeCloseTo(semNada - 3.6, 10);
    expect(calcMc(10, comRepasse, { frete: 4 }).perc!).toBeCloseTo(semNada - 3.6, 10);
    /* Contratos (e invest./assoc./perdas) incidem sobre o PREÇO: sem ajuste. */
    expect(calcMc(10, comRepasse, { contratos: 4 }).perc!).toBeCloseTo(semNada - 4, 10);
  });

  it("premissa editada sozinha já liga a simulação", () => {
    const sim = simularLinha(linha, undefined, { contratos: 1 });
    expect(sim.simulada).toBe(true);
    expect(sim.percMc).toBeCloseTo(19, 10);
  });
});
