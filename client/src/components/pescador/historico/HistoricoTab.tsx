import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowDownRight, ArrowUpRight, Ban, Download, ExternalLink, LineChart as IconeGrafico, Loader2, Receipt, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { DataTablePagination } from "@/components/DataTablePagination";
import IntervaloDataFilter, { type PresetIntervalo } from "@/components/IntervaloDataFilter";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import SortableHeader from "@/components/SortableHeader";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";
import { useAuth } from "@/_core/hooks/useAuth";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { dataDoCalendario, diaSP, fimDoDia, formatarDataBr, formatarDataHoraBr, hojeSP, inicioDoDia } from "@shared/datas";
import { ACTIONS, MODULES, hasPermission } from "@shared/permissions";
import { DIAS_UTEIS_JANELA, ultimosDiasUteis } from "@shared/pescadorPedidosCarga";
import {
  ROTULO_SITUACAO,
  SITUACOES_FORA,
  diferencaUnitaria,
  situacaoPreco,
  type SituacaoPreco,
} from "@shared/pescadorHistorico";
import type { IntervaloData } from "@shared/suporteFiltros";
import { brl, dec, intFmt } from "../formatos";
import type { ProdutoSelecionado } from "../ProdutoDialog";
import GraficoPreco from "./GraficoPreco";
import ToleranciaControle from "./ToleranciaControle";

const POR_PAGINA = 50;
const SEM_PERIODO: IntervaloData = { de: null, ate: null };

/** Recortes de situação da lista. Abre em "fora da política": com ~99,5% das vendas na política
 *  (medido em out/2026), a lista inteira esconderia o que a aba existe para mostrar. */
type Recorte = "fora" | "todas" | SituacaoPreco;
const SITUACOES_DO_RECORTE: Record<Recorte, SituacaoPreco[] | undefined> = {
  fora: [...SITUACOES_FORA],
  todas: undefined,
  acima: ["acima"],
  abaixo: ["abaixo"],
  sem_politica: ["sem_politica"],
  ok: ["ok"],
};
const ROTULO_RECORTE: Record<Recorte, string> = {
  fora: "Fora da política",
  todas: "Todas as vendas",
  acima: ROTULO_SITUACAO.acima,
  abaixo: ROTULO_SITUACAO.abaixo,
  sem_politica: ROTULO_SITUACAO.sem_politica,
  ok: ROTULO_SITUACAO.ok,
};

