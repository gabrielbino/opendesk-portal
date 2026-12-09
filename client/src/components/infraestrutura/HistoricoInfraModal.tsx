import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import {
  AlertTriangle,
  BarChart3,
  Clock,
  Gauge,
  History,
  LineChart,
  Monitor,
  Table2,
} from "lucide-react";

import { DataTablePagination } from "@/components/DataTablePagination";
import GraficosDisponibilidade from "@/components/infraestrutura/GraficosDisponibilidade";
import KpiGrid from "@/components/KpiGrid";
import SegmentedTabs from "@/components/SegmentedTabs";
import KpiCard from "@/components/templates/KpiCard";
import {
  Dialog,
  DialogContent,
  DialogCorpo,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { dataHoraCurta, duracaoCurta } from "@shared/infraestrutura";
import {
  PERIODOS_HISTORICO,
  disponibilidadePorDia,
  estatisticas,
  formatarDisponibilidade,
  type Incidente,
  type PeriodoHistorico,
} from "@shared/infraestruturaHistorico";

type ItemCatalogo = Pick<Incidente, "chave" | "nome" | "onde" | "grupo" | "tipo">;
type Aba = "itens" | "ocorrencias";

/** Grade | Gráfico — por pessoa no navegador (preferência visual, não dado). */
type Formato = "grade" | "grafico";
const CHAVE_FORMATO = "infraestrutura:estatisticas-formato";

function lerFormato(): Formato {
  try {
    return localStorage.getItem(CHAVE_FORMATO) === "grafico" ? "grafico" : "grade";
  } catch {
    return "grade";
  }
}

const POR_PAGINA = 50;
const TH = "px-3 py-2 text-left text-xs font-semibold text-muted-foreground";

/** Cor da disponibilidade: abaixo de 99% chama atenção, abaixo de 95% é problema. */
function corDisponibilidade(pc: number): string {
  if (pc < 95) return "text-red-600 dark:text-red-400";
  if (pc < 99) return "text-amber-600 dark:text-amber-400";
  return "text-emerald-700 dark:text-emerald-400";
}

/**
 * **Estatísticas** do Monitoramento: histórico de falhas e reativações (até 90 dias, gravado pelo job
 * de 2 em 2 min). Período 7/30/90 dias, totais, um quadro por item (do pior para o melhor) e a lista
 * de ocorrências. Os números saem da regra pura `estatisticas` (shared/infraestruturaHistorico.ts).
 */
export default function HistoricoInfraModal({
  open,
  onOpenChange,
  catalogo,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Itens monitorados hoje — entram com 100% se não falharam (senão a média só veria quem caiu). */
  catalogo: ItemCatalogo[];
}) {
  const [dias, setDias] = useState<PeriodoHistorico>(30);
  const [aba, setAba] = useState<Aba>("itens");
  const [, setLocation] = useLocation();
  const [formato, setFormatoState] = useState<Formato>(lerFormato);
  /* No Gráfico: barras só ao clicar no card de Falhas; item escolhido mostra a linha só dele. */
  const [barras, setBarras] = useState(false);
  const [itemSel, setItemSel] = useState<string>("");
  /* Diário (disponibilidade por dia) | Por falha (cada falha; uma escolhida mostra a linha do tempo). */
  const [visaoGrafico, setVisaoGrafico] = useState<"diario" | "falha">("diario");
  const [falhaSel, setFalhaSel] = useState<number | null>(null);
  const setFormato = (f: Formato) => {
    setFormatoState(f);
    try {
      localStorage.setItem(CHAVE_FORMATO, f);
    } catch {
      /* sem armazenamento: vale só nesta visita */
    }
  };
  const [pagina, setPagina] = useState(1);
  const consulta = trpc.infraestrutura.historico.useQuery(
    { dias },
    { enabled: open, staleTime: 60_000 },
  );

  const e = useMemo(
    () =>
      consulta.data
        ? estatisticas(
            consulta.data.incidentes,
            catalogo,
            consulta.data.de,
            consulta.data.ate,
            consulta.data.inicioHistorico,
          )
        : null,
    [consulta.data, catalogo],
  );
  const ocorrencias = useMemo(
    () => (consulta.data?.incidentes ?? []).filter((i) => i.inicioEm <= consulta.data!.ate),
    [consulta.data],
  );
  /*
   * Item em análise no Gráfico: o escolhido no seletor ou, na visão Por falha, o dono da falha
   * escolhida. As barras (tempo fora por item) comparam todos, então ali não há item em foco.
   */
  const falhaEscolhida =
    visaoGrafico === "falha" ? (ocorrencias.find((o) => o.id === falhaSel) ?? null) : null;
  const itemFoco =
    formato === "grafico" && !barras ? itemSel || falhaEscolhida?.chave || "" : "";
  /* Os cards seguem o item em foco: as MESMAS estatísticas, só com os incidentes e o catálogo dele. */
  const eFoco = useMemo(
    () =>
      consulta.data && itemFoco
        ? estatisticas(
            consulta.data.incidentes.filter((i) => i.chave === itemFoco),
            catalogo.filter((i) => i.chave === itemFoco),
            consulta.data.de,
            consulta.data.ate,
            consulta.data.inicioHistorico,
          )
        : null,
    [consulta.data, catalogo, itemFoco],
  );
  const nomeFoco = eFoco?.porItem[0]?.nome ?? falhaEscolhida?.nome ?? "item";
  const k = eFoco ?? e;
  /* Na visão Por falha, com um item escolhido, só as falhas dele. */
  const falhasDoGrafico = itemSel ? ocorrencias.filter((o) => o.chave === itemSel) : ocorrencias;
  const pagina0 = (pagina - 1) * POR_PAGINA;
  /* Série diária do gráfico; a base de itens é a mesma das estatísticas (catálogo + quem falhou). */
  const serie = useMemo(
    () =>
      consulta.data && e
        ? disponibilidadePorDia(
            itemSel
              ? consulta.data.incidentes.filter((i) => i.chave === itemSel)
              : consulta.data.incidentes,
            itemSel ? 1 : e.porItem.length,
            consulta.data.de,
            consulta.data.ate,
            consulta.data.inicioHistorico,
          )
        : [],
    [consulta.data, e, itemSel],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        padded={false}
        className={cn(
          "flex flex-col gap-0 overflow-hidden sm:max-w-5xl",
          formato === "grafico" && "lg:h-[min(820px,calc(100dvh-2rem))]",
        )}
      >
        <div className="shrink-0 space-y-3 border-b px-4 py-3 pr-12 sm:px-6 sm:pr-14">
          <div>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <BarChart3 className="h-4 w-4 text-sky-600" />
              Estatísticas — histórico de falhas
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-xs">
              Falhas e reativações de links, serviços e antenas (até {PERIODOS_HISTORICO.at(-1)}{" "}
              dias). Fora = parado, DOWN, sem ping ou sem leitura do Zabbix.
            </DialogDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedTabs
              value={String(dias)}
              onValueChange={(v) => {
                setDias(Number(v) as PeriodoHistorico);
                setPagina(1);
              }}
              options={PERIODOS_HISTORICO.map((d) => ({ value: String(d), label: `${d} dias` }))}
              className="sm:max-w-xs"
            />
            <button
              type="button"
              onClick={() => {
                const q = new URLSearchParams();
                if (dias !== 30) q.set("dias", String(dias));
                if (formato === "grafico" && barras) q.set("visao", "item");
                else if (formato === "grafico" && visaoGrafico === "falha") q.set("visao", "falha");
                setLocation(`/admin/monitoramento/estatisticas/painel${q.size ? `?${q}` : ""}`);
              }}
              className="flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs font-medium text-muted-foreground transition hover:text-foreground"
              title="Abrir as estatísticas em tela cheia para o telão"
            >
              <Monitor className="h-3.5 w-3.5" /> Modo TV
            </button>
            <div
              className="flex shrink-0 rounded-lg border bg-card p-0.5"
              role="group"
              aria-label="Visualização"
            >
              {(
                [
                  { valor: "grade", rotulo: "Grade", Icone: Table2 },
                  { valor: "grafico", rotulo: "Gráfico", Icone: LineChart },
                ] as const
              ).map(({ valor, rotulo, Icone }) => (
                <button
                  key={valor}
                  type="button"
                  onClick={() => setFormato(valor)}
                  aria-pressed={formato === valor}
                  className={cn(
                    "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition",
                    formato === valor
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icone className="h-3.5 w-3.5" />
                  {rotulo}
                </button>
              ))}
            </div>
            {formato === "grade" && (
              <SegmentedTabs
                value={aba}
                onValueChange={(v) => setAba(v as Aba)}
                options={[
                  { value: "itens", label: "Por item" },
                  {
                    value: "ocorrencias",
                    label: "Ocorrências",
                    badge: e?.falhas ? (
                      <span className="ml-1 tabular-nums text-muted-foreground">{e.falhas}</span>
                    ) : undefined,
                  },
                ]}
                className="sm:max-w-xs"
              />
            )}
          </div>
        </div>

        <DialogCorpo
          className={cn(
            formato === "grafico" ? "flex flex-col gap-3 lg:overflow-hidden" : "space-y-4",
          )}
        >
          {consulta.isLoading || !e || !k ? (
            consulta.error ? (
              <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {consulta.error.message}
              </p>
            ) : (
              <div className="space-y-3">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-64 w-full" />
              </div>
            )
          ) : (
            <>
              {e.parcial && consulta.data?.inicioHistorico != null && (
                <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-300">
                  O histórico começou em {dataHoraCurta(consulta.data.inicioHistorico)} — os números
                  valem desde então.
                </p>
              )}

              {eFoco && (
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-800 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-300">
                  <span className="min-w-0 truncate">
                    Números de <strong className="font-semibold">{nomeFoco}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setItemSel("");
                      setFalhaSel(null);
                    }}
                    className="font-medium underline underline-offset-2 hover:no-underline"
                  >
                    ver todos os itens
                  </button>
                </p>
              )}

              <KpiGrid cols={4}>
                <KpiCard
                  title="Falhas"
                  value={k.falhas}
                  sublabel={k.emAberto ? `${k.emAberto} em aberto agora` : "nenhuma em aberto"}
                  icon={<AlertTriangle className="h-4 w-4" />}
                  iconColor="text-red-500"
                  tone={k.emAberto ? "danger" : "default"}
                  onClick={formato === "grafico" ? () => setBarras((b) => !b) : undefined}
                  active={formato === "grafico" && barras}
                  tooltip={
                    formato === "grafico"
                      ? barras
                        ? "Voltar ao gráfico de disponibilidade"
                        : "Ver o tempo fora por item"
                      : undefined
                  }
                  valueClassName="tabular-nums"
                />
                <KpiCard
                  title="Tempo fora"
                  value={k.foraMs ? duracaoCurta(k.foraMs) : "—"}
                  sublabel={eFoco ? "deste item no período" : "somando todos os itens"}
                  icon={<Clock className="h-4 w-4" />}
                  iconColor="text-amber-600"
                  valueClassName="tabular-nums"
                />
                <KpiCard
                  title="Duração média"
                  value={k.duracaoMediaMs != null ? duracaoCurta(k.duracaoMediaMs) : "—"}
                  sublabel="das falhas já resolvidas"
                  icon={<History className="h-4 w-4" />}
                  iconColor="text-indigo-600"
                  valueClassName="tabular-nums"
                />
                <KpiCard
                  title="Disponibilidade"
                  value={formatarDisponibilidade(k.disponibilidade)}
                  sublabel={eFoco ? "do item no período" : "média dos itens no período"}
                  icon={<Gauge className="h-4 w-4" />}
                  iconColor="text-emerald-600"
                  valueClassName={cn("tabular-nums", corDisponibilidade(k.disponibilidade))}
                />
              </KpiGrid>

              {formato === "grafico" ? (
                <GraficosDisponibilidade
                  modo={barras ? "barras" : visaoGrafico === "falha" ? "falhas" : "linha"}
                  falhas={falhasDoGrafico}
                  falhaSel={falhaEscolhida}
                  agora={consulta.data!.ate}
                  serie={serie}
                  porItem={e.porItem}
                  legenda={
                    itemSel
                      ? (e.porItem.find((i) => i.chave === itemSel)?.nome ?? "item")
                      : "média de todos os itens"
                  }
                  seletor={
                    <div className="flex flex-wrap items-center gap-2">
                      <div
                        className="flex shrink-0 rounded-md border bg-card p-0.5"
                        role="group"
                        aria-label="Tipo de gráfico"
                      >
                        {(
                          [
                            { valor: "diario", rotulo: "Diário" },
                            { valor: "falha", rotulo: "Por falha" },
                          ] as const
                        ).map(({ valor, rotulo }) => (
                          <button
                            key={valor}
                            type="button"
                            onClick={() => setVisaoGrafico(valor)}
                            aria-pressed={visaoGrafico === valor}
                            className={cn(
                              "h-7 rounded px-2.5 text-xs font-medium transition",
                              visaoGrafico === valor
                                ? "bg-primary text-primary-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {rotulo}
                          </button>
                        ))}
                      </div>
                        <select
                          value={itemSel}
                          onChange={(ev) => {
                            const chave = ev.target.value;
                            setItemSel(chave);
                            /* A falha escolhida de outro item não pertence mais à lista. */
                            if (chave && falhaEscolhida && falhaEscolhida.chave !== chave)
                              setFalhaSel(null);
                          }}
                          className="h-8 max-w-[260px] rounded-md border bg-background px-2 text-xs"
                          aria-label="Item do gráfico"
                        >
                          <option value="">Todos os itens</option>
                          {[...e.porItem]
                            .sort(
                              (a, b) =>
                                b.falhas - a.falhas || a.nome.localeCompare(b.nome, "pt-BR"),
                            )
                            .map((i) => (
                              <option key={i.chave} value={i.chave}>
                                {i.nome}
                                {i.falhas ? ` (${i.falhas} falha${i.falhas === 1 ? "" : "s"})` : ""}
                              </option>
                            ))}
                        </select>
                      {visaoGrafico === "falha" && (
                        <select
                          value={falhaSel ?? ""}
                          onChange={(ev) =>
                            setFalhaSel(ev.target.value ? Number(ev.target.value) : null)
                          }
                          className="h-8 max-w-[300px] rounded-md border bg-background px-2 text-xs"
                          aria-label="Falha do gráfico"
                        >
                          <option value="">Todas as falhas</option>
                          {falhasDoGrafico.map((o) => (
                            <option key={o.id} value={o.id}>
                              {dataHoraCurta(o.inicioEm)} · {itemSel ? "" : `${o.nome} · `}
                              {duracaoCurta((o.fimEm ?? consulta.data!.ate) - o.inicioEm)}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  }
                />
              ) : aba === "itens" ? (
                <div className="overflow-x-auto rounded-xl border">
                  <table className="w-full min-w-[720px] border-collapse text-sm">
                    <thead>
                      <tr className="border-b bg-muted/40">
                        <th className={cn(TH, "pl-4")}>Item</th>
                        <th className={cn(TH, "text-right")}>Falhas</th>
                        <th className={cn(TH, "text-right")}>Tempo fora</th>
                        <th className={cn(TH, "text-right")}>Maior parada</th>
                        <th className={TH}>Última falha</th>
                        <th className={cn(TH, "pr-4 text-right")}>Disponibilidade</th>
                      </tr>
                    </thead>
                    <tbody>
                      {e.porItem.map((i) => (
                        <tr key={i.chave} className="border-b last:border-b-0">
                          <td className="py-2 pl-4 pr-3">
                            <p className="flex items-center gap-1.5 font-medium">
                              <span className="max-w-[280px] truncate" title={i.nome}>
                                {i.nome}
                              </span>
                              {i.emAberto && (
                                <span className="shrink-0 rounded-full bg-red-100 px-1.5 text-[10px] font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">
                                  fora agora
                                </span>
                              )}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {i.grupo} · {i.onde}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{i.falhas || "—"}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {i.foraMs ? duracaoCurta(i.foraMs) : "—"}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {i.maiorMs ? duracaoCurta(i.maiorMs) : "—"}
                          </td>
                          <td className="px-3 py-2 text-xs tabular-nums text-muted-foreground">
                            {i.ultimaEm != null ? dataHoraCurta(i.ultimaEm) : "—"}
                          </td>
                          <td
                            className={cn(
                              "py-2 pl-3 pr-4 text-right font-semibold tabular-nums",
                              corDisponibilidade(i.disponibilidade),
                            )}
                          >
                            {formatarDisponibilidade(i.disponibilidade)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : ocorrencias.length === 0 ? (
                <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">
                  Nenhuma falha registrada no período.
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="overflow-x-auto rounded-xl border">
                    <table className="w-full min-w-[760px] border-collapse text-sm">
                      <thead>
                        <tr className="border-b bg-muted/40">
                          <th className={cn(TH, "pl-4")}>Início</th>
                          <th className={TH}>Fim</th>
                          <th className={cn(TH, "text-right")}>Duração</th>
                          <th className={TH}>Item</th>
                          <th className={TH}>Estado</th>
                          <th className={cn(TH, "pr-4")}>Grupo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ocorrencias.slice(pagina0, pagina0 + POR_PAGINA).map((i) => (
                          <tr
                            key={i.id}
                            className={cn(
                              "border-b last:border-b-0",
                              i.fimEm == null && "bg-red-50/60 dark:bg-red-950/20",
                            )}
                          >
                            <td className="py-2 pl-4 pr-3 text-xs tabular-nums">
                              {dataHoraCurta(i.inicioEm)}
                            </td>
                            <td className="px-3 py-2 text-xs tabular-nums">
                              {i.fimEm != null ? (
                                dataHoraCurta(i.fimEm)
                              ) : (
                                <span className="font-semibold text-red-600 dark:text-red-400">
                                  em aberto
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {duracaoCurta((i.fimEm ?? consulta.data!.ate) - i.inicioEm)}
                            </td>
                            <td
                              className="max-w-[260px] truncate px-3 py-2 font-medium"
                              title={i.nome}
                            >
                              {i.nome}
                            </td>
                            <td className="px-3 py-2 text-xs font-semibold text-red-600 dark:text-red-400">
                              {i.texto}
                            </td>
                            <td className="py-2 pl-3 pr-4 text-xs text-muted-foreground">
                              {i.grupo}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {ocorrencias.length > POR_PAGINA && (
                    <DataTablePagination
                      page={pagina}
                      pageSize={POR_PAGINA}
                      total={ocorrencias.length}
                      onPageChange={setPagina}
                      itemLabel={ocorrencias.length === 1 ? "ocorrência" : "ocorrências"}
                    />
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    {contar(ocorrencias.length, "ocorrência", "ocorrências")} · o fim é o momento em
                    que o portal viu o item de volta (precisão de ±2 min).
                  </p>
                </div>
              )}
            </>
          )}
        </DialogCorpo>
      </DialogContent>
    </Dialog>
  );
}
