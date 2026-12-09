/**
 * Regras PURAS dos grupos de permissão — servem o servidor (qual grupo um usuário novo herda) e as
 * duas telas de administração (o que cada grupo concede, resumido).
 *
 * Sem `node:crypto`, sem banco, sem React: este arquivo entra no bundle do cliente.
 */

import {
  MODULES,
  PERMISSION_TREE,
  collectLeafModules,
  parsePermissions,
  type Module,
  type ModulePermissions,
  type PermissionNode,
  type UserPermissions,
} from "./permissions";

/**
 * Acessos com TODOS os módulos presentes — a forma que os formulários manipulam.
 *
 * Difere de `UserPermissions` (onde módulo ausente = não concedido) porque um checkbox precisa de
 * um valor para ler: sem a chave, o React trataria o campo como não controlado e o clique não
 * mudaria nada.
 */
export type AcessosPorModulo = Record<string, ModulePermissions>;

export const SEM_ACESSO: ModulePermissions = {
  create: false,
  read: false,
  update: false,
  delete: false,
};

export const ACESSO_TOTAL: ModulePermissions = {
  create: true,
  read: true,
  update: true,
  delete: true,
};

/** Alguma ação ligada no módulo? Nenhuma = o módulo não está concedido. */
export function temAlgumaAcao(p: ModulePermissions | undefined): boolean {
  return !!p && (p.create || p.read || p.update || p.delete);
}

/**
 * Sigla compacta das ações: L(er) C(riar) E(ditar) X(=excluir).
 *
 * A ordem é a da legenda do painel e não é alfabética de propósito — "Ler" vem primeiro porque é
 * a ação que decide se a pessoa VÊ o módulo; as outras três só existem sobre ela.
 */
export function siglasDeAcoes(p: ModulePermissions | undefined): string {
  if (!p) return "";
  return [p.read && "L", p.create && "C", p.update && "E", p.delete && "X"]
    .filter(Boolean)
    .join("");
}

/** Quantos módulos o grupo concede (pelo menos uma ação). */
export function contarModulos(permissoes: UserPermissions): number {
  return Object.values(permissoes).filter(temAlgumaAcao).length;
}

/** Quantas ações individuais o grupo concede, somando os 4 tipos de todos os módulos. */
export function contarAcoes(permissoes: UserPermissions): number {
  return Object.values(permissoes).reduce(
    (acc, p) =>
      acc + (p.create ? 1 : 0) + (p.read ? 1 : 0) + (p.update ? 1 : 0) + (p.delete ? 1 : 0),
    0,
  );
}

export interface ResumoArea {
  /** Rótulo do nó de TOPO da árvore (Suporte, Gestão de Negócios, Indicadores...). */
  label: string;
  /** Folhas concedidas dentro dele. */
  concedidas: number;
  /** Folhas que existem dentro dele. */
  total: number;
}

export interface ResumoGrupo {
  modulos: number;
  acoes: number;
  /** Só as áreas com ALGUMA folha concedida, na ordem da árvore. */
  areas: ResumoArea[];
  /** Quantas áreas de topo existem no portal — o denominador da frase "3 de 6 áreas". */
  totalAreas: number;
}

/**
 * Resume o que um grupo concede, por ÁREA de topo da árvore.
 *
 * Existe para o cartão do grupo parar de crescer junto com o projeto. A versão anterior desenhava
 * a PERMISSION_TREE inteira dentro de CADA cartão, com o que não estava concedido em cinza: com 14
 * grupos e 22 folhas isso dava mais de 300 linhas na tela, e cada módulo novo do portal deixava os
 * 14 cartões mais altos de uma vez. Aqui a altura depende do que o grupo TEM, não do tamanho do
 * catálogo — e a lista completa continua a um clique, na modal de detalhe.
 */
export function resumirGrupo(permissoesCruas: unknown): ResumoGrupo {
  const permissoes = parsePermissions(permissoesCruas);

  const areas: ResumoArea[] = [];
  for (const no of PERMISSION_TREE) {
    const folhas = collectLeafModules(no);
    const concedidas = folhas.filter((m) => temAlgumaAcao(permissoes[m])).length;
    if (concedidas > 0) areas.push({ label: no.label, concedidas, total: folhas.length });
  }

  return {
    modulos: contarModulos(permissoes),
    acoes: contarAcoes(permissoes),
    areas,
    totalAreas: PERMISSION_TREE.length,
  };
}

/** Todas as folhas concedidas, com o caminho completo e as siglas — a lista da modal de detalhe. */
export function folhasConcedidas(
  permissoesCruas: unknown,
): { module: Module; label: string; siglas: string }[] {
  const permissoes = parsePermissions(permissoesCruas);
  const saida: { module: Module; label: string; siglas: string }[] = [];

  const andar = (nos: PermissionNode[], caminho: string[]) => {
    for (const no of nos) {
      if (no.module) {
        if (temAlgumaAcao(permissoes[no.module])) {
          saida.push({
            module: no.module,
            label: [...caminho, no.label].join(" — "),
            siglas: siglasDeAcoes(permissoes[no.module]),
          });
        }
        continue;
      }
      andar(no.children ?? [], [...caminho, no.label]);
    }
  };

  andar(PERMISSION_TREE, []);
  return saida;
}

