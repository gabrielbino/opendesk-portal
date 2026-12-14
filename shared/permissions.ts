/**
 * Granular permissions system
 * Defines available modules, actions, and permission checking utilities
 */

export const MODULES = {
  SUPORTE: 'suporte',
  /**
   * Visão GERAL dos indicadores do Suporte (o time inteiro, com nota e feedback por atendente).
   * Separada de `SUPORTE` para poder ser concedida a diretor SEM torná-lo admin do portal — a
   * visão pessoal ("meus chamados"/"meu atendimento") não depende dela.
   */
  SUPORTE_INDICADORES: 'suporte_indicadores',
  /**
   * **Atender o chat de suporte.**
   *
   * Separada de `SUPORTE` em set/2026. Antes, atender era um efeito colateral de `SUPORTE` +
   * `Editar`: quem recebia permissão para fazer triagem de chamado (atribuir responsável, mudar
   * status) **virava atendente de chat sem ninguém decidir isso**, e o inverso também travava —
   * não havia como pôr alguém no chat sem lhe dar poder sobre os chamados.
   *
   * ⚠️ Quem **pede** ajuda não precisa desta permissão (nem de nenhuma): o chat é canal de socorro,
   * e exigir permissão para pedir socorro cria o caso de alguém travado sem conseguir chamar
   * ninguém. Esta folha governa só o lado de quem ATENDE.
   */
  SUPORTE_CHAT: 'suporte_chat',
  DESENVOLVIMENTO: 'desenvolvimento',
  ALMOXARIFADO: 'almoxarifado',
  GESTAO_NEGOCIOS: 'gestao_negocios',
  /** Visão do Dono: quanto dinheiro está parado/em risco somando os painéis de estoque e pedidos. */
  VISAO_DONO: 'visao_dono',
  COMERCIAL: 'comercial',
  COMERCIAL_ASSOCIATIVISMO: 'comercial_associativismo',
  /** Pedidos com corte de um cliente (busca por CNPJ). `Ler` basta para buscar e exportar. */
  COMERCIAL_PEDIDOS_CORTADOS: 'comercial_pedidos_cortados',
  SUPERESTOCADOS: 'superestocados',
  CONTRATOS: 'contratos',
  REPASSES: 'repasses',
  PESCADOR: 'pescador',
  PRECIFICADOR: 'precificador',
  /** Mapa de Compras: sugestão de pedido por fornecedor. `Ler` basta para montar e exportar. */
  MAPA_COMPRAS: 'mapa_compras',
  /**
   * Classificação de fornecedores e produtos (base dos contratos de repasse). Ler = ver; Criar =
   * importar planilha; Editar = classificar, curadoria e alerta; Excluir = tirar categoria/decisão.
   */
  FORNECEDORES_CLASSIFICACAO: 'fornecedores_classificacao',
  ENVIO_PARCIAL: 'envio_parcial',
  RUPTURAS: 'rupturas',
  MONITOR_TV: 'monitor_tv',
  COMPRADORES: 'compradores',
  INDICADORES_PEDIDOS_LAYOUT: 'indicadores_pedidos_layout',
  INDICADORES_CORTES_BI: 'indicadores_cortes_bi',
  INDICADORES_VENDAS_BI: 'indicadores_vendas_bi',
  INDICADORES_IQVIA_BI: 'indicadores_iqvia_bi',
  INDICADORES_FABRICANTES_BI: 'indicadores_fabricantes_bi',
  INDICADORES_MONITOR_ARQUIVOS: 'indicadores_monitor_arquivos',
  /** Layouts de integração (consulta 1051): última exportação, próximo acionamento e contagem. */
  INDICADORES_LAYOUTS_INTEGRACAO: 'indicadores_layouts_integracao',
  VALIDADES_CURTAS: 'validades_curtas',
  RELATORIOS_VENDAS_FABRICANTE: 'relatorios_vendas_fabricante',
  /** Estoque disponível × quarentena por produto (consulta 1048). Nasce negado, como toda folha. */
  RELATORIOS_ESTOQUE_QUARENTENA: 'relatorios_estoque_quarentena',
  /**
   * "Estoque por Endereço": lotes por zona do armazém (consultas 1062/1063). Nasceu "Quarentena
   * ERP" e foi renomeado só na tela (26/11/2026) — a chave ficou, para não desfazer concessões.
   * Nasce negado.
   */
  RELATORIOS_QUARENTENA_ERP: 'relatorios_quarentena_erp',
  RELATORIOS_CADASTRO_FISCAL: 'relatorios_cadastro_fiscal',
  RELATORIOS_PRODUTOS_ERP: 'relatorios_produtos_erp',
} as const;

/**
 * Legacy module names mapping to current names
 * Used for backward compatibility with existing user permissions
 */
