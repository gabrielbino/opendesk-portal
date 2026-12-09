import { afterEach, describe, expect, it } from "vitest";

import {
  corrigirDiaIso,
  dataDoCalendario,
  diaDoCalendario,
  diaSP,
  diasEntre,
  ehDiaIso,
  fimDoDia,
  formatarDataBr,
  formatarDataBrCurta,
  formatarDataHoraBr,
  hojeSP,
  inicioDoDia,
  inicioDoMes,
  somarDias,
  somarMeses,
  ultimoDiaDoMes,
} from "@shared/datas";

/**
 * O contrato de `shared/datas.ts` é dar a MESMA resposta qualquer que seja o fuso de quem executa —
 * o navegador em BRT e a VM em UTC têm de concordar sobre "que dia é". Por isso as afirmações que
 * dependem de instante rodam em vários fusos dentro do mesmo processo: o Node relê
 * `process.env.TZ` a cada mudança, e é essa troca que expõe um getter local escondido.
 */
const FUSOS = ["UTC", "America/Sao_Paulo", "America/New_York", "Asia/Tokyo"];
const TZ_ORIGINAL = process.env.TZ;

afterEach(() => {
  if (TZ_ORIGINAL === undefined) delete process.env.TZ;
  else process.env.TZ = TZ_ORIGINAL;
});

const emTodosOsFusos = (nome: string, corpo: () => void) => {
  for (const tz of FUSOS) {
    it(`${nome} [TZ=${tz}]`, () => {
      process.env.TZ = tz;
      corpo();
    });
  }
};

describe("diaSP — o dia de calendário de São Paulo de um instante", () => {
  emTodosOsFusos("vira à meia-noite de SP, não à do runtime", () => {
    /* 02:59:59.999Z é 23:59:59.999 do dia 24 em SP; 03:00Z já é o dia 25. */
    expect(diaSP(Date.parse("2026-09-25T02:59:59.999Z"))).toBe("2026-09-24");
    expect(diaSP(Date.parse("2026-09-25T03:00:00.000Z"))).toBe("2026-09-25");
    expect(hojeSP(Date.parse("2026-09-25T15:00:00Z"))).toBe("2026-09-25");
  });
});

describe("inicioDoDia / fimDoDia / inicioDoMes", () => {
  emTodosOsFusos("as bordas são de SP, venha o dia como texto ou como instante", () => {
    expect(new Date(inicioDoDia("2026-09-25")).toISOString()).toBe("2026-09-25T03:00:00.000Z");
    expect(new Date(fimDoDia("2026-09-25")).toISOString()).toBe("2026-09-26T02:59:59.999Z");

    const meioDaTarde = Date.parse("2026-09-25T18:00:00Z");
    expect(inicioDoDia(meioDaTarde)).toBe(inicioDoDia("2026-09-25"));
    expect(fimDoDia(meioDaTarde)).toBe(fimDoDia("2026-09-25"));

    /* 23h em SP no dia 25 é 02h UTC do dia 26 — continua sendo o dia 25. */
    expect(inicioDoDia(Date.parse("2026-09-26T02:00:00Z"))).toBe(inicioDoDia("2026-09-25"));

    expect(new Date(inicioDoMes("2026-09-25")).toISOString()).toBe("2026-09-01T03:00:00.000Z");
    expect(inicioDoMes(meioDaTarde)).toBe(inicioDoDia("2026-09-01"));
  });

  it("dia inválido não vira borda silenciosamente", () => {
    expect(() => inicioDoDia("2026-02-30")).toThrow(RangeError);
    expect(() => fimDoDia("25/09/2026")).toThrow(RangeError);
  });
});

