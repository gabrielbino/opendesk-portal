import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  contarPorStatus,
  estaPresente,
  JANELA_PRESENCA_MS,
  podeReceberTransferencia,
  PRIORIDADE_STATUS,
  statusEfetivo,
  type StatusOperador,
} from "@shared/chatOperadores";

const AGORA = 1_700_000_000_000;

describe("estaPresente", () => {
  it("aceita o pulso recente e recusa o antigo e o ausente", () => {
    expect(estaPresente(AGORA - 30_000, AGORA)).toBe(true);
    expect(estaPresente(AGORA - JANELA_PRESENCA_MS, AGORA)).toBe(false);
    expect(estaPresente(null, AGORA)).toBe(false);
  });
});

describe("statusEfetivo", () => {
  it("quem fechou o portal aparece AUSENTE, mesmo declarado disponível", () => {
    expect(statusEfetivo("available", null, AGORA)).toBe("away");
    expect(statusEfetivo("available", AGORA - 10 * 60_000, AGORA)).toBe("away");
    expect(statusEfetivo("busy", null, AGORA)).toBe("away");
  });

  it("quem está no portal mantém o que declarou", () => {
    expect(statusEfetivo("available", AGORA - 10_000, AGORA)).toBe("available");
    expect(statusEfetivo("busy", AGORA - 10_000, AGORA)).toBe("busy");
  });

  /* "Offline" é DECISÃO ("não quero atender agora"); trocá-la por "ausente" apagaria a intenção de
     quem se marcou indisponível estando na frente do computador. */
  it("offline declarado continua offline, presente ou não", () => {
    expect(statusEfetivo("offline", AGORA - 10_000, AGORA)).toBe("offline");
    expect(statusEfetivo("offline", null, AGORA)).toBe("offline");
  });

  it("ausente declarado continua ausente", () => {
    expect(statusEfetivo("away", AGORA - 10_000, AGORA)).toBe("away");
  });

  it("valor desconhecido no banco não vira estado inventado", () => {
    expect(statusEfetivo("sei-la", AGORA - 10_000, AGORA)).toBe("available");
    expect(statusEfetivo("sei-la", null, AGORA)).toBe("away");
  });
});

describe("podeReceberTransferencia", () => {
  const apto = {
    operatorId: 7,
    isAvailableForChat: true,
    status: "available",
    currentActiveChats: 1,
    maxConcurrentChats: 3,
  };

  it("aceita quem está disponível, com vaga, e não sou eu", () => {
    expect(podeReceberTransferencia(apto, 99)).toBe(true);
  });

  it("recusa a mim mesmo — transferir para si é um clique perdido", () => {
    expect(podeReceberTransferencia(apto, 7)).toBe(false);
  });

  /* `status` aqui já é o EFETIVO: quem fechou o portal chega como "away" e cai fora sozinho. */
  it("recusa quem não está no estado disponível", () => {
    for (const status of ["away", "busy", "offline"]) {
      expect(podeReceberTransferencia({ ...apto, status }, 99)).toBe(false);
    }
  });

  it("recusa quem desligou o interruptor e quem está no limite", () => {
    expect(podeReceberTransferencia({ ...apto, isAvailableForChat: false }, 99)).toBe(false);
    expect(podeReceberTransferencia({ ...apto, currentActiveChats: 3 }, 99)).toBe(false);
  });
});

describe("contarPorStatus e ordenação", () => {
  it("conta os quatro baldes e joga o desconhecido em offline", () => {
    expect(
      contarPorStatus([
        { status: "available" },
        { status: "available" },
        { status: "away" },
        { status: "qualquer-coisa" },
      ]),
    ).toEqual({ available: 2, busy: 0, away: 1, offline: 1 });
  });

  it("a ordem leva quem pode atender para o topo", () => {
    const ordenado = (["offline", "away", "available", "busy"] as StatusOperador[]).sort(
      (a, b) => PRIORIDADE_STATUS[a] - PRIORIDADE_STATUS[b],
    );
    expect(ordenado).toEqual(["available", "busy", "away", "offline"]);
  });
});

/**
 * **Travas de fonte** — as duas correções de set/2026 falham em SILÊNCIO se alguém reescrever uma
 * das consultas: operador desligado volta a aparecer, e quem fechou o portal volta a figurar em
 * verde. Nada quebra, nenhum teste de comportamento reclama, e a tela segue concordando consigo
 * mesma. O que protege é a FORMA: uma consulta só lê a tabela, e as outras derivam dela.
 */
describe("as consultas de operador não podem voltar a ter SQL próprio", () => {
  const fonte = readFileSync(join(process.cwd(), "server", "db.ts"), "utf8");

  /** O corpo de uma função exportada, do `export async function <nome>` até o próximo `export`. */
  function corpoDe(nome: string): string {
    const inicio = fonte.indexOf(`export async function ${nome}(`);
    expect(inicio, `${nome} sumiu de server/db.ts`).toBeGreaterThan(-1);
    const fim = fonte.indexOf("\nexport ", inicio + 1);
    return fonte.slice(inicio, fim === -1 ? undefined : fim);
  }

  it("a listagem filtra usuário ATIVO com join em sys_usuarios", () => {
    const corpo = corpoDe("getAllOperatorsAvailability");
    expect(corpo).toMatch(/innerJoin\(\s*users/);
    expect(corpo).toContain("USUARIO_ATIVO");
    /* Sem isto, o status exibido volta a ser o declarado. */
    expect(corpo).toContain("statusEfetivo");
  });

  it("as demais DERIVAM da listagem, em vez de consultar a tabela de novo", () => {
    for (const nome of ["getAvailableOperators", "getOperatorStats"]) {
      const corpo = corpoDe(nome);
      expect(corpo, `${nome} voltou a montar SQL sobre operatorAvailability`).not.toMatch(
        /\.from\(\s*operatorAvailability\s*\)/,
      );
      expect(corpo).toContain("getAllOperatorsAvailability()");
    }
  });

  /**
   * A transferência confere o DESTINO no servidor, não só na tela que monta a lista.
   *
   * Sem isto, uma chamada direta à API (ou uma tela desatualizada em outra aba) joga o atendimento
   * para quem fechou o navegador: nada falha, o atendimento sai da lista de quem transferiu, e o
   * solicitante fica falando sozinho — agora sem ninguém responsável por ele.
   */
  it("o router valida o destino da transferência contra quem pode receber", () => {
    const routers = readFileSync(join(process.cwd(), "server", "routers.ts"), "utf8");
    const inicio = routers.indexOf("transferirAtendimento: protectedProcedure");
    expect(inicio, "o endpoint de transferência sumiu de server/routers.ts").toBeGreaterThan(-1);
    const corpo = routers.slice(inicio, inicio + 3000);
    expect(corpo).toContain("getAvailableOperators()");
    expect(corpo).toContain("podeReceberTransferencia");
  });
});