export const LEGACY_MODULE_NAMES: Record<string, Module> = {
  'chamados': 'suporte',
  'chamado': 'suporte',
  'ecommerce': 'desenvolvimento',
  'compras': 'desenvolvimento',
  'projetos': 'desenvolvimento',
  'rh': 'suporte',
  'marketing': 'suporte',
  'tecnologia': 'almoxarifado',
  'superestoque': 'superestocados',
  'superestocados': 'superestocados',
  // Módulo "Diretoria" renomeado para "Indicadores" (jul/2026): mantém grants já gravados.
  'diretoria_pedidos_layout': 'indicadores_pedidos_layout',
  'diretoria_cortes_bi': 'indicadores_cortes_bi',
  'diretoria_vendas_bi': 'indicadores_vendas_bi',
} as const;

export const ACTIONS = {
  CREATE: 'create',
  READ: 'read',
  UPDATE: 'update',
  DELETE: 'delete',
} as const;

export type Module = typeof MODULES[keyof typeof MODULES];
export type Action = typeof ACTIONS[keyof typeof ACTIONS];

/**
 * Granular permission structure per module
 * Each module can have specific action permissions
 */
export interface ModulePermissions {
  create: boolean;
  read: boolean;
  update: boolean;
  delete: boolean;
}

/**
 * User permissions structure
 * Maps each module to its action permissions
 */
export type UserPermissions = {
  [K in Module]?: ModulePermissions;
};

export interface UserWithPermissions {
  id: number;
  name: string;
  email: string;
  role: 'user' | 'admin';
  permissions: UserPermissions;
}

/**
 * Default permissions for a module (all actions disabled)
 */
export const DEFAULT_MODULE_PERMISSIONS: ModulePermissions = {
  create: false,
  read: false,
  update: false,
  delete: false,
};

/**
 * Full access permissions for a module (all actions enabled)
 */
export const FULL_MODULE_PERMISSIONS: ModulePermissions = {
  create: true,
  read: true,
  update: true,
  delete: true,
};

/**
 * Check if user has permission to perform a specific action on a module
 * Admins have full access to all modules and actions by default
 */
export function hasPermission(
  user: { role: string; permissions?: unknown } | null | undefined,
  module: Module,
  action: Action
): boolean {
  if (!user) return false;
  
  // Admins have full access to everything
  if (user.role === 'admin') return true;
  
  // Parse permissions
  const permissions = parsePermissions(user.permissions);
  
  // Check if module exists in permissions
  const modulePerms = permissions[module];
  if (!modulePerms) {
    console.warn(`[Permission] Module ${module} not found in permissions for user ${user.role}. Available: ${Object.keys(permissions).join(', ')}`);
    return false;
  }
  
  // Check specific action
  const hasAccess = modulePerms[action] === true;
  if (!hasAccess) {
    console.warn(`[Permission] User ${user.role} denied ${action} on ${module}`);
  }
  return hasAccess;
}

/**
 * Check if user has read access to a module (legacy compatibility)
 */
export function hasModulePermission(
  user: { role: string; permissions?: unknown } | null | undefined,
  module: Module
): boolean {
  return hasPermission(user, module, ACTIONS.READ);
}

/**
 * Parse permissions from various formats (JSON string, object, legacy array)
 *
 * Ponto UNICO de leitura de permissao gravada. Havia tres copias desta conversao no projeto
 * (aqui, no `PermissionsDialog` e na tela de Grupos), e as duas de fora NAO traduziam
 * `LEGACY_MODULE_NAMES` - quem tinha `diretoria_cortes_bi` concedido aparecia desmarcado na tela
 * e era apagado ao salvar, sem erro nenhum. Quem precisa ler permissao chama esta.
 */
export function parsePermissions(permissions: unknown): UserPermissions {
  // Handle JSON string
  if (typeof permissions === 'string') {
    try {
      const parsed = JSON.parse(permissions);
      return normalizePermissions(parsed);
    } catch {
      return {};
    }
  }
  
  // Handle legacy array format (convert to read-only access)
  if (Array.isArray(permissions)) {
    const result: UserPermissions = {};
    for (const module of permissions) {
      if (Object.values(MODULES).includes(module as Module)) {
        result[module as Module] = { ...FULL_MODULE_PERMISSIONS };
      }
    }
    return result;
  }
  
  // Handle object format
  if (typeof permissions === 'object' && permissions !== null) {
    return normalizePermissions(permissions);
  }
  
  return {};
}

/**
 * Normalize permissions object to ensure proper structure
 * Handles both legacy boolean format and new granular format
 * Also handles legacy module names
 */
