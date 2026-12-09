import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { AlertTriangle, CalendarX, Download, Factory, Layers, Loader2, MapPin, Package, Search, Warehouse, X } from "lucide-react";
import { toast } from "sonner";

import BarraProgresso from "@/components/BarraProgresso";
import { DataTablePagination } from "@/components/DataTablePagination";
import KpiGrid from "@/components/KpiGrid";
import MultiSelectFilter from "@/components/MultiSelectFilter";
import PanelHeader from "@/components/PanelHeader";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import SegmentedTabs from "@/components/SegmentedTabs";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import TabelaQuarentenaERP, {
  type OrdemQuarentena,
} from "@/components/relatorios/quarentenaERP/TabelaQuarentenaERP";
import KpiCard from "@/components/templates/KpiCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { hojeSP } from "@shared/datas";
import {
  ESTAB_PADRAO,
  ESTABELECIMENTOS_QUARENTENA,
  ZONAS_MAX,
  ZONAS_POR_PARTE,
  ZONAS_SEM_FILTRO,
  casaBuscaQuarentena,
  chaveDoLote,
  estaVencido,
  formatarUnidades,
  juntarPartes,
  motivoParaNaoPesquisar,
  partesDaPesquisa,
  rotuloZona,
  ruasDaZona,
  siglaDoEstab,
  textoDaColunaQuarentena,
  totalizarQuarentena,
  type EstabelecimentoQuarentena,
  type LoteQuarentena,
} from "@shared/quarentenaERP";
import { aplicarFiltrosColuna, type FiltroColunas } from "@shared/tabelaColunas";

/**
 * Relatórios → **Estoque por Endereço** (chave técnica `quarentena-erp`; nasceu "Quarentena
 * ERP" e foi renomeado em 26/11/2026): os lotes de uma ou mais ZONAS do armazém, ao vivo da
 * consulta 1062 (uma consulta por zona; a tela pede as zonas em partes, com barra de progresso). Estabelecimento e zonas são
 * parâmetros da pesquisa, com Fabricante → Produto em cascata (catálogo da 1048); a tela abre vazia
 * e só pesquisa com filtro. As zonas vêm do cadastro da consulta 1063. A lista pesquisada vem inteira
 * e busca, funis, ordem e cartões rodam no cliente. Ver docs/relatorios-handoff.md.
 */
const ERRO_DEFINITIVO = new Set(["PRECONDITION_FAILED", "FORBIDDEN", "UNAUTHORIZED", "BAD_REQUEST"]);

/** Colunas numéricas: ordenam pelo número, não pelo texto formatado. */
const NUMERICAS = new Set(["codigo", "saldo", "caixas", "unPorCaixa"]);

/**
 * Linhas por página da grade. Paginação no CLIENTE: a lista inteira já está na tela (cartões, funis e
 * export usam todas), só o DESENHO é paginado — "todas as zonas" de SC dão ~17 mil lotes (medido em
 * 26/11/2026), e desenhar todos de uma vez trava o navegador.
 */
const POR_PAGINA = 200;

/**
 * Lista vazia FIXA para antes da 1ª pesquisa. ⚠️ Um `?? []` dentro do componente cria um array novo a
 * cada render: os `useMemo` que dependem dele recalculam sempre e o reset de página entrava em laço
 * ("Too many re-renders") — a tela abria em branco justamente no estado vazio (bug de 26/11/2026).
 */
const SEM_LOTES: LoteQuarentena[] = [];

const alternarEm = (setter: (f: (prev: Set<string>) => Set<string>) => void) => (valor: string) =>
  setter((prev) => {
    const proximo = new Set(prev);
    if (proximo.has(valor)) proximo.delete(valor);
    else proximo.add(valor);
    return proximo;
  });

