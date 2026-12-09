/**
 * Resolve a permissão EFETIVA (grupo + individual) de quem está fazendo a requisição.
 *
 * Roda UMA vez por requisição, na montagem do contexto, e escreve o resultado em
 * `ctx.user.permissions`. É o que faz o `auth.me` (que monta a tela) e o `requirePermission` (que
 * protege cada chamada) lerem o MESMO objeto — antes o primeiro mesclava o grupo e o segundo não,
 * e a divergência produzia tela que promete o que o servidor recusa.
 *
 * Fazer aqui, e não dentro do `hasPermission`, é o que mantém o `hasPermission` **síncrono**: ele é
 * chamado em dezenas de pontos (inclusive no cliente) e torná-lo assíncrono espalharia `await` por
 * todo o projeto — com a garantia de que alguém esqueceria um, e um `await` esquecido num teste de
 * permissão devolve uma Promise, que é *truthy*: o acesso passaria sempre.
 */

import { getPermissionGroups } from "./db";
import { permissoesEfetivas } from "@shared/permissoesEfetivas";

/**
 * Cache dos grupos em memória.
 *
 * São 14 linhas que mudam algumas vezes por ano; reler a cada requisição só para descobrir isso
 * seria uma consulta a mais em TODA chamada do portal. O TTL é curto e, mais importante, as
 * mutações de grupo **invalidam explicitamente** — então editar um grupo vale no próximo clique,
 * não em 30 segundos.
 */
const TTL_MS = 30_000;
let cache: { emMs: number; porId: Map<number, unknown> } | null = null;

/** Chamado por toda mutação que mexe em grupo. Sem isto, o TTL viraria o tempo de propagação. */
export function invalidarCacheDeGrupos(): void {
  cache = null;
}

async function permissoesDoGrupo(groupId: number): Promise<unknown> {
  if (!cache || Date.now() - cache.emMs > TTL_MS) {
    const grupos = await getPermissionGroups();
    cache = { emMs: Date.now(), porId: new Map(grupos.map((g) => [g.id, g.permissions])) };
  }
  return cache.porId.get(groupId) ?? null;
}

/**
 * Devolve o usuário com `permissions` já resolvido.
 *
 * Atenção: **não toca em admin**. O `hasPermission` libera tudo para `role === 'admin'` antes de
 * olhar a coluna, então resolver o grupo dele seria consulta jogada fora.
 *
 * Falha do banco aqui não pode derrubar a requisição nem, muito menos, conceder acesso: sem o
 * grupo, o usuário segue com as permissões individuais — o comportamento antigo, que é o lado
 * seguro do erro.
 */
export async function comPermissoesEfetivas<T extends { role: string; groupId?: number | null; permissions?: unknown }>(
  user: T | null,
): Promise<T | null> {
  if (!user || user.role === "admin" || user.groupId == null) return user;

  try {
    const doGrupo = await permissoesDoGrupo(user.groupId);
    if (doGrupo == null) return user;
    return { ...user, permissions: permissoesEfetivas(user.permissions, doGrupo) };
  } catch (erro) {
    console.error("[Permissões] Falha ao resolver o grupo do usuário:", erro);
    return user;
  }
}
