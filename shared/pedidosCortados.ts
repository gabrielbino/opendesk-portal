/**
 * Gestão de Negócios → Comercial → **Pedidos Cortados** — regras puras, valendo no navegador (a
 * tela agrupa, filtra e soma sem ida ao servidor) e no servidor (a exportação refaz a MESMA conta
 * sobre os mesmos dados). Ver docs/pedidos-cortados-handoff.md.
 *
 * Fonte: consulta `pedidos_cortados` / 1043 — uma linha por item, só de pedidos que tiveram alguma
 * rejeição (parcial ou total), com TODOS os itens desses pedidos.
 */

import { diaSP, fimDoDia, inicioDoDia, somarDias, type DiaIso } from "./datas";
import { motivoDoItem, type StatusAtendimento } from "./pedidosEletronicos";

/* ─────────────────────────────────────── Contrato da linha ─────────────────────────────────────── */

export type OrigemPedido = "ELETRONICO" | "CFV";
export type UfPedido = "SC" | "RS" | "OUTRO";

/** Uma linha da 1043, já normalizada pela borda (`server/erpQueries.ts`). */
export interface ItemPedido {
  dataPedido: DiaIso | null;
  estado: UfPedido;
  cnpj: string;
  razaoSocial: string;
  grupoCliente: string;
  origem: OrigemPedido;
  layout: string;
  /** Nº do pedido no arquivo do cliente (no CFV, o nº do pedido do vendedor). */
  codigoPedidoCliente: string;
  numeroDesdobramento: number;
  /** Nº do pedido de venda no ERP; "0" quando o pedido não virou venda. */
  numeroPedidoVenda: string;
  motivoRejeicaoPedido: string | null;
  codProduto: number;
  ean: string;
  descricao: string;
  fabricante: string;
  /** Política do ITEM; 0 quando o item chegou sem política (é informação, não ausência). */
  idPolCom: number | null;
  /**
   * Id da política do CABEÇALHO do pedido — só a consulta por política traz (`ID_POLCOM_PEDIDO`);
   * na busca por CNPJ é null. É o que identifica a política do item rejeitado com id 0.
   */
  idPolComPedido: number | null;
  politica: string;
  qtdSolicitada: number;
  qtdAtendida: number;
  qtdCortada: number;
  statusAtendimento: StatusAtendimento;
  motivoRejeicaoItem: string | null;
  precoUnitario: number;
  descontoPerc: number;
  valorSolicitado: number;
  valorAtendido: number;
  numeroNota: string | null;
  qtdFaturada: number;
}

/* ─────────────────────────────────────── Período ─────────────────────────────────────── */

/**
 * **Janela da busca: o dia vigente + `DIAS_PARA_TRAS` dias anteriores** (decisão do negócio,
 * out/2026 — painel operacional, para o caso de agora, e a consulta não pesa). Trocar a janela é
 * mudar só este número: calendário, atalhos, validação da tela e do servidor leem daqui.
 *
 * ⚠️ É uma janela ANCORADA em hoje, não um tamanho máximo: um intervalo curto lá em agosto também
 * é recusado. Medido (out/2026): a consulta aguentaria mais (90 dias da ALFA em ~1,5s) — o limite
 * é de propósito do painel, não de capacidade.
 */
export const DIAS_PARA_TRAS = 7;

/** Primeiro dia que a busca aceita, contado do dia vigente em São Paulo. */
export const primeiroDiaPermitido = (hoje: DiaIso): DiaIso => somarDias(hoje, -DIAS_PARA_TRAS);

/**
 * Atalhos do seletor de período — todos dentro da janela, por construção (oferecer um atalho que a
 * própria tela recusa é pior que não oferecer). Contados em dias de calendário de SP.
 */
export const PRESETS_PERIODO_PEDIDOS: readonly { rotulo: string; intervalo: (agora: number) => { de: number; ate: number } }[] = [
  { rotulo: "Hoje", diasAtras: 0 },
  { rotulo: "Ontem e hoje", diasAtras: 1 },
  { rotulo: `Últimos ${DIAS_PARA_TRAS} dias e hoje`, diasAtras: DIAS_PARA_TRAS },
].map(({ rotulo, diasAtras }) => ({
  rotulo,
  intervalo: (agora: number) => {
    const hoje = diaSP(agora);
    return { de: inicioDoDia(somarDias(hoje, -diasAtras)), ate: fimDoDia(hoje) };
  },
}));

