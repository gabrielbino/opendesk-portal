/**
 * **Administração → Monitoramento — histórico de falhas e reativações.** Regras puras (servidor e tela).
 *
 * O job de 2 em 2 minutos compara a foto do Grafana com os incidentes ABERTOS: item fora sem incidente
 * aberto → abre (início = horário do Zabbix quando houver); item de volta com incidente aberto → fecha.
 * "Fora" é o mesmo dos avisos: falha OU sem leitura. Retenção de 90 dias.
 *
 * ⚠️ Item que não veio na foto (leitura parcial do Grafana) não abre nem fecha nada — sem leitura do
 * portal não é prova de nada (a mesma regra dos avisos). E o fim é o instante em que o portal viu o
 * item de volta: precisão de ±2 min, a cadência do job.
 */

import { diaSP, fimDoDia, formatarDataBr, inicioDoDia, somarDias, type DiaIso } from "./datas";
import type { SituacaoInfra } from "./infraestrutura";
import { estaFora, type ItemVigiado, type TipoItem } from "./infraestruturaAviso";

export const RETENCAO_DIAS = 90;
export const PERIODOS_HISTORICO = [7, 30, 90] as const;
export type PeriodoHistorico = (typeof PERIODOS_HISTORICO)[number];

/** Um incidente (linha de `infraestrutura_incidente`). */
export interface Incidente {
  id: number;
  chave: string;
  nome: string;
  onde: string;
  grupo: string;
  tipo: TipoItem;
  situacao: SituacaoInfra;
  /** Texto do Grafana na abertura (Parado, DOWN, Sem leitura…). */
  texto: string;
  inicioEm: number;
  /** `null` = ainda fora. */
  fimEm: number | null;
}

/** Item como o histórico o enxerga (o mesmo `ItemVigiado` dos avisos, com o grupo). */
export type ItemHistorico = ItemVigiado & { grupo: string };

export interface Reconciliacao {
  abrir: Array<Omit<Incidente, "id" | "fimEm">>;
  fechar: Array<{ id: number; fimEm: number }>;
}

/** O que o job faz nesta rodada, a partir dos incidentes abertos e da foto. */
export function reconciliarIncidentes(
  abertos: Pick<Incidente, "id" | "chave">[],
  itens: ItemHistorico[],
  agora: number,
): Reconciliacao {
  const abertoPorChave = new Map(abertos.map((a) => [a.chave, a]));
  const saida: Reconciliacao = { abrir: [], fechar: [] };
  for (const item of itens) {
    const aberto = abertoPorChave.get(item.chave);
    if (estaFora(item.situacao)) {
      if (!aberto) {
        saida.abrir.push({
          chave: item.chave,
          nome: item.nome,
          onde: item.onde,
          grupo: item.grupo,
          tipo: item.tipo ?? "servico",
          situacao: item.situacao,
          texto: item.situacao === "sem_dados" ? "Sem leitura" : (item.texto ?? "Fora"),
          inicioEm: Math.min(item.foraDesde ?? agora, agora),
        });
      }
    } else if (aberto) {
      saida.fechar.push({ id: aberto.id, fimEm: agora });
    }
  }
  return saida;
}

// ─── Estatísticas ──────────────────────────────────────────────────────────────────────────────

/** Quanto do incidente cai dentro de [de, ate] (incidente aberto conta até `ate`). */
export function foraNaJanela(
  i: Pick<Incidente, "inicioEm" | "fimEm">,
  de: number,
  ate: number,
): number {
  const ini = Math.max(i.inicioEm, de);
  const fim = Math.min(i.fimEm ?? ate, ate);
  return Math.max(0, fim - ini);
}

export interface EstatisticaItem {
  chave: string;
  nome: string;
  onde: string;
  grupo: string;
  tipo: TipoItem;
  falhas: number;
  foraMs: number;
  maiorMs: number;
  ultimaEm: number | null;
  emAberto: boolean;
  /** 0–100; base = a parte do período coberta pelo histórico. */
  disponibilidade: number;
}

export interface Estatisticas {
  /** Início efetivo: o período pedido, ou o começo do histórico se ele for mais novo. */
  de: number;
  ate: number;
  /** O histórico começou depois do início do período pedido (números valem desde `de`). */
  parcial: boolean;
  falhas: number;
  emAberto: number;
  foraMs: number;
  duracaoMediaMs: number | null;
  /** Média da disponibilidade dos itens monitorados (todos, inclusive os que não falharam). */
  disponibilidade: number;
  porItem: EstatisticaItem[];
}

/**
 * Estatísticas do período. `itens` = o catálogo atual (todo item monitorado entra, com 100% se não
 * falhou — senão a disponibilidade média só olharia para quem caiu). Item que falhou e saiu do
 * Grafana continua na lista pelo próprio incidente.
 */
