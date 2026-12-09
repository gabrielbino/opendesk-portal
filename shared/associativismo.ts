/**
 * Regra PURA da reconciliação de "associativismo" (submódulo Comercial).
 *
 * Dado um CONJUNTO de grupos alvo (escopo consolidado), a lista de CNPJs de uma planilha e os
 * membros atuais da base (query 1019 `grupo_clientes_cnpj` — cada cliente em exatamente UM grupo),
 * classifica em baldes:
 *   - jaNoGrupo  : CNPJ na planilha e na base JÁ em ALGUM dos grupos selecionados (nenhuma ação).
 *   - aCadastrar : CNPJ na planilha, na base em um grupo FORA do escopo → entra no escopo
 *                  (carrega o `grupoAtual` = de onde ele sai; qual grupo do escopo recebe é decisão
 *                  do operador quando há mais de um selecionado).
 *   - aRemover   : CNPJ na base em ALGUM grupo do escopo, mas fora da planilha → remover.
 *   - semCadastro: CNPJ válido na planilha que NÃO existe na base → cadastrar o cliente no ERP.
 *   - invalidos  : o que a planilha trouxe e não é um CNPJ (dígito verificador não fecha).
 *
 * ⚠️ "Não está na 1019" = "não tem cadastro no ERP": no ERP todo cliente tem grupo — quem não
 * pertence a um grupo real fica num "… INDEPENDENTES" (10.460 clientes em out/2026), e a 1019 traz
 * esses também. Não existe cliente cadastrado SEM grupo que pudesse cair aqui por engano.
 *
 * Zero à esquerda: o Excel come os zeros de um CNPJ digitado como número (`09.327.200/0001-28` vira
 * `9327200000128`). Quando faltam dígitos, completa-se com zeros e o CNPJ é aceito se existir na
 * base OU se o dígito verificador fechar — e o item sai marcado (`corrigidoDe`), para a tela
 * destacar o que foi editado. Sem isso, o "sem cadastro" misturaria erro de digitação com cliente
 * novo, e o comercial tentaria cadastrar um CNPJ errado.
 *
 * Pura (sem IO) → testável e reutilizável (o servidor só busca a 1019 e chama isto).
 */

import { cnpjValido } from "./cnpj";

/** Remove tudo que não é dígito (CNPJ/CPF). "" se não sobrar dígito. */
export function normalizarCnpj(v: string | number | null | undefined): string {
  return String(v ?? "").replace(/\D/g, "");
}

/** Uma linha da base (1019): cliente → grupo. */
export type MembroGrupo = { cnpj: string; codGrupo: number; desGrupo: string };

/**
 * Um item classificado: CNPJ + o grupo em que ele está HOJE na base (null se não estiver em nenhum).
 * `corrigidoDe` = como veio na planilha, quando o portal completou os zeros à esquerda.
 */
export type ItemReconc = {
  cnpj: string;
  grupoAtualCod: number | null;
  grupoAtualDesc: string | null;
  corrigidoDe?: string;
};

export type Reconciliacao = {
  jaNoGrupo: ItemReconc[];
  aCadastrar: ItemReconc[];
  aRemover: ItemReconc[];
  /** Na planilha, CNPJ válido, sem cadastro no ERP. */
  semCadastro: ItemReconc[];
  /** Valores da planilha que não formam um CNPJ (como vieram, só dígitos). */
  invalidos: string[];
  /** Quantos CNPJs tiveram os zeros à esquerda completados. */
  corrigidos: number;
  /** Entradas distintas da planilha (válidas + inválidas). */
  totalPlanilha: number;
};

/**
 * Como um valor da planilha vira CNPJ. A ordem importa: estar na BASE vem antes do dígito
 * verificador — um cadastro antigo com CNPJ fora da regra existe e precisa casar, senão seria
 * apontado como inválido e o cliente ficaria fora do grupo.
 */
export function cnpjDaPlanilha(
  valor: string | number,
  naBase: (cnpj: string) => boolean,
): { cnpj: string; corrigidoDe?: string } | { invalido: string } | null {
  const d = normalizarCnpj(valor);
  if (!d) return null; // célula sem dígito (cabeçalho, vazio)
  if (d.length > 14) return { invalido: d };
  const cheio = d.padStart(14, "0");
  const corrigidoDe = cheio === d ? undefined : d;
  if (naBase(cheio) || cnpjValido(cheio)) return corrigidoDe ? { cnpj: cheio, corrigidoDe } : { cnpj: cheio };
  return { invalido: d };
}

export function reconciliar(input: {
  /** Conjunto de grupos alvo (escopo consolidado). */
  codGrupos: number[];
  cnpjsPlanilha: (string | number)[];
  membros: MembroGrupo[];
}): Reconciliacao {
  const alvo = new Set(input.codGrupos);
  // Mapa cnpj → grupo (1 grupo por cliente; o primeiro registro vence em caso de duplicado).
  const mapa = new Map<string, MembroGrupo>();
  for (const m of input.membros) {
    const cnpj = normalizarCnpj(m.cnpj);
    if (cnpj && !mapa.has(cnpj)) mapa.set(cnpj, { ...m, cnpj });
  }

  // Planilha normalizada + deduplicada (pelo CNPJ final: "9327200000128" e "09327200000128" são um só).
  const planilha = new Map<string, string | undefined>(); // cnpj → corrigidoDe
  const invalidos = new Set<string>();
  for (const v of input.cnpjsPlanilha) {
    const r = cnpjDaPlanilha(v, (c) => mapa.has(c));
    if (!r) continue;
    if ("invalido" in r) invalidos.add(r.invalido);
    else if (!planilha.has(r.cnpj) || planilha.get(r.cnpj) !== undefined) planilha.set(r.cnpj, r.corrigidoDe);
  }

  const jaNoGrupo: ItemReconc[] = [];
  const aCadastrar: ItemReconc[] = [];
  const semCadastro: ItemReconc[] = [];
  let corrigidos = 0;
  for (const [cnpj, corrigidoDe] of Array.from(planilha)) {
    if (corrigidoDe) corrigidos++;
    const extra = corrigidoDe ? { corrigidoDe } : {};
    const m = mapa.get(cnpj);
    if (!m) {
      semCadastro.push({ cnpj, grupoAtualCod: null, grupoAtualDesc: null, ...extra });
      continue;
    }
    const item: ItemReconc = { cnpj, grupoAtualCod: m.codGrupo, grupoAtualDesc: m.desGrupo, ...extra };
    if (alvo.has(m.codGrupo)) jaNoGrupo.push(item);
    else aCadastrar.push(item);
  }

  const aRemover: ItemReconc[] = [];
  for (const m of Array.from(mapa.values())) {
    if (alvo.has(m.codGrupo) && !planilha.has(m.cnpj)) {
      aRemover.push({ cnpj: m.cnpj, grupoAtualCod: m.codGrupo, grupoAtualDesc: m.desGrupo });
    }
  }

  const porCnpj = (a: ItemReconc, b: ItemReconc) => a.cnpj.localeCompare(b.cnpj);
  jaNoGrupo.sort(porCnpj);
  aCadastrar.sort(porCnpj);
  aRemover.sort(porCnpj);
  semCadastro.sort(porCnpj);

  return {
    jaNoGrupo,
    aCadastrar,
    aRemover,
    semCadastro,
    invalidos: Array.from(invalidos).sort(),
    corrigidos,
    totalPlanilha: planilha.size + invalidos.size,
  };
}
