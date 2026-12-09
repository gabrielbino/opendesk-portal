/**
 * Indicadores do Suporte — camada de dados.
 *
 * ## Escalabilidade (a razão de este arquivo existir)
 *
 * As funções antigas do painel faziam `db.select().from(tickets)` e calculavam tudo em JS —
 * carregar a tabela inteira a cada abertura de tela. Aqui as contagens são **agregadas em SQL**
 * (`GROUP BY` sobre os índices criados em `server/scripts/suporte/apply-schema.mjs`), e cada
 * visão dispara suas consultas em `Promise.all`, sem N+1.
 *
 * A exceção deliberada é a **mediana**: MySQL não tem função de mediana e emulá-la com window
 * function deixaria a consulta ilegível. Trazemos então uma linha estreita — `{atendente, ms}` —
 * por chamado RESOLVIDO NA JANELA, e medianamos em JS com a regra pura. Uma consulta serve o
 * total e o por-atendente. É payload limitado pelo período, não a tabela toda; se o volume um dia
 * justificar, o único lugar a mudar é `duracoesResolucao`.
 */
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
  type AnyColumn,
  type SQL,
} from "drizzle-orm";
import { getDb } from "../db";
import { departments, ticketEvaluations, tickets, users } from "../../drizzle/schema";
import { naJanela, numeroSql, somaSql, textoSql } from "./sqlAgregados";
import { condicoesFiltro } from "./suporteFiltros";
import {
  aguardaSolicitante,
  CATEGORIAS_CHAMADO,
  corteDaMesmaIdade,
  estaResolvido,
  etapaDoStatus,
  janelaAnteriorDaJanela,
  janelaDoIntervalo,
  media,
  mediana,
  PRIORIDADES_CHAMADO,
  STATUS_AGUARDANDO_ATENDIMENTO,
  STATUS_CHAMADO,
  STATUS_EM_ANDAMENTO,
  STATUS_RESOLVIDOS,
  taxaResolucao,
  type BaseRecorte,
  type EtapaChamado,
  type Janela,
} from "@shared/suporteIndicadores";
import {
  DIMENSOES_FILTRO,
  SEM_ATENDENTE,
  SEM_SETOR,
  type DimensaoFiltro,
  type FiltrosChamado,
  type IntervaloData,
  type OpcaoFiltro,
} from "@shared/suporteFiltros";

type CategoriaChamado = (typeof CATEGORIAS_CHAMADO)[number];
type PrioridadeChamado = (typeof PRIORIDADES_CHAMADO)[number];
type StatusChamado = (typeof STATUS_CHAMADO)[number];

type Conexao = NonNullable<Awaited<ReturnType<typeof getDb>>>;

const RESOLVIDOS = [...STATUS_RESOLVIDOS];

/** Fuso de São Paulo em segundos. O Brasil não tem mais horário de verão, então é constante. */
const OFFSET_SP_SEG = -3 * 3600;

/** Epoch-ms → dia civil de São Paulo, para agrupar a tendência sem o dia virar no meio da tarde. */
function diaSP(coluna: AnyColumn): SQL {
  return sql`DATE(FROM_UNIXTIME(${coluna}/1000 + ${OFFSET_SP_SEG}))`;
}

/**
 * Condição "esta coluna de epoch-ms cai na janela". Sem `de` = sem limite inferior.
 * Comparação em `sql` (e não `gte`/`lte`) porque o helper serve três colunas diferentes
 * (`createdAt`, `resolvedAt`, `evaluatedAt`) e os operadores tipados amarram a coluna exata.
 */

/**
 * ⚠️ **JANELA POR ABERTURA — o painel inteiro fala de UMA população** (set/2026).
 *
 * Todo indicador desta tela recorta por `tickets.createdAt`: "os chamados abertos no intervalo".
 * Resolvidos, tempo de resolução, 1ª resposta, nota e feedback são desse mesmo conjunto — "dos que
 * entraram no período, quantos já saíram e em quanto tempo".
 *
 * Antes cada métrica tinha a sua própria base: status/categoria/setor pela abertura, resolvidos e
 * tempo pela RESOLUÇÃO, nota pela data da avaliação. Três populações na mesma tela produziam
 * leituras que pareciam defeito — 6 chamados abertos convivendo com 12 resolvidos, e mediana de
 * "86 dias" sob um filtro de 7 dias (a duração de um chamado de junho resolvido anteontem). Estava
 * correto pela definição de cada métrica e errado como painel: o operador filtra uma data
 * esperando ver **aqueles** chamados, não três recortes sobrepostos.
 *
 * 📌 O que se perde, de propósito: "Resolvidos" deixa de medir a vazão do time no período (quanto
 * saiu, inclusive do passivo antigo) e passa a medir o desfecho da safra que entrou. Para olhar o
 * passivo antigo, o caminho é "Todo o histórico" — a janela sem início.
 */
const JANELA_POR_ABERTURA = tickets.createdAt;

// ─── Tipos de saída ───────────────────────────────────────────────────────────

export interface ContagemRotulada {
  rotulo: string;
  qtd: number;
}

