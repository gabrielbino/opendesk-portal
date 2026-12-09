import { useEffect, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";
import { ArrowDownRight, KeyRound, Megaphone, Percent, ScanLine, UserPlus } from "lucide-react";

import IntervaloDataFilter from "@/components/IntervaloDataFilter";
import KpiGrid from "@/components/KpiGrid";
import ToggleChip from "@/components/ToggleChip";
import KpiCard from "@/components/templates/KpiCard";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { rotuloDaOrigem, TELAS_CLIENTE } from "@shared/portalCliente";
import { funilDaCampanha, participacao, type ContagemCampanha } from "@shared/portalClienteCampanha";
import { intervaloDoPeriodo, type IntervaloData } from "@shared/suporteFiltros";
import { variacaoPct } from "@shared/suporteIndicadores";

const inteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const porcento = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 });

/** Endereço público do portal — só para mostrar o link da campanha no estado vazio. */
const ENDERECO_CLIENTE = "cliente.opendesk.example";

const configDiario = {
  leituras: { label: "Leram o QR", theme: { light: "#7dd3fc", dark: "#0369a1" } },
  contas: { label: "Criaram conta", theme: { light: "#059669", dark: "#34d399" } },
} satisfies ChartConfig;

/** Cor da barra de cada etapa do funil: um tom só, escurecendo até a conta criada. */
const COR_ETAPA: Record<keyof ContagemCampanha, string> = {
  leituras: "bg-sky-300 dark:bg-sky-800",
  pedidos: "bg-sky-500 dark:bg-sky-600",
  contas: "bg-sky-700 dark:bg-sky-400",
};

/** "2026-11-19" → "19/11", rótulo curto do eixo do gráfico. */
function rotuloDia(dia: string): string {
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
}

/** Variação em pontos percentuais entre duas taxas (0–1). `null` sem as duas. */
function variacaoPp(atual: number | null, anterior: number | null): number | null {
  return atual == null || anterior == null ? null : (atual - anterior) * 100;
}

/**
 * Administração → Contas de clientes → **Campanhas** (nov/2026): o medidor das campanhas de
 * divulgação do Portal do Cliente (`?o=` no link — o QR do folheto da nota fiscal é `nf`).
 *
 * Responde três perguntas, nesta ordem na tela:
 * 1. **A campanha está sendo lida?** — "Leram o QR" e o gráfico dia a dia.
 * 2. **Onde o cliente para?** — o funil leu → pediu o código → criou a conta. As duas quedas pedem
 *    ações diferentes: a primeira é a tela ou a mensagem; a segunda é o e-mail, o mesmo caso que
 *    chega ao SAC como "não recebi o código".
 * 3. **Vale o esforço?** — quanto das contas novas do período veio da campanha.
 *
 * Regras e definições em `shared/portalClienteCampanha.ts`; contexto em docs/divulgacao-folheto-nf.md.
 */
