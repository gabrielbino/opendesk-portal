import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { AlertTriangle, Apple, Factory, FileDown, FileSpreadsheet, Layers, Loader2, Package, PackageSearch, Pill, Search, Tags, X } from "lucide-react";
import { toast } from "sonner";

import { DataTablePagination } from "@/components/DataTablePagination";
import KpiGrid from "@/components/KpiGrid";
import MultiSelectFilter from "@/components/MultiSelectFilter";
import PanelHeader from "@/components/PanelHeader";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import SegmentedTabs from "@/components/SegmentedTabs";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import TabelaProdutosERP, { type OrdemProdutos } from "@/components/relatorios/produtosERP/TabelaProdutosERP";
import KpiCard from "@/components/templates/KpiCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  ABAS_PRODUTOS,
  CATEGORIAS_PRODUTO,
  COLUNAS_PRODUTOS,
  SEM_LINHA,
  aplicarFiltroProdutos,
  casaBuscaProduto,
  descreverFiltros,
  naAba,
  resumoProdutos,
  textoDaColunaProduto,
  type AbaProdutos,
  type ProdutoERP,
} from "@shared/produtosERP";
import { aplicarFiltrosColuna, type FiltroColunas } from "@shared/tabelaColunas";

/**
 * Relatórios → **Produtos Cadastrados** (chave técnica `produtos-erp`): o cadastro de produtos do ERP, ao vivo da consulta 1064
 * (cache de 10 min no servidor). Filtros de fabricante, linha e categoria (medicamento, alimento… —
 * derivada da linha), busca, grade no "modo Excel" (colunas configuráveis, salvas no navegador) e
 * exportação em Excel e PDF exatamente como a tela está. Ver docs/relatorios-handoff.md.
 */
const ERRO_DEFINITIVO = new Set(["PRECONDITION_FAILED", "FORBIDDEN", "UNAUTHORIZED", "BAD_REQUEST"]);
const POR_PAGINA = 200;
const SEM_PRODUTOS: ProdutoERP[] = [];
const NUMERICA = new Map(COLUNAS_PRODUTOS.filter((c) => c.numero).map((c) => [c.key, c.numero!]));

const alternarEm = (setter: (f: (prev: Set<string>) => Set<string>) => void) => (valor: string) =>
  setter((prev) => {
    const proximo = new Set(prev);
    if (proximo.has(valor)) proximo.delete(valor);
    else proximo.add(valor);
    return proximo;
  });

