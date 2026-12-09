import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { LayoutIntegracao } from "@shared/layoutsIntegracao";
import {
  MAX_NA_MENSAGEM,
  descreverAviso,
  layoutsParaAvisar,
  mensagemDoAviso,
  problemaNoAviso,
  type ConfigAvisoLayout,
} from "@shared/layoutsIntegracaoAviso";

const MIN = 60_000;
/** Próximo acionamento às 12:00 (instante arbitrário), intervalo de 2h. */
const PROXIMA = Date.UTC(2026, 9, 28, 15, 0);

const layout = (p: Partial<LayoutIntegracao> & { chave: string }): LayoutIntegracao => ({
  nome: p.chave.split("|")[0],
  pasta: "D:\\erp\\x",
  extensao: null,
  prioridade: { nivel: 2, rotulo: "Normal" },
  intervaloMin: 120,
  ultimaEm: PROXIMA - 120 * MIN,
  proximaEm: PROXIMA,
  ...p,
});

const AVISO = { layoutChaves: ["A|p", "B|p"], limiteMin: 30, recorrente: false, repetirMin: 60 };

describe("quando um layout entra no aviso", () => {
  const A = layout({ chave: "A|p" });

  it("só depois do limite de atraso — atrasado há 29 min ainda não, há 31 min sim", () => {
    expect(layoutsParaAvisar(AVISO, [A], [], PROXIMA + 29 * MIN)).toEqual([]);
    expect(layoutsParaAvisar(AVISO, [A], [], PROXIMA + 31 * MIN).map((x) => x.layout.chave)).toEqual(["A|p"]);
  });

  it("layout fora do aviso, em dia ou sem agendamento nunca entra", () => {
    const fora = layout({ chave: "Z|p" });
    const emDia = layout({ chave: "B|p", proximaEm: PROXIMA + 999 * MIN });
    const semAgenda = layout({ chave: "B|p", intervaloMin: 0, proximaEm: PROXIMA - 999 * MIN });
    expect(layoutsParaAvisar(AVISO, [fora, emDia, semAgenda], [], PROXIMA + 60 * MIN)).toEqual([]);
  });

  /* 🔒 Trava: sem recorrência, UMA mensagem por atraso — o job roda a cada 5 min, e sem esta regra
     o WhatsApp receberia a mesma mensagem 12 vezes por hora. */
  it("não recorrente: avisa uma vez por atraso", () => {
    const envios = [{ layoutChave: "A|p", proximaEm: PROXIMA, ultimoEnvioEm: PROXIMA + 31 * MIN }];
    expect(layoutsParaAvisar(AVISO, [A], envios, PROXIMA + 300 * MIN)).toEqual([]);
  });

  it("um atraso NOVO (o layout executou e atrasou de novo) avisa de novo", () => {
    const envios = [{ layoutChave: "A|p", proximaEm: PROXIMA, ultimoEnvioEm: PROXIMA + 31 * MIN }];
    const proximoAtraso = layout({ chave: "A|p", ultimaEm: PROXIMA + 40 * MIN, proximaEm: PROXIMA + 160 * MIN });
    expect(layoutsParaAvisar(AVISO, [proximoAtraso], envios, PROXIMA + 200 * MIN).map((x) => x.repeticao)).toEqual([false]);
  });

  it("recorrente: repete quando venceu o intervalo de repetição, e marca como repetição", () => {
    const rec = { ...AVISO, recorrente: true, repetirMin: 60 };
    const envios = [{ layoutChave: "A|p", proximaEm: PROXIMA, ultimoEnvioEm: PROXIMA + 31 * MIN }];
    expect(layoutsParaAvisar(rec, [A], envios, PROXIMA + 90 * MIN)).toEqual([]); // 59 min depois
    const r = layoutsParaAvisar(rec, [A], envios, PROXIMA + 91 * MIN); // 60 min depois
    expect(r.map((x) => [x.layout.chave, x.repeticao])).toEqual([["A|p", true]]);
  });

  it("o mais atrasado vem primeiro na mensagem", () => {
    const B = layout({ chave: "B|p", proximaEm: PROXIMA - 60 * MIN });
    expect(layoutsParaAvisar(AVISO, [A, B], [], PROXIMA + 40 * MIN).map((x) => x.layout.chave)).toEqual(["B|p", "A|p"]);
  });
});

