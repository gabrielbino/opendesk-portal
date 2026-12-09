/**
 * Schema da personalização dos MODELOS DE E-MAIL. Idempotente.
 *
 * Uso: node server/scripts/email/apply-schema.mjs
 *
 * Cria `sys_email_template`, onde a tela de Administração guarda o que foi personalizado.
 *
 * Diferente dos outros apply-schema deste projeto, **o portal funciona sem esta tabela**: sem
 * linha, cada modelo usa o padrão declarado em `shared/emailTemplates.ts`. Rodar o script é o que
 * permite EDITAR; o envio já funciona antes. Ainda assim rode no deploy, senão a tela quebra ao
 * tentar ler a tabela.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const DDL = `
CREATE TABLE IF NOT EXISTS \`sys_email_template\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`config\` JSON NULL,
  \`logoDataUri\` TEXT NULL,
  \`atualizadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  \`atualizadoPorId\` INT NULL,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL não definida no .env. Aborte.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log(
      `→ Aplicando schema de Modelos de E-mail em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );

    const [antes] = await conn.execute(
      `SELECT COUNT(*) AS n FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_email_template'`,
    );
    await conn.query(DDL);
    console.log(
      Number(antes[0]?.n) > 0
        ? "  • sys_email_template já existia"
        : "  ✓ sys_email_template criada",
    );

    const [[total]] = await conn.execute(
      "SELECT COUNT(*) AS personalizados FROM `sys_email_template`",
    );
    console.log(`\n  Modelos personalizados: ${total.personalizados} (0 = todos no padrão)`);
    console.log("\n✓ Schema de Modelos de E-mail aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
