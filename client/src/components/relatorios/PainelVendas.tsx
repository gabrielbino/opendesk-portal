import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  Boxes,
  CalendarOff,
  DollarSign,
  Gift,
  Layers,
  Receipt,
  RotateCcw,
  Users,
} from "lucide-react";

import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import TopBarras, { VazioRelatorio } from "./TopBarras";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { DATA_TABLE_SHELL } from "@/components/dataTable";
import { contar } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { diaSP, formatarDataBr } from "@shared/datas";
import {
  coberturaDaSerie,
  rotuloDia,
  semMovimento,
  type RelatorioVendas,
} from "@shared/relatoriosVendas";

const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 2,
});
const brlCurto = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
});
const inteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

/** Percentual de `parte` sobre `todo`, para os sublabels. `null` quando não há base. */
function pct(parte: number, todo: number): string | null {
  if (todo <= 0) return null;
  return `${((parte / todo) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

/**
 * Sublabel dos cartões de devolução e bonificação: **peso no faturamento + quantidade**.
 *
 * O cartão passou a mostrar **R$** (decisão do negócio, set/2026) porque "100 unidades devolvidas"
 * não diz se o prejuízo foi de R$ 200 ou de R$ 20 mil. A quantidade não some por isso — ela desce
 * para cá, onde continua informando a operação sem disputar o olhar com o dinheiro.
 *
 * ⚠️ A base do percentual é a venda **BRUTA**, não a líquida. Com a líquida a conta se contradiz:
 * num dia em que a devolução supera a venda o líquido é negativo, e a proporção sairia negativa —
 * medido em produção (21/09/2026: líquido de −R$ 113,75). Contra o bruto ela continua respondendo a
 * pergunta certa: quanto do que saiu voltou.
 */
function proporcao(valor: number, bruto: number, unidades: number): string {
  const qtd = `${inteiro.format(unidades)} un.`;
  const p = pct(valor, bruto);
  /* Sem venda no período não há base de comparação — dizer "0% do vendido" ali afirmaria uma
     proporção que não existe. Fica só a quantidade, que é verdadeira em qualquer caso. */
  return p ? `${p} do faturamento · ${qtd}` : qtd;
}

export interface PainelVendasProps {
  relatorio: RelatorioVendas;
  /** O período que o operador pediu — para dizer até onde o movimento de fato chegou. */
  periodo: { de: number; ate: number };
}

export default function PainelVendas({ relatorio, periodo }: PainelVendasProps) {
  const { kpis } = relatorio;
  const cobertura = coberturaDaSerie(relatorio.serieDiaria, periodo);

  /**
   * **Sem lançamento nenhum** — não é erro, e a tela precisa dizer isso com todas as letras.
   *
   * Antes, o período vazio pintava a grade inteira: 7 KPIs em R$ 0,00, três gráficos com "Sem dados"
   * e a tabela vazia. Tudo tecnicamente correto e, junto, **parecendo defeito** — o operador via uma
   * tela cheia de zeros e não sabia se o relatório falhou ou se o dia não teve faturamento. Um
   * quadro só, dizendo a frase, responde a pergunta que a parede de zeros deixava no ar.
   */
  if (semMovimento(relatorio)) {
    return <SemMovimento periodo={periodo} />;
  }

  return (
    <div className="space-y-4">
      {/* Quando o movimento cobre menos que o pedido, a tela DIZ até onde foi. Sem isto, o gráfico
          simplesmente termina antes do fim escolhido e a falta vira suspeita de erro. */}
      {cobertura.parcial && cobertura.primeiro && cobertura.ultimo && (
        <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <CalendarOff className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>
            Movimento de <strong className="text-foreground">{rotuloDia(cobertura.primeiro)}</strong>{" "}
            a <strong className="text-foreground">{rotuloDia(cobertura.ultimo)}</strong> — no
            período pedido ({formatarDataBr(periodo.de)} a {formatarDataBr(periodo.ate)}) os demais
            dias não tiveram faturamento.
          </span>
        </p>
      )}
      {/* ── KPIs: 4 + 3 numa grade de 4 colunas (1 no mobile, 2 no sm) ───────────────────── */}
      <KpiGrid cols={4}>
        <KpiCard
          title="Valor vendido"
          value={brl.format(kpis.valorVendido)}
          icon={<DollarSign size={18} />}
          iconColor="text-emerald-500"
          /* Negativo em vermelho, como o KPI de devolvidos: acontece de verdade quando a devolução
             do dia supera a venda (medido em 21/09/2026: 2 lançamentos, −R$ 113,75). Sem a cor, um
             valor negativo no cartão de "Valor vendido" lê como defeito de cálculo. */
          valueClassName={cn(
            "truncate text-xl sm:text-2xl",
            kpis.valorVendido < 0 && "text-red-600",
          )}
          valueTitle={brl.format(kpis.valorVendido)}
          tooltip="Venda menos devolução, no período e nos fabricantes escolhidos."
          sublabel={
            kpis.valorVendido < 0
              ? "as devoluções superaram as vendas"
              : contar(kpis.pedidos, "pedido", "pedidos")
          }
        />
        <KpiCard
          title="Ticket médio"
          value={kpis.ticketMedio == null ? "—" : brl.format(kpis.ticketMedio)}
          icon={<Receipt size={18} />}
          iconColor="text-teal-500"
          valueClassName="truncate text-xl sm:text-2xl"
          tooltip="Valor vendido dividido pelo número de pedidos distintos."
          sublabel={kpis.ticketMedio == null ? "sem pedido no período" : "por pedido"}
        />
        <KpiCard
          title="Positivação"
          value={inteiro.format(kpis.positivacao)}
          icon={<Users size={18} />}
          iconColor="text-indigo-500"
          tooltip="Clientes diferentes que compraram no período."
          sublabel={contar(kpis.positivacao, "cliente", "clientes")}
        />
        <KpiCard
          title="Mix"
          value={inteiro.format(kpis.mix)}
          icon={<Layers size={18} />}
          iconColor="text-sky-500"
          tooltip="Produtos diferentes vendidos no período."
          sublabel={contar(kpis.mix, "produto", "produtos")}
        />
        <KpiCard
          title="Produtos vendidos"
          value={inteiro.format(kpis.totalProdutos)}
          icon={<Boxes size={18} />}
          iconColor="text-slate-500"
          tooltip="Unidades vendidas (soma das quantidades)."
          sublabel="unidades"
        />
        <KpiCard
          title="Devolvidos"
          value={brl.format(kpis.valorDevolvido)}
          icon={<RotateCcw size={18} />}
          iconColor="text-red-500"
          valueClassName={cn(
            "truncate text-xl sm:text-2xl",
            kpis.valorDevolvido > 0 && "text-red-600",
          )}
          valueTitle={brl.format(kpis.valorDevolvido)}
          tooltip="Valor devolvido no período — já descontado do valor vendido."
          sublabel={proporcao(kpis.valorDevolvido, kpis.valorBruto, kpis.totalDevolvidos)}
        />
        <KpiCard
          title="Bonificados"
          value={brl.format(kpis.valorBonificado)}
          icon={<Gift size={18} />}
          iconColor="text-amber-500"
          valueClassName="truncate text-xl sm:text-2xl"
          valueTitle={brl.format(kpis.valorBonificado)}
          tooltip="Valor bonificado no período — não entra no valor vendido."
          sublabel={proporcao(kpis.valorBonificado, kpis.valorBruto, kpis.totalBonificados)}
        />
      </KpiGrid>

      {/* ── Os três Top 5 ───────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <TopBarras
          titulo="Top 5 produtos"
          descricao="Por valor vendido no período"
          rotuloValor="Valor vendido"
          itens={relatorio.topProdutos}
          cor="#0f766e"
        />
        <TopBarras
          titulo="Top 5 clientes"
          descricao="Por valor vendido no período"
          rotuloValor="Valor vendido"
          itens={relatorio.topClientes}
          cor="#4338ca"
        />
        <TopBarras
          titulo="Top 5 vendedores"
          descricao="Por valor vendido no período"
          rotuloValor="Valor vendido"
          itens={relatorio.topVendedores}
          cor="#7c3aed"
        />
      </div>

      {/* ── Evolução diária: como o mês está andando (só com 2+ dias para comparar) ─────── */}
      {relatorio.serieDiaria.length > 1 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Evolução diária</CardTitle>
            <CardDescription className="text-xs">
              Valor vendido por dia de emissão
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={configDiario} className="h-[220px] w-full">
              <BarChart data={relatorio.serieDiaria} margin={{ left: 4, right: 4, top: 4, bottom: 4 }}>
                <CartesianGrid vertical={false} />
                {/* `interval="preserveStartEnd"`: num mês cheio são 30 rótulos — sem isso eles
                    se sobrepõem e nenhum fica legível. */}
                <XAxis
                  dataKey="rotulo"
                  tickLine={false}
                  axisLine={false}
                  fontSize={10}
                  minTickGap={12}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  fontSize={10}
                  width={58}
                  tickFormatter={(v: number) => brlCurto.format(v)}
                />
                <ChartTooltip
                  content={<ChartTooltipContent formatter={(v) => brl.format(Number(v))} />}
                />
                <Bar dataKey="valor" fill="var(--color-valor)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>
      )}

      {/* ── A quebra por fabricante: é o que explica de onde veio o total ────────────────── */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Por fabricante</CardTitle>
          <CardDescription className="text-xs">
            {contar(relatorio.porFabricante.length, "fabricante com venda", "fabricantes com venda")}{" "}
            no período
          </CardDescription>
        </CardHeader>
        <CardContent>
          {relatorio.porFabricante.length === 0 ? (
            <VazioRelatorio mensagem="Nenhuma venda para os fabricantes e o período escolhidos." />
          ) : (
            <div className={cn(DATA_TABLE_SHELL, "max-h-[40vh]")}>
              <table className="w-full border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="sticky top-0 z-10 bg-slate-900 text-white">
                    <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide">
                      Fabricante
                    </th>
                    <th className="w-32 px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide">
                      Valor
                    </th>
                    <th className="w-24 px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide">
                      Unid.
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {relatorio.porFabricante.map((f, i) => (
                    <tr key={f.chave} className={cn(i % 2 === 1 && "bg-slate-50 dark:bg-slate-900/40")}>
                      <td className="min-w-0 px-3 py-2">
                        <span className="block truncate" title={f.rotulo}>
                          {f.rotulo}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{brl.format(f.valor)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                        {inteiro.format(f.qtd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

const configDiario = {
  valor: { label: "Valor vendido", color: "#0f766e" },
} satisfies ChartConfig;

/**
 * O período não teve lançamento nenhum — dito de uma vez, no lugar do painel inteiro.
 *
 * 📌 A dica sobre o dia corrente só aparece quando o período **inclui hoje**: fora disso ela seria
 * falsa ("pode ainda não ter faturamento" não explica um domingo do mês passado), e explicação que
 * não se aplica ao caso é pior que nenhuma.
 */
function SemMovimento({ periodo }: { periodo: { de: number; ate: number } }) {
  const incluiHoje = diaSP(periodo.ate) >= diaSP(Date.now());
  const umDiaSo = diaSP(periodo.de) === diaSP(periodo.ate);

  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/40 px-6 py-12 text-center">
      <CalendarOff className="h-8 w-8 text-muted-foreground" />
      <p className="text-base font-semibold text-foreground">Sem movimento no período</p>
      <p className="max-w-md text-sm text-muted-foreground">
        {umDiaSo ? (
          <>
            Não há venda, devolução ou bonificação lançada em{" "}
            <strong className="text-foreground">{formatarDataBr(periodo.de)}</strong> para os
            fabricantes escolhidos.
          </>
        ) : (
          <>
            Não há venda, devolução ou bonificação lançada entre{" "}
            <strong className="text-foreground">{formatarDataBr(periodo.de)}</strong> e{" "}
            <strong className="text-foreground">{formatarDataBr(periodo.ate)}</strong> para os
            fabricantes escolhidos.
          </>
        )}
      </p>
      <p className="max-w-md text-xs text-muted-foreground">
        {incluiHoje
          ? "O relatório funcionou — o dia corrente ainda não tem faturamento. Os lançamentos aparecem conforme as notas são emitidas."
          : "O relatório funcionou — fins de semana e feriados não têm faturamento. Amplie o período ou escolha outros fabricantes."}
      </p>
    </div>
  );
}
