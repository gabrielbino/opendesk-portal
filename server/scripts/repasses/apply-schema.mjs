/**
 * Schema do submódulo Repasses (Gestão de Negócios → Contratos). Ver docs/repasses-handoff.md.
 *
 * Uso:  node server/scripts/repasses/apply-schema.mjs
 *
 * Idempotente: tabela, coluna, índice e enum só mudam se faltarem — rodar duas vezes não faz nada.
 * Roda sozinho em todo deploy (`deploy/apply-schemas.sh` descobre este arquivo por varredura).
 *
 * As 4 tabelas `repasses_*` nasceram na época do Manus, sem script — este arquivo as formaliza
 * (o `CREATE TABLE IF NOT EXISTS` não toca nas que já existem) e acrescenta, em set/2026:
 * - o fluxo de EXCLUSÃO com validação do admin (pedido pendente + registro de exclusão);
 * - os novos tipos de ação do histórico;
 * - `repasses_upload_pendente`, o rastro dos PDFs enviados e ainda não ligados a contrato;
 * - (nov/2026) `repasses_regras`, as regras estruturadas do contrato, e a ação "regras" no histórico;
 * - (nov/2026) `repasses_apuracao`, a apuração gravada com a memória, e a ação "apuracao".
 *
 * ⚠️ As colunas `status` e `pdfFileUrl` ficam no banco, SEM uso: a situação passou a ser derivada da
 * vigência e a URL do arquivo não é mais aceita do cliente. Apagá-las aqui quebraria o processo
 * ANTIGO na janela do deploy — este script roda ANTES do restart, e o código antigo ainda as lê.
 * Saem num deploy posterior, quando nenhum código em produção as declarar.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const TABELAS = [
  {
    nome: "repasses_contratos",
    ddl: `CREATE TABLE IF NOT EXISTS \`repasses_contratos\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`codigo\` VARCHAR(32) NULL,
      \`apelidoInterno\` VARCHAR(255) NULL,
      \`parceiro\` VARCHAR(512) NOT NULL,
      \`cnpj\` VARCHAR(32) NOT NULL,
      \`estado\` ENUM('SC','RS') NOT NULL,
      \`grupo\` ENUM('Associativismo','Farmácias') NOT NULL,
      \`status\` ENUM('Vigente','Vencido') NOT NULL DEFAULT 'Vigente',
      \`gatilhoMensal\` DECIMAL(14,2) NOT NULL,
      \`vigenciaInicio\` DATE NOT NULL,
      \`vigenciaFim\` DATE NOT NULL,
      \`observacoes\` TEXT NULL,
      \`pdfFileName\` VARCHAR(512) NULL,
      \`pdfFileKey\` VARCHAR(512) NULL,
      \`pdfFileUrl\` TEXT NULL,
      \`createdById\` INT NULL,
      \`createdByName\` VARCHAR(255) NULL,
      \`updatedById\` INT NULL,
      \`updatedByName\` VARCHAR(255) NULL,
      \`createdAt\` BIGINT NOT NULL,
      \`updatedAt\` BIGINT NOT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`contratos_repasse_estado_idx\` (\`estado\`),
      KEY \`contratos_repasse_grupo_idx\` (\`grupo\`),
      KEY \`contratos_repasse_cnpj_idx\` (\`cnpj\`),
      KEY \`contratos_repasse_parceiro_idx\` (\`parceiro\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  },
  {
    nome: "repasses_taxas",
    ddl: `CREATE TABLE IF NOT EXISTS \`repasses_taxas\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`contratoId\` INT NOT NULL,
      \`categoria\` VARCHAR(255) NOT NULL,
      \`percentual\` DECIMAL(6,2) NOT NULL,
      \`ordem\` INT NOT NULL DEFAULT 0,
      PRIMARY KEY (\`id\`),
      KEY \`contratos_repasse_taxas_contrato_idx\` (\`contratoId\`),
      CONSTRAINT \`repasses_taxas_ibfk_1\` FOREIGN KEY (\`contratoId\`)
        REFERENCES \`repasses_contratos\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  },
  {
    nome: "repasses_filiais",
    ddl: `CREATE TABLE IF NOT EXISTS \`repasses_filiais\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`contratoId\` INT NOT NULL,
      \`nome\` VARCHAR(512) NOT NULL,
      \`ordem\` INT NOT NULL DEFAULT 0,
      PRIMARY KEY (\`id\`),
      KEY \`contratos_repasse_filiais_contrato_idx\` (\`contratoId\`),
      CONSTRAINT \`repasses_filiais_ibfk_1\` FOREIGN KEY (\`contratoId\`)
        REFERENCES \`repasses_contratos\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  },
  {
    nome: "repasses_log",
    ddl: `CREATE TABLE IF NOT EXISTS \`repasses_log\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`contratoId\` INT NOT NULL,
      \`acao\` ENUM('criacao','atualizacao','edicao') NOT NULL,
      \`motivo\` TEXT NULL,
      \`dadosAnteriores\` JSON NULL,
      \`userId\` INT NULL,
      \`userName\` VARCHAR(255) NULL,
      \`createdAt\` BIGINT NOT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`contratos_repasse_log_contrato_idx\` (\`contratoId\`),
      KEY \`contratos_repasse_log_acao_idx\` (\`acao\`),
      CONSTRAINT \`repasses_log_ibfk_1\` FOREIGN KEY (\`contratoId\`)
        REFERENCES \`repasses_contratos\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  },
  /*
    PDF enviado e ainda não ligado a contrato. O upload grava aqui; salvar o contrato CONSOME a
    linha (e só aceita chave que esteja aqui — prova de que o servidor a emitiu); o job
    `repasses-pdfs-orfaos` apaga do storage o que sobrou por mais de 24h (cadastro cancelado).
  */
  {
    nome: "repasses_upload_pendente",
    ddl: `CREATE TABLE IF NOT EXISTS \`repasses_upload_pendente\` (
      \`pdfFileKey\` VARCHAR(255) NOT NULL,
      \`userId\` INT NULL,
      \`createdAt\` BIGINT NOT NULL,
      PRIMARY KEY (\`pdfFileKey\`),
      KEY \`repasses_upload_pendente_created_idx\` (\`createdAt\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  },
  /*
    Regras ESTRUTURADAS do contrato (nov/2026): um documento por contrato, validado por
    `regrasDocumentoSchema` (shared/repassesRegras.ts). JSON e não tabelas filhas: a regra é lida e
    gravada inteira, o seletor de linha já é uma estrutura, e o histórico guarda a foto anterior do
    documento. `revisao` diz se alguém do Trade já conferiu a transcrição contra o PDF.
  */
  {
    nome: "repasses_regras",
    ddl: `CREATE TABLE IF NOT EXISTS \`repasses_regras\` (
      \`contratoId\` INT NOT NULL,
      \`documento\` JSON NOT NULL,
      \`revisao\` ENUM('a_revisar','conferida') NOT NULL DEFAULT 'a_revisar',
      \`conferidaPorId\` INT NULL,
      \`conferidaPorNome\` VARCHAR(255) NULL,
      \`conferidaEm\` BIGINT NULL,
      \`atualizadoPorId\` INT NULL,
      \`atualizadoPorNome\` VARCHAR(255) NULL,
      \`atualizadoEm\` BIGINT NOT NULL,
      PRIMARY KEY (\`contratoId\`),
      KEY \`repasses_regras_revisao_idx\` (\`revisao\`),
      CONSTRAINT \`repasses_regras_contrato_fk\` FOREIGN KEY (\`contratoId\`)
        REFERENCES \`repasses_contratos\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  },
  /*
    Apuração do repasse (nov/2026, passo 2): cada "Apurar" grava uma linha NOVA — a mais recente do
    período é a que vale, e as anteriores ficam como histórico. `dados` guarda tudo o que a memória
    mostra (resultado com os passos, itens, devoluções e a FOTO da regra usada), para a apuração de
    ontem continuar explicável depois que a regra mudar. Período fechado não é reapurado: devolução
    que aparecer depois abate no próximo período aberto.
  */
  {
    nome: "repasses_apuracao",
    ddl: `CREATE TABLE IF NOT EXISTS \`repasses_apuracao\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`contratoId\` INT NOT NULL,
      \`periodoInicio\` DATE NOT NULL,
      \`periodoFim\` DATE NOT NULL,
      \`meta\` DECIMAL(14,2) NOT NULL,
      \`total\` DECIMAL(14,2) NOT NULL,
      \`status\` ENUM('devido','zero','suspenso') NOT NULL,
      \`ambiguos\` INT NOT NULL DEFAULT 0,
      \`dados\` JSON NOT NULL,
      \`apuradoPorId\` INT NULL,
      \`apuradoPorNome\` VARCHAR(255) NULL,
      \`apuradoEm\` BIGINT NOT NULL,
      \`fechadaEm\` BIGINT NULL,
      \`fechadaPorId\` INT NULL,
      \`fechadaPorNome\` VARCHAR(255) NULL,
      PRIMARY KEY (\`id\`),
      KEY \`repasses_apuracao_periodo_idx\` (\`contratoId\`, \`periodoInicio\`, \`apuradoEm\`),
      KEY \`repasses_apuracao_inicio_idx\` (\`periodoInicio\`),
      CONSTRAINT \`repasses_apuracao_contrato_fk\` FOREIGN KEY (\`contratoId\`)
        REFERENCES \`repasses_contratos\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  },
];

/*
  Exclusão em dois tempos (set/2026): quem não é admin PEDE (o contrato sai do painel e os admins
  são avisados); o admin confirma — aí o PDF sai do storage, taxas e filiais são apagadas e fica só
  o registro com o histórico — ou recusa, e o contrato volta.
*/
const COLUNAS = [
  ["exclusaoSolicitadaEm", "BIGINT NULL"],
  ["exclusaoSolicitadaPorId", "INT NULL"],
  ["exclusaoSolicitadaPorNome", "VARCHAR(255) NULL"],
  ["exclusaoMotivo", "TEXT NULL"],
  ["excluidoEm", "BIGINT NULL"],
  ["excluidoPorId", "INT NULL"],
  ["excluidoPorNome", "VARCHAR(255) NULL"],
].map(([coluna, tipo]) => ({ tabela: "repasses_contratos", coluna, ddl: `ADD COLUMN \`${coluna}\` ${tipo}` }));