export default function PainelCampanhas() {
  const [origem, setOrigem] = useState<string | null>(null);
  const [intervalo, setIntervalo] = useState<IntervaloData>(() => intervaloDoPeriodo("30d", Date.now()));

  const campanhas = trpc.contasCliente.campanhas.useQuery();
  const lista = campanhas.data ?? [];

  /* Abre na campanha com mais movimento (a lista já vem nessa ordem). */
  useEffect(() => {
    if (origem == null && lista.length > 0) setOrigem(lista[0].origem);
  }, [origem, lista]);

  const resumo = trpc.contasCliente.campanha.useQuery(
    { origem: origem ?? "", intervalo },
    { enabled: origem != null, placeholderData: (anterior) => anterior },
  );

  if (campanhas.isLoading || (origem != null && resumo.isLoading)) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-full max-w-md" />
        <KpiGrid cols={4}>
          {Array.from({ length: 4 }, (_, i) => (
            <KpiCard key={i} title="" value="" loading />
          ))}
        </KpiGrid>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (lista.length === 0 || origem == null) {
    return (
      <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        Nenhuma campanha de divulgação ainda.
      </div>
    );
  }

  const dados = resumo.data;
  const atual = dados?.atual ?? { leituras: 0, pedidos: 0, contas: 0, contasNoPeriodo: 0 };
  const anterior = dados?.anterior ?? null;
  const funil = funilDaCampanha(atual);
  const convAnterior = anterior ? funilDaCampanha(anterior).conversao : null;
  const peso = participacao(atual.contas, atual.contasNoPeriodo);
  const semMovimento = atual.leituras === 0 && atual.pedidos === 0 && atual.contas === 0;
  const nome = rotuloDaOrigem(origem);
  /* No "todo o histórico" não há período anterior: o delta some em vez de virar "sem base". */
  const delta = (a: number, b: number | undefined) => (anterior ? variacaoPct(a, b ?? 0) : undefined);

  return (
    <div className={cn("space-y-4 transition-opacity", resumo.isFetching && "opacity-70")}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {lista.map((c) => (
            <ToggleChip key={c.origem} active={c.origem === origem} onClick={() => setOrigem(c.origem)}>
              {rotuloDaOrigem(c.origem)}
            </ToggleChip>
          ))}
        </div>
        <IntervaloDataFilter valor={intervalo} onChange={setIntervalo} align="end" />
      </div>

      {semMovimento ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center">
          <Megaphone className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="font-medium">Nenhuma leitura de “{nome}” neste período</p>
          <p className="mt-1 text-sm text-muted-foreground">
            O link da campanha é{" "}
            <span className="font-mono text-foreground">
              {ENDERECO_CLIENTE}
              {TELAS_CLIENTE.primeiroAcesso}?o={origem}
            </span>
            . A primeira leitura aparece aqui na hora.
          </p>
        </div>
      ) : (
        <>
          <KpiGrid cols={4}>
            <KpiCard
              title="Leram o QR"
              icon={<ScanLine />}
              iconColor="text-sky-600"
              value={inteiro.format(atual.leituras)}
              tooltip="Aparelhos que abriram o portal pelo QR ou link da campanha. Quem abre de novo no mesmo aparelho conta uma vez."
              delta={delta(atual.leituras, anterior?.leituras)}
              deltaLabel="vs. período anterior"
            />
            <KpiCard
              title="Pediram o código"
              icon={<KeyRound />}
              iconColor="text-sky-600"
              value={inteiro.format(atual.pedidos)}
              tooltip="Dos aparelhos da campanha, quantos preencheram CNPJ e e-mail e pediram o código do primeiro acesso."
              sublabel={atual.leituras > 0 ? `${porcento.format(atual.pedidos / atual.leituras)} de quem leu` : undefined}
            />
            <KpiCard
              title="Criaram conta"
              icon={<UserPlus />}
              iconColor="text-emerald-600"
              value={inteiro.format(atual.contas)}
              valueClassName="text-emerald-700 dark:text-emerald-400"
              tooltip="Contas criadas no período que vieram desta campanha."
              delta={delta(atual.contas, anterior?.contas)}
              deltaLabel="vs. período anterior"
            />
            <KpiCard
              title="Conversão do QR"
              icon={<Percent />}
              iconColor="text-violet-600"
              value={funil.conversao == null ? "—" : porcento.format(funil.conversao)}
              tooltip="Contas criadas ÷ leituras do QR no período."
              sublabel={
                funil.conversao == null
                  ? undefined
                  : `de cada 10 que leem, ${inteiro.format(Math.round(funil.conversao * 10))} criam conta`
              }
              delta={anterior ? variacaoPp(funil.conversao, convAnterior) : undefined}
              deltaUnidade="p.p."
              deltaLabel="vs. período anterior"
            />
          </KpiGrid>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Onde o cliente para</CardTitle>
                <CardDescription>Do QR até a conta criada, no período.</CardDescription>
              </CardHeader>
              <CardContent>
                <ol className="space-y-1">
                  {funil.etapas.map((etapa, i) => (
                    <li key={etapa.chave}>
                      <div className="grid grid-cols-[7.5rem_minmax(0,1fr)_3.5rem] items-center gap-3 text-sm">
                        <span className="truncate">{etapa.rotulo}</span>
                        <div className="h-6 rounded-md bg-muted">
                          <div
                            className={cn("h-full rounded-md transition-[width] duration-500", COR_ETAPA[etapa.chave])}
                            style={{ width: `${Math.max(etapa.fracao * 100, etapa.qtd > 0 ? 2 : 0)}%` }}
                          />
                        </div>
                        <span className="text-right font-semibold tabular-nums">{inteiro.format(etapa.qtd)}</span>
                      </div>
                      {i < funil.quedas.length && (
                        <p className="flex items-center gap-1 py-1.5 pl-0 text-xs text-muted-foreground sm:pl-[8.25rem]">
                          <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
                          {i === 0
                            ? `${inteiro.format(funil.quedas[0])} leram e não pediram o código`
                            : `${inteiro.format(funil.quedas[1])} pediram o código e não terminaram`}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
                {funil.quedas[1] > 0 && (
                  <p className="mt-3 rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                    Quem pede o código e não termina costuma ser o e-mail: código no spam ou cadastro
                    desatualizado. É o mesmo caso que chega ao SAC como “não recebi o código”.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Quanto a campanha pesa nas contas novas</CardTitle>
                <CardDescription>Contas criadas no período, por origem.</CardDescription>
              </CardHeader>
              <CardContent>
                {peso == null ? (
                  <p className="text-sm text-muted-foreground">Nenhuma conta criada no período.</p>
                ) : (
                  <>
                    <p className="text-5xl font-semibold tracking-tight tabular-nums">{porcento.format(peso)}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      das {contar(atual.contasNoPeriodo, "conta criada", "contas criadas")} no período vieram de “{nome}”
                    </p>
                    <div className="mt-4 flex h-3 gap-0.5 overflow-hidden rounded-md bg-muted">
                      <div
                        className="bg-emerald-600 transition-[width] duration-500 dark:bg-emerald-400"
                        style={{ width: `${peso * 100}%` }}
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600 dark:bg-emerald-400" />
                        {nome} {inteiro.format(atual.contas)}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm bg-muted-foreground/40" />
                        Outros caminhos {inteiro.format(atual.contasNoPeriodo - atual.contas)}
                      </span>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Dia a dia</CardTitle>
              <CardDescription>Leituras do QR (barras) e contas criadas (linha).</CardDescription>
            </CardHeader>
            <CardContent>
              <ChartContainer config={configDiario} className="h-[240px] w-full">
                <ComposedChart data={dados?.serie ?? []} margin={{ left: 4, right: 4, top: 4, bottom: 4 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis
                    dataKey="dia"
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    tickFormatter={rotuloDia}
                    interval="preserveStartEnd"
                    minTickGap={12}
                  />
                  <YAxis tickLine={false} axisLine={false} fontSize={11} width={32} allowDecimals={false} />
                  <ChartTooltip
                    content={<ChartTooltipContent labelFormatter={(_, p) => rotuloDia(String(p?.[0]?.payload?.dia ?? ""))} />}
                  />
                  <Bar dataKey="leituras" fill="var(--color-leituras)" radius={[4, 4, 0, 0]} maxBarSize={24} />
                  <Line
                    dataKey="contas"
                    type="monotone"
                    stroke="var(--color-contas)"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </ComposedChart>
              </ChartContainer>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
