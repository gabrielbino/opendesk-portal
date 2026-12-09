/**
 * PermissionGuard - Componente para proteção de rotas por permissão de módulo.
 *
 * Verifica se o usuário autenticado tem permissão de leitura no módulo especificado.
 * Admins sempre têm acesso. Usuários sem permissão veem uma mensagem de acesso negado.
 *
 * Uso:
 * ```tsx
 * <PermissionGuard module={MODULES.SUPERESTOCADOS}>
 *   <SuperestocadosDashboard />
 * </PermissionGuard>
 * ```
 */
import { ReactNode } from 'react';
import { useAuth } from '@/_core/hooks/useAuth';
import { hasModulePermission, type Module } from '@shared/permissions';
import { ShieldX, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useLocation } from 'wouter';

interface PermissionGuardProps {
  /** Módulo que o usuário precisa ter permissão de leitura */
  module: Module;
  /**
   * Módulos ALTERNATIVOS que também liberam a rota (mesma ideia do `anyOf` do `SubmoduleConfig`).
   *
   * Serve para tela que hospeda mais de um submódulo: `/suporte` abriga Chamados **e**
   * Indicadores, então quem tem só `suporte_indicadores` precisa entrar — a tela é que decide o
   * que mostrar. ⚠️ Quem usa isto tem de **gatear o conteúdo por permissão lá dentro**, senão o
   * usuário entra e leva `FORBIDDEN` das consultas do submódulo que não tem.
   */
  anyOf?: Module[];
  /** Conteúdo protegido */
  children: ReactNode;
  /** Rota de fallback ao clicar "Voltar" (default: /dashboard) */
  fallbackPath?: string;
}

/** A tela de recusa, a mesma para falta de permissão e para falta de papel de admin. */
function AcessoNegado({ motivo, fallbackPath }: { motivo: string; fallbackPath: string }) {
  const [, navigate] = useLocation();
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[var(--background)]">
      <div className="max-w-md px-6 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-100 dark:bg-red-500/15">
          <ShieldX size={32} className="text-red-600" />
        </div>
        <h2 className="mb-2 text-xl font-bold text-foreground">Acesso negado</h2>
        <p className="mb-6 text-muted-foreground">{motivo}</p>
        <Button variant="outline" onClick={() => navigate(fallbackPath)} className="gap-2">
          <ArrowLeft size={16} />
          Voltar ao portal
        </Button>
      </div>
    </div>
  );
}

export function PermissionGuard({ module, anyOf, children, fallbackPath = '/dashboard' }: PermissionGuardProps) {
  const { user } = useAuth();

  // Admin tem acesso total
  if (user?.role === 'admin') {
    return <>{children}</>;
  }

  // Verificar permissão de leitura no módulo (ou em qualquer um dos alternativos)
  const liberado =
    hasModulePermission(user, module) || (anyOf ?? []).some((m) => hasModulePermission(user, m));
  if (!liberado) {
    return (
      <AcessoNegado
        motivo="Você não tem permissão para acessar este módulo. Entre em contato com o administrador para solicitar acesso."
        fallbackPath={fallbackPath}
      />
    );
  }

  return <>{children}</>;
}

/**
 * Guarda das telas de **Administração**.
 *
 * As rotas `/admin/*` usavam só `ProtectedRoute`, que exige sessão e mais nada — a proteção real
 * ficava por conta de cada endpoint conferir `role === 'admin'`. Isso deixa dois problemas: quando
 * um endpoint esquece a checagem, não há segunda camada (foi o caso dos **comunicados**, em que
 * qualquer funcionário publicava aviso no portal inteiro); e mesmo com todos os endpoints
 * corretos, quem não é admin abre a tela, preenche o formulário e só descobre no Salvar.
 *
 * Atenção: isto NÃO substitui a checagem no endpoint — guarda de tela é conveniência, não segurança;
 * quem chama a API direto não passa por aqui. As duas camadas existem para coisas diferentes.
 */
export function AdminGuard({ children, fallbackPath = '/dashboard' }: { children: ReactNode; fallbackPath?: string }) {
  const { user } = useAuth();

  if (user?.role !== 'admin') {
    return (
      <AcessoNegado
        motivo="Esta área é restrita aos administradores do portal."
        fallbackPath={fallbackPath}
      />
    );
  }

  return <>{children}</>;
}
