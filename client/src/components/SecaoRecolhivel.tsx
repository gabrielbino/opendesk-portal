import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Cartão de seção RECOLHÍVEL com resumo no cabeçalho — padrão para telas de configuração.
 *
 * Fechada, o cabeçalho mostra ícone + título + `resumo` (estado atual, ex.: "5 horários · 07h–19h"),
 * para o usuário conferir sem abrir. Aberta, revela os `children`. Mantém o estado por conta própria
 * (não controlado) com `defaultOpen`. Reutilizável por qualquer painel (não só o Envio de Parcial).
 */
export interface SecaoRecolhivelProps {
  icon?: ReactNode;
  title: string;
  /** Resumo do estado atual, visível no cabeçalho (fechado ou aberto). */
  resumo?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}

export default function SecaoRecolhivel({ icon, title, resumo, defaultOpen = false, children, className }: SecaoRecolhivelProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={cn("rounded-xl border border-border bg-card", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left sm:px-4"
      >
        {icon && <span className="shrink-0 text-muted-foreground [&>svg]:h-4 [&>svg]:w-4">{icon}</span>}
        <span className="shrink-0 text-sm font-semibold text-foreground">{title}</span>
        {resumo != null && (
          <span className="min-w-0 flex-1 truncate text-right text-[11px] text-muted-foreground sm:text-xs">{resumo}</span>
        )}
        <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="border-t border-border p-3 sm:p-4">{children}</div>}
    </div>
  );
}
