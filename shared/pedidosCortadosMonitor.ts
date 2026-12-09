/**
 * Comercial → Pedidos Cortados → **Monitoramento por política** — regras puras, valendo no servidor
 * (o job que consulta a API e decide o que avisar) e no navegador (validação do formulário e o
 * cartão do alerta em tela). Ver docs/pedidos-cortados-handoff.md.
 *
 * O painel responde "o que aconteceu com ESTE cliente"; o monitoramento responde o contrário:
 * "algum pedido destas políticas foi cortado agora?". A mesma regra de pedido do painel decide o que
 * é corte total ou parcial (`agruparPedidos`/`statusDosItens`) — o alerta não tem uma cópia dela.
 *
 * ⚠️ Corte é ACONTECIMENTO, não condição: cada pedido é avisado UMA vez (o servidor guarda o que já
 * avisou). É o oposto dos alertas de pedido travado e CFV, que ficam acesos enquanto a situação dura.
 */

import { normalizarAgenda, type Agenda } from "./agenda";
import { formatarCnpj } from "./cnpj";
import type { DiaIso } from "./datas";
import { ROTULO_STATUS, type OrigemPedido, type Pedido } from "./pedidosCortados";

/* ─────────────────────────────────────── Regra ─────────────────────────────────────── */

/** Os dois tipos de corte que se pode monitorar (pedido 100% atendido nunca entra). */
export const TIPOS_CORTE = ["REJEITADO TOTAL", "PARCIAL"] as const;
export type TipoCorte = (typeof TIPOS_CORTE)[number];

/** O que um monitoramento olha. A agenda (dias + janela) é a de `shared/agenda.ts`. */
export interface RegraMonitor {
  /** Ids das políticas (`Id_PolCom` da POCOM) — a chave estável; o código é só o que se mostra. */
  politicaIds: number[];
  tipos: TipoCorte[];
}

export interface ConfigMonitor extends RegraMonitor, Agenda {
  nome: string;
  /** Usuários do portal que recebem o alerta em tela. */
  destinatarioIds: number[];
  /** Contatos/grupos de WhatsApp (base compartilhada `monarq_destino`). */
  destinoIds: number[];
}

/** Limites do formulário — o servidor confere os mesmos. */
export const NOME_MAX = 80;
export const POLITICAS_MAX = 100;

/**
 * O pedido entra no monitoramento quando o status dele é um dos tipos marcados e ALGUMA política
 * do pedido está na lista. As políticas do pedido incluem a do cabeçalho (`idPolComPedido`), então
 * o item rejeitado sem política (id 0) conta pela política do pedido.
 *
 * ⚠️ Por ID, não pelo código (out/2026): os números que o comercial conhece (88371, 88372) são ids
 * — a 1038 do Pescador já filtra assim —, e a 1ª versão comparando o código não achava nada.
 */
export function pedidoNaRegra(p: Pick<Pedido, "status" | "idPoliticas">, regra: RegraMonitor): boolean {
  if (p.status === "APROVADO" || !regra.tipos.includes(p.status)) return false;
  return p.idPoliticas.some((id) => regra.politicaIds.includes(id));
}

/** União das políticas de vários monitoramentos — UMA chamada à API atende todos eles. */
export function politicasDosMonitores(regras: readonly RegraMonitor[]): number[] {
  return Array.from(new Set(regras.flatMap((r) => r.politicaIds))).sort((a, b) => a - b);
}

/** Mensagem de erro da configuração, ou null quando ela vale. Mesma regra na tela e no servidor. */
export function problemaNoMonitor(c: ConfigMonitor): string | null {
  if (!c.nome.trim()) return "Dê um nome ao monitoramento.";
  if (c.politicaIds.length === 0) return "Escolha ao menos uma política.";
  if (c.tipos.length === 0) return "Escolha ao menos um tipo de corte.";
  const a = normalizarAgenda(c);
  if (a.diasSemana.length === 0) return "Marque ao menos um dia da semana.";
  if (a.horaInicio >= a.horaFim) return "O horário final precisa ser depois do inicial.";
  if (c.destinatarioIds.length === 0 && c.destinoIds.length === 0)
    return "Escolha quem é avisado: alguém em tela, um contato de WhatsApp, ou os dois.";
  return null;
}

/* ─────────────────────────────────────── Aviso ─────────────────────────────────────── */

