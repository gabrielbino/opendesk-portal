/**
 * Cria as tabelas do submódulo **Precificador** (Gestão de Negócios) — prefixo `precificador_`.
 *
 * Uso:
 *   node server/scripts/precificador/apply-schema.mjs
 *
 * Idempotente (`CREATE TABLE IF NOT EXISTS` + migrações de coluna checadas no information_schema),
 * pode rodar múltiplas vezes. Rode primeiro no banco de DEV; em produção, só depois de validado.
 *
 * ─── Modelo ────────────────────────────────────────────────────────────────────────────────────
 * Uma precificação (cabeçalho) tem N contas correntes, 1 conjunto de parâmetros e N itens. As três
 * filhas apontam para o cabeçalho com FK **ON DELETE CASCADE** — assim a retenção de 60 dias é um
 * único DELETE no pai (ver `server/scheduledPrecificadorRetencao.ts` e `dataLimiteRetencao` em
 * shared/precificador.ts).
 *
 * O registro nasce como `rascunho` no clique em "Começar" (já com usuário + data/hora) e a UF fica
 * travada a partir daí — por isso quase todo campo do cabeçalho é NULL-ável: ele é preenchido etapa
 * por etapa pelo wizard.
 *
 * ─── Nomes ─────────────────────────────────────────────────────────────────────────────────────
 * O esboço do analista usa snake_case do ERP (`id_precificacao`, `cd_solicitante`, …); o banco do
 * portal é 100% camelCase. O de/para 1:1 está documentado em `shared/precificador.ts` e na coluna
 * `origem` de `ITEM_COLUNAS`.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const STATEMENTS = [
  /* ─── precificador_precificacao (cabeçalho) ───
     `dtPrecificacao` é DATETIME (o esboço pedia Date, mas a regra é registrar data **e hora** do
     início). Alvo exclusivo: `rgTributaria` XOR `cdCliente` (um dos dois fica NULL) — a exclusão é
     garantida no router/regra pura, não por CHECK, para manter o SQL portável. */
  `CREATE TABLE IF NOT EXISTS \`precificador_precificacao\` (
    \`idPrecificacao\` INT NOT NULL AUTO_INCREMENT,
    \`dtPrecificacao\` DATETIME NOT NULL,
    \`ufOrigem\` VARCHAR(2) NOT NULL,
    \`tipo\` VARCHAR(16) NULL,
    \`etapa\` VARCHAR(16) NULL,
    \`cdSolicitante\` INT NULL,
    \`cdCliente\` INT NULL,
    \`rgTributaria\` INT NULL,
    \`idUsuario\` INT NOT NULL,
    \`status\` VARCHAR(16) NOT NULL DEFAULT 'rascunho',
    \`criadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`atualizadoEm\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`idPrecificacao\`),
    KEY \`prec_dt_idx\` (\`dtPrecificacao\`),
    KEY \`prec_usuario_idx\` (\`idUsuario\`),
    KEY \`prec_uf_status_idx\` (\`ufOrigem\`, \`status\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── precificador_conta_corrente ───
     PK composta (idPrecificacao, cdContaCorrente) = o banco garante que a MESMA conta corrente não
     se repete na mesma precificação. Verba é valor OU percentual: a coluna não usada fica NULL. */
  `CREATE TABLE IF NOT EXISTS \`precificador_conta_corrente\` (
    \`idPrecificacao\` INT NOT NULL,
    \`cdContaCorrente\` INT NOT NULL,
    \`pcVerba\` DECIMAL(14,2) NULL,
    \`vlVerba\` DECIMAL(14,2) NULL,
    PRIMARY KEY (\`idPrecificacao\`, \`cdContaCorrente\`),
    CONSTRAINT \`precificador_cc_prec_fk\` FOREIGN KEY (\`idPrecificacao\`)
      REFERENCES \`precificador_precificacao\` (\`idPrecificacao\`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── precificador_parametros (1:1 com o cabeçalho) ───
     Todos informados pelo operador. `pcFrete` já chega sugerido (4%) na UI, mas é editável.
     Investimento é valor OU percentual (coluna não usada fica NULL). */
  `CREATE TABLE IF NOT EXISTS \`precificador_parametros\` (
    \`idPrecificacao\` INT NOT NULL,
    \`pcComissao\` DECIMAL(6,2) NULL,
    \`pcFrete\` DECIMAL(6,2) NULL,
    \`vlInvestimento\` DECIMAL(14,2) NULL,
    \`pcInvestimento\` DECIMAL(6,2) NULL,
    PRIMARY KEY (\`idPrecificacao\`),
    CONSTRAINT \`precificador_param_prec_fk\` FOREIGN KEY (\`idPrecificacao\`)
      REFERENCES \`precificador_precificacao\` (\`idPrecificacao\`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  /* ─── precificador_item ───
     PK composta (idPrecificacao, cdProduto): vários produtos por precificação, sem repetir o mesmo.
     (O esboço listava só idPrecificacao como PK — seria impossível guardar mais de um item.)
     Editáveis pelo operador: vlVenda, mcProduto, mkProduto, vlVerba, pcVerba.
     Vindos da consulta: qtEstoque, vlCusto, pcIcms, vlIcms, vlSt, vlCustoSt.
     Campo novo aqui = também em `ITEM_COLUNAS` (shared/precificador.ts) + espelho no drizzle. */
  `CREATE TABLE IF NOT EXISTS \`precificador_item\` (
    \`idPrecificacao\` INT NOT NULL,
    \`cdProduto\` INT NOT NULL,
    \`vlVenda\` DECIMAL(14,2) NULL,
    \`mcProduto\` DECIMAL(6,2) NULL,
    \`mkProduto\` DECIMAL(6,2) NULL,
    \`vlVerba\` DECIMAL(14,2) NULL,
    \`pcVerba\` DECIMAL(6,2) NULL,
    \`qtEstoque\` DECIMAL(14,2) NULL,
    \`vlCusto\` DECIMAL(14,2) NULL,
    \`pcIcms\` DECIMAL(6,2) NULL,
    \`vlIcms\` DECIMAL(14,2) NULL,
    \`vlSt\` DECIMAL(14,2) NULL,
    \`vlComSt\` DECIMAL(14,2) NULL,
    PRIMARY KEY (\`idPrecificacao\`, \`cdProduto\`),
    CONSTRAINT \`precificador_item_prec_fk\` FOREIGN KEY (\`idPrecificacao\`)
      REFERENCES \`precificador_precificacao\` (\`idPrecificacao\`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

/**
 * Migrações idempotentes de coluna (tabela, coluna, DDL) — para bancos criados antes destas colunas.
 * Enquanto o módulo está em construção, campo novo entra AQUI (e não editando o CREATE acima), para
 * que quem já rodou o script antes também receba a coluna.
 */
const COLUNAS = [
  /* Duas aplicações no mesmo painel: 'precificacao' | 'cotacao' (escolhido na 1ª etapa). */
  { tabela: "precificador_precificacao", coluna: "tipo", ddl: "ADD COLUMN `tipo` VARCHAR(16) NULL AFTER `ufOrigem`" },
  /* Etapa em que o operador está — fonte de verdade do progresso (há etapas opcionais). */
  { tabela: "precificador_precificacao", coluna: "etapa", ddl: "ADD COLUMN `etapa` VARCHAR(16) NULL AFTER `tipo`" },
  /* "Outras despesas" — parâmetro `extra` da consulta de cálculo, ao lado de comissão e frete. */
  { tabela: "precificador_parametros", coluna: "pcExtra", ddl: "ADD COLUMN `pcExtra` DECIMAL(6,2) NULL AFTER `pcComissao`" },
  /* PIS/COFINS do produto (vem da consulta de cálculo, como o ICMS). */
  { tabela: "precificador_item", coluna: "pcPisCofins", ddl: "ADD COLUMN `pcPisCofins` DECIMAL(6,2) NULL AFTER `pcIcms`" },
  /* Curva ABC de venda (60 dias), da consulta 1030 — texto "A"/"B"/"C"; NULL = sem venda. */
  { tabela: "precificador_item", coluna: "curva", ddl: "ADD COLUMN `curva` VARCHAR(3) NULL AFTER `pcVerba`" },
  /* Parâmetros POR ITEM: NULL = herda o do registro. Editáveis na modal do item (set/2026). */
  { tabela: "precificador_item", coluna: "pcComissao", ddl: "ADD COLUMN `pcComissao` DECIMAL(6,2) NULL AFTER `curva`" },
  { tabela: "precificador_item", coluna: "pcExtra", ddl: "ADD COLUMN `pcExtra` DECIMAL(6,2) NULL AFTER `pcComissao`" },
  { tabela: "precificador_item", coluna: "pcFrete", ddl: "ADD COLUMN `pcFrete` DECIMAL(6,2) NULL AFTER `pcExtra`" },
  /* Redução da base do ICMS (%) — descritiva: a redução já vem embutida em `pcIcms`. */
  { tabela: "precificador_item", coluna: "pcRedIcms", ddl: "ADD COLUMN `pcRedIcms` DECIMAL(6,2) NULL AFTER `pcIcms`" },
  /* Desconto sobre o preço atual do ERP (set/2026): guardamos a BASE (`prcVendaAtual`) e o
     DERIVADO (`pcDesconto`) — só o derivado não bastaria, porque reabrir um rascunho e mexer no
     preço precisa da base para refazer a conta. */
  { tabela: "precificador_item", coluna: "prcVendaAtual", ddl: "ADD COLUMN `prcVendaAtual` DECIMAL(14,2) NULL AFTER `cdProduto`" },
  { tabela: "precificador_item", coluna: "pcDesconto", ddl: "ADD COLUMN `pcDesconto` DECIMAL(6,2) NULL AFTER `prcVendaAtual`" },
  /* Classificação do produto vinda do catálogo (1027): "MEDICAMENTOS" / "NÃO MEDICAMENTO". */
  { tabela: "precificador_item", coluna: "tipoProduto", ddl: "ADD COLUMN `tipoProduto` VARCHAR(40) NULL AFTER `cdProduto`" },
  /* EAN e fornecedor: identificação do produto na grade e na planilha (set/2026). */
  { tabela: "precificador_item", coluna: "codigoBarra", ddl: "ADD COLUMN `codigoBarra` VARCHAR(20) NULL AFTER `tipoProduto`" },
  { tabela: "precificador_item", coluna: "fornecedor", ddl: "ADD COLUMN `fornecedor` VARCHAR(150) NULL AFTER `codigoBarra`" },
  /* Classificação tributária: o alerta fiscal precisa dela para explicar a pendência em rascunho
     reaberto, quando o catálogo não é mais consultado. */
  { tabela: "precificador_item", coluna: "codClaTri", ddl: "ADD COLUMN `codClaTri` VARCHAR(10) NULL AFTER `fornecedor`" },
  /* NCM e CEST: identificação fiscal do cadastro, exportadas na planilha dos itens. */
  { tabela: "precificador_item", coluna: "ncm", ddl: "ADD COLUMN `ncm` VARCHAR(15) NULL AFTER `codClaTri`" },
  { tabela: "precificador_item", coluna: "cest", ddl: "ADD COLUMN `cest` VARCHAR(15) NULL AFTER `ncm`" },
  /* ─── RS: substituição tributária e a taxa extra sobre o ST (set/2026) ────────────────────────
     `txst_extra` é o 4º parâmetro, com override por item como os outros três. Os demais são os
     insumos que a consulta 1032 devolve: ficam no ITEM porque o ST **depende do preço** e é refeito
     a cada edição — sem eles, o rascunho reaberto não teria como recalcular. Nulos em SC. */
  { tabela: "precificador_parametros", coluna: "pcTxStExtra", ddl: "ADD COLUMN `pcTxStExtra` DECIMAL(6,2) NULL AFTER `pcFrete`" },
  { tabela: "precificador_item", coluna: "pcTxStExtra", ddl: "ADD COLUMN `pcTxStExtra` DECIMAL(6,2) NULL AFTER `pcFrete`" },
  { tabela: "precificador_item", coluna: "pcIcmsNominal", ddl: "ADD COLUMN `pcIcmsNominal` DECIMAL(6,2) NULL AFTER `pcRedIcms`" },
  { tabela: "precificador_item", coluna: "pcDiferimento", ddl: "ADD COLUMN `pcDiferimento` DECIMAL(8,4) NULL AFTER `pcIcmsNominal`" },
  { tabela: "precificador_item", coluna: "vlPmpf", ddl: "ADD COLUMN `vlPmpf` DECIMAL(14,4) NULL AFTER `vlSt`" },
  { tabela: "precificador_item", coluna: "pcMva", ddl: "ADD COLUMN `pcMva` DECIMAL(8,4) NULL AFTER `vlPmpf`" },
  { tabela: "precificador_item", coluna: "pcRecBaseIcmsSt", ddl: "ADD COLUMN `pcRecBaseIcmsSt` DECIMAL(8,4) NULL AFTER `pcMva`" },
  { tabela: "precificador_item", coluna: "pcDebIcms", ddl: "ADD COLUMN `pcDebIcms` DECIMAL(6,2) NULL AFTER `pcRecBaseIcmsSt`" },
  /* ─── Custo informado pelo operador (out/2026) ────────────────────────────────────────────────
     `vlCusto` passa a ser o custo EFETIVO (o da consulta ou o simulado); este guarda o da consulta,
     para o restaurar e para a planilha dizerem de onde o número saiu. Sem preenchimento retroativo
     de propósito: NULL = rascunho anterior, lido como "custo não informado". */
  { tabela: "precificador_item", coluna: "vlCustoConsulta", ddl: "ADD COLUMN `vlCustoConsulta` DECIMAL(14,2) NULL AFTER `vlCusto`" },
];

/**
 * Renomeações idempotentes de coluna: só agem se a ORIGEM existir e o DESTINO ainda não.
 *
 * ⚠️ Separadas do `COLUNAS` de propósito — lá a ausência da coluna significa "criar", e aplicar essa
 * regra a uma renomeação criaria a coluna nova **vazia ao lado da antiga**, deixando o banco com as
 * duas e o dado na errada. Aqui a decisão olha os dois lados antes de mexer.
 */
const RENOMEAR = [
  /* `vl_comst` da 1032 é **preço + ST**, não custo: a chave passou a dizer o que o dado é. Os
     registros antigos têm a coluna sempre NULL (nunca houve fonte para ela), então a renomeação não
     move dado nenhum — move o nome antes que ele ganhe conteúdo e vire ambiguidade permanente. */
  {
    tabela: "precificador_item",
    de: "vlCustoSt",
    para: "vlComSt",
    ddl: "CHANGE COLUMN `vlCustoSt` `vlComSt` DECIMAL(14,2) NULL",
  },
];

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL não definida no .env. Aborte.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log(
      `→ Aplicando schema do Precificador em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );
    for (let i = 0; i < STATEMENTS.length; i++) {
      const sql = STATEMENTS[i];
      const match = sql.match(/CREATE TABLE IF NOT EXISTS `([^`]+)`/);
      const tableName = match ? match[1] : `statement #${i + 1}`;
      await conn.execute(sql);
      console.log(`  ✓ ${tableName}`);
    }

    if (RENOMEAR.length > 0) {
      console.log("\n→ Renomeações de coluna (idempotentes)…");
      for (const r of RENOMEAR) {
        const [cols] = await conn.execute(
          `SELECT COLUMN_NAME FROM information_schema.COLUMNS
           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME IN (?, ?)`,
          [r.tabela, r.de, r.para],
        );
        const nomes = cols.map((c) => c.COLUMN_NAME);
        if (nomes.includes(r.para)) {
          console.log(`  • ${r.tabela}.${r.para} já renomeada`);
        } else if (nomes.includes(r.de)) {
          await conn.execute(`ALTER TABLE \`${r.tabela}\` ${r.ddl}`);
          console.log(`  ✓ ${r.tabela}.${r.de} → ${r.para}`);
        } else {
          console.log(`  • ${r.tabela}.${r.de} não existe (nada a renomear)`);
        }
      }
    }

    if (COLUNAS.length > 0) {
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
    }

    console.log("\n✓ Schema do Precificador aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
