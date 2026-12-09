/**
 * Filtros de chamado → condições SQL.
 *
 * Traduz o registro `DIMENSOES_FILTRO` (shared) em `WHERE` sobre `suporte_chamados`. Vive
 * separado porque serve **duas** consultas bem diferentes: os agregados dos Indicadores e a
 * LISTA da aba Chamados. Dimensão nova = uma linha no registro + uma no mapa daqui, e ela passa
 * a valer nas duas de uma vez.
 */
import { and, eq, gte, inArray, isNull, lte, or, type AnyColumn, type SQL } from "drizzle-orm";
import { tickets } from "../../drizzle/schema";
import {
  DIMENSOES_FILTRO,
  SEM_ATENDENTE,
  SEM_SETOR,
  temIntervalo,
  type DimensaoFiltro,
  type FiltrosChamado,
  type IntervaloData,
} from "@shared/suporteFiltros";
import {
  CATEGORIAS_CHAMADO,
  PRIORIDADES_CHAMADO,
  STATUS_CHAMADO,
} from "@shared/suporteIndicadores";

type CategoriaChamado = (typeof CATEGORIAS_CHAMADO)[number];
type PrioridadeChamado = (typeof PRIORIDADES_CHAMADO)[number];
type StatusChamado = (typeof STATUS_CHAMADO)[number];

/** Converte valores de filtro em ids, descartando o que não é número. */
const paraIds = (valores: string[]): number[] =>
  valores.map((v) => Number(v)).filter((n) => Number.isInteger(n));

/**
 * Coluna de id que pode ser **NULL**, com um valor-sentinela representando o vazio.
 *
 * ⚠️ O `IN (…)` sozinho NUNCA casa com NULL — nenhuma comparação com NULL é verdadeira. Então o
 * "sem setor"/"não atribuído" viaja como sentinela na mesma lista e vira `IS NULL` aqui. Sem este
 * tratamento o `paraIds` descartaria a sentinela por não ser número, a condição sairia `undefined`
 * = **sem restrição**, e marcar "Não atribuído" mostraria TODOS os chamados — um filtro que mente
 * em vez de falhar.
 */
function idsOuNulo(valores: string[], sentinela: string, coluna: AnyColumn): SQL | undefined {
  const ids = paraIds(valores.filter((v) => v !== sentinela));
  const incluiNulo = valores.includes(sentinela);
  if (ids.length && incluiNulo) return or(inArray(coluna, ids), isNull(coluna));
  if (ids.length) return inArray(coluna, ids);
  return incluiNulo ? isNull(coluna) : undefined;
}

/**
 * **Dimensão → condição SQL.** Único lugar do servidor que sabe em qual coluna cada filtro
 * incide; o resto do arquivo só chama `condicoesFiltro`. Dimensão nova = uma entrada aqui mais
 * uma em `DIMENSOES_FILTRO` (shared), e ela passa a valer em TODOS os agregados de uma vez.
 *
 * Devolver `undefined` significa "sem restrição" — é o que acontece quando a lista chega vazia ou
 * só com lixo, e é por isso que filtro inválido não zera o painel.
 */
const CONDICAO_DA_DIMENSAO: Record<DimensaoFiltro, (valores: string[]) => SQL | undefined> = {
  atendentes: (valores) => idsOuNulo(valores, SEM_ATENDENTE, tickets.assignedToId),
  solicitantes: (valores) => {
    /* Sem sentinela: `createdById` é NOT NULL — chamado sempre tem quem o abriu. */
    const ids = paraIds(valores);
    return ids.length ? inArray(tickets.createdById, ids) : undefined;
  },
  setores: (valores) => idsOuNulo(valores, SEM_SETOR, tickets.departmentId),
  categorias: (valores) =>
    valores.length ? inArray(tickets.category, valores as CategoriaChamado[]) : undefined,
  prioridades: (valores) =>
    valores.length ? inArray(tickets.priority, valores as PrioridadeChamado[]) : undefined,
  status: (valores) =>
    valores.length ? inArray(tickets.status, valores as StatusChamado[]) : undefined,
};

/** Condições de todos os filtros ativos, prontas para entrar em qualquer `and(...)`. */
export function condicoesFiltro(filtros: FiltrosChamado | undefined): SQL[] {
  if (!filtros) return [];
  return DIMENSOES_FILTRO.flatMap((d) => {
    const valores = filtros[d.chave];
    if (!valores?.length) return [];
    const cond = CONDICAO_DA_DIMENSAO[d.chave](valores);
    return cond ? [cond] : [];
  });
}


/**
 * Condição do intervalo de datas sobre a ABERTURA do chamado (`createdAt`).
 *
 * Separada das dimensões porque não é "escolha N de uma lista" — e é sobre `createdAt` de
 * propósito: a coluna "Criado" é a que o operador vê na tabela, então filtrar por outra coisa
 * daria uma lista que não bate com o que está na tela.
 */
export function condicaoIntervalo(intervalo: IntervaloData | undefined): SQL | undefined {
  if (!temIntervalo(intervalo)) return undefined;
  const partes: SQL[] = [];
  if (intervalo!.de != null) partes.push(gte(tickets.createdAt, intervalo!.de));
  if (intervalo!.ate != null) partes.push(lte(tickets.createdAt, intervalo!.ate));
  return partes.length ? and(...partes) : undefined;
}
