import { ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarCnpj } from "@shared/cnpj";
import { formatarDataBr } from "@shared/datas";
import { brl, intFmt, pct } from "./formatos";
import ListaDetalhe, { FAIXA } from "./ListaDetalhe";

/** Nº de pedido de venda: nos rejeitados a base grava "0", que não identifica nada. */
export const numeroDoPedido = (n: string | null | undefined) => (!n || n === "0" ? "—" : n);

/**
 * Drill-down de UM pedido, dentro da aba Pedidos da modal do produto: o cabeçalho do pedido e
 * TODOS os itens dele, com o produto que abriu a modal destacado. Mora na mesma aba (com "Voltar
 * aos pedidos") em vez de abrir outra modal por cima — modal sobre modal é o quadro dentro do
 * quadro que o padrão do projeto evita.
 */
export default function PedidoDetalhe({
  pedidoId,
  codDestaque,
  onVoltar,
}: {
  pedidoId: number;
  /** Código do produto que abriu a modal — a linha dele sai destacada. */
  codDestaque?: string;
  onVoltar: () => void;
}) {
  const q = trpc.pescador.getPedido.useQuery({ pedidoId });
  const pedido = q.data?.pedido;
  const itens = q.data?.itens ?? [];
  /* Atendido do pedido = soma dos itens (a carga traz o atendido por item, na mesma base líquida
     do solicitado). Sem nenhum item com valor atendido (carga antiga), não há o que mostrar. */
  const atendido = itens.some((i) => i.valorAtendidoItem != null)
    ? itens.reduce((s, i) => s + (i.valorAtendidoItem ?? 0), 0)
    : null;

  const campos: Array<[string, string]> = pedido
    ? (
        [
          ["Data", formatarDataBr(String(pedido.dataPedido ?? "").slice(0, 10))],
          ["Pedido de venda", numeroDoPedido(pedido.numeroPedidoVenda)],
          ["Pedido do cliente", pedido.codigoPedidoCliente ?? ""],
          ["CNPJ do cliente", pedido.cnpjCliente ? formatarCnpj(pedido.cnpjCliente) : ""],
          ["Desdobramento", pedido.numeroDesdobramento == null ? "" : String(pedido.numeroDesdobramento)],
          ["Valor solicitado", pedido.valorTotalPedido == null ? "" : brl(pedido.valorTotalPedido)],
          ["Valor atendido", atendido == null ? "" : brl(atendido)],
          ["Motivo da rejeição", pedido.motivoRejeicaoPedido ?? ""],
        ] as Array<[string, string]>
      ).filter(([, v]) => v !== "" && v !== "—")
    : [];

  return (
    <div>
      <div className={cn("py-2", FAIXA)}>
        <Button variant="ghost" size="sm" className="-ml-2 h-8 text-xs" onClick={onVoltar}>
          <ChevronLeft className="mr-1 h-4 w-4" />
          Voltar aos pedidos
        </Button>
      </div>

      {q.isLoading ? (
        <div className={cn("space-y-2 pb-4", FAIXA)}>
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </div>
      ) : !pedido ? (
        <p className={cn("py-10 text-center text-sm text-muted-foreground", FAIXA)}>
          {q.error?.message ?? "Pedido não encontrado."}
        </p>
      ) : (
        <>
          <dl className={cn("grid grid-cols-2 gap-x-4 gap-y-3 border-b pb-3 sm:grid-cols-3", FAIXA)}>
            {campos.map(([rotulo, valor]) => (
              <div key={rotulo} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{rotulo}</dt>
                <dd className="truncate text-sm text-foreground" title={valor}>
                  {valor}
                </dd>
              </div>
            ))}
          </dl>
          <ListaDetalhe
            vazio="Pedido sem itens na carga."
            total={itens.length}
            singular="item"
            plural="itens"
            cabecalho={[
              ["Produto", "left"],
              ["Qtd. sol.", "right"],
              ["Qtd. atend.", "right"],
              ["Qtd. fat.", "right"],
              ["Pç. líq.", "right"],
              ["Desc. %", "right"],
              ["Solicitado", "right"],
              ["Atendido", "right"],
              ["Status", "left"],
              ["Motivo", "left"],
            ]}
            linhas={itens.map((i) => [
              `${i.codInterno} · ${i.descricao ?? ""}`,
              intFmt(i.qtdSolicitada),
              intFmt(i.qtdAtendida),
              intFmt(i.qtdFaturada),
              brl(i.precoUnitarioPedido),
              pct(i.descontoPedidoPerc),
              brl(i.valorTotalItemPedido),
              brl(i.valorAtendidoItem),
              i.statusAtendimento ?? "—",
              i.motivoRejeicaoItem ?? "—",
            ])}
            destacar={(n) => codDestaque != null && itens[n]?.codInterno === codDestaque}
          />
        </>
      )}
    </div>
  );
}
