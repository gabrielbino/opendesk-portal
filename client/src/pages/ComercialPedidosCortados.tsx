import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { toast } from "sonner";
import { BellRing, Building2, CircleCheckBig, Download, Loader2, PackageX, Percent, Scissors, Search, ShoppingBag, X } from "lucide-react";
import PanelHeader from "@/components/PanelHeader";
import PanelHeaderActions, { ACAO_GHOST } from "@/components/PanelHeaderActions";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import MultiSelectFilter from "@/components/MultiSelectFilter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import BuscaCliente, { type Busca, type Recente } from "@/components/pedidosCortados/BuscaCliente";
import ListaPedidos from "@/components/pedidosCortados/ListaPedidos";
import MonitoramentoModal from "@/components/pedidosCortados/MonitoramentoModal";
import RegrasPedidosCortadosModal from "@/components/pedidosCortados/RegrasPedidosCortadosModal";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { trpc } from "@/lib/trpc";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { useAuth } from "@/_core/hooks/useAuth";
import { cnpjValido, formatarCnpj, soDigitos } from "@shared/cnpj";
import { diaSP, fimDoDia, formatarDataBr, inicioDoDia } from "@shared/datas";
import { ACTIONS, MODULES, hasPermission } from "@shared/permissions";
import {
  FILTROS_VAZIOS,
  PRESETS_PERIODO_PEDIDOS,
  ROTULO_STATUS,
  agruparPedidos,
  clienteDaBusca,
  contarMotivos,
  filtrarPedidos,
  resumir,
  type FiltrosPedidos,
  type StatusPedido,
  type UfPedido,
} from "@shared/pedidosCortados";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const pct = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

/* Últimos clientes buscados: conveniência de quem opera, no navegador (nunca dado oficial). */
const CHAVE_RECENTES = "pedidos-cortados:recentes";
const MAX_RECENTES = 6;
function lerRecentes(): Recente[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(CHAVE_RECENTES) ?? "[]");
    return Array.isArray(v) ? v.filter((r) => typeof r?.cnpj === "string").slice(0, MAX_RECENTES) : [];
  } catch {
    return [];
  }
}
function gravarRecentes(r: Recente[]) {
  try {
    window.localStorage.setItem(CHAVE_RECENTES, JSON.stringify(r));
  } catch {
    /* sem armazenamento: o painel funciona igual, só não lembra */
  }
}

/** Chip de filtro: mesma aparência para status, UF e motivo. */
function Chip({ ativo, onClick, children, tom = "neutro", title, disabled }: {
  ativo: boolean; onClick: () => void; children: React.ReactNode; tom?: "neutro" | "rose" | "amber"; title?: string; disabled?: boolean;
}) {
  const ativoCls = tom === "rose" ? "border-rose-600 bg-rose-600 text-white" : tom === "amber" ? "border-amber-500 bg-amber-500 text-white" : "border-slate-700 bg-slate-700 text-white";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      title={title}
      disabled={disabled}
      className={cn(
        "inline-flex h-8 max-w-full items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
        ativo ? ativoCls : "border-border bg-card text-foreground hover:bg-accent/50",
      )}
    >
      {children}
    </button>
  );
}

const Contagem = ({ n, ativo }: { n: number; ativo: boolean }) => (
  <span className={cn("rounded-full px-1.5 text-[10px] font-bold tabular-nums", ativo ? "bg-white/20" : "bg-muted text-muted-foreground")}>{n}</span>
);

const alternar = <T,>(lista: T[], v: T) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);

/** Período com que o painel abre: a janela inteira (o atalho mais largo). */
const intervaloPadrao = () => PRESETS_PERIODO_PEDIDOS[PRESETS_PERIODO_PEDIDOS.length - 1].intervalo(Date.now());

/**
 * `?cnpj=` na URL abre o painel já buscando aquele cliente — é como o alerta de corte (e um link
 * mandado a alguém) leva direto ao pedido. CNPJ que não fecha o dígito é ignorado.
 */
function buscaDaUrl(search: string): Busca | null {
  const cnpj = soDigitos(new URLSearchParams(search).get("cnpj") ?? "").padStart(14, "0");
  if (!cnpjValido(cnpj)) return null;
  const { de, ate } = intervaloPadrao();
  return { cnpj, de: diaSP(de), ate: diaSP(ate) };
}

