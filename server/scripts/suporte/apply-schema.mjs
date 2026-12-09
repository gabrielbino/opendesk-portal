/**
 * Marcos de atendimento em `suporte_chamados` — base dos INDICADORES do Suporte (set/2026).
 *
 * Uso:
 *   node server/scripts/suporte/apply-schema.mjs            # cria colunas + índices
 *   node server/scripts/suporte/apply-schema.mjs --backfill # e reconstrói o histórico
 *
 * Idempotente: as colunas/índices só entram se faltarem, e o backfill só preenche linha com marco
 * NULL (rodar duas vezes não reescreve nada).
 *
 * Por que estas colunas: `updatedAt` muda a cada edição, então não existia como medir tempo de
 * atendimento. `firstResponseAt` = 1ª saída de "Novos"; `resolvedAt` = entrada em status resolvido.
 * Daqui pra frente quem estampa é `updateTicket` (regra pura `marcosDaTransicao`); para o passado,
 * o `--backfill` reconstrói a partir de `suporte_atividades`, que já registra toda troca de status
 * com `oldValue`/`newValue`/`createdAt`.
 *
 * NOTA: SQL puro (drizzle-kit dessincronizado — ver CLAUDE.md). Espelho em drizzle/schema.ts só p/ tipagem.
 */

import "dotenv/config";
import mysql from "mysql2/promise";

const COLUNAS = [
  {
    tabela: "suporte_chamados",
    coluna: "firstResponseAt",
    ddl: "ADD COLUMN `firstResponseAt` BIGINT NULL",
  },
  { tabela: "suporte_chamados", coluna: "resolvedAt", ddl: "ADD COLUMN `resolvedAt` BIGINT NULL" },
  /*
    Imagem dentro do comentário (set/2026): o anexo passa a poder pertencer a um comentário.
    NULL mantém o comportamento antigo — anexo do chamado, na lista da direita —, então os anexos
    que já existem continuam exatamente onde estão.
  */
  {
    tabela: "suporte_anexos",
    coluna: "commentId",
    ddl: "ADD COLUMN `commentId` INT NULL",
  },
];

const INDICES = [
  {
    tabela: "suporte_chamados",
    indice: "suporte_chamados_created_idx",
    ddl: "ADD INDEX `suporte_chamados_created_idx` (`createdAt`)",
  },
  {
    tabela: "suporte_chamados",
    indice: "suporte_chamados_resolved_idx",
    ddl: "ADD INDEX `suporte_chamados_resolved_idx` (`resolvedAt`)",
  },
  {
    tabela: "suporte_chamados",
    indice: "suporte_chamados_assigned_idx",
    ddl: "ADD INDEX `suporte_chamados_assigned_idx` (`assignedToId`, `status`)",
  },
  {
    tabela: "suporte_anexos",
    indice: "suporte_anexos_comment_idx",
    ddl: "ADD INDEX `suporte_anexos_comment_idx` (`commentId`)",
  },
];

/*
  Tipos do histórico de atividades. `category_change` (nov/2026) registra a correção de
  categoria feita pelo admin. ⚠️ O MODIFY reescreve a definição da coluna, e valor que saísse do
  enum transformaria as linhas que o usam em string vazia — por isso `garantirTiposAtividade` parte
  dos valores que o BANCO já tem e só ACRESCENTA, no fim, os desta lista que faltarem.
*/
const TIPOS_ATIVIDADE = [
  "status_change",
  "priority_change",
  "assignment",
  "comment",
  "created",
  "sector_change",
  "category_change",
];

const RESOLVIDOS = ["Resolvido / Aguardando Validação", "Concluído"];

