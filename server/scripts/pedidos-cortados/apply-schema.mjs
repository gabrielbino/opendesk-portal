/**
 * Schema do MONITORAMENTO POR POLÍTICA dos Pedidos Cortados (Comercial). Idempotente.
 *
 * Uso: node server/scripts/pedidos-cortados/apply-schema.mjs
 *
 * Cria:
 *  - `comercial_corte_monitor`     — cada monitoramento (políticas, tipo de corte, janela, quem é avisado);
 *  - `comercial_corte_aviso`       — os pedidos que cada monitoramento já viu. A UNIQUE
 *    (monitorId, chavePedido, dataPedido) é parte da REGRA, não otimização: é ela que garante que o
 *    mesmo corte não é avisado duas vezes, mesmo que duas verificações se cruzem;
 *  - `comercial_corte_aviso_visto` — até qual aviso cada pessoa já viu no alerta em tela.
 *
 * O painel de busca por CNPJ não depende destas tabelas (é pass-through); sem elas, só o
 * monitoramento e o alerta em tela falham. Rode junto com o deploy (o update.sh já varre).
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const TABELAS = [
  [
    "comercial_corte_monitor",
    `CREATE TABLE IF NOT EXISTS \`comercial_corte_monitor\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`nome\` VARCHAR(80) NOT NULL,
      \`ativo\` BOOLEAN NOT NULL DEFAULT TRUE,
      \`politicaIds\` JSON NOT NULL,
      \`tipos\` JSON NOT NULL,
      \`diasSemana\` JSON NOT NULL,
      \`horaInicio\` INT NOT NULL DEFAULT 8,
      \`horaFim\` INT NOT NULL DEFAULT 18,
      \`destinatarioIds\` JSON NOT NULL,
      \`destinoIds\` JSON NOT NULL,
      \`basePendente\` BOOLEAN NOT NULL DEFAULT TRUE,
      \`criadoPorId\` INT NULL,
      \`createdAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  ],
  [
    "comercial_corte_aviso",
    `CREATE TABLE IF NOT EXISTS \`comercial_corte_aviso\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`monitorId\` INT NOT NULL,
      \`chavePedido\` VARCHAR(120) NOT NULL,
      \`dataPedido\` VARCHAR(10) NOT NULL,
      \`silencioso\` BOOLEAN NOT NULL DEFAULT FALSE,
      \`origem\` VARCHAR(12) NOT NULL,
      \`cnpj\` VARCHAR(14) NOT NULL,
      \`razaoSocial\` VARCHAR(120) NOT NULL,
      \`codigoPedidoCliente\` VARCHAR(50) NOT NULL,
      \`estados\` VARCHAR(20) NOT NULL,
      \`politicas\` VARCHAR(255) NOT NULL,
      \`status\` VARCHAR(20) NOT NULL,
      \`itensCortados\` INT NOT NULL,
      \`valorCortado\` DECIMAL(14,2) NOT NULL,
      \`motivo\` VARCHAR(255) NULL,
      \`detectadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`comercial_corte_aviso_pedido_unique\` (\`monitorId\`, \`chavePedido\`, \`dataPedido\`),
      KEY \`comercial_corte_aviso_detectado_idx\` (\`detectadoEm\`),
      CONSTRAINT \`comercial_corte_aviso_monitor_fk\` FOREIGN KEY (\`monitorId\`)
        REFERENCES \`comercial_corte_monitor\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  ],
  [
    "comercial_corte_aviso_visto",
    `CREATE TABLE IF NOT EXISTS \`comercial_corte_aviso_visto\` (
      \`userId\` INT NOT NULL,
      \`vistoAteId\` INT NOT NULL,
      \`vistoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`userId\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  ],
];

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL não definida no .env. Aborte.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log(
      `→ Aplicando schema do monitoramento de Pedidos Cortados em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );
    for (const [nome, ddl] of TABELAS) {
      const [antes] = await conn.execute(
        `SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [nome],
      );
      await conn.query(ddl);
      console.log(Number(antes[0]?.n) > 0 ? `  • ${nome} já existia` : `  ✓ ${nome} criada`);
    }
    const [[total]] = await conn.execute("SELECT COUNT(*) AS n FROM `comercial_corte_monitor`");
    console.log(`\n  Monitoramentos cadastrados: ${total.n}`);
    console.log("\n✓ Schema do monitoramento de Pedidos Cortados aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
