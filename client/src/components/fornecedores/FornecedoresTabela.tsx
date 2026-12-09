import { useMemo } from "react";

import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL, LINHA_MARCADA_FILETE, fundoDaLinha } from "@/components/dataTable";
import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import { useLarguraColunas } from "@/hooks/useLarguraColunas";
import { semSelecaoDeTexto, type RangeSelection } from "@/hooks/useRangeSelection";
import { cn } from "@/lib/utils";
import { CATEGORIAS_PRODUTO, ehMisto } from "@shared/fornecedoresClassificacao";
import { contarColunasFiltradas, type FiltroColunas } from "@shared/tabelaColunas";
import { CategoriaTag, brl, inteiro, textoFornecedor, type FornecedorLinha } from "./pecas";

export type Ordem = { key: string; dir: "asc" | "desc" };

const COLUNAS = [
  { key: "codFabricante", rotulo: "Código", largura: 80, align: "right" as const },
  { key: "fabricante", rotulo: "Fabricante", largura: 200, filtravel: true },
  { key: "fornecedor", rotulo: "Fornecedor", largura: 260 },
  { key: "categoria", rotulo: "Categoria", largura: 170, filtravel: true },
  { key: "porSugestao", rotulo: "Produtos pela sugestão do NCM", largura: 280 },
  { key: "produtos", rotulo: "Produtos", largura: 90, align: "right" as const },
  { key: "pendentes", rotulo: "Na curadoria", largura: 110, align: "right" as const },
  { key: "venda90d", rotulo: "Venda 90 dias", largura: 130, align: "right" as const },
];

const ROTULOS = Object.fromEntries(COLUNAS.map((c) => [c.key, c.rotulo]));
const ORDEM_CATEGORIAS = [...CATEGORIAS_PRODUTO.map((c) => c.valor), "SEM"] as const;

/** Classe da célula por coluna (alinhamento e cor contextual). */
function celulaClasse(key: string, f: FornecedorLinha): string {
  if (key === "codFabricante") return "text-right font-mono tabular-nums";
  if (key === "pendentes") return cn("text-right tabular-nums", f.pendentes > 0 ? "font-medium text-amber-700" : "text-slate-400");
  if (key === "produtos" || key === "venda90d") return "text-right tabular-nums";
  return "";
}

const ABREV: Record<string, string> = {
  MEDICAMENTO: "Med.",
  ALIMENTO_SUPLEMENTO: "Alim.",
  HIGIENE_BELEZA: "HB",
  CORRELATO: "Corr.",
  SEM: "Sem sug.",
};

/**
 * Fornecedores (um por código de fabricante) no modo Excel do projeto. A coluna "pela sugestão do
 * NCM" é o que denuncia o fornecedor MISTO (ex.: medicamento e suplemento): ali a categoria única
 * não basta e os produtos divergentes caem na curadoria. Clicar no fabricante abre a modal.
 */
