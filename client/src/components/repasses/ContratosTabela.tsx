import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Eye, FileText, Handshake, Loader2, Pencil, Search, Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";

import { DataTablePagination } from "@/components/DataTablePagination";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL, LINHA_MARCADA_CLASSE, LINHA_MARCADA_FILETE } from "@/components/dataTable";
import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLarguraColunas } from "@/hooks/useLarguraColunas";
import { semSelecaoDeTexto, useRangeSelection } from "@/hooks/useRangeSelection";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar, plural } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarDataBr } from "@shared/datas";
import type { Situacao } from "@shared/repasses";
import {
  aplicarFiltrosColuna,
  contarColunasFiltradas,
  type FiltroColunas,
  type LarguraColunas,
} from "@shared/tabelaColunas";
import type { AcoesDoContrato } from "./ContratoDetalheModal";
import { SeloDoContrato } from "./SituacaoBadge";
import { formatarBRL, type Contrato } from "./contratoTela";

type Chave = "parceiro" | "cnpj" | "estado" | "grupo" | "gatilho" | "vigencia" | "prazo" | "situacao";
type Direcao = "asc" | "desc";

const POR_PAGINA = 25;

/** Ordem de leitura da situação: o que pede ação primeiro. */
const ORDEM_SITUACAO: Record<Situacao, number> = { "A vencer": 0, Vigente: 1, Vencido: 2 };

/** "12 dias" · "hoje" · "há 3 dias" — a coluna curta; o selo ao lado diz a situação. */
function prazoCurto(dias: number | undefined): string {
  if (dias == null) return "—";
  if (dias === 0) return "hoje";
  return dias > 0 ? contar(dias, "dia", "dias") : `há ${contar(-dias, "dia", "dias")}`;
}

function comparar(a: Contrato, b: Contrato, chave: Chave): number {
  switch (chave) {
    case "parceiro":
      return a.parceiro.localeCompare(b.parceiro, "pt-BR");
    case "cnpj":
      return a.cnpj.localeCompare(b.cnpj);
    case "estado":
      return a.estado.localeCompare(b.estado);
    case "grupo":
      return a.grupo.localeCompare(b.grupo, "pt-BR");
    case "gatilho":
      return a.gatilhoMensal - b.gatilhoMensal;
    case "vigencia":
      return a.vigenciaFim.localeCompare(b.vigenciaFim);
    case "prazo":
      return (a.diasParaVencer ?? 0) - (b.diasParaVencer ?? 0);
    case "situacao": {
      /* Dentro da mesma situação, o mais próximo da virada primeiro (vencido há menos tempo, inclusive). */
      const s = ORDEM_SITUACAO[a.situacao ?? "Vigente"] - ORDEM_SITUACAO[b.situacao ?? "Vigente"];
      return s !== 0 ? s : Math.abs(a.diasParaVencer ?? 0) - Math.abs(b.diasParaVencer ?? 0);
    }
  }
}

/** Texto EXIBIDO de cada coluna — é o que o filtro do funil enxerga. */
function textoDaColuna(c: Contrato, chave: string): string {
  switch (chave) {
    case "parceiro":
      return c.parceiro;
    case "estado":
      return c.estado;
    case "grupo":
      return c.grupo;
    case "situacao":
      return c.exclusaoPendente ? "Exclusão pendente" : c.situacao ?? "";
    default:
      return "";
  }
}

/** Colunas com funil: só as CATEGÓRICAS (padrão do projeto — valor contínuo vira lista infinita). */
const COM_FILTRO = new Set<Chave>(["parceiro", "estado", "grupo", "situacao"]);

const LARGURAS: LarguraColunas = {
  parceiro: 280,
  cnpj: 150,
  estado: 72,
  grupo: 130,
  gatilho: 130,
  vigencia: 200,
  prazo: 110,
  situacao: 140,
};

const TH = "sticky top-0 z-30 bg-slate-900 px-2 py-2";

