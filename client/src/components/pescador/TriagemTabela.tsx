import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import { RotateCcw } from "lucide-react";

import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { VencimentoTag } from "@/components/VencimentoTag";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL, LINHA_MARCADA_FILETE, fundoDaLinha } from "@/components/dataTable";
import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import { ATRIBUTO_COLUNA, ATRIBUTO_DESTAQUE, useLarguraColunas } from "@/hooks/useLarguraColunas";
import { semSelecaoDeTexto, type RangeSelection } from "@/hooks/useRangeSelection";
import { cn } from "@/lib/utils";
import { diasEntre, formatarDataBrCurta, hojeSP } from "@shared/datas";
import {
  FUNIS_TRIAGEM,
  simularLinha,
  type ColunaComFunil,
  type OpcaoFunil,
  type OrdenavelTriagem,
  type PremissaOverrides,
} from "@shared/pescadorTriagem";
import { contarColunasFiltradas, type FiltroColunas } from "@shared/tabelaColunas";
import type { AppRouter } from "../../../../server/routers";
import { brl, corMc, dec, intFmt, pct } from "./formatos";
import {
  DIAS_JANELA,
  LARGURA_MINIMA_CONGELAR,
  PESCADOR_SELECTION_WIDTH,
  buildPescadorStickyLayout,
  colunaDoDia,
  getPescadorFrozenKeys,
  larguraPadraoTriagem,
  type PescadorStickyKey,
} from "./triagemColunas";

export type LinhaTriagem = inferRouterOutputs<AppRouter>["pescador"]["getTriagem"]["rows"][number];

type Ordem = { sortBy: OrdenavelTriagem; sortDir: "asc" | "desc" };

/**
 * Cabeçalho da Triagem — um registro só, na ordem das colunas. As células do corpo seguem a MESMA
 * ordem (ver o `<tr>` do corpo); `extra` = só no modo "Ver mais colunas".
 */
type ColunaDef = {
  key: string;
  rotulo: string;
  align?: "left" | "right" | "center";
  ordenar?: OrdenavelTriagem;
  titulo?: string;
  extra?: boolean;
};

const COLUNAS_CONGELAVEIS: Array<ColunaDef & { key: PescadorStickyKey }> = [
  { key: "codInterno", rotulo: "Cód.", ordenar: "codInterno" },
  { key: "ean", rotulo: "EAN", ordenar: "ean" },
  { key: "descricao", rotulo: "Descrição", ordenar: "descricao" },
  { key: "fornecedor", rotulo: "Fornecedor", ordenar: "fornecedor" },
  { key: "estoqueSc", rotulo: "Estoque", align: "right", ordenar: "estoqueSc" },
];

const COLUNAS_ANTES_DOS_DIAS: ColunaDef[] = [
  { key: "abc", rotulo: "ABC", align: "center", ordenar: "curvaAbc" },
  { key: "acomp", rotulo: "Acomp.", align: "center", ordenar: "acompanhamento" },
];

const COLUNAS_DEPOIS_DOS_DIAS: ColunaDef[] = [
  { key: "pcUltVenda", rotulo: "Pç últ. venda", align: "right" },
  { key: "pcUn", rotulo: "Pç un.", align: "right", ordenar: "precoUnitario", titulo: "Edite para simular MC e markup (não salva)" },
  { key: "margem", rotulo: "MC %", align: "right", ordenar: "percMc", titulo: "Margem de Contribuição (% do preço líquido)" },
  { key: "markup", rotulo: "Markup", align: "right", ordenar: "markup" },
  { key: "giro", rotulo: "Giro", align: "right", ordenar: "giroEstoque" },
  { key: "codLote", rotulo: "Lote", ordenar: "codLote" },
  { key: "vencim", rotulo: "Vencim.", ordenar: "loteVencimento" },
  { key: "custoMed", rotulo: "Custo méd.", align: "right", ordenar: "vlrCustoMedio", titulo: "Custo médio comercial — base da MC e do Markup", extra: true },
  { key: "descPerc", rotulo: "Desc %", align: "right", ordenar: "descontoPerc", extra: true },
  { key: "vdMes", rotulo: "Vd mês", align: "right", ordenar: "qtdVendidaMes", extra: true },
  { key: "vdMesAnt", rotulo: "Vd mês ant.", align: "right", ordenar: "qtdVendidaMesAnterior", extra: true },
  { key: "estoqLote", rotulo: "Estoq. lote", align: "right", ordenar: "loteEstoque", extra: true },
  { key: "embalagem", rotulo: "Embalagem", extra: true },
  { key: "politica", rotulo: "Política", ordenar: "politica" },
];