export default function FornecedoresTabela({
  linhas,
  base,
  ordem,
  onOrdenar,
  filtros,
  onFiltros,
  onAbrir,
  selecao,
}: {
  linhas: FornecedorLinha[];
  /** Linhas ANTES dos filtros de coluna (busca e atalhos aplicados): o funil faz a faceta. */
  base: readonly FornecedorLinha[];
  ordem: Ordem;
  onOrdenar: (key: string) => void;
  filtros: FiltroColunas;
  onFiltros: (f: FiltroColunas) => void;
  onAbrir: (f: FornecedorLinha) => void;
  /** Ausente = só leitura (sem permissão de editar). */
  selecao?: RangeSelection<number>;
}) {
  const padroes = useMemo(() => Object.fromEntries(COLUNAS.map((c) => [c.key, c.largura])), []);
  const col = useLarguraColunas("fornecedores-classificacao", padroes, { rotulos: ROTULOS });
  const exibidas = col.grade.ordenar(COLUNAS);

  function celula(key: string, f: FornecedorLinha) {
    switch (key) {
      case "codFabricante":
        return f.codFabricante;
      case "fabricante":
        return (
          <button
            type="button"
            onClick={() => onAbrir(f)}
            className="block max-w-full truncate text-left font-medium text-sky-700 underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none"
            style={{ maxWidth: col.larguraDe("fabricante") - 16 }}
            title={`Abrir ${f.fabricante}`}
          >
            {f.fabricante || "—"}
          </button>
        );
      case "fornecedor":
        return (
          <p className="truncate" style={{ maxWidth: col.larguraDe("fornecedor") - 16 }} title={f.fornecedor}>
            {f.fornecedor || "—"}
          </p>
        );
      case "categoria":
        return <CategoriaTag categoria={f.categoria} />;
      case "porSugestao":
        return (
          <div className="flex flex-wrap items-center gap-1">
            {ORDEM_CATEGORIAS.filter((k) => f.porSugestao[k]).map((k) => (
              <span
                key={k}
                className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] tabular-nums text-slate-700"
                title={`${f.porSugestao[k]!.produtos} produtos · ${brl.format(f.porSugestao[k]!.venda)} em 90 dias`}
              >
                {ABREV[k]} {inteiro.format(f.porSugestao[k]!.produtos)}
              </span>
            ))}
            {ehMisto(f) && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">misto</span>}
          </div>
        );
      case "produtos":
        return inteiro.format(f.produtos);
      case "pendentes":
        return inteiro.format(f.pendentes);
      case "venda90d":
        return brl.format(f.venda90d);
      default:
        return null;
    }
  }

  return (
    <>
      <EstadoDaGrade
        colunasFiltradas={contarColunasFiltradas(filtros)}
        onLimparFiltros={() => onFiltros({})}
        larguraAjustada={col.ajustada}
        onRestaurarLarguras={col.restaurarTudo}
        grade={col.grade}
        filtros={filtros}
        className="mb-2 px-1"
      />
      <div ref={col.refDaTabela} className={cn(DATA_TABLE_SHELL, "max-h-[65vh]")}>
        <table className={DATA_TABLE_EL}>
          <thead>
            <tr className={DATA_TABLE_HEAD_ROW}>
              {selecao && (
                <th className="sticky top-0 z-30 w-9 bg-slate-900 px-2 py-2">
                  <input
                    type="checkbox"
                    aria-label="Marcar todos os exibidos"
                    checked={selecao.todasSelecionadas}
                    ref={(el) => {
                      if (el) el.indeterminate = selecao.algumaSelecionada;
                    }}
                    onChange={selecao.toggleAll}
                    className="h-3.5 w-3.5 cursor-pointer accent-teal-600"
                  />
                </th>
              )}
              {exibidas.map((c) => (
                <th key={c.key} {...col.propsDaColuna(c.key)} className="sticky top-0 z-30 bg-slate-900 px-2 py-2">
                  <ColunaCabecalho<FornecedorLinha>
                    coluna={c.key}
                    rotulo={c.rotulo}
                    align={c.align}
                    arraste={col.arraste}
                    grade={col.grade}
                    ordem={
                      c.key === "porSugestao"
                        ? undefined
                        : { ativa: ordem.key === c.key, direcao: ordem.dir, onOrdenar: () => onOrdenar(c.key) }
                    }
                    filtro={
                      c.filtravel
                        ? { linhas: base, valorDe: (f) => textoFornecedor(f, c.key), valorDaColuna: textoFornecedor, filtros, onChange: onFiltros }
                        : undefined
                    }
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((f, i) => {
              const marcado = selecao?.isSelected(f.codFabricante) ?? false;
              return (
              <tr key={f.codFabricante} style={{ backgroundColor: fundoDaLinha(i, marcado) }}>
                {selecao && (
                  <td className="w-9 border-b border-slate-100 px-2 py-1.5" style={marcado ? { boxShadow: LINHA_MARCADA_FILETE } : undefined}>
                    <input
                      type="checkbox"
                      aria-label={`Marcar ${f.fabricante}`}
                      checked={marcado}
                      onChange={() => undefined}
                      onMouseDown={semSelecaoDeTexto}
                      onClick={(e) => selecao.toggle(f.codFabricante, e.shiftKey)}
                      className="h-3.5 w-3.5 cursor-pointer accent-teal-600"
                      title="Shift+clique marca o intervalo"
                    />
                  </td>
                )}
                {exibidas.map((c) => (
                  <td key={c.key} {...col.propsDaColuna(c.key)} className={cn("border-b border-slate-100 px-2 py-1.5 text-xs", celulaClasse(c.key, f))}>
                    {celula(c.key, f)}
                  </td>
                ))}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
