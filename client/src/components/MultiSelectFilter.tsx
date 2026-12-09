import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Checkbox } from "@/components/ui/checkbox";
import { ChevronDown } from "lucide-react";

/**
 * Filtro multi-seleção PADRÃO do projeto (Popover + Command com busca + Checkbox).
 *
 * Unifica o padrão que já aparecia inline em Superestocados, Validades Curtas e Pescador
 * (Comprador/Fornecedor). Use em qualquer painel que precise filtrar por uma lista de
 * rótulos com busca e opção "não atribuído". Mantém o estado FORA (controlado): o consumidor
 * guarda o `Set<string>` de selecionados e passa `onToggle`/`onClear`.
 *
 * Padrão do projeto (jul/2026): os itens SELECIONADOS sobem para o topo, num grupo
 * "Selecionados (N)", com o restante em "Outros" — facilita visualizar o que está marcado sem
 * rolar a lista. Mesmo comportamento do filtro de grupos do Associativismo.
 *
 * Ex.:
 *   <MultiSelectFilter icon={<Users …/>} label="Comprador"
 *     pluralize={(n) => contar(n, "comprador", "compradores")} options={compradores}
 *     selected={sel} onToggle={t} onClear={() => setSel(new Set())}
 *     naoAtribuido={{ value: SENTINELA, label: 'Não atribuído' }} />
 */
export interface MultiSelectOption {
  value: string;
  label: string;
  /**
   * Texto discreto à DIREITA do rótulo (ex.: a contagem de linhas daquele valor, no filtro por
   * coluna). Aditivo: quem não passa não vê diferença nenhuma.
   */
  hint?: string;
  /**
   * Segunda linha, discreta, ABAIXO do rótulo — para quando a opção precisa de mais informação do
   * que cabe numa linha (ex.: título de cobrança com a NF, o vencimento e o valor). O rótulo deixa de
   * disputar espaço com ela e aparece inteiro. Também entra na busca. Aditivo.
   */
  detalhe?: string;
}

export interface MultiSelectFilterProps {
  /** Ícone à esquerda do rótulo no botão (opcional). */
  icon?: ReactNode;
  /** Rótulo quando nada está selecionado (ex.: "Comprador"). */
  label: string;
  /** Rótulo quando há N selecionados (ex.: n => `${n} compradores`). */
  pluralize: (n: number) => string;
  /**
   * Opções a listar. `string` quando o rótulo JÁ É o valor (o caso original: nomes de comprador,
   * fornecedor…); `{ value, label }` quando valor e rótulo diferem — id de atendente/setor, por
   * exemplo, onde filtrar por nome quebraria em qualquer renomeação.
   */
  options: (string | MultiSelectOption)[];
  /** Conjunto atualmente selecionado (controlado pelo consumidor). */
  selected: Set<string>;
  /** Alterna uma opção. */
  onToggle: (value: string) => void;
  /** Limpa toda a seleção. */
  onClear: () => void;
  /**
   * Marca TODAS as opções (rodapé "Marcar todos"). Aditivo: só aparece em quem passa — num filtro
   * de recorte, marcar tudo equivale a não filtrar, então a maioria não precisa; serve onde a
   * seleção é o PARÂMETRO de uma consulta (ex.: as zonas do Estoque por Endereço).
   */
  onSelectAll?: () => void;
  /** Opção especial "não atribuído" no topo (valor sentinela + rótulo), quando aplicável. */
  naoAtribuido?: { value: string; label: string };
  searchPlaceholder?: string;
  emptyLabel?: string;
  /** Alinhamento do popover em relação ao gatilho (default "end"). */
  align?: "start" | "center" | "end";
  /** Classe de largura/estilo do gatilho (default "w-full sm:w-[180px]" — 100% no mobile). */
  triggerClassName?: string;
  /** Largura do popover (default w-64). */
  contentClassName?: string;
  /**
   * Gatilho alternativo. O padrão é o botão com rótulo + contagem, usado nas barras de filtro; o
   * **filtro por coluna** passa um ícone de funil, porque mora dentro do `<th>` e ali não há espaço
   * para rótulo. Trocar só o gatilho mantém UMA implementação da lista com busca e checkbox.
   */
  trigger?: ReactNode;
}

