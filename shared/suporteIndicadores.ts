/**
 * Regras puras dos indicadores do Suporte — o "cérebro" que servidor e cliente compartilham.
 *
 * Duas visões, decididas com o negócio em 10/09/2026:
 *  • **pessoal** — todo usuário vê "Meus chamados" (o que ABRI); quem atende vê também
 *    "Meu atendimento" (o que RESOLVO, com a própria nota).
 *  • **geral** — quem tem `suporte_indicadores` vê o time inteiro, com nota e feedback por
 *    atendente. Não é privilégio de admin: é permissão, concedível a diretor por grupo.
 *
 * ⚠️ Sem meta de SLA nesta fase (decisão do negócio) — os indicadores de tempo são descritivos
 * (mediana e média), não de conformidade. Quando a meta existir, ela entra aqui.
 *
 * 📌 O registro de FILTROS mudou-se para `suporteFiltros.ts`: ele descreve colunas de chamado
 * e serve também a lista da aba Chamados, então não é um conceito de indicador.
 */
import { type FiltrosChamado } from "./suporteFiltros";

// ─── Status ───────────────────────────────────────────────────────────────────

/** Status na ordem do fluxo — espelha o enum de `suporte_chamados.status`. */
export const STATUS_CHAMADO = [
  "Novos",
  "Em Andamento",
  "Pendente Cliente",
  "Em Análise",
  "Pendente ERP",
  "Resolvido / Aguardando Validação",
  "Concluído",
] as const;

export type StatusChamado = (typeof STATUS_CHAMADO)[number];

/** Espelham os enums de `suporte_chamados` — opções de filtro sem ida ao banco. */
export const CATEGORIAS_CHAMADO = [
  "Técnico",
  "Acesso",
  "Funcionalidade",
  "Dúvida",
  "Outro",
] as const;

export const PRIORIDADES_CHAMADO = ["Baixa", "Média", "Alta", "Crítica"] as const;

/** O chamado saiu das mãos do suporte (resolvido pelo atendente ou concluído pelo solicitante). */
export const STATUS_RESOLVIDOS = [
  "Resolvido / Aguardando Validação",
  "Concluído",
] as const satisfies readonly StatusChamado[];

/** A bola está com quem abriu — é o balde acionável da visão "Meus chamados". */
export const STATUS_AGUARDA_SOLICITANTE = [
  "Pendente Cliente",
  "Resolvido / Aguardando Validação",
] as const satisfies readonly StatusChamado[];

/**
 * Ninguém do suporte pegou o chamado ainda — é a fila de ENTRADA, o balde acionável da triagem.
 */
export const STATUS_AGUARDANDO_ATENDIMENTO = ["Novos"] as const satisfies readonly StatusChamado[];

/**
 * O suporte já está atuando: saiu de "Novos" e ainda não foi resolvido (nov/2026, pedido do
 * suporte). Inclui as esperas por terceiros — "Pendente Cliente", "Em Análise" e "Pendente
 * ERP" —, porque são chamados que alguém já assumiu; contá-los junto dos "Novos" fazia o
 * cartão de aberto parecer uma fila parada quando a maior parte já estava em atendimento.
 */
export const STATUS_EM_ANDAMENTO = [
  "Em Andamento",
  "Pendente Cliente",
  "Em Análise",
  "Pendente ERP",
] as const satisfies readonly StatusChamado[];

/**
 * Em que ETAPA o chamado está. As três etapas **particionam** os status — todo status cai em
 * exatamente uma (trava em teste) —, e é isso que permite aos cartões da visão geral somarem as
 * Entradas: aguardando + em andamento + já resolvidos = entradas.
 */
export type EtapaChamado = "aguardando" | "andamento" | "resolvido";

export function etapaDoStatus(status: string): EtapaChamado {
  if ((STATUS_AGUARDANDO_ATENDIMENTO as readonly string[]).includes(status)) return "aguardando";
  if ((STATUS_EM_ANDAMENTO as readonly string[]).includes(status)) return "andamento";
  return "resolvido";
}

export function estaResolvido(status: string): boolean {
  return (STATUS_RESOLVIDOS as readonly string[]).includes(status);
}

/** Aberto = ainda consome atenção do suporte. "Resolvido / Aguardando Validação" NÃO conta. */
export function estaAberto(status: string): boolean {
  return !estaResolvido(status);
}

export function aguardaSolicitante(status: string): boolean {
  return (STATUS_AGUARDA_SOLICITANTE as readonly string[]).includes(status);
}

// ─── Marcos de tempo ──────────────────────────────────────────────────────────

/**
 * Marcos gravados em `suporte_chamados`. Existem porque `updatedAt` muda a cada edição e não
 * serve para medir nada: o antigo `getTicketDashboardMetrics` (código morto, removido em
 * set/2026) calculava "tempo de resposta" como `updatedAt − createdAt` de chamados **em
 * andamento** — um número sem significado.
 */
export interface MarcosChamado {
  /** Quando alguém do suporte pegou o chamado (1ª saída de "Novos"). Gravado UMA vez. */
  firstResponseAt: number | null;
  /** Quando entrou em status resolvido. Reabrir LIMPA, para valer a resolução que ficou. */
  resolvedAt: number | null;
}

