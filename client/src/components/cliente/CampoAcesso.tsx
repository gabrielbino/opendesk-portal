import { useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** Classe dos campos das telas de acesso — a mesma do login dos colaboradores. */
const CAMPO =
  "w-full pl-9 py-2.5 rounded-lg border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-ring transition-all";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "className"> & {
  rotulo: string;
  icone: LucideIcon;
  /** Texto abaixo do campo; vermelho quando `erro`. */
  dica?: string | null;
  erro?: boolean;
  /** Campo de senha ganha o botão de mostrar/esconder. */
  senha?: boolean;
  className?: string;
};

/**
 * Campo das telas de acesso do PORTAL DO CLIENTE: rótulo, ícone à esquerda, dica abaixo e, no de
 * senha, o olho de mostrar. Um componente só para as quatro telas não divergirem entre si.
 */
export default function CampoAcesso({ rotulo, icone: Icone, dica, erro, senha, className, type, ...input }: Props) {
  const [mostrar, setMostrar] = useState(false);
  return (
    <div>
      <label className="block text-sm font-medium text-foreground mb-1.5">{rotulo}</label>
      <div className="relative">
        <Icone size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input
          {...input}
          type={senha ? (mostrar ? "text" : "password") : type}
          className={cn(CAMPO, senha ? "pr-10" : "pr-4", className)}
        />
        {senha && (
          <button
            type="button"
            onClick={() => setMostrar((v) => !v)}
            aria-label={mostrar ? "Esconder senha" : "Mostrar senha"}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
          >
            {mostrar ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        )}
      </div>
      {dica && (
        <p className={cn("mt-1 text-xs", erro ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}>{dica}</p>
      )}
    </div>
  );
}

/** Botão principal das telas de acesso, com o estado de "enviando". */
export function BotaoAcesso({
  carregando,
  textoCarregando,
  children,
  disabled,
}: {
  carregando: boolean;
  textoCarregando: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={disabled || carregando}
      className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 active:scale-[0.98] disabled:opacity-60 transition-all shadow-sm mt-2"
    >
      {carregando ? (
        <>
          <div className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
          {textoCarregando}
        </>
      ) : (
        children
      )}
    </button>
  );
}
