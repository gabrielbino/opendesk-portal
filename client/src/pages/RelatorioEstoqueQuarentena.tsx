import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Boxes, DollarSign, Download, Factory, Loader2, Package, Search, ShieldAlert, Tag, X } from "lucide-react";

import PanelHeader from "@/components/PanelHeader";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import SegmentedTabs from "@/components/SegmentedTabs";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import MultiSelectFilter from "@/components/MultiSelectFilter";
import TabelaEstoque, { textoDaColunaEstoque } from "@/components/relatorios/TabelaEstoque";
import TopBarras from "@/components/relatorios/TopBarras";
import PizzaQuarentenaEstab from "@/components/relatorios/PizzaQuarentenaEstab";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { aplicarFiltrosColuna, type FiltroColunas } from "@shared/tabelaColunas";
import { REGIOES, type RegiaoRelatorio } from "@shared/relatoriosVendas";
import {
  SITUACOES_ESTOQUE,
  filtrarPorSituacao,
  quarentenaPorEstabelecimento,
  topQuarentena,
  totalizarEstoque,
  type SituacaoEstoque,
} from "@shared/relatoriosEstoque";

const int = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const pc = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** "82,3% do total" — quanto das unidades está nesta situação. */
const parteDoTotal = (parte: number, total: number) => (total > 0 ? `${pc.format((parte / total) * 100)}% do total` : "—");

/** Busca por nome, código, EAN ou fabricante, sem acento nem caixa. */
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * **Relatórios → Estoque Disponível × Quarentena.**
 *
 * Foto do estoque AGORA (consulta 1048), por produto: o disponível e o que está em quarentena, em
 * quantidade, custo e preço de venda. Abas SC | RS | Unificado (fusão das duas, ver
 * `server/relatoriosEstoqueFontes.ts`).
 *
 * Os cards somam o que está **em tela** — situação, slicers, busca e funis das colunas incluídos — e a
 * planilha exporta o mesmo recorte. Card que soma uma coisa e tabela que mostra outra é o tipo de
 * divergência que faz o operador desconfiar dos dois.
 */
