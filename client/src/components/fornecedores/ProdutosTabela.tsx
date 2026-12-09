import { useMemo } from "react";

import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL, LINHA_MARCADA_FILETE, fundoDaLinha } from "@/components/dataTable";
import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import { useLarguraColunas } from "@/hooks/useLarguraColunas";
import { semSelecaoDeTexto, type RangeSelection } from "@/hooks/useRangeSelection";
import { cn } from "@/lib/utils";
import { MOTIVOS_PENDENCIA, ROTULO_ORIGEM, rotuloTipo } from "@shared/fornecedoresClassificacao";
import { contarColunasFiltradas, type FiltroColunas } from "@shared/tabelaColunas";
import type { Ordem } from "./FornecedoresTabela";
import { CategoriaTag, brl, textoProduto, type ProdutoLinha } from "./pecas";

const COLUNAS = [
  { key: "codigo", rotulo: "Código", largura: 80, align: "right" as const },
  { key: "descricao", rotulo: "Produto", largura: 300 },
  { key: "fabricante", rotulo: "Fabricante", largura: 160, filtravel: true },
  { key: "categoria", rotulo: "Categoria", largura: 170, filtravel: true },
  { key: "sugestao", rotulo: "Sugestão (NCM)", largura: 170, filtravel: true },
  { key: "tipo", rotulo: "Tipo med.", largura: 100, filtravel: true },
  { key: "genericoSimilar", rotulo: "Gen. e Sim.", largura: 100, filtravel: true },
  /* Sem funil: um produto pode ter dois motivos, e o filtro por motivo é a fileira de chips acima. */
  { key: "pendencias", rotulo: "Pendência", largura: 240 },
  { key: "venda90d", rotulo: "Venda 90 dias", largura: 120, align: "right" as const },
];

const td = "border-b border-slate-100 px-2 py-1.5 text-xs";
const ROTULOS = Object.fromEntries(COLUNAS.map((c) => [c.key, c.rotulo]));

function classeDaCelula(key: string, p: ProdutoLinha): string {
  if (key === "codigo") return "text-right font-mono tabular-nums";
  if (key === "venda90d") return "text-right tabular-nums";
  if (key === "tipo") return "text-slate-600";
  if (key === "genericoSimilar")
    return p.genericoSimilar === true ? "text-emerald-700" : p.genericoSimilar === false ? "text-slate-500" : "text-slate-300";
  return "";
}

/**
 * Produtos com a categoria em vigor, de onde ela veio e o que falta decidir. Serve a aba Curadoria
 * (só pendentes) e a aba Produtos (todos) — a mesma tabela, a mesma seleção com Shift+clique.
 * `selecao` ausente = só leitura (sem permissão de editar).
 */
