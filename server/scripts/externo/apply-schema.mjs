/**
 * Schema do PORTAL DO CLIENTE (contas de clientes, fora de `sys_usuarios`). Idempotente.
 *
 * Uso: node server/scripts/externo/apply-schema.mjs
 *
 * Cria as seis tabelas `externo_*`: a conta da pessoa, o acesso dela a um cliente pagador, as
 * lojas que esse pagador paga (espelho do ERP), a pendência do código do primeiro acesso, o
 * medidor das campanhas de divulgação (nov/2026) e o token do "esqueci a senha". Acrescenta `externo_conta.origem` (campanha que trouxe a conta, nov/2026)
 * em banco que já tinha a tabela. Semeia também o parâmetro `PORTAL_CLIENTE_WHATSAPP` (vazio, INSERT IGNORE —
 * não sobrescreve o que o admin preencheu). O desenho está em docs/portal-externo.md.
 *
 * ⚠️ nov/2026: o acesso passou a ser pelo CLIENTE PAGADOR, e a `externo_vinculo` mudou de natureza
 * (de "loja provada pelo próprio e-mail" para "espelho das lojas do pagador"). Encontrada no
 * formato antigo, ela é DESCARTADA e recriada: os vínculos antigos eram por loja, provados pelo
 * e-mail da loja, e no modelo novo não valem — quem os tinha refaz o primeiro acesso pelo pagador.
 * As contas (e as senhas) ficam.
 *
 * Sem este script o portal interno segue funcionando, mas todo o portal do cliente falha ao ler as
 * tabelas. Entra no deploy sozinho pela varredura de `deploy/apply-schemas.sh`.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const TABELAS = [
  {
    nome: "externo_conta",
    ddl: `
CREATE TABLE IF NOT EXISTS \`externo_conta\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`email\` VARCHAR(320) NOT NULL,
  \`nome\` VARCHAR(255) NOT NULL,
  \`passwordHash\` VARCHAR(255) NOT NULL,
  \`ativo\` TINYINT(1) NOT NULL DEFAULT 1,
  \`versaoSessao\` INT NOT NULL DEFAULT 0,
  \`criadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`ultimoAcessoEm\` TIMESTAMP NULL,
  \`desabilitadoEm\` TIMESTAMP NULL,
  \`desabilitadoPorId\` INT NULL,
  \`origem\` VARCHAR(20) NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`externo_conta_email_unique\` (\`email\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    /* FK com cascata: excluir a conta leva os acessos. A conta em si não é excluída pela tela —
       ela é DESABILITADA —, mas um acesso órfão não teria dono. */
    nome: "externo_pagador",
    ddl: `
CREATE TABLE IF NOT EXISTS \`externo_pagador\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`contaId\` INT NOT NULL,
  \`codPagador\` INT NOT NULL,
  \`cnpj\` VARCHAR(14) NOT NULL,
  \`razaoSocial\` VARCHAR(255) NOT NULL DEFAULT '',
  \`fantasia\` VARCHAR(255) NOT NULL DEFAULT '',
  \`emailCadastro\` VARCHAR(320) NOT NULL,
  \`situacao\` ENUM('ativo','suspenso') NOT NULL DEFAULT 'ativo',
  \`motivoSuspensao\` VARCHAR(20) NULL,
  \`vinculadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`verificadoEm\` BIGINT NOT NULL,
  \`suspensoEm\` BIGINT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`externo_pagador_conta_pagador_unique\` (\`contaId\`, \`codPagador\`),
  CONSTRAINT \`externo_pagador_conta_fk\` FOREIGN KEY (\`contaId\`)
    REFERENCES \`externo_conta\` (\`id\`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    /* Espelho das lojas do pagador. Cascata pelos DOIS lados: some a conta ou o acesso ao
       pagador, somem as lojas que só existiam por causa dele. */
    nome: "externo_vinculo",
    ddl: `
CREATE TABLE IF NOT EXISTS \`externo_vinculo\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`contaId\` INT NOT NULL,
  \`pagadorId\` INT NOT NULL,
  \`cnpj\` VARCHAR(14) NOT NULL,
  \`codCliente\` INT NULL,
  \`razaoSocial\` VARCHAR(255) NOT NULL DEFAULT '',
  \`fantasia\` VARCHAR(255) NOT NULL DEFAULT '',
  \`vinculadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`externo_vinculo_conta_cnpj_unique\` (\`contaId\`, \`cnpj\`),
  KEY \`externo_vinculo_cnpj_idx\` (\`cnpj\`),
  KEY \`externo_vinculo_pagador_idx\` (\`pagadorId\`),
  CONSTRAINT \`externo_vinculo_conta_fk\` FOREIGN KEY (\`contaId\`)
    REFERENCES \`externo_conta\` (\`id\`) ON DELETE CASCADE,
  CONSTRAINT \`externo_vinculo_pagador_fk\` FOREIGN KEY (\`pagadorId\`)
    REFERENCES \`externo_pagador\` (\`id\`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    /* UNIQUE no CNPJ, e não no e-mail: o teto de envio protege a caixa daquele cliente contra
       rajada, qualquer que seja o e-mail digitado. Pedir de novo SUBSTITUI a pendência. */
    nome: "externo_pendencia",
    ddl: `
