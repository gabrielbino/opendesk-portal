/**
 * Serviço do PORTAL DO CLIENTE que fala com o ERP: cadastro pelo CNPJ (1052), lojas pagas por um
 * cliente pagador (`portal_cliente_lojas_pagador`) e a revalidação do acesso de uma conta a um
 * pagador. As regras puras moram em `shared/portalCliente.ts`.
 */

import { TRPCError } from "@trpc/server";

import {
  precisaRevalidar,
  situacaoDoPagador,
  type CadastroCliente,
} from "@shared/portalCliente";
import {
  espelharLojasDoPagador,
  getLojaDaConta,
  getPagadorPorId,
  gravarRevalidacaoPagador,
  listarPagadores,
  type Pagador,
  type Vinculo,
} from "./db/externo";
import { erpApiConfigurada } from "./erpApi";
import { fetchPortalClienteCadastro, fetchPortalClienteLojasPagador } from "./erpQueries";
import { avisarSeIgnorado, comEmailDeTeste, emailDeTeste } from "./portalClienteEmailTeste";

/**
 * Cache curto. Curto de propósito: o comercial corta um acesso trocando o e-mail no ERP, e a troca
 * tem de valer em minutos. Guarda também o "não achei", senão um CNPJ inexistente digitado várias
 * vezes iria à API a cada tentativa.
 */
const TTL_MS = 5 * 60_000;
const LIMITE_CACHE = 2_000;

function criarCache<K, V>() {
  const mapa = new Map<K, { at: number; valor: V }>();
  return async (chave: K, buscar: () => Promise<V>): Promise<V> => {
    const agora = Date.now();
    const guardado = mapa.get(chave);
    if (guardado && agora - guardado.at < TTL_MS) return guardado.valor;
    const valor = await buscar();
    mapa.set(chave, { at: agora, valor });
    /* Poda de carona: o mapa não cresce sem limite com chaves pedidas uma vez. */
    if (mapa.size > LIMITE_CACHE) {
      for (const [k, v] of Array.from(mapa.entries())) if (agora - v.at >= TTL_MS) mapa.delete(k);
    }
    return valor;
  };
}

const cacheCadastro = criarCache<string, CadastroCliente | null>();
const cacheLojas = criarCache<number, CadastroCliente[]>();

/**
 * Sem dados de exemplo, nem em desenvolvimento: um stub num fluxo de acesso seria uma porta aberta
 * se um dia vazasse para produção. Sem a API configurada, o portal do cliente não abre.
 */
export function exigirApi(): void {
  if (!erpApiConfigurada()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "O portal do cliente está indisponível no momento. Tente mais tarde.",
    });
  }
}

/**
 * Cadastro do CNPJ no ERP. No ambiente de desenvolvimento com `PORTAL_CLIENTE_EMAIL_TESTE`, o
 * e-mail de teste vale como se estivesse em todo cadastro (ver `server/portalClienteEmailTeste.ts`)
 * — aplicado AQUI, no ponto único, para valer igual no pedido de código e na revalidação.
 */
export async function buscarCadastro(cnpj: string): Promise<CadastroCliente | null> {
  exigirApi();
  avisarSeIgnorado();
  const cadastro = await cacheCadastro(cnpj, () => fetchPortalClienteCadastro(cnpj));
  return comEmailDeTeste(cadastro, emailDeTeste());
}

/** As lojas que o pagador paga, já limpas (`lojasDoPagador`). */
export async function buscarLojasDoPagador(codPagador: number): Promise<CadastroCliente[]> {
  exigirApi();
  return cacheLojas(codPagador, () => fetchPortalClienteLojasPagador(codPagador));
}

/**
 * Confere o acesso ao pagador contra o ERP, grava o resultado e, se segue ativo, refaz o espelho
 * das lojas (as novas aparecem, as que saíram do grupo saem).
 *
 * ⚠️ Falha da API **mantém o estado anterior** em vez de suspender: a revalidação existe para pegar
 * uma troca de e-mail no ERP, que é rara e lenta; trancar todos os clientes do lado de fora porque o
 * ERP caiu por uns minutos seria trocar um risco pequeno por um bloqueio geral. A prova de posse de
 * verdade — o código — não passa por aqui.
 */
export async function revalidarPagador(pagador: Pagador, agora: number): Promise<Pagador> {
  let cadastro: CadastroCliente | null;
  let lojas: CadastroCliente[];
  try {
    [cadastro, lojas] = await Promise.all([
      buscarCadastro(pagador.cnpj),
      buscarLojasDoPagador(pagador.codPagador),
    ]);
  } catch (erro) {
    console.warn(`[Portal do Cliente] Revalidação do pagador ${pagador.cnpj} adiada — API indisponível:`, String(erro));
    return pagador;
  }

  const decisao = situacaoDoPagador(pagador.emailCadastro, cadastro, lojas);
  await gravarRevalidacaoPagador(pagador.id, decisao, cadastro, agora);
  /* Suspenso: as lojas ficam como estavam — quem bloqueia é a situação do pagador (`lojaDaConta`). */
  if (decisao.situacao === "ativo") await espelharLojasDoPagador(pagador.contaId, pagador.id, lojas);

  return {
    ...pagador,
    ...(cadastro ? { razaoSocial: cadastro.razaoSocial, fantasia: cadastro.fantasia } : {}),
    situacao: decisao.situacao,
    motivoSuspensao: decisao.situacao === "suspenso" ? decisao.motivo : null,
    verificadoEm: agora,
  };
}

/** No login: confere todos os pagadores da conta, independentemente da idade da última conferência. */
export async function revalidarTodos(contaId: number, agora: number): Promise<void> {
  for (const p of await listarPagadores(contaId)) await revalidarPagador(p, agora);
}

/**
 * A loja pedida, se for da conta — com o pagador dela revalidado quando a última conferência passou
 * de 24 h. Revalidar refaz o espelho, então a loja é lida DE NOVO depois: se saiu do grupo no ERP,
 * deixa de ser da conta aqui mesmo.
 */
export async function lojaDaConta(
  contaId: number,
  cnpj: string,
  agora: number,
): Promise<{ loja: Vinculo; pagador: Pagador } | null> {
  let loja = await getLojaDaConta(contaId, cnpj);
  if (!loja) return null;
  let pagador = await getPagadorPorId(loja.pagadorId);
  if (!pagador) return null;

  if (precisaRevalidar(Number(pagador.verificadoEm), agora)) {
    pagador = await revalidarPagador(pagador, agora);
    loja = await getLojaDaConta(contaId, cnpj);
    if (!loja) return null;
    /* A loja pode ter passado para OUTRO pagador da mesma conta no espelho. */
    if (loja.pagadorId !== pagador.id) pagador = await getPagadorPorId(loja.pagadorId);
    if (!pagador) return null;
  }
  return { loja, pagador };
}
