import {
  PARAMETROS_PADRAO,
  type CustosDigitados,
  type ParametrosPedido,
  type UnidadesDigitadas,
  type VisaoMapa,
} from "@shared/mapaCompras";

/**
 * Rascunho do pedido em montagem, no `localStorage` **por aba**: recarregar a página não perde o
 * trabalho. É conveniência de quem está montando — o pedido oficial sai pela exportação.
 *
 * Quantidade e custo são por código de produto (marcar e desmarcar fornecedores não apaga o que foi
 * digitado) e **por estado**: a visão Unificada não tem os seus — ela lê e grava nos rascunhos de SC
 * e RS, para o mesmo produto nunca ter duas quantidades diferentes para o mesmo estado conforme a
 * aba aberta. O rascunho "UN" guarda só o recorte (fornecedores, fabricantes) e os parâmetros.
 */
export interface Rascunho {
  fornecedores: string[];
  fabricantes: string[];
  parametros: ParametrosPedido;
  digitadas: UnidadesDigitadas;
  custos: CustosDigitados;
}

const chave = (v: VisaoMapa) => `mapa-compras:rascunho:${v}`;

export function lerRascunho(v: VisaoMapa): Rascunho {
  let salvo: Partial<Rascunho> | null = null;
  try {
    const cru = window.localStorage.getItem(chave(v));
    salvo = cru ? (JSON.parse(cru) as Partial<Rascunho>) : null;
  } catch {
    salvo = null;
  }
  const lista = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
  return {
    fornecedores: lista(salvo?.fornecedores),
    fabricantes: lista(salvo?.fabricantes),
    parametros: { ...PARAMETROS_PADRAO, ...(salvo?.parametros ?? {}) },
    digitadas: salvo?.digitadas ?? {},
    custos: salvo?.custos ?? {},
  };
}

export function gravarRascunho(v: VisaoMapa, r: Rascunho) {
  try {
    window.localStorage.setItem(chave(v), JSON.stringify(r));
  } catch {
    /* sem armazenamento (aba privada, bloqueio): o mapa funciona igual, só não lembra */
  }
}

/** Só as chaves cujo código está no conjunto — o resto é de outro fornecedor. */
export function doRecorte<V>(mapa: Record<number, V>, codigos: Set<number>): Record<number, V> {
  return Object.fromEntries(Object.entries(mapa).filter(([k]) => codigos.has(Number(k)))) as Record<number, V>;
}

/** Tudo MENOS os códigos do conjunto — "voltar às sugestões" age só no que está na tela. */
export function semOsCodigos<V>(mapa: Record<number, V>, codigos: Set<number>): Record<number, V> {
  return Object.fromEntries(Object.entries(mapa).filter(([k]) => !codigos.has(Number(k)))) as Record<number, V>;
}

/**
 * "Zerar sugestões": grava 0 por cima da sugestão nos códigos dados — o pedido começa do zero e a
 * pessoa digita só o que quer comprar. Quem chama passa só os produtos com quantidade, para o
 * produto que já estava em zero não ficar marcado como "linha alterada". O caminho de volta é o
 * "Voltar às sugestões" (`semOsCodigos`).
 */
export function comZeros(digitadas: UnidadesDigitadas, codigos: readonly number[]): UnidadesDigitadas {
  return { ...digitadas, ...Object.fromEntries(codigos.map((c) => [c, 0])) };
}

/** Liga/desliga um valor numa lista do rascunho (fornecedores, fabricantes). */
export const alternar = (lista: string[], v: string) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);