CREATE TABLE IF NOT EXISTS \`externo_pendencia\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`cnpj\` VARCHAR(14) NOT NULL,
  \`email\` VARCHAR(320) NOT NULL,
  \`codCliente\` INT NULL,
  \`razaoSocial\` VARCHAR(255) NOT NULL DEFAULT '',
  \`fantasia\` VARCHAR(255) NOT NULL DEFAULT '',
  \`codigoHash\` VARCHAR(64) NOT NULL,
  \`expiraEm\` BIGINT NOT NULL,
  \`tentativas\` INT NOT NULL DEFAULT 0,
  \`verificadaEm\` BIGINT NULL,
  \`ultimoEnvioEm\` BIGINT NOT NULL,
  \`enviosNaJanela\` INT NOT NULL DEFAULT 1,
  \`janelaEnvioEm\` BIGINT NOT NULL,
  \`criadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`externo_pendencia_cnpj_unique\` (\`cnpj\`),
  KEY \`externo_pendencia_expira_idx\` (\`expiraEm\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    /* Medidor das campanhas (nov/2026): um aparelho por etapa do funil. Sem FK — não aponta para
       conta nenhuma, e não guarda CNPJ, e-mail nem IP. */
    nome: "externo_campanha_evento",
    ddl: `
CREATE TABLE IF NOT EXISTS \`externo_campanha_evento\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`origem\` VARCHAR(20) NOT NULL,
  \`etapa\` ENUM('leitura','pedido_codigo') NOT NULL,
  \`visitante\` VARCHAR(32) NOT NULL,
  \`criadoEm\` BIGINT NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`externo_campanha_evento_unico\` (\`origem\`, \`etapa\`, \`visitante\`),
  KEY \`externo_campanha_evento_data_idx\` (\`origem\`, \`etapa\`, \`criadoEm\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    nome: "externo_senha_token",
    ddl: `
CREATE TABLE IF NOT EXISTS \`externo_senha_token\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`contaId\` INT NOT NULL,
  \`tokenHash\` VARCHAR(64) NOT NULL,
  \`expiraEm\` BIGINT NOT NULL,
  \`usadoEm\` BIGINT NULL,
  \`ultimoEnvioEm\` BIGINT NOT NULL,
  \`enviosNaJanela\` INT NOT NULL DEFAULT 1,
  \`janelaEnvioEm\` BIGINT NOT NULL,
  \`criadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`externo_senha_token_conta_unique\` (\`contaId\`),
  KEY \`externo_senha_token_expira_idx\` (\`expiraEm\`),
  CONSTRAINT \`externo_senha_token_conta_fk\` FOREIGN KEY (\`contaId\`)
    REFERENCES \`externo_conta\` (\`id\`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
];

async function existe(conn, tabela) {
  const [r] = await conn.execute(
    `SELECT COUNT(*) AS n FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [tabela],
  );
  return Number(r[0]?.n) > 0;
}

async function temColuna(conn, tabela, coluna) {
  const [r] = await conn.execute(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tabela, coluna],
  );
  return Number(r[0]?.n) > 0;
}

/**
 * A `externo_vinculo` do modelo antigo (por loja) tem `emailCadastro` e não tem `pagadorId`.
 * Encontrada assim, sai inteira — ver o cabeçalho. Idempotente: no formato novo não faz nada.
 */
async function descartarVinculosPorLoja(conn) {
  if (!(await existe(conn, "externo_vinculo"))) return;
  if (await temColuna(conn, "externo_vinculo", "pagadorId")) return;
  const [[{ n }]] = await conn.execute("SELECT COUNT(*) AS n FROM `externo_vinculo`");
  await conn.query("DROP TABLE `externo_vinculo`");
  console.log(
    `  ✓ externo_vinculo no formato antigo (por loja) descartada — ${Number(n)} vínculo(s); quem os tinha refaz o primeiro acesso pelo cliente pagador`,
  );
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL não definida no .env. Aborte.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log(
      `→ Aplicando schema do Portal do Cliente em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );

    await descartarVinculosPorLoja(conn);

    /* Na ordem da lista: a conta antes das tabelas que apontam para ela. */
    for (const { nome, ddl } of TABELAS) {
      const antes = await existe(conn, nome);
      await conn.query(ddl);
      console.log(antes ? `  • ${nome} já existia` : `  ✓ ${nome} criada`);
    }

    /* Origem da conta (campanha de divulgação, nov/2026) — a tabela já existia sem a coluna. */
    if (!(await temColuna(conn, "externo_conta", "origem"))) {
      await conn.query("ALTER TABLE `externo_conta` ADD COLUMN `origem` VARCHAR(20) NULL AFTER `desabilitadoPorId`");
      console.log("  ✓ externo_conta.origem criada");
    } else {
      console.log("  • externo_conta.origem já existia");
    }

    /* Número do WhatsApp de atendimento — nasce vazio (sem link) e o admin preenche na tela. */
    const [res] = await conn.execute(
      `INSERT IGNORE INTO \`sys_parametros\` (chave, valor, tipo, modulo, descricao, updatedBy)
       VALUES ('PORTAL_CLIENTE_WHATSAPP', '', 'string', 'portal_cliente',
               'WhatsApp de atendimento do Portal do Cliente, com DDD (ex.: (48) 99999-1234). Vazio = sem link, a tela mostra "Fale com seu representante"', 'seed')`,
    );
    console.log(`  ${res.affectedRows ? "✓ inserido" : "• já existe"}: PORTAL_CLIENTE_WHATSAPP`);

    const [[total]] = await conn.execute(
      "SELECT COUNT(*) AS contas, SUM(`ativo` = 1) AS ativas FROM `externo_conta`",
    );
    console.log(`\n  Contas de cliente: ${total.contas} (${Number(total.ativas ?? 0)} ativas)`);
    console.log("\n✓ Schema do Portal do Cliente aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
