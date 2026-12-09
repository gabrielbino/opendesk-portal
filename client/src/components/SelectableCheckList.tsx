import type { ReactNode } from "react";
import { Search } from "lucide-react";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";

/**
 * Lista de multi-seleção por CHECKBOX com busca — padrão do projeto para escolher usuários/contatos
 * em modais (destinatários, contatos WhatsApp, destinos…). Aplica o MESMO padrão do `MultiSelectFilter`:
 * os itens SELECIONADOS sobem para o topo ("Selecionados (N)") e o restante fica em "Outros", para
 * facilitar visualizar o que está marcado sem rolar a lista.
 *
 * Genérico (`T`): o consumidor passa os itens, como identificar/renderizar cada um e o estado de
 * seleção (controlado). A busca é interna e opcional (via `search`); há slots para um botão à direita
 * da busca (`search.right`) e um bloco logo abaixo dela (`belowSearch`, ex.: form "novo contato").
 */
export interface SelectableCheckListProps<T> {
  items: T[];
  getKey: (item: T) => string | number;
  isSelected: (item: T) => boolean;
  onToggle: (item: T) => void;
  /** Conteúdo à direita do checkbox (nome/e-mail, ícone + rótulo, etc.). */
  renderItem: (item: T) => ReactNode;
  /** Habilita a busca interna. `matches` decide se um item bate com a query. */
  search?: {
    query: string;
    onChange: (q: string) => void;
    matches: (item: T, q: string) => boolean;
    placeholder?: string;
    /** Slot à direita da caixa de busca (ex.: botão "Novo"). */
    right?: ReactNode;
  };
  /** Bloco renderizado logo abaixo da busca (ex.: formulário inline de novo contato). */
  belowSearch?: ReactNode;
  loading?: boolean;
  loadingLabel?: string;
  /** Mensagem quando não há itens a exibir (após a busca). */
  emptyLabel?: ReactNode;
  /** Altura máxima da área rolável (default `max-h-48`). */
  maxListHeight?: string;
  className?: string;
}

const HEADING = "px-3 pt-2 pb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground";

export default function SelectableCheckList<T>({
  items,
  getKey,
  isSelected,
  onToggle,
  renderItem,
  search,
  belowSearch,
  loading = false,
  loadingLabel = "Carregando…",
  emptyLabel = "Nada encontrado.",
  maxListHeight = "max-h-48",
  className,
}: SelectableCheckListProps<T>) {
  const q = search?.query.trim().toLowerCase() ?? "";
  const filtrados = search && q ? items.filter((it) => search.matches(it, q)) : items;
  const selecionados = filtrados.filter((it) => isSelected(it));
  const naoSelecionados = filtrados.filter((it) => !isSelected(it));
  const temSelecionados = selecionados.length > 0;

  const linha = (item: T) => (
    <label
      key={getKey(item)}
      className="flex cursor-pointer items-center gap-2.5 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/50"
    >
      <Checkbox checked={isSelected(item)} onCheckedChange={() => onToggle(item)} />
      {renderItem(item)}
    </label>
  );

  return (
    <div className={cn("rounded-lg border", className)}>
      {search && (
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <div className="relative flex-1">
            <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search.query}
              onChange={(e) => search.onChange(e.target.value)}
              placeholder={search.placeholder ?? "Buscar…"}
              className="h-8 border-0 pl-6 text-xs shadow-none focus-visible:ring-0"
            />
          </div>
          {search.right}
        </div>
      )}

      {belowSearch}

      <div className={cn("overflow-y-auto", maxListHeight)}>
        {loading && <p className="px-3 py-3 text-xs text-muted-foreground">{loadingLabel}</p>}
        {!loading && filtrados.length === 0 && (
          <p className="px-3 py-3 text-xs text-muted-foreground">{emptyLabel}</p>
        )}
        {!loading && temSelecionados && (
          <>
            <p className={HEADING}>Selecionados ({selecionados.length})</p>
            {selecionados.map(linha)}
          </>
        )}
        {!loading && naoSelecionados.length > 0 && (
          <>
            {temSelecionados && <p className={HEADING}>Outros</p>}
            {naoSelecionados.map(linha)}
          </>
        )}
      </div>
    </div>
  );
}
