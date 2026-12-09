import { useMemo } from "react";
import { Cross, Factory, FilterX, Layers, ListTree, Sparkles, Tags } from "lucide-react";

import MultiSelectFilter from "@/components/MultiSelectFilter";
import ToggleChip from "@/components/ToggleChip";
import { Button } from "@/components/ui/button";
import { contar } from "@/lib/plural";
import { MOTIVOS_PENDENCIA, type MotivoPendencia } from "@shared/fornecedoresClassificacao";
import type { FiltroColunas } from "@shared/tabelaColunas";
import { inteiro, opcoesComContagem, textoFornecedor, textoProduto, type FornecedorLinha, type ProdutoLinha } from "./pecas";

/** Motivo da fila ou "resolvido" (produto sem pendência) — o eixo dos chips de produto. */
export type FiltroMotivo = MotivoPendencia | "resolvido";

const ICONE = "h-3.5 w-3.5 shrink-0 text-muted-foreground";

/**
 * Filtro de barra ligado ao MESMO estado do funil da coluna (`FiltroColunas`, por texto exibido):
 * marcar aqui ou no cabeçalho da tabela é o mesmo gesto, e um sempre mostra o que o outro marcou.
 */
function FiltroDeColuna<T>({
  coluna,
  rotulo,
  plural,
  icone,
  linhas,
  valorDe,
  filtros,
  onFiltros,
}: {
  coluna: string;
  rotulo: string;
  plural: (n: number) => string;
  icone: React.ReactNode;
  /** A FACETA desta coluna: as linhas com os outros filtros aplicados (`linhasDaFaceta`). */
  linhas: readonly T[];
  valorDe: (l: T, coluna: string) => string;
  filtros: FiltroColunas;
  onFiltros: (f: FiltroColunas) => void;
}) {
  const selecao = filtros[coluna];
  const opcoes = useMemo(
    () => opcoesComContagem(linhas, (l) => valorDe(l, coluna), selecao),
    [linhas, valorDe, coluna, selecao],
  );
  const marcados = new Set(selecao ?? []);
  const semColuna = () => {
    const resto = { ...filtros };
    delete resto[coluna];
    return resto;
  };
  return (
    <MultiSelectFilter
      icon={icone}
      label={rotulo}
      pluralize={plural}
      options={opcoes}
      selected={marcados}
      onToggle={(v) => {
        const prox = new Set(marcados);
        if (prox.has(v)) prox.delete(v);
        else prox.add(v);
        onFiltros(prox.size ? { ...semColuna(), [coluna]: Array.from(prox) } : semColuna());
      }}
      onClear={() => onFiltros(semColuna())}
      searchPlaceholder={`Buscar ${rotulo.toLowerCase()}…`}
      align="start"
      triggerClassName="w-full sm:w-[190px]"
    />
  );
}

function Limpar({ ativo, onClick }: { ativo: boolean; onClick: () => void }) {
  if (!ativo) return null;
  return (
    <Button type="button" variant="ghost" size="sm" className="h-8 gap-1 text-xs text-muted-foreground" onClick={onClick}>
      <FilterX className="h-3.5 w-3.5" /> Limpar filtros
    </Button>
  );
}

/** Aba Fornecedores: categoria + recortes que pedem ação (mistos, com produto na curadoria). */
export function FiltrosFornecedores({
  facetas,
  contagemMistos,
  contagemCuradoria,
  filtros,
  onFiltros,
  soMistos,
  onSoMistos,
  soCuradoria,
  onSoCuradoria,
}: {
  /** Linhas de cada coluna filtrável, com os outros filtros aplicados. */
  facetas: Record<string, readonly FornecedorLinha[]>;
  /** Contagem de cada atalho com os demais filtros aplicados. */
  contagemMistos: number;
  contagemCuradoria: number;
  filtros: FiltroColunas;
  onFiltros: (f: FiltroColunas) => void;
  soMistos: boolean;
  onSoMistos: (v: boolean) => void;
  soCuradoria: boolean;
  onSoCuradoria: (v: boolean) => void;
}) {
  const ativo = Object.keys(filtros).length > 0 || soMistos || soCuradoria;
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <FiltroDeColuna
        coluna="categoria"
        rotulo="Categoria"
        plural={(n) => contar(n, "categoria", "categorias")}
        icone={<Tags className={ICONE} />}
        linhas={facetas.categoria ?? []}
        valorDe={textoFornecedor}
        filtros={filtros}
        onFiltros={onFiltros}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        <ToggleChip active={soMistos} onClick={() => onSoMistos(!soMistos)} title="A sugestão do NCM espalha os produtos em mais de uma categoria">
          <Layers className="h-3 w-3" /> Mistos <span className="tabular-nums opacity-80">{inteiro.format(contagemMistos)}</span>
        </ToggleChip>
        <ToggleChip active={soCuradoria} onClick={() => onSoCuradoria(!soCuradoria)} title="Fornecedores com produto que pede decisão">
          <Sparkles className="h-3 w-3" /> Com produto na curadoria <span className="tabular-nums opacity-80">{inteiro.format(contagemCuradoria)}</span>
        </ToggleChip>
      </div>
      <Limpar
        ativo={ativo}
        onClick={() => {
          onFiltros({});
          onSoMistos(false);
          onSoCuradoria(false);
        }}
      />
    </div>
  );
}