/** Mensagem de erro do período, ou null quando ele vale. Mesma regra na tela e no servidor. */
export function problemaNoPeriodo(de: DiaIso, ate: DiaIso, hoje: DiaIso): string | null {
  if (ate < de) return "A data final é anterior à inicial.";
  if (ate > hoje) return "A data final não pode ser no futuro.";
  const primeiro = primeiroDiaPermitido(hoje);
  if (de < primeiro) {
    const [, m, d] = primeiro.split("-");
    return `A busca vai até ${DIAS_PARA_TRAS} dias para trás (a partir de ${d}/${m}).`;
  }
  return null;
}

/* ─────────────────────────────────────── Itens ─────────────────────────────────────── */

/** O item teve corte (rejeitado inteiro ou atendido abaixo do pedido). */
export const itemCortado = (i: Pick<ItemPedido, "statusAtendimento">) => i.statusAtendimento !== "APROVADO";

/** Motivo que o item exibe: o dele, ou o do pedido quando o pedido inteiro foi recusado. */
export const motivoExibido = (i: ItemPedido): string | null => motivoDoItem(i);

/** Rótulo de item cortado sem motivo nenhum (nem no item, nem herdado do pedido). */
export const SEM_MOTIVO = "Sem motivo informado";

/**
 * Motivo de um item CORTADO como chip e filtro o enxergam. Os dois leem daqui: se o chip contasse
 * "sem motivo" e o filtro procurasse só motivos preenchidos, clicar no chip daria lista vazia.
 */
export const motivoDoCorte = (i: ItemPedido): string => motivoExibido(i)?.trim() || SEM_MOTIVO;

/** Valor que deixou de ser atendido. */
export const valorCortado = (i: Pick<ItemPedido, "valorSolicitado" | "valorAtendido">) =>
  Math.max(0, i.valorSolicitado - i.valorAtendido);

/* ─────────────────────────────────────── Pedidos ─────────────────────────────────────── */

export type StatusPedido = StatusAtendimento;

export const ROTULO_STATUS: Record<StatusPedido, string> = {
  "REJEITADO TOTAL": "Rejeitado total",
  PARCIAL: "Parcial",
  APROVADO: "Atendido",
};

/**
 * Status do pedido (ou do desdobramento) a partir dos itens: todos rejeitados = rejeitado total;
 * todos atendidos = atendido; qualquer mistura = parcial. Lista vazia não acontece na prática
 * (a consulta é por item) e conta como atendido.
 */
export function statusDosItens(itens: readonly Pick<ItemPedido, "statusAtendimento">[]): StatusPedido {
  if (itens.length > 0 && itens.every((i) => i.statusAtendimento === "REJEITADO TOTAL")) return "REJEITADO TOTAL";
  if (itens.every((i) => i.statusAtendimento === "APROVADO")) return "APROVADO";
  return "PARCIAL";
}

export interface Totais {
  itens: number;
  itensCortados: number;
  valorSolicitado: number;
  valorAtendido: number;
  valorCortado: number;
}

function totaisDe(itens: readonly ItemPedido[]): Totais {
  const t: Totais = { itens: 0, itensCortados: 0, valorSolicitado: 0, valorAtendido: 0, valorCortado: 0 };
  for (const i of itens) {
    t.itens++;
    if (itemCortado(i)) t.itensCortados++;
    t.valorSolicitado += i.valorSolicitado;
    t.valorAtendido += i.valorAtendido;
    t.valorCortado += valorCortado(i);
  }
  return t;
}

/** Um desdobramento do pedido: o que o ERP separou num pedido de venda próprio. */
export interface Desdobramento {
  numero: number;
  numeroPedidoVenda: string;
  motivoPedido: string | null;
  status: StatusPedido;
  notas: string[];
  itens: ItemPedido[];
  totais: Totais;
}