export interface PontoTendencia {
  dia: string;
  criados: number;
  resolvidos: number;
}

export interface LinhaAtendente {
  id: number;
  nome: string;
  abertos: number;
  resolvidos: number;
  tempoMedianoMs: number | null;
  notaMedia: number | null;
  qtdAvaliacoes: number;
}

export interface Feedback {
  id: number;
  ticketDisplayId: string;
  ticketTitle: string;
  ticketCategory: string;
  atendente: string | null;
  setor: string | null;
  nota: number;
  observacao: string;
  quando: number;
}

// ─── Blocos reutilizáveis ─────────────────────────────────────────────────────

/**
 * Durações de resolução dos chamados **abertos na janela** que já foram resolvidos, com o atendente
 * ao lado — a MESMA consulta alimenta a mediana geral e a de cada atendente (ver nota no topo).
 *
 * ⚠️ A janela filtra `createdAt`, não `resolvedAt` (set/2026, ver `JANELA_POR_ABERTURA` abaixo).
 */
async function duracoesResolucao(
  db: Conexao,
  janela: Janela,
  ...extra: (SQL | undefined)[]
): Promise<{ atendenteId: number | null; atendenteNome: string | null; ms: number }[]> {
  const linhas = await db
    .select({
      atendenteId: tickets.assignedToId,
      atendenteNome: tickets.assignedToName,
      ms: numeroSql(sql`${tickets.resolvedAt} - ${tickets.createdAt}`),
    })
    .from(tickets)
    .where(and(isNotNull(tickets.resolvedAt), naJanela(tickets.createdAt, janela), ...extra));

  /* Duração negativa só existiria com marco corrompido — melhor descartar que exibir "-2d". */
  return linhas.flatMap((l) =>
    l.ms == null || l.ms < 0
      ? []
      : [{ atendenteId: l.atendenteId, atendenteNome: l.atendenteNome ?? null, ms: l.ms }],
  );
}

/** Durações até a 1ª resposta dos chamados **abertos na janela** que já foram pegos. */
async function duracoesPrimeiraResposta(
  db: Conexao,
  janela: Janela,
  ...extra: (SQL | undefined)[]
): Promise<number[]> {
  const linhas = await db
    .select({ ms: numeroSql(sql`${tickets.firstResponseAt} - ${tickets.createdAt}`) })
    .from(tickets)
    .where(
      and(isNotNull(tickets.firstResponseAt), naJanela(tickets.createdAt, janela), ...extra),
    );

  return linhas.map((l) => l.ms).filter((ms): ms is number => ms != null && ms >= 0);
}

/**
 * Contagem por status dos chamados **criados na janela**.
 *
 * ⚠️ Até set/2026 esta consulta não tinha janela: o backlog era "foto do agora" e, com filtro de
 * 30 dias, o cartão "Em aberto" somava chamado de qualquer época. Com data inicial e final na tela
 * isso virou contradição — pedir agosto e receber um número que inclui março. A janela passou a
 * valer aqui também, então "em aberto" agora significa **criado no intervalo e ainda sem
 * resolução**. Quem quiser o backlog inteiro escolhe "Todo o histórico", que é a janela sem início.
 */
async function contarPorStatus(
  db: Conexao,
  janela: Janela,
  ...extra: (SQL | undefined)[]
): Promise<ContagemRotulada[]> {
  return db
    .select({ rotulo: tickets.status, qtd: somaSql(sql`COUNT(*)`) })
    .from(tickets)
    .where(and(naJanela(tickets.createdAt, janela), ...extra))
    .groupBy(tickets.status);
}

async function contar(db: Conexao, ...cond: (SQL | undefined)[]): Promise<number> {
  const [linha] = await db
    .select({ qtd: somaSql(sql`COUNT(*)`) })
    .from(tickets)
    .where(and(...cond));
  return linha?.qtd ?? 0;
}

/**
 * Nota média + volume de avaliações de um recorte.
 *
 * Junta `tickets` **sempre**: é o que faz os filtros da visão geral (categoria, prioridade,
 * status, setor) valerem também sobre a nota. Sem o join, filtrar por "Crítica" mudaria todos os
 * números menos a nota — e um painel onde um cartão ignora o filtro é pior que um painel sem
 * filtro, porque ninguém desconfia.
 */
async function notaMedia(
  db: Conexao,
  janela: Janela,
  filtros?: FiltrosChamado,
  extra?: SQL,
): Promise<{ nota: number | null; qtd: number }> {
  const [linha] = await db
    .select({
      nota: numeroSql(sql`AVG(${ticketEvaluations.rating})`),
      qtd: somaSql(sql`COUNT(*)`),
    })
    .from(ticketEvaluations)
    .innerJoin(tickets, eq(ticketEvaluations.ticketId, tickets.id))
    /* Pela ABERTURA do chamado, não pela data da avaliação (ver `JANELA_POR_ABERTURA`): a nota
       precisa ser a dos mesmos chamados que os outros cartões contam. */
    .where(and(naJanela(JANELA_POR_ABERTURA, janela), ...condicoesFiltro(filtros), extra));
  return { nota: linha?.nota ?? null, qtd: linha?.qtd ?? 0 };
}

