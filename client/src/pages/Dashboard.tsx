import { useAuth } from '@/_core/hooks/useAuth';
import { PAGE_CONTAINER_X } from "@/components/pageContainer";
import { trpc } from '@/lib/trpc';
import { useLocation, useRoute } from 'wouter';

import {
  Plus, Search, Filter, Loader2,
  LayoutGrid, List, Star, MessageSquare, BarChart3,
  ChevronDown, ChevronUp,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import TicketsList from '@/components/TicketsList';
import OnlineOperators from '@/components/OnlineOperators';
import CreateTicketModal from '@/components/CreateTicketModal';
import PendingEvaluationsBlocker from '@/components/PendingEvaluationsBlocker';
import TicketDetailModal from '@/components/TicketDetailModal';
import { TicketKanbanBoard } from '@/components/TicketKanbanBoard';
import PanelHeader from '@/components/PanelHeader';
import { TicketViewProvider } from '@/contexts/TicketViewContext';
import TicketEvaluations from './TicketEvaluations';
import AvaliacoesChat from '@/components/AvaliacoesChat';
import SuporteIndicadores from '@/components/suporte/SuporteIndicadores';
import PendingEvaluationsNotification from '@/components/PendingEvaluationsNotification';
import { useState, useEffect } from 'react';
import { ACTIONS, hasPermission, MODULES } from '@shared/permissions';
import FiltrosChamadosBar from '@/components/suporte/FiltrosChamados';
import IntervaloDataFilter from '@/components/IntervaloDataFilter';
import {
  contarFiltrosAtivos,
  INTERVALO_VAZIO,
  temIntervalo,
  type FiltrosChamado,
  type IntervaloData,
} from '@shared/suporteFiltros';

/** Abas do painel de Suporte. */
type TabSuporte = 'tickets' | 'indicadores' | 'evaluations';

// Type for ticket from database
export type Ticket = {
  id: number;
  ticketId: string;
  title: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  departmentId: number | null;
  createdById: number;
  createdByName: string;
  assignedToId: number | null;
  assignedToName: string | null;
  waitingForDepartment: string | null;
  lastRespondentRole: 'admin' | 'user' | null;
  lastRespondentId: number | null;
  lastRespondentName: string | null;
  order: number;
  createdAt: number;
  updatedAt: number;
};

export default function Dashboard() {
  const { user } = useAuth();
  /* Visão geral dos indicadores + feedbacks nominais: permissão, não role (admin já herda). */
  const podeVerIndicadores = hasPermission(user, MODULES.SUPORTE_INDICADORES, ACTIONS.READ);
  /* A rota aceita quem tem só a folha de Indicadores, então a aba Chamados é condicional. */
  const podeVerChamados = hasPermission(user, MODULES.SUPORTE, ACTIONS.READ);
  const [, setLocation] = useLocation();
  const [match, params] = useRoute('/suporte/:id');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showPendingBlocker, setShowPendingBlocker] = useState(false);
  /*
    O chamado aberto é guardado pelo ID, não como objeto: o objeto era um retrato da lista no
    instante do clique, e a modal seguia mostrando o status de quando abriu mesmo depois de ele
    mudar — inclusive ao reabrir a partir de uma lista ainda velha.
  */
  const [chamadoAbertoId, setChamadoAbertoId] = useState<number | null>(null);
  const utils = trpc.useUtils();
  const [searchQuery, setSearchQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  /* Multi-seleção derivada do registro `DIMENSOES_FILTRO` — os 3 `<select>` de valor único
     viraram checkbox, e "responsável"/"categoria" entraram de graça junto. */
  const [filtros, setFiltros] = useState<FiltrosChamado>({});
  const [intervalo, setIntervalo] = useState<IntervaloData>(INTERVALO_VAZIO);
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('list');
  /* Abre na 1ª aba que a pessoa pode ver — diretor só com Indicadores não cai numa aba vazia. */
  const [tabMode, setTabMode] = useState<TabSuporte>(podeVerChamados ? 'tickets' : 'indicadores');

  const { data: tickets = [], isLoading, refetch } = trpc.tickets.list.useQuery(
    {
      search: searchQuery || undefined,
      filtros,
      intervalo: temIntervalo(intervalo) ? intervalo : undefined,
    },
    /* `tickets.list` exige `MODULES.SUPORTE` no servidor: sem a folha, a consulta voltaria
       FORBIDDEN e encheria a tela de erro para quem só vem ver indicadores. */
    { enabled: podeVerChamados },
  );

  /*
    `/suporte/:id` (link de notificação) abre a modal UMA vez, quando o endereço muda. Antes a
    lista de chamados estava nas dependências: cada recarga — digitar na busca, voltar à aba —
    reabria a modal que a pessoa tinha acabado de fechar.
  */
  useEffect(() => {
    if (!match || !params?.id) return;
    const id = parseInt(params.id, 10);
    if (Number.isFinite(id)) setChamadoAbertoId(id);
  }, [match, params?.id]);

  /* O chamado vem do SERVIDOR, por id: chega com o status gravado e abre mesmo quando a busca
     ou um filtro o esconde da lista. A linha da lista serve só para a modal abrir sem esperar. */
  const { data: chamadoDoServidor } = trpc.tickets.getById.useQuery(
    { id: chamadoAbertoId ?? 0 },
    { enabled: chamadoAbertoId != null && podeVerChamados },
  );
  const chamadoAberto: Ticket | null =
    chamadoAbertoId == null
      ? null
      : (chamadoDoServidor ?? tickets.find((t) => t.id === chamadoAbertoId) ?? null);

  const abrirChamado = (ticket: Ticket) => setChamadoAbertoId(ticket.id);
  /* Fechar também tira o id do endereço: senão o F5 (ou a próxima recarga) reabriria a modal. */
  const fecharChamado = () => {
    setChamadoAbertoId(null);
    if (match) setLocation('/suporte');
  };

  /* Opções reusadas dos Indicadores: mesma fonte, já sem atendente desabilitado. Só quem tem a
     permissão recebe — sem ela a barra cai para os eixos que não dependem do banco. */
  const { data: opcoesFiltro } = trpc.suporteIndicadores.opcoes.useQuery(undefined, {
    enabled: podeVerIndicadores,
    staleTime: 5 * 60_000,
  });

  const { data: announcements = [] } = trpc.announcements.list.useQuery();
  const { data: adminUsers = [] } = trpc.users.listAdmins.useQuery(undefined, {
    enabled: user?.role === 'admin',
  });

  // Query para verificar chamados pendentes de avaliacao do usuario
  const { data: pendingEvaluations = [] } = trpc.ticketEvaluations.getPendingForUser.useQuery(undefined, {
    enabled: user?.role !== 'admin',
  });

  const handleNewTicketClick = () => {
    // Admins nao sao bloqueados
    if (user?.role === 'admin') {
      setShowCreateModal(true);
      return;
    }
    // Verificar se usuario tem chamados pendentes de avaliacao
    if (pendingEvaluations.length > 0) {
      setShowPendingBlocker(true);
    } else {
      setShowCreateModal(true);
    }
  };

  const handleTicketCreated = () => {
    setShowCreateModal(false);
    refetch();
    toast.success('Chamado criado com sucesso!');
  };

  const handleTicketUpdated = () => {
    refetch();
    if (chamadoAbertoId != null) utils.tickets.getById.invalidate({ id: chamadoAbertoId });
  };


  const activeFiltersCount = contarFiltrosAtivos(filtros) + (temIntervalo(intervalo) ? 1 : 0);

  return (
    <TicketViewProvider>
      {/*
        Página de rolagem NORMAL, como todos os outros painéis do projeto: uma barra só, e o
        cabeçalho sobe junto com o conteúdo.
        ⚠️ Aqui havia um shell de viewport (`h-[calc(100vh-3.5rem)]` + `overflow-hidden` com o
        corpo em `overflow-y-auto`). Ele criava uma SEGUNDA barra de rolagem aninhada e prendia a
        navegação no topo — o conteúdo era cortado a seco na borda do scroll, no meio do título
        do cartão. Quem precisa de altura própria é a TABELA/kanban (via `max-h` + o
        `DATA_TABLE_SHELL`), não a página. Não reintroduza o shell aqui.
      */}
      <div className="w-full bg-[var(--background)]">

        {/* ── Header ── */}
        <header className="bg-[var(--background)]">
          <div className={`${PAGE_CONTAINER_X} py-3`}>
            <PanelHeader
              onBack={() => setLocation('/dashboard')}
              backLabel="Portal"
              icon={MessageSquare}
              title="Suporte"
              subtitle="Help Desk"
              color="blue2"
              tabs={[
                ...(podeVerChamados
                  ? [{ value: 'tickets', label: 'Chamados', icon: <LayoutGrid size={14} /> }]
                  : []),
                { value: 'indicadores', label: 'Indicadores', icon: <BarChart3 size={14} /> },
                /* Avaliações traz os feedbacks nominais — segue a permissão de Indicadores,
                   não o role, para diretor ver sem virar admin do portal. */
                ...(podeVerIndicadores
                  ? [{ value: 'evaluations', label: 'Avaliações', icon: <Star size={14} /> }]
                  : []),
              ]}
              activeTab={tabMode}
              onTabChange={(v) => setTabMode(v as TabSuporte)}
              tabsClassName="sm:max-w-md"
            />
          </div>
        </header>

        {/* ── Body: scrollable main ── */}
        <div>
          <div className={`${PAGE_CONTAINER_X} py-5 sm:py-6`}>
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
            >

              {/* ── Indicadores Tab ── */}
              {tabMode === 'indicadores' && <SuporteIndicadores />}

              {/* ── Evaluations Tab ──
                  Duas avaliações, dois blocos: a do CHAMADO (por setor) e a do CHAT (por
                  atendente). Medem coisas diferentes e por isso não viram um número só — mas
                  respondem à mesma pergunta do gestor, então dividem a aba em vez de uma terceira. */}
              {podeVerIndicadores && tabMode === 'evaluations' && (
                <div className="space-y-8">
                  <TicketEvaluations />
                  <AvaliacoesChat />
                </div>
              )}

              {/* ── Tickets Tab ── */}
              {podeVerChamados && tabMode === 'tickets' && (
                <div className="space-y-4">

                  {/* Page header */}
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <h1 className="text-lg sm:text-xl font-bold text-foreground">
                        Central de Chamados
                      </h1>
                      <p className="text-sm text-muted-foreground mt-0.5">
                        Gerencie e acompanhe os chamados de suporte técnico
                      </p>
                    </div>
                    <button
                      onClick={handleNewTicketClick}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 active:scale-[0.98] transition-all shadow-sm shrink-0"
                    >
                      <Plus size={15} />
                      <span className="hidden xs:inline">Novo Chamado</span>
                      <span className="xs:hidden">Novo</span>
                    </button>
                  </div>

                  {/* Toolbar: search + filters + view mode */}
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    {/* Search */}
                    <div className="relative flex-1 min-w-0">
                      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                      <input
                        type="text"
                        placeholder="Buscar chamados..."
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 rounded-lg border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-ring transition-all"
                      />
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {/* Filters toggle */}
                      <button
                        onClick={() => setShowFilters(v => !v)}
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm font-medium transition-all ${
                          showFilters || activeFiltersCount > 0
                            ? 'border-ring bg-ring/10 text-ring'
                            : 'border-border bg-card text-muted-foreground hover:text-foreground hover:bg-accent'
                        }`}
                      >
                        <Filter size={14} />
                        <span className="hidden sm:inline">Filtros</span>
                        {activeFiltersCount > 0 && (
                          <span className="w-4 h-4 rounded-full bg-primary text-primary-foreground text-[10px] font-bold flex items-center justify-center">
                            {activeFiltersCount}
                          </span>
                        )}
                        {showFilters ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>

                      {/* View mode (admin only) */}
                      {user?.role === 'admin' && (
                        <div className="flex items-center rounded-lg border border-border bg-card overflow-hidden">
                          <button
                            onClick={() => setViewMode('list')}
                            className={`flex items-center gap-1.5 px-3 py-2 text-sm transition-all ${
                              viewMode === 'list'
                                ? 'bg-primary text-primary-foreground'
                                : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                            }`}
                            title="Lista"
                          >
                            <List size={14} />
                            <span className="hidden md:inline text-xs">Lista</span>
                          </button>
                          <button
                            onClick={() => setViewMode('kanban')}
                            className={`flex items-center gap-1.5 px-3 py-2 text-sm transition-all ${
                              viewMode === 'kanban'
                                ? 'bg-primary text-primary-foreground'
                                : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                            }`}
                            title="Kanban"
                          >
                            <LayoutGrid size={14} />
                            <span className="hidden md:inline text-xs">Kanban</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Filters Panel */}
                  <AnimatePresence>
                    {showFilters && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div className="rounded-xl border border-border bg-card p-4">
                          {/*
                            Barra PADRÃO compartilhada com a visão geral dos Indicadores: varre
                            `DIMENSOES_FILTRO`, então dimensão nova aparece aqui sozinha. Os
                            rótulos seguem o vocabulário DESTA tela — a coluna se chama
                            "Responsável" na tabela de chamados e "Atendente" nos indicadores.
                          */}
                          <FiltrosChamadosBar
                            filtros={filtros}
                            onChange={setFiltros}
                            opcoes={opcoesFiltro}
                            rotulos={{ atendentes: 'Responsável' }}
                            extra={
                              <IntervaloDataFilter
                                valor={intervalo}
                                onChange={setIntervalo}
                                triggerClassName="w-full sm:w-[190px]"
                              />
                            }
                            extraAtivo={temIntervalo(intervalo)}
                            onLimparExtra={() => setIntervalo(INTERVALO_VAZIO)}
                          />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Tickets content */}
                  {isLoading ? (
                    <div className="flex items-center justify-center py-16">
                      <Loader2 className="w-7 h-7 animate-spin text-primary" />
                    </div>
                  ) : user?.role === 'admin' && viewMode === 'kanban' ? (
                    <div className="kanban-page-wrapper">
                      <TicketKanbanBoard
                        tickets={tickets}
                        adminUsers={adminUsers.map((admin: any) => ({ id: admin.id, name: admin.name }))}
                        onSelectTicket={abrirChamado}
                      />
                    </div>
                  ) : (
                    <>
                      <TicketsList tickets={tickets} onSelectTicket={abrirChamado} />
                      {tickets.length === 0 && !isLoading && (
                        <div className="flex flex-col items-center justify-center py-16 text-center">
                          <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center mb-4">
                            <MessageSquare size={24} className="text-muted-foreground" />
                          </div>
                          <p className="text-foreground font-medium">Nenhum chamado encontrado</p>
                          <p className="text-sm text-muted-foreground mt-1">
                            {searchQuery || activeFiltersCount > 0
                              ? 'Tente ajustar os filtros de busca'
                              : 'Crie um novo chamado para começar'}
                          </p>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </motion.div>
          </div>
        </div>
      </div>

      {/* ── Modals ── */}
      {showCreateModal && (
        <CreateTicketModal
          onClose={() => setShowCreateModal(false)}
          onSuccess={handleTicketCreated}
        />
      )}
      {showPendingBlocker && (
        <PendingEvaluationsBlocker
          pendingTickets={pendingEvaluations}
          onClose={() => setShowPendingBlocker(false)}
          onAllResolved={() => {
            setShowPendingBlocker(false);
            setShowCreateModal(true);
          }}
        />
      )}
      {chamadoAberto && (
        <TicketDetailModal
          key={chamadoAberto.id}
          ticket={chamadoAberto}
          onClose={fecharChamado}
          onUpdate={handleTicketUpdated}
        />
      )}

      {/*
        O chat de suporte SAIU daqui (set/2026): vive em `AppLayout` (`ChatSuporteGlobal`), para
        existir em toda tela do portal — quem precisa de ajuda no Superestocados não deve ter de
        vir até o Suporte para pedir. Manter uma cópia local daria dois chats na mesma tela.
      */}

      <PendingEvaluationsNotification />
    </TicketViewProvider>
  );
}
