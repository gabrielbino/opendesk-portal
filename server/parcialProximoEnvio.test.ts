import { afterEach, describe, expect, it } from "vitest";

import { calcularProximoEnvio } from "./parcialControlPlane";

/**
 * Próximo envio do Envio de Parcial — o horário é de PAREDE em São Paulo, e a resposta tem de ser
 * a mesma qualquer que seja o fuso do processo (a VM roda em UTC). Por isso cada caso roda em 4
 * fusos: é a troca de `process.env.TZ` que denuncia conta feita no relógio de quem executa.
 */
const FUSOS = ["UTC", "America/Sao_Paulo", "America/New_York", "Asia/Tokyo"];
const TZ_ORIGINAL = process.env.TZ;
afterEach(() => {
  if (TZ_ORIGINAL === undefined) delete process.env.TZ;
  else process.env.TZ = TZ_ORIGINAL;
});

const envio = { horaInicio: 8, horaFim: 20, horariosPadrao: [11, 13, 15, 17, 19, 20], pausado: false };
/** Horário de parede em SP (UTC−3) → instante. */
const sp = (dia: string, hhmm: string) => new Date(`${dia}T${hhmm}:00-03:00`);
const proximo = (agora: Date, e = envio) => calcularProximoEnvio(e, agora)?.toISOString();

describe("calcularProximoEnvio", () => {
  for (const tz of FUSOS) {
    it(`segue o relógio de São Paulo [TZ=${tz}]`, () => {
      process.env.TZ = tz;

      /* Terça, 10:30 → 11:00 do mesmo dia. */
      expect(proximo(sp("2026-09-22", "10:30"))).toBe(sp("2026-09-22", "11:00").toISOString());
      /* Exatamente 11:00 já passou → 13:00. */
      expect(proximo(sp("2026-09-22", "11:00"))).toBe(sp("2026-09-22", "13:00").toISOString());
      /* Terça 21:00 (já quarta em UTC!) → quarta 11:00, não quinta. */
      expect(proximo(sp("2026-09-22", "21:00"))).toBe(sp("2026-09-23", "11:00").toISOString());
      /* Sexta depois do último horário → segunda. */
      expect(proximo(sp("2026-09-25", "20:30"))).toBe(sp("2026-09-28", "11:00").toISOString());
      /* Sábado → segunda. */
      expect(proximo(sp("2026-09-26", "09:00"))).toBe(sp("2026-09-28", "11:00").toISOString());
      /* Último dia útil do mês (qua 30/09): de hora em hora a partir de horaInicio. */
      expect(proximo(sp("2026-09-30", "07:10"))).toBe(sp("2026-09-30", "08:00").toISOString());
      expect(proximo(sp("2026-09-30", "09:10"))).toBe(sp("2026-09-30", "10:00").toISOString());
    });
  }

  it("pausado não agenda", () => {
    expect(calcularProximoEnvio({ ...envio, pausado: true }, sp("2026-09-22", "10:00"))).toBeNull();
  });

  it("sem grade própria, usa a padrão", () => {
    expect(proximo(sp("2026-09-22", "12:00"), { ...envio, horariosPadrao: null })).toBe(
      sp("2026-09-22", "13:00").toISOString(),
    );
  });
});