const INDICES = [
  {
    tabela: "repasses_contratos",
    indice: "repasses_contratos_excluido_idx",
    ddl: "ADD INDEX `repasses_contratos_excluido_idx` (`excluidoEm`)",
  },
  {
    tabela: "repasses_contratos",
    indice: "repasses_contratos_vigencia_fim_idx",
    ddl: "ADD INDEX `repasses_contratos_vigencia_fim_idx` (`vigenciaFim`)",
  },
];

/** Espelha `ACOES_LOG` de shared/repasses.ts — a ordem não importa, o conjunto sim. */
const ACOES_LOG = [
  "criacao",
  "edicao",
  "atualizacao",
  "exclusao_solicitada",
  "exclusao_recusada",
  "exclusao",
  "regras",
  "apuracao",
];

async function existeTabela(conn, tabela) {
  const [rows] = await conn.execute(
    `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [tabela],
  );
  return rows.length > 0;
}

async function existeColuna(conn, tabela, coluna) {
  const [rows] = await conn.execute(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tabela, coluna],
  );
  return rows.length > 0;
}

async function existeIndice(conn, tabela, indice) {
  const [rows] = await conn.execute(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [tabela, indice],
  );
  return rows.length > 0;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL ausente.");
    process.exit(1);
  }
  console.log(`→ Repasses — schema em ${url.replace(/:[^:@]+@/, ":***@")}`);
  const conn = await mysql.createConnection(url);
  try {
    for (const t of TABELAS) {
      const existia = await existeTabela(conn, t.nome);
      await conn.execute(t.ddl);
      console.log(`  ✓ ${t.nome} ${existia ? "(já existia)" : "criada"}`);
    }

    for (const c of COLUNAS) {
      if (await existeColuna(conn, c.tabela, c.coluna)) continue;
      await conn.execute(`ALTER TABLE \`${c.tabela}\` ${c.ddl}`);
      console.log(`  ✓ ${c.tabela}.${c.coluna} criada`);
    }

    for (const i of INDICES) {
      if (await existeIndice(conn, i.tabela, i.indice)) continue;
      await conn.execute(`ALTER TABLE \`${i.tabela}\` ${i.ddl}`);
      console.log(`  ✓ índice ${i.indice} criado`);
    }

    /* Ampliar o ENUM é seguro para o código antigo: ele só grava valores que continuam válidos. */
    const [[col]] = await conn.execute(
      `SELECT COLUMN_TYPE AS tipo FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'repasses_log' AND COLUMN_NAME = 'acao'`,
    );
    const faltando = ACOES_LOG.filter((a) => !String(col.tipo).includes(`'${a}'`));
    if (faltando.length > 0) {
      const lista = ACOES_LOG.map((a) => `'${a}'`).join(",");
      await conn.execute(`ALTER TABLE \`repasses_log\` MODIFY COLUMN \`acao\` ENUM(${lista}) NOT NULL`);
      console.log(`  ✓ repasses_log.acao ampliado (${faltando.join(", ")})`);
    }

    console.log("✓ Repasses — schema em dia.");
  } catch (e) {
    console.error("✗ Falha:", e.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
}

main();
