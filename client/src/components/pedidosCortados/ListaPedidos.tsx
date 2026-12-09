import { useEffect, useState } from "react";
import { ChevronRight, FileText, Receipt } from "lucide-react";
import { DataTablePagination } from "@/components/DataTablePagination";
import { contar } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { formatarDataBr } from "@shared/datas";
import {
  ROTULO_STATUS,
  itemCortado,
  motivoDoCorte,
  valorCortado,
  type Desdobramento,
  type ItemPedido,
  type Pedido,
  type StatusPedido,
} from "@shared/pedidosCortados";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const num = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const POR_PAGINA = 20;

/**
 * Grade das colunas no desktop — UMA string para o cabeçalho e para as linhas. Eram duas cópias, e
 * qualquer ajuste numa desalinhava a outra. Ordem: seta · data/UF · pedido · layout/política ·
 * status · cortados · valor cortado · motivo.
 */
const GRADE_LG =
  "lg:grid-cols-[1rem_6.5rem_minmax(0,1fr)_minmax(0,1.4fr)_8rem_5.5rem_7rem_minmax(0,1.5fr)] lg:gap-x-5";

/** Cor do status — a mesma em pedido, desdobramento e item. */
const COR_STATUS: Record<StatusPedido, string> = {
  "REJEITADO TOTAL": "bg-rose-100 text-rose-800 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-900",
  PARCIAL: "bg-amber-100 text-amber-800 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900",
  APROVADO: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
};

export function StatusTag({ status, className }: { status: StatusPedido; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", COR_STATUS[status], className)}>
      {ROTULO_STATUS[status]}
    </span>
  );
}

const pedidoVenda = (n: string) => (n && n !== "0" ? n : null);

/**
 * Lista de pedidos com corte, no gesto do Rupturas: a linha resume o pedido e um clique abre os
 * desdobramentos e os itens. Desktop = linha em colunas; celular = cartão empilhado (mesmo botão).
 */
