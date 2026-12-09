/**
 * Conversores para expressões SQL cruas (`sql\`…\``) — a BORDA entre o driver e o domínio.
 *
 * ## O problema
 *
 * `db.select({ x: sql<number>\`SUM(qtd)\` })` é uma **asserção de tipo**, não um cast: o TS acredita
 * e o driver devolve o que quiser. Medido no mysql2 (set/2026):
 *
 * | Forma SQL                                          | Driver devolve |
 * |----------------------------------------------------|----------------|
 * | `COUNT(*)`, `COUNT(DISTINCT …)`                    | `number`       |
 * | `MAX`/`MIN` de `int`/`bigint`, `YEARWEEK`          | `number`       |
 * | `SUM` de `double`                                  | `number`       |
 * | `CONCAT`                                           | `string`       |
 * | **`SUM` de `int`/`decimal`, `SUM(CASE …)`**        | **`string`**   |
 * | **`AVG`, `ROUND(AVG(…), n)`**                      | **`string`**   |
 * | **`MAX`/`MIN` de `timestamp`/`date`**              | **`Date`**     |
 *
 * As três últimas linhas são a armadilha: `SUM(int)` volta `"262"` (NEWDECIMAL) e `MAX(caiuEm)`
 * volta um `Date`. Foi o bug da aba "Por Semana" das Avaliações (set/2026), onde `YEARWEEK`
 * declarado `string` chegava número e o cliente estourava em `.localeCompare`.
 *
 * ## A solução
 *
 * Use `.mapWith(...)` com um destes conversores — ele **tipa e converte**, então o tipo declarado
 * passa a ser verdade:
 *
 * ```ts
 * db.select({
 *   total:  somaSql(sql`COALESCE(SUM(${t.qtd}), 0)`),   // number, 0 quando não há linhas
 *   media:  numeroSql(sql`ROUND(AVG(${t.nota}), 2)`),   // number | null
 *   ultima: dataSql(sql`MAX(${t.criadoEm})`),           // Date | null
 *   chave:  textoSql(sql`YEARWEEK(${t.criadoEm}, 1)`),  // string
 * })
 * ```
 *
 * ⚠️ `server/permissions-granular.test.ts` tem uma trava que quebra se alguém voltar a escrever
 * `sql<number>`/`sql<string>` numa forma agregada sem passar por aqui.
 */
import { sql, type AnyColumn, type SQL } from "drizzle-orm";
import { type Janela } from "@shared/suporteIndicadores";

/** `SUM`/`AVG` vêm como string; sem linhas vem `NULL`, que precisa continuar nulo (≠ zero). */
function paraNumeroOuNulo(v: unknown): number | null {
  if (v == null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isNaN(n) ? null : n;
}

/**
 * Agregação numérica **nulável**: `AVG`, `MAX`, `SUM` onde "nenhuma linha" é diferente de zero.
 * Preserva o `NULL` do SQL — não invente 0, senão "sem avaliações" fica com nota média 0.
 */
export function numeroSql(expr: SQL): SQL<number | null> {
  return expr.mapWith(paraNumeroOuNulo) as SQL<number | null>;
}

/**
 * Agregação numérica onde **ausência é zero**: contagens e somas (`COUNT`, `SUM` com `COALESCE`).
 * Use só quando 0 for a resposta correta para "não há linhas".
 */
export function somaSql(expr: SQL): SQL<number> {
  return expr.mapWith((v: unknown) => paraNumeroOuNulo(v) ?? 0) as SQL<number>;
}

/** Expressão de texto (`CONCAT`, `DATE_FORMAT`) ou chave numérica que o domínio trata como string. */
export function textoSql(expr: SQL): SQL<string> {
  return expr.mapWith((v: unknown) => (v == null ? "" : String(v))) as SQL<string>;
}

/** Idem, preservando o `NULL` do SQL. */
export function textoSqlNulavel(expr: SQL): SQL<string | null> {
  return expr.mapWith((v: unknown) => (v == null ? null : String(v))) as SQL<string | null>;
}

/**
 * `MAX`/`MIN` de coluna de data. O driver já devolve `Date` para `timestamp`/`date`, mas colunas
 * `bigint` de epoch-ms voltam número — os dois chegam aqui como `Date`.
 */
export function dataSql(expr: SQL): SQL<Date | null> {
  return expr.mapWith((v: unknown) => {
    if (v == null) return null;
    if (v instanceof Date) return v;
    const d = new Date(typeof v === "number" ? v : String(v));
    return Number.isNaN(d.getTime()) ? null : d;
  }) as SQL<Date | null>;
}

/**
 * Recorte de uma coluna de data (epoch-ms) por uma **janela** `{de, ate}`.
 *
 * Mora aqui, e não em cada módulo, porque a conta é a mesma e o erro de escrevê-la à mão é sempre
 * o mesmo: ⚠️ **esquecer o limite SUPERIOR.** Enquanto a janela terminava sempre "agora", só o
 * `>= de` parecia suficiente — e parecia mesmo. Desde que o operador pode pedir um intervalo
 * FECHADO do passado ("01/08 a 31/08"), a versão de um lado só devolve tudo que veio depois do fim
 * do intervalo, com a tela afirmando que está filtrada.
 *
 * Sem `de` = desde sempre até `ate` ("todo o histórico"), que é o caso legítimo de limite único.
 *
 * Aceita também uma EXPRESSÃO em epoch-ms, para coluna `timestamp` (ex.:
 * `sql\`UNIX_TIMESTAMP(col) * 1000\``, que não depende do fuso da sessão).
 */
export function naJanela(coluna: AnyColumn | SQL, janela: Janela): SQL {
  return janela.de == null
    ? sql`${coluna} <= ${janela.ate}`
    : sql`${coluna} >= ${janela.de} AND ${coluna} <= ${janela.ate}`;
}
