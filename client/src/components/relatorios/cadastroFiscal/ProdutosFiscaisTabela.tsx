import { useMemo } from "react";

import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";
import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import { useLarguraColunas } from "@/hooks/useLarguraColunas";
import { cn } from "@/lib/utils";
import { COLUNAS_FISCAL_TABELA, textoDaColuna, type ProdutoFiscal } from "@shared/cadastroFiscal";
import { contarColunasFiltradas, type FiltroColunas, type LarguraColunas } from "@shared/tabelaColunas";

export type OrdemFiscal = { key: string; dir: "asc" | "desc" };

/** Colunas de texto longo: truncam com "…" dentro da largura (texto inteiro no hover). */
const TRUNCA = new Set(["produto", "fabricante", "descricaoCt"]);

/**
 * Tabela do Cadastro Fiscal no "modo Excel" do projeto: ordenar · filtrar (funil só nas colunas
 * categóricas do registro) · ajustar largura. O pai entrega as linhas JÁ filtradas e ordenadas e o
 * universo inteiro (`todas`) para as opções do funil — lista que encolhe a cada marcação deixaria o
 * operador sem como voltar atrás.
 *
 * Só as colunas de `COLUNAS_FISCAL_TABELA`: com elas a grade cabe na largura padrão das páginas
 * SEM barra de rolagem (pedido do negócio, out/2026). O resto (EAN, CEST, origem) está na modal do
 * produto, aberta pelo código. Abaixo do `xl` o pai mostra cartões, não esta tabela.
 */
export default function ProdutosFiscaisTabela({
  linhas,
  todas,
  ordem,
  onOrdenar,
  filtros,
  onFiltros,
  onAbrir,
}: {
  linhas: ProdutoFiscal[];
  todas: ProdutoFiscal[];
  ordem: OrdemFiscal;
  onOrdenar: (key: string) => void;
  filtros: FiltroColunas;
  onFiltros: (f: FiltroColunas) => void;
  /** Abre a modal com TODAS as informações do produto. */
  onAbrir: (p: ProdutoFiscal) => void;
}) {
  const padroes = useMemo<LarguraColunas>(
    () => Object.fromEntries(COLUNAS_FISCAL_TABELA.map((c) => [c.key, c.largura])),
    [],
  );
  const col = useLarguraColunas("relatorios-cadastro-fiscal", padroes, { rotulos: Object.fromEntries(COLUNAS_FISCAL_TABELA.map((c) => [c.key, c.rotulo])) });
  const exibidas = col.grade.ordenar(COLUNAS_FISCAL_TABELA);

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
              {exibidas.map((c) => (
                <th key={c.key} {...col.propsDaColuna(c.key)} className="sticky top-0 z-30 bg-slate-900 px-2 py-2">
                  <ColunaCabecalho<ProdutoFiscal>
                    coluna={c.key}
                    rotulo={c.rotulo}
                    align={c.align}
                    arraste={col.arraste}
                    grade={col.grade}
                    ordem={{ ativa: ordem.key === c.key, direcao: ordem.dir, onOrdenar: () => onOrdenar(c.key) }}
                    filtro={
                      c.filtravel
                        ? { linhas: todas, valorDe: (p) => c.texto(p), valorDaColuna: textoDaColuna, filtros, onChange: onFiltros }
                        : undefined
                    }
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((p, i) => (
              <tr key={p.codigo} style={{ backgroundColor: i % 2 === 0 ? "#ffffff" : "#f8fafc" }}>
                {exibidas.map((c) => {
                  const texto = c.texto(p);
                  return (
                    <td
                      key={c.key}
                      {...col.propsDaColuna(c.key)}
                      className={cn(
                        "border-b border-slate-100 px-2 py-1.5 text-xs tabular-nums",
                        c.align === "right" && "text-right",
                        c.key === "prcRefFcia" && "font-medium text-red-600",
                      )}
                    >
                      {c.key === "codigo" ? (
                        <button
                          type="button"
                          onClick={() => onAbrir(p)}
                          className="font-mono text-sky-700 underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none"
                          title="Ver todas as informações do produto"
                        >
                          {texto}
                        </button>
                      ) : TRUNCA.has(c.key) ? (
                        <p
                          className="truncate"
                          style={{ maxWidth: (col.larguras[c.key] ?? c.largura) - 16 }}
                          title={texto}
                        >
                          {texto || "—"}
                        </p>
                      ) : (
                        texto || "—"
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