describe("mensagem e configuração", () => {
  it("uma mensagem com todos os layouts da vez, cortada em MAX_NA_MENSAGEM", () => {
    const muitos = Array.from({ length: MAX_NA_MENSAGEM + 3 }, (_, i) => ({
      layout: layout({ chave: `L${i}|p`, prioridade: i === 0 ? { nivel: 5, rotulo: "Crítica" } : { nivel: 2, rotulo: "Normal" } }),
      atrasoMs: 45 * MIN,
      repeticao: false,
    }));
    const texto = mensagemDoAviso("Críticas SC", muitos);
    expect(texto).toContain(`${MAX_NA_MENSAGEM + 3} layouts de integração atrasados — Críticas SC`);
    expect(texto).toContain("L0 🔴 CRÍTICA — atrasado há 00:45:00");
    expect(texto).toContain("• e mais 3");
    expect(texto.split("\n").filter((l) => l.startsWith("• L"))).toHaveLength(MAX_NA_MENSAGEM);
  });

  it("valida o que a tela e o servidor recusam", () => {
    const ok: ConfigAvisoLayout = { nome: "X", layoutChaves: ["A|p"], limiteMin: 30, recorrente: false, repetirMin: 5, destinoIds: [1], dias: [1, 2, 3, 4, 5] };
    expect(problemaNoAviso(ok)).toBeNull(); // repetição só é cobrada quando recorrente
    expect(problemaNoAviso({ ...ok, recorrente: true })).toMatch(/repetição/);
    expect(problemaNoAviso({ ...ok, layoutChaves: [] })).toMatch(/layout/);
    expect(problemaNoAviso({ ...ok, destinoIds: [] })).toMatch(/WhatsApp/);
    expect(problemaNoAviso({ ...ok, limiteMin: -1 })).toMatch(/atraso/);
    expect(problemaNoAviso({ ...ok, dias: [] })).toMatch(/dia da semana/);
  });

  it("descreve o aviso para a lista", () => {
    expect(descreverAviso({ limiteMin: 30, recorrente: false, repetirMin: 60 })).toBe("todos os dias · atrasado há mais de 30 min · uma vez por atraso");
    expect(descreverAviso({ limiteMin: 0, recorrente: true, repetirMin: 120 })).toBe("todos os dias · assim que atrasar · repete a cada 2 h");
    expect(descreverAviso({ limiteMin: 30, recorrente: false, repetirMin: 60, dias: [1, 2, 3, 4, 5] })).toMatch(/^seg a sex · /);
  });
});

describe("dias da semana do aviso", () => {
  /**
   * 🔒 Dia desmarcado PULA o aviso antes de registrar o atraso. Se registrasse, o atraso contaria como
   * "já avisado" e o aviso sem recorrência nunca chegaria no dia marcado seguinte, com o layout ainda
   * atrasado e ninguém sabendo.
   */
  it("a verificação pula o aviso no dia desmarcado, antes de registrar", () => {
    const fonte = readFileSync("server/layoutsIntegracaoAviso.ts", "utf8");
    const laco = fonte.slice(fonte.indexOf("for (const aviso of avisos)"));
    const pula = laco.indexOf("if (!avisaNoDia(aviso.dias, new Date(agora))) continue;");
    expect(pula).toBeGreaterThan(-1);
    expect(pula).toBeLessThan(laco.indexOf("insert(indicadoresLayoutAvisoEnvio)"));
  });
});