export function estatisticas(
  incidentes: Incidente[],
  itens: Array<Pick<Incidente, "chave" | "nome" | "onde" | "grupo" | "tipo">>,
  dePedido: number,
  ate: number,
  inicioHistorico: number | null,
): Estatisticas {
  const de = Math.max(dePedido, inicioHistorico ?? dePedido);
  const periodo = Math.max(1, ate - de);
  const porChave = new Map<string, EstatisticaItem>();
  const base = (
    i: Pick<Incidente, "chave" | "nome" | "onde" | "grupo" | "tipo">,
  ): EstatisticaItem => ({
    chave: i.chave,
    nome: i.nome,
    onde: i.onde,
    grupo: i.grupo,
    tipo: i.tipo,
    falhas: 0,
    foraMs: 0,
    maiorMs: 0,
    ultimaEm: null,
    emAberto: false,
    disponibilidade: 100,
  });
  for (const i of itens) porChave.set(i.chave, base(i));

  let falhas = 0;
  let emAberto = 0;
  let foraTotal = 0;
  const duracoesFechadas: number[] = [];
  for (const inc of incidentes) {
    const ms = foraNaJanela(inc, de, ate);
    const tocaJanela = inc.inicioEm <= ate && (inc.fimEm ?? ate) >= de;
    if (!tocaJanela) continue;
    const e = porChave.get(inc.chave) ?? base(inc);
    porChave.set(inc.chave, e);
    e.falhas++;
    e.foraMs += ms;
    e.maiorMs = Math.max(e.maiorMs, (inc.fimEm ?? ate) - inc.inicioEm);
    e.ultimaEm = Math.max(e.ultimaEm ?? 0, inc.inicioEm);
    if (inc.fimEm == null) {
      e.emAberto = true;
      emAberto++;
    } else duracoesFechadas.push(inc.fimEm - inc.inicioEm);
    falhas++;
    foraTotal += ms;
  }
  const porItem = Array.from(porChave.values()).map((e) => ({
    ...e,
    disponibilidade: Math.max(0, Math.min(100, (1 - e.foraMs / periodo) * 100)),
  }));
  porItem.sort(
    (a, b) =>
      a.disponibilidade - b.disponibilidade ||
      b.falhas - a.falhas ||
      a.nome.localeCompare(b.nome, "pt-BR"),
  );
  return {
    de,
    ate,
    parcial: inicioHistorico != null && inicioHistorico > dePedido,
    falhas,
    emAberto,
    foraMs: foraTotal,
    duracaoMediaMs: duracoesFechadas.length
      ? duracoesFechadas.reduce((t, d) => t + d, 0) / duracoesFechadas.length
      : null,
    disponibilidade: porItem.length
      ? porItem.reduce((t, e) => t + e.disponibilidade, 0) / porItem.length
      : 100,
    porItem,
  };
}

/** "99,98%" — duas casas, porque a diferença entre 99,9 e 99,99 é de horas por mês. */
export function formatarDisponibilidade(pc: number): string {
  return `${pc.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

// ─── Série diária (gráfico) ────────────────────────────────────────────────────────────────────

export interface PontoDia {
  dia: DiaIso;
  /** "31/10". */
  rotulo: string;
  /** 0–100: média dos itens naquele dia. */
  disponibilidade: number;
  foraMs: number;
  /** Falhas que COMEÇARAM no dia. */
  falhas: number;
}

/**
 * Disponibilidade dia a dia (dias de calendário em SP) para o gráfico: 1 − tempo fora ÷ (itens × tempo
 * do dia). Dia antes do início do histórico não entra (não há registro — mostrá-lo como 100% seria
 * inventar), e o dia de hoje vale só até agora.
 */
export function disponibilidadePorDia(
  incidentes: Pick<Incidente, "inicioEm" | "fimEm">[],
  totalItens: number,
  dePedido: number,
  ate: number,
  inicioHistorico: number | null,
): PontoDia[] {
  const base = Math.max(dePedido, inicioHistorico ?? dePedido);
  if (base >= ate) return [];
  const itens = Math.max(1, totalItens);
  const pontos: PontoDia[] = [];
  for (let dia = diaSP(base); dia <= diaSP(ate); dia = somarDias(dia, 1)) {
    const ini = Math.max(inicioDoDia(dia), base);
    const fim = Math.min(fimDoDia(dia) + 1, ate);
    const dur = fim - ini;
    if (dur <= 0) continue;
    let foraMs = 0;
    let falhas = 0;
    for (const i of incidentes) {
      foraMs += foraNaJanela(i, ini, fim);
      if (i.inicioEm >= ini && i.inicioEm < fim) falhas++;
    }
    pontos.push({
      dia,
      rotulo: formatarDataBr(dia).slice(0, 5),
      disponibilidade: Math.max(0, Math.min(100, (1 - foraMs / (itens * dur)) * 100)),
      foraMs,
      falhas,
    });
  }
  return pontos;
}
