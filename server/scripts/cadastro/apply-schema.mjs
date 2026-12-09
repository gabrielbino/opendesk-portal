/**
 * Schema da VERIFICAÇÃO DE CADASTRO por código de e-mail. Idempotente.
 *
 * Uso: node server/scripts/cadastro/apply-schema.mjs
 *
 * Cria `sys_cadastro_pendente`, onde o cadastro espera entre "preenchi o formulário" e "digitei o
 * código". A UNIQUE no e-mail é parte da regra, não otimização: é ela que faz uma tentativa nova
 * SUBSTITUIR a anterior em vez de empilhar pendências para o mesmo endereço.
 *
 * Sem este script o portal sobe, mas o cadastro novo falha ao gravar a pendência — ou seja,
 * ninguém consegue se cadastrar. Rode junto com o deploy.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const DDL = `
CREATE TABLE IF NOT EXISTS \`sys_cadastro_pendente\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`email\` VARCHAR(320) NOT NULL,
  \`name\` VARCHAR(255) NOT NULL,
  \`passwordHash\` VARCHAR(255) NOT NULL,
  \`departmentId\` INT NULL,
  \`codigoHash\` VARCHAR(64) NOT NULL,
  \`expiraEm\` BIGINT NOT NULL,
  \`tentativas\` INT NOT NULL DEFAULT 0,
  \`ultimoEnvioEm\` BIGINT NOT NULL,
  \`enviosNaJanela\` INT NOT NULL DEFAULT 1,
  \`janelaEnvioEm\` BIGINT NOT NULL,
  \`criadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`sys_cadastro_pendente_email_unique\` (\`email\`),
  KEY \`sys_cadastro_pendente_expira_idx\` (\`expiraEm\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

/**
 * Aposenta a APROVAÇÃO POR ADMIN (set/2026), agora que o código por e-mail prova o vínculo.
 *
 * **A ordem aqui é a regra, não arrumação.** Enquanto a coluna existia, `pending` e `rejected`
 * eram o que impedia aquelas contas de entrar. Largando a coluna sem mais nada, todas elas
 * passariam a logar **sozinhas** — inclusive quem um admin recusou de propósito. Por isso
 * desabilitamos primeiro e só então removemos.
 *
 * `enabled = 0` é a tradução correta da intenção: é o mesmo gesto do desligamento, reconhecido em
 * todo o portal (`USUARIO_ATIVO`), e reversível pela tela de Usuários se alguém foi barrado por
 * engano.
 *
 * Idempotente: sem a coluna, não faz nada.
 */
async function aposentarAprovacao(conn) {
  const [col] = await conn.execute(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_usuarios' AND COLUMN_NAME = 'approvalStatus'`,
  );
  if (Number(col[0]?.n) === 0) {
    console.log("  • aprovação por admin já aposentada");
    return;
  }

  const [r] = await conn.execute(
    "UPDATE `sys_usuarios` SET `enabled` = 0 WHERE `approvalStatus` <> 'approved' AND `enabled` = 1",
  );
  console.log(
    r.affectedRows > 0
      ? `  ✓ ${r.affectedRows} conta(s) não aprovada(s) desabilitada(s) antes de largar a coluna`
      : "  • nenhuma conta não aprovada estava habilitada",
  );

  await conn.query("ALTER TABLE `sys_usuarios` DROP COLUMN `approvalStatus`");
  console.log("  ✓ coluna approvalStatus removida");
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL não definida no .env. Aborte.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log(
      `→ Aplicando schema de Cadastro em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );

    const [antes] = await conn.execute(
      `SELECT COUNT(*) AS n FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sys_cadastro_pendente'`,
    );
    await conn.query(DDL);
    console.log(
      Number(antes[0]?.n) > 0
        ? "  • sys_cadastro_pendente já existia"
        : "  ✓ sys_cadastro_pendente criada",
    );

    await aposentarAprovacao(conn);

    const [[total]] = await conn.execute(
      "SELECT COUNT(*) AS pendentes FROM `sys_cadastro_pendente`",
    );
    console.log(`\n  Cadastros aguardando verificação: ${total.pendentes}`);
    console.log("\n✓ Schema de Cadastro aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
