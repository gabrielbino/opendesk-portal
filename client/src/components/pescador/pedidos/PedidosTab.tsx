import { useEffect, useMemo, useState } from "react";
import { Ban, CheckCircle2, Package, Rows3, Search, ShoppingCart, SplitSquareHorizontal, X } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { DataTablePagination } from "@/components/DataTablePagination";
import IntervaloDataFilter, { type PresetIntervalo } from "@/components/IntervaloDataFilter";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import MultiSelectFilter from "@/components/MultiSelectFilter";
import SegmentedTabs from "@/components/SegmentedTabs";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarCnpj } from "@shared/cnpj";
import { dataDoCalendario, diaSP, fimDoDia, formatarDataBr, formatarDataHoraBr, hojeSP, inicioDoDia } from "@shared/datas";
import { DIAS_UTEIS_JANELA, ultimosDiasUteis } from "@shared/pescadorPedidosCarga";
import {
  FILTROS_VAZIOS,
  ROTULO_STATUS,
  type ColunaTabelaPedidos,
  type FiltrosPedidos,
  type StatusItem,
} from "@shared/pescadorPedidos";
import type { IntervaloData } from "@shared/suporteFiltros";
import { intFmt } from "../formatos";
import PoliticaFilter from "../PoliticaFilter";
import type { ProdutoSelecionado } from "../ProdutoDialog";
import PedidosPorItem from "./PedidosPorItem";
import PedidosPorPedido from "./PedidosPorPedido";
import PedidosTabela, { type OrdemTabela } from "./PedidosTabela";
import { filtrosParaApi, type LinhaPedidos } from "./tipos";

type Visao = "item" | "pedido" | "tabela";

const POR_PAGINA: Record<Visao, number> = { item: 20, pedido: 20, tabela: 50 };

const SEM_PERIODO: IntervaloData = { de: null, ate: null };

const alternar = (lista: readonly string[], v: string) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);

/**
 * Aba Pedidos do Pescador — no padrão das telas do projeto (Triagem, Validades Curtas):
 * filtros acima dos KPIs, KPIs que filtram, e um card com a lista (busca + troca de visão no
 * cabeçalho, paginação no rodapé).
 *
 * Tudo é resolvido no SERVIDOR (`server/db/pescadorPedidos.ts`): a tela recebe as opções dos
 * filtros (universo inteiro), o resumo do recorte e a página da visão — nunca a janela inteira, que
 * com duas políticas passou de 48 mil linhas. O detalhe de um grupo é buscado ao expandir. Clicar
 * numa linha abre a modal do produto já com o pedido aberto (o drill-down da aba Pedidos da modal).
 */
