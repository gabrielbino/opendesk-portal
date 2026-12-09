import { useEffect, useMemo, useRef } from "react";

import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";
import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import { useLarguraColunas } from "@/hooks/useLarguraColunas";
import { cn } from "@/lib/utils";
import type { DiaIso } from "@shared/datas";
import {
  COLUNAS_OCULTAS_PADRAO,
  COLUNAS_QUARENTENA,
  chaveDoLote,
  estaVencido,
  textoDaColunaQuarentena,
  type LoteQuarentena,
} from "@shared/quarentenaERP";
import { contarColunasFiltradas, type FiltroColunas, type LarguraColunas } from "@shared/tabelaColunas";

export type OrdemQuarentena = { key: string; dir: "asc" | "desc" };

/** Colunas de texto longo: truncam com "…" dentro da largura (texto inteiro no hover). */
const TRUNCA = new Set(["produto", "fabricante", "zona"]);

/**
 * Grade dos lotes do Estoque por Endereço no "modo Excel" do projeto: ordenar · filtrar (funil nas
 * colunas categóricas do registro) · ajustar largura · arrumar colunas. O pai entrega as linhas JÁ
 * filtradas e ordenadas, e a base ANTES dos funis (`base`) para as opções e a contagem por faceta.
 * Lote vencido ganha o vencimento em vermelho.
 */
export default function TabelaQuarentenaERP({
  linhas,
  base,
  hoje,
  ordem,
  onOrdenar,
  filtros,
  onFiltros,
  onColunas,
}: {
  linhas: LoteQuarentena[];
  base: LoteQuarentena[];
  hoje: DiaIso;
  ordem: OrdemQuarentena;
  onOrdenar: (key: string) => void;
  filtros: FiltroColunas;
  onFiltros: (f: FiltroColunas) => void;
  /** Colunas visíveis, na ordem da tela — o que a exportação leva. */
  onColunas: (chaves: string[]) => void;
}) {
  const padroes = useMemo<LarguraColunas>(
    () => Object.fromEntries(COLUNAS_QUARENTENA.map((c) => [c.key, c.largura])),
    [],
  );
  /* SEM colunas fixas (pedido do negócio, 26/11/2026): toda coluna se move e se oculta, inclusive
     Produto — aqui nenhuma coluna é congelada, então o cadeado não protegia nada além da ordem. */
  const col = useLarguraColunas("relatorios-quarentena-erp", padroes, {
    rotulos: Object.fromEntries(COLUNAS_QUARENTENA.map((c) => [c.key, c.rotulo])),
    ocultasPadrao: COLUNAS_OCULTAS_PADRAO,
  });
  const exibidas = col.grade.ordenar(COLUNAS_QUARENTENA);

  /* A planilha sai como a grade está: avisa o pai da ordem e das colunas visíveis. */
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
                  <ColunaCabecalho<LoteQuarentena>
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
                            valorDe: (l) => c.texto(l),
                            valorDaColuna: textoDaColunaQuarentena,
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
            {linhas.map((l, i) => {
              const vencido = estaVencido(l, hoje);
              return (
                <tr key={chaveDoLote(l)} style={{ backgroundColor: i % 2 === 0 ? "#ffffff" : "#f8fafc" }}>
                  {exibidas.map((c) => {
                    const texto = c.texto(l);
                    return (
                      <td
                        key={c.key}
                        {...col.propsDaColuna(c.key)}
                        className={cn(
                          "border-b border-slate-100 px-2 py-1.5 text-xs tabular-nums",
                          c.align === "right" && "text-right",
                          c.key === "codigo" && "font-mono",
                          c.key === "vencimento" && vencido && "font-medium text-red-600",
                        )}
                        title={c.key === "vencimento" && vencido ? "Lote vencido" : undefined}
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
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
