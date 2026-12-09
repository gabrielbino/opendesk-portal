/**
 * Quem pode VER um chamado.
 *
 * A regra já existia, mas só dentro da consulta da LISTA (`getAllTickets`): admin vê tudo, quem
 * tem grupo vê os chamados abertos por qualquer colega do mesmo grupo, e quem não tem grupo vê só
 * os próprios. O problema é que ela estava embutida no SQL da listagem, então tudo que busca um
 * chamado por id escapava dela — `tickets.getById`, `attachments.list`, `comments.list`. Bastava
 * pedir `ticketId: 1, 2, 3…` para ler chamado alheio, incluindo a URL dos anexos.
 *
 * Aqui ela vira regra pura, para a lista e o acesso direto responderem a MESMA pergunta. Uma
 * listagem que esconde e um `getById` que entrega não são duas funcionalidades: são uma
 * funcionalidade e um vazamento.
 */

export interface QuemPergunta {
  id: number;
  role: string;
  /** Grupo de acesso de quem pergunta. `null` = sem grupo. */
  groupId?: number | null;
}

export interface ChamadoAlvo {
  createdById: number;
  /** Grupo de acesso de QUEM ABRIU o chamado, não do chamado. */
  criadorGroupId?: number | null;
}

/**
 * Atenção: o critério é o grupo de quem ABRIU, e não o de quem está atribuído — é o que a consulta
 * da lista sempre fez (`inArray(tickets.createdById, membrosDoGrupo)`), e mudar isso aqui faria o
 * acesso direto mostrar chamado que a lista não mostra, ou o contrário. As duas pontas precisam
 * concordar, senão a tela volta a divergir do servidor.
 *
 * Nota: o responsável por um chamado de outro grupo NÃO ganha acesso por esta regra. É uma lacuna
 * herdada da listagem, registrada de propósito em vez de corrigida aqui de carona — ampliar quem vê
 * o quê é decisão do negócio, não efeito colateral de um conserto de vazamento.
 */
export function podeVerChamado(quem: QuemPergunta, chamado: ChamadoAlvo): boolean {
  if (quem.role === "admin") return true;
  if (chamado.createdById === quem.id) return true;
  /* Sem grupo, o alcance é só o que a própria pessoa abriu. Dois "sem grupo" não formam um grupo:
     `null === null` seria verdadeiro em JS e abriria os chamados de todos os sem-grupo entre si. */
  if (quem.groupId == null || chamado.criadorGroupId == null) return false;
  return quem.groupId === chamado.criadorGroupId;
}
