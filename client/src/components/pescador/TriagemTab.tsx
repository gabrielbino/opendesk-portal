import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Download,
  Loader2,
  RotateCcw,
  Search,
  Settings2,
  TrendingDown,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import { DataTablePagination } from "@/components/DataTablePagination";
import { useRangeSelection } from "@/hooks/useRangeSelection";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { type FiltroColunas } from "@shared/tabelaColunas";
import {
  PREMISSA_KEYS,
  PREMISSA_ROTULOS,
  simularLinha,
  type FaixaEstoque,
  type KpiTriagem,
  type OrdenavelTriagem,
  type PremissaKey,
  type PremissaOverrides,
} from "@shared/pescadorTriagem";
import ComparativoPanel from "./ComparativoPanel";
import { intFmt } from "./formatos";
import type { ProdutoSelecionado } from "./ProdutoDialog";
import TriagemTabela from "./TriagemTabela";

const ROTULO_KPI: Record<KpiTriagem, string> = {
  caiu: "Com queda",
  sem_giro: "Sem giro",
  vencendo_30: "Vencendo ≤30d",
};

const PAGE_SIZE = 50;

/** Texto do rascunho de preço → número (vírgula aceita); vazio ou inválido = `null`. */
function precoDoTexto(texto: string): number | null {
  const n = Number(texto.replace(",", "."));
  return texto.trim() !== "" && Number.isFinite(n) ? n : null;
}

