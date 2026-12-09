import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import {
  AlertTriangle,
  ClipboardCheck,
  Download,
  Factory,
  History,
  Loader2,
  MessageSquare,
  Package,
  PieChart,
  Search,
  Tags,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/_core/hooks/useAuth";
import { DataTablePagination } from "@/components/DataTablePagination";
import KpiGrid from "@/components/KpiGrid";
import PanelHeader from "@/components/PanelHeader";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import AlertaFornecedoresModal from "@/components/fornecedores/AlertaFornecedoresModal";
import BarraCuradoria from "@/components/fornecedores/BarraCuradoria";
import BarraFornecedores from "@/components/fornecedores/BarraFornecedores";
import { FiltrosFornecedores, FiltrosProdutos, type FiltroMotivo } from "@/components/fornecedores/FiltrosRapidos";
import FornecedorModal from "@/components/fornecedores/FornecedorModal";
import FornecedoresTabela, { type Ordem } from "@/components/fornecedores/FornecedoresTabela";
import HistoricoModal from "@/components/fornecedores/HistoricoModal";
import ImportarFornecedoresModal from "@/components/fornecedores/ImportarFornecedoresModal";
import ProdutosTabela from "@/components/fornecedores/ProdutosTabela";
import RegrasFornecedoresModal from "@/components/fornecedores/RegrasFornecedoresModal";
import { normalizar, textoFornecedor, textoProduto, type FornecedorLinha, type ProdutoLinha } from "@/components/fornecedores/pecas";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import KpiCard from "@/components/templates/KpiCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useRangeSelection } from "@/hooks/useRangeSelection";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar, plural } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { descreverAgenda } from "@shared/agenda";
import { descreverAlerta, ehMisto, MOTIVOS_PENDENCIA, type MotivoPendencia } from "@shared/fornecedoresClassificacao";
import { ACTIONS, MODULES, hasPermission } from "@shared/permissions";
import { aplicarFiltrosColuna, linhasDaFaceta, type FiltroColunas } from "@shared/tabelaColunas";

/**
 * Gestão de Negócios → **Classificação de Fornecedores**: a categoria de cada produto vendido, base
 * do cálculo do repasse dos contratos. Fornecedor (por código de fabricante) dá a categoria; a
 * sugestão pelo NCM aponta o que diverge; a curadoria decide uma vez. Ver
 * docs/fornecedores-classificacao-handoff.md.
 */

type Aba = "fornecedores" | "curadoria" | "produtos";
const POR_PAGINA = 100;
const ERRO_DEFINITIVO = new Set(["PRECONDITION_FAILED", "FORBIDDEN", "UNAUTHORIZED", "BAD_REQUEST"]);
const pct = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const int = new Intl.NumberFormat("pt-BR");

/** O que é DECISÃO sobre o produto. "Fornecedor sem categoria" se resolve no fornecedor, não aqui. */
const MOTIVOS_DA_FILA = (Object.keys(MOTIVOS_PENDENCIA) as MotivoPendencia[]).filter((m) => m !== "fornecedor_sem_categoria");
const MOTIVOS_DE_PRODUTOS: FiltroMotivo[] = [...(Object.keys(MOTIVOS_PENDENCIA) as MotivoPendencia[]), "resolvido"];
/** Colunas que têm filtro (barra ou funil) — cada uma recebe a sua faceta. */
const COLUNAS_FACETA_FORN = ["categoria", "fabricante"] as const;
const COLUNAS_FACETA_PROD = ["categoria", "sugestao", "fabricante", "origem", "tipo", "genericoSimilar"] as const;
const naFila = (p: ProdutoLinha) => p.pendencias.some((m) => m !== "fornecedor_sem_categoria");

function ordenar<T>(linhas: T[], ordem: Ordem, numero: (l: T, k: string) => number | null, texto: (l: T, k: string) => string): T[] {
  const sinal = ordem.dir === "asc" ? 1 : -1;
  return linhas.sort((a, b) => {
    const na = numero(a, ordem.key);
    const nb = numero(b, ordem.key);
    const d =
      na != null && nb != null ? na - nb : texto(a, ordem.key).localeCompare(texto(b, ordem.key), "pt-BR", { numeric: true });
    return d * sinal;
  });
}

const numeroProduto = (p: ProdutoLinha, k: string) => (k === "codigo" ? p.codigo : k === "venda90d" ? p.venda90d : null);
const numeroFornecedor = (f: FornecedorLinha, k: string) =>
  k === "codFabricante" ? f.codFabricante : k === "produtos" ? f.produtos : k === "pendentes" ? f.pendentes : k === "venda90d" ? f.venda90d : null;

/* Abas sem número, de propósito: os KPIs já contam (e levam até a aba certa), e o selo dentro da
   aba duplicava o dado e cortava o rótulo ("Forneced…"). No celular o rótulo encurta. */
function Rotulo({ curto, longo }: { curto: string; longo: string }) {
  return (
    <>
      <span className="sm:hidden">{curto}</span>
      <span className="hidden sm:inline">{longo}</span>
    </>
  );
}

function Vazio({ titulo, children, acoes }: { titulo: string; children: ReactNode; acoes?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <ClipboardCheck className="h-8 w-8 text-emerald-500" />
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">{titulo}</p>
        <p className="mx-auto max-w-xl text-xs text-muted-foreground">{children}</p>
      </div>
      {acoes && <div className="flex flex-wrap justify-center gap-2">{acoes}</div>}
    </div>
  );
}

export default function FornecedoresClassificacao() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const M = MODULES.FORNECEDORES_CLASSIFICACAO;
  const podeCriar = hasPermission(user, M, ACTIONS.CREATE);
  const podeEditar = hasPermission(user, M, ACTIONS.UPDATE);
  const podeExcluir = hasPermission(user, M, ACTIONS.DELETE);

  const utils = trpc.useUtils();
  const painel = trpc.fornecedoresClassificacao.painel.useQuery(undefined, {
    staleTime: 5 * 60_000,
    retry: (n, e) => !ERRO_DEFINITIVO.has(e.data?.code ?? "") && n < 2,
  });
  const alerta = trpc.fornecedoresClassificacao.alerta.useQuery(undefined, { staleTime: 60_000 });
  const exportar = trpc.fornecedoresClassificacao.exportarProdutos.useMutation();
  const modelo = trpc.fornecedoresClassificacao.modeloXlsx.useMutation();

  const [aba, setAba] = useState<Aba>("fornecedores");
  const [busca, setBusca] = useState("");
  const [atualizando, setAtualizando] = useState(false);
  const [regras, setRegras] = useState(false);
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [alertaAberto, setAlertaAberto] = useState(false);
  const [importarAberto, setImportarAberto] = useState(false);
  const [aberto, setAberto] = useState<FornecedorLinha | null>(null);

  const [filtrosForn, setFiltrosForn] = useState<FiltroColunas>({});
  const [soMistos, setSoMistos] = useState(false);
  const [soCuradoria, setSoCuradoria] = useState(false);
  const [filtrosProd, setFiltrosProd] = useState<FiltroColunas>({});
  const [motivos, setMotivos] = useState<Set<FiltroMotivo>>(new Set());
  const [ordemForn, setOrdemForn] = useState<Ordem>({ key: "venda90d", dir: "desc" });
  const [ordemProd, setOrdemProd] = useState<Ordem>({ key: "venda90d", dir: "desc" });
  const [pagina, setPagina] = useState(1);

  const produtos = painel.data?.produtos ?? [];
  const fornecedores = painel.data?.fornecedores ?? [];

  const kpi = useMemo(() => {
    const vendaTotal = produtos.reduce((s, p) => s + p.venda90d, 0) || 1;
    const semCat = fornecedores.filter((f) => f.categoria == null);
    return {
      semCategoria: semCat.length,
      vendaSemCategoria: semCat.reduce((s, f) => s + f.venda90d, 0) / vendaTotal,
      curadoria: produtos.filter(naFila).length,
      classificada: produtos.reduce((s, p) => s + (p.categoria ? p.venda90d : 0), 0) / vendaTotal,
    };
  }, [produtos, fornecedores]);

  const q = normalizar(busca);

  /* ─── Filtros em camadas: busca → atalhos → filtros de coluna ───
     Cada filtro CONTA com todos os outros aplicados e sem o dele (contagem por faceta,
     `linhasDaFaceta`): marcado um fabricante, Categoria/Sugestão/motivos passam a contar só os
     produtos dele — a contagem descreve a tabela da tela, não o catálogo. */
  const fornBusca = useMemo(
    () => fornecedores.filter((f) => !q || [String(f.codFabricante), f.fabricante, f.fornecedor].some((v) => normalizar(v).includes(q))),
    [fornecedores, q],
  );
  const fornComAtalhos = useMemo(
    () => fornBusca.filter((f) => (!soMistos || ehMisto(f)) && (!soCuradoria || f.pendentes > 0)),
    [fornBusca, soMistos, soCuradoria],
  );
  const facetasForn = useMemo(() => {
    const comAtalhos = fornComAtalhos;
    return {
      linhas: Object.fromEntries(
        COLUNAS_FACETA_FORN.map((c) => [c, linhasDaFaceta(comAtalhos, filtrosForn, c, textoFornecedor)]),
      ) as Record<string, FornecedorLinha[]>,
      /* Cada atalho conta com o OUTRO atalho e as colunas aplicados, nunca com ele mesmo. */
      mistos: aplicarFiltrosColuna(fornBusca.filter((f) => !soCuradoria || f.pendentes > 0), filtrosForn, textoFornecedor).filter(ehMisto)
        .length,
      comFila: aplicarFiltrosColuna(fornBusca.filter((f) => !soMistos || ehMisto(f)), filtrosForn, textoFornecedor).filter(
        (f) => f.pendentes > 0,
      ).length,
    };
  }, [fornBusca, fornComAtalhos, soMistos, soCuradoria, filtrosForn]);
  const fornExibidos = useMemo(
    () => ordenar(aplicarFiltrosColuna(fornComAtalhos, filtrosForn, textoFornecedor), ordemForn, numeroFornecedor, textoFornecedor),
    [fornComAtalhos, filtrosForn, ordemForn],
  );

  /* Universo da aba: a Curadoria é só o que pede decisão sobre o PRODUTO — mesmo recorte do KPI
     e do alerta. Antes ela listava também quem só espera o fornecedor (4.526 de 4.527 sem nenhum
     fornecedor classificado), e a fila parecia infinita com o KPI dizendo zero. */
  const universoProd = useMemo(() => (aba === "curadoria" ? produtos.filter(naFila) : produtos), [aba, produtos]);
  const prodBusca = useMemo(
    () => universoProd.filter((p) => !q || [String(p.codigo), p.descricao, p.fabricante, p.fornecedor].some((v) => normalizar(v).includes(q))),
    [universoProd, q],
  );
  const prodComMotivo = useMemo(
    () =>
      prodBusca.filter(
        (p) =>
          motivos.size === 0 || (motivos.has("resolvido") && p.pendencias.length === 0) || p.pendencias.some((m) => motivos.has(m)),
      ),
    [prodBusca, motivos],
  );
  const facetasProd = useMemo(
    () => ({
      linhas: Object.fromEntries(
        COLUNAS_FACETA_PROD.map((c) => [c, linhasDaFaceta(prodComMotivo, filtrosProd, c, textoProduto)]),
      ) as Record<string, ProdutoLinha[]>,
      /* Os atalhos de motivo contam com os filtros de coluna e a busca, sem a própria seleção. */
      motivos: aplicarFiltrosColuna(prodBusca, filtrosProd, textoProduto),
    }),
    [prodBusca, prodComMotivo, filtrosProd],
  );
  const prodExibidos = useMemo(
    () => ordenar(aplicarFiltrosColuna(prodComMotivo, filtrosProd, textoProduto), ordemProd, numeroProduto, textoProduto),
    [prodComMotivo, filtrosProd, ordemProd],
  );

  const idsProd = useMemo(() => prodExibidos.map((p) => p.codigo), [prodExibidos]);
  const selProd = useRangeSelection(idsProd);
  const idsForn = useMemo(() => fornExibidos.map((f) => f.codFabricante), [fornExibidos]);
  const selForn = useRangeSelection(idsForn);

  const paginaProd = prodExibidos.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const marcadosProd = useMemo(() => produtos.filter((p) => selProd.isSelected(p.codigo)), [produtos, selProd]);
  const marcadosForn = useMemo(() => fornecedores.filter((f) => selForn.isSelected(f.codFabricante)), [fornecedores, selForn]);

  useEffect(() => setPagina(1), [aba, busca, filtrosProd, motivos, ordemProd]);
  useEffect(() => {
    selProd.clear();
    selForn.clear();
    setMotivos(new Set());
  }, [aba]); // eslint-disable-line react-hooks/exhaustive-deps

  function trocarOrdem(set: (fn: (o: Ordem) => Ordem) => void) {
    return (key: string) =>
      set((o) => (o.key === key ? { key, dir: o.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "venda90d" ? "desc" : "asc" }));
  }

  async function atualizar() {
    setAtualizando(true);
    try {
      const dados = await utils.fornecedoresClassificacao.painel.fetch({ forcar: true }, { staleTime: 0 });
      utils.fornecedoresClassificacao.painel.setData(undefined, dados);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao atualizar.");
    } finally {
      setAtualizando(false);
    }
  }

  async function baixar() {
    try {
      const r =
        aba === "fornecedores"
          ? await modelo.mutateAsync()
          : await exportar.mutateAsync({ codigos: prodExibidos.length === produtos.length ? undefined : idsProd });
      baixarBase64(r.base64, r.filename);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao exportar.");
    }
  }

  function verProdutos(f: FornecedorLinha) {
    setAberto(null);
    setBusca("");
    setAba("produtos");
    setFiltrosProd({ fabricante: [f.fabricante] });
  }

  function verSemCategoria() {
    setAba("fornecedores");
    setSoMistos(false);
    setSoCuradoria(false);
    setFiltrosForn({ categoria: ["Sem categoria"] });
  }

  /* "Marcar todos" na barra: o checkbox do cabeçalho de produtos marca a PÁGINA (100 linhas). */
  const marcarTodosProd =
    marcadosProd.length > 0 && !selProd.todasSelecionadas && prodExibidos.length > marcadosProd.length
      ? { rotulo: `Marcar ${plural(prodExibidos.length, "o produto do filtro", `os ${int.format(prodExibidos.length)} do filtro`)}`, onClick: selProd.toggleAll }
      : undefined;
  const marcarTodosForn =
    marcadosForn.length > 0 && !selForn.todasSelecionadas
      ? { rotulo: `Marcar os ${int.format(fornExibidos.length)} do filtro`, onClick: selForn.toggleAll }
      : undefined;

  const cfg = alerta.data;
  const carregando = painel.isLoading;

  const titulos: Record<Aba, { titulo: string; contagem: string }> = {
    fornecedores: {
      titulo: "Fornecedores",
      contagem: `${contar(fornExibidos.length, "fornecedor", "fornecedores")}${fornExibidos.length !== fornecedores.length ? ` de ${int.format(fornecedores.length)}` : ""} · um por código de fabricante do ERP`,
    },
    curadoria: {
      titulo: "Fila de curadoria",
      contagem: `${contar(prodExibidos.length, "produto", "produtos")}${prodExibidos.length !== universoProd.length ? ` de ${int.format(universoProd.length)}` : ""} com decisão a tomar`,
    },
    produtos: {
      titulo: "Todos os produtos ativos",
      contagem: `${contar(prodExibidos.length, "produto", "produtos")}${prodExibidos.length !== universoProd.length ? ` de ${int.format(universoProd.length)}` : ""}`,
    },
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-background">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/negocios")}
          icon={Tags}
          title="Classificação de Fornecedores"
          subtitle="A categoria de cada produto vendido — base dos contratos de repasse"
          color="indigo"
          tabs={[
            { value: "fornecedores", label: <Rotulo curto="Fornec." longo="Fornecedores" />, icon: <Factory className="h-4 w-4" /> },
            { value: "curadoria", label: "Curadoria", icon: <ClipboardCheck className="h-4 w-4" /> },
            { value: "produtos", label: "Produtos", icon: <Package className="h-4 w-4" /> },
          ]}
          activeTab={aba}
          onTabChange={(v) => setAba(v as Aba)}
          tabsClassName="sm:max-w-md"
          actions={
            <div className="flex items-center gap-1">
              {podeEditar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="rounded-lg text-muted-foreground hover:text-foreground"
                  onClick={() => setAlertaAberto(true)}
                  title="Configurar o alerta por WhatsApp"
                >
                  <MessageSquare className="mr-1 h-4 w-4" />
                  <span className="hidden text-xs sm:inline">Alerta</span>
                </Button>
              )}
              {podeCriar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="rounded-lg text-muted-foreground hover:text-foreground"
                  onClick={() => setImportarAberto(true)}
                  disabled={!painel.data}
                  title="Importar a planilha de categorias por fornecedor"
                >
                  <Upload className="mr-1 h-4 w-4" />
                  <span className="hidden text-xs sm:inline">Importar</span>
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="rounded-lg text-muted-foreground hover:text-foreground"
                onClick={() => setHistoricoAberto(true)}
                title="Toda alteração de categoria, com quem fez e quando"
              >
                <History className="mr-1 h-4 w-4" />
                <span className="hidden text-xs sm:inline">Histórico</span>
              </Button>
              <PanelHeaderActions
                ultimaAtualizacaoMs={painel.data?.atualizadoEm}
                onAtualizar={atualizar}
                atualizando={atualizando || painel.isFetching}
                onRegras={() => setRegras(true)}
              />
            </div>
          }
        />

        <RegrasFornecedoresModal open={regras} onOpenChange={setRegras} />
        <HistoricoModal open={historicoAberto} onOpenChange={setHistoricoAberto} />
        {podeEditar && <AlertaFornecedoresModal open={alertaAberto} onOpenChange={setAlertaAberto} />}
        {podeCriar && <ImportarFornecedoresModal open={importarAberto} onOpenChange={setImportarAberto} fornecedores={fornecedores} />}
        <FornecedorModal fornecedor={aberto} podeEditar={podeEditar} podeExcluir={podeExcluir} onFechar={() => setAberto(null)} onVerProdutos={verProdutos} />

        {painel.isError ? (
          <Card className="border-red-200 bg-red-50">
            <CardContent className="flex items-start gap-3 p-4 text-sm text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <p className="font-medium">Não foi possível carregar os produtos do ERP.</p>
                <p className="mt-0.5 break-words text-xs">{painel.error.message}</p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <>
            <KpiGrid cols={4}>
              <KpiCard
                title="Fornecedores sem categoria"
                value={carregando ? "—" : kpi.semCategoria}
                loading={carregando}
                icon={<Factory className="h-4 w-4" />}
                iconColor={kpi.semCategoria > 0 ? "text-red-500" : "text-emerald-500"}
                sublabel={kpi.semCategoria > 0 ? `${pct.format(kpi.vendaSemCategoria * 100)}% da venda de 90 dias` : "todos classificados"}
                tone={carregando ? "default" : kpi.semCategoria > 0 ? "danger" : "success"}
                pulse={kpi.semCategoria > 0}
                valueClassName="tabular-nums"
                active={aba === "fornecedores" && (filtrosForn.categoria ?? []).includes("Sem categoria")}
                onClick={verSemCategoria}
              />
              <KpiCard
                title="Aguardando curadoria"
                value={carregando ? "—" : kpi.curadoria}
                loading={carregando}
                icon={<ClipboardCheck className="h-4 w-4" />}
                iconColor={kpi.curadoria > 0 ? "text-amber-500" : "text-emerald-500"}
                sublabel="produtos com decisão a tomar"
                tone={carregando ? "default" : kpi.curadoria > 0 ? "warning" : "default"}
                valueClassName="tabular-nums"
                active={aba === "curadoria"}
                onClick={() => setAba("curadoria")}
              />
              <KpiCard
                title="Venda classificada"
                value={carregando ? "—" : `${pct.format(kpi.classificada * 100)}%`}
                loading={carregando}
                icon={<PieChart className="h-4 w-4" />}
                iconColor="text-indigo-500"
                sublabel="da venda de 90 dias com categoria em vigor · ver os sem categoria"
                valueClassName="tabular-nums"
                active={aba === "produtos" && (filtrosProd.categoria ?? []).includes("Sem categoria")}
                onClick={() => {
                  setBusca("");
                  setAba("produtos");
                  setFiltrosProd({ categoria: ["Sem categoria"] });
                }}
              />
              <KpiCard
                title="Alerta WhatsApp"
                value={!cfg ? "—" : !cfg.ativo ? "Desligado" : cfg.destinoIds.length > 0 ? "Ligado" : "Sem contato"}
                loading={alerta.isLoading}
                icon={<MessageSquare className="h-4 w-4" />}
                iconColor={cfg?.ativo && cfg.destinoIds.length > 0 ? "text-emerald-500" : "text-slate-400"}
                sublabel={cfg ? (cfg.ativo ? `${descreverAlerta(cfg)} · ${descreverAgenda(cfg)}` : "desligado no painel") : undefined}
                valueClassName="text-xl"
                onClick={podeEditar ? () => setAlertaAberto(true) : undefined}
              />
            </KpiGrid>

              <Card className="border-slate-200 shadow-sm">
                <CardHeader className="space-y-3 px-4 pb-3 sm:px-6">
                  <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-0.5">
                      <CardTitle className="text-base text-slate-900 dark:text-foreground">{titulos[aba].titulo}</CardTitle>
                      <CardDescription className="text-xs">{carregando ? "Carregando…" : titulos[aba].contagem}</CardDescription>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <div className="relative w-full sm:w-72">
                        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          placeholder={aba === "fornecedores" ? "Buscar código, fabricante ou fornecedor…" : "Buscar código, produto ou fabricante…"}
                          value={busca}
                          onChange={(e) => setBusca(e.target.value)}
                          className="h-8 pl-8 text-xs"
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
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 shrink-0 gap-1.5 text-xs"
                        onClick={baixar}
                        disabled={exportar.isPending || modelo.isPending || carregando}
                        title={aba === "fornecedores" ? "Baixa o cadastro no formato do modelo de importação" : "Exportar os produtos exibidos em XLSX"}
                      >
                        {exportar.isPending || modelo.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                        Exportar
                      </Button>
                    </div>
                  </div>
                  {!carregando &&
                    (aba === "fornecedores" ? (
                      <FiltrosFornecedores
                        facetas={facetasForn.linhas}
                        contagemMistos={facetasForn.mistos}
                        contagemCuradoria={facetasForn.comFila}
                        filtros={filtrosForn}
                        onFiltros={setFiltrosForn}
                        soMistos={soMistos}
                        onSoMistos={setSoMistos}
                        soCuradoria={soCuradoria}
                        onSoCuradoria={setSoCuradoria}
                      />
                    ) : universoProd.length > 0 ? (
                      <FiltrosProdutos
                        facetas={facetasProd.linhas}
                        linhasDosMotivos={facetasProd.motivos}
                        motivosDisponiveis={aba === "curadoria" ? MOTIVOS_DA_FILA : MOTIVOS_DE_PRODUTOS}
                        motivos={motivos}
                        onMotivos={setMotivos}
                        filtros={filtrosProd}
                        onFiltros={setFiltrosProd}
                        completo={aba === "produtos"}
                      />
                    ) : null)}
                </CardHeader>

                <CardContent className="space-y-2 px-2 pb-3 sm:px-4">
                  {carregando ? (
                    <div className="space-y-2 p-2">
                      {Array.from({ length: 8 }, (_, i) => (
                        <Skeleton key={i} className="h-8 w-full" />
                      ))}
                    </div>
                  ) : aba === "fornecedores" ? (
                    <>
                      {podeEditar && marcadosForn.length > 0 && (
                        <BarraFornecedores marcados={marcadosForn} onLimpar={selForn.clear} marcarTodos={marcarTodosForn} />
                      )}
                      {fornExibidos.length === 0 ? (
                        <p className="px-2 py-8 text-center text-sm text-muted-foreground">Nenhum fornecedor para a busca e os filtros atuais.</p>
                      ) : (
                        <FornecedoresTabela
                          linhas={fornExibidos}
                          base={fornComAtalhos}
                          ordem={ordemForn}
                          onOrdenar={trocarOrdem(setOrdemForn)}
                          filtros={filtrosForn}
                          onFiltros={setFiltrosForn}
                          onAbrir={setAberto}
                          selecao={podeEditar ? selForn : undefined}
                        />
                      )}
                    </>
                  ) : aba === "curadoria" && universoProd.length === 0 ? (
                    <Vazio
                      titulo="Nenhuma decisão a tomar"
                      acoes={
                        kpi.semCategoria > 0 ? (
                          <>
                            {podeCriar && (
                              <Button size="sm" className="gap-1.5" onClick={() => setImportarAberto(true)}>
                                <Upload className="h-3.5 w-3.5" /> Importar planilha
                              </Button>
                            )}
                            <Button size="sm" variant="outline" className="gap-1.5" onClick={verSemCategoria}>
                              <Factory className="h-3.5 w-3.5" /> Ver os sem categoria
                            </Button>
                          </>
                        ) : undefined
                      }
                    >
                      {kpi.semCategoria > 0
                        ? `${contar(kpi.semCategoria, "fornecedor ainda está", "fornecedores ainda estão")} sem categoria. Os produtos deles se resolvem de uma vez classificando o fornecedor; a fila só recebe o que pede decisão sobre o produto (sugestão que diverge, medicamento "Outros", NCM que mudou).`
                        : "Todos os produtos têm categoria em vigor e nada pede decisão."}
                    </Vazio>
                  ) : (
                    <>
                      {podeEditar && marcadosProd.length > 0 && (
                        <BarraCuradoria marcados={marcadosProd} podeExcluir={podeExcluir} onLimpar={selProd.clear} marcarTodos={marcarTodosProd} />
                      )}
                      {prodExibidos.length === 0 ? (
                        <p className="px-2 py-8 text-center text-sm text-muted-foreground">Nenhum produto para a busca e os filtros atuais.</p>
                      ) : (
                        <>
                          <ProdutosTabela
                            id={aba === "curadoria" ? "fornecedores-curadoria" : "fornecedores-produtos"}
                            linhas={paginaProd}
                            base={prodComMotivo}
                            ordem={ordemProd}
                            onOrdenar={trocarOrdem(setOrdemProd)}
                            filtros={filtrosProd}
                            onFiltros={setFiltrosProd}
                            selecao={podeEditar ? { ...selProd, idsDaPagina: paginaProd.map((p) => p.codigo) } : undefined}
                          />
                          <DataTablePagination page={pagina} pageSize={POR_PAGINA} total={prodExibidos.length} onPageChange={setPagina} itemLabel="produtos" />
                        </>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
          </>
        )}
      </div>
    </div>
  );
}