/** Rótulos de todas as colunas (a lista do botão "Colunas" mostra também as ocultas). Os dias da
    janela têm rótulo com a data, que só se sabe com os dados: aqui vai o genérico. */
const ROTULOS_TRIAGEM: Record<string, string> = Object.fromEntries([
  ...[...COLUNAS_CONGELAVEIS, ...COLUNAS_ANTES_DOS_DIAS, ...COLUNAS_DEPOIS_DOS_DIAS].map((c) => [c.key, c.rotulo]),
  ...DIAS_JANELA.map((d) => [colunaDoDia(d), `Venda D${d}`]),
]);

const SOMBRA_CONGELADA = "1px 0 0 rgba(226,232,240,0.95), 10px 0 24px -18px rgba(15,23,42,0.28)";
const CAMADA_ESTAVEL: CSSProperties = {
  willChange: "transform",
  backfaceVisibility: "hidden",
  transform: "translateZ(0)",
};

/** Dias até o vencimento, no calendário de SP (negativo = vencido). */
function diasAteVencer(iso: string | null | undefined): number {
  if (!iso) return Number.POSITIVE_INFINITY;
  return diasEntre(hojeSP(), String(iso).slice(0, 10));
}

export default function TriagemTabela({
  rows,
  loading,
  verMaisColunas,
  ordem,
  onOrdenar,
  selecao,
  precoDraft,
  onPrecoChange,
  onResetPreco,
  premissas,
  filtros,
  onFiltrosChange,
  funis,
  onAbrirProduto,
}: {
  rows: LinhaTriagem[] | undefined;
  loading: boolean;
  verMaisColunas: boolean;
  ordem: Ordem;
  onOrdenar: (key: OrdenavelTriagem) => void;
  selecao: RangeSelection<number>;
  precoDraft: Record<number, string>;
  onPrecoChange: (id: number, texto: string) => void;
  onResetPreco: (id: number) => void;
  premissas: PremissaOverrides;
  /** Filtros de coluna (funil) — resolvidos no SERVIDOR; aqui só se desenha e se marca. */
  filtros: FiltroColunas;
  onFiltrosChange: (filtros: FiltroColunas) => void;
  /** Opções de cada funil, com a contagem no universo inteiro (vêm das facetas do servidor). */
  funis: Record<ColunaComFunil, OpcaoFunil[]> | undefined;
  onAbrirProduto: (row: LinhaTriagem) => void;
}) {
  /* Frozen progressivo pela largura do CONTÊINER (mesma mecânica do Superestocados). */
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) setViewportWidth(entry.contentRect.width);
    });
    observer.observe(el);
    setViewportWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const larguraPadrao = useMemo(larguraPadraoTriagem, []);
  /* As 5 congeláveis têm `left` próprio (frozen progressivo): ficam FIXAS — mover uma delas
     descolaria o congelamento. As livres se movem, ocultam e destacam. */
  const col = useLarguraColunas("pescador-triagem", larguraPadrao, {
    fixas: COLUNAS_CONGELAVEIS.map((c) => c.key),
    rotulos: ROTULOS_TRIAGEM,
  });
  const stickyColumns = useMemo(
    /* Largura DECLARADA; o `left` é medido (`col.offsetReal`) — ver o Superestocados. */
    () => buildPescadorStickyLayout(getPescadorFrozenKeys(viewportWidth), col.larguras),
    [viewportWidth, col.larguras],
  );
  /* A seleção só congela junto com o resto: no celular nada congela (ver `triagemColunas`). */
  const congelaSelecao = viewportWidth >= LARGURA_MINIMA_CONGELAR;

  /** Estilo de uma coluna congelável: largura travada + `left` medido quando congelada. */
  function estiloCongelavel(key: PescadorStickyKey, fundo?: string): CSSProperties {
    const c = stickyColumns[key];
    return {
      minWidth: c.width,
      width: c.width,
      maxWidth: c.sticky ? c.width : undefined,
      left: c.sticky ? (col.offsetReal[key] ?? c.left) : undefined,
      backgroundColor: fundo,
      boxShadow: c.sticky ? SOMBRA_CONGELADA : undefined,
      ...(c.sticky ? CAMADA_ESTAVEL : {}),
    };
  }

  /* Datas da janela (vindas da primeira linha — a carga é uma só). */
  const datasJanela = useMemo(() => {
    const primeira = rows?.[0] as Record<string, unknown> | undefined;
    const m: Record<number, string | null> = {};
    for (const d of DIAS_JANELA) {
      const v = primeira?.[`dataD${d}`];
      m[d] = v ? formatarDataBrCurta(String(v).slice(0, 10)) : null;
    }
    return m;
  }, [rows]);

  const colunasDias: ColunaDef[] = DIAS_JANELA.map((d) => ({
    key: colunaDoDia(d),
    rotulo: `Vd ${datasJanela[d] ?? `D${d}`}`,
    align: "right",
    titulo: "Janela móvel de 15 dias úteis",
  }));
  const colunasLivres = [...COLUNAS_ANTES_DOS_DIAS, ...colunasDias, ...COLUNAS_DEPOIS_DOS_DIAS].filter(
    (c) => verMaisColunas || !c.extra,
  );
  const exibidasLivres = col.grade.ordenar(colunasLivres);
  const totalColunas = 1 + COLUNAS_CONGELAVEIS.length + exibidasLivres.length;

  const cabecalho = (c: ColunaDef): ReactNode => (
    <ColunaCabecalho<LinhaTriagem>
      coluna={c.key}
      rotulo={c.rotulo}
      align={c.align}
      arraste={col.arraste}
      grade={col.grade}
      filtro={
        funis && c.key in FUNIS_TRIAGEM
          ? { opcoes: funis[c.key as ColunaComFunil], filtros, onChange: onFiltrosChange }
          : undefined
      }
      ordem={
        c.ordenar
          ? {
              ativa: ordem.sortBy === c.ordenar,
              direcao: ordem.sortDir,
              onOrdenar: () => onOrdenar(c.ordenar!),
            }
          : undefined
      }
    />
  );

  const celulaCongelavel = (key: PescadorStickyKey, fundo: string, className: string) => ({
    [ATRIBUTO_COLUNA]: key,
    [ATRIBUTO_DESTAQUE]: col.grade.corDe(key),
    style: estiloCongelavel(key, fundo),
    className: cn("border-b border-slate-100 px-2 py-1.5", stickyColumns[key].sticky && "sticky z-[20]", className),
  });
  const td = "border-b border-slate-100 px-2 py-1.5";

  /** Uma célula das colunas LIVRES (as que se movem, ocultam e destacam). */
  function celulaLivre(
    key: string,
    row: LinhaTriagem,
    x: {
      texto: string | undefined;
      precoEditado: boolean;
      sim: ReturnType<typeof simularLinha>;
      venc: number;
      statusVenc: string;
      bruto: Record<string, number | null>;
    },
  ): { classe?: string; conteudo: ReactNode } {
    const dia = DIAS_JANELA.find((d) => colunaDoDia(d) === key);
    if (dia != null) return { classe: "text-right tabular-nums", conteudo: intFmt(x.bruto[`vendaD${dia}`]) };
    switch (key) {
      case "abc":
        return {
          classe: "text-center",
          conteudo: (
            <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase">
              {row.curvaAbc ?? "—"}
            </span>
          ),
        };
      case "acomp":
        return {
          classe: "text-center",
          conteudo:
            row.acompanhamento === "Caiu" ? (
              <span className="inline-flex items-center rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">Caiu</span>
            ) : row.acompanhamento === "Subiu" ? (
              <span className="inline-flex items-center rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">Subiu</span>
            ) : row.acompanhamento ? (
              <span className="text-[10px] text-slate-500">{row.acompanhamento}</span>
            ) : (
              <span className="text-slate-400">—</span>
            ),
        };
      case "pcUltVenda":
        return { classe: "text-right tabular-nums", conteudo: brl(row.precoPraticado) };
      case "pcUn":
        return {
          conteudo: (
            <div className="flex items-center justify-end gap-1">
              {x.precoEditado && (
                <button type="button" onClick={() => onResetPreco(row.id)} title="Restaurar preço original" className="text-slate-400 hover:text-slate-700">
                  <RotateCcw className="h-3 w-3" />
                </button>
              )}
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                value={x.texto ?? (row.precoUnitario != null ? String(row.precoUnitario) : "")}
                onChange={(e) => onPrecoChange(row.id, e.target.value)}
                title="Edite para simular MC e markup (não salva)"
                aria-label={`Preço unitário de ${row.codInterno}`}
                className={cn(
                  "w-full rounded border bg-transparent px-1 py-0.5 text-right text-xs tabular-nums outline-none focus:ring-1 focus:ring-blue-400 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
                  x.precoEditado ? "border-blue-400 font-semibold text-blue-700" : "border-transparent hover:border-slate-200",
                )}
              />
            </div>
          ),
        };
      case "margem":
        return {
          classe: cn("text-right tabular-nums", x.sim.simulada ? "font-semibold text-blue-700" : corMc(x.sim.percMc)),
          conteudo: pct(x.sim.percMc),
        };
      case "markup":
        return { classe: cn("text-right tabular-nums", x.precoEditado && "font-semibold text-blue-700"), conteudo: pct(x.sim.markup) };
      case "giro":
        return { classe: "text-right tabular-nums", conteudo: dec(row.giroEstoque ?? row.giroMes, 2) };
      case "codLote":
        return { classe: "font-mono text-[11px] text-slate-500", conteudo: row.codLote ?? "—" };
      case "vencim":
        return {
          conteudo:
            x.statusVenc === "NAO ACEITAVEL" ? (
              <VencimentoTag isoDate={row.loteVencimento} status="vencido" />
            ) : x.statusVenc === "SEM LOTE" ? (
              <span className="text-[11px] text-slate-400">Sem estoque</span>
            ) : x.statusVenc === "SEM REGRA" ? (
              <span className="text-[11px] text-slate-400">Sem regra</span>
            ) : (
              <VencimentoTag isoDate={row.loteVencimento} status={x.venc < 0 ? "vencido" : x.venc <= 30 ? "proximo" : "ok"} />
            ),
        };
      case "custoMed":
        return { classe: "text-right tabular-nums", conteudo: brl(row.vlrCustoMedio) };
      case "descPerc":
        return { classe: "text-right tabular-nums", conteudo: pct(row.descontoPerc) };
      case "vdMes":
        return { classe: "text-right tabular-nums", conteudo: intFmt(row.qtdVendidaMes) };
      case "vdMesAnt":
        return { classe: "text-right tabular-nums", conteudo: intFmt(row.qtdVendidaMesAnterior) };
      case "estoqLote":
        return { classe: "text-right tabular-nums", conteudo: intFmt(row.loteEstoque) };
      case "embalagem":
        return { classe: "text-slate-600", conteudo: row.embalagem ?? "—" };
      case "politica":
        return {
          classe: "text-slate-600",
          conteudo: (
            <p className="truncate" style={{ maxWidth: col.larguraDe("politica") - 16 }} title={row.politica}>
              {row.politica}
            </p>
          ),
        };
      default:
        return { conteudo: null };
    }
  }

  return (
    <>
      <EstadoDaGrade
        colunasFiltradas={contarColunasFiltradas(filtros)}
        onLimparFiltros={() => onFiltrosChange({})}
        larguraAjustada={col.ajustada}
        onRestaurarLarguras={col.restaurarTudo}
        grade={col.grade}
        filtros={filtros}
        className="mb-2 px-1"
      />
      <div
        /* Duas refs no mesmo nó — ver o comentário equivalente no Superestocados. */
        ref={(el) => {
          viewportRef.current = el;
          col.refDaTabela(el);
        }}
        className={cn(DATA_TABLE_SHELL, "max-h-[70vh]")}
      >
        <table className={DATA_TABLE_EL}>
          <thead>
            <tr className={DATA_TABLE_HEAD_ROW}>
              <th
                className={cn("sticky top-0 bg-slate-900 px-1.5 py-2 text-center", congelaSelecao ? "left-0 z-[60]" : "z-30")}
                style={{
                  width: PESCADOR_SELECTION_WIDTH,
                  minWidth: PESCADOR_SELECTION_WIDTH,
                  ...(congelaSelecao ? { boxShadow: "1px 0 0 rgba(226,232,240,0.3)", ...CAMADA_ESTAVEL } : {}),
                }}
              >
                <span className="flex items-center justify-center">
                  <Checkbox
                    checked={selecao.todasSelecionadas}
                    data-state={selecao.algumaSelecionada ? "indeterminate" : selecao.todasSelecionadas ? "checked" : "unchecked"}
                    onCheckedChange={selecao.toggleAll}
                    aria-label="Selecionar todos os visíveis"
                    className="size-4 shrink-0 rounded-[4px] border-white/40 data-[state=checked]:border-teal-500 data-[state=checked]:bg-teal-500"
                  />
                </span>
              </th>
              {COLUNAS_CONGELAVEIS.map((c) => (
                <th
                  key={c.key}
                  {...{ [ATRIBUTO_COLUNA]: c.key, [ATRIBUTO_DESTAQUE]: col.grade.corDe(c.key) }}
                  className={cn("sticky top-0 bg-slate-900 px-2 py-2", stickyColumns[c.key].sticky ? "z-[50]" : "z-30")}
                  style={estiloCongelavel(c.key, "#0f172a")}
                >
                  {cabecalho(c)}
                </th>
              ))}
              {exibidasLivres.map((c) => (
                <th
                  key={c.key}
                  {...col.propsDaColuna(c.key)}
                  className="sticky top-0 z-30 bg-slate-900 px-2 py-2"
                  title={c.titulo}
                >
                  {cabecalho(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={totalColunas} className="border-b border-slate-100 px-3 py-2">
                    <Skeleton className="h-4 w-full" />
                  </td>
                </tr>
              ))
            ) : !rows || rows.length === 0 ? (
              <tr>
                <td colSpan={totalColunas} className="px-3 py-10 text-center text-muted-foreground">
                  Nenhum produto encontrado para o filtro atual.
                </td>
              </tr>
            ) : (
              rows.map((row, index) => {
                const venc = diasAteVencer(row.loteVencimento);
                // Status do lote próximo (a API já manda maiúsculo sem acento) para a regra do vencimento.
                const statusVenc = (row.statusValidadeLote ?? "").toUpperCase().trim();
                const texto = precoDraft[row.id];
                const precoEditado = texto !== undefined;
                const precoDigitado = precoEditado
                  ? texto.trim() !== "" && Number.isFinite(Number(texto.replace(",", ".")))
                    ? Number(texto.replace(",", "."))
                    : null
                  : undefined;
                const sim = simularLinha(row, precoDigitado, premissas);
                const isSelected = selecao.isSelected(row.id);
                // Zebra; linha selecionada recebe o realce padrão (dataTable.ts), que sobrepõe a zebra.
                const fundo = fundoDaLinha(index, isSelected);
                const abrir = () => onAbrirProduto(row);
                const bruto = row as unknown as Record<string, number | null>;

                return (
                  <tr key={row.id} className={cn("transition-colors", !isSelected && "hover:bg-slate-50")} style={{ backgroundColor: fundo }}>
                    <td
                      className={cn("border-b border-slate-100 px-1.5 py-1.5 text-center", congelaSelecao && "sticky left-0 z-[25]")}
                      style={{
                        backgroundColor: fundo,
                        width: PESCADOR_SELECTION_WIDTH,
                        minWidth: PESCADOR_SELECTION_WIDTH,
                        ...(congelaSelecao ? { boxShadow: "1px 0 0 rgba(226,232,240,0.95)", ...CAMADA_ESTAVEL } : {}),
                        ...(isSelected
                          ? { boxShadow: congelaSelecao ? `${LINHA_MARCADA_FILETE}, 1px 0 0 rgba(226,232,240,0.95)` : LINHA_MARCADA_FILETE }
                          : {}),
                      }}
                    >
                      <span className="flex items-center justify-center">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => selecao.toggle(row.id, false)}
                          onMouseDown={semSelecaoDeTexto}
                          onClick={(e: React.MouseEvent) => {
                            if (e.shiftKey) {
                              e.preventDefault();
                              selecao.toggle(row.id, true);
                            }
                          }}
                          aria-label={`Selecionar ${row.codInterno}`}
                          className="size-4 shrink-0 cursor-pointer rounded-[4px]"
                        />
                      </span>
                    </td>
                    <td {...celulaCongelavel("codInterno", fundo, "cursor-pointer font-mono text-sky-700")} onClick={abrir}>
                      {row.codInterno}
                    </td>
                    <td {...celulaCongelavel("ean", fundo, "font-mono text-[11px] text-slate-500")}>{row.ean}</td>
                    <td {...celulaCongelavel("descricao", fundo, "cursor-pointer")} onClick={abrir}>
                      {/* Truncar com "…" dentro da largura da coluna (padrão do projeto); o nome inteiro no hover. */}
                      <p
                        className="truncate font-medium text-blue-700 hover:underline"
                        style={{ maxWidth: stickyColumns.descricao.width - 16 }}
                        title={row.descricao}
                      >
                        {row.descricao}
                      </p>
                    </td>
                    <td {...celulaCongelavel("fornecedor", fundo, "text-slate-600")}>
                      <p className="truncate" style={{ maxWidth: stickyColumns.fornecedor.width - 16 }} title={row.fornecedor ?? undefined}>
                        {row.fornecedor ?? "—"}
                      </p>
                    </td>
                    <td
                      {...celulaCongelavel(
                        "estoqueSc",
                        fundo,
                        cn("text-right tabular-nums", row.estoqueSc === 0 && "font-semibold text-rose-600"),
                      )}
                    >
                      {intFmt(row.estoqueSc)}
                    </td>

                    {exibidasLivres.map((c) => {
                      const { classe, conteudo } = celulaLivre(c.key, row, { texto, precoEditado, sim, venc, statusVenc, bruto });
                      return (
                        <td key={c.key} {...col.propsDaColuna(c.key)} className={cn(td, classe)}>
                          {conteudo}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
