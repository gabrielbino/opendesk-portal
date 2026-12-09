/**
 * Cria a tabela de HISTÓRICO do painel "Pedidos por Layout" (Indicadores) — prefixo `indicadores_`.
 *
 * Uso:
 *   node server/scripts/indicadores/apply-schema.mjs
 *
 * Idempotente (`CREATE TABLE IF NOT EXISTS`), pode rodar múltiplas vezes.
 *
 * Contexto: o painel é pass-through AO VIVO (a API é "do dia", sem parâmetro de data). Para habilitar
 * comparação vs. período anterior + sparkline, gravamos FOTOS periódicas (a cada 30 min, janela
 * 08:00–22:00 SP) do agregado por (estado, layout). O histórico é DAQUI PRA FRENTE (não retroativo).
 * Cada foto guarda o acumulado do dia até `hhmm`; a leitura "mesmo horário do dia" compara maçã com
 * maçã (hoje até agora × dias anteriores até o mesmo horário). Ver docs/indicadores-handoff.md.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const STATEMENTS = [
  /* ─── indicadores_pedido_layout_hist ───
     Uma linha por (dia, hhmm, estado, layout). Guardamos só SC e RS (Unificado = soma na leitura).
     `hhmm` = slot de 30 min (ex.: '08:00','08:30'…'22:00'). Chave natural (dia, hhmm, estado, layout)
     → o snapshot faz UPSERT (re-disparo no mesmo slot só atualiza os valores). Valores acumulados do
     dia (monótonos). */
  `CREATE TABLE IF NOT EXISTS \`indicadores_pedido_layout_hist\` (
    \`id\` INT NOT NULL AUTO_INCREMENT,
    \`dia\` VARCHAR(10) NOT NULL,
    \`hhmm\` VARCHAR(5) NOT NULL,
    \`estado\` VARCHAR(8) NOT NULL,
    \`layout\` VARCHAR(120) NOT NULL,
    \`qtdPedidos\` INT NOT NULL DEFAULT 0,
    \`valorPedido\` DOUBLE NOT NULL DEFAULT 0,
    \`qtdCortados\` INT NOT NULL DEFAULT 0,
    \`valorCortados\` DOUBLE NOT NULL DEFAULT 0,
    \`qtdTotal\` INT NOT NULL DEFAULT 0,
    \`capturadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`ipl_hist_dia_hhmm_estado_layout_unique\` (\`dia\`, \`hhmm\`, \`estado\`, \`layout\`),
    KEY \`ipl_hist_dia_idx\` (\`dia\`),
    KEY \`ipl_hist_estado_layout_idx\` (\`estado\`, \`layout\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── indicadores_alerta_cfv_config (singleton) ───
     Config do alerta de "layout sem pedidos" (overlay em tela + WhatsApp). Antes só existia no
     espelho drizzle (sem DDL versionado); agora criado aqui. `destinatarioIds` = usuários do portal
     que veem o overlay; `destinoIds` = destinos WhatsApp (monarq_destino) que recebem por WhatsApp;
     `waAlertaEm`/`waUltimoAlertaEm` = estado do disparo server-side (re-alerta agregado). */
  `CREATE TABLE IF NOT EXISTS \`indicadores_alerta_cfv_config\` (
    \`id\` INT NOT NULL AUTO_INCREMENT,
    \`layouts\` JSON NOT NULL,
    \`regioes\` JSON NOT NULL,
    \`gapMinutos\` INT NOT NULL DEFAULT 30,
    \`horaInicio\` INT NOT NULL DEFAULT 8,
    \`horaFim\` INT NOT NULL DEFAULT 18,
    \`diasSemana\` JSON NOT NULL,
    \`destinatarioIds\` JSON NOT NULL,
    \`destinoIds\` JSON NULL,
    \`waRealertaMin\` INT NOT NULL DEFAULT 60,
    \`waAlertaEm\` TIMESTAMP NULL DEFAULT NULL,
    \`waUltimoAlertaEm\` TIMESTAMP NULL DEFAULT NULL,
    \`ativo\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`criadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`atualizadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── indicadores_layout_aviso ───
     Avisos por WhatsApp dos Layouts Integração (consulta 1051): quais layouts vigiar (`layoutChaves`
     = nome|pasta, a chave do card), a partir de quantos minutos de ATRASO avisar, se repete enquanto
     o atraso durar (e de quanto em quanto tempo) e quem recebe (`destinoIds` = monarq_destino). */
  `CREATE TABLE IF NOT EXISTS \`indicadores_layout_aviso\` (
    \`id\` INT NOT NULL AUTO_INCREMENT,
    \`nome\` VARCHAR(80) NOT NULL,
    \`ativo\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`layoutChaves\` JSON NOT NULL,
    \`limiteMin\` INT NOT NULL DEFAULT 30,
    \`recorrente\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`repetirMin\` INT NOT NULL DEFAULT 60,
    \`destinoIds\` JSON NOT NULL,
    \`criadoPorId\` INT NULL,
    \`createdAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updatedAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── indicadores_layout_aviso_envio ───
     Cada ATRASO já avisado: um atraso = (aviso, layout, próximo acionamento que não aconteceu). A UNIQUE
     é parte da REGRA — é o que impede o aviso "não recorrente" de mandar de novo, mesmo com duas
     verificações se cruzando. Quando o layout executa, o próximo muda e nasce outro atraso (e outra
     linha). `ultimoEnvioEm`/`envios` servem ao recorrente. Linhas velhas são podadas pelo próprio job. */
  `CREATE TABLE IF NOT EXISTS \`indicadores_layout_aviso_envio\` (
    \`id\` INT NOT NULL AUTO_INCREMENT,
    \`avisoId\` INT NOT NULL,
    \`layoutChave\` VARCHAR(400) NOT NULL,
    \`proximaEm\` BIGINT NOT NULL,
    \`primeiroEnvioEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`ultimoEnvioEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`envios\` INT NOT NULL DEFAULT 1,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`ila_envio_atraso_unique\` (\`avisoId\`, \`layoutChave\`(255), \`proximaEm\`),
    KEY \`ila_envio_ultimo_idx\` (\`ultimoEnvioEm\`),
    CONSTRAINT \`ila_envio_aviso_fk\` FOREIGN KEY (\`avisoId\`)
      REFERENCES \`indicadores_layout_aviso\` (\`id\`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── indicadores_layout_visto ───
     A última exportação que o PORTAL viu de cada layout (chave = nome + pasta, a do card). Quando o
     operador zera a data no ERP para reenviar a lista, a consulta 1051 perde a informação — e é daqui
     que o card tira o atraso (ver `aplicarUltimaVista` em shared/layoutsIntegracao.ts). Uma linha por
     layout, regravada só quando a data muda. */
  `CREATE TABLE IF NOT EXISTS \`indicadores_layout_visto\` (
    \`chave\` VARCHAR(400) NOT NULL,
    \`ultimaEm\` BIGINT NOT NULL,
    \`intervaloMin\` INT NULL,
    \`atualizadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`chave\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── indicadores_ftp_exclusao ───
     Cada arquivo APAGADO pelo FTP do IIS (linha `DELE … 250` do log), enviado pelo coletor da VM.
     É o registro de auditoria da "confirmação de recebimento" dos Layouts Integração: quem (usuário
     FTP), onde (pasta como o FTP mostra, relativa ao usuário) e quando (UTC). A UNIQUE descarta o
     reenvio de um lote (o coletor só avança a posição depois do portal aceitar). Retenção podada
     pelo próprio endpoint. */
  `CREATE TABLE IF NOT EXISTS \`indicadores_ftp_exclusao\` (
    \`id\` BIGINT NOT NULL AUTO_INCREMENT,
    \`ocorridoEm\` TIMESTAMP NOT NULL,
    \`usuario\` VARCHAR(120) NOT NULL,
    \`pasta\` VARCHAR(400) NOT NULL,
    \`arquivo\` VARCHAR(255) NOT NULL,
    \`recebidoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`ife_unica\` (\`ocorridoEm\`, \`usuario\`, \`pasta\`(200), \`arquivo\`(150)),
    KEY \`ife_usuario_pasta_idx\` (\`usuario\`, \`pasta\`(200), \`ocorridoEm\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── indicadores_layout_recebimento ───
     Quais cards têm a confirmação de recebimento ligada, e de onde vem a confirmação: lista de
     {usuario, pasta} do FTP (a pasta do FTP NÃO é a da consulta 1051 — medido: ALFA-SC aponta para
     ...\\pre\\Bkp e o cliente apaga em /catarinense/opendesk/pre). Uma linha por card. */
  `CREATE TABLE IF NOT EXISTS \`indicadores_layout_recebimento\` (
    \`id\` INT NOT NULL AUTO_INCREMENT,
    \`layoutChave\` VARCHAR(400) NOT NULL,
    \`origens\` JSON NOT NULL,
    \`ativo\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`criadoPorId\` INT NULL,
    \`createdAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updatedAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`ilr_layout_unique\` (\`layoutChave\`(255))
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── indicadores_layout_recebimento_envio ───
     Aviso de "recebido pelo cliente" já mandado no WhatsApp: UMA linha por (card, dia de Brasília).
     A UNIQUE é a regra do "uma única vez" — o portal grava ANTES de enfileirar, e a segunda
     verificação do mesmo dia não insere nada e não manda nada. */
  `CREATE TABLE IF NOT EXISTS \`indicadores_layout_recebimento_envio\` (
    \`id\` INT NOT NULL AUTO_INCREMENT,
    \`layoutChave\` VARCHAR(400) NOT NULL,
    \`dia\` VARCHAR(10) NOT NULL,
    \`recebidoEm\` TIMESTAMP NOT NULL,
    \`enviadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`ilre_card_dia_unique\` (\`layoutChave\`(255), \`dia\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── indicadores_pedido_aviso ───
     AVISOS DE RECEBIMENTO de pedidos (Pedidos por Layout, nov/2026): cada aviso escolhe os layouts
     que cobre, o silêncio que fecha o lote e quem recebe (ids de monarq_destino). Um layout fica em UM
     aviso só (conferido ao salvar). Ver shared/avisoRecebimento.ts. ≠ indicadores_layout_recebimento,
     que é a confirmação por FTP dos Layouts Integração. */
  `CREATE TABLE IF NOT EXISTS \`indicadores_pedido_aviso\` (
    \`id\` INT NOT NULL AUTO_INCREMENT,
    \`nome\` VARCHAR(120) NOT NULL,
    \`ativo\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`silencioMin\` INT NOT NULL DEFAULT 3,
    \`layouts\` JSON NOT NULL,
    \`destinoIds\` JSON NOT NULL,
    \`createdAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updatedAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── indicadores_pedido_resumo ───
     RESUMO DO DIA do painel (nov/2026): uma imagem com TODOS os layouts do dia, na hora e nos dias
     marcados, independente dos avisos de recebimento. Singleton (id = 1); sem linha = desligado.
     `ultimoDia` garante uma vez por dia (gravado ANTES de enfileirar). */
  `CREATE TABLE IF NOT EXISTS \`indicadores_pedido_resumo\` (
    \`id\` INT NOT NULL,
    \`ativo\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`hora\` INT NOT NULL DEFAULT 20,
    \`dias\` JSON NOT NULL,
    \`destinoIds\` JSON NOT NULL,
    \`ultimoDia\` VARCHAR(10) NULL DEFAULT NULL,
    \`updatedAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── indicadores_pedido_aviso_lote ───
     Estado por LAYOUT do aviso de recebimento: o último total do dia lido em cada ESTADO (base das
     chegadas) e o lote aberto, com quanto chegou em cada estado (a imagem mostra "+N neste envio").
     Uma linha por layout. */
  `CREATE TABLE IF NOT EXISTS \`indicadores_pedido_aviso_lote\` (
    \`layout\` VARCHAR(120) NOT NULL,
    \`vistoDia\` VARCHAR(10) NULL DEFAULT NULL,
    \`vistoQtdSC\` INT NOT NULL DEFAULT 0,
    \`vistoQtdRS\` INT NOT NULL DEFAULT 0,
    \`loteQtd\` INT NOT NULL DEFAULT 0,
    \`loteQtdSC\` INT NOT NULL DEFAULT 0,
    \`loteQtdRS\` INT NOT NULL DEFAULT 0,
    \`loteInicioEm\` TIMESTAMP NULL DEFAULT NULL,
    \`loteUltimoEm\` TIMESTAMP NULL DEFAULT NULL,
    \`updatedAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`layout\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