/**
 * Qual grupo um usuário NOVO recebe.
 *
 * Devolve o GRUPO inteiro, não só o id, porque quem chama costuma querer o nome dele para o aviso
 * que vai ao sino dos admins.
 *
 * O acesso em si vem do vínculo: desde set/2026 a permissão efetiva é
 * **grupo união individual**, resolvida a cada requisição (ver `shared/permissoesEfetivas.ts`).
 * Antes disso as permissões eram COPIADAS para a linha do usuário na atribuição, e era essa cópia
 * que o `userManagement.createUser` esquecia de gravar — a conta nascia dentro do grupo e sem
 * enxergar módulo nenhum.
 *
 * Sem grupo escolhido e sem grupo padrão devolve `null`, e o usuário entra sem acesso a nada —
 * o comportamento de sempre, preservado para quem nunca marcar um padrão.
 */
export function grupoInicial<T extends { id: number; isDefault?: boolean | null }>(
  grupos: readonly T[],
  escolhidoId?: number | null,
): T | null {
  if (escolhidoId != null) {
    return grupos.find((g) => g.id === escolhidoId) ?? null;
  }
  return grupos.find((g) => g.isDefault === true) ?? null;
}

/* ─────────────────────────────────────────────────────────────────────────────
 * Edição de acessos — as regras que o formulário de grupo e a modal de permissões
 * do usuário compartilham. Eram duas implementações paralelas da mesma coisa, e
 * tinham divergido: a do usuário não traduzia nome legado de módulo e a do grupo
 * não colapsava as ações, então a mesma árvore aparecia de dois jeitos.
 * ───────────────────────────────────────────────────────────────────────────── */

/**
 * Lê acessos gravados e devolve TODOS os módulos preenchidos.
 *
 * Passa pelo `parsePermissions`, então nome antigo de módulo (`diretoria_cortes_bi`) chega no
 * lugar certo em vez de aparecer desmarcado e ser apagado no próximo salvamento.
 */
export function normalizarAcessos(permissoesCruas: unknown): AcessosPorModulo {
  const lidas = parsePermissions(permissoesCruas);
  const saida: AcessosPorModulo = {};
  for (const m of Object.values(MODULES)) {
    saida[m] = lidas[m] ? { ...lidas[m]! } : { ...SEM_ACESSO };
  }
  return saida;
}

/**
 * O PISO de um módulo: o que não pode ser desligado porque não vem daqui.
 *
 * Na modal de um usuário, o piso é o que o GRUPO concede. Desmarcar ali seria um gesto sem efeito
 * — a permissão efetiva é a união com o grupo, então a união devolve —, e caixinha que volta
 * sozinha é pior do que caixinha ausente. Com o piso na regra pura, nem o "marcar/desmarcar todos"
 * do hub consegue descer abaixo dele.
 *
 * Sem `base` (o formulário do GRUPO, que é a origem) o piso é vazio e tudo é editável.
 */
function comPiso(
  novo: ModulePermissions,
  piso: ModulePermissions | undefined,
): ModulePermissions {
  if (!piso) return novo;
  return {
    create: novo.create || piso.create,
    read: novo.read || piso.read,
    update: novo.update || piso.update,
    delete: novo.delete || piso.delete,
  };
}

/** Liga/desliga UMA ação de um módulo. */
export function alternarAcao(
  acessos: AcessosPorModulo,
  module: string,
  action: keyof ModulePermissions,
  base?: AcessosPorModulo,
): AcessosPorModulo {
  const atual = acessos[module] ?? SEM_ACESSO;
  const novo = { ...atual, [action]: !atual[action] };
  return { ...acessos, [module]: comPiso(novo, base?.[module]) };
}

/**
 * Liga/desliga um módulo inteiro.
 *
 * Com QUALQUER ação ligada, desliga tudo; com nenhuma, liga as quatro. Ou seja: um módulo em
 * "Ler" apenas é DESLIGADO pelo clique, não completado. É o que o checkbox mostra — ele já está
 * marcado, e clicar num checkbox marcado desmarca.
 */
export function alternarModulo(
  acessos: AcessosPorModulo,
  module: string,
  base?: AcessosPorModulo,
): AcessosPorModulo {
  const atual = acessos[module] ?? SEM_ACESSO;
  const novo = temAlgumaAcao(atual) ? { ...SEM_ACESSO } : { ...ACESSO_TOTAL };
  return { ...acessos, [module]: comPiso(novo, base?.[module]) };
}

/** Estado do checkbox tri-estado de um hub, a partir das folhas dele. */
export function estadoDoHub(
  acessos: AcessosPorModulo,
  no: PermissionNode,
): "all" | "some" | "none" {
  const folhas = collectLeafModules(no);
  const ligadas = folhas.filter((m) => temAlgumaAcao(acessos[m])).length;
  if (ligadas === 0) return "none";
  return ligadas === folhas.length ? "all" : "some";
}

/**
 * Marca/desmarca TODAS as folhas de um hub.
 *
 * Atenção: alcança as folhas escondidas por filtro de busca também. O rótulo do checkbox promete
 * "todos os submódulos", e recortar pelo que está visível faria o mesmo gesto significar coisas
 * diferentes conforme o que estivesse digitado na busca — com a tela respondendo normalmente.
 */
export function alternarHub(
  acessos: AcessosPorModulo,
  no: PermissionNode,
  base?: AcessosPorModulo,
): AcessosPorModulo {
  const folhas = collectLeafModules(no);
  const desligar = estadoDoHub(acessos, no) === "all";
  const saida = { ...acessos };
  for (const m of folhas) {
    saida[m] = comPiso(desligar ? { ...SEM_ACESSO } : { ...ACESSO_TOTAL }, base?.[m]);
  }
  return saida;
}