/** As colunas na ordem padrão — a grade desenha por aqui (o operador pode mover, ocultar, destacar). */
const COLUNAS: Array<{ key: Chave; rotulo: string; align: "left" | "center" | "right" }> = [
  { key: "parceiro", rotulo: "Parceiro", align: "left" },
  { key: "cnpj", rotulo: "CNPJ", align: "left" },
  { key: "estado", rotulo: "UF", align: "center" },
  { key: "grupo", rotulo: "Grupo", align: "left" },
  { key: "gatilho", rotulo: "Gatilho mensal", align: "right" },
  { key: "vigencia", rotulo: "Vigência", align: "left" },
  { key: "prazo", rotulo: "Vence em", align: "right" },
  { key: "situacao", rotulo: "Situação", align: "center" },
];
const ROTULOS = Object.fromEntries(COLUNAS.map((c) => [c.key, c.rotulo]));

/** Classe da célula por coluna (alinhamento, fonte e cor contextual). */
function classeDaCelula(k: Chave, c: Contrato): string {
  switch (k) {
    case "cnpj":
      return "truncate font-mono text-muted-foreground";
    case "estado":
      return "text-center font-medium";
    case "grupo":
      return "truncate text-muted-foreground";
    case "gatilho":
      return "text-right font-semibold tabular-nums";
    case "vigencia":
      return "whitespace-nowrap tabular-nums text-muted-foreground";
    case "prazo":
      return cn(
        "whitespace-nowrap text-right tabular-nums",
        c.situacao === "A vencer" && "font-semibold text-amber-700 dark:text-amber-400",
        c.situacao === "Vencido" && "text-rose-700 dark:text-rose-400",
      );
    case "situacao":
      return "text-center";
    default:
      return "";
  }
}
const ALINHAMENTO = { left: "text-left", center: "text-center", right: "text-right" } as const;

/**
 * Tabela dos contratos no padrão do projeto (DATA_TABLE_SHELL + ColunaCabecalho: ordenar, filtrar
 * por coluna, ajustar largura), com seleção em lote para exportar e paginação.
 */
