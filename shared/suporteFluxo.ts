/**
 * Regras puras do **ciclo de vida do chamado** — quem pode encerrar, e quando há avaliação.
 *
 * Mora separado de `suporteIndicadores.ts` de propósito: lá são regras de MEDIÇÃO (o que já
 * aconteceu), aqui são regras de TRANSIÇÃO (o que pode acontecer). Compartilham só o vocabulário
 * de status.
 */
import { type StatusChamado } from "./suporteIndicadores";

/** O mínimo que as regras precisam saber de um chamado. */
export interface ChamadoParaFluxo {
  createdById: number;
  assignedToId: number | null;
}

/**
 * **Auto-atendimento**: quem abriu é quem atende.
 *
 * Acontece quando alguém do suporte registra a própria atividade ("abri para mim, só para ficar
 * registrado"). Não existe um terceiro para validar nem para avaliar — e avaliar a si mesmo, além
 * de não significar nada, entraria na **nota por atendente** dos indicadores como nota que a
 * pessoa deu a si mesma.
 *
 * Repare que a regra lê os DADOS (criador = responsável), não o papel. Um admin que abre chamado
 * para outro admin atender segue no fluxo normal, com validação e avaliação — é o que se espera.
 */
export function ehAutoAtendimento(chamado: ChamadoParaFluxo): boolean {
  return chamado.assignedToId != null && chamado.assignedToId === chamado.createdById;
}

/**
 * Status final quando o atendente marca o chamado como resolvido.
 *
 * No fluxo normal, "resolvido" é uma PROPOSTA: fica aguardando o solicitante validar. No
 * auto-atendimento não há a quem propor, então resolver **já é concluir** — senão o chamado
 * fica num limbo que ninguém pode destravar.
 */
export function statusAoResolver(chamado: ChamadoParaFluxo): StatusChamado {
  return ehAutoAtendimento(chamado) ? "Concluído" : "Resolvido / Aguardando Validação";
}

/** O chamado passa pela avaliação do solicitante? */
export function exigeAvaliacao(chamado: ChamadoParaFluxo): boolean {
  return !ehAutoAtendimento(chamado);
}

/**
 * Quem pode concluir: **somente o solicitante**, seja ele admin ou não.
 *
 * ⚠️ Até set/2026 a regra era "admin NÃO pode concluir", com a intenção certa (o atendente não
 * fecha em nome de quem pediu) mas a formulação errada: um chamado aberto POR um admin não podia
 * ser concluído por ninguém — nem por ele, que era o solicitante. Ficava preso em "Resolvido /
 * Aguardando Validação" para sempre, cutucando no aviso de pendências.
 */
export function podeConcluir(chamado: ChamadoParaFluxo, usuarioId: number): boolean {
  return chamado.createdById === usuarioId;
}

// ─── "Aguardando <setor>" — de quem é a bola ──────────────────────────────────

/**
 * Status em que **não há retorno a aguardar** — o selo "Aguardando <setor>" não se aplica.
 *
 * O selo responde a uma pergunta só: *de quem o chamado está esperando resposta agora?* Ele é
 * escrito a cada comentário (comentou o suporte → espera o solicitante; comentou o solicitante →
 * espera o suporte). Há três status em que a pergunta não faz sentido:
 *
 *  • **Em Análise** e **Pendente ERP** — o chamado está estacionado com um terceiro, fora do
 *    pingue-pongue entre suporte e solicitante;
 *  • **Concluído** — acabou. Ninguém deve nada a ninguém.
 *
 * "Resolvido / Aguardando Validação" fica **de fora** de propósito: ali a bola está mesmo com o
 * solicitante, esperando ele validar.
 */
export const STATUS_SEM_AGUARDO = [
  "Em Análise",
  "Pendente ERP",
  "Concluído",
] as const satisfies readonly StatusChamado[];

/**
 * O status comporta um "aguardando retorno"?
 *
 * Fonte ÚNICA para as três pontas que precisavam concordar e não concordavam: o servidor decide por
 * ela quando **limpar** as colunas de aguardo, e as duas telas decidem por ela quando **mostrar** o
 * selo.
 *
 * ⚠️ Foi a divergência entre essas pontas que produziu o chamado concluído exibindo um
 * "Aguardando Compras" pulsante (set/2026): a lista escondia o selo em "Concluído", a modal
 * escondia em "Em Análise"/"Pendente ERP", e o servidor limpava as colunas só nesses dois
 * últimos — ou seja, o único status em que a coluna ficava suja era exatamente o único que a modal
 * não filtrava. Cada ponta acertava um pedaço da regra e nenhuma tinha a regra.
 */
export function statusComportaAguardo(status: string): boolean {
  return !(STATUS_SEM_AGUARDO as readonly string[]).includes(status);
}

/** O chamado deve exibir o selo "Aguardando &lt;setor&gt;"? */
export function mostraAguardandoRetorno(chamado: {
  waitingForDepartment: string | null;
  status: string;
}): boolean {
  return !!chamado.waitingForDepartment && statusComportaAguardo(chamado.status);
}
