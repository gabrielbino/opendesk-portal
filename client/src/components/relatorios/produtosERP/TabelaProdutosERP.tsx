import { useEffect, useMemo, useRef } from "react";

import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";
import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import { useLarguraColunas } from "@/hooks/useLarguraColunas";
import { cn } from "@/lib/utils";
import {
  COLUNAS_OCULTAS_PADRAO,
  COLUNAS_PRODUTOS,
  textoDaColunaProduto,
  type ProdutoERP,
} from "@shared/produtosERP";
import { contarColunasFiltradas, type FiltroColunas, type LarguraColunas } from "@shared/tabelaColunas";

export type OrdemProdutos = { key: string; dir: "asc" | "desc" };

/** Colunas de texto longo: truncam com "…" dentro da largura (texto inteiro no hover). */
const TRUNCA = new Set(["descricao", "fabricante", "linha", "principio", "descricaoComercial", "descricaoGenerica"]);

/**
 * Grade do relatório Produtos ERP no "modo Excel" do projeto: ordenar · filtrar (funil nas colunas
 * categóricas) · ajustar largura · mover, ocultar e destacar colunas (salvo no navegador). O pai entrega
 * as linhas JÁ filtradas, ordenadas e paginadas, e a base ANTES dos funis (`base`) para as opções e a
 * contagem por faceta. Avisa o pai das colunas visíveis, na ordem da tela — é o que Excel e PDF levam.
 */
export default function TabelaProdutosERP({
  linhas,
  base,
  ordem,
  onOrdenar,
  filtros,
  onFiltros,
  onColunas,
}: {
  linhas: ProdutoERP[];
  base: ProdutoERP[];
  ordem: OrdemProdutos;
  onOrdenar: (key: string) => void;
  filtros: FiltroColunas;
  onFiltros: (f: FiltroColunas) => void;
  onColunas: (chaves: string[]) => void;
}) {
  const padroes = useMemo<LarguraColunas>(
    () => Object.fromEntries(COLUNAS_PRODUTOS.map((c) => [c.key, c.largura])),
    [],
  );
  const col = useLarguraColunas("relatorios-produtos-erp", padroes, {
    rotulos: Object.fromEntries(COLUNAS_PRODUTOS.map((c) => [c.key, c.rotulo])),
    ocultasPadrao: COLUNAS_OCULTAS_PADRAO,
  });
  const exibidas = col.grade.ordenar(COLUNAS_PRODUTOS);

  const assinatura = exibidas.map((c) => c.key).join("|");
  const avisar = useRef(onColunas);
  avisar.current = onColunas;
  useEffect(() => avisar.current(assinatura.split("|").filter(Boolean)), [assinatura]);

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
                  <ColunaCabecalho<ProdutoERP>
                    coluna={c.key}
                    rotulo={c.rotulo}
                    align={c.align}
                    arraste={col.arraste}
                    grade={col.grade}
                    ordem={{ ativa: ordem.key === c.key, direcao: ordem.dir, onOrdenar: () => onOrdenar(c.key) }}
                    filtro={
                      c.filtravel
                        ? {
                            linhas: base,
                            valorDe: (p) => c.texto(p),
                            valorDaColuna: textoDaColunaProduto,
                            filtros,
                            onChange: onFiltros,
                          }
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
                        c.align === "center" && "text-center",
                        c.key === "codigo" && "font-mono",
                      )}
                    >
                      {TRUNCA.has(c.key) ? (
                        <p className="truncate" style={{ maxWidth: (col.larguras[c.key] ?? c.largura) - 16 }} title={texto}>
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
