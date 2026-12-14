/**
 * Permission middleware for tRPC procedures
 * Provides granular action-based permission checking
 */

import { TRPCError } from '@trpc/server';
import { hasPermission, type Module, type Action } from '@shared/permissions';
import type { TrpcContext } from './_core/context';

/**
 * Middleware to check if user has permission for a specific action on a module
 */
export function requirePermission(module: Module, action: Action) {
  return async ({ ctx, next }: { ctx: TrpcContext; next: () => Promise<any> }) => {
    if (!ctx.user) {
      throw new TRPCError({
        code: 'UNAUTHORIZED',
        message: 'Você precisa estar autenticado para realizar esta ação',
      });
    }

    const hasAccess = hasPermission(ctx.user, module, action);

    if (!hasAccess) {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: `Você não tem permissão para ${getActionLabel(action)} em ${getModuleLabel(module)}`,
      });
    }

    return next();
  };
}

/**
 * Get human-readable action label in Portuguese
 */
function getActionLabel(action: Action): string {
  const labels: Record<Action, string> = {
    create: 'criar',
    read: 'visualizar',
    update: 'editar',
    delete: 'excluir',
  };
  return labels[action] || action;
}

/**
 * Get human-readable module label in Portuguese
 */
function getModuleLabel(module: Module): string {
  const labels: Record<Module, string> = {
    suporte: 'Suporte',
    suporte_indicadores: 'Suporte — Indicadores',
    suporte_chat: 'Suporte — Chat (atendimento)',
    desenvolvimento: 'Desenvolvimento',
    almoxarifado: 'Almoxarifado',
    gestao_negocios: 'Gestão de Negócios',
    visao_dono: 'Gestão de Negócios — Visão do Dono',
    comercial: 'Comercial',
    comercial_associativismo: 'Comercial — Associativismo',
    comercial_pedidos_cortados: 'Comercial — Pedidos Cortados',
    superestocados: 'Superestocados',
    contratos: 'Contratos',
    repasses: 'Repasses',
    pescador: 'Pescador',
    precificador: 'Formação de Preço',
    mapa_compras: 'Mapa de Compras',
    fornecedores_classificacao: 'Gestão de Negócios — Classificação de Fornecedores',
    envio_parcial: 'Envio de Parcial',
    rupturas: 'Rupturas',
    monitor_tv: 'Monitor TV',
    compradores: 'Compradores',
    indicadores_pedidos_layout: 'Pedidos por Layout',
    indicadores_cortes_bi: 'Cortes',
    indicadores_vendas_bi: 'Áreas de Atuação',
    indicadores_iqvia_bi: 'IQVIA',
    /* "(BI)" no rótulo separa do submódulo homônimo de Relatórios — a mensagem de recusa nomeia o
       módulo, e "você não tem permissão para ver Vendas por Fabricante" seria ambígua entre os dois. */
    indicadores_fabricantes_bi: 'Vendas por Fabricante (BI)',
    indicadores_monitor_arquivos: 'Monitor de Integrações',
    indicadores_layouts_integracao: 'Layouts Integração',
    validades_curtas: 'Validades Curtas',
    relatorios_vendas_fabricante: 'Relatórios — Vendas por Fabricante',
    relatorios_estoque_quarentena: 'Relatórios — Estoque Disponível × Quarentena',
    relatorios_quarentena_erp: 'Relatórios — Estoque por Endereço',
    relatorios_cadastro_fiscal: 'Relatórios — Cadastro Fiscal - Produto',
    relatorios_produtos_erp: 'Relatórios — Produtos Cadastrados',
  };
  return labels[module] || module;
}