export default function ContratosTabela({
  titulo,
  contratos,
  busca,
  onBusca,
  onAbrir,
  acoes,
}: {
  titulo: string;
  /** Já recortados por escopo, situação e busca. */
  contratos: Contrato[];
  busca: string;
  onBusca: (termo: string) => void;
  onAbrir: (c: Contrato) => void;
  acoes: AcoesDoContrato;
}) {
  const [chave, setChave] = useState<Chave>("situacao");
  const [direcao, setDirecao] = useState<Direcao>("asc");
  const [filtrosColuna, setFiltrosColuna] = useState<FiltroColunas>({});
  const [pagina, setPagina] = useState(1);
  /* Parceiro identifica a linha (e abre o contrato): fica fixa. */
  const col = useLarguraColunas("repasses-contratos", LARGURAS, { fixas: ["parceiro"], rotulos: ROTULOS });
  const exibidas = col.grade.ordenar(COLUNAS);

  function celula(k: Chave, c: Contrato) {
    switch (k) {
      case "parceiro":
        return (
          <button type="button" onClick={() => onAbrir(c)} className="block w-full min-w-0 text-left" title={c.parceiro}>
            <span className="block truncate font-semibold text-sky-800 underline-offset-2 hover:underline dark:text-sky-300">{c.parceiro}</span>
            <span className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
              {c.temPdf && <FileText className="h-3 w-3 shrink-0" aria-label="PDF guardado" />}
              {c.apelidoInterno ? <span className="font-mono uppercase">{c.apelidoInterno} · </span> : null}
              {contar(c.taxasRepasse.length, "faixa", "faixas")} · {contar(c.filiais.length, "filial", "filiais")}
            </span>
          </button>
        );
      case "cnpj":
        return c.cnpj;
      case "estado":
        return c.estado;
      case "grupo":
        return c.grupo;
      case "gatilho":
        return formatarBRL(c.gatilhoMensal);
      case "vigencia":
        return (
          <>
            {formatarDataBr(c.vigenciaInicio)} <span className="text-muted-foreground/50">→</span> {formatarDataBr(c.vigenciaFim)}
          </>
        );
      case "prazo":
        return prazoCurto(c.diasParaVencer);
      case "situacao":
        return <SeloDoContrato contrato={c} />;
      default:
        return null;
    }
  }

  const naGrade = useMemo(
    () => aplicarFiltrosColuna(contratos, filtrosColuna, textoDaColuna),
    [contratos, filtrosColuna],
  );
  const ordenados = useMemo(() => {
    const sinal = direcao === "asc" ? 1 : -1;
    return [...naGrade].sort((a, b) => sinal * comparar(a, b, chave));
  }, [naGrade, chave, direcao]);

  useEffect(() => setPagina(1), [contratos, filtrosColuna, chave, direcao]);
  const daPagina = useMemo(
    () => ordenados.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA),
    [ordenados, pagina],
  );
  const selecao = useRangeSelection(daPagina.map((c) => c.id!));

  const exportar = trpc.repasses.exportXlsx.useMutation({ onError: (e) => toast.error(e.message) });
  const baixar = async () => {
    const ids = (selecao.selectedCount > 0 ? ordenados.filter((c) => selecao.isSelected(c.id!)) : ordenados).map(
      (c) => c.id!,
    );
    const r = await exportar.mutateAsync({ ids }).catch(() => null);
    if (r) baixarBase64(r.base64, r.filename);
  };

  const ordenar = useCallback(
    (k: Chave) => {
      if (k === chave) setDirecao((d) => (d === "asc" ? "desc" : "asc"));
      else {
        setChave(k);
        setDirecao("asc");
      }
    },
    [chave],
  );

  const cabecalho = (k: Chave, rotulo: string, align: "left" | "center" | "right" = "left") => (
    <th key={k} {...col.propsDaColuna(k)} className={cn(TH, ALINHAMENTO[align])}>
      <ColunaCabecalho
        coluna={k}
        rotulo={rotulo}
        align={align}
        arraste={col.arraste}
        grade={col.grade}
        ordem={{ ativa: chave === k, direcao, onOrdenar: () => ordenar(k) }}
        filtro={
          COM_FILTRO.has(k)
            ? { linhas: contratos, valorDe: (c) => textoDaColuna(c, k), valorDaColuna: textoDaColuna, filtros: filtrosColuna, onChange: setFiltrosColuna }
            : undefined
        }
      />
    </th>
  );

  return (
    <Card className="border-slate-200 shadow-sm dark:border-border">
      <CardHeader className="px-4 pb-2 sm:px-6">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-0.5">
            <CardTitle className="truncate text-base">{titulo}</CardTitle>
            <CardDescription className="text-xs">
              {contar(ordenados.length, "contrato", "contratos")}
            </CardDescription>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Buscar razão social, apelido ou CNPJ…"
                value={busca}
                onChange={(e) => onBusca(e.target.value)}
                className="h-8 pl-8 pr-7 text-xs"
                aria-label="Buscar contrato"
              />
              {busca && (
                <button
                  type="button"
                  onClick={() => onBusca("")}
                  aria-label="Limpar a busca"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 shrink-0 gap-1.5 text-xs"
              onClick={baixar}
              disabled={exportar.isPending || ordenados.length === 0}
              title="Exportar os contratos da tela (ou os selecionados) em XLSX"
            >
              {exportar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              {selecao.selectedCount > 0 ? `Exportar (${selecao.selectedCount})` : "Exportar"}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="px-4 pt-0 sm:px-6">
        {ordenados.length === 0 ? (
          <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 text-center dark:border-border dark:bg-muted/30">
            <Handshake className="h-8 w-8 text-slate-400" />
            <p className="text-sm font-medium text-foreground">Nenhum contrato encontrado</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              {busca || contarColunasFiltradas(filtrosColuna) > 0
                ? "Refine a busca ou limpe os filtros."
                : "Nenhum contrato neste recorte — troque o estado, o grupo ou a situação acima."}
            </p>
          </div>
        ) : (
          <>
            <EstadoDaGrade
              colunasFiltradas={contarColunasFiltradas(filtrosColuna)}
              onLimparFiltros={() => setFiltrosColuna({})}
              larguraAjustada={col.ajustada}
              onRestaurarLarguras={col.restaurarTudo}
              grade={col.grade}
              filtros={filtrosColuna}
              className="mb-2 px-1"
            />
            <div className={cn(DATA_TABLE_SHELL, "max-h-[65vh]")}>
              <table className={DATA_TABLE_EL}>
                <thead>
                  <tr className={DATA_TABLE_HEAD_ROW}>
                    <th className={cn(TH, "text-center")} style={{ width: 40 }}>
                      <input
                        type="checkbox"
                        ref={(el) => {
                          if (el) el.indeterminate = selecao.algumaSelecionada;
                        }}
                        checked={selecao.todasSelecionadas}
                        onChange={selecao.toggleAll}
                        className="h-3.5 w-3.5 cursor-pointer rounded border-white/40 accent-sky-500"
                        aria-label="Selecionar todos da página"
                      />
                    </th>
                    {exibidas.map((c) => cabecalho(c.key, c.rotulo, c.align))}
                    <th className={cn(TH, "text-right text-[11px] font-semibold uppercase tracking-wider")} style={{ width: 120 }}>
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {daPagina.map((c, idx) => {
                    const marcado = selecao.isSelected(c.id!);
                    return (
                      <tr
                        key={c.id}
                        className={cn(
                          "border-b border-slate-100 text-xs transition-colors dark:border-border",
                          marcado ? LINHA_MARCADA_CLASSE : idx % 2 === 0 ? "bg-white dark:bg-card" : "bg-slate-50/50 dark:bg-muted/20",
                          !marcado && "hover:bg-sky-50/60 dark:hover:bg-sky-950/20",
                        )}
                      >
                        <td className="px-2 py-1.5 text-center" style={marcado ? { boxShadow: LINHA_MARCADA_FILETE } : undefined}>
                          <button
                            type="button"
                            onMouseDown={semSelecaoDeTexto}
                            onClick={(e) => selecao.toggle(c.id!, e.shiftKey)}
                            className="inline-flex items-center justify-center"
                            aria-label={`Selecionar ${c.parceiro}`}
                          >
                            <input
                              type="checkbox"
                              checked={marcado}
                              readOnly
                              tabIndex={-1}
                              className="pointer-events-none h-3.5 w-3.5 rounded border-slate-300 accent-sky-500"
                            />
                          </button>
                        </td>
                        {exibidas.map((k) => (
                          <td key={k.key} {...col.propsDaColuna(k.key)} className={cn("px-2 py-1.5", classeDaCelula(k.key, c))}>
                            {celula(k.key, c)}
                          </td>
                        ))}
                        <td className="px-2 py-1.5 text-right">
                          <AcoesDaLinha contrato={c} onAbrir={onAbrir} acoes={acoes} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="pt-3">
              <DataTablePagination
                page={pagina}
                total={ordenados.length}
                pageSize={POR_PAGINA}
                onPageChange={setPagina}
                itemLabel={plural(ordenados.length, "contrato", "contratos")}
              />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Acao({
  icone: Icone,
  rotulo,
  onClick,
  perigo,
}: {
  icone: typeof Eye;
  rotulo: string;
  onClick: () => void;
  perigo?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={rotulo}
      aria-label={rotulo}
      className={cn(
        "rounded-md p-1.5 text-muted-foreground transition",
        perigo ? "hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40" : "hover:bg-accent hover:text-foreground",
      )}
    >
      <Icone className="h-4 w-4" />
    </button>
  );
}

function AcoesDaLinha({
  contrato,
  onAbrir,
  acoes,
}: {
  contrato: Contrato;
  onAbrir: (c: Contrato) => void;
  acoes: AcoesDoContrato;
}) {
  return (
    <div className="inline-flex items-center gap-0.5">
      <Acao icone={Eye} rotulo="Ver detalhes" onClick={() => onAbrir(contrato)} />
      {contrato.exclusaoPendente ? (
        <>
          {acoes.onRestaurar && (
            <Acao icone={Undo2} rotulo="Recusar a exclusão (restaurar)" onClick={() => acoes.onRestaurar!(contrato)} />
          )}
          {acoes.onExcluir && (
            <Acao icone={Trash2} rotulo="Confirmar a exclusão" perigo onClick={() => acoes.onExcluir!(contrato)} />
          )}
        </>
      ) : (
        <>
          {acoes.onEditar && <Acao icone={Pencil} rotulo="Editar" onClick={() => acoes.onEditar!(contrato)} />}
          {acoes.onExcluir && (
            <Acao icone={Trash2} rotulo={acoes.rotuloExcluir} perigo onClick={() => acoes.onExcluir!(contrato)} />
          )}
        </>
      )}
    </div>
  );
}
