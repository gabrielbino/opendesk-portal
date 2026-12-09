/**
 * Schema de leitura dos COMUNICADOS — quem já abriu cada aviso. Idempotente.
 *
 * Uso: node server/scripts/comunicados/apply-schema.mjs
 *
 * Cria `sys_comunicados_leitura` (announcementId, userId, readAt), que é o que faz o comunicado
 * pulsar até o primeiro clique e parar depois (set/2026). A UNIQUE (announcementId, userId) é
 * parte da regra, não otimização: é ela que torna "marcar como lido" idempotente — sem ela, cada
 * abertura do aviso viraria uma linha nova.
 *
 * Sem este script o portal segue funcionando, mas `announcements.list` falha ao ler a tabela —
 * ou seja, a home fica sem a faixa de avisos. Rode junto com o deploy.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const DDL = `
CREATE TABLE IF NOT EXISTS \`sys_comunicados_leitura\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`announcementId\` INT NOT NULL,
  \`userId\` INT NOT NULL,
  \`readAt\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`sys_comunicados_leitura_unique\` (\`announcementId\`, \`userId\`),
  KEY \`sys_comunicados_leitura_usuario_idx\` (\`userId\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL não definida no .env. Aborte.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log(
      `→ Aplicando schema de Comunicados em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );

    const [antes] = await conn.execute(
      `SELECT COUNT(*) AS n FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_comunicados_leitura'`,
    );
    await conn.query(DDL);
    console.log(
      Number(antes[0]?.n) > 0
        ? "  • sys_comunicados_leitura já existia"
        : "  ✓ sys_comunicados_leitura criada",
    );

    const [[total]] = await conn.execute(
      "SELECT COUNT(*) AS leituras FROM `sys_comunicados_leitura`",
    );
    console.log(`\n  Leituras registradas: ${total.leituras}`);
    console.log("\n✓ Schema de Comunicados aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
