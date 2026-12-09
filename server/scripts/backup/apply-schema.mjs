/**
 * Estado do backup REMOTO (Cloudflare R2) — uma linha só (`id = 1`). Ver docs/backup-remoto.md.
 *
 * Uso:  node server/scripts/backup/apply-schema.mjs
 *
 * Idempotente (CREATE TABLE IF NOT EXISTS); roda sozinho em todo deploy (`deploy/apply-schemas.sh`).
 * Guarda o resultado da última execução (para a tela de status e para os avisos) e a FAIXA de uso já
 * avisada — assim o aviso de "70% do limite gratuito" sai uma vez, e não todo dia.
 *
 * ⚠️ A tabela antiga `sys_backups` (registro dos backups JSON aposentados em set/2026) fica: é
 * histórico, e nenhum código a lê mais.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const DDL = `CREATE TABLE IF NOT EXISTS \`sys_backup_remoto\` (
  \`id\` INT NOT NULL,
  \`ultimaExecucaoEm\` BIGINT NULL,
  \`ultimoSucessoEm\` BIGINT NULL,
  \`ultimaCopia\` VARCHAR(64) NULL,
  \`ultimaCopiaBytes\` BIGINT NULL,
  \`totalCopias\` INT NOT NULL DEFAULT 0,
  \`usoBytes\` BIGINT NOT NULL DEFAULT 0,
  \`faixaAvisada\` INT NOT NULL DEFAULT 0,
  \`atrasoAvisadoEm\` BIGINT NULL,
  \`ultimoErro\` TEXT NULL,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL ausente.");
    process.exit(1);
  }
  console.log(`→ Backup remoto — schema em ${url.replace(/:[^:@]+@/, ":***@")}`);
  const conn = await mysql.createConnection(url);
  try {
    const [antes] = await conn.execute(
      `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_backup_remoto'`,
    );
    await conn.execute(DDL);
    await conn.execute(`INSERT IGNORE INTO \`sys_backup_remoto\` (\`id\`) VALUES (1)`);
    console.log(`  ✓ sys_backup_remoto ${antes.length ? "(já existia)" : "criada"}`);
  } catch (e) {
    console.error("✗ Falha:", e.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
}

main();
