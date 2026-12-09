import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { formatarDataBrCurta } from "@shared/datas";
import type { PontoSerie } from "@shared/pescadorHistorico";
import { brl } from "../formatos";

const config = {
  praticado: { label: "Praticado", color: "#0f766e" },
  politica: { label: "Política na venda", color: "#94a3b8" },
} satisfies ChartConfig;

/**
 * Evolução do preço de UM produto, um ponto por dia de emissão: praticado (média ponderada pela
 * quantidade) × política gravada na nota. Com duas linhas coladas, está tudo certo; onde elas se
 * separam é o dia a olhar.
 */
export default function GraficoPreco({ serie }: { serie: PontoSerie[] }) {
  if (serie.length === 0) {
    return <p className="py-8 text-center text-xs text-muted-foreground">Sem vendas deste produto no período.</p>;
  }
  const dados = serie.map((p) => ({ ...p, rotulo: formatarDataBrCurta(p.dia) }));
  return (
    <ChartContainer config={config} className="h-[220px] w-full">
      <LineChart data={dados} margin={{ left: 4, right: 12, top: 8, bottom: 4 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="rotulo" tickLine={false} axisLine={false} fontSize={10} minTickGap={12} interval="preserveStartEnd" />
        <YAxis
          tickLine={false}
          axisLine={false}
          fontSize={10}
          width={64}
          domain={["auto", "auto"]}
          tickFormatter={(v: number) => brl(v)}
        />
        <ChartTooltip content={<ChartTooltipContent formatter={(v, nome) => `${config[nome as keyof typeof config]?.label ?? nome}: ${brl(Number(v))}`} />} />
        <Line dataKey="politica" type="stepAfter" stroke="var(--color-politica)" strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls />
        <Line dataKey="praticado" type="linear" stroke="var(--color-praticado)" strokeWidth={2} dot={{ r: 3 }} />
      </LineChart>
    </ChartContainer>
  );
}
