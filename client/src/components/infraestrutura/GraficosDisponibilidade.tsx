import type { ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import { dataHoraCurta, duracaoCurta } from "@shared/infraestrutura";
import {
  formatarDisponibilidade,
  type EstatisticaItem,
  type Incidente,
  type PontoDia,
} from "@shared/infraestruturaHistorico";

/** Meta visual: abaixo disto o dia (ou o item) já merece explicação. */
const META_PC = 99;
const MAX_ITENS = 12;

const configDia = {
  disponibilidade: { label: "Disponibilidade", color: "#0284c7" },
} satisfies ChartConfig;

/**
 * Aparência do telão: fonte dos eixos em px, moldura da seção e classes do título/legenda/eixos. Os
 * gráficos são os mesmos da modal — só muda a roupa.
 */
export type AparenciaTV = {
  fonte: number;
  secao: string;
  titulo: string;
  legenda: string;
  /** Classes no ChartContainer (cor do texto dos eixos no tema escuro). */
  grafico: string;
};

const SECAO_MODAL = "rounded-xl border p-3";

const configFalha = {
  minutos: { label: "Duração", color: "#e11d48" },
  estado: { label: "Situação", color: "#e11d48" },
} satisfies ChartConfig;

const configItem = {
  minutos: { label: "Tempo fora", color: "#e11d48" },
} satisfies ChartConfig;

/**
 * Gráfico da modal de Estatísticas — UM por vez, ocupando a altura que sobra (sem rolagem):
 * - `linha` (padrão): disponibilidade por dia em ÁREA, com o eixo começando um pouco abaixo do pior
 *   dia — as quedas ficam visíveis sem o exagero de uma coluna com eixo cortado. O `seletor` (item)
 *   mora no cabeçalho dele;
 * - `falhas`: uma barra por falha (ordem de horário, altura = duração); com uma falha escolhida, a
 *   LINHA DO TEMPO dela (no ar → queda → fora → volta), em degrau;
 * - `barras` (ao clicar no card de Falhas): tempo fora por item a partir do zero, do pior ao melhor.
 */
export default function GraficosDisponibilidade({
  modo,
  serie,
  porItem,
  legenda,
  seletor,
  falhas = [],
  falhaSel = null,
  agora = Date.now(),
  tv,
}: {
  modo: "linha" | "falhas" | "barras";
  serie: PontoDia[];
  porItem: EstatisticaItem[];
  /** Falhas do período (modo `falhas`) e a escolhida (`null` = todas). */
  falhas?: Incidente[];
  falhaSel?: Incidente | null;
  /** Fim das falhas em aberto e da janela. */
  agora?: number;
  /** Modo TV (ver `AparenciaTV`); ausente = modal. */
  tv?: AparenciaTV;
  /** Subtítulo da linha ("média dos itens" ou o item escolhido). */
  legenda: string;
  seletor?: ReactNode;
}) {
  const fonte = tv?.fonte ?? 10;
  const pior = serie.length ? Math.min(...serie.map((p) => p.disponibilidade)) : 100;
  /* Eixo: do pior dia (menos uma folga) até 100, nunca acima de 99 para a meta aparecer. */
  const minimo = Math.max(0, Math.min(META_PC - 0.5, Math.floor((pior - 0.5) * 2) / 2));
  const itens = porItem
    .filter((i) => i.foraMs > 0)
    .sort((a, b) => b.foraMs - a.foraMs)
    .slice(0, MAX_ITENS)
    .map((i) => ({ nome: i.nome, minutos: Math.round(i.foraMs / 60_000), item: i }));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {modo === "linha" && (
        <section
          className={cn("flex min-h-[280px] flex-1 flex-col lg:min-h-0", tv?.secao ?? SECAO_MODAL)}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className={cn("text-sm font-semibold", tv?.titulo)}>Disponibilidade por dia</h3>
              <p className={cn("truncate text-[11px] text-muted-foreground", tv?.legenda)}>
                {legenda} · linha tracejada = meta de {META_PC}%
              </p>
            </div>
            {seletor}
          </div>
          {serie.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Ainda não há dias registrados no período.
            </p>
          ) : (
            <ChartContainer
              config={configDia}
              className={cn("aspect-auto min-h-0 w-full flex-1", tv?.grafico)}
            >
              <AreaChart data={serie} margin={{ left: 4, right: 8, top: 8, bottom: 4 }}>
                <defs>
                  <linearGradient id="dispArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-disponibilidade)" stopOpacity={0.35} />
                    <stop
                      offset="100%"
                      stopColor="var(--color-disponibilidade)"
                      stopOpacity={0.03}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="rotulo"
                  tickLine={false}
                  axisLine={false}
                  fontSize={fonte}
                  minTickGap={12}
                  interval="preserveStartEnd"
                />
                <YAxis
                  domain={[minimo, 100]}
                  tickLine={false}
                  axisLine={false}
                  fontSize={fonte}
                  width={52}
                  tickFormatter={(v: number) => `${v.toLocaleString("pt-BR")}%`}
                />
                <ReferenceLine y={META_PC} stroke="#f59e0b" strokeDasharray="4 4" />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      formatter={(_v, _n, p) => {
                        const d = p.payload as PontoDia;
                        return (
                          <div className="space-y-0.5">
                            <p className="font-semibold">
                              {formatarDisponibilidade(d.disponibilidade)}
                            </p>
                            <p className="text-muted-foreground">
                              {d.falhas
                                ? `${d.falhas} falha${d.falhas === 1 ? "" : "s"}`
                                : "sem falha nova"}
                              {d.foraMs ? ` · ${duracaoCurta(d.foraMs)} fora` : ""}
                            </p>
                          </div>
                        );
                      }}
                    />
                  }
                />
                <Area
                  type="monotone"
                  dataKey="disponibilidade"
                  stroke="var(--color-disponibilidade)"
                  strokeWidth={2}
                  fill="url(#dispArea)"
                  dot={serie.length <= 31 ? { r: 3 } : false}
                />
              </AreaChart>
            </ChartContainer>
          )}
        </section>
      )}

      {modo === "falhas" && (
        <section
          className={cn("flex min-h-[280px] flex-1 flex-col lg:min-h-0", tv?.secao ?? SECAO_MODAL)}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className={cn("truncate text-sm font-semibold", tv?.titulo)}>
                {falhaSel ? falhaSel.nome : "Falhas no período"}
              </h3>
              <p className={cn("truncate text-[11px] text-muted-foreground", tv?.legenda)}>
                {falhaSel
                  ? `${falhaSel.texto} · ${dataHoraCurta(falhaSel.inicioEm)} → ${
                      falhaSel.fimEm != null ? dataHoraCurta(falhaSel.fimEm) : "em aberto"
                    } · ${duracaoCurta((falhaSel.fimEm ?? agora) - falhaSel.inicioEm)} fora`
                  : "uma barra por falha, na ordem do horário · altura = duração"}
              </p>
            </div>
            {seletor}
          </div>
          {falhaSel ? (
            <LinhaDoTempo falha={falhaSel} agora={agora} tv={tv} />
          ) : falhas.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Nenhuma falha no período.
            </p>
          ) : (
            <ChartContainer
              config={configFalha}
              className={cn("aspect-auto min-h-0 w-full flex-1", tv?.grafico)}
            >
              <BarChart
                data={[...falhas]
                  .sort((a, b) => a.inicioEm - b.inicioEm)
                  .map((f) => ({
                    rotulo: dataHoraCurta(f.inicioEm),
                    minutos: Math.max(1, Math.round(((f.fimEm ?? agora) - f.inicioEm) / 60_000)),
                    falha: f,
                  }))}
                margin={{ left: 4, right: 8, top: 8, bottom: 4 }}
              >
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="rotulo"
                  tickLine={false}
                  axisLine={false}
                  fontSize={fonte}
                  minTickGap={12}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  fontSize={fonte}
                  width={56}
                  tickFormatter={(m: number) => duracaoCurta(m * 60_000)}
                />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      formatter={(_v, _n, p) => {
                        const f = (p.payload as { falha: Incidente }).falha;
                        return (
                          <div className="space-y-0.5">
                            <p className="font-semibold">{f.nome}</p>
                            <p className="text-muted-foreground">
                              {f.texto} · {duracaoCurta((f.fimEm ?? agora) - f.inicioEm)}
                              {f.fimEm == null ? " (em aberto)" : ""}
                            </p>
                          </div>
                        );
                      }}
                    />
                  }
                />
                <Bar dataKey="minutos" fill="var(--color-minutos)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ChartContainer>
          )}
        </section>
      )}

      {modo === "barras" && (
        <section
          className={cn("flex min-h-[280px] flex-1 flex-col lg:min-h-0", tv?.secao ?? SECAO_MODAL)}
        >
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className={cn("text-sm font-semibold", tv?.titulo)}>Tempo fora por item</h3>
            <span className={cn("text-[11px] text-muted-foreground", tv?.legenda)}>
              só quem falhou no período
              {itens.length === MAX_ITENS ? ` · os ${MAX_ITENS} piores` : ""}
            </span>
          </div>
          {itens.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Nenhum item ficou fora no período.
            </p>
          ) : (
            <ChartContainer
              config={configItem}
              className={cn("aspect-auto min-h-0 w-full flex-1", tv?.grafico)}
            >
              <BarChart
                data={itens}
                layout="vertical"
                margin={{ left: 4, right: 16, top: 4, bottom: 4 }}
              >
                <CartesianGrid horizontal={false} />
                <XAxis
                  type="number"
                  tickLine={false}
                  axisLine={false}
                  fontSize={fonte}
                  tickFormatter={(m: number) => duracaoCurta(m * 60_000)}
                />
                <YAxis
                  type="category"
                  dataKey="nome"
                  tickLine={false}
                  axisLine={false}
                  fontSize={fonte}
                  width={tv ? 280 : 170}
                  tickFormatter={(n: string) => (n.length > 24 ? `${n.slice(0, 23)}…` : n)}
                />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      formatter={(_v, _n, p) => {
                        const i = (p.payload as { item: EstatisticaItem }).item;
                        return (
                          <div className="space-y-0.5">
                            <p className="font-semibold">{i.nome}</p>
                            <p className="text-muted-foreground">
                              {duracaoCurta(i.foraMs)} fora · {i.falhas} falha
                              {i.falhas === 1 ? "" : "s"} ·{" "}
                              {formatarDisponibilidade(i.disponibilidade)}
                            </p>
                          </div>
                        );
                      }}
                    />
                  }
                />
                <Bar dataKey="minutos" fill="var(--color-minutos)" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ChartContainer>
          )}
        </section>
      )}
    </div>
  );
}