const somaAbertos = (contagens: ContagemRotulada[]) =>
  contagens.filter((s) => !estaResolvido(s.rotulo)).reduce((a, s) => a + s.qtd, 0);

/** Quantos chamados de uma contagem por status estão naquela etapa (ver `etapaDoStatus`). */
const somaDaEtapa = (contagens: ContagemRotulada[], etapa: EtapaChamado) =>
  contagens.filter((s) => etapaDoStatus(s.rotulo) === etapa).reduce((a, s) => a + s.qtd, 0);

/**
 * Taxa de resolução da safra ANTERIOR olhada na mesma idade da atual (ver `corteDaMesmaIdade`):
 * dos chamados abertos no período anterior, quantos % já estavam resolvidos no instante
 * equivalente. `null` sem período anterior ("todo o histórico") ou sem entradas nele.
 */
async function taxaAnteriorNaMesmaIdade(
  db: Conexao,
  janela: Janela,
  agora: number,
  ...extra: (SQL | undefined)[]
): Promise<number | null> {
  const anterior = janelaAnteriorDaJanela(janela);
  if (!anterior || janela.de == null) return null;
  const daSafraAnterior = and(
    gte(tickets.createdAt, anterior.de),
    lt(tickets.createdAt, anterior.ate),
    ...extra,
  );
  const corte = corteDaMesmaIdade({ de: janela.de, ate: janela.ate }, agora);
  const [entradas, resolvidos] = await Promise.all([
    contar(db, daSafraAnterior),
    /* ⚠️ `resolvedAt` aqui é CORTE de idade, não janela: a população continua sendo a dos abertos
       no período anterior (`createdAt`), como manda `JANELA_POR_ABERTURA`. */
    contar(db, daSafraAnterior, isNotNull(tickets.resolvedAt), lte(tickets.resolvedAt, corte)),
  ]);
  return taxaResolucao(resolvidos, entradas);
}

/**
 * **Atendente ATIVO**: conta habilitada (`enabled`, o toggle "Usuário habilitado" do
 * Gerenciamento de Usuários) e cadastro aprovado. Quem saiu da empresa fica desabilitado, e um
 * ex-atendente ocupando linha na tabela e opção no filtro só suja a leitura do gestor.
 *
 * ⚠️ Isto esconde a **PESSOA**, não os chamados dela: os totais gerais (backlog, resolvidos,
 * tempos) continuam contando tudo, senão a soma da tabela por atendente deixaria de fechar com o
 * KPI sem nenhuma explicação na tela. É o mesmo tratamento que chamado sem responsável já recebe.
 */
const ATENDENTE_ATIVO = eq(users.enabled, true);

/** Ids dos atendentes ativos — gate único das visões por atendente (tabela + opções de filtro). */
async function idsAtendentesAtivos(db: Conexao): Promise<Set<number>> {
  const linhas = await db
    .selectDistinct({ id: users.id })
    .from(tickets)
    .innerJoin(users, eq(tickets.assignedToId, users.id))
    .where(ATENDENTE_ATIVO);
  return new Set(linhas.map((l) => l.id));
}

// ─── Filtros ──────────────────────────────────────────────────────────────────

/**
 * Condição da BASE de um recorte — a mesma regra que os KPIs usam, para o drill-down abrir
 * exatamente os chamados que o número contou (ver `BASES_RECORTE` no shared).
 */
function condicaoDaBase(base: BaseRecorte, janela: Janela): SQL {
  /* "abertos" carrega a janela como as outras duas: o KPI conta os criados no intervalo que
     seguem sem resolução, então a lista do drill-down precisa da MESMA condição — senão o número
     e a lista que ele abre falariam de populações diferentes. */
  if (base === "abertos") {
    return and(notInArray(tickets.status, RESOLVIDOS), naJanela(tickets.createdAt, janela))!;
  }
  /* As duas metades de "abertos", pela MESMA lista de status que os cartões somam
     (`somaDaEtapa` → `etapaDoStatus`). */
  if (base === "aguardando") {
    return and(
      inArray(tickets.status, [...STATUS_AGUARDANDO_ATENDIMENTO]),
      naJanela(tickets.createdAt, janela),
    )!;
  }
  if (base === "andamento") {
    return and(
      inArray(tickets.status, [...STATUS_EM_ANDAMENTO]),
      naJanela(tickets.createdAt, janela),
    )!;
  }
  if (base === "resolvidos") {
    /* Abertos na janela QUE JÁ FORAM resolvidos — a mesma base do KPI (ver `JANELA_POR_ABERTURA`). */
    return and(isNotNull(tickets.resolvedAt), naJanela(tickets.createdAt, janela))!;
  }
  return naJanela(tickets.createdAt, janela);
}

// ─── Visão pessoal ────────────────────────────────────────────────────────────

