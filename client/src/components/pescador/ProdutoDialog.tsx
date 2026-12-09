import { useEffect, useState } from "react";
import {
  Calculator,
  ChevronLeft,
  ChevronRight,
  History,
  Package,
  ShoppingCart,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import MemoriaCalculo from "@/components/MemoriaCalculo";
import SegmentedTabs from "@/components/SegmentedTabs";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarDataBr } from "@shared/datas";
import { ROTULO_SITUACAO, diferencaUnitaria, situacaoPreco } from "@shared/pescadorHistorico";
import { memoriaMc, simularLinha, type PremissaOverrides } from "@shared/pescadorTriagem";
import { brl, dec, intFmt, pct } from "./formatos";
import ListaDetalhe, { FAIXA } from "./ListaDetalhe";
import PedidoDetalhe, { numeroDoPedido } from "./PedidoDetalhe";

/**
 * Detalhe de UM produto do Pescador — no desenho da modal do item da Formação de Preço
 * (`ItemDetalheModal`), que é o padrão das modais de detalhe do projeto:
 *
 *   cabeçalho fixo · resumo fixo (Custo · Desconto · Pç. venda · MC % · Markup) · abas · corpo
 *   rolável · rodapé com Anterior/Próximo na ordem da tabela.
 *
 * Uma peça contínua: moldura da modal, faixas separadas por 1px de ponta a ponta (`divide-y`), sem
 * card dentro de card, e o X é o do próprio `DialogContent`. As cores saem dos tokens do tema
 * (`bg-card`, `text-muted-foreground`, `dark:`), então a modal acompanha o tema escuro quando ele
 * vier — a paleta da versão escura antiga está registrada no handoff.
 *
 * O resumo e a memória refletem a SIMULAÇÃO que a tabela tinha no clique (Pç un. editado e
 * premissas), pelas mesmas funções da tabela (`simularLinha`/`memoriaMc`).
 */

/** O produto aberto na modal — e a simulação que a tabela tinha no momento do clique. */
export type ProdutoSelecionado = {
  codInterno: string;
  politica?: string;
  /** Preço efetivo na tabela (o editado, ou o original). */
  precoSimulado?: number | null;
  premissas?: PremissaOverrides;
  /** Vindo da aba Pedidos do painel: a modal abre na aba Pedidos, já com este pedido aberto. */
  pedidoId?: number;
};

type Aba = "memoria" | "produto" | "pedidos" | "historico";

/** Rótulos de UMA palavra: quatro colunas precisam caber em 375px. */
const ABAS: Array<{ value: Aba; label: string; icone: LucideIcon }> = [
  { value: "memoria", label: "Memória", icone: Calculator },
  { value: "produto", label: "Produto", icone: Package },
  { value: "pedidos", label: "Pedidos", icone: ShoppingCart },
  { value: "historico", label: "Histórico", icone: History },
];


/** Teto do servidor para cada lista (ver `getProdutoDetalhe`). */
const LIMITE_PEDIDOS = 50;
const LIMITE_HISTORICO = 100;

function Resumo({ label, valor, destaque }: { label: string; valor: string; destaque?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p
        className={cn(
          "truncate text-sm font-semibold tabular-nums sm:text-base",
          destaque ? "text-blue-700 dark:text-blue-400" : "text-foreground",
        )}
      >
        {valor}
      </p>
    </div>
  );
}