/**
 * O que estampar numa transição de status. Devolve só os campos que mudam (`{}` = nada a fazer),
 * para o `update` não reescrever marco já gravado.
 *
 * Regras:
 *  - `firstResponseAt` grava na primeira saída de "Novos" e nunca mais muda — mede a fila de
 *    entrada, e um reencaminhamento depois não deve apagar esse fato;
 *  - `resolvedAt` grava ao entrar em status resolvido e **volta a null se o chamado reabrir**,
 *    senão um chamado que voltou apareceria como resolvido lá atrás e o tempo de ciclo mentiria.
 */
export function marcosDaTransicao(
  atual: { status: string } & MarcosChamado,
  statusNovo: string,
  agora: number,
): Partial<MarcosChamado> {
  const patch: Partial<MarcosChamado> = {};

  if (atual.firstResponseAt == null && atual.status === "Novos" && statusNovo !== "Novos") {
    patch.firstResponseAt = agora;
  }

  const eraResolvido = estaResolvido(atual.status);
  const viraResolvido = estaResolvido(statusNovo);
  if (!eraResolvido && viraResolvido) patch.resolvedAt = agora;
  else if (eraResolvido && !viraResolvido) patch.resolvedAt = null; // reabertura

  return patch;
}

// ─── Estatística ──────────────────────────────────────────────────────────────

/**
 * Mediana. Para tempo de atendimento ela é mais honesta que a média: um único chamado esquecido
 * por duas semanas puxa a média do time inteiro, a mediana não se abala. Exibimos as duas, com a
 * mediana em destaque.
 */
export function mediana(valores: number[]): number | null {
  if (!valores.length) return null;
  const ord = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(ord.length / 2);
  return ord.length % 2 ? ord[meio]! : (ord[meio - 1]! + ord[meio]!) / 2;
}

export function media(valores: number[]): number | null {
  if (!valores.length) return null;
  return valores.reduce((a, b) => a + b, 0) / valores.length;
}

// ─── Período ──────────────────────────────────────────────────────────────────

export const PERIODOS = [
  { valor: "7d", rotulo: "Últimos 7 dias", dias: 7 },
  { valor: "30d", rotulo: "Últimos 30 dias", dias: 30 },
  { valor: "90d", rotulo: "Últimos 90 dias", dias: 90 },
  /* "histórico" e não "período": é a opção SEM janela, e o rótulo antigo confundia com as
     outras três (que também são períodos). */
  { valor: "all", rotulo: "Todo o histórico", dias: null },
] as const;

export type Periodo = (typeof PERIODOS)[number]["valor"];

/** Janela do período em epoch-ms. `de: null` = sem limite inferior ("todo o período"). */
export function janelaDoPeriodo(periodo: Periodo, agora: number): { de: number | null; ate: number } {
  const dias = PERIODOS.find((p) => p.valor === periodo)?.dias ?? null;
  return { de: dias == null ? null : agora - dias * 86_400_000, ate: agora };
}

/**
 * Janela **imediatamente anterior**, do mesmo tamanho — base do delta ("+12% vs. período
 * anterior") dos KPIs. Em "todo o período" não há anterior: sem comparação, e é isso que o
 * `null` diz (o painel esconde o delta em vez de inventar 0%).
 */
export function janelaAnterior(periodo: Periodo, agora: number): { de: number; ate: number } | null {
  const dias = PERIODOS.find((p) => p.valor === periodo)?.dias ?? null;
  if (dias == null) return null;
  const ate = agora - dias * 86_400_000;
  return { de: ate - dias * 86_400_000, ate };
}

/** Janela em epoch-ms — `de: null` = sem limite inferior. */
export interface Janela {
  de: number | null;
  ate: number;
}

/**
 * Janela a partir de um **intervalo escolhido** (preset ou datas do calendário).
 *
 * É esta que os Indicadores usam desde set/2026, no lugar de `janelaDoPeriodo`: com data inicial e
 * final o operador pode pedir um mês fechado do passado ("01/08 a 31/08"), e aí `ate` não é mais
 * "agora" — é o fim que ele escolheu. Sem fim informado, a janela vai até agora.
 */
export function janelaDoIntervalo(
  intervalo: { de: number | null; ate: number | null } | undefined,
  agora: number,
): Janela {
  return { de: intervalo?.de ?? null, ate: intervalo?.ate ?? agora };
}

/**
 * Janela **imediatamente anterior, do mesmo tamanho** — base do delta ("+12% vs. período
 * anterior"), agora derivada da janela em vigor e não do preset.
 *
 * Sem início não há tamanho: "todo o histórico" e "até 10/09" não têm anterior, e é isso que o
 * `null` diz — o painel esconde o delta em vez de inventar 0%.
 */
export function janelaAnteriorDaJanela(janela: Janela): { de: number; ate: number } | null {
  if (janela.de == null) return null;
  const duracao = janela.ate - janela.de;
  if (duracao <= 0) return null;
  return { de: janela.de - duracao, ate: janela.de };
}

