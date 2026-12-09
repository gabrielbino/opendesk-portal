/**
 * Regras da CARGA dos pedidos do Pescador (consulta `pescador_pedidos`) — puras, sem banco nem API
 * (testadas em `server/pescadorPedidosCarga.test.ts`). O sync (`server/pescadorPedidosSync.ts`) só
 * executa o plano que sai daqui.
 *
 * O modelo é uma janela móvel de DIAS ÚTEIS guardada no portal, dia a dia:
 *   - cada carga busca os DOIS últimos dias úteis (o anterior, que fecha com o que o ERP mostra
 *     agora — inclusive faturamento feito depois —, e hoje), mais qualquer dia da janela que ainda
 *     não tenha sido carregado (VM fora do ar, API caída; na 1ª carga, a janela inteira);
 *   - os dias buscados são SUBSTITUÍDOS inteiros — o mesmo pedido volta a cada carga do dia, e um
 *     item que sumiu do pedido só some daqui se o dia for regravado, não atualizado;
 *   - o que sai da janela é apagado.
 *
 * Dia útil = segunda a sexta, a mesma régua da Triagem (feriado conta como dia útil sem pedidos).
 * Todo dia aqui é `DiaIso` do calendário de SP: quem chama passa `hojeSP()`, nunca a data da VM.
 */

import { diaDaSemana, somarDias, type DiaIso } from "./datas";
import { motivoDoItem } from "./pedidosEletronicos";

/** Tamanho da janela guardada, em dias úteis — o mesmo das colunas D1..D15 da Triagem. */
export const DIAS_UTEIS_JANELA = 15;

/** Quantos dos últimos dias úteis TODA carga rebusca: o anterior e o de hoje. */
export const DIAS_SEMPRE_REBUSCADOS = 2;

export function ehDiaUtil(dia: DiaIso): boolean {
  const s = diaDaSemana(dia);
  return s !== 0 && s !== 6;
}

/** Os últimos `n` dias úteis até `hoje` (inclusive, se for útil), do mais antigo ao mais recente. */
export function ultimosDiasUteis(hoje: DiaIso, n: number): DiaIso[] {
  const dias: DiaIso[] = [];
  let d = hoje;
  while (dias.length < n) {
    if (ehDiaUtil(d)) dias.push(d);
    d = somarDias(d, -1);
  }
  return dias.reverse();
}

export interface PlanoCarga {
  /** Primeiro dia da janela guardada: tudo antes dele é apagado. */
  inicioJanela: DiaIso;
  /** Intervalo pedido à API (uma chamada só). */
  de: DiaIso;
  ate: DiaIso;
  /** Dias úteis dentro de [de, ate] — todos são regravados, inclusive os que voltarem vazios. */
  dias: DiaIso[];
}

/**
 * O que esta carga busca e regrava. `carregados` = dias já gravados (a tabela de controle) — um
 * dia carregado SEM pedidos (feriado) também conta, senão seria rebuscado para sempre.
 *
 * Segunda-feira: os dois últimos dias úteis são sexta e segunda. Sábado (Atualizar fora do
 * expediente): quinta e sexta.
 */
export function planoDaCarga(hoje: DiaIso, carregados: ReadonlySet<DiaIso>): PlanoCarga {
  const janela = ultimosDiasUteis(hoje, DIAS_UTEIS_JANELA);
  const obrigatorios = janela.slice(-DIAS_SEMPRE_REBUSCADOS);
  const faltantes = janela.filter((d) => !carregados.has(d));
  const alvo = new Set([...obrigatorios, ...faltantes]);
  const de = janela.find((d) => alvo.has(d))!;
  const ate = janela[janela.length - 1];
  return { inicioJanela: janela[0], de, ate, dias: janela.filter((d) => d >= de) };
}

/* ─── Políticas da carga ──────────────────────────────────────────────────────────────────── */

/**
 * Os ids de política de um texto como o parâmetro guarda ("88371, 88372"): sem repetição, em ordem
 * numérica. Entrada que não é id (texto, vazio) fica de fora — ela não filtraria nada na consulta.
 */
export function idsDePoliticas(texto: string): number[] {
  const ids = new Set<number>();
  for (const parte of texto.split(",")) {
    const t = parte.trim();
    if (/^\d+$/.test(t)) ids.add(Number(t));
  }
  return Array.from(ids).sort((a, b) => a - b);
}

/**
 * Forma canônica da lista de políticas, gravada no controle de cada dia carregado. Canônica para
 * "88372, 88371" e "88371,88372" serem a MESMA carga — senão reordenar o parâmetro recarregaria
 * a janela à toa.
 */