export default function MultiSelectFilter({
  icon,
  label,
  pluralize,
  options,
  selected,
  onToggle,
  onClear,
  onSelectAll,
  naoAtribuido,
  searchPlaceholder = "Buscar…",
  emptyLabel = "Nenhum item.",
  align = "end",
  triggerClassName = "w-full sm:w-[180px]",
  contentClassName = "w-64",
  trigger,
}: MultiSelectFilterProps) {
  // Normaliza para {value,label}: string vira value === label, então quem já usava o componente
  // com string[] não muda em nada.
  const opcoes: MultiSelectOption[] = options.map((o) =>
    typeof o === "string" ? { value: o, label: o } : o,
  );

  // Padrão do projeto: os SELECIONADOS sobem para o topo (grupo "Selecionados (N)"), o restante
  // fica em "Outros" — facilita ver o que está marcado sem rolar a lista. Mesmo padrão do Associativismo.
  const selecionadas = opcoes.filter((o) => selected.has(o.value));
  const naoSelecionadas = opcoes.filter((o) => !selected.has(o.value));
  const naoAtribSel = naoAtribuido ? selected.has(naoAtribuido.value) : false;
  // Cada grupo só aparece se tiver item (evita cabeçalho "Outros" sozinho quando só o "Não atribuído" está marcado).
  const temSelecionados = selecionadas.length > 0 || naoAtribSel;
  const temOutros = naoSelecionadas.length > 0 || (naoAtribuido != null && !naoAtribSel);

  const renderOpcao = (opt: MultiSelectOption) => (
    <CommandItem
      key={opt.value}
      /* `value` alimenta a BUSCA do Command — precisa ser o texto que se lê, não o id. */
      value={opt.detalhe ? `${opt.label} ${opt.detalhe}` : opt.label}
      onSelect={() => onToggle(opt.value)}
      className="cursor-pointer data-[selected=true]:bg-slate-100 data-[selected=true]:text-foreground"
    >
      <Checkbox
        checked={selected.has(opt.value)}
        className={`pointer-events-none mr-2 ${opt.detalhe ? "self-start mt-0.5" : ""}`}
      />
      {opt.detalhe ? (
        <span className="min-w-0 flex-1">
          <span className="block truncate">{opt.label}</span>
          <span className="block truncate text-[11px] text-slate-500">{opt.detalhe}</span>
        </span>
      ) : (
        <span className="flex-1 truncate">{opt.label}</span>
      )}
      {opt.hint && (
        <span className="ml-2 shrink-0 text-[11px] tabular-nums text-slate-400">{opt.hint}</span>
      )}
    </CommandItem>
  );

  const renderNaoAtribuido = () =>
    naoAtribuido ? (
      <CommandItem
        key="__nao_atribuido__"
        value={naoAtribuido.label}
        onSelect={() => onToggle(naoAtribuido.value)}
        className="cursor-pointer data-[selected=true]:bg-slate-100 data-[selected=true]:text-foreground"
      >
        <Checkbox checked={naoAtribSel} className="pointer-events-none mr-2" />
        <span className="flex-1 truncate text-slate-500">{naoAtribuido.label}</span>
      </CommandItem>
    ) : null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        {trigger ?? (
          <Button type="button" variant="outline" size="sm" className={`h-8 justify-between gap-1.5 text-xs ${triggerClassName}`}>
            <span className="inline-flex items-center gap-1.5 truncate">
              {icon}
              {selected.size === 0 ? label : pluralize(selected.size)}
            </span>
            <ChevronDown className="h-3 w-3 shrink-0 opacity-50" />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent className={`${contentClassName} p-0`} align={align}>
        <Command>
          <CommandInput placeholder={searchPlaceholder} className="text-xs" />
          <CommandList>
            <CommandEmpty>{emptyLabel}</CommandEmpty>
            {temSelecionados && (
              <CommandGroup heading={`Selecionados (${selected.size})`}>
                {naoAtribSel && renderNaoAtribuido()}
                {selecionadas.map(renderOpcao)}
              </CommandGroup>
            )}
            {temOutros && (
              <CommandGroup heading={temSelecionados ? "Outros" : undefined}>
                {!naoAtribSel && renderNaoAtribuido()}
                {naoSelecionadas.map(renderOpcao)}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
        {(selected.size > 0 || (onSelectAll && opcoes.length > 0)) && (
          <div className="flex items-center justify-between border-t border-slate-100">
            {selected.size > 0 ? (
              <button
                type="button"
                onClick={onClear}
                className="px-3 py-2 text-left text-[11px] text-slate-500 hover:text-slate-700"
              >
                Limpar ({selected.size})
              </button>
            ) : (
              <span />
            )}
            {onSelectAll && opcoes.length > 0 && selecionadas.length < opcoes.length && (
              <button
                type="button"
                onClick={onSelectAll}
                className="px-3 py-2 text-right text-[11px] font-medium text-teal-700 hover:text-teal-800"
              >
                Marcar todos ({opcoes.length})
              </button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
