import { useState } from "react";
import { useLocation } from "wouter";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import SegmentedTabs from "@/components/SegmentedTabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { contar } from "@/lib/plural";
import type { PedidoCortadoDetalhe } from "@shared/cortesPorMotivo";

type Periodo = "hoje" | "7d" | "30d";
type Regiao = "SC" | "RS" | "UNIFICADO";

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pct = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const dataBr = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "—");
const PASSO_PEDIDOS = 15;

/**
 * Camadas 2 e 3 do ranking de Pedidos por Layout: motivos do corte → pedidos → itens. Tudo por
 * clique: quem não abre não paga nada; a busca só acontece ao expandir.
 */
export default function CortesDoLayout({ layout, regiao }: { layout: string; regiao: Regiao }) {
  const [periodo, setPeriodo] = useState<Periodo>("hoje");
  const [motivoAberto, setMotivoAberto] = useState<string | null>(null);
  const { data, isLoading, isError, isFetching, refetch } =
    trpc.indicadores.getCortesDoLayout.useQuery(
      { layout, regiao, periodo },
      { staleTime: 60_000, placeholderData: (anterior) => anterior },
    );

  return (
    <div className="border-t border-rose-100 bg-rose-50/30 px-3 py-4 dark:border-rose-950 dark:bg-rose-950/10 sm:px-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Por que {layout} teve corte</h3>
          <p className="text-xs text-muted-foreground">
            {data
              ? `${brl(data.totais.valorCortado)} em ${contar(data.totais.itens, "item cortado", "itens cortados")} de ${contar(data.totais.pedidos, "pedido", "pedidos")}`
              : "Motivos informados pelo ERP em cada item cortado"}
          </p>
        </div>
        <SegmentedTabs
          value={periodo}
          onValueChange={(v) => {
            setPeriodo(v as Periodo);
            setMotivoAberto(null);
          }}
          options={[
            { value: "hoje", label: "Hoje" },
            { value: "7d", label: "7 dias" },
            { value: "30d", label: "30 dias" },
          ]}
        />
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : isError ? (
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          Não foi possível buscar os motivos no ERP.
          <Button size="sm" variant="outline" onClick={() => refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : !data || data.motivos.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhum item cortado com detalhe no ERP neste período. Tente 7 ou 30 dias.
        </p>
      ) : (
        <ul className={cn("space-y-1 transition-opacity", isFetching && "opacity-60")}>
          {data.motivos.map((m) => {
            const aberto = motivoAberto === m.motivo;
            const participacao =
              data.totais.valorCortado > 0 ? (m.valorCortado / data.totais.valorCortado) * 100 : 0;
            return (
              <li key={m.motivo} className="rounded-lg bg-card ring-1 ring-border">
                <button
                  type="button"
                  onClick={() => setMotivoAberto(aberto ? null : m.motivo)}
                  aria-expanded={aberto}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-accent/40"
                >
                  {aberto ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span
                      className="block truncate text-sm font-medium text-foreground"
                      title={m.motivo}
                    >
                      {m.motivo}
                    </span>
                    <span className="mt-1 block h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800">
                      <span
                        className="block h-1.5 rounded-full bg-rose-500"
                        style={{ width: `${participacao}%` }}
                      />
                    </span>
                  </span>
                  <span className="hidden w-32 shrink-0 text-right text-xs text-muted-foreground sm:block">
                    {contar(m.itens, "item", "itens")} · {contar(m.pedidos, "pedido", "pedidos")}
                  </span>
                  <span className="w-24 shrink-0 text-right text-sm font-semibold tabular-nums text-foreground">
                    {brl(m.valorCortado)}
                  </span>
                  <span className="w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                    {pct(participacao)}
                  </span>
                </button>
                {aberto && (
                  <PedidosDoMotivo
                    pedidos={data.pedidos
                      .filter((p) => p.motivos.includes(m.motivo))
                      .map((p) => ({
                        p,
                        v: p.itens.reduce(
                          (s, i) => s + (i.motivo === m.motivo ? i.valorCortado : 0),
                          0,
                        ),
                      }))
                      .sort((a, b) => b.v - a.v)
                      .map(({ p }) => p)}
                    motivo={m.motivo}
                    truncado={data.pedidosTruncados}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function PedidosDoMotivo({
  pedidos,
  motivo,
  truncado,
}: {
  pedidos: PedidoCortadoDetalhe[];
  motivo: string;
  truncado: boolean;
}) {
  const [, setLocation] = useLocation();
  const [visiveis, setVisiveis] = useState(PASSO_PEDIDOS);
  const [aberto, setAberto] = useState<string | null>(null);

  return (
    <div className="border-t border-border px-3 pb-3 pt-2">
      <div className="hidden grid-cols-[3rem_minmax(0,1fr)_7rem_6rem_1rem] gap-2 px-2 pb-1 text-[11px] text-muted-foreground sm:grid">
        <span>Data</span>
        <span>Cliente</span>
        <span>Pedido</span>
        <span className="text-right">Cortado</span>
        <span />
      </div>
      <ul className="divide-y divide-border">
        {pedidos.slice(0, visiveis).map((p) => {
          const exp = aberto === p.chave;
          const itens = p.itens.filter((i) => i.motivo === motivo);
          return (
            <li key={p.chave}>
              <button
                type="button"
                onClick={() => setAberto(exp ? null : p.chave)}
                aria-expanded={exp}
                className="grid w-full grid-cols-[3rem_minmax(0,1fr)_6rem_1rem] items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-accent/40 sm:grid-cols-[3rem_minmax(0,1fr)_7rem_6rem_1rem]"
              >
                <span className="text-xs tabular-nums text-muted-foreground">
                  {dataBr(p.dataPedido)}
                </span>
                <span className="truncate" title={p.cliente}>
                  {p.cliente}
                </span>
                <span className="hidden truncate text-xs tabular-nums text-muted-foreground sm:block">
                  {p.numero}
                  {p.origem === "CFV" ? " · CFV" : ""}
                </span>
                <span className="text-right font-medium tabular-nums">
                  {brl(itens.reduce((s, i) => s + i.valorCortado, 0))}
                </span>
                {exp ? (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                )}
              </button>
              {exp && (
                <div className="mb-2 ml-2 rounded-md bg-muted/40 p-2 sm:ml-14">
                  <table className="w-full text-xs">
                    <thead className="text-muted-foreground">
                      <tr>
                        <th className="py-1 text-left font-medium">Produto</th>
                        <th className="py-1 text-right font-medium">Pedido</th>
                        <th className="py-1 text-right font-medium">Atendido</th>
                        <th className="py-1 text-right font-medium">Cortado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {itens.map((i, k) => (
                        <tr key={k} className="border-t border-border/60">
                          <td
                            className="max-w-0 truncate py-1 pr-2"
                            title={`${i.codProduto} · ${i.descricao} · ${i.fabricante}`}
                          >
                            {i.descricao}{" "}
                            <span className="text-muted-foreground">· {i.fabricante}</span>
                          </td>
                          <td className="py-1 text-right tabular-nums">{i.qtdSolicitada}</td>
                          <td className="py-1 text-right tabular-nums">{i.qtdAtendida}</td>
                          <td className="py-1 text-right tabular-nums">{brl(i.valorCortado)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {p.motivos.length > 1 && (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Este pedido também teve corte por:{" "}
                      {p.motivos.filter((x) => x !== motivo).join(", ")}
                    </p>
                  )}
                  <Button
                    variant="link"
                    size="sm"
                    className="mt-1 h-auto px-0 text-xs"
                    onClick={() => setLocation(`/comercial/pedidos-cortados?cnpj=${p.cnpj}`)}
                  >
                    Ver histórico do cliente em Pedidos Cortados{" "}
                    <ExternalLink className="ml-1 h-3 w-3" />
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {pedidos.length > visiveis && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1 w-full text-xs"
          onClick={() => setVisiveis((v) => v + PASSO_PEDIDOS)}
        >
          Mostrar mais {Math.min(PASSO_PEDIDOS, pedidos.length - visiveis)} de{" "}
          {pedidos.length - visiveis} pedidos
        </Button>
      )}
      {truncado && (
        <p className="mt-1 text-[11px] text-muted-foreground">
          Lista limitada aos pedidos de maior valor cortado no período.
        </p>
      )}
    </div>
  );
}
