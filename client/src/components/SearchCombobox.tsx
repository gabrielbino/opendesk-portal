import { useState, type ReactNode } from "react";
import { Check, ChevronsUpDown, Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

/**
 * Barra de pesquisa com dropdown de **escolha única** — o irmão single-select do
 * `MultiSelectFilter` (que é multi). Mesmo visual do seletor de grupos do Associativismo:
 * Popover + Command (cmdk), largura do gatilho, busca por código OU nome.
 *
 * Reutilizável em qualquer tela que precise "escolher UM registro de uma lista grande"
 * (solicitante, cliente, região, conta corrente, produto…). Mobile-first: gatilho full-width,
 * toque confortável, texto truncado em 1 linha.
 *
 * Busca **local** (padrão): o cmdk filtra as `options` recebidas.
 * Busca **no servidor**: passe `onSearchChange` — aí o filtro local é desligado e a lista exibida é
 * exatamente a que veio da API (evita filtrar duas vezes).
 */

/**
 * O valor é **número** por padrão (código do ERP: solicitante, cliente, conta corrente) mas aceita
 * `string` para listas cujo identificador é textual (ex.: a categoria de produto do Precificador).
 * O código à direita do item só aparece quando o valor É um número — um id de texto não é código.
 */
export interface SearchComboboxOption<V extends string | number = number> {
  value: V;
  label: string;
  /** Linha secundária (CNPJ, cidade, tipo…). Também entra na busca local. */
  detalhe?: string;
}

export interface SearchComboboxProps<V extends string | number = number> {
  options: SearchComboboxOption<V>[];
  value: V | null;
  onChange: (value: V, option: SearchComboboxOption<V>) => void;
  /** Texto do gatilho quando nada está escolhido. */
  placeholder?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  loading?: boolean;
  disabled?: boolean;
  /** Presente = busca no servidor (desliga o filtro local do cmdk). */
  onSearchChange?: (termo: string) => void;
  /** Ícone opcional à esquerda do gatilho. */
  icon?: ReactNode;
  className?: string;
  align?: "start" | "center" | "end";
}

export default function SearchCombobox<V extends string | number = number>({
  options,
  value,
  onChange,
  placeholder = "Selecione…",
  searchPlaceholder = "Buscar…",
  emptyLabel = "Nenhum resultado encontrado.",
  loading = false,
  disabled = false,
  onSearchChange,
  icon,
  className,
  align = "start",
}: SearchComboboxProps<V>) {
  const [open, setOpen] = useState(false);
  const selecionado = options.find((o) => o.value === value) ?? null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled || loading}
          className={cn("h-11 w-full justify-between font-normal sm:h-10", className)}
        >
          <span className="flex min-w-0 items-center gap-2">
            {icon}
            <span className={cn("truncate", !selecionado && "text-muted-foreground")}>
              {loading ? "Carregando…" : selecionado ? selecionado.label : placeholder}
            </span>
          </span>
          {loading ? (
            <Loader2 className="ml-2 h-4 w-4 shrink-0 animate-spin opacity-60" />
          ) : (
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          )}
        </Button>
      </PopoverTrigger>
      {/* Largura = a do gatilho. ⚠️ Sintaxe do Tailwind v4 é PARÊNTESES: `w-(--var)`.
          Com `w-[--var]` (v3) a classe não é gerada e o popover cai no `w-72` fixo do
          componente base — foi o que estourava o layout no celular. O `max-w` é o cinto de
          segurança: nunca passa da largura da tela, qualquer que seja o gatilho. */}
      <PopoverContent
        className="w-(--radix-popover-trigger-width) max-w-[calc(100vw-2rem)] p-0"
        align={align}
      >
        <Command shouldFilter={!onSearchChange}>
          <CommandInput placeholder={searchPlaceholder} onValueChange={onSearchChange} />
          <CommandList>
            <CommandEmpty>{emptyLabel}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={`${o.label} ${o.detalhe ?? ""} ${o.value}`}
                  onSelect={() => {
                    onChange(o.value, o);
                    setOpen(false);
                  }}
                >
                  <Check
                    className={cn(
                      "mr-2 h-4 w-4 shrink-0",
                      o.value === value ? "opacity-100 text-teal-600" : "opacity-0",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{o.label}</span>
                    {o.detalhe && (
                      <span className="block truncate text-xs text-muted-foreground">{o.detalhe}</span>
                    )}
                  </span>
                  {typeof o.value === "number" && (
                    <span className="ml-2 shrink-0 text-xs tabular-nums text-muted-foreground">
                      {o.value}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