export default function RelatorioProdutosERP() {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();

  const consulta = trpc.relatorios.produtosERP.useQuery(undefined, {
    staleTime: 5 * 60_000,
    retry: (tentativas, erro) => !ERRO_DEFINITIVO.has(erro.data?.code ?? "") && tentativas < 2,
  });
  const todos = consulta.data?.produtos ?? SEM_PRODUTOS;

  const [fabricantes, setFabricantes] = useState<Set<string>>(new Set());
  const [linhas, setLinhas] = useState<Set<string>>(new Set());
  const [categorias, setCategorias] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState("");
  const [filtros, setFiltros] = useState<FiltroColunas>({});
  const [ordem, setOrdem] = useState<OrdemProdutos>({ key: "descricao", dir: "asc" });
  const [colunasDaTela, setColunasDaTela] = useState<string[] | undefined>(undefined);
  const [atualizando, setAtualizando] = useState(false);

  /* Aba SC / RS / Unificado: SC e RS = com estoque no estado (1048); Unificado = todos. */
  const [aba, setAba] = useState<AbaProdutos>("UNIFICADO");
  const estoqueDisponivel = consulta.data?.estoqueDisponivel ?? true;
  const daAba = useMemo(() => todos.filter((p) => naAba(p, aba)), [todos, aba]);

  const filtroBarra = useMemo(
    () => ({ fabricantes: Array.from(fabricantes), linhas: Array.from(linhas), categorias: Array.from(categorias) }),
    [fabricantes, linhas, categorias],
  );

  /* Opções: as de fabricante e linha só mostram o que existe dentro das outras escolhas (cascata). */
  const opcoesFabricante = useMemo(
    () =>
      Array.from(new Set(aplicarFiltroProdutos(daAba, { ...filtroBarra, fabricantes: [] }).map((p) => p.fabricante))).sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
    [daAba, filtroBarra],
  );
  const opcoesLinha = useMemo(
    () =>
      Array.from(new Set(aplicarFiltroProdutos(daAba, { ...filtroBarra, linhas: [] }).map((p) => p.linha || SEM_LINHA))).sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
    [daAba, filtroBarra],
  );

  /* Base ANTES dos funis (barra + busca já aplicadas): opções e contagem por faceta dos funis. */
  const base = useMemo(
    () => aplicarFiltroProdutos(daAba, filtroBarra).filter((p) => casaBuscaProduto(p, busca)),
    [daAba, filtroBarra, busca],
  );

  const exibidos = useMemo(() => {
    const filtrados = aplicarFiltrosColuna(base, filtros, textoDaColunaProduto);
    const sinal = ordem.dir === "asc" ? 1 : -1;
    const numero = NUMERICA.get(ordem.key);
    return [...filtrados].sort((a, b) => {
      let d: number;
      if (numero) d = (numero(a) ?? -Infinity) - (numero(b) ?? -Infinity);
      else d = textoDaColunaProduto(a, ordem.key).localeCompare(textoDaColunaProduto(b, ordem.key), "pt-BR", { numeric: true });
      return d * sinal || a.codigo - b.codigo;
    });
  }, [base, filtros, ordem]);

  const resumo = useMemo(() => resumoProdutos(exibidos), [exibidos]);

  const [pagina, setPagina] = useState(1);
  const totalPaginas = Math.max(1, Math.ceil(exibidos.length / POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  useEffect(() => setPagina(1), [exibidos]);
  const daPagina = useMemo(
    () => exibidos.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA),
    [exibidos, paginaAtual],
  );

  function ordenar(key: string) {
    setOrdem((o) => (o.key === key ? { key, dir: o.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  }

  async function atualizar() {
    setAtualizando(true);
    try {
      const dados = await utils.relatorios.produtosERP.fetch({ forcar: true }, { staleTime: 0 });
      utils.relatorios.produtosERP.setData(undefined, dados);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao atualizar.");
    } finally {
      setAtualizando(false);
    }
  }

  const exportar = trpc.relatorios.exportProdutosERP.useMutation();
  const [formatoEmCurso, setFormatoEmCurso] = useState<"xlsx" | "pdf" | null>(null);
  async function baixar(formato: "xlsx" | "pdf") {
    const recortado = exibidos.length !== todos.length;
    setFormatoEmCurso(formato);
    try {
      const r = await exportar.mutateAsync({
        formato,
        codigos: recortado ? exibidos.map((p) => p.codigo) : undefined,
        colunas: colunasDaTela,
        filtros: descreverFiltros({ ...filtroBarra, busca, aba }),
      });
      baixarBase64(r.base64, r.filename, formato === "pdf" ? "application/pdf" : undefined);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao exportar.");
    } finally {
      setFormatoEmCurso(null);
    }
  }

  const carregando = consulta.isLoading;
  const filtrosAtivos = fabricantes.size > 0 || linhas.size > 0 || categorias.size > 0;

  return (
    <div className="min-h-screen bg-slate-50">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/relatorios")}
          icon={PackageSearch}
          title="Produtos Cadastrados"
          subtitle="Cadastro de produtos do ERP"
          color="teal"
          actions={
            <PanelHeaderActions
              ultimaAtualizacaoMs={consulta.data?.atualizadoEm}
              onAtualizar={atualizar}
              atualizando={atualizando || consulta.isFetching}
            />
          }
        />

        {/* Estado pelo ESTOQUE (a 1064 é o cadastro único): SC e RS = com estoque no estado. */}
        <div className="space-y-1">
          <SegmentedTabs
            value={aba}
            onValueChange={(v) => setAba(v as AbaProdutos)}
            options={ABAS_PRODUTOS.map((a) => ({
              value: a.valor,
              label: a.rotulo,
              desabilitadaPorque:
                a.valor !== "UNIFICADO" && !estoqueDisponivel
                  ? "O estoque por estado não pôde ser carregado agora — tente Atualizar."
                  : undefined,
            }))}
            className="sm:max-w-xs"
          />
          {aba !== "UNIFICADO" && (
            <p className="text-xs text-muted-foreground">
              Produtos com estoque em {aba}. Produto sem estoque no estado aparece só no Unificado.
            </p>
          )}
        </div>

        {/* Filtros: fabricante, linha e categoria (derivada da linha), em cascata. */}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <MultiSelectFilter
            icon={<Factory className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            label="Fabricante"
            pluralize={(n) => contar(n, "fabricante", "fabricantes")}
            options={opcoesFabricante}
            selected={fabricantes}
            onToggle={alternarEm(setFabricantes)}
            onClear={() => setFabricantes(new Set())}
            searchPlaceholder="Buscar fabricante…"
            emptyLabel={carregando ? "Carregando…" : "Nenhum fabricante."}
            align="start"
            triggerClassName="w-full sm:w-[210px]"
            contentClassName="w-72"
          />
          <MultiSelectFilter
            icon={<Layers className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            label="Linha"
            pluralize={(n) => contar(n, "linha", "linhas")}
            options={opcoesLinha}
            selected={linhas}
            onToggle={alternarEm(setLinhas)}
            onClear={() => setLinhas(new Set())}
            searchPlaceholder="Buscar linha…"
            emptyLabel={carregando ? "Carregando…" : "Nenhuma linha."}
            align="start"
            triggerClassName="w-full sm:w-[210px]"
            contentClassName="w-72"
          />
          <MultiSelectFilter
            icon={<Tags className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            label="Categoria"
            pluralize={(n) => contar(n, "categoria", "categorias")}
            options={[...CATEGORIAS_PRODUTO]}
            selected={categorias}
            onToggle={alternarEm(setCategorias)}
            onClear={() => setCategorias(new Set())}
            align="start"
            triggerClassName="w-full sm:w-[190px]"
            contentClassName="w-60"
          />
          {filtrosAtivos && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1 text-xs text-muted-foreground"
              onClick={() => {
                setFabricantes(new Set());
                setLinhas(new Set());
                setCategorias(new Set());
              }}
            >
              <X className="h-3.5 w-3.5" /> Limpar
            </Button>
          )}
        </div>

        {consulta.isError ? (
          <Card className="border-red-200 bg-red-50">
            <CardContent className="flex items-start gap-3 p-4 text-sm text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <p className="font-medium">Não foi possível carregar o cadastro de produtos.</p>
                <p className="mt-0.5 break-words text-xs">{consulta.error.message}</p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <>
            <KpiGrid cols={4}>
              <KpiCard
                title="Produtos"
                value={carregando ? "—" : resumo.produtos.toLocaleString("pt-BR")}
                loading={carregando}
                icon={<Package className="h-4 w-4" />}
                iconColor="text-teal-600"
                sublabel={carregando ? undefined : contar(resumo.fabricantes, "fabricante", "fabricantes")}
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Medicamentos"
                value={carregando ? "—" : resumo.medicamentos.toLocaleString("pt-BR")}
                loading={carregando}
                icon={<Pill className="h-4 w-4" />}
                iconColor="text-emerald-600"
                sublabel={carregando ? undefined : contar(resumo.controlados, "controlado", "controlados")}
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Alimentos"
                value={carregando ? "—" : resumo.alimentos.toLocaleString("pt-BR")}
                loading={carregando}
                icon={<Apple className="h-4 w-4" />}
                iconColor="text-amber-600"
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Outros"
                value={carregando ? "—" : (resumo.produtos - resumo.medicamentos - resumo.alimentos).toLocaleString("pt-BR")}
                loading={carregando}
                icon={<Layers className="h-4 w-4" />}
                iconColor="text-slate-500"
                sublabel="perfumaria, acessórios e demais"
                valueClassName="tabular-nums"
              />
            </KpiGrid>

            <Card className="border-slate-200 shadow-sm">
              <CardHeader className="px-4 pb-2 sm:px-6">
                <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-0.5">
                    <CardTitle className="text-base text-slate-900">Produtos</CardTitle>
                    <CardDescription className="text-xs">
                      {carregando
                        ? "Carregando…"
                        : exibidos.length === todos.length
                          ? contar(todos.length, "produto", "produtos")
                          : `${contar(exibidos.length, "produto", "produtos")} de ${todos.length.toLocaleString("pt-BR")}`}
                    </CardDescription>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative w-full sm:w-64">
                      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        placeholder="Buscar código, descrição, princípio, EAN…"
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
                    <div className="flex gap-2">
                      {(["xlsx", "pdf"] as const).map((f) => (
                        <Button
                          key={f}
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 flex-1 gap-1.5 text-xs sm:flex-none"
                          onClick={() => baixar(f)}
                          disabled={formatoEmCurso != null || exibidos.length === 0}
                          title={`Exportar em ${f === "pdf" ? "PDF" : "Excel"} como está na tela: filtros, busca, funis, ordem e colunas`}
                        >
                          {formatoEmCurso === f ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : f === "pdf" ? (
                            <FileDown className="h-3.5 w-3.5" />
                          ) : (
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                          )}
                          {f === "pdf" ? "PDF" : "Excel"}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="px-2 pb-3 sm:px-4">
                {carregando ? (
                  <div className="space-y-2 p-2">
                    {Array.from({ length: 8 }, (_, i) => (
                      <Skeleton key={i} className="h-8 w-full" />
                    ))}
                  </div>
                ) : exibidos.length === 0 ? (
                  <p className="px-2 py-8 text-center text-sm text-muted-foreground">
                    Nenhum produto para os filtros e a busca atuais.
                  </p>
                ) : (
                  <>
                    <TabelaProdutosERP
                      linhas={daPagina}
                      base={base}
                      ordem={ordem}
                      onOrdenar={ordenar}
                      filtros={filtros}
                      onFiltros={setFiltros}
                      onColunas={setColunasDaTela}
                    />
                    {exibidos.length > POR_PAGINA && (
                      <div className="mt-3 px-1">
                        <DataTablePagination
                          page={paginaAtual}
                          pageSize={POR_PAGINA}
                          total={exibidos.length}
                          onPageChange={setPagina}
                          itemLabel="produtos"
                        />
                      </div>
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
