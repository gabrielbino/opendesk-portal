import { useLocation } from 'wouter';
import { ReactNode } from 'react';
import PanelHeader from '@/components/PanelHeader';
import { cn } from "@/lib/utils";
import { PAGE_CONTAINER } from "@/components/pageContainer";

export interface SubmodulePageProps {
  /** Título do submódulo */
  title: string;
  /** Subtítulo/descrição (opcional) */
  subtitle?: string;
  /** Ícone do submódulo */
  icon: ReactNode;
  /** Gradiente do ícone (ex: "from-emerald-500 to-emerald-600") */
  iconGradient?: string;
  /** Rota de retorno ao hub do módulo pai */
  backPath: string;
  /** Label do botão de voltar (ex: "Administração") */
  backLabel: string;
  /** Conteúdo principal da página */
  children: ReactNode;
  /** Ações extras no header (botões, filtros) */
  headerActions?: ReactNode;
  /**
   * Sobrepõe o destino do "Voltar" por uma ação própria — para telas **mestre-detalhe**, onde a
   * lista e o editor moram na MESMA rota. Sem isto, o editor precisaria de um segundo botão de
   * voltar no corpo, e a tela passaria a ter duas setas dizendo coisas diferentes.
   *
   * Quando ausente, o comportamento é o de sempre: navegar para `backPath`.
   */
  onBack?: () => void;
}

/**
 * SubmodulePage — Template reutilizável para páginas de submódulos independentes.
 *
 * Renderiza sob a barra global: um PanelHeader (voltar ao hub pai + ícone/título + ações) e o
 * conteúdo, tudo no container de largura padrão (max-w-7xl…), igual aos demais painéis.
 *
 * Uso:
 * ```tsx
 * <SubmodulePage
 *   title="Saúde do Sistema"
 *   subtitle="Monitoramento de performance e integridade"
 *   icon={<Activity size={20} />}
 *   iconGradient="from-emerald-500 to-emerald-600"
 *   backPath="/admin"
 *   backLabel="Administração"
 * >
 *   {/* conteúdo específico do submódulo *\/}
 * </SubmodulePage>
 * ```
 */
export default function SubmodulePage({
  title,
  subtitle,
  icon,
  iconGradient = 'from-indigo-600 to-indigo-700',
  backPath,
  backLabel,
  children,
  headerActions,
  onBack,
}: SubmodulePageProps) {
  const [, setLocation] = useLocation();

  return (
    <div className="min-h-screen w-full bg-[var(--background)]">
      <div className={cn(PAGE_CONTAINER, "space-y-6")}>
        <PanelHeader
          onBack={onBack ?? (() => setLocation(backPath))}
          backLabel={backLabel}
          icon={icon}
          iconBoxClassName={iconGradient}
          title={title}
          subtitle={subtitle}
          actions={headerActions}
        />
        {children}
      </div>
    </div>
  );
}
