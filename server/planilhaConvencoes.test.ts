/**
 * Datas nas planilhas exportadas: célula de DATA de verdade (`shared/planilha.ts`) e o dia de hoje
 * pelo calendário de São Paulo nos nomes de arquivo.
 *
 * Mora num `*Convencoes.test.ts` para rodar no deploy (`pnpm test:travas`): é tudo puro, sem banco.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import * as XLSX from "xlsx";

import { paraDiaIso } from "@shared/datas";
import { celulaDataHora, celulaDia, larguraDasColunas } from "@shared/planilha";

/* 25/09/2026 no calendário do Excel: 01/01/2026 é 46023, e 25/09 é o 268º dia do ano. */
const SERIAL_25_09_2026 = 46290;

describe("paraDiaIso: texto de data de fonte externa → DiaIso", () => {
  it("aceita as formas que chegam no projeto", () => {
    expect(paraDiaIso("2026-09-25")).toBe("2026-09-25");
    expect(paraDiaIso("2026-09-25 00:00:00.0")).toBe("2026-09-25");
    expect(paraDiaIso("2026-09-25T03:00:00.000Z")).toBe("2026-09-25");
    expect(paraDiaIso("25/09/2026")).toBe("2026-09-25");
    expect(paraDiaIso(" 25/09/2026 00:00 ")).toBe("2026-09-25");
  });

  it("recusa o que não é um dia que existe", () => {
    expect(paraDiaIso("2026-02-30")).toBeNull();
    expect(paraDiaIso("31/06/2026")).toBeNull();
    expect(paraDiaIso("2026-09-251")).toBeNull();
    expect(paraDiaIso("ontem")).toBeNull();
    expect(paraDiaIso(null)).toBeNull();
    expect(paraDiaIso(46290)).toBeNull();
  });
});

describe("celulaDia / celulaDataHora", () => {
  it("dia vira número de série com formato dd/mm/yyyy, venha em ISO ou em BR", () => {
    for (const v of ["2026-09-25", "25/09/2026", "2026-09-25 00:00:00.0"]) {
      expect(celulaDia(v)).toEqual({ t: "n", v: SERIAL_25_09_2026, z: "dd/mm/yyyy" });
    }
  });

  it("vazio vira célula vazia; texto que não é data volta como veio (não some)", () => {
    expect(celulaDia(null)).toBe("");
    expect(celulaDia(undefined)).toBe("");
    expect(celulaDia("  ")).toBe("");
    expect(celulaDia("sem validade")).toBe("sem validade");
    expect(celulaDia("2026-02-30")).toBe("2026-02-30");
  });

  it("data e hora saem no relógio de São Paulo, não no fuso do processo", () => {
    /* 17:30 UTC = 14:30 em SP. */
    const c = celulaDataHora(Date.UTC(2026, 8, 25, 17, 30));
    expect(c).toEqual({ t: "n", v: SERIAL_25_09_2026 + (14 * 60 + 30) / 1440, z: "dd/mm/yyyy hh:mm" });
    /* 01:00 UTC do dia 26 ainda é 22:00 do dia 25 em SP. */
    const virada = celulaDataHora(Date.UTC(2026, 8, 26, 1, 0));
    expect(virada !== "" && Math.floor(virada.v)).toBe(SERIAL_25_09_2026);
    expect(celulaDataHora(null)).toBe("");
    expect(celulaDataHora(Number.NaN)).toBe("");
  });

  it("no .xlsx gerado de verdade, o Excel lê DATA e mostra dd/mm/aaaa", () => {
    const ws = XLSX.utils.aoa_to_sheet([["Vencimento"], [celulaDia("2026-09-25")]]);
    const lido = XLSX.read(XLSX.write({ SheetNames: ["A"], Sheets: { A: ws } }, { type: "buffer", bookType: "xlsx" }), {
      type: "buffer",
      cellNF: true,
    }).Sheets.A!.A2!;
    expect(lido.t).toBe("n");
    expect(lido.v).toBe(SERIAL_25_09_2026);
    expect(lido.w).toBe("25/09/2026");
  });

  it("a largura da coluna de data conta o formato, nunca o número de série (senão: #####)", () => {
    const [col] = larguraDasColunas(["Venc."], [[celulaDia("2026-09-25")]]);
    expect(col!.wch).toBeGreaterThanOrEqual("dd/mm/yyyy".length);
    expect(larguraDasColunas(["Produto"], [["x"]], { Produto: 40 })).toEqual([{ wch: 40 }]);
  });
});

describe("trava: o 'hoje' do nome de arquivo é o dia de São Paulo, não o de UTC", () => {
  /**
   * `new Date().toISOString().split("T")[0]` é a data em UTC: das 21h à meia-noite em SP ela já
   * é AMANHÃ. Estava no nome de 5 exportações, num "hoje" de pontuação de tarefa e na lista de
   * lotes a vencer do assistente do Superestocados (out/2026). O certo é `hojeSP()`.
   */
  const PADRAO = /new Date\(\)\.toISOString\(\)\.(split\(\s*["']T["']\s*\)\[0\]|slice\(0,\s*10\)|substring\(0,\s*10\))/;

  function arquivos(dir: string, saida: string[] = []): string[] {
    for (const nome of readdirSync(dir)) {
      if (nome === "node_modules") continue;
      const caminho = join(dir, nome);
      if (statSync(caminho).isDirectory()) arquivos(caminho, saida);
      else if (/\.(ts|tsx)$/.test(nome)) saida.push(caminho);
    }
    return saida;
  }

  it("ninguém tira o dia de hoje do toISOString", () => {
    const falhas: string[] = [];
    for (const caminho of [...arquivos("server"), ...arquivos("shared"), ...arquivos(join("client", "src"))]) {
      if (caminho.endsWith("planilhaConvencoes.test.ts")) continue;
      readFileSync(caminho, "utf8")
        .split(/\r?\n/)
        .forEach((linha, i) => {
          if (PADRAO.test(linha)) falhas.push(`${caminho}:${i + 1} — ${linha.trim().slice(0, 110)}`);
        });
    }
    expect(falhas, `Use hojeSP() de @shared/datas:\n${falhas.join("\n")}`).toEqual([]);
  });

  it("a trava realmente morde", () => {
    expect(PADRAO.test('`x_${new Date().toISOString().split("T")[0]}.xlsx`')).toBe(true);
    expect(PADRAO.test("const hoje = new Date().toISOString().slice(0, 10);")).toBe(true);
    expect(PADRAO.test("const hoje = hojeSP();")).toBe(false);
  });
});