export function normalizePermissions(permissions: any): UserPermissions {
  const result: UserPermissions = {};
  
  // First, map legacy module names to current names
  const normalizedPermissions: any = {};
  for (const [key, value] of Object.entries(permissions)) {
    const moduleKey = LEGACY_MODULE_NAMES[key] || key;
    normalizedPermissions[moduleKey] = value;
  }
  
  for (const module of Object.values(MODULES)) {
    const moduleValue = normalizedPermissions[module];
    
    // If it's a boolean (legacy format), convert to full or no access
    if (typeof moduleValue === 'boolean') {
      result[module] = moduleValue ? { ...FULL_MODULE_PERMISSIONS } : { ...DEFAULT_MODULE_PERMISSIONS };
    }
    // If it's an object with action permissions (new format)
    else if (typeof moduleValue === 'object' && moduleValue !== null) {
      result[module] = {
        create: moduleValue.create === true,
        read: moduleValue.read === true,
        update: moduleValue.update === true,
        delete: moduleValue.delete === true,
      };
    }
    // If module not explicitly set, leave as undefined (will use default permissions)
    // This ensures that legacy permissions are properly mapped
  }
  
  return result;
}

export function getUserModules(user: { role: string; permissions?: unknown } | null | undefined): Module[] {
  if (!user) return [];
  
  // Admins have access to all modules
  if (user.role === 'admin') {
    return Object.values(MODULES);
  }
  
  const permissions = parsePermissions(user.permissions);
  
  // Return modules where user has at least read access
  return Object.entries(permissions)
    .filter(([module, perms]) => perms.read === true)
    .map(([module]) => module as Module)
    .filter(module => Object.values(MODULES).includes(module));
}

/**
 * Get user's permissions for a specific module
 */
export function getModulePermissions(
  user: { role: string; permissions?: unknown } | null | undefined,
  module: Module
): ModulePermissions {
  if (!user) return { ...DEFAULT_MODULE_PERMISSIONS };
  
  // Admins have full access
  if (user.role === 'admin') return { ...FULL_MODULE_PERMISSIONS };
  
  const permissions = parsePermissions(user.permissions);
  return permissions[module] || { ...DEFAULT_MODULE_PERMISSIONS };
}

/**
 * Check if user can perform any action on a module
 */
export function hasAnyPermission(
  user: { role: string; permissions?: unknown } | null | undefined,
  module: Module
): boolean {
  const perms = getModulePermissions(user, module);
  return perms.create || perms.read || perms.update || perms.delete;
}

/**
 * Árvore de permissões (hubs → submódulos). FONTE ÚNICA usada por:
 *  - a UI de atribuição de permissões (render aninhado; marcar o pai marca os filhos);
 *  - a visibilidade dos hubs de navegação (hub aparece se houver QUALQUER filho).
 *
 * Nós com `module` são gates reais (folhas). Nós sem `module` são apenas grupos
 * (hubs) — não geram permissão própria. Ao criar um submódulo novo, adicione-o
 * aqui sob o hub correspondente (ver checklist de wiring no CLAUDE.md).
 */
export interface PermissionNode {
  module?: Module;
  label: string;
  children?: PermissionNode[];
}