export default function RelatorioEstoqueQuarentena() {
  const [, setLocation] = useLocation();
  const [regiao, setRegiao] = useState<RegiaoRelatorio>("UNIFICADO");
  const [situacao, setSituacao] = useState<SituacaoEstoque>("todos");
  const [busca, setBusca] = useState("");
  const [filtros, setFiltros] = useState<FiltroColunas>({});
  const [fabricantesSel, setFabricantesSel] = useState<Set<string>>(new Set());
  const [produtosSel, setProdutosSel] = useState<Set<string>>(new Set());

  const consulta = trpc.relatorios.estoque.useQuery({ regiao }, { staleTime: 5 * 60_000 });
  const utils = trpc.useUtils();
  const [atualizando, setAtualizando] = useState(false);
  const exportar = trpc.relatorios.exportEstoqueXlsx.useMutation();

  /* Trocar de região zera os funis: os valores de uma região não existem na outra. */
  useEffect(() => setFiltros({}), [regiao]);

  const todos = useMemo(() => consulta.data?.itens ?? [], [consulta.data]);
  const porSituacao = useMemo(() => filtrarPorSituacao(todos, situacao), [todos, situacao]);

  /**
   * Slicers (Fabricante → Produto), em CASCATA como no Power BI: as opções de fabricante saem do
   * universo da situação, e as de produto só dos fabricantes escolhidos. Produto vai pelo CÓDIGO
   * (dois produtos podem ter o mesmo nome); fabricante pelo nome, que é o que a consulta manda.
   */
  const opcoesFabricante = useMemo(
    () => Array.from(new Set(porSituacao.map((i) => i.fabricante).filter(Boolean))).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [porSituacao],
  );
  const doFabricante = useMemo(
    () => (fabricantesSel.size === 0 ? porSituacao : porSituacao.filter((i) => fabricantesSel.has(i.fabricante))),
    [porSituacao, fabricantesSel],
  );
  const opcoesProduto = useMemo(
    () => doFabricante.map((i) => ({ value: String(i.codigo), label: `${i.produto} · ${i.codigo}` })),
    [doFabricante],
  );
  const doSlicer = useMemo(
    () => (produtosSel.size === 0 ? doFabricante : doFabricante.filter((i) => produtosSel.has(String(i.codigo)))),
    [doFabricante, produtosSel],
  );
  const alternar = (setter: typeof setFabricantesSel) => (valor: string) =>
    setter((prev) => {
      const proximo = new Set(prev);
      if (proximo.has(valor)) proximo.delete(valor);
      else proximo.add(valor);
      return proximo;
    });

  /** Universo do funil: situação + slicers + busca, ANTES do filtro de coluna. */
  const universo = useMemo(() => {
    const termo = semAcento(busca.trim());
    if (!termo) return doSlicer;
    return doSlicer.filter(
      (i) =>
        semAcento(i.produto).includes(termo) ||
        String(i.codigo).includes(termo) ||
        i.ean.includes(termo) ||
        semAcento(i.fabricante).includes(termo),
    );
  }, [doSlicer, busca]);

  const emTela = useMemo(
    () => aplicarFiltrosColuna(universo, filtros, textoDaColunaEstoque),
    [universo, filtros],
  );
  const totais = useMemo(() => totalizarEstoque(emTela), [emTela]);
  /**
   * A situação escolhida também decide QUAIS faixas de cards aparecem: "Todos" mostra Total,
   * Disponível e Quarentena; cada uma das outras mostra só a sua (e os tops de quarentena só onde a
   * quarentena está em foco). Quem quer ver só a quarentena escolhe e o resto sai da frente.
   */
  const mostraTotal = situacao === "todos";
  const mostraDisponivel = situacao !== "quarentena";
  const mostraQuarentena = situacao !== "disponivel";
  const topFabricantes = useMemo(() => topQuarentena(emTela, "fabricante", 10), [emTela]);
  const topProdutos = useMemo(() => topQuarentena(emTela, "produto", 10), [emTela]);
  /* A pizza SC × RS só no Unificado: numa aba de um estado ela seria um círculo de 100%. */
  const pizzaVisivel = regiao === "UNIFICADO";
  const fatiasQuarentena = useMemo(() => quarentenaPorEstabelecimento(emTela), [emTela]);
  const contagemSituacao = useMemo(
    () => Object.fromEntries(SITUACOES_ESTOQUE.map((s) => [s.valor, filtrarPorSituacao(todos, s.valor).length])),
    [todos],
  );

  async function atualizar() {
    setAtualizando(true);
    try {
      const novo = await utils.relatorios.estoque.fetch({ regiao, forcar: true });
      utils.relatorios.estoque.setData({ regiao }, novo);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAtualizando(false);
    }
  }

  async function baixar() {
    /* Recorte inteiro = sem lista; com filtro ativo, manda os códigos do que está em tela. */
    const recortado = emTela.length !== todos.length;
    try {
      const r = await exportar.mutateAsync({
        regiao,
        codigos: recortado ? emTela.map((i) => i.codigo) : undefined,
      });
      baixarBase64(r.base64, r.filename);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const carregando = consulta.isLoading;
  const rotuloRegiao = REGIOES.find((r) => r.valor === regiao)?.rotulo ?? regiao;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-background">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/relatorios")}
          backLabel="Relatórios"
          icon={Boxes}
          color="teal"
          title="Estoque Disponível × Quarentena"
          subtitle="Quantidade, custo médio e preço de venda do estoque, por produto"
          actions={
            <PanelHeaderActions
              ultimaAtualizacaoMs={consulta.data?.atualizadoEm}
              onAtualizar={atualizar}
              atualizando={atualizando}
            />
          }
        />

        <SegmentedTabs
          value={regiao}
          onValueChange={(v) => setRegiao(v as RegiaoRelatorio)}
          options={REGIOES.map((r) => ({ value: r.valor, label: r.rotulo }))}
        />

        {/* Situação — filtro rápido acima dos KPIs (padrão dos painéis de estoque) */}
        <div className="flex flex-wrap gap-2">
          {SITUACOES_ESTOQUE.map((s) => {
            const ativo = situacao === s.valor;
            return (
              <button
                key={s.valor}
                type="button"
                onClick={() => setSituacao(s.valor)}
                aria-pressed={ativo}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition",
                  ativo
                    ? "border-slate-700 bg-slate-700 text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300",
                )}
              >
                {s.rotulo}
                <span
                  className={cn(
                    "inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1 py-0.5 text-[10px] font-bold",
                    ativo ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500 dark:bg-slate-800",
                  )}
                >
                  {carregando ? "…" : int.format(contagemSituacao[s.valor] ?? 0)}
                </span>
              </button>
            );
          })}
        </div>

        {/* KPIs — Total (disponível + quarentena) */}
        {mostraTotal && (
          <section className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">Total</h2>
            <KpiGrid cols={3}>
              <KpiCard
                title="Quantidade total"
                value={int.format(totais.qtdTotal)}
                sublabel={contar(totais.produtos, "produto", "produtos")}
                loading={carregando}
                icon={<Boxes className="h-4 w-4" />}
                iconColor="text-slate-500"
                tooltip="Todas as unidades em estoque (disponível + quarentena) dos produtos em tela"
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Custo total"
                value={brl.format(totais.custoTotal)}
                sublabel="a custo médio"
                loading={carregando}
                icon={<DollarSign className="h-4 w-4" />}
                iconColor="text-slate-500"
                tooltip="Custo médio de todo o estoque (disponível + quarentena), somado produto a produto"
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Preço de venda total"
                value={brl.format(totais.vendaTotal)}
                sublabel="a preço de venda"
                loading={carregando}
                icon={<Tag className="h-4 w-4" />}
                iconColor="text-slate-500"
                tooltip="Todo o estoque (disponível + quarentena) a preço de venda, somado produto a produto"
                valueClassName="tabular-nums"
              />
            </KpiGrid>
          </section>
        )}

        {/* KPIs — Disponível */}
        {mostraDisponivel && (
          <section className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-400">Disponível (apto à venda)</h2>
            <KpiGrid cols={3}>
              <KpiCard
                title="Quantidade disponível"
                value={int.format(totais.qtdDisponivel)}
                sublabel={parteDoTotal(totais.qtdDisponivel, totais.qtdTotal)}
                loading={carregando}
                icon={<Package className="h-4 w-4" />}
                iconColor="text-teal-600"
                tooltip="Soma das unidades disponíveis dos produtos em tela"
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Custo disponível"
                value={brl.format(totais.custoDisponivel)}
                sublabel="a custo médio"
                loading={carregando}
                icon={<DollarSign className="h-4 w-4" />}
                iconColor="text-teal-600"
                tooltip="Custo médio do estoque disponível, somado produto a produto"
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Preço de venda disponível"
                value={brl.format(totais.vendaDisponivel)}
                sublabel="a preço de venda"
                loading={carregando}
                icon={<Tag className="h-4 w-4" />}
                iconColor="text-teal-600"
                tooltip="Estoque disponível a preço de venda, somado produto a produto"
                valueClassName="tabular-nums"
              />
            </KpiGrid>
          </section>
        )}

        {/* KPIs — Quarentena */}
        {mostraQuarentena && (
          <section className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">Quarentena</h2>
            <KpiGrid cols={3}>
              <KpiCard
                title="Quantidade em quarentena"
                value={int.format(totais.qtdQuarentena)}
                sublabel={`${contar(totais.produtosEmQuarentena, "produto", "produtos")} · ${parteDoTotal(totais.qtdQuarentena, totais.qtdTotal)}`}
                loading={carregando}
                icon={<ShieldAlert className="h-4 w-4" />}
                iconColor="text-amber-600"
                tooltip="Soma das unidades em quarentena dos produtos em tela"
                valueClassName="tabular-nums text-amber-700 dark:text-amber-400"
                tone={totais.qtdQuarentena > 0 ? "warning" : "default"}
              />
              <KpiCard
                title="Custo em quarentena"
                value={brl.format(totais.custoQuarentena)}
                sublabel="a custo médio"
                loading={carregando}
                icon={<DollarSign className="h-4 w-4" />}
                iconColor="text-amber-600"
                tooltip="Custo médio do estoque em quarentena, somado produto a produto"
                valueClassName="tabular-nums text-amber-700 dark:text-amber-400"
                tone={totais.qtdQuarentena > 0 ? "warning" : "default"}
              />
              <KpiCard
                title="Preço de venda em quarentena"
                value={brl.format(totais.vendaQuarentena)}
                sublabel="a preço de venda"
                loading={carregando}
                icon={<Tag className="h-4 w-4" />}
                iconColor="text-amber-600"
                tooltip="Estoque em quarentena a preço de venda, somado produto a produto"
                valueClassName="tabular-nums text-amber-700 dark:text-amber-400"
                tone={totais.qtdQuarentena > 0 ? "warning" : "default"}
              />
            </KpiGrid>
          </section>
        )}

        {/* Pizza SC × RS (só no Unificado) + Top 10 da quarentena — mesmo desenho dos tops de Vendas por Fabricante; seguem o recorte em tela. */}
        {mostraQuarentena && (
          <div className={cn("grid grid-cols-1 gap-4 lg:grid-cols-2", pizzaVisivel && "xl:grid-cols-3")}>
            {pizzaVisivel && (
              <div className="lg:col-span-2 xl:col-span-1 [&>*]:h-full">
                <PizzaQuarentenaEstab fatias={fatiasQuarentena} carregando={carregando} />
              </div>
            )}
            <TopBarras
              titulo="Top 10 fabricantes em quarentena"
              descricao="Por custo em quarentena · unidades no detalhe"
              itens={topFabricantes}
              cor="#b45309"
              rotuloValor="Custo em quarentena"
              rotulosNasBarras
              vazio={carregando ? "Carregando…" : "Nenhum produto em quarentena no recorte."}
            />
            <TopBarras
              titulo="Top 10 produtos em quarentena"
              descricao="Por custo em quarentena · unidades no detalhe"
              itens={topProdutos}
              cor="#c2410c"
              rotuloValor="Custo em quarentena"
              rotulosNasBarras
              vazio={carregando ? "Carregando…" : "Nenhum produto em quarentena no recorte."}
            />
          </div>
        )}

        <Card className="border-slate-200 shadow-sm dark:border-slate-800">
          <CardHeader className="px-4 pb-2 sm:px-6">
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-0.5">
                <CardTitle className="text-base">Estoque — {rotuloRegiao}</CardTitle>
                <CardDescription className="text-xs">{contar(emTela.length, "produto", "produtos")}</CardDescription>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Buscar produto, código, EAN ou fabricante..."
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    className="h-8 pl-8 text-xs"
                  />
                  {busca && (
                    <button
                      type="button"
                      onClick={() => setBusca("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label="Limpar busca"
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
                  disabled={exportar.isPending || emTela.length === 0}
                  title="Exportar o que está em tela (filtros aplicados) em XLSX, com aba de resumo"
                >
                  {exportar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  Exportar
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            {/* Slicers — Fabricante → Produto, em cascata. Ficam acima da grade e valem para os cards e o export. */}
            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <MultiSelectFilter
                icon={<Factory className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                label="Fabricante"
                pluralize={(n) => contar(n, "fabricante", "fabricantes")}
                options={opcoesFabricante}
                selected={fabricantesSel}
                onToggle={alternar(setFabricantesSel)}
                onClear={() => setFabricantesSel(new Set())}
                searchPlaceholder="Buscar fabricante…"
                emptyLabel="Nenhum fabricante."
                align="start"
                triggerClassName="w-full sm:w-[220px]"
                contentClassName="w-72"
              />
              <MultiSelectFilter
                icon={<Package className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                label="Produto"
                pluralize={(n) => contar(n, "produto", "produtos")}
                options={opcoesProduto}
                selected={produtosSel}
                onToggle={alternar(setProdutosSel)}
                onClear={() => setProdutosSel(new Set())}
                searchPlaceholder="Buscar produto ou código…"
                emptyLabel="Nenhum produto."
                align="start"
                triggerClassName="w-full sm:w-[260px]"
                contentClassName="w-[min(24rem,calc(100vw-2rem))]"
              />
              {(fabricantesSel.size > 0 || produtosSel.size > 0) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1 text-xs text-muted-foreground"
                  onClick={() => {
                    setFabricantesSel(new Set());
                    setProdutosSel(new Set());
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                  Limpar slicers
                </Button>
              )}
            </div>
            {carregando ? (
              <div className="space-y-2">
                {Array.from({ length: 8 }).map((_, i) => (
                  <Skeleton key={i} className="h-7 w-full" />
                ))}
              </div>
            ) : consulta.error ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                {consulta.error.message}
              </div>
            ) : universo.length === 0 ? (
              <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 text-center dark:border-slate-800 dark:bg-slate-900">
                <Boxes className="h-8 w-8 text-slate-400" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">Nenhum produto encontrado</p>
                <p className="text-xs text-slate-500">
                  {busca || situacao !== "todos" || fabricantesSel.size > 0 || produtosSel.size > 0
                    ? "Refine a busca, os slicers ou a situação."
                    : "A consulta não devolveu estoque para esta visão."}
                </p>
              </div>
            ) : (
              <TabelaEstoque itens={emTela} universo={universo} filtros={filtros} onFiltros={setFiltros} />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
