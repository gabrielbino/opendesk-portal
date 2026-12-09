/**
 * Schema da RETENÇÃO do chat de suporte. Idempotente.
 *
 * Uso: node server/scripts/chat/apply-schema.mjs
 *
 * Acrescenta a `chat_conversas`:
 *   - fixada       BOOLEAN → conversa marcada para ficar salva (não expira).
 *   - desmarcadaEm BIGINT  → quando saiu da marcação; arma o prazo curto de 1 dia.
 *   + índice (fixada, lastMessageAt), que é por onde o job de limpeza varre.
 *
 * As REGRAS de prazo ficam em `shared/chatRetencao.ts` (com testes); aqui é só onde o estado mora.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const COLUNAS = [
  { coluna: "fixada", ddl: "ADD COLUMN `fixada` BOOLEAN NOT NULL DEFAULT FALSE" },
  { coluna: "desmarcadaEm", ddl: "ADD COLUMN `desmarcadaEm` BIGINT NULL" },
];

const INDICES = [
  { indice: "chat_retencao_idx", ddl: "ADD INDEX `chat_retencao_idx` (`fixada`, `lastMessageAt`)" },
];

const TABELA = "chat_conversas";

async function existeColuna(conn, coluna) {
  const [rows] = await conn.execute(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [TABELA, coluna],
  );
  return Number(rows[0]?.n) > 0;
}

async function existeIndice(conn, indice) {
  const [rows] = await conn.execute(
    `SELECT COUNT(*) AS n FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [TABELA, indice],
  );
  return Number(rows[0]?.n) > 0;
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL não definida no .env. Aborte.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log(
      `→ Aplicando schema do Chat em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );

    const [tabela] = await conn.execute(
      `SELECT COUNT(*) AS n FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [TABELA],
    );
    if (Number(tabela[0]?.n) === 0) {
      console.error(`✗ A tabela \`${TABELA}\` não existe neste banco. Aborte.`);
      process.exit(1);
    }

    for (const c of COLUNAS) {
      if (await existeColuna(conn, c.coluna)) {
        console.log(`  • ${TABELA}.${c.coluna} já existe`);
      } else {
        await conn.execute(`ALTER TABLE \`${TABELA}\` ${c.ddl}`);
        console.log(`  ✓ ${TABELA}.${c.coluna} adicionada`);
      }
    }

    console.log("\n→ Índices (idempotentes)…");
    for (const i of INDICES) {
      if (await existeIndice(conn, i.indice)) {
        console.log(`  • ${i.indice} já existe`);
      } else {
        await conn.execute(`ALTER TABLE \`${TABELA}\` ${i.ddl}`);
        console.log(`  ✓ ${i.indice} criado`);
      }
    }

    const [[resumo]] = await conn.execute(
      `SELECT COUNT(*) AS total, SUM(fixada) AS fixadas FROM \`${TABELA}\``,
    );
    console.log(`\n  Conversas: ${resumo.total} (fixadas: ${resumo.fixadas ?? 0})`);
    console.log("\n✓ Schema do Chat aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
