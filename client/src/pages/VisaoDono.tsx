import { useLocation } from "wouter";
import { ArrowRight, CalendarClock, Gauge, PackageX, ScissorsLineDashed, Warehouse } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import KpiCard from "@/components/templates/KpiCard";
import KpiGrid from "@/components/KpiGrid";
import PanelHeader from "@/components/PanelHeader";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc";

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const num = (v: number) => v.toLocaleString("pt-BR");

const AREA_COR: Record<string, string> = {
  Estoque: "bg-orange-50 text-orange-700 ring-orange-200",
  Validade: "bg-amber-50 text-amber-700 ring-amber-200",
  Ruptura: "bg-red-50 text-red-700 ring-red-200",
  Pedidos: "bg-indigo-50 text-indigo-700 ring-indigo-200",
};

export default function VisaoDono() {
  const [, setLocation] = useLocation();
  const { data, isLoading, refetch, isFetching } = trpc.visaoDono.getResumo.useQuery(undefined, {
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });

  const total = data ? data.superestocados.valor + data.validades.valor + data.cortados.valor : 0;
  const pctCortado =
    data && data.cortados.valor + data.cortados.valorAceito > 0
      ? (data.cortados.valor / (data.cortados.valor + data.cortados.valorAceito)) * 100
      : null;

  return (
    <div className="min-h-screen bg-slate-50">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/negocios")}
          icon={Gauge}
          title="Visão do Dono"
          subtitle="Dinheiro parado ou em risco hoje, somado de todos os painéis"
          color="emerald"
          actions={
            <PanelHeaderActions
              ultimaAtualizacaoMs={data ? new Date(data.geradoEm).getTime() : null}
              onAtualizar={() => refetch()}
              atualizando={isFetching}
            />
          }
        />

        {/* Número principal */}
        <Card className="overflow-hidden border-slate-200">
          <CardContent className="grid gap-6 p-6 md:grid-cols-[1.2fr_1fr] md:items-center">
            <div>
              <p className="text-sm font-medium text-slate-500">Dinheiro na mesa agora</p>
              {isLoading ? (
                <Skeleton className="mt-2 h-12 w-64" />
              ) : (
                <p className="mt-1 text-4xl font-bold tracking-tight text-slate-900 tabular-nums sm:text-5xl">
                  {brl(total)}
                </p>
              )}
              <p className="mt-2 max-w-xl text-sm text-slate-600">
                Soma do capital parado em superestoque, do estoque com validade curta e dos pedidos cortados de
                hoje. É dinheiro que já está na empresa, mas não está virando venda.
              </p>
            </div>
            {data && total > 0 && (
              <div className="space-y-2">
                {[
                  { r: "Superestoque", v: data.superestocados.valor, c: "bg-orange-500" },
                  { r: "Validade curta", v: data.validades.valor, c: "bg-amber-400" },
                  { r: "Cortados hoje", v: data.cortados.valor, c: "bg-indigo-500" },
                ].map((f) => (
                  <div key={f.r} className="flex items-center gap-3 text-sm">
                    <span className="w-28 shrink-0 text-slate-600">{f.r}</span>
                    <div className="h-2 flex-1 rounded-full bg-slate-100">
                      <div className={cn("h-2 rounded-full", f.c)} style={{ width: `${(f.v / total) * 100}%` }} />
                    </div>
                    <span className="w-14 shrink-0 text-right tabular-nums text-slate-700">
                      {Math.round((f.v / total) * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Componentes */}
        <KpiGrid cols={4}>
          <KpiCard
            title="Estoque superestocado"
            value={data ? brl(data.superestocados.valor) : "—"}
            icon={<Warehouse className="h-4 w-4" />}
            iconColor="text-orange-600"
            sublabel={
              data?.superestocados.status === "ok" ? `${num(data.superestocados.produtos)} produtos superestocados, valor a custo` : "Fonte indisponível"
            }
            loading={isLoading}
            onClick={() => setLocation("/superestocados")}
          />
          <KpiCard
            title="Validade curta em risco"
            value={data ? brl(data.validades.valor) : "—"}
            icon={<CalendarClock className="h-4 w-4" />}
            iconColor="text-amber-600"
            tone={data && data.validades.vencidos > 0 ? "warning" : "default"}
            sublabel={
              data?.validades.status === "ok"
                ? `${num(data.validades.itens)} lotes · ${num(data.validades.vencidos)} já vencidos`
                : "Fonte indisponível"
            }
            loading={isLoading}
            onClick={() => setLocation("/validades-curtas")}
          />
          <KpiCard
            title="Pedidos cortados hoje"
            value={data ? brl(data.cortados.valor) : "—"}
            icon={<ScissorsLineDashed className="h-4 w-4" />}
            iconColor="text-indigo-600"
            sublabel={
              data?.cortados.status === "ok"
                ? `${num(data.cortados.pedidos)} pedidos${pctCortado != null ? ` · ${pctCortado.toFixed(1)}% do valor pedido` : ""}`
                : "Fonte indisponível"
            }
            loading={isLoading}
            onClick={() => setLocation("/indicadores/pedidos-layout")}
          />
          <KpiCard
            title="Itens em ruptura"
            value={data ? num(data.rupturas.itens) : "—"}
            icon={<PackageX className="h-4 w-4" />}
            iconColor="text-red-600"
            tone={data && data.rupturas.zerados > 0 ? "danger" : "default"}
            sublabel={
              data?.rupturas.status === "ok"
                ? `${num(data.rupturas.zerados)} zerados em ${num(data.rupturas.marcas)} marcas`
                : "Fonte indisponível"
            }
            loading={isLoading}
            onClick={() => setLocation("/rupturas")}
          />
        </KpiGrid>

        {/* Ações */}
        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">O que fazer primeiro</CardTitle>
            <CardDescription>Maiores valores de cada painel, já com o responsável. Clique para abrir.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {isLoading ? (
              <div className="space-y-2 p-4">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : !data || data.acoes.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">Nada pendente nos painéis agora.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.acoes.map((a, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      onClick={() => setLocation(a.path)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 sm:px-6"
                    >
                      <span
                        className={cn(
                          "w-20 shrink-0 rounded-md px-2 py-0.5 text-center text-xs font-medium ring-1 ring-inset",
                          AREA_COR[a.area],
                        )}
                      >
                        {a.area}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-800">{a.titulo}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {a.detalhe}
                          {a.responsavel ? ` · ${a.responsavel}` : ""}
                        </span>
                      </span>
                      {a.valor != null && (
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{brl(a.valor)}</span>
                      )}
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