export default function ProdutosTabela({
  id,
  linhas,
  base,
  ordem,
  onOrdenar,
  filtros,
  onFiltros,
  selecao,
}: {
  /** Chave das larguras salvas (cada aba guarda as suas). */
  id: string;
  /** Linhas DA PÁGINA, já filtradas e ordenadas. */
  linhas: ProdutoLinha[];
  /** Universo da aba, para as opções do funil. */
  /** Linhas ANTES dos filtros de coluna (busca e atalhos aplicados): o funil faz a faceta. */
  base: readonly ProdutoLinha[];
  ordem: Ordem;
  onOrdenar: (key: string) => void;
  filtros: FiltroColunas;
  onFiltros: (f: FiltroColunas) => void;
  selecao?: RangeSelection<number> & { idsDaPagina: number[] };
}) {
  const padroes = useMemo(() => Object.fromEntries(COLUNAS.map((c) => [c.key, c.largura])), []);
  const col = useLarguraColunas(id, padroes, { rotulos: ROTULOS });
  const exibidas = col.grade.ordenar(COLUNAS);

  function celula(key: string, p: ProdutoLinha) {
    const trunca = (texto: string, titulo = texto) => (
      <p className="truncate" style={{ maxWidth: col.larguraDe(key) - 16 }} title={titulo}>
        {texto}
      </p>
    );
    switch (key) {
      case "codigo":
        return p.codigo;
      case "descricao":
        return trunca(p.descricao);
      case "fabricante":
        return trunca(p.fabricante || "—", p.fornecedor || p.fabricante);
      case "categoria":
        return (
          <div className="flex min-w-0 items-center gap-1.5">
            <CategoriaTag categoria={p.categoria} />
            {p.origem && (
              <span
                className={cn("shrink-0 text-[10px]", p.origem === "curadoria" ? "font-medium text-teal-700" : "text-slate-400")}
                title={p.decididoPor ? `Decidido por ${p.decididoPor}` : ROTULO_ORIGEM[p.origem]}
              >
                {p.origem === "curadoria" ? "curadoria" : p.origem === "fornecedor_ncm" ? "forn.+NCM" : "forn."}
              </span>
            )}
          </div>
        );
      case "sugestao":
        return (
          <span title={p.sugestao.motivo}>
            <CategoriaTag
              categoria={p.sugestao.categoria}
              vazio="Sem sugestão"
              className={p.sugestao.categoria && p.sugestao.categoria !== p.categoria ? "ring-2" : "opacity-70"}
            />
          </span>
        );
      case "tipo":
        return p.tipo ? rotuloTipo(p.tipo) : "—";
      case "genericoSimilar":
        return p.genericoSimilar == null ? "—" : p.genericoSimilar ? "Sim" : "Não";
      case "pendencias":
        return p.pendencias.length === 0 ? (
          <span className="text-slate-400">Resolvido</span>
        ) : (
          <p className="truncate text-amber-800" style={{ maxWidth: col.larguraDe(key) - 16 }} title={textoProduto(p, "pendencias")}>
            {p.pendencias.map((m) => MOTIVOS_PENDENCIA[m]).join(" · ")}
          </p>
        );
      case "venda90d":
        return brl.format(p.venda90d);
      default:
        return null;
    }
  }
  const todosDaPagina = !!selecao && selecao.idsDaPagina.length > 0 && selecao.idsDaPagina.every((c) => selecao.isSelected(c));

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
                    aria-label="Marcar a página"
                    checked={todosDaPagina}
                    onChange={() => {
                      for (const c of selecao.idsDaPagina) if (selecao.isSelected(c) === todosDaPagina) selecao.toggle(c);
                    }}
                    className="h-3.5 w-3.5 accent-teal-600"
                  />
                </th>
              )}
              {exibidas.map((c) => (
                <th key={c.key} {...col.propsDaColuna(c.key)} className="sticky top-0 z-30 bg-slate-900 px-2 py-2">
                  <ColunaCabecalho<ProdutoLinha>
                    coluna={c.key}
                    rotulo={c.rotulo}
                    align={c.align}
                    arraste={col.arraste}
                    grade={col.grade}
                    ordem={{ ativa: ordem.key === c.key, direcao: ordem.dir, onOrdenar: () => onOrdenar(c.key) }}
                    filtro={
                      c.filtravel
                        ? { linhas: base, valorDe: (p) => textoProduto(p, c.key), valorDaColuna: textoProduto, filtros, onChange: onFiltros }
                        : undefined
                    }
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((p, i) => {
              const marcado = selecao?.isSelected(p.codigo) ?? false;
              const fundo = fundoDaLinha(i, marcado);
              return (
                <tr key={p.codigo} style={{ backgroundColor: fundo }}>
                  {selecao && (
                    <td className={cn(td, "w-9")} style={marcado ? { boxShadow: LINHA_MARCADA_FILETE } : undefined}>
                      <input
                        type="checkbox"
                        aria-label={`Marcar ${p.descricao}`}
                        checked={marcado}
                        onChange={() => undefined}
                        onMouseDown={semSelecaoDeTexto}
                        onClick={(e) => selecao.toggle(p.codigo, e.shiftKey)}
                        className="h-3.5 w-3.5 cursor-pointer accent-teal-600"
                        title="Shift+clique marca o intervalo"
                      />
                    </td>
                  )}
                  {exibidas.map((c) => (
                    <td key={c.key} {...col.propsDaColuna(c.key)} className={cn(td, classeDaCelula(c.key, p))}>
                      {celula(c.key, p)}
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