export default function ComercialPedidosCortados() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const { user } = useAuth();
  const podeMonitorar = hasPermission(user, MODULES.COMERCIAL_PEDIDOS_CORTADOS, ACTIONS.UPDATE);
  const [monitoramento, setMonitoramento] = useState(false);
  const [busca, setBusca] = useState<Busca | null>(() => buscaDaUrl(search));
  const [filtros, setFiltros] = useState<FiltrosPedidos>(FILTROS_VAZIOS);
  const [recentes, setRecentes] = useState<Recente[]>(lerRecentes);
  const [regras, setRegras] = useState(false);
  const [atualizando, setAtualizando] = useState(false);

  const utils = trpc.useUtils();
  const consulta = trpc.pedidosCortados.buscar.useQuery(busca ?? { cnpj: "", de: "", ate: "" }, {
    enabled: busca != null,
    staleTime: 60_000,
  });
  const exportar = trpc.pedidosCortados.exportar.useMutation({ onError: (e) => toast.error(e.message) });

  const itens = consulta.data?.itens;
  const pedidos = useMemo(() => (itens ? agruparPedidos(itens) : []), [itens]);
  const filtrados = useMemo(() => filtrarPedidos(pedidos, filtros), [pedidos, filtros]);
  const resumo = useMemo(() => resumir(filtrados), [filtrados]);
  const motivos = useMemo(() => contarMotivos(pedidos), [pedidos]);
  const cliente = itens ? clienteDaBusca(itens) : null;

  /* Contagens dos chips vêm do universo inteiro da busca — chip que encolhe a cada clique não deixa voltar. */
  const porStatus = useMemo(() => {
    const c: Record<StatusPedido, number> = { "REJEITADO TOTAL": 0, PARCIAL: 0, APROVADO: 0 };
    for (const p of pedidos) c[p.status]++;
    return c;
  }, [pedidos]);
  const ufs = useMemo(() => Array.from(new Set(pedidos.flatMap((p) => p.estados))).sort() as UfPedido[], [pedidos]);
  const politicas = useMemo(
    () => Array.from(new Set(pedidos.flatMap((p) => p.politicas))).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [pedidos],
  );
  const temFiltro =
    filtros.status.length + filtros.estados.length + filtros.motivos.length + filtros.politicas.length > 0 || filtros.busca.trim() !== "";

  function buscar(b: Busca) {
    setFiltros(FILTROS_VAZIOS);
    setBusca(b);
  }

  /* Quando a busca chega, o cliente entra nos recentes (com a razão social, que é como se reconhece). */
  const cnpjEncontrado = cliente?.cnpj;
  const razaoEncontrada = cliente?.razaoSocial ?? "";
  useEffect(() => {
    if (!cnpjEncontrado) return;
    setRecentes((atuais) => {
      const novo = [{ cnpj: cnpjEncontrado, razaoSocial: razaoEncontrada }, ...atuais.filter((r) => r.cnpj !== cnpjEncontrado)].slice(0, MAX_RECENTES);
      if (JSON.stringify(novo) === JSON.stringify(atuais)) return atuais;
      gravarRecentes(novo);
      return novo;
    });
  }, [cnpjEncontrado, razaoEncontrada]);

  async function atualizar() {
    if (!busca) return;
    setAtualizando(true);
    try {
      const novo = await utils.pedidosCortados.buscar.fetch({ ...busca, forcar: true });
      utils.pedidosCortados.buscar.setData(busca, novo);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAtualizando(false);
    }
  }

  async function baixar() {
    if (!busca) return;
    const r = await exportar.mutateAsync({ ...busca, filtros });
    baixarBase64(r.base64, r.filename);
  }

  /* Abre com a janela inteira (o atalho mais largo): é o "o que aconteceu com este cliente". */
  const intervaloInicial = useMemo(intervaloPadrao, []);

  /* O alerta pode levar a OUTRO cliente com o painel já aberto: a URL nova vira busca nova. O
     `key` do bloco de busca troca junto, para o campo mostrar o CNPJ e o período que estão sendo
     buscados (o bloco só lê o `inicial` ao montar). */
  useEffect(() => {
    const daUrl = buscaDaUrl(search);
    if (daUrl) buscar(daUrl);
  }, [search]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-background">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/comercial")}
          backLabel="Comercial"
          icon={PackageX}
          title="Pedidos Cortados"
          subtitle="Pedidos com corte parcial ou total, por cliente"
          color="rose"
          actions={
            <PanelHeaderActions
              ultimaAtualizacaoMs={consulta.data?.buscadoEm}
              onAtualizar={busca ? atualizar : undefined}
              atualizando={atualizando}
              onRegras={() => setRegras(true)}
            >
              {podeMonitorar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={ACAO_GHOST}
                  onClick={() => setMonitoramento(true)}
                  title="Avisar quando um pedido das políticas escolhidas for cortado"
                >
                  <BellRing className="mr-1 h-4 w-4" />
                  <span className="hidden text-xs sm:inline">Monitoramento</span>
                </Button>
              )}
            </PanelHeaderActions>
          }
        />
        <RegrasPedidosCortadosModal open={regras} onOpenChange={setRegras} />
        {podeMonitorar && <MonitoramentoModal open={monitoramento} onOpenChange={setMonitoramento} />}
