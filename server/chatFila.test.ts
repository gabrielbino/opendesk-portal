import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  STATUS_ACOMPANHADOS,
  STATUS_FILA,
  STATUS_VIVOS,
  transicaoDaFila,
  type StatusFila,
} from "@shared/chatFila";

describe("STATUS_ACOMPANHADOS", () => {
  /**
   * 🔒 A trava do bug. `getMyStatus` é o ÚNICO canal por onde o solicitante descobre que o
   * atendimento acabou; tirar `completed` daqui devolve o defeito original — a tela fica
   * "conectada" para sempre e a avaliação nunca abre —, e **nada quebra**: sem erro, sem teste
   * vermelho, só um evento que deixa de acontecer.
   */
  it("inclui `completed` — é por ele que o solicitante sabe que acabou", () => {
    expect(STATUS_ACOMPANHADOS).toContain("completed");
  });

  it("contém todos os vivos (quem está na fila continua sendo visto)", () => {
    for (const s of STATUS_VIVOS) expect(STATUS_ACOMPANHADOS).toContain(s);
  });

  it("NÃO inclui `cancelled` — quem saiu da fila foi quem clicou em sair", () => {
    expect(STATUS_ACOMPANHADOS).not.toContain("cancelled");
  });

  it("só usa status que existem na coluna", () => {
    for (const s of STATUS_ACOMPANHADOS) expect(STATUS_FILA).toContain(s);
  });

  /**
   * 🔒 O bug era uma lista do BANCO discordando do que a tela esperava. A consulta agora lê esta
   * constante; se alguém reescrever a lista à mão lá, isto quebra apontando o arquivo.
   */
  it("é a lista que `getUserQueueStatus` consulta — sem cópia escrita à mão", () => {
    const fonte = readFileSync(join(process.cwd(), "server", "db.ts"), "utf8");
    const trecho = fonte.slice(
      fonte.indexOf("export async function getUserQueueStatus"),
      fonte.indexOf("export async function getWaitingQueue"),
    );
    expect(trecho).toContain("STATUS_ACOMPANHADOS");
    /* O que se proíbe é a lista ESCRITA À MÃO (`[ 'waiting', … ]`) — foi assim que as duas pontas
       divergiram. O spread da constante abre colchete do mesmo jeito, então o que denuncia a cópia
       é o literal de string logo depois dele. */
    expect(trecho).not.toMatch(/inArray\(\s*chatQueue\.status\s*,\s*\[\s*['"]/);
  });
});

describe("aceitar da fila é uma REIVINDICAÇÃO atômica", () => {
  const fonte = readFileSync(join(process.cwd(), "server", "db.ts"), "utf8");
  const corpo = fonte.slice(
    fonte.indexOf("export async function acceptChatFromQueue"),
    fonte.indexOf("export async function getQueueEntryUserId"),
  );

  /**
   * 🔒 Dois operadores clicando no mesmo item da fila — provável, não hipotético, já que a fila é
   * compartilhada — passavam os dois por um `if (status === 'waiting')` em JavaScript e **criavam
   * duas conversas** para o mesmo pedido. A garantia é o `UPDATE ... WHERE status = 'waiting'`, que
   * o MySQL resolve atomicamente: o segundo afeta 0 linhas.
   */
  it("marca a entrada com UPDATE condicional antes de criar a conversa", () => {
    const reivindicacao = corpo.indexOf("affectedRows === 0");
    const conversa = corpo.indexOf("insert(chatConversations)");
    expect(reivindicacao).toBeGreaterThan(0);
    expect(conversa).toBeGreaterThan(0);
    expect(reivindicacao).toBeLessThan(conversa);
  });

  it("a condição da reivindicação é o status `waiting`", () => {
    const trecho = corpo.slice(0, corpo.indexOf("affectedRows === 0"));
    expect(trecho).toContain('eq(chatQueue.status, \'waiting\')');
  });

  /* Falha depois de reivindicar deixaria o pedido preso em `assigned`: fora da fila de espera (que
     só lista `waiting`) e sem virar conversa — quem pediu esperaria um atendimento inexistente. */
  it("devolve a entrada à fila se algo falhar depois da reivindicação", () => {
    const captura = corpo.slice(corpo.indexOf("catch (error)"));
    expect(captura).toContain("'waiting'");
    expect(captura).toContain("chatQueue.status, 'assigned'");
  });

  /* O estado intermediário precisa continuar VIVO, senão `getMyStatus` devolve null enquanto a
     conversa é montada e a tela de quem espera pisca de volta para "entrar na fila". */
  it("`assigned` é um estado vivo e acompanhado", () => {
    expect(STATUS_VIVOS).toContain("assigned");
    expect(STATUS_ACOMPANHADOS).toContain("assigned");
  });
});

describe("prioridade da fila foi removida", () => {
  const fonte = readFileSync(join(process.cwd(), "server", "db.ts"), "utf8");

  /**
   * Decisão do negócio (set/2026): quem prioriza é o atendente, olhando a fila em ordem de chegada.
   * ⚠️ Não é só simplificação — a ordenação era `desc(priority)` sobre TEXTO, e alfabeticamente
   * `high < normal < urgent`: "Alta" ficava **atrás** de "Normal". Passava despercebido só porque
   * o cliente mandava sempre `normal`. Reintroduzir o campo sem reintroduzir esse bug exige
   * ordenação explícita, então a trava pede a remoção, não o conserto.
   */
  it("a fila de espera ordena só por ordem de chegada", () => {
    const corpo = fonte.slice(
      fonte.indexOf("export async function getWaitingQueue"),
      fonte.indexOf("export async function getQueuePosition"),
    );
    expect(corpo).toContain("orderBy(asc(chatQueue.position))");
    expect(corpo).not.toContain("chatQueue.priority");
  });

  it("nada mais escreve a coluna de prioridade", () => {
    const corpo = fonte.slice(
      fonte.indexOf("export async function addToQueue"),
      fonte.indexOf("export async function getUserQueueStatus"),
    );
    expect(corpo).not.toContain("priority");
  });
});

describe("transicaoDaFila", () => {
  it("aceite do operador enquanto eu esperava = iniciou", () => {
    expect(transicaoDaFila("waiting", "in_progress")).toBe("iniciou");
    expect(transicaoDaFila("assigned", "in_progress")).toBe("iniciou");
  });

  it("encerramento a partir de qualquer estado vivo = encerrou", () => {
    for (const vivo of STATUS_VIVOS) {
      expect(transicaoDaFila(vivo, "completed")).toBe("encerrou");
    }
  });

  /* O polling devolve o mesmo status a cada 3s: repetição não é transição, senão o toast empilha
     (foi exatamente o bug do "Um operador aceitou seu atendimento!" repetido na tela). */
  it("mesmo status repetido não é transição", () => {
    for (const s of STATUS_FILA) expect(transicaoDaFila(s, s)).toBeNull();
  });

  /* A 1ª leitura estabelece a linha de base. Sem isto: recarregar a página no meio de um
     atendimento reexibia "um operador aceitou", e abrir o portal no dia seguinte abriria sozinha a
     avaliação de um atendimento encerrado ontem. */
  it("a PRIMEIRA leitura nunca anuncia nada", () => {
    for (const s of STATUS_FILA) expect(transicaoDaFila(null, s)).toBeNull();
    expect(transicaoDaFila(null, null)).toBeNull();
  });

  it("encontrar um atendimento já encerrado não é encerrá-lo agora", () => {
    expect(transicaoDaFila("completed", "completed")).toBeNull();
    expect(transicaoDaFila("cancelled", "completed")).toBeNull();
  });

  it("entrar na fila não anuncia nada (o aviso é o do próprio botão)", () => {
    expect(transicaoDaFila(null, "waiting")).toBeNull();
    expect(transicaoDaFila("completed", "waiting")).toBeNull();
  });

  it("sumir do retorno (null) não é encerramento", () => {
    // Defesa do caso antigo: o endpoint devolvia null ao encerrar, e era isso que matava o aviso.
    for (const s of STATUS_FILA) expect(transicaoDaFila(s, null)).toBeNull();
  });

  it("pedir de novo depois de encerrado percorre o ciclo inteiro outra vez", () => {
    const ciclo: (StatusFila | null)[] = [null, "waiting", "in_progress", "completed", "waiting"];
    const transicoes = ciclo.map((atual, i) => transicaoDaFila(ciclo[i - 1] ?? null, atual));
    expect(transicoes).toEqual([null, null, "iniciou", "encerrou", null]);
  });
});
