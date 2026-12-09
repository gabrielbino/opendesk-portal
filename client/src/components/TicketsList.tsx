import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, ChevronRight } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Ticket } from '@/pages/Dashboard';
import { trpc } from '@/lib/trpc';
import { DeleteTicketButton } from './DeleteTicketButton';
import ColunaCabecalho from './tabela/ColunaCabecalho';
import EstadoDaGrade from './tabela/EstadoDaGrade';
import { useLarguraColunas } from '@/hooks/useLarguraColunas';
import {
  aplicarFiltrosColuna,
  contarColunasFiltradas,
  type FiltroColunas,
  type LarguraColunas,
} from '@shared/tabelaColunas';
import { mostraAguardandoRetorno } from '@shared/suporteFluxo';
import { DataTablePagination } from './DataTablePagination';
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from './dataTable';
import { cn } from '@/lib/utils';

interface TicketsListProps {
  tickets: Ticket[];
  onSelectTicket: (ticket: Ticket) => void;
}

const PAGE_SIZE = 15;

const statusConfig: Record<string, { label: string; className: string }> = {
  'Novos':                              { label: 'Novo',          className: 'bg-blue-50 text-blue-700 border-blue-200' },
  'Em Andamento':                       { label: 'Em Andamento',  className: 'bg-amber-50 text-amber-500 border-amber-200' },
  'Pendente Cliente':                   { label: 'Pend. Cliente', className: 'bg-violet-50 text-violet-700 border-violet-200' },
  'Em Análise':                         { label: 'Em Análise',    className: 'bg-cyan-50 text-primary border-cyan-200' },
  'Pendente ERP':                   { label: 'Pend. ERP', className: 'bg-orange-50 text-orange-600 border-orange-200' },
  'Concluído':                          { label: 'Concluído',     className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  'Resolvido / Aguardando Validação':   { label: 'Aguard. Valid.', className: 'bg-teal-50 text-teal-700 border-teal-200' },
};

const priorityConfig: Record<string, { dot: string; label: string; text: string }> = {
  'Baixa':   { dot: 'bg-emerald-500', label: 'Baixa',   text: 'text-emerald-500' },
  'Média':   { dot: 'bg-amber-500',   label: 'Média',   text: 'text-amber-500' },
  'Alta':    { dot: 'bg-red-500',     label: 'Alta',    text: 'text-red-500' },
  'Crítica': { dot: 'bg-red-600',     label: 'Crítica', text: 'text-red-600' },
};

const priorityAccent: Record<string, string> = {
  'Baixa':   'border-l-emerald-500',
  'Média':   'border-l-amber-500',
  'Alta':    'border-l-red-500',
  'Crítica': 'border-l-red-600',
};

/** Ordem do fluxo — ordenar Status alfabeticamente colocaria "Concluído" antes de "Novos". */
const ORDEM_STATUS = [
  'Novos',
  'Em Andamento',
  'Pendente Cliente',
  'Em Análise',
  'Pendente ERP',
  'Resolvido / Aguardando Validação',
  'Concluído',
];

type Coluna = 'chamado' | 'status' | 'responsavel' | 'criado';

/** As colunas na ordem padrão — a grade desenha por aqui (o operador pode mover, ocultar, destacar). */
const COLUNAS_CHAMADOS: Array<{ key: Coluna; rotulo: string }> = [
  { key: 'chamado', rotulo: 'Chamado' },
  { key: 'status', rotulo: 'Status' },
  { key: 'responsavel', rotulo: 'Responsável' },
  { key: 'criado', rotulo: 'Criado' },
];
const ROTULOS_CHAMADOS = Object.fromEntries(COLUNAS_CHAMADOS.map((c) => [c.key, c.rotulo]));
type Direcao = 'asc' | 'desc';

/** Valor de comparação por coluna. `null` sempre vai para o fim, como nas outras tabelas. */
function chaveDe(t: Ticket, coluna: Coluna): string | number | null {
  switch (coluna) {
    case 'chamado':
      return t.ticketId;
    case 'status':
      return ORDEM_STATUS.indexOf(t.status);
    case 'responsavel':
      return t.assignedToName || null;
    case 'criado':
      return t.createdAt;
  }
}

export default function TicketsList({ tickets, onSelectTicket }: TicketsListProps) {
  const { data: departments = [] } = trpc.departments.list.useQuery();
  const [coluna, setColuna] = useState<Coluna>('criado');
  const [direcao, setDirecao] = useState<Direcao>('desc');
  const [pagina, setPagina] = useState(1);
  /** Filtro por coluna (o funil do cabeçalho) — ver `shared/tabelaColunas.ts`. */
  const [filtrosColuna, setFiltrosColuna] = useState<FiltroColunas>({});

  /**
   * Larguras PADRÃO — as mesmas do cabeçalho antigo, que somavam ~45rem para caber num `md` de
   * 768px sem rolagem horizontal. Agora são dado: o operador estica o Chamado quando o assunto é
   * longo, e o navegador lembra.
   */
  const larguraPadrao = useMemo<LarguraColunas>(
    () => ({ chamado: 240, status: 152, responsavel: 136, criado: 144 }),
    [],
  );
  /* Chamado identifica a linha: fica fixa. As outras se movem, ocultam e destacam. */
  const col = useLarguraColunas('suporte-chamados', larguraPadrao, { fixas: ['chamado'], rotulos: ROTULOS_CHAMADOS });
  const exibidas = col.grade.ordenar(COLUNAS_CHAMADOS);

  /** Texto EXIBIDO de cada coluna — é o que o funil lista e filtra. */
  const textoDaColuna = useCallback(
    (t: Ticket, chave: string): string => {
      switch (chave as Coluna) {
        case 'chamado':
          return t.ticketId;
        case 'status':
          return t.status;
        case 'responsavel':
          return t.assignedToName || '';
        case 'criado':
          return t.createdAt ? new Date(t.createdAt).toLocaleDateString('pt-BR') : '';
        default:
          return '';
      }
    },
    [],
  );

  /* Busca/filtro mudou a lista → volta para a 1ª página, senão fica numa página que não existe. */
  useEffect(() => {
    setPagina(1);
  }, [tickets.length, coluna, direcao]);

  /* Filtra ANTES de ordenar: a paginação e o contador têm de falar do resultado visível. */
  const filtrados = useMemo(
    () => aplicarFiltrosColuna(tickets, filtrosColuna, textoDaColuna),
    [tickets, filtrosColuna, textoDaColuna],
  );
  const colunasFiltradas = contarColunasFiltradas(filtrosColuna);

  const ordenados = useMemo(() => {
    const fator = direcao === 'asc' ? 1 : -1;
    /* Ordenação ESTÁVEL (índice como desempate) para linhas de valor igual não dançarem. */
    return filtrados
      .map((t, i) => ({ t, i }))
      .sort((a, b) => {
        const va = chaveDe(a.t, coluna);
        const vb = chaveDe(b.t, coluna);
        if (va == null && vb == null) return a.i - b.i;
        if (va == null) return 1; // nulo sempre no fim, independente da direção
        if (vb == null) return -1;
        if (va === vb) return a.i - b.i;
        return (typeof va === 'number' && typeof vb === 'number'
          ? va - vb
          : String(va).localeCompare(String(vb), 'pt-BR')) * fator;
      })
      .map(({ t }) => t);
  }, [filtrados, coluna, direcao]);

  const daPagina = useMemo(
    () => ordenados.slice((pagina - 1) * PAGE_SIZE, pagina * PAGE_SIZE),
    [ordenados, pagina],
  );

  const ordenar = (nova: Coluna) => {
    if (nova === coluna) {
      setDirecao((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setColuna(nova);
      /* Data começa da mais recente; texto começa de A. */
      setDirecao(nova === 'criado' ? 'desc' : 'asc');
    }
  };

  const nomeDoSetor = (departmentId: number | null) =>
    departmentId ? departments.find((d) => d.id === departmentId)?.name || null : null;

  /** Conteúdo de uma célula — a grade desenha pela ordem do operador (`grade`). */
  const celula = (
    chave: Coluna,
    ticket: Ticket,
    x: { statusStyle: (typeof statusConfig)[string]; prioStyle: (typeof priorityConfig)[string]; deptName: string | null },
  ) => {
    switch (chave) {
      case 'chamado':
        return (
          <>
            <div className="mb-1 flex items-center gap-2">
              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                {ticket.ticketId}
              </span>
              <span className={cn('flex items-center gap-1 text-[11px] font-semibold', x.prioStyle.text)}>
                <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', x.prioStyle.dot)} />
                {x.prioStyle.label}
              </span>
            </div>
            <p className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-primary" title={ticket.title}>
              {ticket.title}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {x.deptName && <span className="text-[11px] text-muted-foreground">{x.deptName}</span>}
              {mostraAguardandoRetorno(ticket) && (
                <span className="flex items-center gap-1 text-[11px] text-orange-600">
                  <Clock size={10} />
                  Aguardando {ticket.waitingForDepartment}
                </span>
              )}
            </div>
          </>
        );
      case 'status':
        return (
          <span className={cn('inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium', x.statusStyle.className)}>
            {x.statusStyle.label}
          </span>
        );
      case 'responsavel':
        return (
          <p className="truncate text-sm text-foreground" title={ticket.assignedToName || undefined}>
            {ticket.assignedToName || <span className="italic text-muted-foreground">Não atribuído</span>}
          </p>
        );
      case 'criado':
        return (
          <>
            <p className="whitespace-nowrap text-sm text-muted-foreground">
              {formatDistanceToNow(new Date(ticket.createdAt), { locale: ptBR, addSuffix: true })}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground/60" title={ticket.createdByName}>
              {ticket.createdByName}
            </p>
          </>
        );
      default:
        return null;
    }
  };

  if (tickets.length === 0) return null;

  /**
   * Cabeçalho padrão: ordenar + filtrar + redimensionar. As opções do funil saem de `tickets` — o
   * universo ANTES do filtro de coluna, para desmarcar sempre ser possível.
   */
  const cabecalho = (rotulo: string, chave: Coluna, align?: 'left' | 'right') => (
    <ColunaCabecalho
      coluna={chave}
      rotulo={rotulo}
      align={align}
      arraste={col.arraste}
      grade={col.grade}
      ordem={{ ativa: coluna === chave, direcao, onOrdenar: () => ordenar(chave) }}
      filtro={{
        linhas: tickets,
        valorDe: (t) => textoDaColuna(t, chave),
        valorDaColuna: textoDaColuna,
        filtros: filtrosColuna,
        onChange: setFiltrosColuna,
      }}
    />
  );

  return (
    <div className="space-y-3">
      {/*
        Tabela PADRÃO do projeto no desktop (DATA_TABLE_SHELL + header escuro + SortableHeader).
        📌 No mobile continuam os CARTÕES: uma tabela de 4 colunas em 375px viraria rolagem
        horizontal sobre texto longo, e aqui a linha é o objeto principal da tela (não uma célula
        numérica, como nos painéis de estoque que rolam na horizontal). As duas visões consomem a
        MESMA fatia ordenada e paginada, então nunca divergem.
      */}
      {/* Fica visível TAMBÉM no mobile: os cartões consomem a mesma fatia filtrada, e quem
          filtrou no desktop precisa de um caminho de volta na tela pequena. */}
      <EstadoDaGrade
        colunasFiltradas={colunasFiltradas}
        onLimparFiltros={() => setFiltrosColuna({})}
        larguraAjustada={col.ajustada}
        onRestaurarLarguras={col.restaurarTudo}
        grade={col.grade}
        filtros={filtrosColuna}
      />

      <div className={cn(DATA_TABLE_SHELL, 'hidden md:block')}>
        <table className={DATA_TABLE_EL}>
          <thead>
            <tr className={DATA_TABLE_HEAD_ROW}>
              {/*
                Somam ~45rem (720px): cabe num `md` de 768px sem rolagem horizontal.
                Status leva 9.5rem porque o selo mais longo ("Aguard. Valid.") precisa caber numa
                LINHA — o `td` ainda come 1.5rem de padding.
              */}
              {exibidas.map((c) => (
                <th key={c.key} {...col.propsDaColuna(c.key)} className="relative px-3 py-2.5 text-left">
                  {cabecalho(c.rotulo, c.key)}
                </th>
              ))}
              <th className="w-12 px-3 py-2.5">
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {daPagina.map((ticket, index) => {
              const statusStyle = statusConfig[ticket.status] || statusConfig['Novos'];
              const prioStyle = priorityConfig[ticket.priority] || priorityConfig['Média'];
              const accentClass = priorityAccent[ticket.priority] || 'border-l-slate-400';
              const deptName = nomeDoSetor(ticket.departmentId);

              return (
                <tr
                  key={ticket.id}
                  onClick={() => onSelectTicket(ticket)}
                  className={cn(
                    'group cursor-pointer border-l-[3px] transition-colors hover:bg-accent/40',
                    accentClass,
                    index % 2 ? 'bg-muted/20' : 'bg-card',
                  )}
                >
                  {exibidas.map((c) => (
                    <td
                      key={c.key}
                      {...col.propsDaColuna(c.key)}
                      className={cn('border-b border-border/60 px-3 py-3', (c.key === 'chamado' || c.key === 'responsavel') && 'overflow-hidden')}
                    >
                      {celula(c.key, ticket, { statusStyle, prioStyle, deptName })}
                    </td>
                  ))}
                  <td className="border-b border-border/60 px-3 py-3">
                    <div className="flex items-center justify-end gap-1">
                      {/* `stopPropagation`: excluir não deve abrir o chamado no caminho. */}
                      <span
                        className="opacity-0 transition-opacity group-hover:opacity-100"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <DeleteTicketButton ticketId={ticket.id} ticketTitle={ticket.title} />
                      </span>
                      <ChevronRight
                        size={15}
                        className="shrink-0 text-muted-foreground/40 transition-colors group-hover:text-muted-foreground"
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Cartões (mobile) */}
      <div className="space-y-2 md:hidden">
        {daPagina.map((ticket) => {
          const statusStyle = statusConfig[ticket.status] || statusConfig['Novos'];
          const prioStyle = priorityConfig[ticket.priority] || priorityConfig['Média'];
          const accentClass = priorityAccent[ticket.priority] || 'border-l-slate-400';

          return (
            <div
              key={ticket.id}
              onClick={() => onSelectTicket(ticket)}
              className={cn(
                'group relative cursor-pointer rounded-xl border border-border border-l-[3px] bg-card px-4 py-3.5 pr-10 transition-colors hover:bg-accent/40',
                accentClass,
              )}
            >
              <span
                className="absolute right-2 top-2.5 z-10"
                onClick={(e) => e.stopPropagation()}
              >
                <DeleteTicketButton ticketId={ticket.id} ticketTitle={ticket.title} />
              </span>

              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                    {ticket.ticketId}
                  </span>
                  <span
                    className={cn(
                      'inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium',
                      statusStyle.className,
                    )}
                  >
                    {statusStyle.label}
                  </span>
                </div>
                <span className={cn('flex shrink-0 items-center gap-1 text-[11px] font-semibold', prioStyle.text)}>
                  <span className={cn('h-1.5 w-1.5 rounded-full', prioStyle.dot)} />
                  {prioStyle.label}
                </span>
              </div>

              <p className="mb-2 text-sm font-medium text-foreground">{ticket.title}</p>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{ticket.assignedToName || 'Não atribuído'}</span>
                <span>{formatDistanceToNow(new Date(ticket.createdAt), { locale: ptBR, addSuffix: true })}</span>
              </div>

              {mostraAguardandoRetorno(ticket) && (
                <div className="mt-1.5 flex items-center gap-1 text-[11px] text-orange-600">
                  <Clock size={10} />
                  Aguardando {ticket.waitingForDepartment}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {ordenados.length > PAGE_SIZE && (
        <DataTablePagination
          page={pagina}
          pageSize={PAGE_SIZE}
          total={ordenados.length}
          onPageChange={setPagina}
          itemLabel="chamados"
        />
      )}
    </div>
  );
}
