import { useState, useMemo, useEffect } from 'react';
import { contar } from "@/lib/plural";
import { trpc } from '@/lib/trpc';
import { useAuth } from '@/_core/hooks/useAuth';
import { ACTIONS, hasPermission, MODULES } from '@shared/permissions';
import {
  Star, TrendingUp, Users, Clock, Filter, X,
  BarChart3, MessageSquare, Calendar, ChevronDown, ChevronUp
} from 'lucide-react';
import { formatDistanceToNow, format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { motion, AnimatePresence } from 'framer-motion';
import SegmentedTabs from '@/components/SegmentedTabs';
import KpiGrid from '@/components/KpiGrid';
import KpiCard from '@/components/templates/KpiCard';
import SingleSelectFilter from '@/components/SingleSelectFilter';
import IntervaloDataFilter from '@/components/IntervaloDataFilter';
import { CATEGORIAS_CHAMADO, janelaDoIntervalo } from "@shared/suporteIndicadores";
import { intervaloDoPeriodo, SEM_SETOR, type IntervaloData } from "@shared/suporteFiltros";
import { Button } from '@/components/ui/button';
import { DataTablePagination } from '@/components/DataTablePagination';
import { UserAvatarById } from '@/components/UserAvatar';

/** Sentinela do filtro "todas" — o `SingleSelectFilter` trafega string, e vazio nao seleciona. */
const TODAS = '__todas__';

/** Página do histórico: a lista vem inteira do período, então a fatia é feita aqui. */
const HIST_PAGE_SIZE = 10;

function StarDisplay({ rating, size = 16 }: { rating: number; size?: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={size}
          className={
            star <= rating
              ? 'fill-amber-400 text-amber-500'
              : 'fill-transparent text-muted-foreground/40'
          }
        />
      ))}
    </div>
  );
}

function RatingBar({ value, max = 5 }: { value: number; max?: number }) {
  const pct = (value / max) * 100;
  const color = value >= 4 ? 'bg-emerald-500' : value >= 3 ? 'bg-amber-500' : 'bg-red-500';
  return (
    <div className="flex items-center gap-2 flex-1">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.5 }}
          className={`h-full rounded-full ${color}`}
        />
      </div>
      <span className={`text-xs font-bold w-8 text-right ${
        value >= 4 ? 'text-emerald-700' : value >= 3 ? 'text-amber-500' : 'text-red-600'
      }`}>
        {value.toFixed(1)}
      </span>
    </div>
  );
}

