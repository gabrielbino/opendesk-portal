import type { ReactNode } from "react";

/**
 * Moldura das telas de acesso do PORTAL DO CLIENTE (entrar, primeiro acesso, nova senha) — o mesmo
 * desenho do login dos colaboradores: painel da marca à esquerda a partir do `lg`, formulário num
 * cartão no mobile. O texto do painel fala com a farmácia, não com o colaborador.
 */
export default function MolduraAcessoCliente({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen w-full flex bg-[var(--background)]">
      <div className="hidden lg:flex lg:w-[45%] xl:w-1/2 relative overflow-hidden bg-gradient-to-br from-brand-dark via-brand via-65% to-brand-light flex-col justify-between p-10 xl:p-14">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute -top-20 -left-20 w-80 h-80 rounded-full bg-white/10" />
          <div className="absolute top-1/3 -right-16 w-64 h-64 rounded-full bg-white/10" />
          <div className="absolute -bottom-16 left-1/4 w-96 h-96 rounded-full bg-white/10" />
        </div>

        <img src="/logo-opendesk.svg" alt="OPENDESK" className="relative h-12 w-auto self-start object-contain xl:h-14" />

        <div className="relative space-y-6">
          <h1 className="text-white font-bold leading-tight" style={{ fontSize: "clamp(2rem, 3.5vw, 3rem)" }}>
            Portal do Cliente
          </h1>
          <p className="text-white/70 text-base leading-relaxed max-w-sm">
            Sua loja e a OpenDesk no mesmo lugar: documentos, contratos e campanhas sem precisar ligar ou
            mandar e-mail.
          </p>
        </div>

        <p className="relative text-white/50 text-xs">Acesso exclusivo para clientes OpenDesk</p>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center px-4 sm:px-8 py-10 min-h-screen">
        <img src="/logo-opendesk-dashboard.svg" alt="OPENDESK" className="lg:hidden mb-8 h-10 w-auto object-contain" />
        <div className="w-full max-w-sm rounded-2xl border border-border bg-surface-raised p-6 shadow-sm sm:max-w-md sm:p-7 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
          {children}
        </div>
      </div>
    </div>
  );
}
