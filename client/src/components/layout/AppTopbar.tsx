import { useLocation } from "wouter";

import NotificationBell from "@/components/NotificationBell";
import UserMenu from "./UserMenu";

/**
 * Barra global (app bar) do portal — persistente em todas as telas autenticadas (via AppLayout).
 * Marca clicável → tela inicial · sino de notificações · menu do usuário. Não confundir com o
 * PanelHeader (cabeçalho contextual de cada página: voltar/título/ações).
 *
 * A marca é a **assinatura oficial** (`/logo-opendesk-dashboard.svg`), que já traz símbolo + "OpenDesk"
 * — por isso não há mais ícone montado em código nem o texto "OpenDesk" ao lado. "Portal Corporativo"
 * segue como complemento, só a partir do `md`.
 *
 * 🔜 Modo escuro: este arquivo é a versão para fundo claro (o SVG embute um PNG, então não dá para
 * recolorir por CSS). Quando o tema escuro entrar, aponte a variante escura aqui — é o único ponto
 * que renderiza a marca na área autenticada.
 */
export default function AppTopbar() {
  const [, setLocation] = useLocation();

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-[var(--background)]/95 backdrop-blur-md supports-[backdrop-filter]:bg-[var(--background)]/80">
      <div className="flex h-14 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => setLocation("/dashboard")}
          className="flex shrink-0 items-center gap-3 rounded-lg px-1 py-1 transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Ir para a tela inicial"
        >
          {/* Altura fixa e largura automática preservam a proporção da assinatura (~4,3:1).
              Um degrau menor no mobile para sobrar espaço ao sino + menu do usuário. */}
          <img
            src="/logo-opendesk-dashboard.svg"
            alt="OpenDesk"
            className="h-7 w-auto sm:h-8"
            /* Marca do topo: carrega junto com a tela, sem lazy. */
            fetchPriority="high"
            decoding="async"
          />
          <span className="hidden text-xs text-muted-foreground md:block">Portal Corporativo</span>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          <NotificationBell />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
