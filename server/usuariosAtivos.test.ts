/**
 * Travas da lista PÚBLICA de usuários — a que alimenta todo seletor/filtro do portal.
 *
 * Duas garantias, as duas descobertas quebradas em set/2026:
 *  1. **só usuário ativo** aparece (aprovado E habilitado) — desligar alguém tem de sumir com ele
 *     das telas, não só do login;
 *  2. **nada de secreto** no payload — `users.list` devolvia o `passwordHash` de todo mundo para
 *     qualquer usuário autenticado.
 *
 * Os testes são de ESTRUTURA (sem banco): conferem a definição das colunas e varrem o código atrás
 * dos padrões que causaram os dois bugs. É o que dá para travar sem subir MySQL, e é o suficiente —
 * os dois erros foram de escrita, não de runtime.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { COLUNAS_USUARIO_PUBLICO } from "./db";

/** Nomes que NÃO podem ser expostos a outro usuário, por menos que pareçam perigosos. */
const PROIBIDOS = ["password", "hash", "token", "secret", "senha", "salt", "otp", "resetc"];

describe("colunas públicas do usuário", () => {
  it("não expõe nada com cara de credencial", () => {
    for (const chave of Object.keys(COLUNAS_USUARIO_PUBLICO)) {
      const k = chave.toLowerCase();
      for (const proibido of PROIBIDOS) {
        expect(k.includes(proibido), `coluna pública suspeita: ${chave}`).toBe(false);
      }
    }
  });

  it("traz o mínimo que os seletores precisam (id e nome)", () => {
    const chaves = Object.keys(COLUNAS_USUARIO_PUBLICO);
    expect(chaves).toContain("id");
    expect(chaves).toContain("name");
  });
});

/* ─── Varredura: ninguém pode devolver linha CRUA de usuário numa rota ─────────────────────── */

function arquivosDoServidor(dir: string, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    if (nome === "node_modules" || nome.endsWith(".test.ts")) continue;
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) arquivosDoServidor(caminho, acc);
    else if (nome.endsWith(".ts")) acc.push(caminho);
  }
  return acc;
}

/** Tira comentários de bloco mantendo a contagem de linhas (o apontamento fica correto). */
function semComentarios(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
}

describe("trava: lista de usuários nunca sai crua do servidor", () => {
  /**
   * `getAllUsers`/`getUsersByGroup` fazem `select()` — trazem TODAS as colunas, `passwordHash`
   * incluído. Quem devolve o resultado numa rota tem de passar por `sanitizeUser`. Foi assim que o
   * vazamento nasceu: a rota `users.list` devolvia o retorno direto.
   */
  it("todo retorno de getAllUsers/getUsersByGroup passa por sanitizeUser", () => {
    const suspeitos: string[] = [];
    for (const arquivo of arquivosDoServidor("server")) {
      const linhas = semComentarios(readFileSync(arquivo, "utf8")).split(/\r?\n/);
      linhas.forEach((linha, i) => {
        if (!/return\s+(await\s+)?(db\.)?(getAllUsers|getUsersByGroup)\s*\(/.test(linha)) return;
        // O `.map(sanitizeUser)` costuma vir na mesma linha; aceita também nas 2 seguintes.
        const trecho = [linha, linhas[i + 1] ?? "", linhas[i + 2] ?? ""].join(" ");
        if (!/sanitizeUser/.test(trecho)) {
          suspeitos.push(`${arquivo}:${i + 1} — ${linha.trim()}`);
        }
      });
    }
    expect(suspeitos, `retorno cru de usuário:\n${suspeitos.join("\n")}`).toEqual([]);
  });

  /**
   * O seletor de usuário do portal é `users.list` (→ `getUsuariosAtivos`). `userManagement.listAll`
   * é a lista da TELA DE USUÁRIOS: traz desabilitado de propósito e é admin-only, então não serve
   * de dropdown em lugar nenhum.
   */
  it("só a tela de Usuários consome userManagement.listAll", () => {
    const permitidos = ["UserManagement.tsx"];
    const encontrados: string[] = [];
    const varrer = (dir: string) => {
      for (const nome of readdirSync(dir)) {
        if (nome === "node_modules") continue;
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) varrer(caminho);
        else if (/\.tsx?$/.test(nome)) {
          const src = semComentarios(readFileSync(caminho, "utf8"));
          if (/userManagement\.listAll\.useQuery/.test(src) && !permitidos.includes(nome)) {
            encontrados.push(caminho);
          }
        }
      }
    };
    varrer(join("client", "src"));
    expect(
      encontrados,
      `use trpc.users.list (usuários ativos) nestes arquivos:\n${encontrados.join("\n")}`,
    ).toEqual([]);
  });
});
