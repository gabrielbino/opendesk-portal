/**
 * Schema da RECUPERAÇÃO DE SENHA. Idempotente.
 *
 * Uso: node server/scripts/senha/apply-schema.mjs
 * (o `deploy/update.sh` já roda todos os apply-schema por varredura, antes do restart)
 *
 * Duas coisas:
 * - `sys_senha_token` — o token do link, um por usuário;
 * - `sys_usuarios.tokenVersion` — o que permite derrubar as sessões antigas ao trocar a senha.
 *
 * `tokenVersion` nasce com DEFAULT 0, e o código trata cookie sem o campo como 0. É isso que
 * deixa a coluna entrar **sem deslogar ninguém** no deploy: todo mundo continua em 0 até que uma
 * redefinição de senha incremente o número daquele usuário.
 *
 * MySQL 8 não tem "ADD COLUMN IF NOT EXISTS"; por isso checamos o information_schema antes.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const DDL_TOKEN = `
CREATE TABLE IF NOT EXISTS \`sys_senha_token\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`userId\` INT NOT NULL,
  \`tokenHash\` VARCHAR(64) NOT NULL,
  \`expiraEm\` BIGINT NOT NULL,
  \`usadoEm\` BIGINT NULL,
  \`ultimoEnvioEm\` BIGINT NOT NULL,
  \`enviosNaJanela\` INT NOT NULL DEFAULT 1,
  \`janelaEnvioEm\` BIGINT NOT NULL,
  \`criadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`sys_senha_token_user_unique\` (\`userId\`),
  KEY \`sys_senha_token_expira_idx\` (\`expiraEm\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

async function colunaExiste(conn, tabela, coluna) {
  const [linhas] = await conn.execute(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tabela, coluna],
  );
  return Number(linhas[0]?.n) > 0;
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL não definida no .env. Aborte.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log(
      `→ Aplicando schema de Recuperação de Senha em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );

    const [antes] = await conn.execute(
      `SELECT COUNT(*) AS n FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_senha_token'`,
    );
    await conn.query(DDL_TOKEN);
    console.log(
      Number(antes[0]?.n) > 0 ? "  • sys_senha_token já existia" : "  ✓ sys_senha_token criada",
    );

    if (await colunaExiste(conn, "sys_usuarios", "tokenVersion")) {
      console.log("  • sys_usuarios.tokenVersion já existia");
    } else {
      await conn.query(
        "ALTER TABLE `sys_usuarios` ADD COLUMN `tokenVersion` INT NOT NULL DEFAULT 0",
      );
      console.log("  ✓ sys_usuarios.tokenVersion criada (todos em 0 — ninguém é deslogado)");
    }

    const [[t]] = await conn.execute("SELECT COUNT(*) AS n FROM `sys_senha_token`");
    console.log(`\n  Tokens de recuperação vivos: ${t.n}`);
    console.log("\n✓ Schema de Recuperação de Senha aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
