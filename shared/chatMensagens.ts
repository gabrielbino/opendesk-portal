/**
 * **Como a conversa se organiza na tela** — as regras puras por trás dos balões do chat.
 *
 * Duas decisões, e as duas são de LEITURA, não de dados: quando duas mensagens seguidas formam um
 * bloco (avatar e nome só na primeira) e quando entra um separador de dia. Vivem aqui, e não dentro
 * do componente, porque erram em silêncio: um agrupamento errado não quebra a tela, só faz sumir o
 * nome de quem falou — e ninguém percebe olhando o print de uma conversa de uma pessoa só.
 */
import { diaSP } from "./datas";

/**
 * Janela em que mensagens seguidas da mesma pessoa contam como **um bloco**.
 *
 * Cinco minutos é o que separa "continuou a frase" de "voltou ao assunto depois": no primeiro caso
 * repetir avatar e nome é ruído, no segundo o intervalo é informação.
 */
export const JANELA_DE_GRUPO_MS = 5 * 60_000;

/** O mínimo que uma mensagem precisa ter para ser agrupada — o resto da tela não importa aqui. */
export interface MensagemAgrupavel {
  senderId: number;
  senderRole: string;
  createdAt: number;
}

/**
 * Duas datas caem no MESMO dia do calendário de São Paulo? Era "no fuso de quem está lendo"; passou
 * ao calendário do negócio (set/2026) como o resto do portal — a mesma conversa não pode ter o
 * separador de dia num lugar para um e noutro para outro.
 */
export function mesmoDia(a: number, b: number): boolean {
  return diaSP(a) === diaSP(b);
}

/** Esta mensagem continua o bloco da anterior? */
export function mesmoGrupo(
  anterior: MensagemAgrupavel | undefined,
  atual: MensagemAgrupavel,
): boolean {
  if (!anterior) return false;
  /* Mensagem de sistema quebra o bloco: ela é um marco no meio da conversa, e emendar o que vem
     depois no que veio antes esconderia justamente o que ela separa. */
  if (anterior.senderRole === "system" || atual.senderRole === "system") return false;
  if (anterior.senderId !== atual.senderId) return false;
  /* ⚠️ Virou o dia = bloco novo, mesmo dentro dos 5 minutos (23:59 → 00:01). Senão a primeira
     mensagem embaixo do separador "Hoje" apareceria sem avatar e sem nome, pendurada no bloco de
     ontem — o separador diz "começou outro dia" e o balão diria "é continuação". */
  if (!mesmoDia(anterior.createdAt, atual.createdAt)) return false;
  return atual.createdAt - anterior.createdAt < JANELA_DE_GRUPO_MS;
}

/** Um dia de conversa: o instante que dá o rótulo ("Hoje", "12 de setembro") e o que foi dito. */
export interface DiaDaConversa<T> {
  inicio: number;
  mensagens: T[];
}

/**
 * Fatia a conversa em dias, **preservando a ordem**.
 *
 * A tela precisa disto como SEÇÕES, e não como um "põe um separador antes desta mensagem": o
 * rótulo do dia gruda no topo enquanto aquele dia rola, e um elemento `sticky` só gruda dentro do
 * pai dele — pendurado na mensagem, ele sumiria assim que ela passasse, que é o oposto do que se
 * quer de um marcador de dia.
 */
export function agruparPorDia<T extends MensagemAgrupavel>(mensagens: T[]): DiaDaConversa<T>[] {
  const dias: DiaDaConversa<T>[] = [];
  for (const msg of mensagens) {
    const atual = dias[dias.length - 1];
    if (atual && mesmoDia(atual.inicio, msg.createdAt)) atual.mensagens.push(msg);
    else dias.push({ inicio: msg.createdAt, mensagens: [msg] });
  }
  return dias;
}
