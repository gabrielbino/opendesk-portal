#!/usr/bin/env node
/**
 * Junta os módulos do ERP sintético (services/demo-erp/modulos/) nos arquivos que o bootstrap carrega:
 *
 *   modulos.sql          ← modulos/*.sql (exceto *.portal.sql) — tabelas/dados no banco demo_erp
 *   modulos-portal.sql   ← modulos/*.portal.sql — dados de demonstração no banco opendesk
 *   queries-seed.sql     ← queries.json + modulos/*.queries.json — o registro da query-api
 *
 * Uso: node services/demo-erp/montar.mjs   (rode depois de mexer em qualquer arquivo de modulos/)
 */
import { readdir, readFile, writeFile } from "node:fs/promises";

const dir = new URL("./", import.meta.url);
const mod = new URL("./modulos/", import.meta.url);
const arquivos = (await readdir(mod)).sort();

const cabecalho = (o) => `-- Gerado por services/demo-erp/montar.mjs a partir de ${o} — não edite à mão.\nSET NAMES utf8mb4;\n`;
const junta = async (lista) =>
  (await Promise.all(lista.map(async (f) => `\n-- ===== ${f} =====\n` + (await readFile(new URL(f, mod), "utf8")).replace(/^﻿/, ""))))
    .join("\n");

const erp = arquivos.filter((f) => f.endsWith(".sql") && !f.endsWith(".portal.sql"));
const portal = arquivos.filter((f) => f.endsWith(".portal.sql"));
await writeFile(new URL("modulos.sql", dir), cabecalho("modulos/*.sql") + "USE demo_erp;\n" + (await junta(erp)));
await writeFile(new URL("modulos-portal.sql", dir), cabecalho("modulos/*.portal.sql") + "USE opendesk;\n" + (await junta(portal)));

const queries = JSON.parse(await readFile(new URL("queries.json", dir), "utf8"));
for (const f of arquivos.filter((f) => f.endsWith(".queries.json"))) {
  queries.push(...JSON.parse(await readFile(new URL(f, mod), "utf8")));
}
const porChave = new Map(queries.map((q) => [q.chave, q])); // o último vence (módulo sobrescreve base)
const lit = (s) => (s == null ? "NULL" : "'" + String(s).replace(/\\/g, "\\\\").replace(/'/g, "''") + "'");
const linhas = [...porChave.values()]
  .sort((a, b) => a.chave.localeCompare(b.chave))
  .map((q) => `(${lit(q.chave)}, ${lit(q.descricao)}, ${lit(q.sql_text)})`);
await writeFile(
  new URL("queries-seed.sql", dir),
  cabecalho("queries.json + modulos/*.queries.json") +
    `USE demo_erp;
CREATE TABLE IF NOT EXISTS qapi_queries (
  chave varchar(120) NOT NULL,
  descricao varchar(500) DEFAULT NULL,
  sql_text mediumtext NOT NULL,
  params_json json DEFAULT NULL,
  atualizado_em timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (chave)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
REPLACE INTO qapi_queries (chave, descricao, sql_text) VALUES
${linhas.join(",\n")};
`,
);
console.log(`modulos.sql: ${erp.length} módulo(s) · modulos-portal.sql: ${portal.length} · queries: ${porChave.size}`);
