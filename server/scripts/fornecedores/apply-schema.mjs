/**
 * Schema da **Classificação de Fornecedores** (Gestão de Negócios). Idempotente.
 *
 * Uso: node server/scripts/fornecedores/apply-schema.mjs
 *
 *   - gn_fornecedor_categoria     → categoria por código de FABRICANTE (a chave que o produto carrega)
 *   - gn_produto_decisao          → decisão da curadoria por produto (vence o fornecedor)
 *   - gn_classificacao_historico  → toda alteração, de qualquer origem (tela, planilha, curadoria)
 *   - gn_classificacao_alerta     → alerta por WhatsApp (singleton), nasce DESLIGADO e sem destino
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const TABELAS = {
  gn_fornecedor_categoria: `
CREATE TABLE IF NOT EXISTS \`gn_fornecedor_categoria\` (
  \`codFabricante\` INT NOT NULL,
  \`categoria\` VARCHAR(32) NOT NULL,
  \`fabricante\` VARCHAR(120) NULL,
  \`fornecedor\` VARCHAR(160) NULL,
  \`atualizadoPor\` INT NULL,
  \`atualizadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`codFabricante\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  gn_produto_decisao: `
CREATE TABLE IF NOT EXISTS \`gn_produto_decisao\` (
  \`codProduto\` INT NOT NULL,
  \`categoria\` VARCHAR(32) NOT NULL,
  \`genericoSimilar\` BOOLEAN NULL,
  \`assinatura\` VARCHAR(255) NOT NULL,
  \`codFabricante\` INT NULL,
  \`descricao\` VARCHAR(200) NULL,
  \`decididoPor\` INT NOT NULL,
  \`decididoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`codProduto\`),
  KEY \`idx_gn_decisao_fabricante\` (\`codFabricante\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  gn_classificacao_historico: `
CREATE TABLE IF NOT EXISTS \`gn_classificacao_historico\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`alvo\` VARCHAR(16) NOT NULL,
  \`chave\` INT NOT NULL,
  \`nome\` VARCHAR(200) NULL,
  \`campo\` VARCHAR(32) NOT NULL,
  \`antes\` VARCHAR(64) NULL,
  \`depois\` VARCHAR(64) NULL,
  \`origem\` VARCHAR(16) NOT NULL,
  \`arquivo\` VARCHAR(200) NULL,
  \`userId\` INT NOT NULL,
  \`em\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  KEY \`idx_gn_hist_alvo\` (\`alvo\`, \`chave\`),
  KEY \`idx_gn_hist_em\` (\`em\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  gn_classificacao_alerta: `
CREATE TABLE IF NOT EXISTS \`gn_classificacao_alerta\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`ativo\` BOOLEAN NOT NULL DEFAULT FALSE,
  \`destinoIds\` JSON NOT NULL,
  \`diasSemana\` JSON NOT NULL,
  \`horaInicio\` INT NOT NULL DEFAULT 8,
  \`horaFim\` INT NOT NULL DEFAULT 18,
  \`intervaloMin\` INT NOT NULL DEFAULT 30,
  \`avisarFornecedores\` BOOLEAN NOT NULL DEFAULT TRUE,
  \`avisarCuradoria\` BOOLEAN NOT NULL DEFAULT FALSE,
  \`avisarResolvido\` BOOLEAN NOT NULL DEFAULT TRUE,
  \`avisadoEm\` TIMESTAMP NULL,
  \`ultimoEnvioEm\` TIMESTAMP NULL,
  \`ultimoEnvioQtd\` INT NULL,
  \`atualizadoPor\` INT NULL,
  \`atualizadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
};

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL não definida no .env. Aborte.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log(
      `→ Aplicando schema da Classificação de Fornecedores em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );
    for (const [nome, ddl] of Object.entries(TABELAS)) {
      const [antes] = await conn.execute(
        "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
        [nome],
      );
      await conn.query(ddl);
      console.log(Number(antes[0]?.n) > 0 ? `  • ${nome} já existia` : `  ✓ ${nome} criada`);
    }

    const [[linhas]] = await conn.execute("SELECT COUNT(*) AS n FROM `gn_classificacao_alerta`");
    if (Number(linhas.n) === 0) {
      await conn.execute(
        `INSERT INTO \`gn_classificacao_alerta\` (ativo, destinoIds, diasSemana, horaInicio, horaFim, intervaloMin)
         VALUES (FALSE, JSON_ARRAY(), JSON_ARRAY(1, 2, 3, 4, 5), 8, 18, 30)`,
      );
      console.log("  ✓ configuração padrão do alerta criada (desligado, sem destino)");
    }

    console.log("\n✓ Schema da Classificação de Fornecedores aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
