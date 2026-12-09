/**
 * A permissão EFETIVA de um usuário: o que o grupo dele concede, mais o que foi concedido a ele
 * individualmente.
 *
 * Existe porque o portal tinha **duas respostas** para a mesma pergunta. O `auth.me`, que monta a
 * tela, mesclava as permissões do grupo; o `requirePermission`, que protege cada chamada, lia só a
 * coluna `sys_usuarios.permissions`. Enquanto as duas coincidissem ninguém notava — quando
 * divergissem, o portal desenharia os cards de um módulo e cada clique dentro dele voltaria
 * FORBIDDEN. Tela que promete o que o servidor recusa.
 *
 * Agora o grupo é **referência viva**: editar o grupo vale na hora, para todo mundo que está nele,
 * sem precisar reescrever linha de usuário nenhuma.
 *
 * Atenção: a união é por AÇÃO, não por módulo. Com `{...grupo, ...individual}` (a mescla antiga), um
 * módulo presente no individual SUBSTITUÍA o do grupo inteiro — então conceder "Excluir" a dedo
 * num módulo apagaria o "Ler/Criar" que a pessoa tinha pelo grupo, e o resultado seria MENOS
 * acesso do que antes do gesto. Somando ação a ação, conceder só concede.
 *
 * Consequência: esta camada **não remove** acesso. Tirar um módulo de alguém que o tem pelo
 * grupo se faz no grupo (ou tirando a pessoa dele), não marcando caixinha na modal individual — e
 * a modal diz isso.
 */

import {
  MODULES,
  parsePermissions,
  type ModulePermissions,
  type UserPermissions,
} from "./permissions";

/** União ação a ação de dois conjuntos de permissão. */
export function unirPermissoes(
  base: UserPermissions,
  extra: UserPermissions,
): UserPermissions {
  const saida: UserPermissions = {};
  for (const m of Object.values(MODULES)) {
    const a = base[m];
    const b = extra[m];
    if (!a && !b) continue;
    saida[m] = {
      create: !!a?.create || !!b?.create,
      read: !!a?.read || !!b?.read,
      update: !!a?.update || !!b?.update,
      delete: !!a?.delete || !!b?.delete,
    } satisfies ModulePermissions;
  }
  return saida;
}

/**
 * O que sobra de `total` depois de tirar o que `jaVem` concede — o **delta individual**.
 *
 * É o que se grava em `sys_usuarios.permissions`. A tela mostra e edita a permissão EFETIVA (o que
 * a pessoa pode, venha do grupo ou não), mas guardar isso inteiro congelaria o grupo no momento do
 * salvamento: tirar um módulo do grupo depois não tiraria de ninguém, porque a cópia individual
 * continuaria concedendo. Guardando só o excedente, o grupo segue mandando no que é dele.
 *
 * Atenção, consequência direta: **desmarcar o que vem do grupo não tem efeito** — sai do delta, mas a
 * união devolve. Quem precisa tirar acesso mexe no grupo ou tira a pessoa do grupo, e a modal de
 * permissões mostra os itens do grupo travados, dizendo isso, em vez de oferecer uma caixinha que
 * não obedece.
 */
export function subtrairPermissoes(
  total: UserPermissions,
  jaVem: UserPermissions,
): UserPermissions {
  const saida: UserPermissions = {};
  for (const m of Object.values(MODULES)) {
    const t = total[m];
    if (!t) continue;
    const j = jaVem[m];
    const resto: ModulePermissions = {
      create: !!t.create && !j?.create,
      read: !!t.read && !j?.read,
      update: !!t.update && !j?.update,
      delete: !!t.delete && !j?.delete,
    };
    if (resto.create || resto.read || resto.update || resto.delete) saida[m] = resto;
  }
  return saida;
}

/**
 * O que esta pessoa realmente pode, considerando o grupo.
 *
 * Aceita as duas permissões em qualquer formato gravado (JSON em texto, array legado, objeto
 * granular) porque passa pelo `parsePermissions`, que também traduz nome antigo de módulo.
 */
export function permissoesEfetivas(
  permissoesDoUsuario: unknown,
  permissoesDoGrupo: unknown,
): UserPermissions {
  return unirPermissoes(parsePermissions(permissoesDoGrupo), parsePermissions(permissoesDoUsuario));
}