/** O que se guarda e se mostra de um pedido cortado — o resumo, não os itens. */
export interface AvisoPedido {
  chave: string;
  dataPedido: DiaIso | null;
  origem: OrigemPedido;
  cnpj: string;
  razaoSocial: string;
  codigoPedidoCliente: string;
  estados: string[];
  politicas: string[];
  status: TipoCorte;
  itensCortados: number;
  valorCortado: number;
  /** O motivo mais frequente entre os itens cortados. */
  motivo: string | null;
}

/** Resumo de um pedido para o aviso. Cliente vem do 1º item (o pedido é de um CNPJ só, pela chave). */
export function avisoDoPedido(p: Pedido): AvisoPedido | null {
  if (p.status === "APROVADO") return null;
  const item = p.desdobramentos.flatMap((d) => d.itens).find((i) => i.razaoSocial) ?? p.desdobramentos[0]?.itens[0];
  return {
    chave: p.chave,
    dataPedido: p.dataPedido,
    origem: p.origem,
    cnpj: item?.cnpj ?? "",
    razaoSocial: item?.razaoSocial ?? "",
    codigoPedidoCliente: p.codigoPedidoCliente,
    estados: p.estados,
    politicas: p.politicas,
    status: p.status,
    itensCortados: p.totais.itensCortados,
    valorCortado: Math.round(p.totais.valorCortado * 100) / 100,
    motivo: p.motivos[0] ?? null,
  };
}

/** Os avisos de um monitoramento sobre os pedidos já agrupados. */
export function avisosDaRegra(pedidos: readonly Pedido[], regra: RegraMonitor): AvisoPedido[] {
  const avisos: AvisoPedido[] = [];
  for (const p of pedidos) {
    if (!pedidoNaRegra(p, regra)) continue;
    const a = avisoDoPedido(p);
    if (a) avisos.push(a);
  }
  return avisos;
}

/** Quantos pedidos a mensagem de WhatsApp lista por extenso; o resto vira "e mais N". */
export const PEDIDOS_POR_MENSAGEM = 10;

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Uma linha de identificação do pedido, igual no WhatsApp e no alerta em tela. */
export function descreverAviso(a: Pick<AvisoPedido, "codigoPedidoCliente" | "origem" | "status" | "politicas" | "valorCortado">): string {
  const pedido = a.origem === "CFV" ? `CFV ${a.codigoPedidoCliente}` : `Pedido ${a.codigoPedidoCliente}`;
  const politica = a.politicas.length ? ` · Pol. ${a.politicas.join(", ")}` : "";
  return `${pedido} · ${ROTULO_STATUS[a.status]}${politica} · ${brl.format(a.valorCortado)} cortados`;
}

/**
 * Mensagem ÚNICA por verificação (decisão do negócio, out/2026): uma mensagem por pedido arrisca o
 * bloqueio do número num dia de muitos cortes — a mesma lição do Monitor de Integrações.
 */
export function mensagemWhatsApp(nomeMonitor: string, avisos: readonly AvisoPedido[]): string {
  const n = avisos.length;
  const linhas = [
    `✂️ *Pedidos cortados — ${nomeMonitor}*`,
    n === 1 ? "1 pedido novo com corte:" : `${n} pedidos novos com corte:`,
  ];
  for (const a of avisos.slice(0, PEDIDOS_POR_MENSAGEM)) {
    linhas.push("");
    linhas.push(`• *${a.razaoSocial || "Cliente"}* (${formatarCnpj(a.cnpj)})`);
    linhas.push(`  ${descreverAviso(a)}`);
    if (a.motivo) linhas.push(`  Motivo: ${a.motivo}`);
  }
  const resto = n - PEDIDOS_POR_MENSAGEM;
  linhas.push("");
  linhas.push(
    resto > 0
      ? `E mais ${resto === 1 ? "1 pedido" : `${resto} pedidos`}. Veja em Comercial → Pedidos Cortados.`
      : "Detalhes em Comercial → Pedidos Cortados.",
  );
  return linhas.join("\n");
}

/**
 * Avisos que chegam a uma pessoa por mais de um monitoramento (o mesmo pedido em duas regras) viram
 * um só no alerta em tela. Mantém o primeiro (o mais recente, na ordem que o servidor manda).
 */
export function semRepetidos<T extends Pick<AvisoPedido, "chave" | "dataPedido">>(avisos: readonly T[]): T[] {
  const vistos = new Set<string>();
  return avisos.filter((a) => {
    const k = `${a.chave}|${a.dataPedido ?? ""}`;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

/** Quanto tempo os avisos ficam guardados (só servem para não avisar de novo e para o "hoje"). */
export const RETENCAO_AVISOS_DIAS = 7;