export interface IndicadoresPessoais {
  comoSolicitante: {
    abertos: number;
    aguardandoMinhaResposta: number;
    criadosNoPeriodo: number;
    resolvidosNoPeriodo: number;
    tempoMedianoMs: number | null;
    porStatus: ContagemRotulada[];
  };
  /** `null` quando a pessoa nunca recebeu chamado — não atende, a seção só teria zeros. */
  comoAtendente: {
    abertos: number;
    resolvidosNoPeriodo: number;
    /** % dos atribuídos a mim no período que já resolvi. */
    taxaResolucaoPct: number | null;
    /** A mesma taxa, do período anterior olhado na mesma idade (ver `corteDaMesmaIdade`). */
    taxaResolucaoAnteriorPct: number | null;
    tempoMedianoMs: number | null;
    tempoMedioMs: number | null;
    notaMedia: number | null;
    qtdAvaliacoes: number;
    porStatus: ContagemRotulada[];
  } | null;
}

export async function getIndicadoresPessoais(
  userId: number,
  intervalo: IntervaloData | undefined,
  agora = Date.now(),
): Promise<IndicadoresPessoais | null> {
  const db = await getDb();
  if (!db) return null;

  const janela = janelaDoIntervalo(intervalo, agora);
  const abri = eq(tickets.createdById, userId);
  const atendo = eq(tickets.assignedToId, userId);
  /* Aberto na janela E já resolvido — ver `JANELA_POR_ABERTURA`. */
  const resolvidoNaJanela = and(isNotNull(tickets.resolvedAt), naJanela(tickets.createdAt, janela));

  const [statusAbri, criados, resolvidosMeus, duracoesMeus, atribuidosTotal] = await Promise.all([
    contarPorStatus(db, janela, abri),
    contar(db, abri, naJanela(tickets.createdAt, janela)),
    contar(db, abri, resolvidoNaJanela),
    duracoesResolucao(db, janela, abri),
    /* SEM janela de propósito: não é um número na tela, é o que decide se a pessoa ATENDE — quem
       recebeu chamados só no ano passado continua tendo a seção de atendimento (vazia no período
       escolhido, que é a informação correta), em vez de a seção sumir da tela. */
    contar(db, atendo),
  ]);

  const comoSolicitante = {
    abertos: somaAbertos(statusAbri),
    aguardandoMinhaResposta: statusAbri
      .filter((s) => aguardaSolicitante(s.rotulo))
      .reduce((a, s) => a + s.qtd, 0),
    criadosNoPeriodo: criados,
    resolvidosNoPeriodo: resolvidosMeus,
    tempoMedianoMs: mediana(duracoesMeus.map((d) => d.ms)),
    porStatus: statusAbri,
  };

  if (atribuidosTotal === 0) return { comoSolicitante, comoAtendente: null };

  const [statusAtendo, resolvidos, taxaAnterior, duracoes, avaliacoes] = await Promise.all([
    contarPorStatus(db, janela, atendo),
    contar(db, atendo, resolvidoNaJanela),
    taxaAnteriorNaMesmaIdade(db, janela, agora, atendo),
    duracoesResolucao(db, janela, atendo),
    /* A visão pessoal não tem filtros — o recorte é a própria pessoa. */
    notaMedia(db, janela, undefined, eq(ticketEvaluations.assignedToId, userId)),
  ]);

  const ms = duracoes.map((d) => d.ms);
  return {
    comoSolicitante,
    comoAtendente: {
      abertos: somaAbertos(statusAtendo),
      resolvidosNoPeriodo: resolvidos,
      taxaResolucaoPct: taxaResolucao(
        resolvidos,
        statusAtendo.reduce((a, s) => a + s.qtd, 0),
      ),
      taxaResolucaoAnteriorPct: taxaAnterior,
      tempoMedianoMs: mediana(ms),
      tempoMedioMs: media(ms),
      notaMedia: avaliacoes.nota,
      qtdAvaliacoes: avaliacoes.qtd,
      porStatus: statusAtendo,
    },
  };
}

// ─── Visão geral ──────────────────────────────────────────────────────────────

export interface IndicadoresGerais {
  /**
   * As três etapas das Entradas (nov/2026): `aguardandoAtendimento + emAndamento +
   * resolvidosNoPeriodo = criadosNoPeriodo`. Antes havia um só "Em aberto", que juntava a fila
   * parada com o que o suporte já estava atendendo.
   */
  aguardandoAtendimento: number;
  emAndamento: number;
  criadosNoPeriodo: number;
  criadosPeriodoAnterior: number | null;
  resolvidosNoPeriodo: number;
  /** % das entradas já resolvido. */
  taxaResolucaoPct: number | null;
  /** A mesma taxa, do período anterior olhado na mesma idade (ver `corteDaMesmaIdade`). */
  taxaResolucaoAnteriorPct: number | null;
  tempoResolucaoMedianoMs: number | null;
  tempoResolucaoMedioMs: number | null;
  tempoPrimeiraRespostaMedianoMs: number | null;
  notaMedia: number | null;
  qtdAvaliacoes: number;
  porStatus: ContagemRotulada[];
  porCategoria: ContagemRotulada[];
  porPrioridade: ContagemRotulada[];
  porSetor: ContagemRotulada[];
  tendencia: PontoTendencia[];
  porAtendente: LinhaAtendente[];
  feedbacks: Feedback[];
}

