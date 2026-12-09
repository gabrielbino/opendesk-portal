import { describe, it, expect } from "vitest";

import {
  clampHHMM,
  curvaDoDia,
  valorPorHora,
  dentroDaJanela,
  ehDiaUtil,
  formatarHHMM,
  slot30,
  variacaoPct,
} from "@shared/indicadoresHistorico";

describe("indicadoresHistorico (regra pura)", () => {
  it("slot30 faz piso do minuto em :00 / :30", () => {
    expect(slot30(8, 0)).toBe("08:00");
    expect(slot30(8, 29)).toBe("08:00");
    expect(slot30(8, 30)).toBe("08:30");
    expect(slot30(8, 47)).toBe("08:30");
    expect(slot30(22, 0)).toBe("22:00");
  });

  it("formatarHHMM zero-pad", () => {
    expect(formatarHHMM(9, 5)).toBe("09:05");
    expect(formatarHHMM(14, 20)).toBe("14:20");
  });

  it("dentroDaJanela é inclusiva em 08:00 e 22:00", () => {
    expect(dentroDaJanela(7 * 60 + 59)).toBe(false);
    expect(dentroDaJanela(8 * 60)).toBe(true); // 08:00
    expect(dentroDaJanela(14 * 60 + 20)).toBe(true);
    expect(dentroDaJanela(22 * 60)).toBe(true); // 22:00
    expect(dentroDaJanela(22 * 60 + 1)).toBe(false);
  });

  it("clampHHMM limita à janela", () => {
    expect(clampHHMM("07:30")).toBe("08:00");
    expect(clampHHMM("14:20")).toBe("14:20");
    expect(clampHHMM("23:10")).toBe("22:00");
  });

  it("variacaoPct compara atual vs anterior; null sem base", () => {
    expect(variacaoPct(120, 100)).toBeCloseTo(20);
    expect(variacaoPct(80, 100)).toBeCloseTo(-20);
    expect(variacaoPct(100, 0)).toBeNull();
    expect(variacaoPct(100, null)).toBeNull();
  });

  it("ehDiaUtil: seg–sex true, sáb/dom false (determinístico)", () => {
    // Semana de referência: 2026-08-24 (seg) … 2026-08-30 (dom).
    expect(ehDiaUtil("2026-08-24")).toBe(true); // segunda
    expect(ehDiaUtil("2026-08-28")).toBe(true); // sexta
    expect(ehDiaUtil("2026-08-29")).toBe(false); // sábado
    expect(ehDiaUtil("2026-08-30")).toBe(false); // domingo
    expect(ehDiaUtil("")).toBe(false);
  });
});

describe("curvaDoDia (Modo TV)", () => {
  const f = (hhmm: string, estado: string, valorPedido: number, qtdTotal: number) => ({ hhmm, estado, valorPedido, qtdTotal });

  it("soma os layouts de cada foto, em ordem de horário, e o Unificado = SC + RS", () => {
    const c = curvaDoDia([
      f("09:00", "SC", 100, 3),
      f("08:30", "SC", 40, 1),
      f("09:00", "SC", 50, 2), // outro layout na mesma foto
      f("09:00", "RS", 30, 1),
      f("08:30", "RS", 10, 1),
    ]);
    expect(c.SC).toEqual([
      { hhmm: "08:30", valor: 40, pedidos: 1 },
      { hhmm: "09:00", valor: 150, pedidos: 5 },
    ]);
    expect(c.RS.map((p) => p.valor)).toEqual([10, 30]);
    expect(c.UNIFICADO).toEqual([
      { hhmm: "08:30", valor: 50, pedidos: 2 },
      { hhmm: "09:00", valor: 180, pedidos: 6 },
    ]);
  });

  it("cada foto já é acumulado: não soma uma foto com a anterior", () => {
    const c = curvaDoDia([f("08:00", "SC", 100, 1), f("08:30", "SC", 100, 1)]);
    expect(c.SC.map((p) => p.valor)).toEqual([100, 100]);
  });

  it("horário sem foto não vira ponto zerado, e estado fora de SC/RS fica de fora", () => {
    const c = curvaDoDia([f("08:00", "SC", 10, 1), f("10:00", "SC", 30, 2), f("09:00", "PR", 99, 9)]);
    expect(c.SC.map((p) => p.hhmm)).toEqual(["08:00", "10:00"]);
    expect(c.UNIFICADO.map((p) => p.hhmm)).toEqual(["08:00", "10:00"]);
  });
});

describe("valorPorHora (Modo TV)", () => {
  const p = (hhmm: string, valor: number) => ({ hhmm, valor });

  it("a diferença entre leituras vai para a hora em que o intervalo começou", () => {
    const h = valorPorHora([p("08:00", 100), p("08:30", 150), p("09:00", 400), p("09:30", 430)], null);
    // antes das 08:00 = 100 (hora 07); 08:00→09:00 = 300 (hora 08); 09:00→09:30 = 30 (hora 09)
    expect(h).toEqual([
      { hora: "07", valor: 100 },
      { hora: "08", valor: 300 },
      { hora: "09", valor: 30 },
    ]);
  });

  it("a leitura ao vivo fecha o último intervalo e soma na hora corrente", () => {
    const h = valorPorHora([p("10:00", 1000), p("10:30", 1200)], p("10:47", 1260));
    expect(h.at(-1)).toEqual({ hora: "10", valor: 260 });
  });

  it("queda entre leituras conta zero e hora sem movimento aparece zerada", () => {
    const h = valorPorHora([p("08:00", 100), p("08:30", 90), p("10:00", 90), p("10:30", 200)], null);
    expect(h).toEqual([
      { hora: "07", valor: 100 },
      { hora: "08", valor: 0 },
      { hora: "09", valor: 0 },
      { hora: "10", valor: 110 },
    ]);
  });

  it("sem foto não há série", () => {
    expect(valorPorHora([], p("09:00", 500))).toEqual([]);
  });
});