export function assinaturaPoliticas(texto: string): string {
  return idsDePoliticas(texto).join(",");
}

/**
 * Dias que contam como carregados para ESTA lista de políticas. Um dia carregado com outra lista
 * (ou sem a marca, de antes dela existir) volta a ser buscado: incluir uma política só nos dias
 * recentes deixaria a janela metade com ela e metade sem, e os números pareceriam certos.
 */
export function diasCarregados(
  controle: readonly { dia: string; politicas: string | null }[],
  assinatura: string,
): Set<DiaIso> {
  return new Set(controle.filter((c) => c.politicas === assinatura).map((c) => String(c.dia).slice(0, 10)));
}

/* ─── Linha da consulta (já normalizada em `server/erpQueries.ts`) ─────────────────────── */

export interface PedidoApiLinha {
  dataPedido: DiaIso | null;
  cnpjCliente: string | null;
  codigoPedidoCliente: string | null;
  numeroDesdobramento: number;
  numeroPedidoVenda: string;
  valorTotalPedido: number | null;
  motivoRejeicaoPedido: string | null;
  codInterno: string;
  ean: string | null;
  descricao: string | null;
  fabricante: string | null;
  politica: string | null;
  idPolCom: number | null;
  qtdSolicitada: number;
  qtdAtendida: number;
  statusAtendimento: string | null;
  motivoRejeicaoItem: string | null;
  precoUnitarioPedido: number | null;
  descontoPedidoPerc: number | null;
  valorTotalItemPedido: number | null;
  valorAtendidoItem: number | null;
  numeroNota: string | null;
  qtdFaturada: number;
}

/* `motivoDoItem` mora em `shared/pedidosEletronicos.ts` desde out/2026 (2º consumidor: os Pedidos
   Cortados do Comercial). */

/** Chave natural do pedido — a do UNIQUE de `pescador_pedidos`. */
export function chaveDoPedido(l: Pick<PedidoApiLinha, "cnpjCliente" | "codigoPedidoCliente" | "numeroDesdobramento">): string {
  return `${l.cnpjCliente ?? ""}|${l.codigoPedidoCliente ?? ""}|${l.numeroDesdobramento}`;
}

export interface PedidoAgrupado {
  chave: string;
  cabecalho: Pick<
    PedidoApiLinha,
    | "dataPedido"
    | "cnpjCliente"
    | "codigoPedidoCliente"
    | "numeroDesdobramento"
    | "numeroPedidoVenda"
    | "valorTotalPedido"
    | "motivoRejeicaoPedido"
  > & { dataPedido: DiaIso };
  itens: Array<PedidoApiLinha & { motivoRejeicaoItem: string | null }>;
}

/**
 * Linhas achatadas (pedido × item) → pedidos com itens. Descarta, contando, o que não pode ser
 * gravado: sem chave (nem CNPJ nem nº do cliente) ou com dia fora dos dias regravados — fim de
 * semana, ou fora do intervalo pedido. Gravar um dia que não está no plano o deixaria fora da
 * substituição da próxima carga, e ele duplicaria.
 */
export function agruparEmPedidos(linhas: readonly PedidoApiLinha[], dias: readonly DiaIso[]) {
  const permitidos = new Set(dias);
  const pedidos = new Map<string, PedidoAgrupado>();
  let semChave = 0;
  let foraDosDias = 0;
  for (const l of linhas) {
    if (!l.cnpjCliente && !l.codigoPedidoCliente) {
      semChave++;
      continue;
    }
    if (!l.dataPedido || !permitidos.has(l.dataPedido)) {
      foraDosDias++;
      continue;
    }
    const chave = chaveDoPedido(l);
    let p = pedidos.get(chave);
    if (!p) {
      p = {
        chave,
        cabecalho: {
          dataPedido: l.dataPedido,
          cnpjCliente: l.cnpjCliente,
          codigoPedidoCliente: l.codigoPedidoCliente,
          numeroDesdobramento: l.numeroDesdobramento,
          numeroPedidoVenda: l.numeroPedidoVenda,
          valorTotalPedido: l.valorTotalPedido,
          motivoRejeicaoPedido: l.motivoRejeicaoPedido,
        },
        itens: [],
      };
      pedidos.set(chave, p);
    }
    p.itens.push({ ...l, motivoRejeicaoItem: motivoDoItem(l) });
  }
  return { pedidos: Array.from(pedidos.values()), semChave, foraDosDias };
}