export async function getIndicadoresGerais(
  intervalo: IntervaloData | undefined,
  filtros: FiltrosChamado = {},
  agora = Date.now(),
): Promise<IndicadoresGerais | null> {
  const db = await getDb();
  if (!db) return null;

  const janela = janelaDoIntervalo(intervalo, agora);
  const anterior = janelaAnteriorDaJanela(janela);

  /* Os filtros entram em TODA condição base, então nenhum agregado escapa deles. Cartão que
     ignorasse o filtro seria pior que não ter filtro: ninguém desconfiaria do número. */
  const f = condicoesFiltro(filtros);
  const criadoNaJanela = and(naJanela(JANELA_POR_ABERTURA, janela), ...f)!;
  /* "Resolvidos" = dos abertos na janela, os que já saíram — ver `JANELA_POR_ABERTURA`. */
  const resolvidoNaJanela = and(
    isNotNull(tickets.resolvedAt),
    naJanela(JANELA_POR_ABERTURA, janela),
    ...f,
  )!;
  const semSetor = "Sem setor";

  const [
    porStatus,
    porCategoria,
    porPrioridade,
    porSetor,
    criados,
    criadosAntes,
    resolvidos,
    taxaAnterior,
    duracoes,
    duracoesResposta,
    ativos,
    avaliacoes,
    tendCriados,
    tendResolvidos,
    atendentes,
    notasPorAtendente,
    feedbacks,
  ] = await Promise.all([
    contarPorStatus(db, janela, ...f),
    db
      .select({ rotulo: tickets.category, qtd: somaSql(sql`COUNT(*)`) })
      .from(tickets)
      .where(criadoNaJanela)
      .groupBy(tickets.category),
    db
      .select({ rotulo: tickets.priority, qtd: somaSql(sql`COUNT(*)`) })
      .from(tickets)
      .where(criadoNaJanela)
      .groupBy(tickets.priority),
    db
      .select({
        rotulo: textoSql(sql`COALESCE(${departments.name}, ${semSetor})`),
        qtd: somaSql(sql`COUNT(*)`),
      })
      .from(tickets)
      .leftJoin(departments, eq(tickets.departmentId, departments.id))
      .where(criadoNaJanela)
      .groupBy(sql`COALESCE(${departments.name}, ${semSetor})`),
    contar(db, criadoNaJanela),
    anterior
      ? contar(db, gte(tickets.createdAt, anterior.de), lt(tickets.createdAt, anterior.ate), ...f)
      : Promise.resolve(null),
    contar(db, resolvidoNaJanela),
    taxaAnteriorNaMesmaIdade(db, janela, agora, ...f),
    duracoesResolucao(db, janela, ...f),
    duracoesPrimeiraResposta(db, janela, ...f),
    idsAtendentesAtivos(db),
    notaMedia(db, janela, filtros),
    /*
      As DUAS séries são agrupadas pelo dia de ABERTURA: "entraram × desses, quantos já saíram".
      Agrupar os resolvidos pelo dia da RESOLUÇÃO colocaria pontos fora do eixo — a safra da janela
      pode ser resolvida depois do fim dela —, e as duas linhas passariam a falar de dias
      diferentes no mesmo gráfico.
    */
    db
      .select({ dia: textoSql(diaSP(tickets.createdAt)), qtd: somaSql(sql`COUNT(*)`) })
      .from(tickets)
      .where(criadoNaJanela)
      .groupBy(diaSP(tickets.createdAt)),
    db
      .select({ dia: textoSql(diaSP(tickets.createdAt)), qtd: somaSql(sql`COUNT(*)`) })
      .from(tickets)
      .where(resolvidoNaJanela)
      .groupBy(diaSP(tickets.createdAt)),
    /* Fila do atendente — dos chamados CRIADOS NA JANELA que seguem sem resolução, como o
       `porStatus`. Sem a janela, a coluna "na fila" contaria chamado de fora do intervalo e a
       tabela por atendente contradiria o KPI logo acima dela. */
    /* ⚠️ Agrupa só por `assignedToId`. Agrupar também pelo NOME dividia o mesmo atendente em
       duas linhas quando o nome mudou no meio do histórico, e a contagem "na fila" saía
       subestimada (só a linha que vencia o `Map` contava). O nome canônico vem do join. */
    db
      .select({
        id: tickets.assignedToId,
        nome: textoSql(sql`COALESCE(MAX(${users.name}), '')`),
        abertos: somaSql(sql`COUNT(*)`),
      })
      .from(tickets)
      .innerJoin(users, eq(tickets.assignedToId, users.id))
      .where(
        and(
          notInArray(tickets.status, RESOLVIDOS),
          naJanela(tickets.createdAt, janela),
          ATENDENTE_ATIVO,
          ...f,
        ),
      )
      .groupBy(tickets.assignedToId),
    db
      .select({
        id: ticketEvaluations.assignedToId,
        nota: numeroSql(sql`AVG(${ticketEvaluations.rating})`),
        qtd: somaSql(sql`COUNT(*)`),
      })
      .from(ticketEvaluations)
      .innerJoin(tickets, eq(ticketEvaluations.ticketId, tickets.id))
      .where(
        and(
          isNotNull(ticketEvaluations.assignedToId),
          naJanela(JANELA_POR_ABERTURA, janela),
          ...f,
        ),
      )
      .groupBy(ticketEvaluations.assignedToId),
    /* Feedbacks: só avaliações COM texto — é o que o gestor quer ler. Teto de 100 para a tela não
       virar dump; o histórico completo continua na aba Avaliações. */
    db
      .select({
        id: ticketEvaluations.id,
        ticketDisplayId: ticketEvaluations.ticketDisplayId,
        ticketTitle: ticketEvaluations.ticketTitle,
        ticketCategory: ticketEvaluations.ticketCategory,
        atendente: ticketEvaluations.assignedToName,
        setor: ticketEvaluations.evaluatorSectorName,
        nota: ticketEvaluations.rating,
        observacao: ticketEvaluations.observation,
        quando: ticketEvaluations.evaluatedAt,
      })
      .from(ticketEvaluations)
      .innerJoin(tickets, eq(ticketEvaluations.ticketId, tickets.id))
      .where(
        and(
          isNotNull(ticketEvaluations.observation),
          ne(ticketEvaluations.observation, ""),
          naJanela(JANELA_POR_ABERTURA, janela),
          ...f,
        ),
      )
      .orderBy(sql`${ticketEvaluations.evaluatedAt} DESC`)
      .limit(100),
  ]);

  /* Tendência: une os dois agregados por dia. Dia que só teve resolução (ou só abertura) entra
     com 0 do outro lado, senão a linha some no dia e mente sobre a inclinação. */
  const dias = new Map<string, PontoTendencia>();
  const ponto = (dia: string) =>
    dias.get(dia) ?? (dias.set(dia, { dia, criados: 0, resolvidos: 0 }), dias.get(dia)!);
  for (const c of tendCriados) ponto(c.dia).criados = c.qtd;
  for (const r of tendResolvidos) ponto(r.dia).resolvidos = r.qtd;

  /* Resolvidos e mediana por atendente saem da MESMA lista de durações já em memória — nada de
     uma consulta por atendente. O nome vem junto, para quem resolveu no período mas hoje está
     com a fila zerada continuar aparecendo na tabela. */
  const msPorAtendente = new Map<number, number[]>();
  const nomePorId = new Map<number, string>();
  for (const d of duracoes) {
    if (d.atendenteId == null) continue;
    const lista = msPorAtendente.get(d.atendenteId) ?? [];
    lista.push(d.ms);
    msPorAtendente.set(d.atendenteId, lista);
    if (d.atendenteNome) nomePorId.set(d.atendenteId, d.atendenteNome);
  }
  for (const a of atendentes) if (a.id != null && a.nome) nomePorId.set(a.id, a.nome);

  const notaPorId = new Map(notasPorAtendente.map((n) => [n.id, n]));
  const abertosPorId = new Map(
    atendentes.flatMap((a) => (a.id == null ? [] : [[a.id, a.abertos] as const])),
  );

  /* Quem resolveu no período entra pelas durações, mesmo sem fila hoje — mas só se estiver
     ATIVO (ver ATENDENTE_ATIVO): o backlog já vem filtrado, as durações e as notas não. */
  const idsAtendentes = new Set<number>(
    [
      ...Array.from(abertosPorId.keys()),
      ...Array.from(msPorAtendente.keys()),
      ...notasPorAtendente.flatMap((n) => (n.id == null ? [] : [n.id])),
    ].filter((id) => ativos.has(id)),
  );

  const porAtendente: LinhaAtendente[] = Array.from(idsAtendentes)
    .map((id) => ({
      id,
      nome: nomePorId.get(id) ?? `Atendente #${id}`,
      abertos: abertosPorId.get(id) ?? 0,
      resolvidos: msPorAtendente.get(id)?.length ?? 0,
      tempoMedianoMs: mediana(msPorAtendente.get(id) ?? []),
      notaMedia: notaPorId.get(id)?.nota ?? null,
      qtdAvaliacoes: notaPorId.get(id)?.qtd ?? 0,
    }))
    .sort((a, b) => b.resolvidos - a.resolvidos || b.abertos - a.abertos);

  const ms = duracoes.map((d) => d.ms);
  return {
    aguardandoAtendimento: somaDaEtapa(porStatus, "aguardando"),
    emAndamento: somaDaEtapa(porStatus, "andamento"),
    criadosNoPeriodo: criados,
    criadosPeriodoAnterior: criadosAntes,
    resolvidosNoPeriodo: resolvidos,
    taxaResolucaoPct: taxaResolucao(resolvidos, criados),
    taxaResolucaoAnteriorPct: taxaAnterior,
    tempoResolucaoMedianoMs: mediana(ms),
    tempoResolucaoMedioMs: media(ms),
    tempoPrimeiraRespostaMedianoMs: mediana(duracoesResposta),
    notaMedia: avaliacoes.nota,
    qtdAvaliacoes: avaliacoes.qtd,
    porStatus,
    porCategoria,
    porPrioridade,
    porSetor,
    tendencia: Array.from(dias.values()).sort((a, b) => a.dia.localeCompare(b.dia)),
    porAtendente,
    feedbacks: feedbacks.map((f) => ({ ...f, observacao: f.observacao ?? "" })),
  };
}