const ESTILO_SITUACAO: Record<SituacaoPreco, string> = {
  acima: "border-rose-200 bg-rose-50 text-rose-700",
  abaixo: "border-amber-200 bg-amber-50 text-amber-800",
  sem_politica: "border-violet-200 bg-violet-50 text-violet-700",
  ok: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

function SituacaoTag({ situacao }: { situacao: SituacaoPreco }) {
  return (
    <span className={cn("inline-flex whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-semibold", ESTILO_SITUACAO[situacao])}>
      {situacao === "sem_politica" ? "Sem preço" : situacao === "ok" ? "Na política" : situacao === "acima" ? "Acima" : "Abaixo"}
    </span>
  );
}

type Ordem = { coluna: "dataEmissao" | "descricao" | "diferenca" | "impacto" | "qtdFaturada"; dir: "asc" | "desc" };

/**
 * Aba Histórico do Pescador: as vendas FATURADAS (consulta 1047) com o preço praticado × a política
 * gravada na nota no dia da venda. Paginada no SERVIDOR (15 dias úteis da ALFA passam de 20 mil
 * itens), e os KPIs vêm do servidor com a MESMA tolerância que classifica cada linha — então o que o
 * cartão conta é o que a lista mostra. Regras em `shared/pescadorHistorico.ts`.
 */
export default function HistoricoTab({ onAbrirProduto }: { onAbrirProduto: (produto: ProdutoSelecionado) => void }) {
  const { user } = useAuth();
  const podeEditar = hasPermission(user, MODULES.PESCADOR, ACTIONS.UPDATE);

  const [periodo, setPeriodo] = useState<IntervaloData>(SEM_PERIODO);
  const [buscaDigitada, setBusca] = useState("");
  const busca = useDebouncedValue(buscaDigitada.trim(), 300);
  const [recorte, setRecorte] = useState<Recorte>("fora");
  const [foco, setFoco] = useState<{ codInterno: string; descricao: string } | null>(null);
  const [ordem, setOrdem] = useState<Ordem>({ coluna: "dataEmissao", dir: "desc" });
  const [pagina, setPagina] = useState(1);

  const filtros = {
    de: periodo.de != null ? diaSP(periodo.de) : undefined,
    ate: periodo.ate != null ? diaSP(periodo.ate) : undefined,
    busca: busca || undefined,
    codInterno: foco?.codInterno,
    situacoes: SITUACOES_DO_RECORTE[recorte],
  };
  useEffect(() => setPagina(1), [periodo, busca, recorte, foco, ordem]);

  const q = trpc.pescador.getHistorico.useQuery(
    { ...filtros, page: pagina, pageSize: POR_PAGINA, sortBy: ordem.coluna, sortDir: ordem.dir },
    { placeholderData: (anterior) => anterior, refetchOnWindowFocus: false, staleTime: 60_000 },
  );
  const serie = trpc.pescador.getHistoricoSerie.useQuery(
    { codInterno: foco?.codInterno ?? "", de: filtros.de, ate: filtros.ate },
    { enabled: foco != null },
  );
  const exportar = trpc.pescador.exportHistorico.useMutation({ onError: (e) => toast.error(e.message) });

  const dados = q.data;
  const resumo = dados?.resumo;
  const tolerancia = dados?.tolerancia ?? 0.01;
  const janela = dados?.janela;

  /* Atalhos em dias úteis, ancorados no último dia CARREGADO (de manhã cedo, "hoje" ainda não tem nota). */
  const ancora = janela?.ate ?? hojeSP();
  const desde = (n: number) => () => ({ de: inicioDoDia(ultimosDiasUteis(ancora, n)[0]!), ate: fimDoDia(ancora) });
  const presets: PresetIntervalo[] = [
    { rotulo: "Último dia", intervalo: desde(1) },
    { rotulo: "Últimos 5 dias úteis", intervalo: desde(5) },
    { rotulo: `Toda a janela (${DIAS_UTEIS_JANELA} dias úteis)`, intervalo: () => SEM_PERIODO },
  ];

  const ordenar = (coluna: Ordem["coluna"]) =>
    setOrdem((o) => (o.coluna === coluna ? { coluna, dir: o.dir === "asc" ? "desc" : "asc" } : { coluna, dir: coluna === "descricao" ? "asc" : "desc" }));
  const cab = (rotulo: string, coluna: Ordem["coluna"], align: "left" | "right" = "left") => (
    <SortableHeader label={rotulo} active={ordem.coluna === coluna} direction={ordem.dir} onSort={() => ordenar(coluna)} align={align} />
  );
  const alternarRecorte = (r: Recorte) => setRecorte((atual) => (atual === r ? "fora" : r));

  async function baixar() {
    const r = await exportar.mutateAsync(filtros);
    baixarBase64(r.base64, r.filename);
  }

  const temFiltro = periodo.de != null || periodo.ate != null || buscaDigitada !== "" || foco != null || recorte !== "fora";

  if (q.error && !dados) {
    return <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{q.error.message}</div>;
  }

  /* Sem carga ainda: a 1ª carga do Histórico entra no próximo Atualizar ou agendamento. */
  if (dados && !janela?.de) {
    return (
      <Card className="border-slate-200">
        <CardContent className="flex flex-col items-center gap-2 p-10 text-center">
          <Receipt className="h-9 w-9 text-slate-300" />
          <p className="text-sm font-medium">O histórico ainda não foi carregado</p>
          <p className="max-w-md text-xs text-muted-foreground">
            A carga das notas faturadas roda com a dos Pedidos (07:45 e 15:15) e no botão Atualizar.
          </p>
        </CardContent>
      </Card>
    );
  }

  const fora = resumo ? resumo.situacoes.acima.itens + resumo.situacoes.abaixo.itens + resumo.situacoes.sem_politica.itens : 0;
  const pctNaPolitica = resumo && resumo.itens > 0 ? (resumo.situacoes.ok.itens / resumo.itens) * 100 : null;

  return (
    <>
      {/* Filtros ACIMA dos KPIs — padrão do projeto */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <IntervaloDataFilter
            valor={periodo}
            onChange={setPeriodo}
            label="Período"
            presets={presets}
            minDate={janela?.de ? dataDoCalendario(janela.de) : undefined}
            maxDate={janela?.ate ? dataDoCalendario(janela.ate) : undefined}
            rodape={
              janela?.de && janela.ate ? (
                <p className="text-[11px] text-muted-foreground">
                  Notas emitidas de {formatarDataBr(janela.de)} a {formatarDataBr(janela.ate)}.
                  {janela.atualizadoEm ? ` Carregadas em ${formatarDataHoraBr(janela.atualizadoEm)}.` : ""}
                </p>
              ) : undefined
            }
          />
          {temFiltro && (
            <button
              type="button"
              onClick={() => {
                setPeriodo(SEM_PERIODO);
                setBusca("");
                setFoco(null);
                setRecorte("fora");
              }}
              className="self-start text-xs font-medium text-slate-500 underline-offset-2 hover:underline sm:self-center"
            >
              limpar filtros
            </button>
          )}
        </div>
        <ToleranciaControle tolerancia={tolerancia} podeEditar={podeEditar} />
      </div>

      {/* KPIs: o primeiro dá o tamanho; os três de situação filtram a lista */}
      <KpiGrid cols={4}>
        <KpiCard
          title="Faturado"
          value={resumo ? brl(resumo.valor) : "—"}
          sublabel={
            resumo
              ? `${contar(resumo.itens, "item", "itens")} em ${contar(resumo.notas, "nota", "notas")}${pctNaPolitica != null ? ` · ${dec(pctNaPolitica, 1)}% na política` : ""}`
              : undefined
          }
          icon={<Receipt className="h-4 w-4" />}
          loading={q.isLoading}
          onClick={() => setRecorte((r) => (r === "todas" ? "fora" : "todas"))}
          active={recorte === "todas"}
          valueClassName="tabular-nums"
        />
        <KpiCard
          title="Acima da política"
          value={resumo ? intFmt(resumo.situacoes.acima.itens) : "—"}
          sublabel={
            resumo && resumo.situacoes.acima.itens > 0
              ? `${contar(resumo.situacoes.acima.produtos, "produto", "produtos")} · ${brl(resumo.situacoes.acima.impacto)} pagos a mais`
              : "nenhuma venda acima"
          }
          icon={<ArrowUpRight className="h-4 w-4" />}
          tone={resumo?.situacoes.acima.itens ? "danger" : "default"}
          loading={q.isLoading}
          onClick={() => alternarRecorte("acima")}
          active={recorte === "acima"}
          valueClassName="tabular-nums"
        />
        <KpiCard
          title="Abaixo da política"
          value={resumo ? intFmt(resumo.situacoes.abaixo.itens) : "—"}
          sublabel={
            resumo && resumo.situacoes.abaixo.itens > 0
              ? `${contar(resumo.situacoes.abaixo.produtos, "produto", "produtos")} · ${brl(Math.abs(resumo.situacoes.abaixo.impacto))} pagos a menos`
              : "nenhuma venda abaixo"
          }
          icon={<ArrowDownRight className="h-4 w-4" />}
          tone={resumo?.situacoes.abaixo.itens ? "warning" : "default"}
          loading={q.isLoading}
          onClick={() => alternarRecorte("abaixo")}
          active={recorte === "abaixo"}
          valueClassName="tabular-nums"
        />
        <KpiCard
          title="Política sem preço na venda"
          value={resumo ? intFmt(resumo.situacoes.sem_politica.itens) : "—"}
          sublabel={
            resumo && resumo.situacoes.sem_politica.itens > 0
              ? `${contar(resumo.situacoes.sem_politica.produtos, "produto", "produtos")} · ${brl(resumo.situacoes.sem_politica.impacto)} vendidos sem referência`
              : "toda venda tinha preço na política"
          }
          icon={<Ban className="h-4 w-4" />}
          tone={resumo?.situacoes.sem_politica.itens ? "warning" : "default"}
          tooltip="A política estava sem preço no dia da venda (cadastro), e a venda saiu sem referência — vale conferir o cadastro."
          loading={q.isLoading}
          onClick={() => alternarRecorte("sem_politica")}
          active={recorte === "sem_politica"}
          valueClassName="tabular-nums"
        />
      </KpiGrid>

      {/* Produto em foco: o gráfico de evolução */}
      {foco && (
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="px-4 pb-2 sm:px-6">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <CardTitle className="truncate text-base" title={foco.descricao}>
                  {foco.descricao}
                </CardTitle>
                <CardDescription className="text-xs">
                  Cód. {foco.codInterno} · preço praticado (média do dia, pela quantidade) × política gravada na nota
                </CardDescription>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => onAbrirProduto({ codInterno: foco.codInterno })}>
                  <ExternalLink className="h-3.5 w-3.5" /> Ficha do produto
                </Button>
                <Button type="button" variant="ghost" size="sm" className="h-8 gap-1 text-xs" onClick={() => setFoco(null)}>
                  <X className="h-3.5 w-3.5" /> Todos os produtos
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            {serie.isLoading ? <Skeleton className="h-[220px] w-full" /> : <GraficoPreco serie={serie.data ?? []} />}
          </CardContent>
        </Card>
      )}

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="space-y-3 px-4 pb-2 sm:px-6">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-0.5">
              <CardTitle className="text-base text-slate-900">{ROTULO_RECORTE[recorte]}</CardTitle>
              <CardDescription className="text-xs">
                {q.isLoading
                  ? "Carregando…"
                  : `${contar(dados?.total ?? 0, "venda", "vendas")}${recorte === "fora" && resumo ? ` de ${intFmt(resumo.itens)} faturadas` : ""} · clique no produto para ver a evolução do preço`}
              </CardDescription>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={buscaDigitada}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Produto, código, EAN, lote, nota ou pedido…"
                  className="h-8 pl-8 pr-7 text-xs"
                />
                {buscaDigitada && (
                  <button type="button" onClick={() => setBusca("")} aria-label="Limpar busca" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={baixar} disabled={exportar.isPending || !dados?.total}>
                {exportar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Exportar
              </Button>
            </div>
          </div>
          {/* Recorte da lista: "Fora da política" é o padrão; os KPIs também trocam este recorte. */}
          <div className="flex flex-wrap gap-1.5">
            {(["fora", "acima", "abaixo", "sem_politica", "ok", "todas"] as Recorte[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRecorte(r)}
                aria-pressed={recorte === r}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition",
                  recorte === r ? "border-slate-700 bg-slate-700 text-white" : "border-border bg-card hover:bg-accent/50",
                )}
              >
                {ROTULO_RECORTE[r]}
                {resumo && (
                  <span className={cn("rounded-full px-1.5 text-[10px] font-bold tabular-nums", recorte === r ? "bg-white/20" : "bg-muted text-muted-foreground")}>
                    {intFmt(
                      r === "todas" ? resumo.itens : r === "fora" ? fora : resumo.situacoes[r].itens,
                    )}
                  </span>
                )}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-0">
          {q.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : !dados?.rows.length ? (
            <p className="rounded-xl border border-dashed py-10 text-center text-sm text-muted-foreground">
              {recorte === "fora"
                ? `Nenhuma venda fora da política${resumo ? ` — ${contar(resumo.itens, "venda conferida", "vendas conferidas")}` : ""}.`
                : "Nenhuma venda com esses filtros."}
            </p>
          ) : (
            <>
              <div className={cn(DATA_TABLE_SHELL, "max-h-[65vh]")}>
                <table className={DATA_TABLE_EL}>
                  <thead className="sticky top-0 z-30">
                    <tr className={DATA_TABLE_HEAD_ROW}>
                      <Th>{cab("Emissão", "dataEmissao")}</Th>
                      <Th>Nota</Th>
                      <Th className="min-w-[240px]">{cab("Produto", "descricao")}</Th>
                      <Th>Lote</Th>
                      <Th right>{cab("Qtd", "qtdFaturada", "right")}</Th>
                      <Th right>Bruto</Th>
                      <Th right>Desc.</Th>
                      <Th right>Praticado</Th>
                      <Th right>Política</Th>
                      <Th right>{cab("Dif./un.", "diferenca", "right")}</Th>
                      <Th right>{cab("Impacto", "impacto", "right")}</Th>
                      <Th>Situação</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {dados.rows.map((r, i) => {
                      const sit = situacaoPreco(r.precoLiquido, r.precoPoliticaVenda, tolerancia);
                      const dif = diferencaUnitaria(r.precoLiquido, r.precoPoliticaVenda);
                      const mudouDepois =
                        r.precoPoliticaHoje != null && r.precoPoliticaVenda != null && Math.abs(r.precoPoliticaHoje - r.precoPoliticaVenda) >= 0.01;
                      return (
                        <tr key={r.id} className={i % 2 ? "bg-slate-50/70" : "bg-white"}>
                          <Td>{formatarDataBr(String(r.dataEmissao).slice(0, 10))}</Td>
                          <Td>
                            <span className="tabular-nums">{r.numeroNota}</span>
                            {r.pedidoVenda && <span className="block text-[10px] text-muted-foreground">ped. {r.pedidoVenda}</span>}
                          </Td>
                          <Td className="max-w-[320px]">
                            <button
                              type="button"
                              onClick={() => setFoco({ codInterno: r.codInterno, descricao: r.descricao ?? r.codInterno })}
                              className="group flex max-w-full items-center gap-1 text-left"
                              title="Ver a evolução do preço deste produto"
                            >
                              <span className="truncate font-medium text-slate-900 group-hover:underline">{r.descricao ?? "—"}</span>
                              <IconeGrafico className="h-3 w-3 shrink-0 text-teal-600 opacity-0 group-hover:opacity-100" />
                            </button>
                            <span className="block text-[10px] text-muted-foreground">
                              {r.codInterno}
                              {r.ean ? ` · ${r.ean}` : ""}
                            </span>
                          </Td>
                          <Td>
                            {r.codLote ?? "—"}
                            <span className="block text-[10px] text-muted-foreground">
                              {r.loteVencimento ? `venc. ${formatarDataBr(String(r.loteVencimento).slice(0, 10))}` : "sem estoque hoje"}
                            </span>
                          </Td>
                          <Td right>{intFmt(r.qtdFaturada)}</Td>
                          <Td right>{brl(r.precoBruto)}</Td>
                          <Td right>{r.descontoPerc ? `${dec(r.descontoPerc)}%` : "—"}</Td>
                          <Td right className="font-semibold text-slate-900">{brl(r.precoLiquido)}</Td>
                          <Td right>
                            {r.precoPoliticaVenda ? brl(r.precoPoliticaVenda) : "sem preço"}
                            {mudouDepois && (
                              <span className="block text-[10px] text-muted-foreground" title="A política mudou depois desta venda">
                                hoje {brl(r.precoPoliticaHoje)}
                              </span>
                            )}
                          </Td>
                          <Td right className={cn(dif != null && sit === "acima" && "text-rose-700", dif != null && sit === "abaixo" && "text-amber-700")}>
                            {dif == null ? "—" : `${dif > 0 ? "+" : ""}${brl(dif)}`}
                          </Td>
                          <Td right className={cn(sit === "acima" && "text-rose-700", sit === "abaixo" && "text-amber-700")}>
                            {dif == null || sit === "ok" ? "—" : `${dif > 0 ? "+" : ""}${brl(dif * (r.qtdFaturada ?? 0))}`}
                          </Td>
                          <Td>
                            <SituacaoTag situacao={sit} />
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <DataTablePagination page={pagina} pageSize={POR_PAGINA} total={dados.total} onPageChange={setPagina} itemLabel="vendas" />
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function Th({ children, right, className }: { children: ReactNode; right?: boolean; className?: string }) {
  return (
    <th className={cn("whitespace-nowrap border-b border-slate-700 px-3 py-2 font-semibold", right ? "text-right" : "text-left", className)}>
      {children}
    </th>
  );
}

function Td({ children, right, className }: { children: ReactNode; right?: boolean; className?: string }) {
  return (
    <td className={cn("whitespace-nowrap border-b border-slate-100 px-3 py-1.5 align-top tabular-nums", right && "text-right", className)}>
      {children}
    </td>
  );
}
