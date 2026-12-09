import { Factory } from "lucide-react";

import SelectableCheckList from "@/components/SelectableCheckList";
import { Button } from "@/components/ui/button";
import { contar } from "@/lib/plural";

export interface FabricanteOpcao {
  codigo: number;
  nome: string;
}

export interface EtapaFabricantesProps {
  fabricantes: FabricanteOpcao[];
  carregando: boolean;
  /** Códigos marcados (controlado pela página). */
  selecionados: Set<number>;
  onToggle: (codigo: number) => void;
  onMarcarTodos: () => void;
  onLimpar: () => void;
  busca: string;
  onBuscaChange: (v: string) => void;
}

/**
 * 1ª etapa: **quais fabricantes** compõem o relatório.
 *
 * Usa o `SelectableCheckList` — a lista de checkbox padrão do projeto, com busca e, sobretudo, com
 * os **marcados no topo** ("Selecionados (N)" · "Outros"), o mesmo padrão do `MultiSelectFilter`.
 * Com 138 fabricantes, conferir o que está marcado sem esse agrupamento significaria rolar a lista
 * inteira procurando caixinhas ligadas.
 *
 * ⚠️ **O Shift+clique saiu junto com a adoção** (set/2026). Não foi esquecimento: quando o item
 * marcado **pula para o topo**, a ordem exibida muda a cada clique, e um intervalo que se apoia na
 * ordem exibida passaria a selecionar um conjunto diferente do que o operador viu ao pressionar o
 * Shift. As duas ideias são boas e incompatíveis; entre "ver o que marquei" e "marcar em faixa",
 * numa lista de 138 nomes buscáveis, a primeira vale mais. "Todos" cobre o caso em lote.
 *
 * A lista é pequena e vai inteira ao navegador, então a busca é **local** — sem debounce nem ida ao
 * servidor, ao contrário dos 10 mil clientes do Formação de Preço.
 */
export default function EtapaFabricantes({
  fabricantes,
  carregando,
  selecionados,
  onToggle,
  onMarcarTodos,
  onLimpar,
  busca,
  onBuscaChange,
}: EtapaFabricantesProps) {
  const marcados = selecionados.size;
  /* "Todos os visíveis estão marcados?" — e não `marcados === fabricantes.length`, que compararia o
     total da seleção (global) com a lista FILTRADA: com uma busca ativa, cinco marcados quaisquer e
     cinco resultados fariam o botão virar "Limpar" por coincidência numérica. */
  const todosMarcados = fabricantes.length > 0 && fabricantes.every((f) => selecionados.has(f.codigo));

  return (
    <div className="space-y-2">
      <SelectableCheckList
        items={fabricantes}
        getKey={(f) => f.codigo}
        isSelected={(f) => selecionados.has(f.codigo)}
        onToggle={(f) => onToggle(f.codigo)}
        renderItem={(f) => (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <Factory className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate" title={f.nome}>
              {f.nome}
            </span>
            <span className="ml-auto shrink-0 tabular-nums text-xs text-muted-foreground">
              {f.codigo}
            </span>
          </span>
        )}
        search={{
          query: busca,
          onChange: onBuscaChange,
          /* Nome OU código: quem tem o código do ERP na mão chega mais rápido por ele. */
          matches: (f, q) => f.nome.toLowerCase().includes(q) || String(f.codigo).includes(q),
          placeholder: "Buscar fabricante",
          right: (
            <Button
              type="button"
              variant="outline"
              size="sm"
              /* `h-8` para casar com a caixa de busca do `SelectableCheckList`, que é h-8 — um
                 botão mais alto engordaria a faixa inteira. */
              className="h-8 shrink-0 text-xs"
              onClick={todosMarcados ? onLimpar : onMarcarTodos}
              disabled={carregando || fabricantes.length === 0}
            >
              {todosMarcados ? "Limpar" : "Todos"}
            </Button>
          ),
        }}
        loading={carregando}
        loadingLabel="Carregando fabricantes…"
        emptyLabel={`Nenhum fabricante encontrado para “${busca}”.`}
        maxListHeight="max-h-[46vh]"
      />

      <p className="text-xs text-muted-foreground">
        {marcados === 0
          ? "Marque ao menos um fabricante para continuar."
          : contar(marcados, "fabricante marcado", "fabricantes marcados")}
      </p>
    </div>
  );
}