/** Acrescenta ao enum de `suporte_atividades.type` os tipos que faltarem. Idempotente. */
async function garantirTiposAtividade(conn) {
  const [[col]] = await conn.execute(
    `SELECT COLUMN_TYPE AS tipo FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'suporte_atividades' AND COLUMN_NAME = 'type'`,
  );
  if (!col) {
    console.log("  • suporte_atividades.type não existe — nada a fazer");
    return;
  }
  const atuais = [...String(col.tipo).matchAll(/'([^']*)'/g)].map((m) => m[1]);
  const faltam = TIPOS_ATIVIDADE.filter((t) => !atuais.includes(t));
  if (faltam.length === 0) {
    console.log("  • suporte_atividades.type já tem todos os tipos");
    return;
  }
  /* Preserva qualquer valor que exista no banco e não esteja na lista do código — o MODIFY nunca
     tira valor, só acrescenta. */
  const todos = [...atuais, ...faltam];
  const lista = todos.map((t) => conn.escape(t)).join(", ");
  await conn.execute(`ALTER TABLE \`suporte_atividades\` MODIFY COLUMN \`type\` ENUM(${lista}) NOT NULL`);
  console.log(`  ✓ suporte_atividades.type ganhou: ${faltam.join(", ")}`);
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

/**
 * Reconstrói os marcos do passado a partir de `suporte_atividades`.
 *
 * - `firstResponseAt` ← a atividade `status_change` MAIS ANTIGA que saiu de "Novos";
 * - `resolvedAt` ← a atividade `status_change` MAIS RECENTE que entrou em status resolvido, e só
 *   se o chamado está resolvido HOJE (chamado reaberto não deve carregar marco antigo — é a mesma
 *   regra do `marcosDaTransicao`).
 *
 * Chamado sem atividade nenhuma (criado e resolvido antes do log de atividades, ou importado) cai
 * no fallback `updatedAt`, que é o melhor que existe — e fica registrado aqui que é aproximação.
 */
async function backfill(conn) {
  console.log("\n→ Backfill dos marcos a partir de suporte_atividades…");

  const [r1] = await conn.execute(
    `UPDATE \`suporte_chamados\` c
        JOIN (
          SELECT a.ticketId, MIN(a.createdAt) AS quando
            FROM \`suporte_atividades\` a
           WHERE a.type = 'status_change' AND a.oldValue = 'Novos'
           GROUP BY a.ticketId
        ) p ON p.ticketId = c.id
       SET c.firstResponseAt = p.quando
     WHERE c.firstResponseAt IS NULL`,
  );
  console.log(`  ✓ firstResponseAt: ${r1.affectedRows} chamado(s)`);

  const marcadores = RESOLVIDOS.map(() => "?").join(", ");
  const [r2] = await conn.execute(
    `UPDATE \`suporte_chamados\` c
        JOIN (
          SELECT a.ticketId, MAX(a.createdAt) AS quando
            FROM \`suporte_atividades\` a
           WHERE a.type = 'status_change' AND a.newValue IN (${marcadores})
           GROUP BY a.ticketId
        ) p ON p.ticketId = c.id
       SET c.resolvedAt = p.quando
     WHERE c.resolvedAt IS NULL AND c.status IN (${marcadores})`,
    [...RESOLVIDOS, ...RESOLVIDOS],
  );
  console.log(`  ✓ resolvedAt (via atividades): ${r2.affectedRows} chamado(s)`);

  const [r3] = await conn.execute(
    `UPDATE \`suporte_chamados\` c
        SET c.resolvedAt = c.updatedAt
      WHERE c.resolvedAt IS NULL AND c.status IN (${marcadores})`,
    RESOLVIDOS,
  );
  console.log(`  ~ resolvedAt (fallback updatedAt, aproximado): ${r3.affectedRows} chamado(s)`);

  const [[cob]] = await conn.execute(
    `SELECT COUNT(*) AS total,
            SUM(firstResponseAt IS NOT NULL) AS comPrimeira,
            SUM(resolvedAt IS NOT NULL) AS comResolucao,
            SUM(status IN (${marcadores})) AS resolvidos
       FROM \`suporte_chamados\``,
    RESOLVIDOS,
  );
  console.log(
    `\n  Cobertura: ${cob.total} chamados · 1ª resposta em ${cob.comPrimeira} · ` +
      `resolução em ${cob.comResolucao} de ${cob.resolvidos} resolvidos`,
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
      `→ Aplicando schema de Suporte em ${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")}…\n`,
    );

    for (const c of COLUNAS) {
      if (await existeColuna(conn, c.tabela, c.coluna)) {
        console.log(`  • ${c.tabela}.${c.coluna} já existe`);
      } else {
        await conn.execute(`ALTER TABLE \`${c.tabela}\` ${c.ddl}`);
        console.log(`  ✓ ${c.tabela}.${c.coluna} adicionada`);
      }
    }

    console.log("\n→ Tipos do histórico de atividades…");
    await garantirTiposAtividade(conn);

    console.log("\n→ Índices (idempotentes)…");
    for (const i of INDICES) {
      if (await existeIndice(conn, i.tabela, i.indice)) {
        console.log(`  • ${i.indice} já existe`);
      } else {
        await conn.execute(`ALTER TABLE \`${i.tabela}\` ${i.ddl}`);
        console.log(`  ✓ ${i.indice} criado`);
      }
    }

    if (process.argv.includes("--backfill")) {
      await backfill(conn);
    } else {
      console.log("\n  (sem --backfill: os chamados antigos ficam sem marco e fora dos tempos)");
    }

    console.log("\n✓ Schema de Suporte aplicado com sucesso.");
  } catch (err) {
    console.error("\n✗ Falha ao aplicar schema:", err.message);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

main();
