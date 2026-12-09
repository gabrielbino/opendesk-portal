/**
 * Filtros de CHAMADO — registro único das dimensões filtráveis de `suporte_chamados`.
 *
 * Mora aqui, e não em `suporteIndicadores.ts`, porque servem **duas telas**: a lista da aba
 * Chamados e a visão geral dos Indicadores. São as mesmas colunas, então um registro só —
 * duplicar significaria acrescentar dimensão em dois lugares e esquecer de um.
 */
import { PERIODOS, type Periodo } from "./suporteIndicadores";

// ─── Dimensões ───────────────────────────────────────────────────

/**
 * Dimensões filtráveis. **UM registro = UM lugar para acrescentar dimensão nova**: o servidor tem
 * um mapa `dimensão → condição SQL` e o cliente varre esta lista para montar a barra de filtros.
 * Nenhum dos dois enumera dimensões à mão, então dimensão nova custa uma linha aqui + uma no mapa
 * do servidor — e aparece na UI sozinha.
 */
export const DIMENSOES_FILTRO = [
  { chave: "atendentes", rotulo: "Atendente", singular: "atendente", plural: "atendentes" },
  /* Quem ABRIU o chamado. Vizinho do atendente de propósito: as duas dimensões de pessoa ficam
     juntas na barra, e a diferença entre "quem pediu" e "quem atende" fica visível na escolha. */
  { chave: "solicitantes", rotulo: "Solicitante", singular: "solicitante", plural: "solicitantes" },
  { chave: "setores", rotulo: "Setor", singular: "setor", plural: "setores" },
  { chave: "categorias", rotulo: "Categoria", singular: "categoria", plural: "categorias" },
  { chave: "prioridades", rotulo: "Prioridade", singular: "prioridade", plural: "prioridades" },
  { chave: "status", rotulo: "Status", singular: "status", plural: "status" },
] as const;

export type DimensaoFiltro = (typeof DIMENSOES_FILTRO)[number]["chave"];

/**
 * Filtros ativos. Dimensão ausente ou com lista vazia = **sem restrição** naquele eixo, e é
 * sempre `string[]` (id de atendente/setor vai como string) para servidor e cliente tratarem
 * todas as dimensões pelo mesmo caminho.
 */
export type FiltrosChamado = Partial<Record<DimensaoFiltro, string[]>>;

/**
 * Sentinelas do "vazio" — o valor que viaja quando o operador quer justamente as linhas SEM aquele
 * dado. `NULL` não cabe num `IN (…)` (nenhuma comparação com NULL é verdadeira), então ele precisa
 * de um valor próprio na lista e vira `IS NULL` no servidor.
 */
export const SEM_SETOR = "sem-setor";

/** Chamado que ainda não tem responsável (`assignedToId` nulo) — o balde acionável da triagem. */
export const SEM_ATENDENTE = "sem-atendente";

/** Uma opção de filtro. `valor` é o que trafega; `rotulo`, o que a pessoa lê. */
export interface OpcaoFiltro {
  valor: string;
  rotulo: string;
}

export function contarFiltrosAtivos(filtros: FiltrosChamado): number {
  return DIMENSOES_FILTRO.reduce((a, d) => a + (filtros[d.chave]?.length ? 1 : 0), 0);
}

export function semFiltros(filtros: FiltrosChamado): boolean {
  return contarFiltrosAtivos(filtros) === 0;
}

export function filtroAtivo(
  filtros: FiltrosChamado,
  dimensao: DimensaoFiltro,
  valor: string,
): boolean {
  return filtros[dimensao]?.includes(valor) ?? false;
}

/** Substitui os valores de uma dimensão (imutável — o React precisa de referência nova). */
export function definirFiltro(
  filtros: FiltrosChamado,
  dimensao: DimensaoFiltro,
  valores: string[],
): FiltrosChamado {
  const proximo = { ...filtros };
  if (valores.length) proximo[dimensao] = valores;
  else delete proximo[dimensao];
  return proximo;
}

/**
 * Alterna um valor — é o que o **cross-filter** usa: clicar na barra "Novos" liga o filtro de
 * status "Novos"; clicar de novo desliga. Dimensão que fica vazia é REMOVIDA, não deixada como
 * array vazio, para `semFiltros` e a contagem não considerarem eixo sem restrição como ativo.
 */
export function alternarFiltro(
  filtros: FiltrosChamado,
  dimensao: DimensaoFiltro,
  valor: string,
): FiltrosChamado {
  const atuais = filtros[dimensao] ?? [];
  return definirFiltro(
    filtros,
    dimensao,
    atuais.includes(valor) ? atuais.filter((v) => v !== valor) : [...atuais, valor],
  );
}


// ─── Intervalo de datas ───────────────────────────────────────────────────────

/**
 * Janela de abertura do chamado, em epoch-ms. `null` dos dois lados = sem restrição.
 *
 * Fica FORA do registro de dimensões de propósito: as outras são "escolha N valores de uma
 * lista" (checkbox), esta é um intervalo contínuo. Forçá-la no mesmo molde daria um filtro que
 * mente sobre o que faz.
 */
export interface IntervaloData {
  de: number | null;
  ate: number | null;
}

export const INTERVALO_VAZIO: IntervaloData = { de: null, ate: null };

export function temIntervalo(intervalo: IntervaloData | undefined): boolean {
  return intervalo != null && (intervalo.de != null || intervalo.ate != null);
}

/**
 * Preset de período → intervalo. Reusa `PERIODOS` (7d/30d/90d/todo) para a lista de chamados
 * falar a mesma língua dos indicadores e das avaliações.
 */
export function intervaloDoPeriodo(periodo: Periodo, agora: number): IntervaloData {
  const dias = PERIODOS.find((p) => p.valor === periodo)?.dias ?? null;
  return dias == null ? INTERVALO_VAZIO : { de: agora - dias * 86_400_000, ate: agora };
}