/** Variação percentual entre dois períodos. `null` quando não há base de comparação. */
export function variacaoPct(atual: number, anterior: number | null): number | null {
  if (anterior == null || anterior === 0) return null;
  return ((atual - anterior) / anterior) * 100;
}

// ─── Taxa de resolução (comparação justa entre safras) ────────────────────────

/** Quantos % das entradas já foram resolvidos. `null` sem entradas — não é 0% nem 100%. */
export function taxaResolucao(resolvidos: number, entradas: number): number | null {
  if (entradas <= 0) return null;
  return (resolvidos / entradas) * 100;
}

/**
 * Até quando contar as resoluções do período ANTERIOR para compará-lo com o atual **na mesma
 * idade** (nov/2026).
 *
 * ⚠️ O delta antigo de "Já resolvidos" comparava a CONTAGEM das duas safras, olhadas hoje — e saía
 * errado de dois jeitos ao mesmo tempo:
 *  1. a contagem acompanha o volume: entrou metade, resolve-se metade, e o cartão ficava vermelho
 *     sem nenhuma queda de desempenho (−56,9% resolvidos sob −51,7% entradas, nov/2026);
 *  2. a safra anterior teve um período inteiro A MAIS para ser resolvida, então o atual perdia
 *     sempre — a comparação era viciada a favor do passado.
 *
 * A correção compara a TAXA (resolvidos ÷ entradas), e a do anterior conta só as resoluções que
 * já existiam quando ele tinha a idade que o atual tem hoje. Deslocar tudo pelo tamanho `D` da
 * janela dá esse instante: `agora − D`. Com a janela terminando agora, o corte cai exatamente no
 * fim do período anterior — "o anterior, olhado no dia em que terminou".
 *
 * 📌 Aproximação aceita: `resolvedAt` guarda a ÚLTIMA resolução (reabrir limpa), então um chamado
 * do anterior resolvido antes do corte, reaberto e resolvido de novo depois dele conta como não
 * resolvido no corte. Raro, e erra para o lado do período anterior, não do atual.
 */
export function corteDaMesmaIdade(janela: { de: number; ate: number }, agora: number): number {
  return agora - (janela.ate - janela.de);
}

/**
 * Diferença em PONTOS PERCENTUAIS entre duas taxas (89% → 92% = +3 p.p.). Variação percentual de
 * uma taxa ("+3,4%") é ambígua e infla em taxa baixa; ponto percentual é o que se lê sem conta.
 */
export function variacaoPontos(atual: number | null, anterior: number | null): number | null {
  if (atual == null || anterior == null) return null;
  return atual - anterior;
}

// ─── Recortes (drill-down) ────────────────────────────────────────────────────

/**
 * Base de um recorte — qual DESFECHO a lista mostra. É o que faz o drill-down ser **coerente com o
 * KPI clicado**: `criados` é o cartão **"Entradas"** (tudo que entrou), `abertos` é **"Em aberto"**
 * (o que entrou e ainda não saiu) e `resolvidos` é **"Já resolvidos"**. Sem isso, clicar num número
 * e receber a lista de outro seria um total batendo com uma lista que não é dele.
 *
 * ⚠️ A janela é a MESMA nos três (ver o bloco logo abaixo): já foi verdade que "Em aberto" era foto
 * do agora e ignorava o período, e era justamente o que fazia a tela somar chamado de qualquer época
 * sob um filtro de 30 dias.
 */
export const BASES_RECORTE = [
  "abertos",
  "aguardando",
  "andamento",
  "criados",
  "resolvidos",
] as const;

export type BaseRecorte = (typeof BASES_RECORTE)[number];

/**
 * ⚠️ Todos os recortes partem da MESMA população — os chamados **abertos no intervalo** (set/2026,
 * ver `JANELA_POR_ABERTURA` no servidor). O que muda entre eles é o desfecho, não a janela.
 *
 * `aguardando` e `andamento` (nov/2026) são as duas metades de `abertos`, uma por etapa
 * (`etapaDoStatus`). `abertos` continua existindo: é o "na fila" da tabela por atendente.
 */
export const BASE_RECORTE_ROTULO: Record<BaseRecorte, string> = {
  abertos: "abertos no período e ainda sem resolução",
  aguardando: "abertos no período e ainda em “Novos”, sem ninguém atuando",
  andamento: "abertos no período que o suporte já está atendendo",
  criados: "abertos no período",
  resolvidos: "abertos no período e já resolvidos",
};

/** O que o drill-down abre: um recorte é a base + os filtros vigentes (mais os do clique). */
export interface Recorte {
  titulo: string;
  base: BaseRecorte;
  filtros: FiltrosChamado;
}

// ─── Formatação de duração ────────────────────────────────────────────────────

/**
 * Duração em milissegundos → rótulo curto pt-BR ("3h 20min", "2d 4h", "45min").
 * Tempo de atendimento vai de minutos a semanas; formato fixo em horas fica ilegível nos extremos.
 */
export function formatarDuracao(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "—";
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) {
    const r = min % 60;
    return r ? `${h}h ${r}min` : `${h}h`;
  }
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh ? `${d}d ${rh}h` : `${d}d`;
}
