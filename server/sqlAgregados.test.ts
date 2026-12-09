import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { dataSql, naJanela, numeroSql, somaSql, textoSql, textoSqlNulavel } from "./db/sqlAgregados";

/**
 * Aplica o conversor no valor CRU, como o driver entregaria — é o que o `.mapWith` faz por dentro.
 * Testar o decoder é testar a conversão de verdade, não a asserção de tipo.
 */
function converter<T>(expr: { decoder: { mapFromDriverValue: (v: unknown) => unknown } }, cru: unknown): T {
  return expr.decoder.mapFromDriverValue(cru) as T;
}

describe("conversores de expressão SQL (a borda driver → domínio)", () => {
  /* Formas medidas no mysql2 em set/2026 — ver a tabela em db/sqlAgregados.ts. */
  it("SUM/AVG chegam como STRING e viram número", () => {
    expect(converter(somaSql(sql`SUM(x)`), "262")).toBe(262);
    expect(converter(somaSql(sql`ROUND(AVG(x), 2)`), "4.94")).toBe(4.94);
    expect(converter(numeroSql(sql`AVG(x)`), "4.9434")).toBe(4.9434);
  });

  it("COUNT já chega número e passa intacto", () => {
    expect(converter(somaSql(sql`COUNT(*)`), 53)).toBe(53);
  });

  it("agregação sem linhas: `somaSql` dá 0, `numeroSql` preserva o nulo", () => {
    /* A distinção importa: 0 avaliações não é nota média 0. */
    expect(converter(somaSql(sql`SUM(x)`), null)).toBe(0);
    expect(converter(numeroSql(sql`AVG(x)`), null)).toBeNull();
  });

  it("valor inconversível não vira NaN silencioso", () => {
    expect(converter(numeroSql(sql`AVG(x)`), "xis")).toBeNull();
    expect(converter(somaSql(sql`SUM(x)`), "xis")).toBe(0);
  });

  it("YEARWEEK chega NÚMERO e `textoSql` devolve string — o bug da aba Por Semana", () => {
    const chave = converter<string>(textoSql(sql`YEARWEEK(d, 1)`), 202633);
    expect(chave).toBe("202633");
    /* O cliente ordenava as semanas com `.localeCompare`, que num número estoura. */
    expect(() => chave.localeCompare("202631")).not.toThrow();
    expect(converter(textoSqlNulavel(sql`CONCAT(a, b)`), null)).toBeNull();
  });

  it("MAX/MIN de data chega como Date e sai Date — inclusive de epoch-ms", () => {
    const d = new Date("2026-08-25T20:00:38.000Z");
    expect(converter(dataSql(sql`MAX(t)`), d)).toBe(d);
    expect(converter<Date>(dataSql(sql`MAX(t)`), 1786560749951)?.getTime()).toBe(1786560749951);
    expect(converter(dataSql(sql`MAX(t)`), null)).toBeNull();
    expect(converter(dataSql(sql`MAX(t)`), "nao é data")).toBeNull();
  });
});

// ─── Trava: nenhum `sql<T>` solto num select ──────────────────────────────────

function arquivosTs(dir: string, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) {
      if (nome !== "node_modules") arquivosTs(caminho, acc);
    } else if (nome.endsWith(".ts") && !nome.endsWith(".test.ts")) {
      acc.push(caminho);
    }
  }
  return acc;
}

/**
 * Neutraliza comentários preservando a numeração das linhas — um bloco `/* … *\/` vira espaços,
 * então uma linha de doc que MENCIONA `sql<string>` (como as que explicam este próprio gotcha) não
 * é confundida com código.
 */
function semComentarios(fonte: string): string {
  return fonte
    .replace(/\/\*[\s\S]*?\*\//g, (bloco) => bloco.replace(/[^\n]/g, " "))
    .replace(/\/\/.*$/gm, "");
}

describe("trava: expressão SQL crua converte na borda", () => {
  /**
   * `db.select({ x: sql<number>\`SUM(y)\` })` é uma ASSERÇÃO, não um cast: o driver devolve o que
   * quiser (`SUM` vem string, `MAX(data)` vem Date) e o TS acredita. Este teste quebra se alguém
   * voltar a escrever `sql<T>` em vez de passar por `db/sqlAgregados`. Se você chegou aqui por
   * causa de uma falha: troque `sql<number>\`…\`` por `somaSql(sql\`…\`)` / `numeroSql` / `textoSql`
   * / `dataSql`. Se o caso for legítimo e não couber em nenhum, acrescente um conversor lá.
   */
  it("nenhum `sql<T>` fora de comentário em server/ e shared/", () => {
    const alvos = [join(process.cwd(), "server"), join(process.cwd(), "shared")];
    const infracoes: string[] = [];

    for (const raiz of alvos) {
      for (const arquivo of arquivosTs(raiz)) {
        if (arquivo.endsWith(join("db", "sqlAgregados.ts"))) continue; // a própria camada documenta
        const codigo = semComentarios(readFileSync(arquivo, "utf-8")).split(/\r?\n/);
        codigo.forEach((linha, i) => {
          if (/\bsql<[^>]+>\s*`/.test(linha)) {
            infracoes.push(`${arquivo.replace(process.cwd(), ".")}:${i + 1} → ${linha.trim()}`);
          }
        });
      }
    }

    expect(infracoes, `use os conversores de server/db/sqlAgregados.ts:\n${infracoes.join("\n")}`)
      .toEqual([]);
  });
});

describe("naJanela — o recorte por intervalo", () => {
  /** Texto SQL da expressão, juntando só os pedaços literais (os valores vão como parâmetro). */
  const textoDe = (expr: { queryChunks: unknown[] }): string =>
    expr.queryChunks
      .map((c) => {
        const v = (c as { value?: unknown })?.value;
        return Array.isArray(v) ? v.join("") : "";
      })
      .join(" ");

  const coluna = sql.raw("evaluatedAt") as unknown as Parameters<typeof naJanela>[0];

  it("janela com os dois extremos limita OS DOIS lados", () => {
    /*
      ⚠️ É a trava do bug real (set/2026): a versão que a aba Avaliações tinha escrito à mão só
      punha `>= de`. Enquanto o fim era sempre "agora" isso passava por completo — e passou. Com
      intervalo FECHADO ("01/08 a 31/08") ela devolvia tudo que veio DEPOIS do fim, com a tela
      afirmando estar filtrada, e discordando dos cartões acima, que limitavam os dois lados.
    */
    const t = textoDe(naJanela(coluna, { de: 1_000, ate: 2_000 }));
    expect(t).toContain(">=");
    expect(t).toContain("<=");
  });

  it("sem início limita só o fim — é 'todo o histórico', não janela quebrada", () => {
    const t = textoDe(naJanela(coluna, { de: null, ate: 2_000 }));
    expect(t).toContain("<=");
    expect(t).not.toContain(">=");
  });
});
