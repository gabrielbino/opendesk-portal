import { useState } from "react";

import { formatarCnpj } from "@shared/cnpj";
import { formatarDataBr } from "@shared/datas";
import type { FiltrosPedidos } from "@shared/pescadorPedidos";
import { brl, intFmt } from "../formatos";
import ListaDetalhe from "../ListaDetalhe";
import { numeroDoPedido } from "../PedidoDetalhe";
import GrupoExpansivel from "./GrupoExpansivel";
import LinhasDoGrupo from "./LinhasDoGrupo";
import StatusAtendimentoTag from "./StatusAtendimentoTag";
import type { AbrirPedido, GrupoItem } from "./tipos";

/** Visão POR ITEM: um grupo por SKU × status × motivo; aberto, lista os pedidos do grupo. */
export default function PedidosPorItem({
  grupos,
  filtros,
  onAbrirPedido,
}: {
  grupos: GrupoItem[];
  /** O recorte da lista — o detalhe de um grupo aberto respeita os mesmos filtros. */
  filtros: FiltrosPedidos;
  onAbrirPedido: AbrirPedido;
}) {
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const alternar = (k: string) =>
    setAbertos((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <div className="space-y-2">
      {grupos.map((g) => (
        <GrupoExpansivel
          key={g.chave}
          aberto={abertos.has(g.chave)}
          onToggle={() => alternar(g.chave)}
          titulo={
            <>
              <span className="font-mono text-sky-700">{g.cod}</span> {g.descricao}
            </>
          }
          subtitulo={`${g.fabricante ?? "—"} · ${g.politica ?? "—"} · EAN ${g.ean ?? "—"}`}
          metricas={[
            { rotulo: "Pedidos", valor: intFmt(g.pedidos) },
            { rotulo: "Solicit.", valor: intFmt(g.qtdSolicitada) },
            {
              rotulo: "Atend.",
              valor: intFmt(g.qtdAtendida),
              className: g.qtdAtendida < g.qtdSolicitada ? "text-rose-600" : "text-emerald-600",
            },
          ]}
          selo={
            <>
              <StatusAtendimentoTag status={g.status} />
              {g.motivo && (
                <span className="min-w-0 max-w-full truncate rounded bg-rose-50 px-1.5 py-0.5 text-[10px] text-rose-600" title={g.motivo}>
                  {g.motivo}
                </span>
              )}
            </>
          }
          valor={brl(g.valor)}
          valorNota={`${brl(g.valorAtendido)} atendido`}
        >
          <LinhasDoGrupo filtros={filtros} grupo={{ tipo: "item", cod: g.cod, status: g.status, motivo: g.motivo }}>
            {(pedidos) => (
              <ListaDetalhe
                vazio="Sem pedidos."
                total={pedidos.length}
                singular="pedido"
                plural="pedidos"
                cabecalho={[
                  ["Data", "left"],
                  ["Pedido", "left"],
                  ["Loja (CNPJ)", "left"],
                  ["Sol.", "right"],
                  ["Atend.", "right"],
                  ["Pç líq.", "right"],
                  ["Solicitado", "right"],
                  ["Atendido", "right"],
                  ["Total do pedido", "right"],
                ]}
                linhas={pedidos.map((r) => [
                  formatarDataBr(String(r.dataPedido ?? "").slice(0, 10)),
                  numeroDoPedido(r.numeroPedidoVenda),
                  r.cnpjCliente ? formatarCnpj(r.cnpjCliente) : "—",
                  intFmt(r.qtdSolicitada),
                  intFmt(r.qtdAtendida),
                  brl(r.precoUnitarioPedido),
                  brl(r.valorTotalItemPedido),
                  brl(r.valorAtendidoItem),
                  brl(r.valorTotalPedido),
                ])}
                onLinha={(i) => onAbrirPedido(pedidos[i]!)}
                rotuloLinha={(i) => `Abrir o pedido ${numeroDoPedido(pedidos[i]!.numeroPedidoVenda)}`}
              />
            )}
          </LinhasDoGrupo>
        </GrupoExpansivel>
      ))}
    </div>
  );
}