oPMjhk@32N&0=
        <BuscaCliente
          key={busca?.cnpj ?? ""}
          inicial={{
            cnpj: busca?.cnpj ?? "",
            intervalo: busca ? { de: inicioDoDia(busca.de), ate: fimDoDia(busca.ate) } : intervaloInicial,
          }}
          carregando={consulta.isFetching}
          recentes={recentes}
          onBuscar={buscar}
          onLimparRecentes={() => {
            gravarRecentes([]);
            setRecentes([]);
          }}
        />

        {!busca ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card p-6 text-center">
            <Search className="h-8 w-8 text-slate-400" />
            <p className="text-sm font-medium">Informe o CNPJ do cliente para ver os pedidos com corte</p>
            <p className="max-w-md text-xs text-muted-foreground">
              Aparecem os pedidos com algum item rejeitado ou atendido em parte, com o motivo de cada corte.
            </p>
          </div>
        ) : consulta.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <KpiGrid cols={4}>{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)}</KpiGrid>
            {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-16 w-full" />)}
          </div>
        ) : consulta.error ? (
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{consulta.error.message}</p>
        ) : pedidos.length === 0 ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center dark:border-emerald-900 dark:bg-emerald-950/30">
            <CircleCheckBig className="h-8 w-8 text-emerald-600" />
            <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">Nenhum pedido com corte</p>
            <p className="max-w-md text-xs text-emerald-700/80 dark:text-emerald-400/80">
              {formatarCnpj(busca.cnpj)} não teve pedido cortado de {formatarDataBr(busca.de)} a {formatarDataBr(busca.ate)} — ou
              não fez pedido no período.
            </p>
          </div>
        ) : (
          <>
            {/* Quem é o cliente: confirma de cara que a busca é a certa. */}
            <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-100 dark:bg-rose-950/40 dark:ring-rose-900">
                  <Building2 className="h-5 w-5" />
                </span>
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate font-semibold" title={cliente?.razaoSocial}>{cliente?.razaoSocial || "Cliente"}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    <span className="font-mono">{formatarCnpj(busca.cnpj)}</span>
                    {cliente?.grupoCliente ? ` · ${cliente.grupoCliente}` : ""}
                  </p>
                </div>
              </div>
              <p className="shrink-0 rounded-lg bg-muted/60 px-3 py-1.5 text-xs text-muted-foreground tabular-nums">
                {formatarDataBr(busca.de)} a {formatarDataBr(busca.ate)}
              </p>
            </div>

            <KpiGrid cols={4}>
              <KpiCard
                title="Pedidos com corte"
                value={resumo.pedidos}
                sublabel={`${contar(resumo.rejeitadosTotal, "rejeitado total", "rejeitados totais")} · ${contar(resumo.parciais, "parcial", "parciais")}`}
                icon={<ShoppingBag className="h-4 w-4" />}
                iconColor="text-slate-600"
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Itens cortados"
                value={resumo.itensCortados}
                sublabel={`de ${contar(resumo.itens, "item", "itens")} nesses pedidos`}
                icon={<Scissors className="h-4 w-4" />}
                iconColor="text-rose-600"
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Valor cortado"
                value={brl.format(resumo.valorCortado)}
                sublabel={`de ${brl.format(resumo.valorSolicitado)} solicitados`}
                tone={resumo.valorCortado > 0 ? "danger" : "default"}
                icon={<PackageX className="h-4 w-4" />}
                iconColor="text-rose-600"
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Atendimento"
                value={resumo.percentualAtendido == null ? "—" : `${pct.format(resumo.percentualAtendido)}%`}
                sublabel={`${brl.format(resumo.valorAtendido)} atendidos`}
                icon={<Percent className="h-4 w-4" />}
                iconColor="text-emerald-600"
                tooltip="Valor atendido ÷ valor solicitado, somando os pedidos da tela."
                valueClassName="tabular-nums"
              />
            </KpiGrid>

            {/* Motivos: o "por quê" em um olhar; cada chip filtra a lista. */}
            {motivos.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Motivos dos cortes</h2>
                <div className="flex flex-wrap gap-1.5">
                  {motivos.map((m) => {
                    const ativo = filtros.motivos.includes(m.motivo);
                    return (
                      <Chip key={m.motivo} ativo={ativo} tom="rose" onClick={() => setFiltros((f) => ({ ...f, motivos: alternar(f.motivos, m.motivo) }))} title={`${contar(m.itens, "item cortado", "itens cortados")}`}>
                        <span className="truncate">{m.motivo}</span>
                        <Contagem n={m.itens} ativo={ativo} />
                      </Chip>
                    );
                  })}
                </div>
              </section>
            )}

            {/* A lista num cartão, no padrão dos painéis: título e contagem à esquerda, busca e
                exportar à direita, filtros logo abaixo. */}
            <section className="rounded-xl border bg-card shadow-sm">
              <header className="space-y-3 border-b px-4 py-4 sm:px-6">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold">Pedidos</h2>
                    <p className="text-xs text-muted-foreground">
                      {contar(filtrados.length, "pedido", "pedidos")}
                      {temFiltro && ` de ${pedidos.length}`} · clique no pedido para ver os itens
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative w-full sm:w-72">
                      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        placeholder="Pedido, produto ou EAN…"
                        title="Nº do pedido (cliente ou venda), descrição, código ou EAN do produto"
                        value={filtros.busca}
                        onChange={(e) => setFiltros((f) => ({ ...f, busca: e.target.value }))}
                        className="h-8 pl-8 pr-8 text-xs"
                      />
                      {filtros.busca && (
                        <button type="button" onClick={() => setFiltros((f) => ({ ...f, busca: "" }))} aria-label="Limpar busca" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={baixar} disabled={exportar.isPending || filtrados.length === 0}>
                      {exportar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                      Exportar {temFiltro ? `(${filtrados.length})` : ""}
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(["REJEITADO TOTAL", "PARCIAL"] as const).map((s) => {
                    const ativo = filtros.status.includes(s);
                    return (
                      <Chip
                        key={s}
                        ativo={ativo}
                        tom={s === "PARCIAL" ? "amber" : "rose"}
                        disabled={porStatus[s] === 0 && !ativo}
                        onClick={() => setFiltros((f) => ({ ...f, status: alternar(f.status, s) }))}
                      >
                        {ROTULO_STATUS[s]} <Contagem n={porStatus[s]} ativo={ativo} />
                      </Chip>
                    );
                  })}
                  {ufs.length > 1 &&
                    ufs.map((uf) => (
                      <Chip key={uf} ativo={filtros.estados.includes(uf)} onClick={() => setFiltros((f) => ({ ...f, estados: alternar(f.estados, uf) }))}>
                        {uf}
                      </Chip>
                    ))}
                  {politicas.length > 1 && (
                    <MultiSelectFilter
                      label="Política"
                      pluralize={(n) => contar(n, "política", "políticas")}
                      options={politicas}
                      selected={new Set(filtros.politicas)}
                      onToggle={(v) => setFiltros((f) => ({ ...f, politicas: alternar(f.politicas, v) }))}
                      onClear={() => setFiltros((f) => ({ ...f, politicas: [] }))}
                      searchPlaceholder="Buscar política…"
                      align="start"
                      triggerClassName="w-auto"
                      contentClassName="w-72"
                    />
                  )}
                  {temFiltro && (
                    <button type="button" onClick={() => setFiltros(FILTROS_VAZIOS)} className="px-1 text-xs text-muted-foreground underline-offset-2 hover:underline">
                      limpar filtros
                    </button>
                  )}
                </div>
              </header>

              <div className="p-3 sm:p-4">
                {filtrados.length === 0 ? (
                  <p className="rounded-xl border border-dashed py-10 text-center text-sm text-muted-foreground">
                    Nenhum pedido com esses filtros.
                  </p>
                ) : (
                  <ListaPedidos pedidos={filtrados} />
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
