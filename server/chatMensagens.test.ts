import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  agruparPorDia,
  JANELA_DE_GRUPO_MS,
  mesmoDia,
  mesmoGrupo,
  type MensagemAgrupavel,
} from "@shared/chatMensagens";

/**
 * As regras de agrupamento erram em SILÊNCIO: a tela continua desenhando, só o nome de quem falou
 * some (ou aparece repetido em cada linha). Por isso elas são testadas aqui, e não conferidas no
 * print de uma conversa — que costuma ser de uma pessoa só, onde todo agrupamento parece certo.
 */

/**
 * Horário de parede em São Paulo (UTC−3) → instante. Construído com o offset explícito, e não com
 * `new Date(ano, mes, …)`, que monta no fuso de quem roda o teste — o separador de dia é do
 * calendário de SP, e o teste tem de passar igual na máquina do dev (BRT) e na VM (UTC).
 */
function em(ano: number, mes: number, dia: number, hora: number, minuto: number): number {
  const p = (n: number) => String(n).padStart(2, "0");
  return Date.parse(`${ano}-${p(mes)}-${p(dia)}T${p(hora)}:${p(minuto)}:00-03:00`);
}

function msg(parcial: Partial<MensagemAgrupavel> & { createdAt: number }): MensagemAgrupavel {
  return { senderId: 1, senderRole: "user", ...parcial };
}

describe("mesmoDia", () => {
  it("separa dias vizinhos e junta horários distantes do mesmo dia", () => {
    expect(mesmoDia(em(2026, 9, 16, 0, 1), em(2026, 9, 16, 23, 59))).toBe(true);
    expect(mesmoDia(em(2026, 9, 15, 23, 59), em(2026, 9, 16, 0, 1))).toBe(false);
  });

  it("não confunde o mesmo dia de meses ou anos diferentes", () => {
    expect(mesmoDia(em(2026, 8, 16, 10, 0), em(2026, 9, 16, 10, 0))).toBe(false);
    expect(mesmoDia(em(2025, 9, 16, 10, 0), em(2026, 9, 16, 10, 0))).toBe(false);
  });
});

describe("mesmoGrupo", () => {
  it("agrupa mensagens seguidas da mesma pessoa dentro da janela", () => {
    const a = msg({ createdAt: em(2026, 9, 16, 14, 0) });
    const b = msg({ createdAt: em(2026, 9, 16, 14, 4) });
    expect(mesmoGrupo(a, b)).toBe(true);
  });

  it("abre bloco novo quando o intervalo passa da janela", () => {
    const a = msg({ createdAt: em(2026, 9, 16, 14, 0) });
    const b = msg({ createdAt: a.createdAt + JANELA_DE_GRUPO_MS });
    expect(mesmoGrupo(a, b)).toBe(false);
  });

  it("nunca agrupa pessoas diferentes", () => {
    const a = msg({ senderId: 1, createdAt: em(2026, 9, 16, 14, 0) });
    const b = msg({ senderId: 2, createdAt: em(2026, 9, 16, 14, 1) });
    expect(mesmoGrupo(a, b)).toBe(false);
  });

  it("a primeira mensagem da lista sempre abre bloco", () => {
    expect(mesmoGrupo(undefined, msg({ createdAt: em(2026, 9, 16, 14, 0) }))).toBe(false);
  });

  it("mensagem de sistema quebra o bloco dos dois lados", () => {
    const sistema = msg({ senderRole: "system", createdAt: em(2026, 9, 16, 14, 0) });
    const depois = msg({ createdAt: em(2026, 9, 16, 14, 1) });
    expect(mesmoGrupo(sistema, depois)).toBe(false);
    expect(mesmoGrupo(depois, msg({ senderRole: "system", createdAt: em(2026, 9, 16, 14, 2) }))).toBe(
      false,
    );
  });

  /* A regressão que este caso trava: a mensagem logo abaixo do separador "Hoje" apareceria sem
     avatar e sem nome, pendurada no bloco de ontem, porque 23:59 e 00:01 distam 2 minutos. */
  it("não agrupa através da virada do dia, mesmo dentro da janela", () => {
    const ontem = msg({ createdAt: em(2026, 9, 15, 23, 59) });
    const hoje = msg({ createdAt: em(2026, 9, 16, 0, 1) });
    expect(hoje.createdAt - ontem.createdAt).toBeLessThan(JANELA_DE_GRUPO_MS);
    expect(mesmoGrupo(ontem, hoje)).toBe(false);
  });
});

/**
 * 🐛 **Trava da mensagem duplicada** (set/2026).
 *
 * A lista da conversa tinha DUAS portas de entrada — o polling e "o que acabei de enviar" — e só a
 * primeira deduplicava. Entre o servidor gravar a mensagem e a `mutateAsync` devolver, o poll de 3s
 * roda e já traz a recém-criada; quando isso acontecia, a própria mensagem aparecia **duas vezes na
 * tela de quem enviou**, e só na dele (o outro lado só recebe pelo polling, que filtrava).
 *
 * É corrida de milissegundos: não quebra teste, não aparece em revisão e reaparece no dia em que
 * alguém acrescentar um terceiro caminho de entrada. O que protege é a FORMA — uma porta só.
 */
describe("a lista da conversa tem UMA porta de entrada", () => {
  const fonte = readFileSync(
    join(process.cwd(), "client", "src", "hooks", "useMensagensDaConversa.ts"),
    "utf8",
  );

  it("só um lugar registra id conhecido — é onde o filtro vive", () => {
    const registros = fonte.match(/idsConhecidosRef\.current\.add\(/g) ?? [];
    expect(
      registros.length,
      "surgiu outro caminho acrescentando à lista: ele precisa passar por `acrescentar`",
    ).toBe(1);
  });

  it("o que eu envio entra pela mesma função do polling", () => {
    expect(fonte).toMatch(/const registrarEnviadas = acrescentar\b/);
  });
});

describe("agruparPorDia", () => {
  it("fatia em seções na virada do dia, mantendo a ordem", () => {
    const linha = [
      msg({ createdAt: em(2026, 9, 15, 9, 0) }),
      msg({ createdAt: em(2026, 9, 15, 23, 59) }),
      msg({ createdAt: em(2026, 9, 16, 0, 1) }),
    ];
    const dias = agruparPorDia(linha);
    expect(dias.map((d) => d.mensagens.length)).toEqual([2, 1]);
    expect(dias[0].inicio).toBe(linha[0].createdAt);
    expect(dias[1].inicio).toBe(linha[2].createdAt);
  });

  it("conversa de um dia só vira uma seção; lista vazia, nenhuma", () => {
    expect(agruparPorDia([msg({ createdAt: em(2026, 9, 16, 9, 0) })])).toHaveLength(1);
    expect(agruparPorDia([])).toEqual([]);
  });

  /* O `inicio` é a PRIMEIRA mensagem do dia e é dele que sai o rótulo e a chave da seção no React —
     se virasse "a última", duas seções vizinhas poderiam colidir num dia sem mensagem. */
  it("não junta o mesmo dia de meses diferentes", () => {
    const dias = agruparPorDia([
      msg({ createdAt: em(2026, 8, 16, 10, 0) }),
      msg({ createdAt: em(2026, 9, 16, 10, 0) }),
    ]);
    expect(dias).toHaveLength(2);
  });
});
