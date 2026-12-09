import { origemDaCampanha } from "@shared/portalCliente";
import { visitanteValido } from "@shared/portalClienteCampanha";

/**
 * Origem da campanha que trouxe a pessoa ao portal (`?o=nf` no QR do folheto da nota fiscal — ver
 * docs/divulgacao-folheto-nf.md).
 *
 * Guardada na `sessionStorage` ao abrir a tela, e não lida da URL na hora de criar a conta: entre o
 * QR e o "Criar acesso" a pessoa passa por várias etapas, e o parâmetro não sobrevive a um "Voltar
 * para entrar" nem a um recarregar em outra tela. Vale só para esta aba — campanha é sobre ESTA
 * visita, e não deve grudar no navegador para as próximas.
 */
const CHAVE = "portal-cliente:origem";

/**
 * Lê `?o=` da URL atual e guarda, se estiver no formato. Devolve a origem lida (`null` sem `?o=`
 * válido) — é o sinal de que a página abriu pelo link da campanha e a leitura deve ser contada.
 * Origem inválida não apaga a já guardada.
 */
export function guardarOrigemDaUrl(): string | null {
  const origem = origemDaCampanha(new URLSearchParams(window.location.search).get("o"));
  if (!origem) return null;
  try {
    sessionStorage.setItem(CHAVE, origem);
  } catch {
    /* Armazenamento bloqueado (aba anônima restrita): a conta só fica sem origem. */
  }
  return origem;
}

/** A origem guardada nesta aba, ou `undefined` quando não há (o campo é opcional na API). */
export function origemGuardada(): string | undefined {
  try {
    return origemDaCampanha(sessionStorage.getItem(CHAVE)) ?? undefined;
  } catch {
    return undefined;
  }
}

// ─── Aparelho (medidor de campanhas) ─────────────────────────────────────────

/*
  Identificador ANÔNIMO do aparelho, para o medidor contar pessoas e não cliques: quem recarrega a
  página dez vezes conta uma (shared/portalClienteCampanha.ts). Sorteado aqui, sem nada da pessoa.

  Na `localStorage`, ao contrário da origem: quem escaneia hoje e volta amanhã pelo mesmo QR é o
  mesmo aparelho, e contá-lo de novo inflaria as leituras. Com o armazenamento bloqueado vale até a
  página fechar (o cache do módulo), o que no pior caso conta a mesma pessoa duas vezes.
*/
const CHAVE_VISITANTE = "portal-cliente:visitante";
let visitanteDaPagina: string | null = null;

function sortearVisitante(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function visitanteDoAparelho(): string {
  if (visitanteDaPagina) return visitanteDaPagina;
  try {
    const salvo = visitanteValido(localStorage.getItem(CHAVE_VISITANTE));
    if (salvo) return (visitanteDaPagina = salvo);
    visitanteDaPagina = sortearVisitante();
    localStorage.setItem(CHAVE_VISITANTE, visitanteDaPagina);
  } catch {
    visitanteDaPagina ??= sortearVisitante();
  }
  return visitanteDaPagina;
}

/**
 * O que vai junto do pedido de código para o medidor: a origem desta aba e o aparelho. Sem campanha
 * nesta aba, nada — o pedido não é contado em campanha nenhuma.
 */
export function campanhaDaAba(): { origem?: string; visitante?: string } {
  const origem = origemGuardada();
  return origem ? { origem, visitante: visitanteDoAparelho() } : {};
}
