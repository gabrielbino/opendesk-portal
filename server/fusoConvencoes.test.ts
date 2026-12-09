/**
 * Trava do FUSO — conta de dia e formatação de data só pelo calendário do negócio
 * (`shared/datas.ts`), nunca pelo relógio de quem executa.
 *
 * A VM roda em UTC e o navegador em America/Sao_Paulo: getter/setter local de `Date` dá dias
 * diferentes nas duas pontas, e o defeito só aparece perto da virada do dia e só em produção —
 * testes na máquina do desenvolvedor passam de graça. Por isso a regra é garantida varrendo o
 * FONTE, e não por comportamento.
 *
 * É uma CATRACA: o código que já existia está listado em `fusoConvencoes.linhaDeBase.json`
 * (ocorrências por arquivo). A trava quebra quando um arquivo passa do número dele — código novo
 * não entra — e também quando fica ABAIXO, para a linha de base acompanhar cada correção e o
 * ganho não se perder. Assim o projeto converge para zero sem exigir uma migração de uma vez.
 *
 * Depois de corrigir ocorrências, atualize a linha de base (a atualização se recusa a SUBIR
 * qualquer número):
 *
 *     FUSO_ATUALIZAR_LINHA_DE_BASE=1 npx vitest run server/fusoConvencoes.test.ts
 *
 * Uso legítimo e raro (ex.: a ponte com componentes de calendário) leva o marcador
 * `fuso-ok: <motivo>` num comentário na própria linha ou na linha de cima.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const RAIZES = [join("client", "src"), "server", "shared"];
const EXTENSOES = [".ts", ".tsx", ".mjs"];
const ARQUIVO_BASE = join("server", "fusoConvencoes.linhaDeBase.json");

type Regra = { id: string; explica: string };

const REGRAS: Record<string, Regra> = {
  getter: { id: "getter", explica: "getter local de Date — use diaSP/partesSP" },
  setter: { id: "setter", explica: "setter local de Date — use inicioDoDia/fimDoDia/somarDias" },
  construtor: { id: "construtor", explica: "new Date(ano, mes, dia) é local — use DiaIso/Date.UTC" },
  isoSemFuso: { id: "isoSemFuso", explica: "\"...T00:00:00\" sem fuso é hora local — use DiaIso" },
  localeSemFuso: { id: "localeSemFuso", explica: "formatação de data sem timeZone — use formatarDataBr" },
  dateFnsFormat: { id: "dateFnsFormat", explica: "format() do date-fns usa o fuso local — use formatarDataBr/formatarDataHoraBr" },
};

/** Tira comentários preservando a numeração das linhas (o texto explicativo cita as APIs). */
function semComentarios(fonte: string): string[] {
  const semBloco = fonte.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  /* `//` precedido de `:` é URL ("https://"), não comentário. */
  return semBloco.split(/\r?\n/).map((l) => l.replace(/(^|[^:])\/\/.*$/, "$1"));
}

/** O motivo é obrigatório: pelo menos 3 caracteres depois do `fuso-ok:`. */
const MARCADOR = /fuso-ok:\s*\S.{2,}/;
const JANELA_OPCOES = 6; // linhas seguintes onde um objeto de opções multi-linha pode trazer `timeZone`

