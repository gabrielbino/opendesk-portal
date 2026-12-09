import { describe, expect, it } from "vitest";
import { QR_VALIDADE_MS, qrAindaVale } from "@shared/parcialQr";

const AGORA = new Date("2026-09-24T18:00:00.000Z");
const atras = (ms: number) => new Date(AGORA.getTime() - ms);

describe("qrAindaVale — o QR vencido tem de sumir da tela", () => {
  it("vale o recém-publicado", () => {
    expect(qrAindaVale(atras(5_000), AGORA)).toBe(true);
  });

  it("não vale o de horas atrás", () => {
    expect(qrAindaVale(atras(6 * 60 * 60 * 1000), AGORA)).toBe(false);
  });

  it("a borda é a validade declarada", () => {
    expect(qrAindaVale(atras(QR_VALIDADE_MS), AGORA)).toBe(true);
    expect(qrAindaVale(atras(QR_VALIDADE_MS + 1), AGORA)).toBe(false);
  });

  /* Sem carimbo não há como saber a idade, e o registro sem `ts` é justamente o
     legado que se quer descartar. Se isto virar `true`, o QR eterno volta e a tela
     torna a pedir pareamento de um bot conectado — sem nada quebrar. */
  it("sem carimbo NÃO vale", () => {
    expect(qrAindaVale(null, AGORA)).toBe(false);
    expect(qrAindaVale(undefined, AGORA)).toBe(false);
    expect(qrAindaVale("", AGORA)).toBe(false);
  });

  it("carimbo ilegível não vale", () => {
    expect(qrAindaVale("ontem de tarde", AGORA)).toBe(false);
  });

  it("aceita string ISO, que é como o bot manda pela ponte", () => {
    expect(qrAindaVale(atras(10_000).toISOString(), AGORA)).toBe(true);
    expect(qrAindaVale(atras(10 * 60 * 1000).toISOString(), AGORA)).toBe(false);
  });

  /* A VM do bot e a do portal têm relógios independentes. Descartar por alguns
     segundos de adiantamento deixaria o pareamento impossível PELA TELA, que é o
     caminho normal de quem não tem acesso ao terminal. */
  it("carimbo no futuro (relógio adiantado) continua valendo", () => {
    expect(qrAindaVale(new Date(AGORA.getTime() + 30_000), AGORA)).toBe(true);
  });
});