describe("aritmética de calendário (DiaIso)", () => {
  emTodosOsFusos("somarDias atravessa mês, ano e fevereiro bissexto", () => {
    expect(somarDias("2026-09-25", 7)).toBe("2026-10-02");
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(somarDias("2028-02-28", 1)).toBe("2028-02-29");
    expect(somarDias("2026-03-01", -1)).toBe("2026-02-28");
    expect(somarDias("2026-09-25", 0)).toBe("2026-09-25");
  });

  emTodosOsFusos("somarMeses segura o fim do mês em vez de transbordar", () => {
    expect(somarMeses("2026-01-31", 1)).toBe("2026-02-28");
    expect(somarMeses("2028-01-31", 1)).toBe("2028-02-29");
    expect(somarMeses("2026-09-25", 9)).toBe("2027-06-25");
    expect(somarMeses("2026-03-31", -1)).toBe("2026-02-28");
    expect(somarMeses("2026-01-15", -13)).toBe("2024-12-15");
  });

  emTodosOsFusos("diasEntre é inteiro e tem sinal", () => {
    expect(diasEntre("2026-09-25", "2026-10-02")).toBe(7);
    expect(diasEntre("2026-10-02", "2026-09-25")).toBe(-7);
    expect(diasEntre("2026-09-25", "2026-09-25")).toBe(0);
    expect(diasEntre("2026-01-01", "2027-01-01")).toBe(365);
    expect(diasEntre("2028-01-01", "2029-01-01")).toBe(366);
  });

  it("ultimoDiaDoMes", () => {
    expect(ultimoDiaDoMes(2026, 2)).toBe(28);
    expect(ultimoDiaDoMes(2028, 2)).toBe(29);
    expect(ultimoDiaDoMes(2026, 6)).toBe(30);
    expect(ultimoDiaDoMes(2026, 12)).toBe(31);
  });

  it("ehDiaIso só aceita dia que existe no calendário", () => {
    expect(ehDiaIso("2026-09-25")).toBe(true);
    expect(ehDiaIso("2028-02-29")).toBe(true);
    expect(ehDiaIso("2026-02-29")).toBe(false);
    expect(ehDiaIso("2026-06-31")).toBe(false);
    expect(ehDiaIso("2026-9-25")).toBe(false);
    expect(ehDiaIso("25/09/2026")).toBe(false);
    expect(ehDiaIso("")).toBe(false);
    expect(ehDiaIso(20260925)).toBe(false);
  });

  it("corrigirDiaIso puxa o dia estourado para o fim do mês e não inventa o resto", () => {
    expect(corrigirDiaIso("2026-06-31")).toBe("2026-06-30");
    expect(corrigirDiaIso("2026-02-31")).toBe("2026-02-28");
    expect(corrigirDiaIso("2028-02-30")).toBe("2028-02-29");
    expect(corrigirDiaIso("2026-09-25")).toBe("2026-09-25");
    /* Forma errada e mês impossível voltam como vieram: quem recusa é a validação. */
    expect(corrigirDiaIso("31/06/2026")).toBe("31/06/2026");
    expect(corrigirDiaIso("2026-13-01")).toBe("2026-13-01");
  });
});

describe("exibição", () => {
  emTodosOsFusos("formatarDataBr não desloca o DiaIso (o bug do vencimento um dia antes)", () => {
    /* `new Date("2026-09-25").toLocaleDateString()` dava 24/09 no navegador em SP. */
    expect(formatarDataBr("2026-09-25")).toBe("25/09/2026");
    expect(formatarDataBrCurta("2026-09-25")).toBe("25/09/26");
  });

  emTodosOsFusos("instante é formatado no calendário de SP", () => {
    expect(formatarDataBr(Date.parse("2026-09-25T01:00:00Z"))).toBe("24/09/2026");
    expect(formatarDataBr(new Date("2026-09-25T15:00:00Z"))).toBe("25/09/2026");
    expect(formatarDataHoraBr(Date.parse("2026-09-25T17:03:00Z"))).toBe("25/09/2026 14:03");
    expect(formatarDataHoraBr(Date.parse("2026-09-25T02:30:00Z"))).toBe("24/09/2026 23:30");
  });

  it("vazio e inválido viram travessão, não 'Invalid Date' nem data inventada", () => {
    expect(formatarDataBr(null)).toBe("—");
    expect(formatarDataBr(undefined)).toBe("—");
    expect(formatarDataBr("")).toBe("—");
    expect(formatarDataBr("2026-02-30")).toBe("—");
    expect(formatarDataBr(Number.NaN)).toBe("—");
    expect(formatarDataBrCurta(null)).toBe("—");
    expect(formatarDataHoraBr(null)).toBe("—");
    expect(formatarDataHoraBr(Number.NaN)).toBe("—");
  });
});

describe("ponte com componentes de calendário", () => {
  emTodosOsFusos("ida e volta preservam o dia clicado", () => {
    for (const dia of ["2026-09-25", "2026-01-01", "2026-12-31", "2028-02-29"]) {
      expect(diaDoCalendario(dataDoCalendario(dia))).toBe(dia);
    }
  });

  emTodosOsFusos("o dia escolhido no calendário vira as bordas de SP", () => {
    /* O que o react-day-picker entrega é a meia-noite LOCAL do dia clicado, qualquer que seja o fuso. */
    const clicado = dataDoCalendario("2026-09-25");
    expect(new Date(inicioDoDia(diaDoCalendario(clicado))).toISOString()).toBe(
      "2026-09-25T03:00:00.000Z",
    );
  });
});