/* Migrações idempotentes de coluna (tabela, coluna, DDL) — para bancos já criados antes destas colunas. */
const COLUNAS = [
  /* Intervalo memorizado: o "zerar" do ERP apaga o intervalo, não a data (27/11/2026). */
  { tabela: "indicadores_layout_visto", coluna: "intervaloMin", ddl: "ADD COLUMN `intervaloMin` INT NULL" },
  { tabela: "indicadores_pedido_layout_hist", coluna: "qtdTotal", ddl: "ADD COLUMN `qtdTotal` INT NOT NULL DEFAULT 0" },
  { tabela: "indicadores_alerta_cfv_config", coluna: "destinoIds", ddl: "ADD COLUMN `destinoIds` JSON NULL" },
  { tabela: "indicadores_alerta_cfv_config", coluna: "waRealertaMin", ddl: "ADD COLUMN `waRealertaMin` INT NOT NULL DEFAULT 60" },
  { tabela: "indicadores_alerta_cfv_config", coluna: "waAlertaEm", ddl: "ADD COLUMN `waAlertaEm` TIMESTAMP NULL DEFAULT NULL" },
  { tabela: "indicadores_alerta_cfv_config", coluna: "waUltimoAlertaEm", ddl: "ADD COLUMN `waUltimoAlertaEm` TIMESTAMP NULL DEFAULT NULL" },
  /* Aviso no WhatsApp quando o card vira "recebido" (com a imagem do card). */
  { tabela: "indicadores_layout_recebimento", coluna: "avisarWhatsApp", ddl: "ADD COLUMN `avisarWhatsApp` BOOLEAN NOT NULL DEFAULT FALSE" },
  { tabela: "indicadores_layout_recebimento", coluna: "destinoIds", ddl: "ADD COLUMN `destinoIds` JSON NULL" },
  /* Dias da semana em que o aviso de recebimento manda mensagem (nov/2026). NULL = todos os dias,
     que é o comportamento dos avisos criados antes da coluna. */
  { tabela: "indicadores_pedido_aviso", coluna: "dias", ddl: "ADD COLUMN `dias` JSON NULL" },
  { tabela: "indicadores_layout_aviso", coluna: "dias", ddl: "ADD COLUMN `dias` JSON NULL" },
  { tabela: "indicadores_layout_recebimento", coluna: "dias", ddl: "ADD COLUMN `dias` JSON NULL" },
  /* Valores DESTE ENVIO no aviso de recebimento (nov/2026): os valores do dia por estado na última
     leitura (`vistoValores`) e no início do lote aberto (`loteBase`). O valor do envio é a diferença
     entre o fechamento e a base. NULL = sem leitura de valor ainda (vale zero). */
  { tabela: "indicadores_pedido_aviso_lote", coluna: "vistoValores", ddl: "ADD COLUMN `vistoValores` JSON NULL" },
  { tabela: "indicadores_pedido_aviso_lote", coluna: "loteBase", ddl: "ADD COLUMN `loteBase` JSON NULL" },
];

