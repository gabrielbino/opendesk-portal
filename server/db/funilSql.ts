import { or, sql, type SQL } from "drizzle-orm";
import type { AnyMySqlColumn } from "drizzle-orm/mysql-core";

/**
 * Valores marcados num funil de coluna → condição SQL. Serve às tabelas que paginam no SERVIDOR
 * e por isso resolvem o filtro por coluna na consulta (hoje, a Triagem do Pescador).
 *
 * Semântica: OU entre os valores marcados.
 * - `vazio` (a sentinela do "(vazio)") vira `IS NULL OR = ''` — NULL não casa com `IN`;
 * - `extras` são opções que não são valor da coluna (ex.: "Com movimento" na coluna Acomp.) e
 *   entram no MESMO OU — marcar "Caiu" e "Com movimento" traz os dois.
 *
 * ⚠️ O modo de falhar aqui é SILENCIOSO: se a sentinela se perdesse, sobraria lista vazia, e
 * vazio significa "não filtre" — marcar "(vazio)" mostraria TODOS os produtos, com a tela
 * respondendo normalmente. Trava em `server/pescadorTriagem.test.ts`.
 */
export function funilSql(
  coluna: AnyMySqlColumn,
  valores: readonly string[] | undefined,
  vazio: string,
  extras: Record<string, SQL> = {},
): SQL | undefined {
  if (!valores?.length) return undefined;
  const partes: SQL[] = [];
  const comuns = valores.filter((v) => v !== vazio && !(v in extras));
  if (comuns.length) {
    partes.push(sql`${coluna} IN (${sql.join(comuns.map((v) => sql`${v}`), sql`, `)})`);
  }
  if (valores.includes(vazio)) partes.push(sql`(${coluna} IS NULL OR ${coluna} = '')`);
  for (const [chave, cond] of Object.entries(extras)) {
    if (valores.includes(chave)) partes.push(cond);
  }
  if (partes.length === 0) return undefined;
  return partes.length === 1 ? partes[0] : or(...partes);
}