/**
 * Abas Curadoria e Produtos: chips de MOTIVO (o eixo de trabalho da fila, com contagem) + filtros
 * de categoria, sugestão, fabricante e — na aba Produtos — origem e tipo do medicamento.
 */
export function FiltrosProdutos({
  facetas,
  linhasDosMotivos,
  motivosDisponiveis,
  motivos,
  onMotivos,
  filtros,
  onFiltros,
  completo,
}: {
  /** Linhas de cada coluna filtrável, com os outros filtros aplicados. */
  facetas: Record<string, readonly ProdutoLinha[]>;
  /** Linhas para contar os atalhos de motivo: busca e colunas aplicadas, sem os motivos. */
  linhasDosMotivos: readonly ProdutoLinha[];
  motivosDisponiveis: readonly FiltroMotivo[];
  motivos: ReadonlySet<FiltroMotivo>;
  onMotivos: (m: Set<FiltroMotivo>) => void;
  filtros: FiltroColunas;
  onFiltros: (f: FiltroColunas) => void;
  /** Aba Produtos: mostra também Origem e Tipo do medicamento. */
  completo: boolean;
}) {
  const contagem = useMemo(() => {
    const n = new Map<FiltroMotivo, number>();
    for (const p of linhasDosMotivos) {
      if (p.pendencias.length === 0) n.set("resolvido", (n.get("resolvido") ?? 0) + 1);
      for (const m of p.pendencias) n.set(m, (n.get(m) ?? 0) + 1);
    }
    return n;
  }, [linhasDosMotivos]);
  const ativo = Object.keys(filtros).length > 0 || motivos.size > 0;
  const comuns = (coluna: string) => ({ coluna, linhas: facetas[coluna] ?? [], valorDe: textoProduto, filtros, onFiltros });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por motivo">
        {motivosDisponiveis.map((m) => (
          <ToggleChip
            key={m}
            active={motivos.has(m)}
            onClick={() => {
              const prox = new Set(motivos);
              if (prox.has(m)) prox.delete(m);
              else prox.add(m);
              onMotivos(prox);
            }}
          >
            {m === "resolvido" ? "Resolvido" : MOTIVOS_PENDENCIA[m]}
            <span className="tabular-nums opacity-80">{inteiro.format(contagem.get(m) ?? 0)}</span>
          </ToggleChip>
        ))}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <FiltroDeColuna rotulo="Categoria" plural={(n) => contar(n, "categoria", "categorias")} icone={<Tags className={ICONE} />} {...comuns("categoria")} />
        <FiltroDeColuna rotulo="Sugestão" plural={(n) => contar(n, "sugestão", "sugestões")} icone={<Sparkles className={ICONE} />} {...comuns("sugestao")} />
        <FiltroDeColuna rotulo="Fabricante" plural={(n) => contar(n, "fabricante", "fabricantes")} icone={<Factory className={ICONE} />} {...comuns("fabricante")} />
        {completo && (
          <>
            <FiltroDeColuna rotulo="Origem" plural={(n) => contar(n, "origem", "origens")} icone={<ListTree className={ICONE} />} {...comuns("origem")} />
            <FiltroDeColuna rotulo="Tipo med." plural={(n) => contar(n, "tipo", "tipos")} icone={<Cross className={ICONE} />} {...comuns("tipo")} />
          </>
        )}
        <Limpar
          ativo={ativo}
          onClick={() => {
            onFiltros({});
            onMotivos(new Set());
          }}
        />
      </div>
    </div>
  );
}
