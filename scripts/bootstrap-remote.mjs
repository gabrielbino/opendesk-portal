#!/usr/bin/env node
/**
 * Bootstrap de um MySQL REMOTO (ex.: TiDB Cloud Serverless) — cria os bancos
 * `opendesk` e `demo_erp` e aplica schema + seeds + queries nomeadas.
 *
 * Rode da sua máquina (você controla a senha; ela nunca sai do seu terminal):
 *   DATABASE_URL="mysql://USER:SENHA@HOST:4000/test" node scripts/bootstrap-remote.mjs
 *
 * Opções:
 *   --reset            apaga as tabelas de `opendesk` e `demo_erp` antes (reset diário da demonstração —
 *                      ver .github/workflows/demo-reset.yml). Sem a flag, nunca apaga nada.
 *   ADMIN_PASSWORD=…   senha do admin@opendesk.local (sem ela fica a do seed, admin123 — só para dev).
 *
 * TiDB exige TLS — este script ativa automático quando o host é *.tidbcloud.com.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("✖ Defina DATABASE_URL (string de conexão do TiDB).");
  process.exit(1);
}
const useSsl = process.env.DATABASE_SSL === "true" || /tidbcloud\.com/i.test(url);

const read = (rel) => readFile(path.join(ROOT, rel), "utf8");
const reset = process.argv.includes("--reset");
const adminPassword = process.env.ADMIN_PASSWORD ?? "";

/**
 * Separa um script SQL em comandos (no `;` fora de string, identificador entre crases e comentário),
 * guardando a linha onde cada um começa.
 */
function comandos(texto) {
  const lista = [];
  let inicio = 0;
  let linha = 1;
  let linhaInicio = 1;
  let i = 0;
  const empurra = (fim) => {
    const sql = texto.slice(inicio, fim);
    // Comentário condicional do mysqldump (`/*!40014 SET … */`) é comando: não pode sumir.
    if (sql.replace(/--[^\n]*|\/\*(?!!)[\s\S]*?\*\//g, "").trim()) lista.push({ sql, linha: linhaInicio });
  };
  while (i < texto.length) {
    const c = texto[i];
    if (c === "\n") linha++;
    if (c === "-" && texto[i + 1] === "-") {
      while (i < texto.length && texto[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && texto[i + 1] === "*") {
      const fim = texto.indexOf("*/", i + 2);
      const bloco = texto.slice(i, fim < 0 ? texto.length : fim + 2);
      linha += (bloco.match(/\n/g) || []).length;
      i += bloco.length;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      i++;
      while (i < texto.length) {
        if (texto[i] === "\\" && c !== "`") {
          i += 2;
          continue;
        }
        if (texto[i] === "\n") linha++;
        if (texto[i] === c) {
          if (texto[i + 1] === c) {
            i += 2;
            continue;
          }
          break;
        }
        i++;
      }
      i++;
      continue;
    }
    if (c === ";") {
      empurra(i + 1);
      inicio = i + 1;
      linhaInicio = linha;
    }
    i++;
  }
  empurra(texto.length);
  return lista;
}

// Ordem importa. Cada item: rótulo + SQL a aplicar (com o contexto de banco certo).
async function run() {
  /* O banco que vier no fim da URL é ignorado: o script escolhe `opendesk`/`demo_erp` com USE, e
     assim tanto faz a URL terminar em /test, /opendesk ou em nada. */
  const semBanco = new URL(url);
  semBanco.pathname = "/";
  const conn = await mysql.createConnection({
    uri: semBanco.toString(),
    multipleStatements: true,
    ...(useSsl ? { ssl: { minVersion: "TLSv1.2" } } : {}),
  });
  try {
    const steps = [
      ["criar banco opendesk", "CREATE DATABASE IF NOT EXISTS `opendesk` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;"],
      ["schema opendesk (149 tabelas)", "USE `opendesk`;\n" + (await read("scripts/bootstrap/schema.sql"))],
      ["seed opendesk (admin + singletons)", "USE `opendesk`;\n" + (await read("scripts/bootstrap/seed.sql"))],
      ["demo opendesk (pessoas, chamados, projetos, inventário)", "USE `opendesk`;\n" + (await read("scripts/bootstrap/demo.sql"))],
      ["demo_erp (tabelas + dados)", await read("services/demo-erp/seed.sql")],
      ["demo_erp — módulos (preço, pescador, compras, relatórios, cliente, layouts)", await read("services/demo-erp/modulos.sql")],
      ["queries nomeadas", await read("services/demo-erp/queries-seed.sql")],
      ["demo opendesk — dados dos módulos (repasses, layouts, cliente, monitoramento)", await read("services/demo-erp/modulos-portal.sql")],
    ];
    if (reset) {
      /* Apaga as TABELAS, não os bancos: o portal no ar mantém conexões com `opendesk` selecionado, e
         um DROP DATABASE as deixaria "sem banco" até reiniciar o serviço. */
      process.stdout.write("→ apagar tabelas de opendesk e demo_erp (--reset)… ");
      const [objs] = await conn.query(
        "SELECT table_schema AS s, table_name AS t, table_type AS k FROM information_schema.tables WHERE table_schema IN ('opendesk','demo_erp')",
      );
      const drops = objs.map((o) =>
        `DROP ${o.k === "VIEW" ? "VIEW" : "TABLE"} IF EXISTS \`${o.s}\`.\`${o.t}\`;`,
      );
      if (drops.length) await conn.query(["SET FOREIGN_KEY_CHECKS=0;", ...drops, "SET FOREIGN_KEY_CHECKS=1;"].join("\n"));
      console.log(`ok (${drops.length})`);
    }
    for (const [label, sqlText] of steps) {
      process.stdout.write(`→ ${label}… `);
      /* Comando a comando: com o arquivo inteiro num query só, o erro do banco não diz QUAL comando
         falhou. Assim a mensagem traz a linha e o começo do comando. */
      for (const { sql: stmt, linha } of comandos(sqlText)) {
        try {
          await conn.query(stmt);
        } catch (e) {
          const trecho = stmt.replace(/^\s*(--[^\n]*\n\s*)*/, "").slice(0, 300);
          throw new Error(`${e.message}\n   (${label}, linha ${linha})\n   ${trecho}`);
        }
      }
      console.log("ok");
    }
    if (adminPassword) {
      process.stdout.write("→ senha do admin (ADMIN_PASSWORD)… ");
      await conn.query("UPDATE `opendesk`.`sys_usuarios` SET `passwordHash` = ? WHERE `email` = 'admin@opendesk.local'", [
        await bcrypt.hash(adminPassword, 10),
      ]);
      console.log("ok");
    }
    // Sanidade
    const [[t]] = await conn.query(
      "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema='opendesk'",
    );
    const [[q]] = await conn.query("SELECT COUNT(*) AS n FROM demo_erp.qapi_queries");
    console.log(`\n✅ Pronto. opendesk: ${t.n} tabelas · demo_erp queries: ${q.n}`);
    console.log(
      adminPassword
        ? "   Admin: admin@opendesk.local / (ADMIN_PASSWORD)."
        : "   Admin: admin@opendesk.local / admin123 — defina ADMIN_PASSWORD em qualquer instância pública.",
    );
  } finally {
    await conn.end();
  }
}
run().catch((e) => {
  console.error("\n✖ Falhou:", e.message);
  process.exit(1);
});
