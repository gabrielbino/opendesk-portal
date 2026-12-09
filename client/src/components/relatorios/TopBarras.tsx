import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis, YAxis } from "recharts";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import type { ItemTop } from "@shared/relatoriosVendas";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
const brlCurto = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
});
const inteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

/**
 * Card de um Top N dos Relatórios — **barras horizontais**, e não verticais, porque o rótulo é nome
 * de produto, cliente, vendedor ou fabricante: em barra vertical ele viraria texto girado ou
 * reticências. Na horizontal o nome ocupa a linha inteira e a comparação (o que a barra existe para
 * fazer) continua imediata, inclusive em 375px.
 *
 * Compartilhado por Vendas por Fabricante e Estoque Disponível × Quarentena: a barra é o VALOR, e a
 * quantidade vem junto no tooltip. Nasceu dentro do `PainelVendas` e subiu no 2º consumidor.
 */
export default function TopBarras({
  titulo,
  descricao,
  itens,
  cor,
  rotuloValor,
  vazio = "Sem dados no período.",
  rotulosNasBarras = false,
}: {
  titulo: string;
  descricao: string;
  itens: ItemTop[];
  cor: string;
  /** Nome da série no tooltip (ex.: "Valor vendido", "Custo em quarentena"). */
  rotuloValor: string;
  vazio?: string;
  /**
   * Nome DENTRO da barra, em branco, em vez de no eixo — a barra ganha a largura inteira e o nome só
   * é abreviado quando a própria barra é curta.
   */
  rotulosNasBarras?: boolean;
}) {
  const config = { valor: { label: rotuloValor, color: cor } } satisfies ChartConfig;
  const opacidade = opacidadesDoRanking(itens.length, rotulosNasBarras ? 0.65 : 0.5);
  /* Altura pelo número de barras: com 10 itens a altura fixa de 5 deixaria cada barra fina demais. */
  const altura = Math.max(200, itens.length * 32 + 24);
  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{titulo}</CardTitle>
        <CardDescription className="text-xs">{descricao}</CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        {itens.length === 0 ? (
          <VazioRelatorio mensagem={vazio} />
        ) : (
          <ChartContainer config={config} className="w-full" style={{ height: altura }}>
            <BarChart data={itens} layout="vertical" margin={{ left: 4, right: 12, top: 4, bottom: 4 }}>
              <CartesianGrid horizontal={false} />
              <XAxis
                type="number"
                tickLine={false}
                axisLine={false}
                fontSize={10}
                tickFormatter={(v: number) => brlCurto.format(v)}
              />
              <YAxis
                type="category"
                dataKey="rotulo"
                tickLine={false}
                axisLine={false}
                hide={rotulosNasBarras}
                width={rotulosNasBarras ? 0 : 96}
                fontSize={10}
                /* O nome completo fica no tooltip; aqui ele é encurtado para a barra ter espaço. */
                tickFormatter={(v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v)}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    /* Nome COMPLETO no título do tooltip, lido do dado da barra. ⚠️ `labelKey="rotulo"` não
                       serve: o `ChartTooltipContent` procura a chave na CONFIG de cores, não no dado, e o
                       título saía vazio — o nome encurtado da barra ficava sem como ser lido inteiro. */
                    labelFormatter={(_, payload) => String(payload?.[0]?.payload?.rotulo ?? "")}
                    labelClassName="max-w-[16rem] whitespace-normal break-words leading-snug"
                    formatter={(v, _n, item) => (
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium">{brl.format(Number(v))}</span>
                        <span className="text-muted-foreground">
                          {inteiro.format(Number(item?.payload?.qtd ?? 0))} un.
                        </span>
                      </div>
                    )}
                  />
                }
              />
              <Bar dataKey="valor" radius={[0, 6, 6, 0]}>
                {itens.map((it, i) => (
                  /* Opacidade decrescente: a posição no ranking fica legível mesmo sem ler o eixo,
                     e continua sendo UMA cor (escala sequencial), não cinco categóricas. */
                  <Cell key={it.chave} fill={cor} fillOpacity={opacidade[i]} />
                ))}
                {rotulosNasBarras && (
                  <LabelList
                    dataKey="rotulo"
                    content={(p) => <RotuloNaBarra {...(p as PropsRotulo)} />}
                  />
                )}
              </Bar>
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}

/** Quadro vazio dos Relatórios (sem dados para o recorte). */
export function VazioRelatorio({ mensagem }: { mensagem: string }) {
  return (
    <div className="flex min-h-[160px] items-center justify-center rounded-xl border border-dashed border-border bg-muted/40 px-4 text-center text-sm text-muted-foreground">
      {mensagem}
    </div>
  );
}

/**
 * Opacidade de cada posição do ranking: decrescente, para a ordem ficar legível sem ler o eixo, e
 * continua sendo UMA cor (escala sequencial). O passo de 0,14 é o do Top 5 original; com mais itens
 * ele encolhe para a última barra não passar do `piso` — abaixo dele ela some no fundo, e com o
 * nome em branco dentro da barra o piso sobe (texto branco em barra clara não se lê).
 */
function opacidadesDoRanking(n: number, piso: number): number[] {
  const passo = n > 1 ? Math.min(0.14, (1 - piso) / (n - 1)) : 0;
  return Array.from({ length: n }, (_, i) => 1 - i * passo);
}

type PropsRotulo = { x?: number | string; y?: number | string; width?: number | string; height?: number | string; value?: unknown };

/** ~6,2px por caractere a 11px — estimativa para decidir quanto do nome cabe. */
const LARGURA_CARACTERE = 6.2;
const FOLGA = 8;

/**
 * Nome de uma barra, **sempre dentro dela e em branco** (decisão do negócio: o texto não disputa
 * com o fundo do card). Barra curta mostra o nome abreviado com reticências; sem espaço nem para 3
 * letras, não mostra nada. O nome inteiro segue no tooltip da barra e no `<title>`.
 */
function RotuloNaBarra({ x, y, width, height, value }: PropsRotulo) {
  const bx = Number(x ?? 0), by = Number(y ?? 0), bw = Number(width ?? 0), bh = Number(height ?? 0);
  const nome = String(value ?? "");
  const max = Math.floor((bw - FOLGA * 2) / LARGURA_CARACTERE);
  const texto = nome.length <= max ? nome : max >= 4 ? `${nome.slice(0, max - 1)}…` : "";
  if (!texto) return null;
  return (
    <text x={bx + FOLGA} y={by + bh / 2} dominantBaseline="central" fontSize={11} fontWeight={600} fill="#ffffff">
      <title>{nome}</title>
      {texto}
    </text>
  );
}
