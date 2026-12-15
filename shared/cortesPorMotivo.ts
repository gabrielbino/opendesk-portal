/**
 * Detalhamento dos cortes de um layout em camadas (Pedidos por Layout → motivos → pedidos → itens).
 * Puro: recebe os itens cortados do período (pedidos_cortados_periodo) e devolve o que cada camada
 * mostra. Motivo é texto livre do ERP — agrupa pelo texto como vem, via `motivoDoCorte`.
 */
import {
  chaveDoPedido,
  itemCortado,
  motivoDoCorte,
  valorCortado,
  type ItemPedido,
} from "./pedidosCortados";

export type RegiaoCortes = "SC" | "RS" | "UNIFICADO";

export interface MotivoResumo {
  motivo: string;
  valorCortado: number;
  itens: number;
  pedidos: number;
}

export interface ItemCortadoDetalhe {
  codProduto: number;
  descricao: string;
  fabricante: string;
  qtdSolicitada: number;
  qtdAtendida: number;
  valorCortado: number;
  motivo: string;
}

export interface PedidoCortadoDetalhe {
  chave: string;
  dataPedido: string | null;
  cnpj: string;
  cliente: string;
  numero: string;
  origem: string;
  valorCortado: number;
  motivos: string[];
  itens: ItemCortadoDetalhe[];
}

export interface CortesDetalhe {
  totais: { valorCortado: number; itens: number; pedidos: number };
  motivos: MotivoResumo[];
  pedidos: PedidoCortadoDetalhe[];
  /** Havia mais pedidos que o limite; a lista traz os de maior valor cortado. */
  pedidosTruncados: boolean;
}

/** Limite de pedidos na camada 3 (os de maior valor cortado) — mantém a resposta leve. */
export const LIMITE_PEDIDOS_DETALHE = 300;

const norm = (s: string) => s.trim().toUpperCase();

export function detalharCortes(
  itens: readonly ItemPedido[],
  layout: string,
  regiao: RegiaoCortes,
  limite = LIMITE_PEDIDOS_DETALHE,
): CortesDetalhe {
  const alvo = norm(layout);
  const doLayout = itens.filter(
    (i) =>
      itemCortado(i) && norm(i.layout) === alvo && (regiao === "UNIFICADO" || i.estado === regiao),
  );

  const porMotivo = new Map<string, { valor: number; itens: number; pedidos: Set<string> }>();
  const porPedido = new Map<string, PedidoCortadoDetalhe>();

  for (const i of doLayout) {
    const motivo = motivoDoCorte(i);
    const valor = valorCortado(i);
    const chave = chaveDoPedido(i);

    const m = porMotivo.get(motivo) ?? { valor: 0, itens: 0, pedidos: new Set<string>() };
    m.valor += valor;
    m.itens++;
    m.pedidos.add(chave);
    porMotivo.set(motivo, m);

    let p = porPedido.get(chave);
    if (!p) {
      p = {
        chave,
        dataPedido: i.dataPedido,
        cnpj: i.cnpj,
        cliente: i.razaoSocial,
        numero: i.codigoPedidoCliente,
        origem: i.origem,
        valorCortado: 0,
        motivos: [],
        itens: [],
      };
      porPedido.set(chave, p);
    }
    p.valorCortado += valor;
    if (!p.motivos.includes(motivo)) p.motivos.push(motivo);
    p.itens.push({
      codProduto: i.codProduto,
      descricao: i.descricao,
      fabricante: i.fabricante,
      qtdSolicitada: i.qtdSolicitada,
      qtdAtendida: i.qtdAtendida,
      valorCortado: valor,
      motivo,
    });
  }

  const motivos: MotivoResumo[] = Array.from(porMotivo.entries())
    .map(([motivo, m]) => ({
      motivo,
      valorCortado: m.valor,
      itens: m.itens,
      pedidos: m.pedidos.size,
    }))
    .sort((a, b) => b.valorCortado - a.valorCortado || b.itens - a.itens);

  const todos = Array.from(porPedido.values()).sort((a, b) => b.valorCortado - a.valorCortado);
  for (const p of todos) p.itens.sort((a, b) => b.valorCortado - a.valorCortado);

  return {
    totais: {
      valorCortado: motivos.reduce((s, m) => s + m.valorCortado, 0),
      itens: doLayout.length,
      pedidos: todos.length,
    },
    motivos,
    pedidos: todos.slice(0, limite),
    pedidosTruncados: todos.length > limite,
  };
}