/**
 * Linha do tempo de UMA falha, em degrau: no ar (100) → fora (0) do início ao fim → no ar de novo, com
 * uma folga antes e depois (metade da duração, no mínimo 15 min) para a queda ter contexto.
 */
function LinhaDoTempo({ falha, agora, tv }: { falha: Incidente; agora: number; tv?: AparenciaTV }) {
  const fonte = tv?.fonte ?? 10;
  const fim = falha.fimEm ?? agora;
  const folga = Math.max(15 * 60_000, (fim - falha.inicioEm) / 2);
  const de = falha.inicioEm - folga;
  const ate = falha.fimEm != null ? fim + folga : fim;
  const pontos = [
    { t: de, estado: 100 },
    { t: falha.inicioEm, estado: 0 },
    ...(falha.fimEm != null
      ? [
          { t: fim, estado: 100 },
          { t: ate, estado: 100 },
        ]
      : [{ t: ate, estado: 0 }]),
  ];
  return (
    <ChartContainer
      config={configFalha}
      className={cn("aspect-auto min-h-0 w-full flex-1", tv?.grafico)}
    >
      <AreaChart data={pontos} margin={{ left: 4, right: 12, top: 8, bottom: 4 }}>
        <defs>
          <linearGradient id="falhaArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0284c7" stopOpacity={0.3} />
            <stop offset="100%" stopColor="#0284c7" stopOpacity={0.03} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="t"
          type="number"
          scale="time"
          domain={[de, ate]}
          tickLine={false}
          axisLine={false}
          fontSize={fonte}
          tickCount={6}
          tickFormatter={(t: number) => dataHoraCurta(t).slice(6)}
        />
        <YAxis
          domain={[0, 100]}
          ticks={[0, 100]}
          tickLine={false}
          axisLine={false}
          fontSize={fonte}
          width={52}
          tickFormatter={(v: number) => (v === 100 ? "No ar" : "Fora")}
        />
        <ReferenceLine x={falha.inicioEm} stroke="#e11d48" strokeDasharray="4 4" />
        {falha.fimEm != null && <ReferenceLine x={fim} stroke="#16a34a" strokeDasharray="4 4" />}
        <ChartTooltip
          content={
            <ChartTooltipContent
              formatter={(_v, _n, p) => {
                const d = p.payload as { t: number; estado: number };
                return (
                  <span>
                    {dataHoraCurta(d.t)} · {d.estado === 100 ? "no ar" : "fora"}
                  </span>
                );
              }}
            />
          }
        />
        <Area
          type="stepAfter"
          dataKey="estado"
          stroke="#0284c7"
          strokeWidth={2}
          fill="url(#falhaArea)"
          dot={false}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}
