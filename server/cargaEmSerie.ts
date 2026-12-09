/**
 * Peças comuns das CARGAS do ERP para o banco do portal (Pescador, Credores Parceiros…).
 *
 * Subiram do `pescadorPedidosSync.ts` no 3º consumidor (nov/2026): as cargas do Pescador e as notas
 * dos Credores Parceiros (RJ) precisam da mesma garantia — duas cargas da mesma chave nunca se
 * cruzam, senão o "apaga o período e regrava" de uma intercala com o da outra.
 */

/* Fila por chave: a próxima carga espera a anterior terminar (com sucesso ou não). */
const filas = new Map<string, Promise<unknown>>();
export function emSerie<T>(chave: string, tarefa: () => Promise<T>): Promise<T> {
  const anterior = filas.get(chave) ?? Promise.resolve();
  const atual = anterior.catch(() => undefined).then(tarefa);
  filas.set(chave, atual);
  return atual;
}

/**
 * A causa de uma falha de carga, curta, para a tela. O erro de banco do Drizzle vem como "Failed
 * query: <SQL> params: <todos os valores>" — em out/2026 isso foi parar inteiro num aviso que cobriu
 * a tela sem dizer o motivo. O motivo mora no `cause` (a mensagem do MySQL); o erro completo segue
 * no log.
 */
export function mensagem(e: unknown): string {
  const causa = e instanceof Error && e.cause instanceof Error ? e.cause.message : null;
  const texto = causa ?? (e instanceof Error ? e.message : String(e));
  return texto.length > 300 ? `${texto.slice(0, 300)}…` : texto;
}
