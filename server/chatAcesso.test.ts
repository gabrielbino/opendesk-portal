import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ACTIONS, MODULES, PERMISSION_TREE, hasPermission } from "@shared/permissions";

/**
 * **Acesso ao chat de suporte** — as duas regras que decidem quem entra:
 *
 *  1. numa CONVERSA, só quem participa dela (`assertAcessoConversa`);
 *  2. para ATENDER, a folha própria `Suporte → Chat — atendimento` (`podeAtenderChat`).
 *
 * As duas são varridas no código-fonte, e não simuladas: substituí `chat-visibility.test.ts`, que
 * era **fachada** — declarava objetos falsos dentro do `it` e afirmava sobre as próprias cópias.
 * Ele passava verde enquanto a produção fazia outra coisa, e chegou a consagrar
 * `canAcceptChat = role === 'admin'`, regra que o portal **abandonou** quando o atendimento passou
 * a ser por permissão. É a mesma patologia já documentada no `waiting-department.test.ts`.
 *
 * ⚠️ Teste de fonte é escolha deliberada: o buraco aqui não é uma conta errada que um teste de
 * unidade pegaria — é uma checagem **ausente** num endpoint. O que precisa ser garantido é que
 * nenhum endpoint fique sem ela, e isso só se verifica olhando todos.
 */

const FONTE = readFileSync(join(process.cwd(), "server", "routers.ts"), "utf8");

/** O bloco do router `chat` — de `chat: router({` até a faixa da seção seguinte. */
function blocoChat(): string {
  const ini = FONTE.indexOf("  chat: router({");
  const fim = FONTE.indexOf("// ============ ONLINE STATUS ============");
  expect(ini).toBeGreaterThan(0);
  expect(fim).toBeGreaterThan(ini);
  return FONTE.slice(ini, fim);
}

/** Cada procedimento do bloco, separado pelo nome. */
function procedimentos(bloco: string): { nome: string; corpo: string }[] {
  const marcas = [...bloco.matchAll(/^\s{4}(\w+): protectedProcedure/gm)];
  return marcas.map((m, i) => ({
    nome: m[1]!,
    corpo: bloco.slice(m.index!, marcas[i + 1]?.index ?? bloco.length),
  }));
}

describe("guarda de conversa (assertAcessoConversa)", () => {
  const procs = procedimentos(blocoChat());

  it("o router chat tem procedimentos para varrer (a extração não silenciou)", () => {
    expect(procs.length).toBeGreaterThanOrEqual(8);
  });

  /**
   * 🔒 A trava principal. Todo endpoint que recebe o id de uma conversa tem de checar o acesso —
   * ler mensagem, escrever, marcar como lida, avisar que está digitando, ver quem digita, listar
   * participantes, fixar. Sem um deles, volta o buraco de set/2026: qualquer usuário autenticado
   * lia e escrevia em atendimento alheio trocando um número na chamada.
   */
  it("TODO endpoint que recebe id de conversa chama a guarda", () => {
    const semGuarda = procs
      .filter((p) => /conversationId: z\.number\(\)|^\s+getConversation:/m.test(p.corpo))
      .filter((p) => !p.corpo.includes("assertAcessoConversa"))
      .map((p) => p.nome);
    expect(semGuarda).toEqual([]);
  });

  it("os endpoints conhecidos estão cobertos, um a um", () => {
    /* `novidades` substituiu `getNewMessages` + `getTypingUsers` (set/2026): o polling da conversa
       é uma pergunta só, e por isso é uma chamada só — ver o router. */
    const esperados = [
      "getConversation",
      "fixarConversa",
      "sendMessage",
      "getMessages",
      "novidades",
      "markAsRead",
      "updateTyping",
      "getParticipants",
    ];
    for (const nome of esperados) {
      const proc = procs.find((p) => p.nome === nome);
      expect(proc, `endpoint ${nome} sumiu do router`).toBeDefined();
      expect(proc!.corpo, `${nome} sem assertAcessoConversa`).toContain("assertAcessoConversa");
    }
  });

  /**
   * A guarda não tem atalho para quem atende: ser do suporte não dá acesso a atendimento alheio —
   * quem aceita vira participante no mesmo instante, então o caminho legítimo já passa por ela.
   * Se um dia existir tela de auditoria, ela ganha endpoint próprio com a sua regra.
   */
  it("a guarda não abre exceção por permissão de suporte", () => {
    const corpo = FONTE.slice(
      FONTE.indexOf("async function assertAcessoConversa"),
      FONTE.indexOf("  chat: router({"),
    );
    expect(corpo).toContain("ehParticipanteDaConversa");
    expect(corpo).not.toContain("podeAtenderChat");
  });

  /**
   * Endpoints que escreviam na conversa sem dono definido foram REMOVIDOS (set/2026) em vez de
   * ganharem guarda: não tinham consumidor nenhum e cada um era uma porta aberta — dava para se
   * autoadicionar a uma conversa alheia ou fechá-la. Voltar a expô-los pede decisão consciente.
   */
  it("os endpoints órfãos de escrita não voltaram", () => {
    const bloco = blocoChat();
    for (const nome of [
      "createConversation",
      "addParticipant",
      "removeParticipant",
      "updateConversationStatus",
      "getConversationByTicket",
    ]) {
      expect(bloco, `${nome} voltou ao router sem guarda`).not.toContain(`${nome}: protectedProcedure`);
    }
  });
});