// ─── Weekly Table Component ───────────────────────────────────────────────────
function WeeklyEvaluationsTable({ intervalo }: { intervalo: IntervaloData }) {
  const [expandedWeek, setExpandedWeek] = useState<string | null>(null);

  /* O endpoint desta aba fala em `Date`; o resto da tela fala em epoch-ms. A conversão é aqui, na
     borda, e não numa quarta cópia da conta de período — `janelaDoIntervalo` já resolve o "sem
     início = desde sempre" e o "sem fim = agora". */
  const { startDate, endDate } = useMemo(() => {
    const janela = janelaDoIntervalo(intervalo, Date.now());
    return {
      startDate: janela.de == null ? undefined : new Date(janela.de),
      endDate: new Date(janela.ate),
    };
  }, [intervalo]);

  const { data: rawData = [], isLoading } = trpc.ticketEvaluations.byWeekAndSector.useQuery(
    { startDate, endDate },
    { enabled: true }
  );

  // Group by week
  const weekGroups = useMemo(() => {
    const map = new Map<string, {
      yearWeek: string;
      weekStart: string;
      sectors: Array<{ sector: string | null; averageRating: number; totalEvaluations: number }>;
      weekAverage: number;
      weekTotal: number;
    }>();

    for (const row of rawData) {
      const key = row.yearWeek;
      if (!map.has(key)) {
        map.set(key, {
          yearWeek: row.yearWeek,
          weekStart: row.weekStart,
          sectors: [],
          weekAverage: 0,
          weekTotal: 0,
        });
      }
      const group = map.get(key)!;
      group.sectors.push({
        sector: row.sector,
        averageRating: row.averageRating,
        totalEvaluations: row.totalEvaluations,
      });
    }

    // Compute week-level averages
    type SectorEntry = { sector: string | null; averageRating: number; totalEvaluations: number };
    map.forEach((group) => {
      const totalEvals = group.sectors.reduce((s: number, r: SectorEntry) => s + r.totalEvaluations, 0);
      const weightedSum = group.sectors.reduce((s: number, r: SectorEntry) => s + r.averageRating * r.totalEvaluations, 0);
      group.weekTotal = totalEvals;
      group.weekAverage = totalEvals > 0 ? weightedSum / totalEvals : 0;
    });

    /* `yearWeek` é a chave ISO `YYYYWW` — ordena como número (mais recente primeiro), o que vale
       qualquer que seja o tipo que chegue do servidor. */
    return Array.from(map.values()).sort((a, b) => Number(b.yearWeek) - Number(a.yearWeek));
  }, [rawData]);

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="bg-card border border-border rounded-xl p-4 animate-pulse h-16" />
        ))}
      </div>
    );
  }

  if (weekGroups.length === 0) {
    return (
      <div className="bg-card border border-border rounded-xl p-8 text-center">
        <Calendar size={32} className="mx-auto mb-3 text-muted-foreground/60" />
        <p className="text-muted-foreground text-sm">Nenhuma avaliação encontrada no período selecionado.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {weekGroups.map((week, idx) => {
        const isExpanded = expandedWeek === week.yearWeek;
        let weekLabel = '';
        try {
          const parsed = parseISO(week.weekStart);
          weekLabel = `Semana de ${format(parsed, "d 'de' MMMM", { locale: ptBR })}`;
        } catch {
          weekLabel = `Semana ${week.yearWeek}`;
        }

        return (
          <motion.div
            key={week.yearWeek}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.04 }}
            className="bg-card border border-border rounded-xl overflow-hidden"
          >
            {/* Week Header — clickable to expand */}
            <button
              onClick={() => setExpandedWeek(isExpanded ? null : week.yearWeek)}
              className="flex w-full items-center justify-between px-5 py-4 transition-colors hover:bg-accent/50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-100 dark:bg-teal-950">
                  <Calendar size={15} className="text-teal-700 dark:text-teal-300" />
                </div>
                <div className="text-left">
                  <p className="text-sm font-semibold text-foreground">{weekLabel}</p>
                  <p className="text-xs text-muted-foreground">
                    {contar(week.weekTotal, "avaliação", "avaliações")} •{' '}
                    {contar(week.sectors.length, "setor", "setores")}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-4">
                {/* Week average badge */}
                <div className="flex items-center gap-2">
                  <StarDisplay rating={Math.round(week.weekAverage)} size={13} />
                  <span className={`text-sm font-bold ${
                    week.weekAverage >= 4 ? 'text-emerald-700' :
                    week.weekAverage >= 3 ? 'text-amber-500' : 'text-red-600'
                  }`}>
                    {week.weekAverage.toFixed(1)}
                  </span>
                </div>
                {isExpanded
                  ? <ChevronUp size={16} className="text-muted-foreground" />
                  : <ChevronDown size={16} className="text-muted-foreground" />
                }
              </div>
            </button>

            {/* Sector breakdown */}
            <AnimatePresence>
              {isExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden"
                >
                  <div className="border-t border-border px-5 pb-4 pt-1">
                    <div className="space-y-2 mt-2">
                      {week.sectors
                        .sort((a, b) => b.averageRating - a.averageRating)
                        .map((sector) => (
                          <div
                            key={sector.sector ?? 'sem-setor'}
                            className="flex items-center gap-2 sm:gap-3 bg-muted/30 rounded-lg px-3 py-2.5"
                          >
                            <div className="h-2 w-2 shrink-0 rounded-full bg-teal-400/70" />
                            <span className="text-sm text-muted-foreground w-28 sm:w-40 truncate shrink-0">
                              {sector.sector ?? 'Setor não informado'}
                            </span>
                            <RatingBar value={sector.averageRating} />
                            <span className="text-xs text-muted-foreground shrink-0 w-16 sm:w-20 text-right">
                              {sector.totalEvaluations} aval.
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        );
      })}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function TicketEvaluations() {
  const { user } = useAuth();
  /* Feedbacks são nominais (mostram o atendente), então o gate é a permissão de Indicadores —
     não o role. Assim diretor lê sem virar admin do portal; admin herda por hasPermission. */
  const podeVer = hasPermission(user, MODULES.SUPORTE_INDICADORES, ACTIONS.READ);

  /* Padrão: últimos 30 dias, o mesmo de antes — só que já expresso em intervalo, que é a língua
     que servidor e testes falam desde a migração dos Indicadores. */
  const [intervalo, setIntervalo] = useState<IntervaloData>(() =>
    intervaloDoPeriodo('30d', Date.now()),
  );
  const [filterRating, setFilterRating] = useState<number | undefined>();
  const [filterCategory, setFilterCategory] = useState<string | undefined>();
  const [filterAtendente, setFilterAtendente] = useState<number | undefined>();
  const [filterSetor, setFilterSetor] = useState<number | undefined>();
  /* "Só com comentário" é o que o gestor quer ler — 13 de 53 avaliações têm texto em dev. */
  const [soComComentario, setSoComComentario] = useState(false);
  const [paginaHist, setPaginaHist] = useState(1);
  const [activeTab, setActiveTab] = useState<'overview' | 'weekly' | 'history'>('overview');

  const { data: stats, isLoading: statsLoading } = trpc.ticketEvaluations.stats.useQuery(
    { intervalo },
    { enabled: podeVer },
  );

  const { data: evaluations = [], isLoading: listLoading } = trpc.ticketEvaluations.list.useQuery(
    {
      intervalo,
      rating: filterRating,
      category: filterCategory,
      assignedToId: filterAtendente,
      sectorId: filterSetor,
    },
    { enabled: podeVer }
  );

  /* `null` do servidor (banco fora) cai no mesmo caminho da lista vazia. */
  const { data: porAtendente } = trpc.ticketEvaluations.porAtendente.useQuery(
    { intervalo },
    { enabled: podeVer },
  );
  const atendentes = porAtendente ?? [];

  /* Opções de atendente/setor reusadas dos Indicadores (mesma permissão, já só com ATIVOS). */
  const { data: opcoes } = trpc.suporteIndicadores.opcoes.useQuery(undefined, {
    enabled: podeVer,
    staleTime: 5 * 60_000,
  });

  /* "Com comentário" e a paginação são client-side: o endpoint devolve o período inteiro. */
  const historico = useMemo(
    () => (soComComentario ? evaluations.filter((e) => e.observation?.trim()) : evaluations),
    [evaluations, soComComentario],
  );
  const historicoPagina = useMemo(
    () => historico.slice((paginaHist - 1) * HIST_PAGE_SIZE, paginaHist * HIST_PAGE_SIZE),
    [historico, paginaHist],
  );

  /* Filtro novo → volta para a 1ª página, senão fica numa página que não existe mais. */
  useEffect(() => {
    setPaginaHist(1);
  }, [intervalo, filterRating, filterCategory, filterAtendente, filterSetor, soComComentario]);

  /** Leva do bloco "por atendente" direto ao histórico já filtrado por ele. */
  const verAvaliacoesDe = (id: number, apenasComentarios: boolean) => {
    setFilterAtendente(id);
    setSoComComentario(apenasComentarios);
    setActiveTab('history');
  };

  if (!podeVer) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        <p>Você não tem permissão para ver as avaliações.</p>
      </div>
    );
  }

  const avgRating = stats?.averageRating ?? 0;
  const total = stats?.total ?? 0;

  return (
    /*
      Mesmo desenho das outras abas do painel de Suporte (set/2026): SEM padding proprio (o corpo
      do painel ja da o seu), titulo `text-lg sm:text-xl` + subtitulo e a acao a direita — igual a
      "Central de Chamados". Antes esta aba tinha padding duplicado e um header com tipografia
      propria, o que a fazia parecer uma tela solta dentro do painel.
    */
    <div className="space-y-4">
      {/* Page header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-foreground sm:text-xl">Avaliações Gerenciais</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Avaliações de atendimento — identificação por setor
          </p>
        </div>
        {/* Mesmo filtro de data das outras telas do Suporte: presets E calendário de início/fim. */}
        <IntervaloDataFilter
          valor={intervalo}
          onChange={setIntervalo}
          label="Período"
          triggerClassName="w-full sm:w-[210px]"
          align="end"
        />
      </div>

      {/* KPIs no bloco PADRAO do projeto (antes: `StatCard` local, 2 colunas fixas no mobile). */}
      {statsLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-border bg-card" />
          ))}
        </div>
      ) : (
        <KpiGrid cols={4}>
          <KpiCard
            title="Nota média"
            value={avgRating > 0 ? avgRating.toFixed(1) : '—'}
            unit={avgRating > 0 ? '/ 5' : undefined}
            icon={<Star size={18} />}
            iconColor="text-amber-500"
            sublabel={total > 0 ? contar(total, 'avaliação', 'avaliações') : 'Sem avaliações'}
          />
          <KpiCard
            title="Satisfeitos"
            value={
              total > 0
                ? `${Math.round(
                    ((stats?.byRating?.filter((r) => r.rating >= 4).reduce((s, r) => s + r.count, 0) ??
                      0) /
                      total) *
                      100,
                  )}%`
                : '—'
            }
            icon={<TrendingUp size={18} />}
            iconColor="text-emerald-600"
            sublabel="Notas 4 e 5 estrelas"
          />
          <KpiCard
            title="Setores avaliados"
            value={stats?.bySector?.length ?? 0}
            icon={<Users size={18} />}
            iconColor="text-blue-500"
            sublabel="Setores distintos"
          />
          <KpiCard
            title="Total de avaliações"
            value={total}
            icon={<BarChart3 size={18} />}
            iconColor="text-violet-500"
            sublabel="No período selecionado"
          />
        </KpiGrid>
      )}

      {/* Abas segmentadas PADRAO do projeto (antes: strip propria em ciano). */}
      <SegmentedTabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'overview' | 'weekly' | 'history')}
        options={[
          { value: 'overview', label: 'Visão Geral', icon: <BarChart3 size={14} /> },
          { value: 'weekly', label: 'Por Semana', icon: <Calendar size={14} /> },
          { value: 'history', label: 'Histórico', icon: <Clock size={14} /> },
        ]}
        className="sm:max-w-md"
      />

      {/* Tab Content */}
      <AnimatePresence mode="wait">
        {activeTab === 'overview' && (
          <motion.div
            key="overview"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="space-y-5"
          >
            {/* Rating Distribution */}
            {!statsLoading && stats && total > 0 && (
              <div className="bg-card border border-border rounded-xl p-5">
                <h3 className="text-sm font-semibold text-muted-foreground mb-4">Distribuição de Notas</h3>
                <div className="space-y-2">
                  {[5, 4, 3, 2, 1].map((star) => {
                    const count = stats.byRating.find(r => r.rating === star)?.count ?? 0;
                    const pct = total > 0 ? (count / total) * 100 : 0;
                    return (
                      <div key={star} className="flex items-center gap-3">
                        <div className="flex items-center gap-1 w-20 shrink-0">
                          <Star size={12} className="fill-amber-400 text-amber-500" />
                          <span className="text-xs text-muted-foreground">{contar(star, "estrela", "estrelas")}</span>
                        </div>
                        <div className="flex-1 bg-card rounded-full h-2 overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${pct}%` }}
                            transition={{ duration: 0.6, delay: (5 - star) * 0.1 }}
                            className={`h-full rounded-full ${
                              star >= 4 ? 'bg-emerald-500' : star === 3 ? 'bg-amber-500' : 'bg-red-500'
                            }`}
                          />
                        </div>
                        <span className="text-xs text-muted-foreground w-16 text-right shrink-0">
                          {count} ({Math.round(pct)}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Por ATENDENTE — o que faltava para a aba servir a gestão. Clicar leva ao histórico. */}
            {!statsLoading && atendentes.length > 0 && (
              <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
                <h3 className="mb-4 text-sm font-semibold text-muted-foreground">
                  Nota média por atendente
                </h3>
                <div className="space-y-2">
                  {atendentes.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-muted/30 px-3 py-2.5"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <UserAvatarById userId={a.id} name={a.nome} className="h-6 w-6 shrink-0" />
                        <span className="min-w-0 truncate text-sm text-foreground" title={a.nome}>
                          {a.nome}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <StarDisplay rating={Math.round(a.notaMedia ?? 0)} size={13} />
                        <span className="w-8 text-right text-sm font-bold tabular-nums text-amber-600">
                          {a.notaMedia?.toFixed(1) ?? '—'}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => verAvaliacoesDe(a.id, false)}
                          className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:border-teal-300 hover:text-foreground"
                          title={`Ver as avaliações de ${a.nome}`}
                        >
                          {contar(a.qtd, 'avaliação', 'avaliações')}
                        </button>
                        {/* Só oferece o atalho de comentários quando existe algum para ler. */}
                        {a.comentarios > 0 && (
                          <button
                            type="button"
                            onClick={() => verAvaliacoesDe(a.id, true)}
                            className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-900 dark:bg-teal-950 dark:text-teal-100"
                            title={`Ler os comentários de ${a.nome}`}
                          >
                            <MessageSquare size={11} />
                            {a.comentarios}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {/* A soma pode ficar abaixo do total: atendente DESABILITADO não entra aqui
                    (mesma regra dos Indicadores), mas a avaliação dele segue nos totais. */}
                <p className="mt-3 text-xs text-muted-foreground">
                  Clique numa contagem para abrir o histórico já filtrado. Só atendentes ativos são
                  listados. Quem avaliou continua sigiloso — identificamos apenas o atendente.
                </p>
              </div>
            )}

            {/* By Sector */}
            {!statsLoading && stats && stats.bySector.length > 0 && (
              <div className="bg-card border border-border rounded-xl p-5">
                <h3 className="text-sm font-semibold text-muted-foreground mb-4">Nota Média por Setor</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {stats.bySector.sort((a, b) => b.averageRating - a.averageRating).map((sector) => (
                    <div key={sector.sectorName} className="flex items-center justify-between bg-card rounded-lg p-3">
                      <div>
                        <p className="text-sm font-medium text-foreground">{sector.sectorName}</p>
                        <p className="text-xs text-muted-foreground">{contar(sector.count, "avaliação", "avaliações")}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StarDisplay rating={Math.round(sector.averageRating)} size={14} />
                        <span className="text-sm font-bold text-amber-500">{sector.averageRating.toFixed(1)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!statsLoading && (!stats || total === 0) && (
              <div className="bg-card border border-border rounded-xl p-8 text-center">
                <Star size={32} className="text-muted-foreground mx-auto mb-3" />
                <p className="text-muted-foreground text-sm">Nenhuma avaliação registrada ainda.</p>
              </div>
            )}
          </motion.div>
        )}

        {activeTab === 'weekly' && (
          <motion.div
            key="weekly"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="space-y-4"
          >
            <div className="flex items-center gap-2 text-muted-foreground text-xs">
              <Calendar size={13} />
              <span>
                Avaliações agrupadas por semana e setor do solicitante. Clique em uma semana para ver o detalhamento.
              </span>
            </div>
            <WeeklyEvaluationsTable intervalo={intervalo} />
          </motion.div>
        )}

        {activeTab === 'history' && (
          <motion.div
            key="history"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="space-y-4"
          >
            {/* Filters */}
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-muted-foreground text-sm">
                <Filter size={14} />
                <span>Filtros:</span>
              </div>
              <SingleSelectFilter
                icon={<Star size={13} />}
                label="Nota"
                options={[
                  { value: TODAS, label: 'Todas as notas' },
                  ...[5, 4, 3, 2, 1].map((r) => ({
                    value: String(r),
                    label: contar(r, 'estrela', 'estrelas'),
                  })),
                ]}
                value={filterRating ? String(filterRating) : TODAS}
                onChange={(v) => setFilterRating(v === TODAS ? undefined : Number(v))}
                triggerClassName="w-full sm:w-[160px]"
              />
              <SingleSelectFilter
                icon={<Filter size={13} />}
                label="Categoria"
                options={[
                  { value: TODAS, label: 'Todas as categorias' },
                  ...CATEGORIAS_CHAMADO.map((c) => ({ value: c, label: c })),
                ]}
                value={filterCategory ?? TODAS}
                onChange={(v) => setFilterCategory(v === TODAS ? undefined : v)}
                triggerClassName="w-full sm:w-[190px]"
              />
              <SingleSelectFilter
                icon={<Users size={13} />}
                label="Atendente"
                busca
                options={[
                  { value: TODAS, label: 'Todos os atendentes' },
                  ...(opcoes?.atendentes ?? []).map((o) => ({ value: o.valor, label: o.rotulo })),
                ]}
                value={filterAtendente ? String(filterAtendente) : TODAS}
                onChange={(v) => setFilterAtendente(v === TODAS ? undefined : Number(v))}
                triggerClassName="w-full sm:w-[190px]"
              />
              <SingleSelectFilter
                icon={<Users size={13} />}
                label="Setor"
                busca
                options={[
                  { value: TODAS, label: 'Todos os setores' },
                  /* O sentinela "sem setor" dos Indicadores não se aplica: aqui o filtro do
                     servidor é por id, e avaliação sem setor não tem id para casar. */
                  ...(opcoes?.setores ?? [])
                    .filter((o) => o.valor !== SEM_SETOR)
                    .map((o) => ({ value: o.valor, label: o.rotulo })),
                ]}
                value={filterSetor ? String(filterSetor) : TODAS}
                onChange={(v) => setFilterSetor(v === TODAS ? undefined : Number(v))}
                triggerClassName="w-full sm:w-[170px]"
              />
              <Button
                type="button"
                variant={soComComentario ? 'default' : 'outline'}
                size="sm"
                onClick={() => setSoComComentario((v) => !v)}
                aria-pressed={soComComentario}
                className="h-8 gap-1.5 text-xs"
                title="Mostrar apenas avaliações com comentário escrito"
              >
                <MessageSquare size={13} />
                Só com comentário
              </Button>
              {(filterRating || filterCategory || filterAtendente || filterSetor || soComComentario) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFilterRating(undefined);
                    setFilterCategory(undefined);
                    setFilterAtendente(undefined);
                    setFilterSetor(undefined);
                    setSoComComentario(false);
                  }}
                  className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  <X size={13} />
                  Limpar
                </Button>
              )}
            </div>

            {/* Evaluations List */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-muted-foreground">
                Histórico de Avaliações
                {historico.length > 0 && (
                  <span className="ml-2 font-normal text-muted-foreground">
                    ({contar(historico.length, 'avaliação', 'avaliações')}
                    {soComComentario && ' com comentário'})
                  </span>
                )}
              </h3>

              {listLoading ? (
                <div className="space-y-3">
                  {[...Array(3)].map((_, i) => (
                    <div key={i} className="bg-card border border-border rounded-xl p-4 animate-pulse h-20" />
                  ))}
                </div>
              ) : historico.length === 0 ? (
                <div className="bg-card border border-border rounded-xl p-8 text-center">
                  <Star size={32} className="text-muted-foreground mx-auto mb-3" />
                  <p className="text-muted-foreground text-sm">
                    {soComComentario
                      ? 'Nenhuma avaliação com comentário para os filtros selecionados.'
                      : 'Nenhuma avaliação encontrada para os filtros selecionados.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {historicoPagina.map((evaluation) => (
                    <motion.div
                      key={evaluation.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="bg-card border border-border rounded-xl p-4 hover:bg-accent/50 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs text-muted-foreground font-mono">{evaluation.ticketDisplayId}</span>
                            <span className="text-xs bg-muted/50 text-muted-foreground px-2 py-0.5 rounded-full">
                              {evaluation.ticketCategory}
                            </span>
                            {evaluation.evaluatorSectorName && (
                              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700 dark:bg-blue-950 dark:text-blue-200">
                                {evaluation.evaluatorSectorName}
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-foreground font-medium truncate">{evaluation.ticketTitle}</p>
                          {evaluation.assignedToName && (
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Atendido por: <span className="text-muted-foreground">{evaluation.assignedToName}</span>
                            </p>
                          )}
                          {evaluation.observation && (
                            <div className="mt-2 flex items-start gap-1.5">
                              <MessageSquare size={12} className="text-muted-foreground mt-0.5 shrink-0" />
                              <p className="text-xs text-muted-foreground italic">&ldquo;{evaluation.observation}&rdquo;</p>
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <StarDisplay rating={evaluation.rating} size={16} />
                          <span className="text-xs text-muted-foreground">
                            {formatDistanceToNow(new Date(evaluation.evaluatedAt), { addSuffix: true, locale: ptBR })}
                          </span>
                          {evaluation.resolutionTimeMinutes != null && (
                            <span className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Clock size={10} />
                              {evaluation.resolutionTimeMinutes < 60
                                ? `${evaluation.resolutionTimeMinutes}min`
                                : `${Math.round(evaluation.resolutionTimeMinutes / 60)}h`}
                            </span>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  ))}

                  {historico.length > HIST_PAGE_SIZE && (
                    <DataTablePagination
                      page={paginaHist}
                      pageSize={HIST_PAGE_SIZE}
                      total={historico.length}
                      onPageChange={setPaginaHist}
                      itemLabel="avaliações"
                    />
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