export default function ListaPedidos({ pedidos }: { pedidos: Pedido[] }) {
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [pagina, setPagina] = useState(1);

  /* Filtro novo volta à 1ª página; e um pedido só, já aberto — é o caso da busca por nº do pedido. */
  useEffect(() => {
    setPagina(1);
    setAbertos(pedidos.length === 1 ? new Set([pedidos[0].chave]) : new Set());
  }, [pedidos]);

  const alternar = (chave: string) =>
    setAbertos((a) => {
      const n = new Set(a);
      if (n.has(chave)) n.delete(chave);
      else n.add(chave);
      return n;
    });

  const visiveis = pedidos.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  return (
    <div className="space-y-3">
      {/* Cabeçalho das colunas — só onde a linha é em colunas. Mesmo padding horizontal da linha. */}
      <div
        className={cn(
          "hidden whitespace-nowrap px-4 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground lg:grid",
          GRADE_LG,
        )}
      >
        <span />
        <span>Data</span>
        <span>Pedido</span>
        <span>Layout · política</span>
        <span>Status</span>
        <span className="text-right">Cortados</span>
        <span className="text-right">Valor cortado</span>
        <span>Motivo</span>
      </div>

      <ul className="space-y-2">
        {visiveis.map((p) => {
          const aberto = abertos.has(p.chave);
          const vendas = p.desdobramentos.map((d) => pedidoVenda(d.numeroPedidoVenda)).filter(Boolean);
          return (
            <li key={p.chave} className={cn("overflow-hidden rounded-lg border bg-card transition-shadow", aberto && "shadow-sm ring-1 ring-rose-200 dark:ring-rose-900")}>
              <button
                type="button"
                onClick={() => alternar(p.chave)}
                aria-expanded={aberto}
                className={cn(
                  "grid w-full grid-cols-[1rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 lg:items-center",
                  GRADE_LG,
                )}
              >
                <ChevronRight className={cn("mt-0.5 h-4 w-4 text-muted-foreground transition-transform lg:mt-0", aberto && "rotate-90")} />

                {/* Celular: tudo na coluna da direita, empilhado. Desktop: cada bloco vira uma coluna. */}
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 lg:contents">
                  {/* Data e UF empilhadas no desktop: lado a lado, o selo transbordava para a coluna do pedido. */}
                  <span className="flex items-center gap-1.5 lg:flex-col lg:items-start lg:gap-1">
                    <span className="text-sm font-semibold tabular-nums">{p.dataPedido ? formatarDataBr(p.dataPedido) : "—"}</span>
                    <span className="rounded bg-muted px-1.5 py-px text-[10px] font-semibold leading-4 text-muted-foreground">
                      {p.estados.join("/")}
                    </span>
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-sm font-semibold" title="Nº do pedido no arquivo do cliente">
                      {p.codigoPedidoCliente}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {p.desdobramentos.length > 1
                        ? `${p.desdobramentos.length} desdobramentos`
                        : vendas.length
                          ? `Venda ${vendas[0]}`
                          : "Não virou venda"}
                    </span>
                  </span>
                  <span className="hidden min-w-0 lg:block">
                    <span className="block truncate text-sm">{p.origem === "CFV" ? "CFV (vendedor)" : p.layout}</span>
                    <span className="block truncate text-[11px] text-muted-foreground" title={p.politicas.join(" · ")}>
                      {p.politicas.length ? p.politicas.join(" · ") : "Sem política"}
                    </span>
                  </span>
                  <StatusTag status={p.status} className="lg:justify-self-start" />
                </div>

                <div className="col-start-2 flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted-foreground lg:contents">
                  <span className="tabular-nums lg:text-right lg:text-sm lg:text-foreground">
                    <strong className="text-foreground">{p.totais.itensCortados}</strong> de {p.totais.itens}
                    <span className="lg:hidden"> itens cortados</span>
                  </span>
                  <span className="font-semibold tabular-nums text-rose-700 lg:text-right lg:text-sm dark:text-rose-400">
                    {brl.format(p.totais.valorCortado)}
                  </span>
                  <span className="w-full min-w-0 truncate lg:w-auto lg:text-sm lg:text-foreground" title={p.motivos.join(" · ")}>
                    {p.motivos[0] ?? "—"}
                    {p.motivos.length > 1 && <span className="text-muted-foreground"> +{p.motivos.length - 1}</span>}
                  </span>
                </div>
              </button>

              {aberto && (
                <div className="space-y-5 border-t bg-muted/20 px-4 py-4 sm:px-5 lg:pl-12">
                  {/* No celular o layout/política não cabe na linha: aparece aqui. */}
                  <p className="text-xs text-muted-foreground lg:hidden">
                    {p.origem === "CFV" ? "CFV (vendedor)" : p.layout} · {p.politicas.join(" · ") || "Sem política"}
                  </p>
                  {p.desdobramentos.map((d) => (
                    <BlocoDesdobramento key={d.numero} d={d} varios={p.desdobramentos.length > 1} />
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {pedidos.length > POR_PAGINA && (
        <DataTablePagination page={pagina} pageSize={POR_PAGINA} total={pedidos.length} onPageChange={setPagina} itemLabel="pedidos" />
      )}
    </div>
  );
}

function BlocoDesdobramento({ d, varios }: { d: Desdobramento; varios: boolean }) {
  const venda = pedidoVenda(d.numeroPedidoVenda);
  return (
    <section className="space-y-2">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {varios && <span className="font-semibold text-foreground">Desdobramento {d.numero}</span>}
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <FileText className="h-3.5 w-3.5" />
          {venda ? <>Pedido de venda <strong className="font-mono text-foreground">{venda}</strong></> : "Não virou pedido de venda"}
        </span>
        {d.notas.length > 0 && (
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <Receipt className="h-3.5 w-3.5" />
            NF <strong className="font-mono text-foreground">{d.notas.join(", ")}</strong>
          </span>
        )}
        {varios && <StatusTag status={d.status} />}
        <span className="text-muted-foreground">
          {contar(d.totais.itensCortados, "item cortado", "itens cortados")} de {d.totais.itens} ·{" "}
          <span className="font-semibold text-rose-700 dark:text-rose-400">{brl.format(d.totais.valorCortado)}</span>
        </span>
      </header>

      {d.motivoPedido && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          <strong>Motivo do pedido:</strong> {d.motivoPedido}
        </p>
      )}

      {/* Desktop: tabela compacta. */}
      <div className="hidden overflow-x-auto rounded-lg border bg-card sm:block">
        <table className="w-full text-xs">
          <thead className="bg-muted/60 text-left text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-medium">Produto</th>
              <th className="px-4 py-2.5 font-medium">Política</th>
              <th className="px-4 py-2.5 text-right font-medium">Solic.</th>
              <th className="px-4 py-2.5 text-right font-medium">Atend.</th>
              <th className="px-4 py-2.5 text-right font-medium">Cortada</th>
              <th className="px-4 py-2.5 text-right font-medium">Pç. unit.</th>
              <th className="px-4 py-2.5 text-right font-medium">Valor cortado</th>
              <th className="px-4 py-2.5 font-medium">Motivo</th>
            </tr>
          </thead>
          <tbody>
            {d.itens.map((i, idx) => (
              <LinhaItem key={`${i.codProduto}-${idx}`} i={i} />
            ))}
          </tbody>
        </table>
      </div>

      {/* Celular: um cartão por item. */}
      <ul className="space-y-2 sm:hidden">
        {d.itens.map((i, idx) => {
          const cortado = itemCortado(i);
          return (
            <li
              key={`${i.codProduto}-${idx}`}
              className={cn("rounded-lg border p-3 text-xs", cortado ? "border-rose-200 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/30" : "bg-card text-muted-foreground")}
            >
              <div className="flex items-start justify-between gap-2">
                <span className={cn("min-w-0 font-medium", cortado && "text-foreground")}>{i.descricao}</span>
                <StatusTag status={i.statusAtendimento} />
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Cód. {i.codProduto}{i.ean ? ` · EAN ${i.ean}` : ""}
              </p>
              <p className="mt-1.5 tabular-nums">
                Pediu <strong>{num.format(i.qtdSolicitada)}</strong> · atendido <strong>{num.format(i.qtdAtendida)}</strong>
                {cortado && <> · cortou <strong className="text-rose-700 dark:text-rose-400">{num.format(i.qtdCortada)}</strong></>}
              </p>
              {cortado && (
                <p className="mt-1 text-rose-800 dark:text-rose-300">
                  {motivoDoCorte(i)} · <span className="font-semibold">{brl.format(valorCortado(i))}</span>
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function LinhaItem({ i }: { i: ItemPedido }) {
  const cortado = itemCortado(i);
  return (
    <tr className={cn("border-t align-top", cortado ? "bg-rose-50/70 dark:bg-rose-950/30" : "text-muted-foreground")}>
      <td className="px-4 py-2.5">
        <span className={cn("block max-w-[22rem] truncate font-medium", cortado && "text-foreground")} title={i.descricao}>
          {i.descricao}
        </span>
        <span className="block text-[11px] text-muted-foreground">
          Cód. {i.codProduto}{i.ean ? ` · EAN ${i.ean}` : ""}{i.fabricante ? ` · ${i.fabricante}` : ""}
        </span>
      </td>
      <td className="max-w-[14rem] truncate px-4 py-2.5" title={i.politica}>
        {i.politica || <span className="italic">Sem política</span>}
      </td>
      <td className="px-4 py-2.5 text-right tabular-nums">{num.format(i.qtdSolicitada)}</td>
      <td className="px-4 py-2.5 text-right tabular-nums">{num.format(i.qtdAtendida)}</td>
      <td className={cn("px-4 py-2.5 text-right tabular-nums", cortado && "font-semibold text-rose-700 dark:text-rose-400")}>
        {cortado ? num.format(i.qtdCortada) : "—"}
      </td>
      <td className="px-4 py-2.5 text-right tabular-nums">{brl.format(i.precoUnitario)}</td>
      <td className={cn("px-4 py-2.5 text-right tabular-nums", cortado && "font-semibold text-rose-700 dark:text-rose-400")}>
        {cortado ? brl.format(valorCortado(i)) : "—"}
      </td>
      <td className="px-4 py-2.5">{cortado ? <span className="text-rose-800 dark:text-rose-300">{motivoDoCorte(i)}</span> : "—"}</td>
    </tr>
  );
}