/** O pedido como o cliente o mandou — todos os desdobramentos juntos. */
export interface Pedido {
  chave: string;
  origem: OrigemPedido;
  codigoPedidoCliente: string;
  dataPedido: DiaIso | null;
  estados: UfPedido[];
  layout: string;
  politicas: string[];
  /** Ids das políticas do pedido: as dos itens (sem o 0) e a do cabeçalho, quando vier. */
  idPoliticas: number[];
  status: StatusPedido;
  /** Motivos dos itens cortados, do mais frequente para o menos. */
  motivos: string[];
  desdobramentos: Desdobramento[];
  totais: Totais;
}

/**
 * Chave do pedido: origem + CNPJ + nº do pedido do cliente. **Sem** o desdobramento de propósito —
 * a tela mostra o pedido completo, com os desdobramentos dentro. A origem entra porque o nº do CFV
 * (pedido do vendedor) e o nº do arquivo eletrônico são numerações diferentes que podem coincidir.
 */
export const chaveDoPedido = (i: Pick<ItemPedido, "origem" | "cnpj" | "codigoPedidoCliente">) =>
  `${i.origem}|${i.cnpj}|${i.codigoPedidoCliente}`;

const unicos = <T,>(xs: readonly T[]) => Array.from(new Set(xs));

function motivosPorFrequencia(itens: readonly ItemPedido[]): string[] {
  const conta = new Map<string, number>();
  for (const i of itens) {
    if (!itemCortado(i)) continue;
    const m = motivoDoCorte(i);
    conta.set(m, (conta.get(m) ?? 0) + 1);
  }
  return Array.from(conta.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"))
    .map(([m]) => m);
}

/**
 * Agrupa as linhas em pedidos, cada um com os seus desdobramentos, do mais recente para o mais
 * antigo. Dentro do desdobramento, os itens cortados vêm primeiro (são o assunto da tela).
 */
export function agruparPedidos(itens: readonly ItemPedido[]): Pedido[] {
  const porPedido = new Map<string, ItemPedido[]>();
  for (const i of itens) {
    const k = chaveDoPedido(i);
    const lista = porPedido.get(k);
    if (lista) lista.push(i);
    else porPedido.set(k, [i]);
  }

  const pedidos: Pedido[] = [];
  porPedido.forEach((lista, chave) => {
    const porDesdob = new Map<number, ItemPedido[]>();
    for (const i of lista) {
      const d = porDesdob.get(i.numeroDesdobramento);
      if (d) d.push(i);
      else porDesdob.set(i.numeroDesdobramento, [i]);
    }
    const desdobramentos: Desdobramento[] = Array.from(porDesdob.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([numero, its]) => ({
        numero,
        numeroPedidoVenda: its[0].numeroPedidoVenda,
        motivoPedido: its.find((i) => i.motivoRejeicaoPedido)?.motivoRejeicaoPedido ?? null,
        status: statusDosItens(its),
        notas: unicos(its.map((i) => i.numeroNota).filter((n): n is string => !!n)),
        itens: [...its].sort(
          (a, b) => Number(itemCortado(b)) - Number(itemCortado(a)) || a.descricao.localeCompare(b.descricao, "pt-BR"),
        ),
        totais: totaisDe(its),
      }));
    const primeiro = lista[0];
    const datas = lista.map((i) => i.dataPedido).filter((d): d is DiaIso => !!d).sort();
    pedidos.push({
      chave,
      origem: primeiro.origem,
      codigoPedidoCliente: primeiro.codigoPedidoCliente,
      dataPedido: datas[0] ?? null,
      estados: unicos(lista.map((i) => i.estado)),
      layout: primeiro.layout,
      politicas: unicos(lista.map((i) => i.politica).filter(Boolean)).sort((a, b) => a.localeCompare(b, "pt-BR")),
      idPoliticas: unicos(
        lista.flatMap((i) => [i.idPolCom, i.idPolComPedido]).filter((n): n is number => n != null && n > 0),
      ).sort((a, b) => a - b),
      status: statusDosItens(lista),
      motivos: motivosPorFrequencia(lista),
      desdobramentos,
      totais: totaisDe(lista),
    });
  });

  return pedidos.sort(
    (a, b) => (b.dataPedido ?? "").localeCompare(a.dataPedido ?? "") || b.codigoPedidoCliente.localeCompare(a.codigoPedidoCliente),
  );
}

/* ─────────────────────────────────────── Filtros ─────────────────────────────────────── */

export interface FiltrosPedidos {
  /** Vazio = todos. */
  status: StatusPedido[];
  estados: UfPedido[];
  /** Pedido entra se tiver ALGUM item cortado com um destes motivos. */
  motivos: string[];
  politicas: string[];
  /** Nº do pedido (cliente ou venda), código, EAN ou descrição de produto. */
  busca: string;
}

export const FILTROS_VAZIOS: FiltrosPedidos = { status: [], estados: [], motivos: [], politicas: [], busca: "" };

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function filtrarPedidos(pedidos: readonly Pedido[], f: FiltrosPedidos): Pedido[] {
  const termo = semAcento(f.busca.trim());
  return pedidos.filter((p) => {
    if (f.status.length && !f.status.includes(p.status)) return false;
    if (f.estados.length && !p.estados.some((e) => f.estados.includes(e))) return false;
    if (f.motivos.length && !p.motivos.some((m) => f.motivos.includes(m))) return false;
    if (f.politicas.length && !p.politicas.some((x) => f.politicas.includes(x))) return false;
    if (termo) {
      const naCabeca =
        semAcento(p.codigoPedidoCliente).includes(termo) ||
        p.desdobramentos.some((d) => d.numeroPedidoVenda.includes(termo));
      const nosItens = p.desdobramentos.some((d) =>
        d.itens.some(
          (i) => String(i.codProduto) === termo || i.ean.includes(termo) || semAcento(i.descricao).includes(termo),
        ),
      );
      if (!naCabeca && !nosItens) return false;
    }
    return true;
  });
}

/* ─────────────────────────────────────── Resumo ─────────────────────────────────────── */

export interface ResumoPedidos extends Totais {
  pedidos: number;
  rejeitadosTotal: number;
  parciais: number;
  /** % do valor solicitado que foi atendido; null sem valor solicitado. */
  percentualAtendido: number | null;
}

export function resumir(pedidos: readonly Pedido[]): ResumoPedidos {
  const r: ResumoPedidos = {
    pedidos: pedidos.length, rejeitadosTotal: 0, parciais: 0,
    itens: 0, itensCortados: 0, valorSolicitado: 0, valorAtendido: 0, valorCortado: 0, percentualAtendido: null,
  };
  for (const p of pedidos) {
    if (p.status === "REJEITADO TOTAL") r.rejeitadosTotal++;
    else if (p.status === "PARCIAL") r.parciais++;
    r.itens += p.totais.itens;
    r.itensCortados += p.totais.itensCortados;
    r.valorSolicitado += p.totais.valorSolicitado;
    r.valorAtendido += p.totais.valorAtendido;
    r.valorCortado += p.totais.valorCortado;
  }
  r.percentualAtendido = r.valorSolicitado > 0 ? (r.valorAtendido / r.valorSolicitado) * 100 : null;
  return r;
}

/** Motivos dos itens cortados com a contagem de itens, do mais frequente — os chips de motivo. */
export function contarMotivos(pedidos: readonly Pedido[]): { motivo: string; itens: number }[] {
  const conta = new Map<string, number>();
  for (const p of pedidos)
    for (const d of p.desdobramentos)
      for (const i of d.itens) {
        if (!itemCortado(i)) continue;
        const m = motivoDoCorte(i);
        conta.set(m, (conta.get(m) ?? 0) + 1);
      }
  return Array.from(conta.entries())
    .map(([motivo, itens]) => ({ motivo, itens }))
    .sort((a, b) => b.itens - a.itens || a.motivo.localeCompare(b.motivo, "pt-BR"));
}

/** Identificação do cliente da busca (todas as linhas são do mesmo CNPJ). */
export function clienteDaBusca(itens: readonly ItemPedido[]): { cnpj: string; razaoSocial: string; grupoCliente: string } | null {
  const i = itens.find((x) => x.razaoSocial) ?? itens[0];
  return i ? { cnpj: i.cnpj, razaoSocial: i.razaoSocial, grupoCliente: i.grupoCliente } : null;
}