export const PERMISSION_TREE: PermissionNode[] = [
  {
    // Hub: o painel operacional e a visão gerencial são concedidos separadamente.
    label: 'Suporte',
    children: [
      { module: MODULES.SUPORTE, label: 'Chamados' },
      { module: MODULES.SUPORTE_INDICADORES, label: 'Indicadores (visão geral)' },
      // Atender o chat deixou de ser efeito colateral de "editar chamado" (set/2026).
      { module: MODULES.SUPORTE_CHAT, label: 'Chat — atendimento' },
    ],
  },
  { module: MODULES.DESENVOLVIMENTO, label: 'Desenvolvimento' },
  { module: MODULES.ALMOXARIFADO, label: 'Almoxarifado' },
  {
    label: 'Gestão de Negócios',
    children: [
      { module: MODULES.VISAO_DONO, label: 'Visão do Dono' },
      {
        label: 'Comercial',
        children: [
          { module: MODULES.COMERCIAL, label: 'Análise Comercial' },
          { module: MODULES.COMERCIAL_ASSOCIATIVISMO, label: 'Associativismo' },
          { module: MODULES.COMERCIAL_PEDIDOS_CORTADOS, label: 'Pedidos Cortados' },
          { module: MODULES.ENVIO_PARCIAL, label: 'Envio de Parcial' },
        ],
      },
      {
        // Sub-hub: painéis de monitoramento de estoque.
        // Visão de futuro (ver docs/compradores-handoff.md): unificar num só submódulo.
        label: 'Controle de Estoque',
        children: [
          { module: MODULES.SUPERESTOCADOS, label: 'Superestocados' },
          { module: MODULES.RUPTURAS, label: 'Rupturas' },
          { module: MODULES.VALIDADES_CURTAS, label: 'Validades Curtas' },
        ],
      },
      { module: MODULES.MONITOR_TV, label: 'Monitor TV' },
      { module: MODULES.COMPRADORES, label: 'Compradores' },
      {
        // Contratos é um hub (terá outros submódulos além de Repasses).
        label: 'Contratos',
        children: [
          { module: MODULES.REPASSES, label: 'Repasses' },
        ],
      },
      { module: MODULES.PESCADOR, label: 'Pescador' },
      { module: MODULES.PRECIFICADOR, label: 'Formação de Preço' },
      { module: MODULES.MAPA_COMPRAS, label: 'Mapa de Compras' },
      { module: MODULES.FORNECEDORES_CLASSIFICACAO, label: 'Classificação de Fornecedores' },
    ],
  },
  {
    // Indicadores (renomeado de "Diretoria", jul/2026) — hub de painéis informativos, multi-setor.
    // Chaves antigas `diretoria_*` seguem em LEGACY_MODULE_NAMES (não derruba grants existentes).
    label: 'Indicadores',
    children: [
      { module: MODULES.INDICADORES_PEDIDOS_LAYOUT, label: 'Pedidos por Layout' },
      { module: MODULES.INDICADORES_MONITOR_ARQUIVOS, label: 'Monitor de Integrações' },
      { module: MODULES.INDICADORES_LAYOUTS_INTEGRACAO, label: 'Layouts Integração' },
      {
        // Sub-hub: painéis Power BI embarcados (Cortes, Áreas de Atuação, IQVIA, ...).
        label: 'Visões Power BI',
        children: [
          { module: MODULES.INDICADORES_CORTES_BI, label: 'Cortes' },
          { module: MODULES.INDICADORES_VENDAS_BI, label: 'Áreas de Atuação' },
          { module: MODULES.INDICADORES_IQVIA_BI, label: 'Iqvia' },
          /**
           * ⚠️ Mesmo nome visível do submódulo **Relatórios → Vendas por Fabricante**, e são coisas
           * diferentes: aquele é o relatório que o portal monta da API (wizard, KPIs, export); este
           * é um painel do Power BI embarcado. Ficam em hubs distintos, que é o que os separa na
           * navegação — e as permissões são independentes, então dá para conceder um sem o outro.
           */
          { module: MODULES.INDICADORES_FABRICANTES_BI, label: 'Vendas por Fabricante' },
        ],
      },
    ],
  },
  {
    // Hub de RELATÓRIOS (set/2026) — extrações que o operador gera sob demanda, escolhendo recorte
    // e período. Nasce com um submódulo e a expectativa de receber outros: por ser um nó-hub, cada
    // relatório novo entra como folha aqui e já aparece na atribuição de permissão e no card do
    // portal, sem tocar em mais nada.
    label: 'Relatórios',
    children: [
      { module: MODULES.RELATORIOS_VENDAS_FABRICANTE, label: 'Vendas por Fabricante' },
      { module: MODULES.RELATORIOS_ESTOQUE_QUARENTENA, label: 'Estoque Disponível × Quarentena' },
      { module: MODULES.RELATORIOS_QUARENTENA_ERP, label: 'Estoque por Endereço' },
      { module: MODULES.RELATORIOS_CADASTRO_FISCAL, label: 'Cadastro Fiscal - Produto' },
      { module: MODULES.RELATORIOS_PRODUTOS_ERP, label: 'Produtos Cadastrados' },
    ],
  },
];

/** Todos os módulos-gate (folhas) sob um nó da árvore. */
export function collectLeafModules(node: PermissionNode): Module[] {
  if (node.module) return [node.module];
  return (node.children ?? []).flatMap(collectLeafModules);
}

/** Acha o nó (hub) de um grupo pelo label, no topo da árvore. */
export function findPermissionGroup(label: string): PermissionNode | undefined {
  const walk = (nodes: PermissionNode[]): PermissionNode | undefined => {
    for (const n of nodes) {
      if (!n.module && n.label === label) return n;
      if (n.children) {
        const found = walk(n.children);
        if (found) return found;
      }
    }
    return undefined;
  };
  return walk(PERMISSION_TREE);
}

/**
 * O usuário tem acesso a QUALQUER folha (gate) sob o hub de label informado?
 * Usado para mostrar o card do hub na navegação.
 */
export function hasAnyChildPermission(
  user: { role: string; permissions?: unknown } | null | undefined,
  hubLabel: string,
): boolean {
  if (!user) return false;
  if ((user as { role?: string }).role === 'admin') return true;
  const node = findPermissionGroup(hubLabel);
  if (!node) return false;
  return collectLeafModules(node).some((m) => hasModulePermission(user, m));
}
