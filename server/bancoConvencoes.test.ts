/**
 * Trava: linhas afetadas se leem em `affectedRows`, nunca em `rowsAffected`.
 *
 * No mysql2, um `update`/`delete`/`insert` do Drizzle devolve `[ResultSetHeader, …]`, e a contagem
 * mora em `[0].affectedRows`. `rowsAffected` é o nome de OUTROS drivers e aqui vale sempre
 * `undefined`. Foi o bug de out/2026: `consumirTokenSenha` e `registrarTentativa` faziam
 * `rowsAffected !== 0`, que é sempre verdadeiro — o compare-and-set respondia "ganhei" para os dois
 * lados de uma corrida, e dois envios simultâneos da redefinição de senha passavam juntos. O
 * `as unknown as` calava o TypeScript, que teria pegado o campo inexistente.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const PROIBIDO = /\browsAffected\b/;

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

describe("trava: contagem de linhas afetadas", () => {
  it("nenhum arquivo do servidor lê `rowsAffected`", () => {
    const achados: string[] = [];
    for (const caminho of [...arquivos("server"), ...arquivos("shared")]) {
      readFileSync(caminho, "utf8")
        .split(/\r?\n/)
        .forEach((linha, i) => {
          if (PROIBIDO.test(linha)) achados.push(`${caminho}:${i + 1}`);
        });
    }
    expect(
      achados,
      `\`rowsAffected\` é sempre undefined no mysql2 — use \`const [r] = await …; r.affectedRows\`:\n${achados.join("\n")}`,
    ).toEqual([]);
  });

  it("a trava morde", () => {
    expect(PROIBIDO.test("return (r as unknown as { rowsAffected?: number }).rowsAffected !== 0;")).toBe(true);
    expect(PROIBIDO.test("return r.affectedRows > 0;")).toBe(false);
  });
});
