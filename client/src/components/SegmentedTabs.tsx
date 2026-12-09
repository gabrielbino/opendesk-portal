import { ReactNode } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export interface SegmentedTabOption {
  value: string;
  /**
   * Texto da aba. Aceita `ReactNode` para o caso de **rótulo responsivo** — dois `<span>` com
   * `sm:hidden` / `hidden sm:inline` deixam a aba dizer "Ficha" em 375px e "Ficha técnica" no
   * desktop, sem precisar escolher entre truncar e estourar.
   */
  label: ReactNode;
  /** Ícone opcional (ex.: lucide) exibido antes do label. */
  icon?: ReactNode;
  /** Selo opcional exibido após o label (ex.: badge de alerta com contagem). */
  badge?: ReactNode;
  /**
   * Aba **indisponível**: não clicável, esmaecida, com o motivo no hover (`title`).
   * Passe o texto do motivo (ex.: "Em desenvolvimento") — string vazia/ausente = habilitada.
   */
  desabilitadaPorque?: string;
}

export interface SegmentedTabsProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SegmentedTabOption[];
  /** Classe extra do TabsList (ex.: ajustar o cap de largura no desktop). */
  className?: string;
}

const COLS: Record<number, string> = {
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
};

/**
 * SegmentedTabs — abas segmentadas PADRÃO do projeto (mobile-first).
 *
 * Sobre o `ui/tabs`, com: **full-width no mobile** (toque confortável, `py-2`) e cap
 * `sm:max-w-md` no desktop. Genérico — serve para região (SC/RS/Unificado) e para
 * qualquer eixo (ex.: Triagem/Pedidos/Histórico, com ícones). Use SEMPRE este componente
 * para filtros segmentados, em vez de repetir o markup do TabsList.
 */
export default function SegmentedTabs({ value, onValueChange, options, className }: SegmentedTabsProps) {
  return (
    <Tabs value={value} onValueChange={onValueChange}>
      <TabsList
        className={cn(
          "grid h-auto w-full gap-1 rounded-lg bg-slate-300 p-1 sm:max-w-sm",
          COLS[options.length] ?? "grid-cols-3",
          className,
        )}
      >
        {options.map((opt) => (
          <TabsTrigger
            key={opt.value}
            value={opt.value}
            disabled={Boolean(opt.desabilitadaPorque)}
            /* `title` no gatilho: o Radix mantém o elemento no DOM quando desabilitado, então o
               hover funciona e o operador entende POR QUE não pode clicar. */
            title={opt.desabilitadaPorque}
            /* `min-w-0`: a célula da grade é 1/N da largura, mas o gatilho nasce com
               `whitespace-nowrap` — sem isto, um rótulo longo VAZA por cima da aba vizinha (e do X
               da modal) em vez de caber. Com ele, o texto trunca. */
            className="min-w-0 rounded-md py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
          >
            {opt.icon}
            <span className="truncate">{opt.label}</span>
            {opt.badge}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