// ─── Opções de filtro ─────────────────────────────────────────────────────────

export type OpcoesFiltro = Record<DimensaoFiltro, OpcaoFiltro[]>;

/**
 * Opções de cada dimensão, montadas a partir do **registro** `DIMENSOES_FILTRO` — dimensão nova
 * aparece na barra de filtros assim que ganhar sua entrada aqui.
 *
 * ⚠️ As opções são do UNIVERSO INTEIRO, de propósito: se saíssem do resultado já filtrado, o
 * valor desapareceria da lista no instante em que fosse selecionado e não daria para desmarcar
 * nem combinar dois valores. Categoria/prioridade/status vêm dos enums do shared (zero consulta);
 * só atendentes e setores precisam do banco.
 */
export async function getOpcoesFiltro(): Promise<OpcoesFiltro | null> {
  const db = await getDb();
  if (!db) return null;

  const [atendentes, solicitantes, setores] = await Promise.all([
    /* Nome vem de `sys_usuarios`, NÃO de `tickets.assignedToName`: este último é um retrato
       denormalizado do momento da atribuição, então quem trocou de nome aparecia DUAS vezes na
       lista (visto em dev: "Usuário Demo" e "Suporte TI", ambos id 1). */
    db
      .selectDistinct({ id: users.id, nome: users.name })
      .from(tickets)
      .innerJoin(users, eq(tickets.assignedToId, users.id))
      .where(ATENDENTE_ATIVO)
      .orderBy(asc(users.name)),
    /*
      Quem ABRIU — mesma lição do nome (junta em `sys_usuarios`, não usa `createdByName`), mas
      ⚠️ SEM o `ATENDENTE_ATIVO` de propósito.

      Atender é fato do PRESENTE: quem foi desligado não deve aparecer na lista de quem trabalha
      chamado. Ter aberto é fato do PASSADO, e os chamados de quem saiu continuam na tela — filtrá-lo
      para fora daria um filtro silenciosamente incompleto, em que o operador vê o chamado na lista
      e não acha o nome no filtro que o isolaria.
    */
    db
      .selectDistinct({ id: users.id, nome: users.name })
      .from(tickets)
      .innerJoin(users, eq(tickets.createdById, users.id))
      .orderBy(asc(users.name)),
    db.select({ id: departments.id, nome: departments.name }).from(departments).orderBy(asc(departments.name)),
  ]);

  return {
    /*
      "Não atribuído" primeiro, como o "Sem setor": é o balde ACIONÁVEL — chamado esperando triagem
      é o que some da vista justamente por não ter dono. O rótulo repete o que a coluna Responsável
      já mostra na tabela, para o operador reconhecer o que está pedindo.
      ⚠️ Vem fixo, e não do banco: a lista sai de um `innerJoin` com `sys_usuarios`, que por
      construção descarta as linhas sem responsável — quem nunca foi atribuído não tem usuário para
      casar. Ele existe mesmo quando o resultado é zero, igual ao "Sem setor"; lista vazia ali é a
      resposta "ninguém sem responsável", que também é informação.
    */
    atendentes: [
      { valor: SEM_ATENDENTE, rotulo: "Não atribuído" },
      ...atendentes.map((a) => ({ valor: String(a.id), rotulo: a.nome })),
    ],
    solicitantes: solicitantes.map((s) => ({ valor: String(s.id), rotulo: s.nome })),
    /* "Sem setor" primeiro: é o balde que o gestor costuma querer caçar (cadastro incompleto). */
    setores: [
      { valor: SEM_SETOR, rotulo: "Sem setor" },
      ...setores.map((s) => ({ valor: String(s.id), rotulo: s.nome })),
    ],
    categorias: CATEGORIAS_CHAMADO.map((c) => ({ valor: c, rotulo: c })),
    prioridades: PRIORIDADES_CHAMADO.map((p) => ({ valor: p, rotulo: p })),
    status: STATUS_CHAMADO.map((s) => ({ valor: s, rotulo: s })),
  };
}

