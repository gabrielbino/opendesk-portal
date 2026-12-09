/**
 * Schema do módulo RELATÓRIOS. Idempotente.
 *
 * Uso: node server/scripts/relatorios/apply-schema.mjs
 *
 * Relatório em si é pass-through (não tem tabela). O que guarda estado é a configuração do ALERTA
 * por WhatsApp do **Cadastro Fiscal - Produto** (`relatorios_cadastro_fiscal_alerta`, singleton):
 * destinos, agenda (seg–sex, 08h–18h por padrão) e a hora do último disparo, que impede dois
 * envios na mesma hora.
 *
 * Nasce com a linha padrão e SEM destino: o disparo só sai depois que alguém escolher para quem
 * mandar no painel — alerta que vai para ninguém não pode virar alerta que vai para o número errado.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const DDL = `
CREATE TABLE IF NOT EXISTS \`relatorios_cadastro_fiscal_alerta\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`ativo\` BOOLEAN NOT NULL DEFAULT TRUE,
  \`destinoIds\` JSON NOT NULL,
  \`diasSemana\` JSON NOT NULL,
  \`horaInicio\` INT NOT NULL DEFAULT 8,
  \`horaFim\` INT NOT NULL DEFAULT 18,
  \`ultimaHoraEnviada\` VARCHAR(16) NULL,
  \`ultimoEnvioEm\` TIMESTAMP NULL,
  \`ultimoEnvioQtd\` INT NULL,
  \`atualizadoPor\` INT NULL,
  \`atualizadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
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
      `→ Aplicando schema de Relatórios em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );

    const [antes] = await conn.execute(
      `SELECT COUNT(*) AS n FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'relatorios_cadastro_fiscal_alerta'`,
    );
    await conn.query(DDL);
    console.log(
      Number(antes[0]?.n) > 0
        ? "  • relatorios_cadastro_fiscal_alerta já existia"
        : "  ✓ relatorios_cadastro_fiscal_alerta criada",
    );

    const [[linhas]] = await conn.execute(
      "SELECT COUNT(*) AS n FROM `relatorios_cadastro_fiscal_alerta`",
    );
    if (Number(linhas.n) === 0) {
      await conn.execute(
        `INSERT INTO \`relatorios_cadastro_fiscal_alerta\` (ativo, destinoIds, diasSemana, horaInicio, horaFim)
         VALUES (TRUE, JSON_ARRAY(), JSON_ARRAY(1, 2, 3, 4, 5), 8, 18)`,
      );
      console.log("  ✓ configuração padrão do alerta criada (seg–sex, 08h–18h, sem destino)");
    } else {
      console.log("  • configuração do alerta já existia (mantida)");
    }

    console.log("\n✓ Schema de Relatórios aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
