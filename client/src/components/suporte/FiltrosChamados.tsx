import type { ReactNode } from "react";
import { Filter, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import MultiSelectFilter from "@/components/MultiSelectFilter";
import { contar } from "@/lib/plural";
import { cn } from "@/lib/utils";
import {
  contarFiltrosAtivos,
  definirFiltro,
  DIMENSOES_FILTRO,
  type DimensaoFiltro,
  type FiltrosChamado,
  type OpcaoFiltro,
} from "@shared/suporteFiltros";

export interface FiltrosChamadosBarProps {
  filtros: FiltrosChamado;
  onChange: (filtros: FiltrosChamado) => void;
  /** Opções por dimensão (do universo inteiro). Nulo/ausente enquanto carrega. */
  opcoes?: Record<DimensaoFiltro, OpcaoFiltro[]> | null;
  /**
   * Quais dimensões exibir, e em que ordem. Omitido = todas as do registro.
   * Serve para uma tela esconder um eixo que já está implícito nela.
   */
  dimensoes?: readonly DimensaoFiltro[];
  /**
   * Troca o rótulo de uma dimensão nesta tela. A MESMA coluna tem nomes diferentes conforme o
   * contexto — `assignedToId` é "Atendente" nos indicadores e "Responsável" na lista de chamados.
   * Preferi o override explícito a duplicar o registro só por causa de uma palavra.
   */
  rotulos?: Partial<Record<DimensaoFiltro, string>>;
  /** Filtro extra que não é multi-seleção (ex.: intervalo de datas), renderizado ao lado. */
  extra?: ReactNode;
  /** Há filtro extra ativo? Entra na contagem e habilita o "Limpar". */
  extraAtivo?: boolean;
  /** Chamado pelo "Limpar" junto com a limpeza das dimensões. */
  onLimparExtra?: () => void;
  className?: string;
}

/**
 * Barra de filtros de CHAMADO — usada pela lista da aba Chamados e pela visão geral dos
 * Indicadores.
 *
 * **Varre `DIMENSOES_FILTRO`** em vez de listar os filtros à mão: dimensão nova no registro
 * aparece nas DUAS telas sozinha, com rótulo e plural próprios. É o mesmo princípio do
 * `ITEM_COLUNAS` do precificador — um lugar para incluir, nenhum para esquecer.
 *
 * Mobile-first: os gatilhos empilham em coluna única no celular (`w-full` do
 * `MultiSelectFilter`) e viram uma linha que quebra no `sm:`. Os chips do que está ativo ficam
 * numa segunda linha, para a pessoa ver o recorte sem abrir cada popover — e cada chip remove o
 * seu valor num toque.
 */
export default function FiltrosChamadosBar({
  filtros,
  onChange,
  opcoes,
  dimensoes,
  rotulos,
  extra,
  extraAtivo = false,
  onLimparExtra,
  className,
}: FiltrosChamadosBarProps) {
  const exibidas = dimensoes
    ? DIMENSOES_FILTRO.filter((d) => dimensoes.includes(d.chave))
    : DIMENSOES_FILTRO;

  const rotuloDe = (chave: DimensaoFiltro, padrao: string) => rotulos?.[chave] ?? padrao;
  const ativos = contarFiltrosAtivos(filtros) + (extraAtivo ? 1 : 0);

  /** Chips do que está ativo: [dimensão, valor, rótulo legível]. */
  const chips = exibidas.flatMap((d) =>
    (filtros[d.chave] ?? []).map((valor) => ({
      dimensao: d.chave,
      valor,
      rotulo: opcoes?.[d.chave]?.find((o) => o.valor === valor)?.rotulo ?? valor,
      dimensaoRotulo: rotuloDe(d.chave, d.rotulo),
    })),
  );

  const remover = (dimensao: DimensaoFiltro, valor: string) =>
    onChange(
      definirFiltro(
        filtros,
        dimensao,
        (filtros[dimensao] ?? []).filter((v) => v !== valor),
      ),
    );

  const limparTudo = () => {
    onChange({});
    onLimparExtra?.();
  };

  return (
    <div className={cn("space-y-2.5", className)}>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Filter size={13} />
          Filtros
          {ativos > 0 && (
            <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-[11px] font-semibold text-teal-800 dark:bg-teal-950 dark:text-teal-100">
              {ativos}
            </span>
          )}
        </span>

        {exibidas.map((d) => (
          <MultiSelectFilter
            key={d.chave}
            label={rotuloDe(d.chave, d.rotulo)}
            pluralize={(n) => contar(n, d.singular, d.plural)}
            options={(opcoes?.[d.chave] ?? []).map((o) => ({ value: o.valor, label: o.rotulo }))}
            selected={new Set(filtros[d.chave] ?? [])}
            onToggle={(valor) => {
              const atuais = filtros[d.chave] ?? [];
              onChange(
                definirFiltro(
                  filtros,
                  d.chave,
                  atuais.includes(valor) ? atuais.filter((v) => v !== valor) : [...atuais, valor],
                ),
              );
            }}
            onClear={() => onChange(definirFiltro(filtros, d.chave, []))}
            triggerClassName="w-full sm:w-[150px]"
            emptyLabel="Nenhuma opção."
          />
        ))}

        {extra}

        {ativos > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={limparTudo}
            className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <X size={13} />
            Limpar
          </Button>
        )}
      </div>

      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button
              key={`${c.dimensao}:${c.valor}`}
              type="button"
              onClick={() => remover(c.dimensao, c.valor)}
              title={`Remover filtro ${c.dimensaoRotulo}: ${c.rotulo}`}
              className="group inline-flex max-w-full items-center gap-1 rounded-full border border-teal-200 bg-teal-50 py-0.5 pl-2 pr-1 text-xs text-teal-900 transition-colors hover:border-teal-300 hover:bg-teal-100 dark:border-teal-900 dark:bg-teal-950 dark:text-teal-100"
            >
              <span className="text-teal-600/80 dark:text-teal-400/80">{c.dimensaoRotulo}:</span>
              <span className="min-w-0 truncate font-medium">{c.rotulo}</span>
              <X size={12} className="shrink-0 opacity-50 group-hover:opacity-100" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
