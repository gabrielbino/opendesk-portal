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
import type { AbrirPedido, GrupoPedido } from "./tipos";

/** Visão POR PEDIDO: um grupo por pedido; aberto, lista os itens (do recorte) daquele pedido. */
export default function PedidosPorPedido({
  grupos,
  filtros,
  onAbrirPedido,
}: {
  grupos: GrupoPedido[];
  /** O recorte da lista — o pedido aberto mostra só os itens dentro dele, como a contagem diz. */
  filtros: FiltrosPedidos;
  onAbrirPedido: AbrirPedido;
}) {
  const [abertos, setAbertos] = useState<Set<number>>(new Set());
  const alternar = (k: number) =>
    setAbertos((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <div className="space-y-2">
      {grupos.map((g) => {
        const numero = numeroDoPedido(g.numeroPedidoVenda);
        return (
          <GrupoExpansivel
            key={g.pedidoId}
            aberto={abertos.has(g.pedidoId)}
            onToggle={() => alternar(g.pedidoId)}
            titulo={
              <span className="font-mono">
                {numero === "—" ? `Pedido do cliente ${g.codigoPedidoCliente ?? "—"}` : `Pedido ${numero}`}
              </span>
            }
            subtitulo={`${formatarDataBr(g.dataPedido ?? "")} · ${g.cnpjCliente ? formatarCnpj(g.cnpjCliente) : "—"}${g.recortado ? " · o filtro deixou itens deste pedido de fora" : ""}`}
            metricas={[
              { rotulo: "Itens", valor: intFmt(g.itens) },
              { rotulo: "Aprov.", valor: intFmt(g.aprovados), className: "text-emerald-600" },
              { rotulo: "Rejeit.", valor: intFmt(g.rejeitados), className: g.rejeitados ? "text-rose-600" : undefined },
            ]}
            selo={<StatusAtendimentoTag status={g.status} />}
            valor={brl(g.recortado ? g.valorRecorte : g.valorPedido)}
            valorNota={
              g.recortado
                ? `${brl(g.atendidoRecorte)} atendido · de ${brl(g.valorPedido)} no pedido`
                : `${brl(g.atendidoRecorte)} atendido`
            }
          >
            <LinhasDoGrupo filtros={filtros} grupo={{ tipo: "pedido", pedidoId: g.pedidoId }}>
              {(itens) => (
                <ListaDetalhe
                  vazio="Sem itens."
                  total={itens.length}
                  singular="item"
                  plural="itens"
                  cabecalho={[
                    ["Produto", "left"],
                    ["Sol.", "right"],
                    ["Atend.", "right"],
                    ["Status", "left"],
                    ["Motivo", "left"],
                    ["Pç líq.", "right"],
                    ["Solicitado", "right"],
                    ["Atendido", "right"],
                  ]}
                  linhas={itens.map((r) => [
                    `${r.codInterno} · ${r.descricao ?? ""}`,
                    intFmt(r.qtdSolicitada),
                    intFmt(r.qtdAtendida),
                    r.statusAtendimento ?? "—",
                    r.motivoRejeicaoItem ?? "—",
                    brl(r.precoUnitarioPedido),
                    brl(r.valorTotalItemPedido),
                    brl(r.valorAtendidoItem),
                  ])}
                  onLinha={(i) => onAbrirPedido(itens[i]!)}
                  rotuloLinha={(i) => `Abrir o produto ${itens[i]!.codInterno} neste pedido`}
                />
              )}
            </LinhasDoGrupo>
          </GrupoExpansivel>
        );
      })}
    </div>
  );
}