export default function ProdutoDialog({
  produto,
  open,
  onOpenChange,
  onAnterior,
  onProximo,
  posicao,
}: {
  produto: ProdutoSelecionado | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Navegação na ordem EXIBIDA da tabela — ausente = sem vizinho naquele lado. */
  onAnterior?: () => void;
  onProximo?: () => void;
  posicao?: { indice: number; total: number };
}) {
  const [aba, setAba] = useState<Aba>("memoria");
  /* Drill-down da aba Pedidos: o pedido aberto (id do portal), ou a lista. */
  const [pedidoAberto, setPedidoAberto] = useState<number | null>(null);
  /* Abre na Memória (ou em Pedidos, quando veio de um pedido); trocar de produto pelo rodapé NÃO
     reseta a aba — quem compara a mesma aba entre produtos quer seguir nela. */
  useEffect(() => {
    if (open) setAba(produto?.pedidoId != null ? "pedidos" : "memoria");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só na abertura
  }, [open]);
  /* O pedido aberto é DESTE produto: trocar de produto (ou reabrir) volta à lista — salvo quando
     a abertura já veio apontando um pedido. */
  useEffect(() => {
    setPedidoAberto(produto?.pedidoId ?? null);
  }, [open, produto?.codInterno, produto?.pedidoId]);

  const detalheQuery = trpc.pescador.getProdutoDetalhe.useQuery(
    { codInterno: produto?.codInterno ?? "", politica: produto?.politica },
    { enabled: !!produto },
  );
  const detalhe = detalheQuery.data;
  const row = detalhe?.triagem?.[0];

  const premissas = produto?.premissas ?? {};
  /* Preço editado só quando difere do original — o que a tabela manda é o preço EFETIVO. */
  const precoEditado =
    row && produto?.precoSimulado != null && produto.precoSimulado !== row.precoUnitario
      ? produto.precoSimulado
      : undefined;
  const sim = row ? simularLinha(row, precoEditado, premissas) : null;
  const blocos = row && sim ? memoriaMc(row, sim.preco, premissas) : [];
  /* A MC da memória é recalculada dos componentes; sem simulação, a da tela é a da consulta. As
     duas batem na carga real (medido: 2.651 de 2.651 produtos, diferença máxima 0,0001) — se um dia
     divergirem, a modal diz em vez de mostrar dois números sem explicação. */
  const mcMemoria = blocos[0]?.passos.find((p) => p.resultado)?.valor ?? null;
  const divergeDaConsulta =
    sim && !sim.simulada && sim.percMc != null && mcMemoria != null && Math.abs(sim.percMc - mcMemoria) >= 0.01;

  const ficha: Array<[string, string]> = row
    ? (
        [
          ["EAN", row.ean],
          ["Fornecedor", row.fornecedor ?? ""],
          ["Política", row.politica],
          ["Estoque SC", intFmt(row.estoqueSc)],
          ["Curva ABC", row.curvaAbc ?? ""],
          ["Dinâmica", row.acompanhamento ?? ""],
          ["Giro", (row.giroEstoque ?? row.giroMes) == null ? "" : dec(row.giroEstoque ?? row.giroMes, 2)],
          ["Vendido no mês", intFmt(row.qtdVendidaMes)],
          ["Vendido no mês anterior", intFmt(row.qtdVendidaMesAnterior)],
          ["Pç. última venda", row.precoPraticado == null ? "" : brl(row.precoPraticado)],
          ["Lote", row.codLote ?? ""],
          ["Estoque do lote", row.loteEstoque == null ? "" : intFmt(row.loteEstoque)],
          ["Vencimento do lote", row.loteVencimento ? formatarDataBr(String(row.loteVencimento).slice(0, 10)) : ""],
          ["Embalagem", row.embalagem ?? ""],
        ] as Array<[string, string]>
      ).filter(([, v]) => v !== "" && v !== "—")
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent padded={false} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-3xl">
        {/* Cabeçalho FIXO. `pr-10` reserva o X que o próprio DialogContent desenha. */}
        <div className={cn("shrink-0 border-b bg-card py-4 pr-10 sm:pr-12", FAIXA)}>
          <DialogTitle className="text-base font-semibold leading-snug sm:text-lg">
            {row?.descricao ?? produto?.codInterno ?? "Detalhe do produto"}
          </DialogTitle>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            Código {produto?.codInterno}
            {row?.fornecedor ? ` · ${row.fornecedor}` : ""}
            {posicao && posicao.total > 1 ? ` · item ${posicao.indice} de ${posicao.total}` : ""}
            {sim?.simulada ? " · simulado" : ""}
          </p>
        </div>
        <DialogHeader className="sr-only">
          <DialogDescription>Memória do cálculo, ficha, pedidos e histórico do produto {produto?.codInterno}</DialogDescription>
        </DialogHeader>

        {/* Resumo FIXO — a linha da tabela vista de perto, na mesma ordem da Formação de Preço. */}
        <div className={cn("grid shrink-0 grid-cols-2 gap-3 border-b bg-muted/30 py-2.5 sm:grid-cols-5", FAIXA)}>
          {row && sim ? (
            <>
              <Resumo label="Custo" valor={brl(row.vlrCustoMedio)} />
              <Resumo label="Desconto" valor={pct(row.descontoPerc)} />
              <Resumo label="Pç. venda" valor={brl(sim.preco)} destaque={precoEditado !== undefined} />
              <Resumo label="MC %" valor={pct(sim.percMc)} destaque={sim.simulada} />
              <Resumo label="Markup" valor={pct(sim.markup)} destaque={precoEditado !== undefined} />
            </>
          ) : (
            Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)
          )}
        </div>

        <div className={cn("shrink-0 border-b bg-card py-2", FAIXA)}>
          <SegmentedTabs
            value={aba}
            onValueChange={(v) => {
              setAba(v as Aba);
              setPedidoAberto(null);
            }}
            className="sm:max-w-md"
            options={ABAS.map((a) => {
              const Icone = a.icone;
              return { value: a.value, label: a.label, icon: <Icone className="mr-1.5 hidden h-3.5 w-3.5 sm:inline" /> };
            })}
          />
        </div>

        {/* Corpo rolável: faixas contínuas, separadas por 1px de ponta a ponta. */}
        <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
          {detalheQuery.isLoading ? (
            <div className={cn("space-y-2 py-4", FAIXA)}>
              {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-5 w-full" />)}
            </div>
          ) : !row ? (
            <p className={cn("py-10 text-center text-sm text-muted-foreground", FAIXA)}>
              {detalheQuery.error ? detalheQuery.error.message : "Produto não encontrado na carga atual."}
            </p>
          ) : aba === "memoria" ? (
            <>
              <MemoriaCalculo blocos={blocos} faixaClassName={FAIXA} />
              {divergeDaConsulta && (
                <p className={cn("bg-amber-50 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300", FAIXA)}>
                  A consulta traz MC de {pct(sim!.percMc)} para este produto; a conta acima, com os mesmos componentes,
                  dá {pct(mcMemoria)}. A tela mostra o número da consulta.
                </p>
              )}
            </>
          ) : aba === "produto" ? (
            <dl className={cn("grid grid-cols-2 gap-x-4 gap-y-3 py-3 sm:grid-cols-3", FAIXA)}>
              {ficha.map(([label, valor]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="truncate text-sm text-foreground" title={valor}>
                    {valor}
                  </dd>
                </div>
              ))}
            </dl>
          ) : aba === "pedidos" && pedidoAberto != null ? (
            <PedidoDetalhe
              pedidoId={pedidoAberto}
              codDestaque={produto?.codInterno}
              onVoltar={() => setPedidoAberto(null)}
            />
          ) : aba === "pedidos" ? (
            <ListaDetalhe
              vazio="Nenhum pedido deste produto."
              total={detalhe!.pedidos.length}
              limite={LIMITE_PEDIDOS}
              singular="pedido"
              plural="pedidos"
              cabecalho={[
                ["Data", "left"],
                ["Pedido", "left"],
                ["Qtd. sol.", "right"],
                ["Qtd. atend.", "right"],
                ["Qtd. fat.", "right"],
                ["Status", "left"],
                ["Motivo", "left"],
              ]}
              linhas={detalhe!.pedidos.map((r) => [
                formatarDataBr(String(r.pedido.dataPedido ?? "").slice(0, 10)),
                numeroDoPedido(r.pedido.numeroPedidoVenda),
                intFmt(r.item.qtdSolicitada),
                intFmt(r.item.qtdAtendida),
                intFmt(r.item.qtdFaturada),
                r.item.statusAtendimento ?? "—",
                r.item.motivoRejeicaoItem ?? "—",
              ])}
              onLinha={(i) => setPedidoAberto(detalhe!.pedidos[i]!.pedido.id)}
              rotuloLinha={(i) => {
                const n = numeroDoPedido(detalhe!.pedidos[i]!.pedido.numeroPedidoVenda);
                return n === "—" ? "Abrir o pedido (sem número)" : `Abrir o pedido ${n}`;
              }}
            />
          ) : (
            <ListaDetalhe
              vazio="Sem registros de histórico de preço."
              total={detalhe!.historico.length}
              limite={LIMITE_HISTORICO}
              singular="registro"
              plural="registros"
              cabecalho={[
                ["Emissão", "left"],
                ["Nota", "left"],
                ["Lote", "left"],
                ["Qtd. fat.", "right"],
                ["Praticado", "right"],
                ["Política", "right"],
                ["Dif./un.", "right"],
                ["Situação", "left"],
              ]}
              linhas={detalhe!.historico.map((r) => {
                const dif = diferencaUnitaria(r.precoLiquido, r.precoPoliticaVenda);
                return [
                  formatarDataBr(String(r.dataEmissao ?? "").slice(0, 10)),
                  r.numeroNota,
                  r.codLote ?? "—",
                  intFmt(r.qtdFaturada),
                  brl(r.precoLiquido),
                  r.precoPoliticaVenda ? brl(r.precoPoliticaVenda) : "sem preço",
                  dif == null ? "—" : `${dif > 0 ? "+" : ""}${brl(dif)}`,
                  ROTULO_SITUACAO[situacaoPreco(r.precoLiquido, r.precoPoliticaVenda, detalhe!.tolerancia)],
                ];
              })}
            />
          )}
        </div>

        {/* Rodapé FIXO: andar pela página da tabela sem fechar a modal. */}
        <div className={cn("flex shrink-0 items-center gap-2 border-t bg-card py-3", FAIXA)}>
          <Button variant="outline" size="sm" onClick={onAnterior} disabled={!onAnterior}>
            <ChevronLeft className="mr-1 h-4 w-4" />
            Anterior
          </Button>
          <Button variant="outline" size="sm" onClick={onProximo} disabled={!onProximo}>
            Próximo
            <ChevronRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
