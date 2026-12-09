/**
 * Regras de retenção do chat (`shared/chatRetencao.ts`).
 *
 * É a parte da funcionalidade em que errar apaga dado de gente. Os testes fixam as três respostas
 * que importam: quando a conversa comum some, que a fixada NÃO some, e que remarcar desarma o
 * prazo de quem já tinha sido desmarcada.
 */
import { describe, expect, it } from "vitest";

import {
  RETENCAO_APOS_DESMARCAR_DIAS,
  RETENCAO_DIAS,
  alternarFixada,
  deveExcluir,
  prazoDeExclusao,
  rotuloDeRetencao,
  type ConversaRetencao,
} from "@shared/chatRetencao";

const DIA = 86_400_000;
const AGORA = 1_757_500_000_000; // 10/09/2026

const conversa = (over: Partial<ConversaRetencao> = {}): ConversaRetencao => ({
  fixada: false,
  desmarcadaEm: null,
  lastMessageAt: AGORA,
  createdAt: AGORA,
  ...over,
});

describe("conversa comum", () => {
  it("some 3 dias depois da ÚLTIMA MENSAGEM, não da abertura", () => {
    /* Conversa aberta há uma semana mas ativa hoje continua viva — senão ela evaporaria no meio
       do assunto só por ter começado cedo. */
    const c = conversa({ createdAt: AGORA - 7 * DIA, lastMessageAt: AGORA });
    expect(prazoDeExclusao(c)).toBe(AGORA + RETENCAO_DIAS * DIA);
    expect(deveExcluir(c, AGORA)).toBe(false);
  });

  it("vence exatamente no prazo", () => {
    const c = conversa({ lastMessageAt: AGORA - RETENCAO_DIAS * DIA });
    expect(deveExcluir(c, AGORA)).toBe(true);
  });

  it("um instante antes do prazo ainda sobrevive", () => {
    const c = conversa({ lastMessageAt: AGORA - RETENCAO_DIAS * DIA + 1 });
    expect(deveExcluir(c, AGORA)).toBe(false);
  });

  it("conversa sem mensagem nenhuma conta da abertura", () => {
    /* Sem isto, `lastMessageAt` nulo viraria NaN e a conversa ficaria para sempre — ou sumiria na
       hora, dependendo da comparação. */
    const c = conversa({ lastMessageAt: null, createdAt: AGORA - 4 * DIA });
    expect(deveExcluir(c, AGORA)).toBe(true);
  });
});

describe("conversa fixada", () => {
  it("NÃO tem prazo — fica até ser excluída ou desmarcada", () => {
    const c = conversa({ fixada: true, lastMessageAt: AGORA - 400 * DIA });
    expect(prazoDeExclusao(c)).toBeNull();
    expect(deveExcluir(c, AGORA)).toBe(false);
  });

  it("a marcação vence a idade da conversa, por mais velha que seja", () => {
    expect(deveExcluir(conversa({ fixada: true, createdAt: 0, lastMessageAt: 0 }), AGORA)).toBe(false);
  });
});

describe("conversa desmarcada", () => {
  it("ganha 1 dia a partir da DESMARCAÇÃO", () => {
    const c = conversa({ fixada: false, desmarcadaEm: AGORA, lastMessageAt: AGORA - 90 * DIA });
    expect(prazoDeExclusao(c)).toBe(AGORA + RETENCAO_APOS_DESMARCAR_DIAS * DIA);
    expect(deveExcluir(c, AGORA)).toBe(false);
    expect(deveExcluir(c, AGORA + DIA)).toBe(true);
  });

  it("o prazo da desmarcação vence o prazo comum, mesmo em conversa recente", () => {
    /* Desmarcar é "não preciso mais disto": encurta para 1 dia em vez de manter os 3. */
    const c = conversa({ desmarcadaEm: AGORA, lastMessageAt: AGORA });
    expect(prazoDeExclusao(c)).toBe(AGORA + DIA);
  });
});

describe("marcar e desmarcar", () => {
  it("marcar LIMPA a desmarcação anterior", () => {
    /* A bomba-relógio de 1 dia não pode continuar armada por baixo da marcação: a conversa sumiria
       estando marcada, e o erro só apareceria com o dado já perdido. */
    const remarcada = { ...conversa({ desmarcadaEm: AGORA - 2 * DIA }), ...alternarFixada(true, AGORA) };
    expect(remarcada.desmarcadaEm).toBeNull();
    expect(prazoDeExclusao(remarcada)).toBeNull();
  });

  it("desmarcar carimba o instante", () => {
    expect(alternarFixada(false, AGORA)).toEqual({ fixada: false, desmarcadaEm: AGORA });
  });
});

describe("rótulo para a tela", () => {
  it("diz o que acontece, sem obrigar a fazer conta de data", () => {
    expect(rotuloDeRetencao(conversa({ fixada: true }), AGORA)).toMatch(/Salva/);
    expect(rotuloDeRetencao(conversa({ lastMessageAt: AGORA }), AGORA)).toBe("Some em 3 dias");
    expect(rotuloDeRetencao(conversa({ lastMessageAt: AGORA - 2 * DIA }), AGORA)).toBe("Some em 1 dia");
    expect(rotuloDeRetencao(conversa({ desmarcadaEm: AGORA - DIA / 2 }), AGORA)).toBe(
      "Some em menos de 1 dia",
    );
  });

  it("conversa vencida diz que será apagada, não um prazo negativo", () => {
    const c = conversa({ lastMessageAt: AGORA - 10 * DIA });
    expect(rotuloDeRetencao(c, AGORA)).toMatch(/apagada/);
  });
});