export default function TriagemTab({
  onAbrirProduto,
}: {
  /** Abre a modal num produto da página, com a página inteira (na ordem exibida) para o
   *  Anterior/Próximo. */
  onAbrirProduto: (lista: ProdutoSelecionado[], indice: number) => void;
}) {
  /* Filtros. Os de coluna (o funil do cabeçalho) moram num objeto só, por coluna — o mesmo formato
   * das tabelas que filtram no navegador; aqui eles viram condição na consulta (`FUNIS_TRIAGEM`). */
  const [activeKpi, setActiveKpi] = useState<KpiTriagem | null>(null);
  const [busca, setBusca] = useState("");
  const [filtrosColuna, setFiltrosColuna] = useState<FiltroColunas>({});

  /* Drill-down do comparativo 7×7: filtra a tabela por um conjunto de códigos, sem perder os
   * filtros já aplicados; limpável de forma independente. */
  const [drill, setDrill] = useState<{ categoria: string; label: string; codInternos: string[] } | null>(null);

  /* Ordenação e paginação */
  const [ordem, setOrdem] = useState<{ sortBy: OrdenavelTriagem; sortDir: "asc" | "desc" }>({
    sortBy: "codInterno",
    sortDir: "asc",
  });
  const [page, setPage] = useState(1);
  const [verMaisColunas, setVerMaisColunas] = useState(false);

  /* Simulação de preço (what-if local): rascunho do Pç un. por linha (id → texto digitado). */
  const [precoDraft, setPrecoDraft] = useState<Record<number, string>>({});
  /* Premissas da MC (what-if GLOBAL): só as chaves mexidas entram como override. */
  const [premissasDraft, setPremissasDraft] = useState<Partial<Record<PremissaKey, string>>>({});

  const metaQuery = trpc.pescador.getMeta.useQuery(undefined, { refetchOnWindowFocus: false });
  const kpisQuery = trpc.pescador.getKpis.useQuery({ politicas: filtrosColuna.politica });
  const meta = metaQuery.data;
  const kpis = kpisQuery.data;

  /* Filtros comuns (Triagem + comparativo + export). O drill-down só afeta a Triagem. */
  const filtrosComuns = useMemo(
    () => ({
      politicas: filtrosColuna.politica,
      fornecedores: filtrosColuna.fornecedor,
      curvas: filtrosColuna.abc,
      acompanhamentos: filtrosColuna.acomp,
      estoques: filtrosColuna.estoqueSc as FaixaEstoque[] | undefined,
      kpi: activeKpi ?? undefined,
      busca: busca.trim() || undefined,
    }),
    [filtrosColuna, activeKpi, busca],
  );
  /* Opções dos funis pela FACETA: cada funil conta com os outros filtros da tela aplicados. Mantém
     a lista anterior enquanto a nova chega, para o funil não piscar vazio a cada marcação. */
  const facetsQuery = trpc.pescador.getTriagemFacets.useQuery(
    { ...filtrosComuns, codInternosIn: drill?.codInternos },
    { refetchOnWindowFocus: false, placeholderData: (anterior) => anterior },
  );
  /** Há algum filtro ativo? (o comparativo aparece só então). Drill-down não conta. */
  const temFiltroAtivo = Object.values(filtrosComuns).some((v) => v !== undefined);

  const triagemQuery = trpc.pescador.getTriagem.useQuery({
    ...filtrosComuns,
    codInternosIn: drill?.codInternos,
    ...ordem,
    page,
    pageSize: PAGE_SIZE,
  });
  const comparativoQuery = trpc.pescador.getComparativo7x7.useQuery(filtrosComuns, { enabled: temFiltroAtivo });
  const triagemData = triagemQuery.data;

  /* Premissas: valores de base (o que a carga usou) e overrides do what-if. */
  /* `null` = sem valor único: a comissão da carga pode ser a de CADA produto (parâmetro vazio). */
  const premissaDefaults = useMemo<Record<PremissaKey, number | null>>(() => {
    const p = (v: number | null | undefined) => +((v ?? 0) * 100).toFixed(6);
    return {
      comissao: meta?.mcVarComissao == null ? null : p(meta.mcVarComissao),
      frete: p(meta?.mcVarFrete),
      perdasVencidos: p(meta?.mcVarPerdasVencidos),
      contratos: p(meta?.mcVarContratos),
      investEmp: p(meta?.mcVarInvestEmp),
      associativismo: p(meta?.mcVarAssociativismo),
    };
  }, [meta]);
  const premissas = useMemo<PremissaOverrides>(() => {
    const ov: PremissaOverrides = {};
    for (const k of PREMISSA_KEYS) {
      const d = premissasDraft[k];
      if (d === undefined) continue;
      const n = precoDoTexto(d);
      if (n != null) ov[k] = n;
    }
    return ov;
  }, [premissasDraft]);
  const premissasEditadas = Object.keys(premissas).length > 0;

  /* Seleção em lote (+ Shift) — hook padrão do projeto, sobre as linhas visíveis da página. */
  const selecao = useRangeSelection((triagemData?.rows ?? []).map((r) => r.id));

  // Mudou um filtro base → volta pra página 1 e descarta o drill-down (ficou obsoleto).
  useEffect(() => {
    setPage(1);
    setDrill(null);
  }, [filtrosComuns]);
  // Ordenação ou drill-down → volta pra página 1.
  useEffect(() => {
    setPage(1);
  }, [ordem, drill]);
  // Limpa a seleção ao trocar de página/filtro/drill (evita confusão).
  useEffect(() => {
    selecao.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, filtrosComuns, drill]);

  function ordenar(key: OrdenavelTriagem) {
    setOrdem((o) =>
      o.sortBy === key ? { sortBy: key, sortDir: o.sortDir === "asc" ? "desc" : "asc" } : { sortBy: key, sortDir: "asc" },
    );
  }

  /* Chips só do que NÃO está num cabeçalho: os funis mostram o próprio estado (funil cheio + "N
   * colunas filtradas" sobre a tabela). */
  const chips: Array<{ label: string; onClear: () => void }> = [];
  if (activeKpi) chips.push({ label: ROTULO_KPI[activeKpi], onClear: () => setActiveKpi(null) });
  if (busca.trim()) chips.push({ label: `Busca: "${busca.trim()}"`, onClear: () => setBusca("") });

  function limparTudo() {
    setActiveKpi(null);
    setFiltrosColuna({});
    setBusca("");
  }

  /* Export .xlsx (servidor) — os selecionados ou o conjunto filtrado inteiro, com a simulação. */
  const exportMutation = trpc.pescador.exportXlsx.useMutation({
    onSuccess: (r) => baixarBase64(r.base64, r.filename),
    onError: (e) => toast.error(e.message),
  });
  function exportar() {
    const precos: Record<string, number | null> = {};
    for (const [id, texto] of Object.entries(precoDraft)) precos[id] = precoDoTexto(texto);
    exportMutation.mutate({
      ...filtrosComuns,
      codInternosIn: drill?.codInternos,
      ...ordem,
      ids: selecao.selectedCount > 0 ? Array.from(selecao.selecionados) : undefined,
      precos,
      premissas,
    });
  }

  const kpiCards: Array<{ key: KpiTriagem; titulo: string; valor: number | undefined; sub: string; icone: ReactNode; tom: "danger" | "warning" }> = [
    { key: "caiu", titulo: "Produtos com queda", valor: kpis?.caiu, sub: "sem venda nos últimos dias úteis", icone: <TrendingDown className="h-4 w-4" />, tom: "danger" },
    { key: "sem_giro", titulo: "Sem giro no mês", valor: kpis?.semGiro, sub: "nenhuma unidade vendida no mês", icone: <AlertTriangle className="h-4 w-4" />, tom: "warning" },
    { key: "vencendo_30", titulo: "Lotes vencendo ≤30d", valor: kpis?.vencendo30, sub: "priorizar escoamento", icone: <CalendarClock className="h-4 w-4" />, tom: "warning" },
  ];

  const total = triagemData?.total ?? 0;

  return (
    <>
      {/* Chips dos filtros ativos (+ chip do drill-down do comparativo) */}
      {(chips.length > 0 || drill) && (
        <div className="flex flex-wrap items-center gap-2">
          {chips.map((f) => (
            <button
              key={f.label}
              type="button"
              onClick={f.onClear}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100"
            >
              <span className="truncate">{f.label}</span>
              <X className="h-3 w-3 shrink-0" />
            </button>
          ))}
          {drill && (
            <button
              type="button"
              onClick={() => setDrill(null)}
              className="inline-flex items-center gap-1.5 rounded-full border border-blue-300 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
            >
              Comparativo: {drill.label} ({intFmt(drill.codInternos.length)})
              <X className="h-3 w-3" />
            </button>
          )}
          {chips.length > 0 && (
            <button type="button" onClick={limparTudo} className="text-xs font-medium text-slate-500 underline-offset-2 hover:underline">
              limpar todos
            </button>
          )}
        </div>
      )}

      {/* KPIs — clicáveis: viram atalho de filtro */}
      <KpiGrid cols={3}>
        {kpiCards.map((k) => (
          <KpiCard
            key={k.key}
            title={k.titulo}
            value={intFmt(k.valor)}
            sublabel={k.sub}
            icon={k.icone}
            loading={kpisQuery.isLoading}
            tone={k.valor ? k.tom : "default"}
            onClick={() => setActiveKpi(activeKpi === k.key ? null : k.key)}
            active={activeKpi === k.key}
            valueClassName="tabular-nums"
          />
        ))}
      </KpiGrid>

      {/* Comparativo 7×7 (aparece quando há filtro ativo) */}
      {temFiltroAtivo && (
        <ComparativoPanel
          data={comparativoQuery.data}
          loading={comparativoQuery.isLoading}
          drillCategoria={drill?.categoria ?? null}
          onDrill={(categoria, label, codInternos) => {
            if (drill?.categoria === categoria) setDrill(null); // toggle
            else if (codInternos.length > 0) setDrill({ categoria, label, codInternos });
          }}
        />
      )}

      {/* Tabela */}
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="px-4 pb-2 sm:px-6">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-0.5">
              <CardTitle className="text-base text-slate-900">Triagem</CardTitle>
              <CardDescription className="text-xs">
                {triagemQuery.isLoading ? "Carregando…" : contar(total, "produto", "produtos")}
                {selecao.selectedCount > 0 && (
                  <span className="ml-1.5 font-medium text-blue-600">
                    · {contar(selecao.selectedCount, "selecionado", "selecionados")} (Shift+clique marca um intervalo)
                  </span>
                )}
              </CardDescription>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar código, EAN, descrição, fornecedor…"
                  className="h-8 pl-8 pr-7 text-xs"
                />
                {busca && (
                  <button
                    type="button"
                    onClick={() => setBusca("")}
                    aria-label="Limpar busca"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <PremissasMc
                draft={premissasDraft}
                onChange={setPremissasDraft}
                defaults={premissaDefaults}
                editadas={premissasEditadas}
                regiaoTributaria={meta?.mcRegiaoTributaria ?? null}
              />
              <Button
                type="button"
                variant={verMaisColunas ? "secondary" : "outline"}
                size="sm"
                className="h-8 text-xs"
                onClick={() => setVerMaisColunas(!verMaisColunas)}
              >
                {verMaisColunas ? "Ocultar colunas extras" : "Ver mais colunas"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 shrink-0 gap-1.5 text-xs"
                onClick={exportar}
                disabled={exportMutation.isPending || total === 0}
                title="Exportar em XLSX os selecionados — ou, sem seleção, tudo o que o filtro traz (com a simulação da tela)"
              >
                {exportMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                {selecao.selectedCount > 0 ? `Exportar (${selecao.selectedCount})` : "Exportar"}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          {triagemQuery.error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {triagemQuery.error.message}
            </div>
          ) : (
            <>
              <TriagemTabela
                rows={triagemData?.rows}
                loading={triagemQuery.isLoading}
                verMaisColunas={verMaisColunas}
                ordem={ordem}
                onOrdenar={ordenar}
                selecao={selecao}
                precoDraft={precoDraft}
                onPrecoChange={(id, texto) => setPrecoDraft((p) => ({ ...p, [id]: texto }))}
                onResetPreco={(id) =>
                  setPrecoDraft((p) => {
                    const { [id]: _omit, ...rest } = p;
                    return rest;
                  })
                }
                premissas={premissas}
                filtros={filtrosColuna}
                onFiltrosChange={setFiltrosColuna}
                funis={facetsQuery.data?.funis}
                onAbrirProduto={(row) => {
                  const linhas = triagemData?.rows ?? [];
                  /* Cada vizinho leva a SUA simulação: andar pelo rodapé mostra cada produto como
                     a tabela o mostra. */
                  const lista = linhas.map((r) => {
                    const texto = precoDraft[r.id];
                    const preco = simularLinha(r, texto === undefined ? undefined : precoDoTexto(texto), premissas).preco;
                    return { codInterno: r.codInterno, politica: r.politica, precoSimulado: preco, premissas };
                  });
                  onAbrirProduto(lista, Math.max(0, linhas.findIndex((r) => r.id === row.id)));
                }}
              />
              {triagemData && (
                <DataTablePagination
                  page={page}
                  pageSize={PAGE_SIZE}
                  total={triagemData.total}
                  onPageChange={setPage}
                  itemLabel="produtos"
                />
              )}
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}

/** Premissas da MC (what-if global): edita os percentuais e a tabela inteira se recalcula. */
function PremissasMc({
  draft,
  onChange,
  defaults,
  editadas,
  regiaoTributaria,
}: {
  draft: Partial<Record<PremissaKey, string>>;
  onChange: (d: Partial<Record<PremissaKey, string>>) => void;
  defaults: Record<PremissaKey, number | null>;
  editadas: boolean;
  regiaoTributaria: string | null;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("h-8 gap-1.5 text-xs", editadas && "border-blue-400 text-blue-700")}
          title="Premissas da MC (what-if)"
        >
          <Settings2 className="h-3.5 w-3.5" />
          Premissas MC
          {editadas && <span className="rounded-full bg-blue-100 px-1.5 text-[10px] font-semibold text-blue-700">simulando</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] p-3" align="end">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-semibold text-slate-700">Premissas da MC</p>
          {editadas && (
            <button
              type="button"
              onClick={() => onChange({})}
              className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-700"
            >
              <RotateCcw className="h-3 w-3" /> restaurar
            </button>
          )}
        </div>
        <p className="mb-3 text-[11px] leading-tight text-muted-foreground">
          Percentuais aplicados sobre o preço líquido. Editar simula a MC em toda a tabela.
        </p>
        <div className="space-y-2">
          {PREMISSA_KEYS.map((k) => {
            const editado = draft[k] !== undefined;
            return (
              <label key={k} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">{PREMISSA_ROTULOS[k]}</span>
                <span className="relative inline-flex items-center">
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    value={draft[k] ?? (defaults[k] == null ? "" : String(defaults[k]))}
                    /* Comissão sem valor único na carga: cada produto usa a da própria tabela, e o
                       campo vazio diz isso — digitar um valor passa a valer para todos. */
                    placeholder={defaults[k] == null ? "por produto" : undefined}
                    onChange={(e) => onChange({ ...draft, [k]: e.target.value })}
                    className={cn(
                      "w-24 rounded border px-2 py-1 text-right text-xs tabular-nums outline-none focus:ring-1 focus:ring-blue-400 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none",
                      editado ? "border-blue-400 font-semibold text-blue-700" : "border-slate-200",
                    )}
                  />
                  <span className="ml-1 text-slate-400">%</span>
                </span>
              </label>
            );
          })}
        </div>
        <div className="mt-3 space-y-1 border-t border-slate-100 pt-2 text-[11px] text-muted-foreground">
          <div className="flex items-center justify-between">
            <span>Região tributária</span>
            <span className="font-medium text-slate-600">{regiaoTributaria ?? "—"}</span>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
