/**
 * Trava: `(schema as any).tabela` só com tabela que EXISTE no schema.
 *
 * O `as any` cala o TypeScript — um nome errado vira `undefined` em tempo de execução, sem erro de
 * build. Foi assim que o backup do GitHub passou meses sem o chat (set/2026): a tabela tinha virado
 * `chatConversations` e o backup lia `(schema as any).conversations`, que era `undefined` — e um
 * `if (table)` pulava em silêncio. O ideal é importar a tabela pelo nome (aí o `tsc` pega); onde o
 * `as any` ainda existe, esta trava faz o papel do compilador.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import * as schema from "../drizzle/schema";

function arquivos(raiz: string): string[] {
  const saida: string[] = [];
  const varrer = (dir: string) => {
    for (const nome of readdirSync(dir)) {
      if (nome === "node_modules" || nome === "dist") continue;
      const caminho = join(dir, nome);
      if (statSync(caminho).isDirectory()) varrer(caminho);
      else if (/\.tsx?$/.test(nome) && !/\.test\.ts$/.test(nome)) saida.push(caminho);
    }
  };
  varrer(raiz);
  return saida;
}

describe("trava: tabelas lidas com `(schema as any)` existem", () => {
  it("todo `(schema as any).X` do servidor aponta para um export real do schema", () => {
    const inexistentes: string[] = [];
    for (const caminho of [...arquivos("server"), ...arquivos("shared")]) {
      const linhas = readFileSync(caminho, "utf8").split(/\r?\n/);
      linhas.forEach((linha, i) => {
        for (const m of linha.matchAll(/\(schema as any\)\.(\w+)/g)) {
          if (!(m[1] in schema)) inexistentes.push(`${caminho}:${i + 1} — ${m[1]}`);
        }
      });
    }
    expect(inexistentes, `Tabela inexistente no schema (vira undefined em silêncio):\n${inexistentes.join("\n")}`).toEqual([]);
  });

  it("a trava morde", () => {
    const linha = "const conversations = (schema as any).conversations;";
    const [m] = linha.matchAll(/\(schema as any\)\.(\w+)/g);
    expect(m[1] in schema).toBe(false);
  });
});
