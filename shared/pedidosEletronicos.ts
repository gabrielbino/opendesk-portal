/**
 * Regras de PEDIDO ELETRÔNICO que valem para mais de um painel — hoje o Pescador (aba Pedidos) e
 * os Pedidos Cortados (Comercial). Nasceu em `shared/pescadorPedidosCarga.ts` e subiu para cá no
 * segundo consumidor (out/2026), em vez de um módulo importar do outro.
 */

/** Os três estados de atendimento de um item, exatamente como as consultas 1038 e 1043 os devolvem. */
export type StatusAtendimento = "APROVADO" | "PARCIAL" | "REJEITADO TOTAL";

/**
 * Motivo de rejeição gravado no ITEM. O ERP deixa o item sem motivo quando o pedido inteiro é
 * recusado ("NAO ATINGIU VALOR MINIMO") — aí o motivo é o do pedido, e sem herdá-lo o filtro e os
 * chips de motivo não enxergariam a maior parte das rejeições (4.302 de 4.311 itens nos 15 dias
 * medidos em set/2026).
 *
 * ⚠️ Herda SÓ no rejeitado total. Item aprovado ou parcial num pedido com motivo NÃO herda: medido,
 * 8 itens aprovados estavam em pedidos com motivo ("ERRO DE DIGITAÇÃO") — o motivo não é deles.
 */
export function motivoDoItem(linha: {
  statusAtendimento: string | null;
  motivoRejeicaoItem: string | null;
  motivoRejeicaoPedido: string | null;
}): string | null {
  if (linha.motivoRejeicaoItem) return linha.motivoRejeicaoItem;
  if (linha.statusAtendimento === "REJEITADO TOTAL") return linha.motivoRejeicaoPedido;
  return null;
}