export default function RelatorioQuarentenaERP() {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();

  /* ── Rascunho da pesquisa (o que está nos campos) × pesquisa FEITA (o que está na tela) ──
     A tela abre VAZIA e só consulta ao clicar em Pesquisar, com filtro obrigatório (decisão do
     negócio, 26/11/2026): mexer num campo não dispara consulta — com "todas as zonas" cada clique
     seriam 41 consultas à API. */
  const [estab, setEstab] = useState<EstabelecimentoQuarentena>(ESTAB_PADRAO);
  /* A "rua" da 1062 é o CÓDIGO DA ZONA. */
  const [zonasSel, setZonasSel] = useState<Set<string>>(new Set());
  /* Filtros de Fabricante → Produto da PESQUISA, em cascata. Produto vai pelo CÓDIGO (há nomes
     repetidos); fabricante pelo nome, que é o que as consultas mandam. */
  const [fabricantesSel, setFabricantesSel] = useState<Set<string>>(new Set());
  const [produtosSel, setProdutosSel] = useState<Set<string>>(new Set());
  const [pesquisa, setPesquisa] = useState<{
    estab: EstabelecimentoQuarentena;
    zonas: number[];
    fabricantes: string[];
    produtos: number[];
  } | null>(null);

  const retry = (tentativas: number, erro: { data?: { code?: string } | null }) =>
    !ERRO_DEFINITIVO.has(erro.data?.code ?? "") && tentativas < 2;
  const cadastroZonas = trpc.relatorios.zonasArmazem.useQuery({ estab }, { staleTime: 30 * 60_000, retry });
  /* Opções de fabricante/produto ANTES da pesquisa: catálogo da 1048 do estado (a 1062 só responde
     depois das zonas). */
  const catalogo = trpc.relatorios.catalogoEstoquePorEndereco.useQuery({ estab }, { staleTime: 10 * 60_000, retry });

  const opcoesFabricante = useMemo(
    () =>
      Array.from(new Set((catalogo.data ?? []).map((p) => p.fabricante).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
    [catalogo.data],
  );
  const opcoesProduto = useMemo(
    () =>
      (catalogo.data ?? [])
        .filter((p) => fabricantesSel.size === 0 || fabricantesSel.has(p.fabricante))
        .map((p) => ({ value: String(p.codigo), label: `${p.produto} · ${p.codigo}`, detalhe: p.fabricante })),
    [catalogo.data, fabricantesSel],
  );

  const filtroRascunho = {
    fabricantes: Array.from(fabricantesSel).sort(),
    produtos: Array.from(produtosSel, Number).sort((a, b) => a - b),
  };
  const motivo = motivoParaNaoPesquisar(zonasSel.size, filtroRascunho);
  /* A pesquisa FEITA (vazia antes do 1º clique). */
  const parametros = pesquisa ?? { estab, zonas: [], fabricantes: [], produtos: [] };
  const zonas = parametros.zonas;

  /* ── Execução em PARTES, conduzida daqui (o desenho do Vendas por Fabricante) ──
     As zonas vão ao servidor em grupos de `ZONAS_POR_PARTE`: cada chamada leva ~1–2 s e alimenta a
     barra de progresso, em vez de uma requisição de 10+ s sem nada para mostrar. As partes são
     juntadas aqui com a mesma regra de lote repetido do servidor (`juntarPartes`). */
  const [resultado, setResultado] = useState<{ lotes: LoteQuarentena[]; atualizadoEm: number } | null>(null);
  const [progresso, setProgresso] = useState<{ feito: number; total: number } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  /* Pesquisa nova (ou troca de estado) no meio de uma em curso: a antiga para de escrever na tela. */
  const execucao = useRef(0);

  async function executar(p: NonNullable<typeof pesquisa>, forcar: boolean) {
    const minha = ++execucao.current;
    const partes = partesDaPesquisa(p.zonas);
    setErro(null);
    setResultado(null);
    setProgresso({ feito: 0, total: partes.length });
    try {
      const recebidas: LoteQuarentena[][] = [];
      let atualizadoEm = Number.POSITIVE_INFINITY;
      for (let i = 0; i < partes.length; i++) {
        const dados = await utils.relatorios.quarentenaERP.fetch(
          { ...p, zonas: partes[i], forcar },
          { staleTime: forcar ? 0 : 60_000, retry },
        );
        if (execucao.current !== minha) return;
        recebidas.push(dados.lotes);
        atualizadoEm = Math.min(atualizadoEm, dados.atualizadoEm);
        setProgresso({ feito: i + 1, total: partes.length });
      }
      setResultado({ lotes: juntarPartes(recebidas), atualizadoEm });
    } catch (e) {
      if (execucao.current !== minha) return;
      setErro(e instanceof Error ? e.message : "Falha ao pesquisar.");
    } finally {
      if (execucao.current === minha) setProgresso(null);
    }
  }

  function pesquisar(e?: FormEvent) {
    e?.preventDefault();
    if (motivo) {
      toast.error(motivo);
      return;
    }
    /* Ordenadas: a mesma seleção em outra ordem cai nas mesmas partes (e no mesmo cache). */
    const nova = { estab, zonas: Array.from(zonasSel, Number).sort((a, b) => a - b), ...filtroRascunho };
    setPesquisa(nova);
    void executar(nova, false);
  }
  const exportar = trpc.relatorios.exportQuarentenaERPXlsx.useMutation();
  const pesquisando = progresso !== null;

  const [busca, setBusca] = useState("");
  const [soVencidos, setSoVencidos] = useState(false);
  const [filtros, setFiltros] = useState<FiltroColunas>({});
  const [ordem, setOrdem] = useState<OrdemQuarentena>({ key: "produto", dir: "asc" });
  /* Colunas como a grade está (ordem do operador, sem as ocultas): a planilha sai igual. */
  const [colunasDaTela, setColunasDaTela] = useState<string[] | undefined>(undefined);

  const hoje = hojeSP();
  const todos = resultado?.lotes ?? SEM_LOTES;

  /* Base ANTES dos funis (busca e "só vencidos" já aplicados): opções e contagem por faceta. */
  const base = useMemo(
    () => todos.filter((l) => casaBuscaQuarentena(l, busca) && (!soVencidos || estaVencido(l, hoje))),
    [todos, busca, soVencidos, hoje],
  );

  const exibidos = useMemo(() => {
    const filtrados = aplicarFiltrosColuna(base, filtros, textoDaColunaQuarentena);
    const sinal = ordem.dir === "asc" ? 1 : -1;
    const valor = (l: (typeof filtrados)[number]) => {
      if (NUMERICAS.has(ordem.key)) return (l[ordem.key as keyof typeof l] as number | null) ?? -1;
      /* Vencimento ordena pela data ISO; sem data vai para o fim. Zona, pelo código. */
      if (ordem.key === "vencimento") return l.vencimento ?? "9999-12-31";
      if (ordem.key === "zona") return l.zona;
      return textoDaColunaQuarentena(l, ordem.key);
    };
    return [...filtrados].sort((a, b) => {
      const va = valor(a);
      const vb = valor(b);
      const d =
        typeof va === "number" && typeof vb === "number"
          ? va - vb
          : String(va).localeCompare(String(vb), "pt-BR", { numeric: true });
      return d * sinal || a.codigo - b.codigo;
    });
  }, [base, filtros, ordem]);

  const totais = useMemo(() => totalizarQuarentena(exibidos, hoje), [exibidos, hoje]);

  /* Qualquer mudança no recorte (zonas, filtros, busca, funis, ordem) volta para a 1ª página. */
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

  /* As zonas NÃO acompanham a troca de estado: o código se repete entre estados com outro
     significado (a 1 é "CONTROLADOS PICKING" em SC e "TRS / PULMÃO" no RS). Outro estado é outra
     pesquisa: a tela volta a ficar vazia, e filtros, funis e "só vencidos" saem junto. */
  function trocarEstab(novo: EstabelecimentoQuarentena) {
    setFiltros({});
    setSoVencidos(false);
    setFabricantesSel(new Set());
    setProdutosSel(new Set());
    setEstab(novo);
    setZonasSel(new Set());
    setPesquisa(null);
    execucao.current++;
    setResultado(null);
    setProgresso(null);
    setErro(null);
  }

  function alternarZona(valor: string) {
    if (!zonasSel.has(valor) && zonasSel.size >= ZONAS_MAX) {
      toast.error(`Escolha no máximo ${ZONAS_MAX} zonas de uma vez.`);
      return;
    }
    alternarEm(setZonasSel)(valor);
  }

  /** Atualizar = refazer a pesquisa FEITA ignorando o cache do servidor (piso de 30s), com a barra. */
  function atualizar() {
    if (pesquisa) void executar(pesquisa, true);
  }

  async function baixar() {
    if (!pesquisa) return;
    const recortado = exibidos.length !== todos.length;
    try {
      const r = await exportar.mutateAsync({
        ...parametros,
        chaves: recortado ? exibidos.map(chaveDoLote) : undefined,
        colunas: colunasDaTela,
      });
      baixarBase64(r.base64, r.filename);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao exportar.");
    }
  }

  const carregando = pesquisando && !resultado;
  /* Sigla e nomes da PESQUISA FEITA (não do rascunho): o título descreve o que está na tela. */
  const sigla = siglaDoEstab(pesquisa?.estab ?? estab);
  /* "42 · AVARIA IDENTF CLIENT" com uma zona; "3 zonas" com várias; + o filtro, se houver. */
  const nomeZonas = useMemo(() => {
    const z = zonas.length === 1 ? cadastroZonas.data?.find((x) => x.codigo === zonas[0]) : null;
    const base = zonas.length !== 1 ? contar(zonas.length, "zona", "zonas") : z ? `zona ${rotuloZona(z)}` : `zona ${zonas[0]}`;
    const partes = [base];
    if (pesquisa?.fabricantes.length) partes.push(contar(pesquisa.fabricantes.length, "fabricante", "fabricantes"));
    if (pesquisa?.produtos.length) partes.push(contar(pesquisa.produtos.length, "produto", "produtos"));
    return partes.join(" · ");
  }, [zonas, cadastroZonas.data, pesquisa]);
  const filtrosAtivos = fabricantesSel.size > 0 || produtosSel.size > 0;
  const todasAsZonas = useMemo(() => (cadastroZonas.data ?? []).map((z) => String(z.codigo)), [cadastroZonas.data]);

  /** Marca todas as zonas do estabelecimento — para achar em que zonas um produto/fabricante está. */
  function marcarTodasAsZonas() {
    setZonasSel(new Set(todasAsZonas.slice(0, ZONAS_MAX)));
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/relatorios")}
          icon={Warehouse}
          title="Estoque por Endereço"
          subtitle={pesquisa ? `Lotes da ${nomeZonas} — ${sigla}` : "Lotes por zona do armazém — escolha os filtros e pesquise"}
          color="teal"
          actions={
            pesquisa ? (
              <PanelHeaderActions
                ultimaAtualizacaoMs={resultado?.atualizadoEm}
                onAtualizar={atualizar}
                atualizando={pesquisando}
              />
            ) : undefined
          }
        />

        {/* Filtros da pesquisa: estabelecimento, zonas (cadastro da 1063) e Fabricante → Produto em
            cascata (catálogo da 1048). Só consultam ao clicar em Pesquisar. */}
        <form onSubmit={pesquisar} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <SegmentedTabs
            value={String(estab)}
            onValueChange={(v) => trocarEstab(Number(v) as EstabelecimentoQuarentena)}
            options={ESTABELECIMENTOS_QUARENTENA.map((e) => ({ value: String(e.valor), label: e.sigla }))}
            className="sm:max-w-xs"
          />
          <MultiSelectFilter
            icon={<MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            label="Zonas"
            pluralize={(n) => (n === 1 ? `Zona ${Array.from(zonasSel)[0]}` : contar(n, "zona", "zonas"))}
            options={(cadastroZonas.data ?? []).map((z) => ({ value: String(z.codigo), label: rotuloZona(z), detalhe: ruasDaZona(z) }))}
            selected={zonasSel}
            onToggle={alternarZona}
            onClear={() => setZonasSel(new Set())}
            onSelectAll={marcarTodasAsZonas}
            searchPlaceholder="Buscar zona por código ou nome…"
            emptyLabel={
              cadastroZonas.isLoading ? "Carregando zonas…" : cadastroZonas.isError ? "Não foi possível carregar as zonas." : "Nenhuma zona."
            }
            align="start"
            triggerClassName="w-full sm:w-[220px]"
            contentClassName="w-[min(24rem,calc(100vw-2rem))]"
          />
          <MultiSelectFilter
            icon={<Factory className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            label="Fabricante"
            pluralize={(n) => contar(n, "fabricante", "fabricantes")}
            options={opcoesFabricante}
            selected={fabricantesSel}
            onToggle={alternarEm(setFabricantesSel)}
            onClear={() => setFabricantesSel(new Set())}
            searchPlaceholder="Buscar fabricante…"
            emptyLabel={catalogo.isLoading ? "Carregando fabricantes…" : catalogo.isError ? "Não foi possível carregar os fabricantes." : "Nenhum fabricante."}
            align="start"
            triggerClassName="w-full sm:w-[200px]"
            contentClassName="w-72"
          />
          <MultiSelectFilter
            icon={<Package className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            label="Produto"
            pluralize={(n) => contar(n, "produto", "produtos")}
            options={opcoesProduto}
            selected={produtosSel}
            onToggle={alternarEm(setProdutosSel)}
            onClear={() => setProdutosSel(new Set())}
            searchPlaceholder="Buscar produto ou código…"
            emptyLabel={catalogo.isLoading ? "Carregando produtos…" : catalogo.isError ? "Não foi possível carregar os produtos." : "Nenhum produto."}
            align="start"
            triggerClassName="w-full sm:w-[220px]"
            contentClassName="w-[min(26rem,calc(100vw-2rem))]"
          />
          {filtrosAtivos && (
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
              Limpar
            </Button>
          )}
          <Button type="submit" size="sm" className="h-8 gap-1.5 text-xs" disabled={!!motivo || pesquisando} title={motivo ?? undefined}>
            {pesquisando ?<Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            Pesquisar
          </Button>
        </form>
        {motivo && zonasSel.size > 0 && <p className="-mt-2 text-xs text-amber-700">{motivo}</p>}

        {!pesquisa ? (
          <Card className="border-slate-200">
            <CardContent className="flex items-start gap-3 p-4 text-sm text-slate-600 sm:p-5">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-teal-600" />
              <div className="space-y-1">
                <p className="font-medium text-slate-800">Escolha os filtros e clique em Pesquisar</p>
                <p className="text-xs">
                  Marque uma ou mais zonas do armazém de {siglaDoEstab(estab)}. Com mais de {ZONAS_SEM_FILTRO} zonas
                  (ou "Marcar todos"), escolha também ao menos um fabricante ou produto — assim a pesquisa traz só o
                  que interessa e não fica lenta.
                </p>
              </div>
            </CardContent>
          </Card>
        ) : erro ? (
          <Card className="border-red-200 bg-red-50">
            <CardContent className="flex items-start gap-3 p-4 text-sm text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <p className="font-medium">Não foi possível carregar o estoque das zonas.</p>
                <p className="mt-0.5 break-words text-xs">{erro}</p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <>
            {pesquisando && (
              <BarraProgresso
                feito={progresso.feito}
                total={progresso.total}
                titulo={`Buscando os lotes de ${contar(zonas.length, "zona", "zonas")}`}
                rodape={`A busca é feita em partes de até ${ZONAS_POR_PARTE} zonas, para não sobrecarregar a consulta.`}
              />
            )}
            <KpiGrid cols={4}>
              <KpiCard
                title="Lotes"
                value={carregando ? "—" : formatarUnidades(totais.lotes)}
                loading={carregando}
                icon={<Layers className="h-4 w-4" />}
                iconColor="text-teal-600"
                sublabel={carregando ? undefined : contar(totais.produtos, "produto", "produtos")}
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Unidades"
                value={carregando ? "—" : formatarUnidades(totais.unidades)}
                loading={carregando}
                icon={<Package className="h-4 w-4" />}
                iconColor="text-slate-500"
                sublabel="saldo somado dos lotes"
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Fabricantes"
                value={carregando ? "—" : formatarUnidades(totais.fabricantes)}
                loading={carregando}
                icon={<Factory className="h-4 w-4" />}
                iconColor="text-slate-500"
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Lotes vencidos"
                value={carregando ? "—" : formatarUnidades(totais.lotesVencidos)}
                loading={carregando}
                icon={<CalendarX className="h-4 w-4" />}
                iconColor={totais.lotesVencidos > 0 ? "text-red-500" : "text-slate-400"}
                sublabel={
                  carregando
                    ? undefined
                    : soVencidos
                      ? "mostrando só os vencidos — clique para ver todos"
                      : `${contar(totais.unidadesVencidas, "unidade", "unidades")} · clique para filtrar`
                }
                tone={!carregando && totais.lotesVencidos > 0 ? "danger" : "default"}
                valueClassName="tabular-nums"
                onClick={() => setSoVencidos((v) => !v)}
                active={soVencidos}
              />
            </KpiGrid>

            <Card className="border-slate-200 shadow-sm">
              <CardHeader className="px-4 pb-2 sm:px-6">
                <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-0.5">
                    <CardTitle className="text-base text-slate-900">
                      Lotes da {nomeZonas} — {sigla}
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {carregando
                        ? "Carregando…"
                        : exibidos.length === todos.length
                          ? contar(todos.length, "lote", "lotes")
                          : `${contar(exibidos.length, "lote", "lotes")} de ${formatarUnidades(todos.length)}`}
                    </CardDescription>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative w-full sm:w-64">
                      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        placeholder="Buscar código, produto, fabricante ou lote…"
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
                      disabled={exportar.isPending || exibidos.length === 0}
                      title="Exportar em XLSX como está na tela: filtros, busca, funis, ordem e colunas"
                    >
                      {exportar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                      Exportar
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="px-2 pb-3 sm:px-4">
                {carregando ? (
                  <div className="space-y-2 p-2">
                    {Array.from({ length: 6 }, (_, i) => (
                      <Skeleton key={i} className="h-8 w-full" />
                    ))}
                  </div>
                ) : todos.length === 0 ? (
                  <p className="px-2 py-8 text-center text-sm text-muted-foreground">
                    Nenhum lote na {nomeZonas} de {sigla}.
                  </p>
                ) : exibidos.length === 0 ? (
                  <p className="px-2 py-8 text-center text-sm text-muted-foreground">
                    Nenhum lote para os filtros e a busca atuais.
                  </p>
                ) : (
                  <>
                    <TabelaQuarentenaERP
                      linhas={daPagina}
                      base={base}
                      hoje={hoje}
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
                          itemLabel="lotes"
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