export default function PedidosTab({ onAbrirProduto }: { onAbrirProduto: (produto: ProdutoSelecionado) => void }) {
  const [visao, setVisao] = useState<Visao>("item");
  const [filtros, setFiltros] = useState<Omit<FiltrosPedidos, "de" | "ate">>(FILTROS_VAZIOS);
  const [periodo, setPeriodo] = useState<IntervaloData>(SEM_PERIODO);
  const [pagina, setPagina] = useState(1);
  const [ordem, setOrdem] = useState<OrdemTabela>({ key: "data", dir: "desc" });
  /* A busca vai ao servidor só quando a pessoa para de digitar — senão cada letra seria uma consulta. */
  const busca = useDebouncedValue(filtros.busca.trim(), 300);

  const f: FiltrosPedidos = useMemo(
    () => ({
      ...filtros,
      busca,
      de: periodo.de != null ? diaSP(periodo.de) : null,
      ate: periodo.ate != null ? diaSP(periodo.ate) : null,
    }),
    [filtros, busca, periodo],
  );
  const mudar = (patch: Partial<typeof filtros>) => setFiltros((x) => ({ ...x, ...patch }));

  useEffect(() => setPagina(1), [f, visao, ordem]);

  const porPagina = POR_PAGINA[visao];
  const opcoesQ = trpc.pescador.getPedidosOpcoes.useQuery(undefined, { refetchOnWindowFocus: false, staleTime: 5 * 60 * 1000 });
  /* `placeholderData`: trocar de página ou de filtro mantém a lista atual esmaecida até a nova
     chegar, em vez de piscar o esqueleto a cada clique. */
  const resumoQ = trpc.pescador.getPedidosResumo.useQuery(filtrosParaApi(f), {
    refetchOnWindowFocus: false,
    staleTime: 5 * 60 * 1000,
    placeholderData: (anterior) => anterior,
  });
  const listaQ = trpc.pescador.getPedidos.useQuery(
    { filtros: filtrosParaApi(f), visao, page: pagina, pageSize: porPagina, ordem: ordem.key, dir: ordem.dir },
    { refetchOnWindowFocus: false, staleTime: 5 * 60 * 1000, placeholderData: (anterior) => anterior },
  );

  const opcoes = opcoesQ.data ?? { status: [], motivos: [], lojas: [], politicas: [], primeiroDia: null, ultimoDia: null, atualizadoEm: null };
  const kpis = resumoQ.data?.kpis ?? { linhas: 0, pedidos: 0, skus: 0, aprovados: 0, parciais: 0, rejeitados: 0 };
  const motivosTop = resumoQ.data?.motivos ?? [];
  /* O placeholder pode ser a lista da visão ANTERIOR por um instante: só desenha a que bate. */
  const lista = listaQ.data?.visao === visao ? listaQ.data : undefined;
  const total = lista?.total ?? 0;
  const carregando = !lista;
  const onOrdenar = (key: ColunaTabelaPedidos) =>
    setOrdem((o) => (o.key === key ? { key, dir: o.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));

  /* Atalhos em DIAS ÚTEIS — a carga guarda os 15 últimos (`shared/pescadorPedidosCarga.ts`) — e
     ancorados no pedido MAIS RECENTE, não em hoje: de manhã cedo, antes da 1ª carga, "último dia"
     contado de hoje daria lista vazia sem erro nenhum. */
  const ancora = opcoes.ultimoDia ?? hojeSP();
  const desdeDiasUteis = (n: number) => () => ({
    de: inicioDoDia(ultimosDiasUteis(ancora, n)[0]!),
    ate: fimDoDia(ancora),
  });
  const presets: PresetIntervalo[] = [
    { rotulo: "Último dia", intervalo: desdeDiasUteis(1) },
    { rotulo: "Últimos 5 dias úteis", intervalo: desdeDiasUteis(5) },
    { rotulo: "Últimos 10 dias úteis", intervalo: desdeDiasUteis(10) },
    { rotulo: `Toda a janela (${DIAS_UTEIS_JANELA} dias úteis)`, intervalo: () => SEM_PERIODO },
  ];

  const temFiltro =
    filtros.politica != null || filtros.status.length > 0 || filtros.motivos.length > 0 || filtros.lojas.length > 0 ||
    filtros.busca.trim() !== "" || periodo.de != null || periodo.ate != null;
  const limpar = () => {
    setFiltros(FILTROS_VAZIOS);
    setPeriodo(SEM_PERIODO);
  };

  const abrirPedido = (r: LinhaPedidos) =>
    onAbrirProduto({ codInterno: r.codInterno, politica: r.politica ?? undefined, pedidoId: r.pedidoId });

  const toggleStatus = (s: StatusItem) => mudar({ status: alternar(filtros.status, s) });

  const erro = opcoesQ.error ?? resumoQ.error ?? listaQ.error;
  if (erro) {
    return <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{erro.message}</div>;
  }

  return (
    <>
      {/* Filtros ACIMA dos KPIs — padrão do projeto */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <PoliticaFilter
          value={filtros.politica}
          onChange={(politica) => mudar({ politica })}
          politicas={opcoes.politicas.map((o) => o.value)}
        />
        <IntervaloDataFilter
          valor={periodo}
          onChange={setPeriodo}
          label="Período"
          presets={presets}
          minDate={opcoes.primeiroDia ? dataDoCalendario(opcoes.primeiroDia) : undefined}
          maxDate={opcoes.ultimoDia ? dataDoCalendario(opcoes.ultimoDia) : undefined}
          rodape={
            opcoes.primeiroDia && opcoes.ultimoDia ? (
              <p className="text-[11px] text-muted-foreground">
                Pedidos de {formatarDataBr(opcoes.primeiroDia)} a {formatarDataBr(opcoes.ultimoDia)}; os atalhos contam a
                partir do mais recente.
                {opcoes.atualizadoEm ? ` Carregados em ${formatarDataHoraBr(opcoes.atualizadoEm)}.` : ""}
              </p>
            ) : undefined
          }
        />
        <MultiSelectFilter
          label="Status"
          pluralize={(n) => contar(n, "status", "status")}
          options={opcoes.status.map((o) => ({
            value: o.value,
            label: ROTULO_STATUS[o.value as StatusItem] ?? o.value,
            hint: intFmt(o.contagem),
          }))}
          selected={new Set(filtros.status)}
          onToggle={(v) => mudar({ status: alternar(filtros.status, v) })}
          onClear={() => mudar({ status: [] })}
          align="start"
          triggerClassName="w-full sm:w-[140px]"
        />
        <MultiSelectFilter
          label="Motivo"
          pluralize={(n) => contar(n, "motivo", "motivos")}
          options={opcoes.motivos.map((o) => ({ value: o.value, label: o.value, hint: intFmt(o.contagem) }))}
          selected={new Set(filtros.motivos)}
          onToggle={(v) => mudar({ motivos: alternar(filtros.motivos, v) })}
          onClear={() => mudar({ motivos: [] })}
          searchPlaceholder="Buscar motivo…"
          emptyLabel="Nenhuma rejeição com motivo."
          align="start"
          triggerClassName="w-full sm:w-[160px]"
          contentClassName="w-72"
        />
        <MultiSelectFilter
          label="Loja"
          pluralize={(n) => contar(n, "loja", "lojas")}
          options={opcoes.lojas.map((o) => ({ value: o.value, label: formatarCnpj(o.value), hint: intFmt(o.contagem) }))}
          selected={new Set(filtros.lojas)}
          onToggle={(v) => mudar({ lojas: alternar(filtros.lojas, v) })}
          onClear={() => mudar({ lojas: [] })}
          searchPlaceholder="Buscar CNPJ…"
          emptyLabel="Nenhuma loja."
          align="start"
          triggerClassName="w-full sm:w-[140px]"
          contentClassName="w-72"
        />
        {temFiltro && (
          <button type="button" onClick={limpar} className="self-start text-xs font-medium text-slate-500 underline-offset-2 hover:underline sm:self-center">
            limpar filtros
          </button>
        )}
      </div>

      {/* KPIs por SKU distinto — os três de status filtram a lista */}
      <KpiGrid cols={4}>
        <KpiCard
          title="Itens únicos (SKU)"
          value={intFmt(kpis.skus)}
          sublabel={`${contar(kpis.linhas, "linha", "linhas")} em ${contar(kpis.pedidos, "pedido", "pedidos")}`}
          icon={<Package className="h-4 w-4" />}
          loading={resumoQ.isLoading}
          valueClassName="tabular-nums"
        />
        <KpiCard
          title="SKUs com aprovação"
          value={intFmt(kpis.aprovados)}
          sublabel="em ao menos 1 pedido"
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="success"
          loading={resumoQ.isLoading}
          onClick={() => toggleStatus("APROVADO")}
          active={filtros.status.includes("APROVADO")}
          valueClassName="tabular-nums"
        />
        <KpiCard
          title="SKUs com atend. parcial"
          value={intFmt(kpis.parciais)}
          sublabel="em ao menos 1 pedido"
          icon={<SplitSquareHorizontal className="h-4 w-4" />}
          tone="warning"
          loading={resumoQ.isLoading}
          onClick={() => toggleStatus("PARCIAL")}
          active={filtros.status.includes("PARCIAL")}
          valueClassName="tabular-nums"
        />
        <KpiCard
          title="SKUs com rejeição"
          value={intFmt(kpis.rejeitados)}
          sublabel="em ao menos 1 pedido"
          icon={<Ban className="h-4 w-4" />}
          tone={kpis.rejeitados ? "danger" : "default"}
          loading={resumoQ.isLoading}
          onClick={() => toggleStatus("REJEITADO TOTAL")}
          active={filtros.status.includes("REJEITADO TOTAL")}
          valueClassName="tabular-nums"
        />
      </KpiGrid>

      {/* Principais motivos de rejeição — atalho do filtro de motivo */}
      {motivosTop.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-full text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:w-auto">
            Principais motivos de rejeição
          </span>
          {motivosTop.map((m) => {
            const ativo = filtros.motivos.includes(m.motivo);
            return (
              <button
                key={m.motivo}
                type="button"
                title={`${contar(m.linhas, "linha", "linhas")} em pedidos · ${contar(m.skus, "SKU", "SKUs")}`}
                onClick={() => mudar({ motivos: alternar(filtros.motivos, m.motivo) })}
                className={cn(
                  "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition",
                  ativo ? "border-rose-400 bg-rose-100 font-semibold text-rose-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100",
                )}
              >
                <span className="truncate">{m.motivo}</span>
                <span className="shrink-0 rounded bg-slate-900/80 px-1.5 text-[10px] font-bold text-white">{intFmt(m.skus)}</span>
              </button>
            );
          })}
        </div>
      )}

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="px-4 pb-2 sm:px-6">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-0.5">
              <CardTitle className="text-base text-slate-900">
                {visao === "item" ? "Por item" : visao === "pedido" ? "Por pedido" : "Todas as linhas"}
              </CardTitle>
              <CardDescription className="text-xs">
                {carregando
                  ? "Carregando…"
                  : visao === "item"
                    ? `${contar(total, "item único", "itens únicos")} · ${contar(kpis.linhas, "linha", "linhas")} em ${contar(kpis.pedidos, "pedido", "pedidos")}`
                    : visao === "pedido"
                      ? `${contar(total, "pedido", "pedidos")} · ${contar(kpis.linhas, "item", "itens")} no recorte`
                      : `${contar(total, "linha", "linhas")} no recorte`}
                {" · "}clique numa linha para ver o pedido
              </CardDescription>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={filtros.busca}
                  onChange={(e) => mudar({ busca: e.target.value })}
                  placeholder="Buscar produto, código, EAN ou nº do pedido…"
                  className="h-8 pl-8 pr-7 text-xs"
                />
                {filtros.busca && (
                  <button
                    type="button"
                    onClick={() => mudar({ busca: "" })}
                    aria-label="Limpar busca"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <SegmentedTabs
                value={visao}
                onValueChange={(v) => setVisao(v as Visao)}
                className="sm:w-auto"
                options={[
                  { value: "item", label: "Por item", icon: <Package /> },
                  { value: "pedido", label: "Por pedido", icon: <ShoppingCart /> },
                  { value: "tabela", label: "Tabela", icon: <Rows3 /> },
                ]}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-0">
          {carregando ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full rounded-xl" />
              ))}
            </div>
          ) : total === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-10 text-center">
              <p className="text-sm font-medium text-slate-700">Nada neste recorte</p>
              <p className="mt-1 text-xs text-slate-500">
                {temFiltro ? "Ajuste ou limpe os filtros." : "A carga não trouxe pedidos."}
              </p>
            </div>
          ) : (
            <div className={cn("transition-opacity", listaQ.isPlaceholderData && "opacity-60")}>
              {lista.porItem ? (
                <PedidosPorItem key={`i-${pagina}`} grupos={lista.porItem} filtros={f} onAbrirPedido={abrirPedido} />
              ) : lista.porPedido ? (
                <PedidosPorPedido key={`p-${pagina}`} grupos={lista.porPedido} filtros={f} onAbrirPedido={abrirPedido} />
              ) : (
                <PedidosTabela linhas={lista.linhas ?? []} ordem={ordem} onOrdenar={onOrdenar} onAbrirPedido={abrirPedido} />
              )}
            </div>
          )}
          {total > 0 && (
            <DataTablePagination
              page={pagina}
              pageSize={porPagina}
              total={total}
              onPageChange={setPagina}
              itemLabel={visao === "item" ? "itens" : visao === "pedido" ? "pedidos" : "linhas"}
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