function ocorrenciasDeFuso(fonte: string): { linha: number; regra: Regra }[] {
  const brutas = fonte.split(/\r?\n/);
  const linhas = semComentarios(fonte);
  const usaFormatDoDateFns = /import\s*\{[^}]*\bformat\b[^}]*\}\s*from\s*["']date-fns["']/.test(fonte);
  const saida: { linha: number; regra: Regra }[] = [];

  linhas.forEach((l, i) => {
    if (MARCADOR.test(brutas[i]) || (i > 0 && MARCADOR.test(brutas[i - 1]))) return;
    const janela = linhas.slice(i, i + 1 + JANELA_OPCOES).join("\n");
    const temFuso = /timeZone/.test(janela);
    const achou = (regra: Regra) => saida.push({ linha: i + 1, regra });

    if (/\.(getFullYear|getMonth|getDate|getDay|getHours)\s*\(/.test(l)) achou(REGRAS.getter);
    if (/\.(setFullYear|setMonth|setDate|setHours)\s*\(/.test(l)) achou(REGRAS.setter);
    if (/\bnew Date\(\s*[^\s()'"`,][^()'"`,]*,/.test(l)) achou(REGRAS.construtor);
    if (/T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(?![\dZz+.:-])["'`]/.test(l)) achou(REGRAS.isoSemFuso);
    if (
      !temFuso &&
      (/\.toLocale(Date|Time)String\s*\(/.test(l) ||
        /\bIntl\.DateTimeFormat\s*\(/.test(l) ||
        /\bnew Date\([^)]*\)\s*\.toLocaleString\s*\(/.test(l))
    ) {
      achou(REGRAS.localeSemFuso);
    }
    if (usaFormatDoDateFns && /(^|[^.\w])format\s*\(/.test(l)) achou(REGRAS.dateFnsFormat);
  });
  return saida;
}

function arquivosDoProjeto(): string[] {
  const saida: string[] = [];
  const varrer = (dir: string) => {
    for (const nome of readdirSync(dir)) {
      if (nome === "node_modules" || nome === "dist") continue;
      const caminho = join(dir, nome);
      if (statSync(caminho).isDirectory()) varrer(caminho);
      else if (
        EXTENSOES.some((e) => nome.endsWith(e)) &&
        !/\.(test|spec)\.ts$/.test(nome)
      ) {
        saida.push(caminho);
      }
    }
  };
  RAIZES.forEach(varrer);
  return saida;
}

/** Chave estável entre Windows e Linux. */
const chave = (caminho: string) => relative(process.cwd(), caminho).split(sep).join("/");

function contagemAtual() {
  const porArquivo = new Map<string, { linha: number; regra: Regra }[]>();
  for (const caminho of arquivosDoProjeto()) {
    const achados = ocorrenciasDeFuso(readFileSync(caminho, "utf8"));
    if (achados.length) porArquivo.set(chave(caminho), achados);
  }
  return porArquivo;
}

function lerLinhaDeBase(): Record<string, number> {
  return existsSync(ARQUIVO_BASE) ? JSON.parse(readFileSync(ARQUIVO_BASE, "utf8")) : {};
}

describe("trava: fuso — conta de dia só pelo calendário do negócio (shared/datas.ts)", () => {
  it("nenhum arquivo passa da linha de base, e a linha de base acompanha as correções", () => {
    const atual = contagemAtual();
    const base = lerLinhaDeBase();

    const piorou: string[] = [];
    const melhorou: string[] = [];
    for (const [arquivo, achados] of Array.from(atual)) {
      const permitido = base[arquivo] ?? 0;
      if (achados.length > permitido) {
        piorou.push(
          `${arquivo}: ${achados.length} (linha de base ${permitido})\n` +
            achados.map((a) => `    ${arquivo}:${a.linha} — ${a.regra.explica}`).join("\n"),
        );
      } else if (achados.length < permitido) {
        melhorou.push(`${arquivo}: ${permitido} → ${achados.length}`);
      }
    }
    for (const arquivo of Object.keys(base)) {
      if (!atual.has(arquivo)) melhorou.push(`${arquivo}: ${base[arquivo]} → 0`);
    }

    if (process.env.FUSO_ATUALIZAR_LINHA_DE_BASE === "1") {
      /* Atualizar nunca pode servir para aceitar ocorrência nova. A única exceção é a criação do
         arquivo (set/2026) — e apagá-lo para "recriar maior" aparece inteiro no diff do JSON. */
      if (existsSync(ARQUIVO_BASE)) {
        expect(piorou, `A linha de base não SOBE:\n${piorou.join("\n")}`).toEqual([]);
      }
      const nova = Object.fromEntries(
        Array.from(atual)
          .map(([arquivo, achados]) => [arquivo, achados.length] as const)
          .sort(([a], [b]) => a.localeCompare(b)),
      );
      writeFileSync(ARQUIVO_BASE, JSON.stringify(nova, null, 2) + "\n");
      return;
    }

    expect(
      piorou,
      `Conta/formatação de data no fuso de quem executa (a VM roda em UTC). Use shared/datas.ts:\n${piorou.join("\n")}`,
    ).toEqual([]);
    expect(
      melhorou,
      `Ocorrências de fuso corrigidas — registre o ganho na linha de base:\n` +
        `  FUSO_ATUALIZAR_LINHA_DE_BASE=1 npx vitest run server/fusoConvencoes.test.ts\n${melhorou.join("\n")}`,
    ).toEqual([]);
  });

  it("servidor e shared estão ZERADOS — e não voltam para a linha de base", () => {
    /* Zerados em set/2026 (Repasses, Validades Curtas, Pescador, séries de chamados, backup,
       Envio de Parcial, alerta CFV, chat). É o código que roda na VM em UTC, onde o defeito existe
       de fato; recriar a linha de base não pode devolver entrada nenhuma para estas pastas. O que
       sobra é do navegador, que roda em SP. */
    const base = lerLinhaDeBase();
    expect(Object.keys(base).filter((k) => !k.startsWith("client/"))).toEqual([]);
  });

  it("a fundação (shared/datas.ts) está limpa — só a ponte com o calendário é marcada", () => {
    const fonte = readFileSync(join("shared", "datas.ts"), "utf8");
    expect(ocorrenciasDeFuso(fonte)).toEqual([]);
    /* Os marcadores existem e são só os da ponte: ninguém "limpou" a fundação marcando tudo. */
    expect(fonte.match(/fuso-ok:/g)?.length).toBe(2);
  });

  it("a trava realmente morde", () => {
    const regras = (codigo: string) => ocorrenciasDeFuso(codigo).map((o) => o.regra.id);

    expect(regras("hoje.setHours(0, 0, 0, 0);")).toEqual(["setter"]);
    expect(regras("const d = data.getDate();")).toEqual(["getter"]);
    expect(regras("new Date(ano, mes - 1, 1)")).toEqual(["construtor"]);
    expect(regras('new Date(iso + "T00:00:00")')).toEqual(["isoSemFuso"]);
    expect(regras("new Date(`${iso}T12:00`)")).toEqual(["isoSemFuso"]);
    expect(regras('d.toLocaleDateString("pt-BR")')).toEqual(["localeSemFuso"]);
    expect(regras('new Date(ms).toLocaleString("pt-BR")')).toEqual(["localeSemFuso"]);
    expect(regras('import { format } from "date-fns";\nformat(d, "dd/MM")')).toEqual(["dateFnsFormat"]);

    /* O caminho certo e os falsos positivos óbvios passam. */
    expect(regras("new Date(Date.UTC(ano, mes, 0)).getUTCDate()")).toEqual([]);
    expect(regras('new Date("2026-09-25T03:00:00Z")')).toEqual([]);
    expect(regras('new Date("2026-09-25T03:00:00.000Z")')).toEqual([]);
    expect(regras("d.toLocaleDateString('pt-BR', { timeZone: FUSO_NEGOCIO })")).toEqual([]);
    expect(regras('new Intl.DateTimeFormat("pt-BR", {\n  hour: "2-digit",\n  timeZone: FUSO_NEGOCIO,\n})')).toEqual([]);
    expect(regras("valor.toLocaleString('pt-BR')")).toEqual([]); // número
    expect(regras("// hoje.setHours(0) era o bug")).toEqual([]);
    expect(regras("/* d.getDate() */ const x = 1;")).toEqual([]);
    expect(regras("formatar(d)")).toEqual([]); // sem import do date-fns
    expect(regras("// fuso-ok: ponte com o calendário\nconst d = data.getDate();")).toEqual([]);
    expect(regras("// fuso-ok: o Date é local\nconst d = data.getDate();")).toEqual([]);
    expect(regras("// fuso-ok:\nconst d = data.getDate();")).toEqual(["getter"]); // marcador sem motivo
  });
});
