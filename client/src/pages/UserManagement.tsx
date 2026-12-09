import { contar } from "@/lib/plural";
import { trpc } from '@/lib/trpc';
import { useAuth } from '@/_core/hooks/useAuth';
import { useLocation } from 'wouter';
import { useEffect, useState, useMemo } from 'react';
import { toast } from 'sonner';
import {
  Loader2, Shield, User as UserIcon,
  Trash2, Users, UserCog, Building2, Plus, Pencil, Settings,
  Search, Filter, Power, PowerOff, X, MoreVertical,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { PermissionsDialog } from '@/components/PermissionsDialog';
import { GroupSelector } from '@/components/GroupSelector';
import { CreateUserModal } from '@/components/CreateUserModal';
import { EditUserModal } from '@/components/EditUserModal';
import { DataTablePagination } from '@/components/DataTablePagination';
import PanelHeader from '@/components/PanelHeader';
import UserAvatar from '@/components/UserAvatar';
import RegrasDeAcesso from '@/components/permissoes/RegrasDeAcesso';
import PanelHeaderActions from '@/components/PanelHeaderActions';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from "@/lib/utils";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';

const PAGE_SIZE = 15;

type UsuarioDaLista = {
  id: number;
  name: string;
  email: string;
  role: string;
  enabled?: boolean | null;
  groupId?: number | null;
  departmentId?: number | null;
  avatarUrl?: string | null;
  permissions?: unknown;
  lastSignedIn?: Date | string | null;
};

export default function UserManagement() {
  const { user, loading: authLoading, isAuthenticated } = useAuth();
  const [, setLocation] = useLocation();
  const [permissionsUser, setPermissionsUser] = useState<UsuarioDaLista | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UsuarioDaLista | null>(null);
  const utils = trpc.useUtils();
  const confirmacao = useConfirmacao();

  // Busca e filtros
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDepartment, setFilterDepartment] = useState<string>('all');
  const [filterGroup, setFilterGroup] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [regrasAbertas, setRegrasAbertas] = useState(false);

  const [page, setPage] = useState(1);

  const { data: allUsers, isLoading: loadingAll } = trpc.userManagement.listAll.useQuery(
    undefined, { enabled: isAuthenticated && user?.role === 'admin' }
  );
  const { data: departments } = trpc.departments.list.useQuery(
    undefined, { enabled: isAuthenticated && user?.role === 'admin' }
  );
  const { data: groups } = trpc.permissionGroups.list.useQuery(
    undefined, { enabled: isAuthenticated && user?.role === 'admin' }
  );

  const updateRoleMutation = trpc.userManagement.updateRole.useMutation({
    onSuccess: () => { toast.success('Papel atualizado'); utils.userManagement.listAll.invalidate(); },
    onError: e => toast.error(e.message),
  });
  const deleteMutation = trpc.userManagement.delete.useMutation({
    onSuccess: () => { toast.success('Usuário excluído'); utils.userManagement.listAll.invalidate(); },
    onError: e => toast.error(e.message),
  });
  const assignGroupMutation = trpc.users.assignGroup.useMutation();

  /**
   * Confirmação de exclusão de usuário — a MESMA para as duas listas (tabela no desktop, cartões
   * no mobile), que antes repetiam o `confirm` em linha.
   *
   * ⚠️ O texto cita desabilitar: excluir é definitivo e apaga o histórico do usuário, enquanto
   * desabilitar tira do portal e dos seletores preservando o que ele já fez — na prática é o que o
   * gestor quer em 9 de 10 desligamentos, e a opção fica logo acima no mesmo menu.
   */
  const pedirExclusao = (alvo: { id: number; name: string }) => {
    confirmacao.confirmar({
      title: `Excluir ${alvo.name}?`,
      description:
        'A conta e o histórico dela saem do portal. Para um desligamento, o normal é DESABILITAR: tira o acesso e some dos seletores, sem perder o histórico.',
      confirmLabel: 'Excluir',
      destructive: true,
      onConfirm: () => deleteMutation.mutateAsync({ userId: alvo.id }),
    });
  };

  /**
   * Trocar o grupo de alguém MUDA o que ela enxerga no portal, na hora.
   *
   * A permissão efetiva é `grupo união individual`, resolvida a cada requisição: o grupo é
   * referência viva. Então mover alguém troca o bloco inteiro que vinha do grupo antigo pelo do
   * novo, e tirar do grupo derruba esse bloco — ficando só o que foi concedido a ela a dedo.
   *
   * Atenção: isto era um dropdown de tabela sem confirmação nenhuma, o gesto mais casual que
   * existe, decidindo o que uma pessoa vê no portal inteiro.
   */
  const pedirTrocaDeGrupo = (alvo: UsuarioDaLista, groupId: number | null) => {
    const grupo = groups?.find((g: any) => g.id === groupId);
    confirmacao.confirmar({
      title: groupId === null
        ? `Tirar ${alvo.name} do grupo?`
        : `Mover ${alvo.name} para ${grupo?.name}?`,
      description: groupId === null
        ? 'Ela perde tudo o que o grupo concede. Só continua valendo o que tiver recebido individualmente.'
        : `O que o grupo atual concede deixa de valer e passa a valer o de ${grupo?.name}. O que foi concedido individualmente a ela é preservado.`,
      confirmLabel: groupId === null ? 'Tirar do grupo' : 'Mover',
      onConfirm: async () => {
        await assignGroupMutation.mutateAsync({ userId: alvo.id, groupId });
        toast.success('Grupo atualizado');
        utils.userManagement.listAll.invalidate();
      },
    });
  };

  const toggleEnabledMutation = trpc.userManagement.toggleEnabled.useMutation({
    onSuccess: (_, vars) => {
      toast.success(vars.enabled ? 'Usuário habilitado' : 'Usuário desabilitado');
      utils.userManagement.listAll.invalidate();
      /* Habilitar/desabilitar muda QUEM aparece nos seletores do portal (`users.list`): sem
         invalidar aqui, quem acabou de ser desligado seguiria escolhível até o cache expirar. */
      utils.users.list.invalidate();
    },
    onError: e => toast.error(e.message),
  });

  const filteredUsers = useMemo(() => {
    if (!allUsers) return [];
    let result = [...allUsers] as UsuarioDaLista[];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(u =>
        u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
      );
    }

    if (filterDepartment !== 'all') {
      const deptId = parseInt(filterDepartment);
      result = result.filter(u => u.departmentId === deptId);
    }

    if (filterGroup !== 'all') {
      if (filterGroup === 'none') {
        result = result.filter(u => !u.groupId);
      } else {
        const gId = parseInt(filterGroup);
        result = result.filter(u => u.groupId === gId);
      }
    }

    if (filterStatus !== 'all') {
      if (filterStatus === 'enabled') {
        result = result.filter(u => u.enabled !== false);
      } else if (filterStatus === 'disabled') {
        result = result.filter(u => u.enabled === false);
      }
    }

    return result;
  }, [allUsers, searchQuery, filterDepartment, filterGroup, filterStatus]);

  const paginatedUsers = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredUsers.slice(start, start + PAGE_SIZE);
  }, [filteredUsers, page]);

  useEffect(() => { setPage(1); }, [searchQuery, filterDepartment, filterGroup, filterStatus]);

  const activeFiltersCount = [filterDepartment, filterGroup, filterStatus].filter(f => f !== 'all').length;

  useEffect(() => {
    if (!authLoading && (!isAuthenticated || user?.role !== 'admin')) setLocation('/dashboard');
  }, [authLoading, isAuthenticated, user, setLocation]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--background)]">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
      </div>
    );
  }

  const getRoleBadge = (role: string) => (
    role === 'admin'
      ? <span className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300"><Shield size={11} />Admin</span>
      : <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-500 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300"><UserIcon size={11} />Usuário</span>
  );

  const getEnabledBadge = (enabled: boolean | undefined | null) => {
    if (enabled === false) {
      return <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-500 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"><PowerOff size={11} />Desabilitado</span>;
    }
    return null; // Habilitado é o estado normal — badge só para o que foge dele.
  };

  const nomeDoSetor = (id: number | null | undefined) =>
    id && departments ? departments.find(d => d.id === id)?.name ?? '—' : '—';

  const formatDate = (date: Date | string | null | undefined) => {
    if (!date) return '—';
    return new Date(date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const clearFilters = () => {
    setSearchQuery('');
    setFilterDepartment('all');
    setFilterGroup('all');
    setFilterStatus('all');
  };

  /**
   * As ações de uma pessoa, em UM lugar.
   *
   * Antes eram cinco botões de ícone escritos duas vezes (linha da tabela e cartão do mobile), e as
   * duas cópias tinham divergido: no celular não havia como abrir as **permissões** nem trocar o
   * **grupo** — as duas coisas para as quais esta tela existe. Menu com rótulo também resolve o
   * outro problema dos ícones soltos: `title` não aparece no toque, então no celular os cinco
   * botões eram adivinhação.
   */
  const MenuDeAcoes = ({ alvo }: { alvo: UsuarioDaLista }) => {
    const ehEu = alvo.id === user?.id;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          aria-label={`Ações de ${alvo.name}`}
        >
          <MoreVertical size={16} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onSelect={() => setEditingUser(alvo)}>
            <Pencil size={14} className="mr-2" />
            Editar dados
          </DropdownMenuItem>
          {alvo.role !== 'admin' && (
            <DropdownMenuItem onSelect={() => setPermissionsUser(alvo)}>
              <Settings size={14} className="mr-2" />
              Acessos
            </DropdownMenuItem>
          )}
          {!ehEu && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => updateRoleMutation.mutate({ userId: alvo.id, role: alvo.role === 'admin' ? 'user' : 'admin' })}
              >
                <Shield size={14} className="mr-2" />
                {alvo.role === 'admin' ? 'Remover admin' : 'Tornar admin'}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => toggleEnabledMutation.mutate({ userId: alvo.id, enabled: alvo.enabled === false })}
              >
                {alvo.enabled === false
                  ? <><Power size={14} className="mr-2" />Habilitar acesso</>
                  : <><PowerOff size={14} className="mr-2" />Desabilitar acesso</>}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => pedirExclusao(alvo)}
                className="text-red-600 focus:bg-red-50 focus:text-red-700 dark:focus:bg-red-500/10"
              >
                <Trash2 size={14} className="mr-2" />
                Excluir usuário
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  /* Os três filtros, escritos UMA vez. Eles existiam em duas cópias (barra do desktop e gaveta do
     mobile) e qualquer filtro novo teria de nascer duas vezes. */
  const camposDeFiltro = (
    <>
      <Select value={filterDepartment} onValueChange={setFilterDepartment}>
        <SelectTrigger className="h-10 text-xs sm:h-9 sm:w-[140px]">
          <SelectValue placeholder="Setor" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todos os setores</SelectItem>
          {departments?.map(d => (
            <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={filterGroup} onValueChange={setFilterGroup}>
        <SelectTrigger className="h-10 text-xs sm:h-9 sm:w-[140px]">
          <SelectValue placeholder="Grupo" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todos os grupos</SelectItem>
          <SelectItem value="none">Sem grupo</SelectItem>
          {groups?.map((g: any) => (
            <SelectItem key={g.id} value={String(g.id)}>{g.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={filterStatus} onValueChange={setFilterStatus}>
        <SelectTrigger className="h-10 text-xs sm:h-9 sm:w-[130px]">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todos</SelectItem>
          <SelectItem value="enabled">Habilitados</SelectItem>
          <SelectItem value="disabled">Desabilitados</SelectItem>
        </SelectContent>
      </Select>

      {activeFiltersCount > 0 && (
        <button
          onClick={clearFilters}
          className="flex items-center justify-center gap-1 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:border-0 sm:px-2 sm:py-1.5"
        >
          <X size={12} /> Limpar
        </button>
      )}
    </>
  );

  return (
    <div className="min-h-screen w-full bg-[var(--background)]">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation('/admin')}
          backLabel="Admin"
          icon={UserCog}
          title="Usuários"
          subtitle="Gerenciamento de acesso"
          color="violet"
          actions={
            <>
              {/* A MESMA modal de regras da tela de grupos: o modelo é um só, e duas explicações
                  da mesma coisa são como elas começam a divergir. */}
              <PanelHeaderActions onRegras={() => setRegrasAbertas(true)} />
              <button
                onClick={() => setLocation('/grupos-permissoes')}
                className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-muted-foreground transition-all hover:bg-accent hover:text-foreground"
                title="Grupos de acesso"
              >
                <Shield size={14} />
                <span className="hidden md:inline">Grupos</span>
              </button>
              <button
                onClick={() => setShowCreateModal(true)}
                className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm transition-all hover:opacity-90 active:scale-[0.98]"
              >
                <Plus size={15} />
                <span className="hidden sm:inline">Novo usuário</span>
                <span className="sm:hidden">Novo</span>
              </button>
            </>
          }
        />

        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
          <div className="space-y-4">
            {/* ── Busca e filtros ── */}
            <div className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Buscar por nome ou e-mail…"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="h-10 pl-9 sm:h-9"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label="Limpar busca"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {/* Gatilho da gaveta de filtros — só no mobile, onde os três campos não cabem. */}
                <button
                  onClick={() => setShowFilters(!showFilters)}
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-all sm:hidden",
                    activeFiltersCount > 0
                      ? 'border-primary bg-primary/5 text-primary'
                      : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Filter size={14} />
                  Filtros
                  {activeFiltersCount > 0 && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                      {activeFiltersCount}
                    </span>
                  )}
                </button>

                <div className="hidden items-center gap-2 sm:flex">{camposDeFiltro}</div>
              </div>

              {showFilters && (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 sm:hidden">
                  {camposDeFiltro}
                </div>
              )}

              {allUsers && (
                <p className="text-xs text-muted-foreground">
                  {filteredUsers.length === allUsers.length
                    ? contar(allUsers.length, "usuário", "usuários")
                    : `${filteredUsers.length} de ${contar(allUsers.length, "usuário", "usuários")}`}
                </p>
              )}
            </div>

            {/* ── Lista ── */}
            {loadingAll ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="h-7 w-7 animate-spin text-primary" />
              </div>
            ) : filteredUsers.length > 0 ? (
              <div className="overflow-hidden rounded-xl border border-border bg-card">
                {/* Tabela — a partir do lg, onde as 7 colunas cabem sem espremer */}
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full min-w-[900px]">
                    <thead>
                      <tr className="border-b border-border bg-muted/30">
                        <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Usuário</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Setor</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Grupo de acesso</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Papel</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Último acesso</th>
                        <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {paginatedUsers.map(lu => (
                        <tr key={lu.id} className={cn("transition-colors hover:bg-accent/40", lu.enabled === false && 'opacity-60')}>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <UserAvatar
                                name={lu.name}
                                avatarUrl={lu.avatarUrl}
                                className="h-8 w-8 shrink-0"
                                fallbackClassName={lu.enabled === false ? 'bg-none bg-muted-foreground/50' : undefined}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <p className="truncate text-sm font-medium text-foreground">{lu.name}</p>
                                  {getEnabledBadge(lu.enabled)}
                                </div>
                                <p className="truncate text-xs text-muted-foreground">{lu.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-sm text-muted-foreground">{nomeDoSetor(lu.departmentId)}</td>
                          <td className="px-4 py-3">
                            <GroupSelector
                              grupos={groups ?? []}
                              currentGroupId={lu.groupId}
                              onChange={(groupId) => pedirTrocaDeGrupo(lu, groupId)}
                              disabled={assignGroupMutation.isPending}
                              className="h-9 w-[190px]"
                            />
                          </td>
                          <td className="px-4 py-3">{getRoleBadge(lu.role)}</td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(lu.lastSignedIn)}</td>
                          <td className="px-4 py-3">
                            <div className="flex justify-end"><MenuDeAcoes alvo={lu} /></div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Cartões — o layout base (mobile-first); a tabela é o incremento do lg */}
                <div className="divide-y divide-border lg:hidden">
                  {paginatedUsers.map(lu => (
                    <div key={lu.id} className={cn("space-y-3 p-4", lu.enabled === false && 'opacity-60')}>
                      <div className="flex items-start gap-3">
                        <UserAvatar
                          name={lu.name}
                          avatarUrl={lu.avatarUrl}
                          className="h-10 w-10 shrink-0"
                          fallbackClassName={lu.enabled === false ? 'bg-none bg-muted-foreground/50 text-sm' : 'text-sm'}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-foreground">{lu.name}</p>
                          <p className="truncate text-xs text-muted-foreground">{lu.email}</p>
                        </div>
                        <MenuDeAcoes alvo={lu} />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {getRoleBadge(lu.role)}
                        {getEnabledBadge(lu.enabled)}
                        {lu.departmentId && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground">
                            <Building2 size={11} />
                            {nomeDoSetor(lu.departmentId)}
                          </span>
                        )}
                      </div>

                      {/* O grupo de acesso é o que esta tela existe para resolver: no celular ele
                          simplesmente não aparecia, e a única forma de atribuí-lo era num
                          computador. */}
                      <GroupSelector
                        grupos={groups ?? []}
                        currentGroupId={lu.groupId}
                        onChange={(groupId) => pedirTrocaDeGrupo(lu, groupId)}
                        disabled={assignGroupMutation.isPending}
                      />

                      <p className="text-[11px] text-muted-foreground">
                        Último acesso: {formatDate(lu.lastSignedIn)}
                      </p>
                    </div>
                  ))}
                </div>

                <DataTablePagination
                  page={page}
                  pageSize={PAGE_SIZE}
                  total={filteredUsers.length}
                  onPageChange={setPage}
                  itemLabel="usuários"
                />
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-muted">
                  {searchQuery || activeFiltersCount > 0
                    ? <Search size={24} className="text-muted-foreground" />
                    : <Users size={24} className="text-muted-foreground" />}
                </div>
                <p className="font-medium text-foreground">
                  {searchQuery || activeFiltersCount > 0
                    ? 'Nenhum usuário encontrado'
                    : 'Nenhum usuário cadastrado'}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {searchQuery || activeFiltersCount > 0
                    ? 'Tente ajustar os filtros ou a busca'
                    : 'Os usuários aparecerão aqui após o cadastro'}
                </p>
                {(searchQuery || activeFiltersCount > 0) && (
                  <button onClick={clearFilters} className="mt-3 text-sm text-primary hover:underline">
                    Limpar filtros
                  </button>
                )}
              </div>
            )}
          </div>
        </motion.div>
      </div>

      {/* ── Modais ── */}
      {permissionsUser && (
        <PermissionsDialog
          /* Remonta por usuário: o estado da modal nasce das permissões dele num inicializador,
             que só roda na montagem. É a mesma classe de bug do `EditUserModal`. */
          key={permissionsUser.id}
          open
          onOpenChange={open => !open && setPermissionsUser(null)}
          userId={permissionsUser.id}
          userName={permissionsUser.name}
          userAvatarUrl={permissionsUser.avatarUrl}
          currentPermissions={permissionsUser.permissions || []}
          /* O grupo inteiro: é com ele que a modal compara o que está em tela e avisa que um
             acesso concedido a dedo some na próxima edição do grupo. */
          grupo={groups?.find((g: any) => g.id === permissionsUser.groupId) ?? null}
        />
      )}
      <CreateUserModal open={showCreateModal} onOpenChange={setShowCreateModal} />
      {editingUser && (
        <EditUserModal
          /*
            `key` pelo id: força remontar a modal ao trocar de usuário. Os campos dela nascem de
            `useState(user.nome)`, e inicializador de estado só roda na MONTAGEM — sem a chave,
            abrir um segundo usuário reaproveitaria a instância e mostraria os dados do primeiro,
            com a tela respondendo normalmente.
          */
          key={editingUser.id}
          isOpen={true}
          onClose={() => setEditingUser(null)}
          user={editingUser}
          onSuccess={() => { utils.userManagement.listAll.invalidate(); }}
        />
      )}

      <RegrasDeAcesso open={regrasAbertas} onOpenChange={setRegrasAbertas} />

      {confirmacao.dialogo}
    </div>
  );
}
