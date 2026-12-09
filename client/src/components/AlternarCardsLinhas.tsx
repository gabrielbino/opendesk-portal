import { useState } from "react";
import { LayoutGrid, Rows3 } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * **Cards | Linhas** — a alternância de visualização dos painéis (subiu do Monitoramento no 2º
 * consumidor, Credores Parceiros). A escolha é por PESSOA e por tela, no `localStorage`: é preferência
 * visual, e quem prefere linhas não quer reescolher a cada visita.
 */
export type FormatoLista = "cards" | "linhas";

/** A escolha guardada para a tela `chave` (ex.: `"infraestrutura:formato"`), com `padrao` na falta. */
export function useFormatoLista(chave: string, padrao: FormatoLista = "cards"): [FormatoLista, (f: FormatoLista) => void] {
  const [formato, setFormatoState] = useState<FormatoLista>(() => {
    try {
      const salvo = localStorage.getItem(chave);
      return salvo === "cards" || salvo === "linhas" ? salvo : padrao;
    } catch {
      return padrao;
    }
  });
  const setFormato = (f: FormatoLista) => {
    setFormatoState(f);
    try {
      localStorage.setItem(chave, f);
    } catch {
      /* sem armazenamento (aba anônima, bloqueio): a escolha vale só nesta visita */
    }
  };
  return [formato, setFormato];
}

const OPCOES = [
  { valor: "cards", rotulo: "Cards", Icone: LayoutGrid },
  { valor: "linhas", rotulo: "Linhas", Icone: Rows3 },
] as const;

export default function AlternarCardsLinhas({
  valor,
  onChange,
  className,
}: {
  valor: FormatoLista;
  onChange: (f: FormatoLista) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex shrink-0 rounded-lg border bg-card p-0.5", className)} role="group" aria-label="Visualização">
      {OPCOES.map(({ valor: v, rotulo, Icone }) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={valor === v}
          title={`Ver em ${rotulo.toLowerCase()}`}
          className={cn(
            "flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition",
            valor === v ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icone className="h-3.5 w-3.5" />
          <span>{rotulo}</span>
        </button>
      ))}
    </div>
  );
}
