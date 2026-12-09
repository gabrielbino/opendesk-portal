import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogCorpo,
  DialogDescription,
  DialogHeader,
  DialogRodape,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  CAMPOS_VALOR,
  percentualQuarentena,
  unitario,
  type ItemEstoque,
  type ParcelaEstoque,
  type ValoresEstoque,
} from "@shared/relatoriosEstoque";

const int = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const pc = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const valorOuTraco = (v: number | null, f: Intl.NumberFormat) => (v == null ? "—" : f.format(v));

/** Um bloco da modal: um estabelecimento, ou o total do Unificado. */
type Bloco = Omit<ParcelaEstoque, "estabelecimento"> & { rotulo: string };

/** Bloco "Total" do Unificado — a soma que o item consolidado já carrega. */
function totalDoItem(i: ItemEstoque): Bloco {
  return { rotulo: "Total", ...(Object.fromEntries(CAMPOS_VALOR.map((c) => [c, i[c]])) as ValoresEstoque) };
}

/** Bloco de uma situação (total, disponível ou quarentena) de uma parcela, em `dl` — é leitura, não formulário. */
function Lado({
  titulo,
  qtd,
  custo,
  venda,
  tom,
}: {
  titulo: string;
  qtd: number;
  custo: number;
  venda: number;
  tom: "slate" | "teal" | "amber";
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <p
        className={cn(
          "text-[11px] font-semibold uppercase tracking-wider",
          tom === "teal"
            ? "text-teal-700 dark:text-teal-400"
            : tom === "amber"
              ? "text-amber-700 dark:text-amber-400"
              : "text-slate-700 dark:text-slate-300",
        )}
      >
        {titulo}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Quantidade</dt>
        <dd className="text-right font-semibold tabular-nums">{int.format(qtd)}</dd>
        <dt className="text-muted-foreground">Custo</dt>
        <dd className="text-right tabular-nums">{brl.format(custo)}</dd>
        <dt className="text-muted-foreground">Preço de venda</dt>
        <dd className="text-right tabular-nums">{brl.format(venda)}</dd>
        <dt className="text-muted-foreground">Custo unit.</dt>
        <dd className="text-right tabular-nums text-muted-foreground">{valorOuTraco(unitario(custo, qtd), brl)}</dd>
        <dt className="text-muted-foreground">Venda unit.</dt>
        <dd className="text-right tabular-nums text-muted-foreground">{valorOuTraco(unitario(venda, qtd), brl)}</dd>
      </dl>
    </div>
  );
}

/**
 * Detalhe de um produto do relatório de estoque, aberto pelo **código** na tabela.
 *
 * Mostra cada estabelecimento em separado (no Unificado, SC e RS lado a lado + o total) — é o que a
 * linha consolidada da tabela esconde. `‹ Anterior` / `Próximo ›` andam na ORDEM EXIBIDA (filtros e
 * ordenação da grade), para conferir uma sequência sem fechar e reabrir.
 */
export default function EstoqueProdutoModal({
  item,
  posicao,
  total,
  onAnterior,
  onProximo,
  onOpenChange,
}: {
  item: ItemEstoque | null;
  posicao: number;
  total: number;
  onAnterior: () => void;
  onProximo: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const parcelas: Bloco[] = item
    ? [
        ...item.porEstabelecimento.map((p) => ({ ...p, rotulo: p.estabelecimento })),
        ...(item.porEstabelecimento.length > 1 ? [totalDoItem(item)] : []),
      ]
    : [];

  return (
    <Dialog open={item != null} onOpenChange={onOpenChange}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-3xl">
        <DialogHeader className="shrink-0 border-b px-4 py-4 pr-10 text-left sm:px-6 sm:pr-12">
          <DialogTitle className="text-base leading-snug">{item?.produto}</DialogTitle>
          <DialogDescription className="text-xs">
            Código {item?.codigo}
            {item?.ean ? ` · EAN ${item.ean}` : ""}
            {item?.fabricante ? ` · ${item.fabricante}` : ""}
          </DialogDescription>
        </DialogHeader>

        <DialogCorpo className="divide-y">
          {parcelas.map((p) => {
            const perc = percentualQuarentena(p);
            const ehTotal = p.rotulo === "Total";
            return (
              <section key={p.rotulo} className="space-y-3 py-4 first:pt-0 last:pb-0">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className={cn("text-sm font-semibold", ehTotal && "text-muted-foreground")}>
                    {ehTotal ? "Total SC + RS" : p.rotulo}
                  </h3>
                  {perc != null && (
                    <span
                      className={cn(
                        "text-xs tabular-nums",
                        p.qtdQuarentena > 0 ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground",
                      )}
                    >
                      {pc.format(perc)}% das unidades em quarentena
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-6">
                  <Lado titulo="Total" qtd={p.qtdTotal} custo={p.custoTotal} venda={p.vendaTotal} tom="slate" />
                  <Lado titulo="Disponível (apto)" qtd={p.qtdDisponivel} custo={p.custoDisponivel} venda={p.vendaDisponivel} tom="teal" />
                  <Lado titulo="Quarentena" qtd={p.qtdQuarentena} custo={p.custoQuarentena} venda={p.vendaQuarentena} tom="amber" />
                </div>
              </section>
            );
          })}
        </DialogCorpo>

        {total > 1 && (
          <DialogRodape className="flex items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onAnterior} disabled={posicao <= 0}>
              <ChevronLeft className="h-4 w-4" />
              Anterior
            </Button>
            <span className="text-xs tabular-nums text-muted-foreground">
              {int.format(posicao + 1)} de {int.format(total)}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={onProximo} disabled={posicao >= total - 1}>
              Próximo
              <ChevronRight className="h-4 w-4" />
            </Button>
          </DialogRodape>
        )}
      </DialogContent>
    </Dialog>
  );
}