// ─── Drill-down: os chamados por trás do número ───────────────────────────────

export interface ChamadoDoRecorte {
  id: number;
  ticketId: string;
  titulo: string;
  status: string;
  prioridade: string;
  categoria: string;
  setor: string | null;
  atendente: string | null;
  solicitante: string;
  createdAt: number;
  resolvedAt: number | null;
  /** Tempo de resolução, ou o tempo em aberto até agora — o que estiver disponível. */
  duracaoMs: number | null;
}

export interface PaginaChamados {
  total: number;
  itens: ChamadoDoRecorte[];
}

/**
 * Lista os chamados de um recorte — o drill-through do KPI até o chamado.
 *
 * Usa **as mesmas** `condicaoDaBase` + `condicoesFiltro` dos agregados, então a lista sempre bate
 * com o número clicado. Se algum dia divergir, o culpado é uma condição escrita à mão em vez de
 * reaproveitada daqui.
 *
 * Paginado no servidor (`LIMIT`/`OFFSET` + `COUNT` na mesma janela): um recorte largo em "todo o
 * período" pode ter milhares de chamados, e trazer tudo para paginar no cliente anularia o
 * cuidado que o resto do arquivo tem com payload.
 */
export async function listarChamadosDoRecorte(
  intervalo: IntervaloData | undefined,
  filtros: FiltrosChamado,
  base: BaseRecorte,
  pagina: number,
  tamanho: number,
  agora = Date.now(),
): Promise<PaginaChamados | null> {
  const db = await getDb();
  if (!db) return null;

  const janela = janelaDoIntervalo(intervalo, agora);
  const onde = and(condicaoDaBase(base, janela), ...condicoesFiltro(filtros));

  /* Mais recente primeiro pela coluna que DEFINE o recorte: num recorte de resolvidos, ordenar
     por criação mostraria "os mais novos" em vez de "os últimos resolvidos". */
  const ordem = base === "resolvidos" ? desc(tickets.resolvedAt) : desc(tickets.createdAt);

  const [linhas, total] = await Promise.all([
    db
      .select({
        id: tickets.id,
        ticketId: tickets.ticketId,
        titulo: tickets.title,
        status: tickets.status,
        prioridade: tickets.priority,
        categoria: tickets.category,
        setor: departments.name,
        atendente: tickets.assignedToName,
        solicitante: tickets.createdByName,
        createdAt: tickets.createdAt,
        resolvedAt: tickets.resolvedAt,
      })
      .from(tickets)
      .leftJoin(departments, eq(tickets.departmentId, departments.id))
      .where(onde)
      .orderBy(ordem)
      .limit(tamanho)
      .offset(Math.max(0, (pagina - 1) * tamanho)),
    contar(db, onde),
  ]);

  return {
    total,
    itens: linhas.map((l) => ({
      ...l,
      setor: l.setor ?? null,
      atendente: l.atendente ?? null,
      resolvedAt: l.resolvedAt ?? null,
      duracaoMs: l.resolvedAt != null ? l.resolvedAt - l.createdAt : agora - l.createdAt,
    })),
  };
}

