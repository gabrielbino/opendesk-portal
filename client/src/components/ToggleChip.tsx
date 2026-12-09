import type { ReactNode } from "react";
import { Check, EyeOff } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Chip liga/desliga reutilizável — nasceu no Envio de Parcial e subiu para cá no 2º consumidor (os
 * filtros rápidos da Classificação de Fornecedores, nov/2026).
 *
 * Duas variantes, para gastar azul só onde ele significa algo:
 *  - `pick` (default): escolher algo POSITIVO (horários, áreas). Ativo = azul preenchido.
 *  - `exclude`: lista cujo normal é "todos incluídos" (RCAs, gerências). Aqui o azul seria um mar
 *    sem informação, então o INCLUÍDO fica neutro/discreto e o EXCLUÍDO ganha destaque âmbar com
 *    olho cortado — "a ausência é a informação" (mesmo princípio do selo "Zerado" do Rupturas).
 */
export interface ToggleChipProps {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
  variant?: "pick" | "exclude";
  size?: "sm" | "md";
}

export default function ToggleChip({ active, onClick, children, title, variant = "pick", size = "md" }: ToggleChipProps) {
  const pad = size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs";
  const icon = size === "sm" ? 11 : 12;

  const cls =
    variant === "exclude"
      ? active
        ? // incluído (normal) — discreto
          "border-border bg-muted/40 text-foreground hover:bg-muted"
        : // excluído — destaque âmbar + riscado
          "border-dashed border-amber-300 bg-amber-50 text-amber-700 line-through dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300"
      : active
        ? "border-primary bg-primary text-primary-foreground"
        : "border-border bg-muted/40 text-muted-foreground hover:bg-muted";

  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={cn("inline-flex items-center gap-1 rounded-md border font-medium transition-colors", pad, cls)}
    >
      {variant === "exclude" && !active && <EyeOff size={icon} className="shrink-0" />}
      {variant === "exclude" && active && <Check size={icon} className="shrink-0 opacity-50" />}
      {children}
    </button>
  );
}
