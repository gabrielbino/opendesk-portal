/**
 * Precedência entre alertas que disputam a aba e o som (`client/src/hooks/useAlertaPrioritario.ts`).
 *
 * A escala é uma decisão de negócio — pedido travado vence mensagem de chat —, então ela fica
 * travada aqui: quem reordenar por engano quebra o teste em vez de descobrir em produção, com a
 * aba piscando "nova mensagem" enquanto um pedido está parado.
 */
import { describe, expect, it } from "vitest";

import { PRIORIDADE_ALERTA } from "../client/src/hooks/useAlertaPrioritario";

describe("escala de prioridade dos alertas", () => {
  it("pedido travado vence o CFV, e o CFV vence a mensagem de chat", () => {
    expect(PRIORIDADE_ALERTA.travados).toBeGreaterThan(PRIORIDADE_ALERTA.cfv);
    expect(PRIORIDADE_ALERTA.cfv).toBeGreaterThan(PRIORIDADE_ALERTA.mensagem);
  });

  it("pedido cortado fica entre o travado e o CFV", () => {
    /* Travado é a operação parada; o corte é um pedido a tratar com o cliente; o CFV é suspeita. */
    expect(PRIORIDADE_ALERTA.travados).toBeGreaterThan(PRIORIDADE_ALERTA.cortes);
    expect(PRIORIDADE_ALERTA.cortes).toBeGreaterThan(PRIORIDADE_ALERTA.cfv);
  });

  it("mensagem de chat é o piso da escala", () => {
    /* É o único alerta que pode ser sobreposto por todos os outros: os demais são condição
       operacional com hora para resolver; mensagem espera. */
    const todas = Object.values(PRIORIDADE_ALERTA);
    expect(Math.min(...todas)).toBe(PRIORIDADE_ALERTA.mensagem);
  });

  it("não há empate na escala — empate deixaria o desempate por ordem de chegada decidir", () => {
    const todas = Object.values(PRIORIDADE_ALERTA);
    expect(new Set(todas).size).toBe(todas.length);
  });
});