// ─── Avaliações por atendente (aba Avaliações) ────────────────────────────────

export interface AvaliacaoPorAtendente {
  id: number;
  nome: string;
  qtd: number;
  notaMedia: number | null;
  /** Quantas dessas avaliações vieram com comentário escrito. */
  comentarios: number;
}

/**
 * Nota de cada atendente no período, com quantos comentários ele recebeu.
 *
 * É o que faltava para a aba Avaliações servir a um gestor: ela mostrava nota por **setor do
 * solicitante**, nunca por quem atendeu. O sigilo continua intacto — identifica o ATENDENTE
 * (que já responde pelo atendimento), nunca quem avaliou.
 *
 * 📌 Agrupa por `assignedToId` com o nome vindo de `sys_usuarios`: `assignedToName` é um retrato
 * do momento da avaliação, e em dev o mesmo id aparecia como "Suporte TI" e "Usuário Demo" —
 * agrupar pelo nome dividiria a pessoa em duas linhas. Só atendentes ATIVOS (ver `ATENDENTE_ATIVO`).
 */
export async function getAvaliacoesPorAtendente(
  intervalo: IntervaloData | undefined,
  agora = Date.now(),
): Promise<AvaliacaoPorAtendente[] | null> {
  const db = await getDb();
  if (!db) return null;

  const janela = janelaDoIntervalo(intervalo, agora);
  const linhas = await db
    .select({
      id: ticketEvaluations.assignedToId,
      nome: textoSql(sql`COALESCE(MAX(${users.name}), '')`),
      qtd: somaSql(sql`COUNT(*)`),
      notaMedia: numeroSql(sql`AVG(${ticketEvaluations.rating})`),
      comentarios: somaSql(
        sql`SUM(CASE WHEN ${ticketEvaluations.observation} IS NOT NULL AND ${ticketEvaluations.observation} <> '' THEN 1 ELSE 0 END)`,
      ),
    })
    .from(ticketEvaluations)
    .innerJoin(users, eq(ticketEvaluations.assignedToId, users.id))
    .where(and(naJanela(ticketEvaluations.evaluatedAt, janela), ATENDENTE_ATIVO))
    .groupBy(ticketEvaluations.assignedToId);

  return linhas
    .flatMap((l) =>
      l.id == null
        ? []
        : [
            {
              id: l.id,
              nome: l.nome || `Atendente #${l.id}`,
              qtd: l.qtd,
              notaMedia: l.notaMedia == null ? null : Math.round(l.notaMedia * 10) / 10,
              comentarios: l.comentarios,
            },
          ],
    )
    .sort((a, b) => b.qtd - a.qtd);
}
