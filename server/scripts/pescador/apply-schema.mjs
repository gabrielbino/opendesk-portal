/**
 * Schema do Pescador que o DEPLOY aplica sozinho. Idempotente.
 *
 * Uso: node server/scripts/pescador/apply-schema.mjs  (o `deploy/apply-schemas.sh` roda por
 * varredura — os `apply-mc`/`apply-fornecedor`/`apply-triagem-api` desta pasta, mais antigos, já
 * estão em produção e seguem manuais).
 *
 * set/2026 — COMISSÃO como premissa da MC (parâmetro `varComissao` da consulta `pescador_triagem`):
 *   1. `pescador_meta.mcVarComissao` DOUBLE NULL — a comissão que a carga usou (NULL = por produto);
 *   2. `sys_parametros` PESCADOR_MC_VAR_COMISSAO = '' (INSERT IGNORE — não sobrescreve o que o admin
 *      já ajustou). Vazio = cada produto com a comissão da própria tabela; um valor (fração, "0.04")
 *      vale para todos. Editável em Admin → Parâmetros, filtro "pescador".
 *
 * set/2026 — PEDIDOS via API (consulta `pescador_pedidos`/1038, janela móvel de 15 dias úteis):
 *   3. `pescador_pedidos.rede` VARCHAR(32) NOT NULL DEFAULT 'ALFA' + índice (rede, dataPedido) — a
 *      carga regrava os dias por rede; as linhas que já existem nascem como ALFA;
 *   4. `pescador_pedidos_itens.valorAtendidoItem` DOUBLE NULL (atendido × preço líquido) e
 *      `idPolCom` INT NULL;
 *   5. `pescador_pedidos_dia` — controle de quais dias de cada rede já foram carregados.
 *
 * out/2026 — HISTÓRICO via API (consulta `pescador_historico`/1047):
 *   6. `pescador_historico` ganha rede, pedido de origem, política, vencimento do lote, preço bruto e
 *      as políticas da venda e de hoje; a chave da nota passa a ter o estabelecimento;
 *   7. `pescador_historico_dia` — o controle por dia, como o dos Pedidos;
 *   8. `sys_parametros` PESCADOR_HIST_TOLERANCIA = '0.01' (INSERT IGNORE).
 *
 * out/2026 — POLÍTICAS no controle de dias:
 *   9. `pescador_pedidos_dia.politicas` e `pescador_historico_dia.politicas` VARCHAR(255) NULL — a
 *      lista de políticas com que cada dia foi carregado. Dia com outra lista (ou NULL, carregado
 *      antes desta coluna) conta como não carregado: a 1ª carga depois do deploy rebusca a janela
 *      inteira uma vez, e incluir/tirar política deixa de exigir apagar o controle à mão.
 *
 * out/2026 — as 5 tabelas BASE (`tabelas-base.mjs`) vieram do `pescador-seed/apply-schema.mjs`, que
 * saiu com o seed. Rodam primeiro: num banco novo, os ALTERs abaixo precisam das tabelas criadas.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

import { TABELAS_BASE } from "./tabelas-base.mjs";

async function colunaExiste(conn, tabela, coluna) {
  const [rows] = await conn.execute(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tabela, coluna],
  );
  return rows.length > 0;
}

async function indiceExiste(conn, tabela, indice) {
  const [rows] = await conn.execute(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [tabela, indice],
  );
  return rows.length > 0;
}

/** ADD COLUMN só se ainda não existir. */
async function garantirColuna(conn, tabela, coluna, ddl) {
  if (await colunaExiste(conn, tabela, coluna)) {
    console.log(`  • ${tabela}.${coluna} já existe`);
    return;
  }
  await conn.execute(`ALTER TABLE \`${tabela}\` ADD COLUMN ${ddl}`);
  console.log(`  ✓ ${tabela}.${coluna} adicionada`);
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL não definida no .env. Aborte.");
    process.exit(1);
  }
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    console.log("→ Pescador: tabelas base");
    for (const ddl of TABELAS_BASE) {
      await conn.execute(ddl);
      console.log(`  ✓ ${ddl.match(/CREATE TABLE IF NOT EXISTS `([^`]+)`/)?.[1] ?? "tabela"} garantida`);
    }

    console.log("→ Pescador: comissão como premissa da MC");
    if (await colunaExiste(conn, "pescador_meta", "mcVarComissao")) {
      console.log("  • pescador_meta.mcVarComissao já existe");
    } else {
      await conn.execute(
        "ALTER TABLE `pescador_meta` ADD COLUMN `mcVarComissao` DOUBLE NULL DEFAULT NULL AFTER `mcVarContratos`",
      );
      console.log("  ✓ pescador_meta.mcVarComissao adicionada");
    }

    const [res] = await conn.execute(
      `INSERT IGNORE INTO \`sys_parametros\` (chave, valor, tipo, modulo, descricao, updatedBy)
       VALUES ('PESCADOR_MC_VAR_COMISSAO', '', 'string', 'pescador',
               'MC · Comissão (fração; 0.04 = 4%). Vazio = a comissão de cada produto, da tabela do vendedor', 'seed')`,
    );
    console.log(`  ${res.affectedRows ? "✓ inserido" : "• já existe"}: PESCADOR_MC_VAR_COMISSAO`);

    console.log("→ Pescador: pedidos via API");
    await garantirColuna(
      conn,
      "pescador_pedidos",
      "rede",
      "`rede` VARCHAR(32) NOT NULL DEFAULT 'ALFA' AFTER `id`",
    );
    if (await indiceExiste(conn, "pescador_pedidos", "pescador_pedidos_rede_data_idx")) {
      console.log("  • índice pescador_pedidos_rede_data_idx já existe");
    } else {
      await conn.execute(
        "CREATE INDEX `pescador_pedidos_rede_data_idx` ON `pescador_pedidos` (`rede`, `dataPedido`)",
      );
      console.log("  ✓ índice pescador_pedidos_rede_data_idx criado");
    }
    await garantirColuna(
      conn,
      "pescador_pedidos_itens",
      "valorAtendidoItem",
      "`valorAtendidoItem` DOUBLE NULL DEFAULT NULL AFTER `valorTotalItemPedido`",
    );
    await garantirColuna(
      conn,
      "pescador_pedidos_itens",
      "idPolCom",
      "`idPolCom` INT NULL DEFAULT NULL AFTER `politica`",
    );
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS \`pescador_pedidos_dia\` (
        \`id\` INT AUTO_INCREMENT PRIMARY KEY,
        \`rede\` VARCHAR(32) NOT NULL,
        \`dia\` DATE NOT NULL,
        \`pedidos\` INT NOT NULL DEFAULT 0,
        \`itens\` INT NOT NULL DEFAULT 0,
        \`carregadoEm\` TIMESTAMP NOT NULL,
        UNIQUE KEY \`pescador_pedidos_dia_unique\` (\`rede\`, \`dia\`)
      )
    `);
    console.log("  ✓ pescador_pedidos_dia garantida");

    console.log("→ Pescador: histórico via API (consulta 1047)");
    const colunasHistorico = [
      ["rede", "`rede` VARCHAR(32) NOT NULL DEFAULT 'ALFA' AFTER `id`"],
      ["cnpjCliente", "`cnpjCliente` VARCHAR(14) NULL DEFAULT NULL AFTER `pedidoVenda`"],
      ["codigoPedidoCliente", "`codigoPedidoCliente` VARCHAR(64) NULL DEFAULT NULL AFTER `cnpjCliente`"],
      ["politica", "`politica` VARCHAR(96) NULL DEFAULT NULL AFTER `fabricante`"],
      ["idPolCom", "`idPolCom` INT NULL DEFAULT NULL AFTER `politica`"],
      ["loteVencimento", "`loteVencimento` DATE NULL DEFAULT NULL AFTER `codLote`"],
      ["precoBruto", "`precoBruto` DOUBLE NULL DEFAULT NULL AFTER `qtdFaturada`"],
      ["precoPoliticaVenda", "`precoPoliticaVenda` DOUBLE NULL DEFAULT NULL AFTER `valorTotalItem`"],
      ["descontoPoliticaPerc", "`descontoPoliticaPerc` DOUBLE NULL DEFAULT NULL AFTER `precoPoliticaVenda`"],
      ["precoPoliticaHoje", "`precoPoliticaHoje` DOUBLE NULL DEFAULT NULL AFTER `descontoPoliticaPerc`"],
    ];
    for (const [coluna, ddl] of colunasHistorico) await garantirColuna(conn, "pescador_historico", coluna, ddl);

    /* Chave da nota com o ESTABELECIMENTO: duas notas de mesmo número em estabelecimentos diferentes
       colidiriam. A nova é mais frouxa que a antiga, então criá-la nunca falha por duplicidade. */
    if (await indiceExiste(conn, "pescador_historico", "pescador_historico_nota_unique")) {
      console.log("  • chave pescador_historico_nota_unique já existe");
    } else {
      await conn.execute(
        "CREATE UNIQUE INDEX `pescador_historico_nota_unique` ON `pescador_historico` (`estabelecimento`, `numeroNota`, `serieNota`, `seqItem`)",
      );
      console.log("  ✓ chave pescador_historico_nota_unique criada");
    }
    if (await indiceExiste(conn, "pescador_historico", "pescador_historico_unique")) {
      await conn.execute("DROP INDEX `pescador_historico_unique` ON `pescador_historico`");
      console.log("  ✓ chave antiga pescador_historico_unique (sem estabelecimento) removida");
    }
    if (await indiceExiste(conn, "pescador_historico", "pescador_historico_rede_data_idx")) {
      console.log("  • índice pescador_historico_rede_data_idx já existe");
    } else {
      await conn.execute(
        "CREATE INDEX `pescador_historico_rede_data_idx` ON `pescador_historico` (`rede`, `dataEmissao`)",
      );
      console.log("  ✓ índice pescador_historico_rede_data_idx criado");
    }
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS \`pescador_historico_dia\` (
        \`id\` INT AUTO_INCREMENT PRIMARY KEY,
        \`rede\` VARCHAR(32) NOT NULL,
        \`dia\` DATE NOT NULL,
        \`itens\` INT NOT NULL DEFAULT 0,
        \`carregadoEm\` TIMESTAMP NOT NULL,
        UNIQUE KEY \`pescador_historico_dia_unique\` (\`rede\`, \`dia\`)
      )
    `);
    console.log("  ✓ pescador_historico_dia garantida");

    /* INSERT IGNORE: não sobrescreve o que já foi ajustado no painel ou em Admin → Parâmetros. */
    const [tol] = await conn.execute(
      `INSERT IGNORE INTO \`sys_parametros\` (chave, valor, tipo, modulo, descricao, updatedBy)
       VALUES ('PESCADOR_HIST_TOLERANCIA', '0.01', 'number', 'pescador',
               'Histórico · Diferença em R$ por unidade a partir da qual a venda conta como fora da política (acima deste valor)', 'seed')`,
    );
    console.log(`  ${tol.affectedRows ? "✓ inserido" : "• já existe"}: PESCADOR_HIST_TOLERANCIA`);

    /* Out/2026: em PRODUÇÃO a Triagem passou a falhar em toda carga com "Out of range value for
       column 'markup'" depois que a política 88371 entrou (markup de até ~25 mil, ex.: seringa com
       18.395%). O schema e o dev dizem DOUBLE; a coluna de produção nasceu com outro tipo (DECIMAL
       curto) num caminho antigo. Alinha ao schema toda coluna numérica com tipo divergente —
       idempotente: com o tipo já certo, não faz nada. */
    console.log("→ Pescador: colunas numéricas da Triagem em DOUBLE (como no schema)");
    const colunasDouble = [
      "custoCom", "custoGer", "precoTabela", "precoPromocional", "descontoPerc", "precoUnitario",
      "margem", "precoPraticado", "markup", "valorUltimaCompraIpi", "mc", "percMc", "giroEstoque",
      "giroMes", "vlrCustoMedio", "percIcms", "percPis", "percCofins", "percComissao", "percFrete",
      "percInvestEmp", "percAssociativismo", "percPerdasVencidos", "percContratos", "percRepasse",
    ];
    const [tipos] = await conn.execute(
      `SELECT COLUMN_NAME, COLUMN_TYPE, DATA_TYPE FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pescador_triagem'`,
    );
    const tipoDe = new Map(tipos.map((t) => [t.COLUMN_NAME, t]));
    for (const coluna of colunasDouble) {
      const t = tipoDe.get(coluna);
      if (!t) continue;
      /* O tipo COMPLETO, não só o `DATA_TYPE`: um `double(8,2)` tem DATA_TYPE "double" e mesmo assim
         estoura — foi o que passou pela 1ª versão desta checagem em produção (22/10). */
      if (String(t.COLUMN_TYPE).toLowerCase() === "double") {
        console.log(`  • pescador_triagem.${coluna} já é DOUBLE`);
        continue;
      }
      await conn.execute(`ALTER TABLE \`pescador_triagem\` MODIFY COLUMN \`${coluna}\` DOUBLE NULL DEFAULT NULL`);
      console.log(`  ✓ pescador_triagem.${coluna}: ${t.COLUMN_TYPE} → DOUBLE`);
    }

    console.log("→ Pescador: políticas no controle de dias");
    for (const tabela of ["pescador_pedidos_dia", "pescador_historico_dia"]) {
      await garantirColuna(conn, tabela, "politicas", "`politicas` VARCHAR(255) NULL DEFAULT NULL AFTER `carregadoEm`");
    }
    /* Out/2026 — uma política por vez: a meta registra de qual política é a Triagem gravada. */
    await garantirColuna(conn, "pescador_meta", "idPolCom", "`idPolCom` VARCHAR(255) NULL DEFAULT NULL AFTER `mcVarAssociativismo`");

    console.log("\n✓ Schema do Pescador aplicado.");
  } catch (err) {
    console.error("\n✗ Falha:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