describe("quem pode ATENDER o chat", () => {
  /* Forma granular por ação, como `hasPermission` lê (`modulePerms[action] === true`). */
  const atendente = {
    role: "user",
    permissions: { [MODULES.SUPORTE_CHAT]: { read: true } },
  };
  /** Faz triagem de chamado (atribui responsável, muda status) e **não** atende o chat. */
  const triagem = {
    role: "user",
    permissions: { [MODULES.SUPORTE]: { read: true, update: true } },
  };
  const comum = { role: "user", permissions: { [MODULES.SUPORTE]: { read: true } } };

  it("é a folha própria do chat, não o papel de admin", () => {
    expect(hasPermission(atendente, MODULES.SUPORTE_CHAT, ACTIONS.READ)).toBe(true);
    expect(hasPermission(comum, MODULES.SUPORTE_CHAT, ACTIONS.READ)).toBe(false);
  });

  /**
   * 🔒 TRAVA do desacoplamento (set/2026) — o ponto inteiro desta mudança.
   *
   * Atender era efeito colateral de `SUPORTE` + `Editar`: quem recebia permissão de triagem virava
   * atendente de chat sem ninguém decidir, e não havia como pôr alguém no chat sem lhe dar poder
   * sobre os chamados. O modo de falhar ao reacoplar é **silencioso**: nada quebra, a tela
   * simplesmente volta a se abrir para todo mundo que edita chamado — e ninguém percebe isso numa
   * revisão, porque o chat continua funcionando perfeitamente para quem já atendia.
   */
  it("quem edita chamado NÃO atende o chat por tabela", () => {
    expect(hasPermission(triagem, MODULES.SUPORTE, ACTIONS.UPDATE)).toBe(true);
    expect(hasPermission(triagem, MODULES.SUPORTE_CHAT, ACTIONS.READ)).toBe(false);

    const corpo = FONTE.slice(
      FONTE.indexOf("function podeAtenderChat"),
      FONTE.indexOf("const RECUSA_ATENDIMENTO"),
    );
    expect(corpo.length).toBeGreaterThan(0);
    expect(corpo, "podeAtenderChat deve ler a folha do chat").toContain("MODULES.SUPORTE_CHAT");
    /* `\b` não casa dentro de `MODULES.SUPORTE_CHAT` (depois de "SUPORTE" vem "_", que é caractere
       de palavra), então este teste pega o reacoplamento sem acusar a folha nova. */
    expect(corpo, "voltou a ler a permissão de CHAMADO").not.toMatch(/MODULES\.SUPORTE\b/);
  });

  /** A folha tem de existir na árvore, senão não há como conceder — nem por usuário nem por grupo. */
  it("a folha está na PERMISSION_TREE, sob o hub de Suporte", () => {
    const suporte = PERMISSION_TREE.find((n) => n.label === "Suporte");
    expect(suporte?.children?.some((f) => f.module === MODULES.SUPORTE_CHAT)).toBe(true);
  });

  /** 🔒 Varre a fila e a disponibilidade: nenhum ponto pode voltar a decidir por `role`. */
  it("fila e disponibilidade não voltaram a checar `role === admin`", () => {
    const bloco = FONTE.slice(
      FONTE.indexOf("  chatQueue: router({"),
      FONTE.indexOf("  chatRatings: router({"),
    );
    expect(bloco.length).toBeGreaterThan(0);
    expect(bloco).toContain("podeAtenderChat");
    expect(bloco).not.toMatch(/role\s*===\s*['"]admin['"]/);
  });
});
