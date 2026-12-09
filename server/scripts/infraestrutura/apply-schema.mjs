/**
 * Tabelas da **Infraestrutura** (prefixo `infraestrutura_`) — avisos por WhatsApp do Monitoramento.
 *
 * Uso:
 *   node server/scripts/infraestrutura/apply-schema.mjs
 *
 * Idempotente (`CREATE TABLE IF NOT EXISTS`). SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md);
 * espelho em drizzle/schema.ts só p/ tipagem. Ver docs/infraestrutura-handoff.md.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const STATEMENTS = [
  /* ─── infraestrutura_aviso ───
     Um aviso: quais itens vigiar (`itens` = chaves estáveis dos quadros/antenas, ver
     shared/infraestrutura.ts), a partir de quantos minutos FORA avisar, se repete, se avisa a volta e
     quem recebe (`destinoIds` = monarq_destino). */
  `CREATE TABLE IF NOT EXISTS \`infraestrutura_aviso\` (
    \`id\` INT NOT NULL AUTO_INCREMENT,
    \`nome\` VARCHAR(80) NOT NULL,
    \`ativo\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`itens\` JSON NOT NULL,
    \`limiteMin\` INT NOT NULL DEFAULT 5,
    \`recorrente\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`repetirMin\` INT NOT NULL DEFAULT 60,
    \`avisarRetorno\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`destinoIds\` JSON NOT NULL,
    \`criadoPorId\` INT NULL,
    \`createdAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updatedAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── infraestrutura_aviso_estado ───
     Cada PARADA em curso, por aviso: desde quando o portal viu o item fora e se/quando avisou. A
     linha nasce quando o item cai e SAI quando ele volta — é isso que faz o "uma vez por parada".
     UNIQUE (aviso, item) = uma parada por item por vez. Instantes em ms (BIGINT), como a regra pura. */
  `CREATE TABLE IF NOT EXISTS \`infraestrutura_aviso_estado\` (
    \`id\` INT NOT NULL AUTO_INCREMENT,
    \`avisoId\` INT NOT NULL,
    \`chave\` VARCHAR(400) NOT NULL,
    \`desdeEm\` BIGINT NOT NULL,
    \`avisadoEm\` BIGINT NULL,
    \`ultimoEnvioEm\` BIGINT NULL,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`iae_aviso_chave_unique\` (\`avisoId\`, \`chave\`(255)),
    CONSTRAINT \`iae_aviso_fk\` FOREIGN KEY (\`avisoId\`)
      REFERENCES \`infraestrutura_aviso\` (\`id\`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  /* ─── infraestrutura_incidente ───
     Histórico de falhas e reativações (90 dias): uma linha por PARADA de um item — aberta quando o job
     de 2 em 2 min vê o item fora (início = horário do Zabbix quando houver), fechada quando ele volta
     (`fimEm` NULL = ainda fora). Nome/onde/grupo/tipo ficam gravados: o item pode sair do Grafana e o
     histórico continua legível. Instantes em ms (BIGINT), como a regra pura. */
  `CREATE TABLE IF NOT EXISTS \`infraestrutura_incidente\` (
    \`id\` BIGINT NOT NULL AUTO_INCREMENT,
    \`chave\` VARCHAR(400) NOT NULL,
    \`nome\` VARCHAR(200) NOT NULL,
    \`onde\` VARCHAR(200) NOT NULL,
    \`grupo\` VARCHAR(120) NOT NULL,
    \`tipo\` VARCHAR(16) NOT NULL,
    \`situacao\` VARCHAR(16) NOT NULL,
    \`texto\` VARCHAR(80) NOT NULL,
    \`inicioEm\` BIGINT NOT NULL,
    \`fimEm\` BIGINT NULL,
    PRIMARY KEY (\`id\`),
    KEY \`ii_aberto_idx\` (\`fimEm\`, \`chave\`(191)),
    KEY \`ii_inicio_idx\` (\`inicioEm\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── infraestrutura_coleta ───
     Singleton (id=1): quando o histórico começou e quando foi a última rodada. O início é a base da
     disponibilidade — antes dele não há registro, e contar esse trecho como "no ar" inflaria o número. */
  `CREATE TABLE IF NOT EXISTS \`infraestrutura_coleta\` (
    \`id\` INT NOT NULL,
    \`inicioEm\` BIGINT NOT NULL,
    \`ultimaEm\` BIGINT NOT NULL,
    PRIMARY KEY (\`id\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("✗ DATABASE_URL não definida.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log("→ Infraestrutura: tabelas…");
    for (const sql of STATEMENTS) {
      const nome = sql.match(/CREATE TABLE IF NOT EXISTS `([^`]+)`/)?.[1];
      await conn.execute(sql);
      console.log(`  ✓ ${nome}`);
    }
    console.log("\n✓ Schema da Infraestrutura aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
