import { useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";

export interface SingleSelectOption {
  value: string;
  label: string;
}

export interface SingleSelectFilterProps {
  /** Ícone à esquerda do rótulo no botão (opcional). */
  icon?: ReactNode;
  /** Rótulo quando nada está selecionado. */
  label: string;
  options: SingleSelectOption[];
  /** Valor atual (controlado). */
  value: string;
  onChange: (value: string) => void;
  /** Prefixo do valor no gatilho (ex.: "Período: Últimos 30 dias"). */
  prefixo?: string;
  /** Campo de busca — ligue só com lista longa; em 4 opções é ruído. */
  busca?: boolean;
  searchPlaceholder?: string;
  emptyLabel?: string;
  align?: "start" | "center" | "end";
  /** Classe de largura/estilo do gatilho (default "w-full sm:w-auto" — 100% no mobile). */
  triggerClassName?: string;
  contentClassName?: string;
}

/**
 * Filtro de **escolha única** — o par do `MultiSelectFilter`, na MESMA linguagem visual
 * (gatilho `outline` de 32px, popover com `Command`, marcados no padrão do projeto).
 *
 * Existe porque um `<select>` nativo ao lado dos filtros do projeto salta aos olhos: altura,
 * tipografia e foco diferentes, e no Windows a lista abre com estilo do sistema. Para uma opção
 * só de cada vez, `MultiSelectFilter` não serve (checkbox sugere combinar) e o `SearchCombobox`
 * é grande demais (existe para milhares de clientes).
 *
 * Mobile-first: o gatilho ocupa a largura toda no celular e encolhe para o conteúdo no `sm:`.
 */
export default function SingleSelectFilter({
  icon,
  label,
  options,
  value,
  onChange,
  prefixo,
  busca = false,
  searchPlaceholder = "Buscar…",
  emptyLabel = "Nenhuma opção.",
  align = "end",
  triggerClassName = "w-full sm:w-auto",
  contentClassName = "w-56",
}: SingleSelectFilterProps) {
  const [aberto, setAberto] = useState(false);
  const atual = options.find((o) => o.value === value);

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("h-8 justify-between gap-1.5 text-xs", triggerClassName)}
        >
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
            {icon}
            {prefixo && <span className="text-muted-foreground">{prefixo}</span>}
            <span className="truncate font-medium">{atual?.label ?? label}</span>
          </span>
          <ChevronDown className="h-3 w-3 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className={cn(contentClassName, "p-0")} align={align}>
        <Command>
          {busca && <CommandInput placeholder={searchPlaceholder} className="text-xs" />}
          <CommandList>
            {busca && <CommandEmpty>{emptyLabel}</CommandEmpty>}
            {options.map((o) => (
              <CommandItem
                key={o.value}
                value={o.label}
                onSelect={() => {
                  onChange(o.value);
                  setAberto(false); // escolha única: escolher já encerra a interação
                }}
                className="cursor-pointer data-[selected=true]:bg-slate-100 data-[selected=true]:text-foreground"
              >
                <Check
                  className={cn(
                    "mr-2 h-3.5 w-3.5 shrink-0",
                    o.value === value ? "opacity-100 text-teal-600" : "opacity-0",
                  )}
                />
                <span className="flex-1 truncate">{o.label}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