/* Colunas que SAÍRAM (idempotente: só derruba se existir). O resumo do dia nasceu por aviso e virou
   um só, do painel, no mesmo dia (nov/2026). */
const COLUNAS_REMOVIDAS = [
  { tabela: "indicadores_pedido_aviso", coluna: "resumoAtivo" },
  { tabela: "indicadores_pedido_aviso", coluna: "resumoHora" },
  { tabela: "indicadores_pedido_aviso", coluna: "resumoDias" },
  { tabela: "indicadores_pedido_aviso", coluna: "resumoUltimoDia" },
];

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL não definida no .env. Aborte.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log(
      `→ Aplicando schema de Indicadores em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );
    for (let i = 0; i < STATEMENTS.length; i++) {
      const sql = STATEMENTS[i];
      const match = sql.match(/CREATE TABLE IF NOT EXISTS `([^`]+)`/);
      const tableName = match ? match[1] : `statement #${i + 1}`;
      await conn.execute(sql);
      console.log(`  ✓ ${tableName}`);
    }

    console.log("\n→ Migrações de coluna (idempotentes)…");
    for (const c of COLUNAS) {
      const [rows] = await conn.execute(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [c.tabela, c.coluna],
      );
      if (rows.length === 0) {
        await conn.execute(`ALTER TABLE \`${c.tabela}\` ${c.ddl}`);
        console.log(`  ✓ ${c.tabela}.${c.coluna} adicionada`);
      } else {
        console.log(`  • ${c.tabela}.${c.coluna} já existe`);
      }
    }

    for (const c of COLUNAS_REMOVIDAS) {
      const [rows] = await conn.execute(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [c.tabela, c.coluna],
      );
      if (rows.length > 0) {
        await conn.execute(`ALTER TABLE \`${c.tabela}\` DROP COLUMN \`${c.coluna}\``);
        console.log(`  ✓ ${c.tabela}.${c.coluna} removida`);
      }
    }

    console.log("\n✓ Schema de Indicadores aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
