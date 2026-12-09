import { useMemo, useState } from 'react';
import { contar, plural } from "@/lib/plural";
import { trpc } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Shield, Plus, Pencil, Trash2, Users, Search, Star, Info, X } from 'lucide-react';
import PanelHeader from '@/components/PanelHeader';
import UserAvatar from '@/components/UserAvatar';
import GrupoDetalheModal from '@/components/grupos/GrupoDetalheModal';
import RegrasDeAcesso from '@/components/permissoes/RegrasDeAcesso';
import PanelHeaderActions from '@/components/PanelHeaderActions';
import EditorDeAcessos from '@/components/permissoes/EditorDeAcessos';
import {
  contarAcoes,
  normalizarAcessos,
  resumirGrupo,
  SEM_ACESSO,
  type AcessosPorModulo,
} from '@shared/gruposPermissao';
import { MODULES } from '@shared/permissions';
import { useLocation } from 'wouter';
import { cn } from "@/lib/utils";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { casaBusca } from "@/lib/texto";

interface PermissionGroupForm {
  name: string;
  description: string;
  permissions: AcessosPorModulo;
  isDefault: boolean;
}

/*
 * A hierarquia de módulos vem de **PERMISSION_TREE** (@shared/permissions) — a mesma fonte da
 * atribuição por usuário e da visibilidade dos hubs na navegação. Módulo novo aparece aqui só
 * entrando nela, como manda o checklist de wiring do CLAUDE.md, e o teste em
 * `server/permissions-granular.test.ts` trava o esquecimento.
 *
 * Quem DESENHA a árvore de checkbox é o `EditorDeAcessos`, compartilhado com a modal de permissões
 * de um usuário — eram duas implementações paralelas da mesma decisão, e tinham divergido no
 * visual e no comportamento. As regras de manipulação (ligar ação, ligar módulo, estado do hub)
 * são puras e vivem em `shared/gruposPermissao.ts`.
 *
 * O CARTÃO do grupo não desenha árvore nenhuma. Ele mostra o RESUMO por área (`resumirGrupo`) e a
 * lista completa mora na modal de detalhe. A versão anterior desenhava as 22 folhas dentro de cada
 * um dos 14 cartões — mais de 300 linhas de tela, e cada módulo novo do portal deixava os 14
 * cartões mais altos de uma vez.
 */

/** Todos os módulos zerados — o ponto de partida do formulário de criação. */
function acessosVazios(): AcessosPorModulo {
  const saida: AcessosPorModulo = {};
  for (const m of Object.values(MODULES)) saida[m] = { ...SEM_ACESSO };
  return saida;
}

export default function PermissionGroupsManagement() {
  const [, navigate] = useLocation();
  const confirmacao = useConfirmacao();
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<number | null>(null);
  const [isUsersModalOpen, setIsUsersModalOpen] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);
  const [detalheGroupId, setDetalheGroupId] = useState<number | null>(null);
  const [usersSearchQuery, setUsersSearchQuery] = useState('');
  const [buscaGrupo, setBuscaGrupo] = useState('');
  const [regrasAbertas, setRegrasAbertas] = useState(false);

  const [formData, setFormData] = useState<PermissionGroupForm>({
    name: '',
    description: '',
    permissions: acessosVazios(),
    isDefault: false,
  });

  const { data: groups = [], refetch } = trpc.permissionGroups.list.useQuery();

  // Fetch users for selected group
  const { data: groupUsers = [] } = trpc.permissionGroups.getUsersByGroup.useQuery(
    { groupId: selectedGroupId || 0 },
    { enabled: !!selectedGroupId }
  );

  const createMutation = trpc.permissionGroups.create.useMutation();
  const updateMutation = trpc.permissionGroups.update.useMutation();
  const deleteMutation = trpc.permissionGroups.delete.useMutation();
  const definirPadraoMutation = trpc.permissionGroups.definirPadrao.useMutation();

  const grupoPadrao = groups.find((g: any) => g.isDefault) ?? null;
  const grupoDetalhe = groups.find((g: any) => g.id === detalheGroupId) ?? null;

  const gruposVisiveis = useMemo(() => {
    if (!buscaGrupo.trim()) return groups;
    return groups.filter((g: any) =>
      casaBusca(g.name, buscaGrupo) || casaBusca(g.description || '', buscaGrupo),
    );
  }, [groups, buscaGrupo]);

  // Filter users based on search query
  const filteredUsers = groupUsers.filter((user: any) =>
    user.name?.toLowerCase().includes(usersSearchQuery.toLowerCase()) ||
    user.email?.toLowerCase().includes(usersSearchQuery.toLowerCase())
  );

  const handleOpenUsersModal = (groupId: number) => {
    setSelectedGroupId(groupId);
    setUsersSearchQuery('');
    setIsUsersModalOpen(true);
  };

  const handleCreate = async () => {
    if (!formData.name.trim()) {
      toast.error('Nome do grupo é obrigatório');
      return;
    }

    try {
      await createMutation.mutateAsync({
        name: formData.name,
        description: formData.description,
        permissions: formData.permissions,
        isDefault: formData.isDefault,
      });
      toast.success('Grupo criado com sucesso');
      setIsCreateDialogOpen(false);
      resetForm();
      refetch();
    } catch (error: any) {
      toast.error(error.message || 'Erro ao criar grupo');
    }
  };

  const handleEdit = async () => {
    if (!editingGroupId) return;
    if (!formData.name.trim()) {
      toast.error('Nome do grupo é obrigatório');
      return;
    }

    try {
      await updateMutation.mutateAsync({
        id: editingGroupId,
        name: formData.name,
        description: formData.description,
        permissions: formData.permissions,
        isDefault: formData.isDefault,
      });
      toast.success('Grupo atualizado com sucesso');
      setIsEditDialogOpen(false);
      resetForm();
      refetch();
    } catch (error: any) {
      toast.error(error.message || 'Erro ao atualizar grupo');
    }
  };

  const handleDelete = (grupo: any) => {
    const usuarios = grupo.userCount ?? 0;
    confirmacao.confirmar({
      title: `Excluir o grupo "${grupo.name}"?`,
      description: [
        /*
          Atenção: com o grupo sendo referência viva, excluir TIRA o acesso de quem está nele —
          antes as permissões ficavam copiadas na linha de cada um e sobreviviam à exclusão. O
          texto mudou junto com o modelo; dizer "continuam valendo" agora seria mentira, e é a
          frase que o admin lê antes de confirmar.
        */
        usuarios > 0
          ? `${contar(usuarios, 'usuário', 'usuários')} ${plural(usuarios, 'perde', 'perdem')} tudo o que este grupo concede. Só continua valendo o que ${plural(usuarios, 'tiver', 'tiverem')} recebido individualmente.`
          : 'Nenhum usuário está neste grupo.',
        grupo.isDefault
          ? 'Ele é o grupo PADRÃO: sem ele, quem se cadastrar pelo portal passa a entrar sem acesso a nenhum módulo.'
          : '',
        'Não dá para desfazer.',
      ].filter(Boolean).join(' '),
      confirmLabel: 'Excluir',
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteMutation.mutateAsync({ id: grupo.id });
          toast.success('Grupo excluído com sucesso');
          setDetalheGroupId(null);
          refetch();
        } catch (error: any) {
          toast.error(error.message || 'Erro ao excluir grupo');
          /* Relança para a modal continuar aberta: fechar após a falha daria a impressão de que
             o grupo foi excluído. */
          throw error;
        }
      },
    });
  };

  /**
   * Trocar o grupo padrão passa por confirmação porque a consequência não acontece na tela: a
   * partir do clique, TODA pessoa que se cadastrar com um e-mail do domínio entra com estes
   * acessos, sem ninguém revisar. O texto diz o tamanho do que se está concedendo.
   */
  const pedirTornarPadrao = (grupo: any) => {
    const resumo = resumirGrupo(grupo.permissions);
    confirmacao.confirmar({
      title: `Usar "${grupo.name}" como grupo padrão?`,
      description:
        `Quem se cadastrar pelo portal passa a entrar direto neste grupo, com ${contar(resumo.modulos, 'módulo', 'módulos')} liberado${resumo.modulos === 1 ? '' : 's'}, sem aprovação de ninguém.` +
        (grupoPadrao ? ` "${grupoPadrao.name}" deixa de ser o padrão.` : '') +
        ' Quem já tem conta não é afetado.',
      confirmLabel: 'Definir como padrão',
      onConfirm: async () => {
        await definirPadraoMutation.mutateAsync({ id: grupo.id });
        toast.success(`"${grupo.name}" agora é o grupo padrão`);
        refetch();
      },
    });
  };

  const pedirRemoverPadrao = () => {
    confirmacao.confirmar({
      title: 'Deixar de atribuir grupo automaticamente?',
      description:
        'Contas novas voltam a entrar sem acesso a nenhum módulo, esperando um admin conceder a dedo. Quem já tem conta não é afetado.',
      confirmLabel: 'Remover padrão',
      destructive: true,
      onConfirm: async () => {
        await definirPadraoMutation.mutateAsync({ id: null });
        toast.success('Nenhum grupo é padrão agora');
        refetch();
      },
    });
  };

  const openEditDialog = (group: any) => {
    setEditingGroupId(group.id);
    setFormData({
      name: group.name,
      description: group.description || '',
      permissions: normalizarAcessos(group.permissions),
      isDefault: group.isDefault || false,
    });
    setIsEditDialogOpen(true);
  };

  const resetForm = () => {
    setFormData({
      name: '',
      description: '',
      permissions: acessosVazios(),
      isDefault: false,
    });
    setEditingGroupId(null);
  };

  /** O miolo compartilhado pelas modais de criar e editar — o mesmo formulário nas duas. */
  const renderFormBody = (prefix: string) => (
    <div className="space-y-5 px-4 py-4 sm:px-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${prefix}-name`} className="text-sm font-medium text-foreground">Nome do grupo *</Label>
          <Input
            id={`${prefix}-name`}
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            placeholder="Ex: Suporte, Gerente, Trade"
            className="h-11 sm:h-10"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${prefix}-description`} className="text-sm font-medium text-foreground">Descrição</Label>
          <Input
            id={`${prefix}-description`}
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            placeholder="Propósito deste grupo"
            className="h-11 sm:h-10"
          />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label className="text-sm font-medium text-foreground">Acessos</Label>
          <Badge variant="secondary" className="text-xs">
            {contar(contarAcoes(formData.permissions), "ação", "ações")}{" "}
            {plural(contarAcoes(formData.permissions), "ativa", "ativas")}
          </Badge>
        </div>
        {/* A MESMA árvore da modal de permissões do usuário. Eram duas implementações paralelas
            da mesma decisão, e tinham divergido no visual e no comportamento. */}
        <EditorDeAcessos
          valor={formData.permissions}
          aoMudar={(permissions) => setFormData((f) => ({ ...f, permissions }))}
          prefixoId={prefix}
        />
      </div>

      <div className="flex items-start gap-3 rounded-lg border border-border/50 bg-muted/30 p-3">
        <Checkbox
          id={`${prefix}-isDefault`}
          checked={formData.isDefault}
          onCheckedChange={(checked) => setFormData({ ...formData, isDefault: checked as boolean })}
          className="mt-0.5"
        />
        <div>
          <label htmlFor={`${prefix}-isDefault`} className="cursor-pointer text-sm font-medium leading-none">
            Usar como grupo padrão
          </label>
          <p className="mt-1 text-xs text-muted-foreground">
            Quem se cadastrar pelo portal entra direto neste grupo, sem esperar liberação.
            {grupoPadrao && !formData.isDefault && ` Hoje o padrão é "${grupoPadrao.name}".`}
            {grupoPadrao && formData.isDefault && grupoPadrao.id !== editingGroupId &&
              ` "${grupoPadrao.name}" deixa de ser o padrão.`}
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => navigate('/admin/usuarios')}
          backLabel="Usuários"
          icon={Shield}
          title="Grupos de Acesso"
          subtitle="Perfis de permissão reutilizáveis"
          color="indigo"
          actions={
            <>
              {/* Botão "Regras" no padrão dos painéis — a explicação do modelo mora na tela que
                  o aplica, não só num doc que ninguém abre na hora de conceder acesso. */}
              <PanelHeaderActions onRegras={() => setRegrasAbertas(true)} />
              <Button
                size="sm"
                className="shrink-0 gap-1.5 text-xs"
                onClick={() => {
                  resetForm();
                  setIsCreateDialogOpen(true);
                }}
              >
                <Plus size={14} />
                <span className="hidden sm:inline">Novo grupo</span>
                <span className="sm:hidden">Novo</span>
              </Button>
            </>
          }
        />

        {/*
          O que "Padrão" significa, dito na tela.
          O selo existia antes sem efeito nenhum no código — e sem nada que explicasse o que ele
          prometia. Agora ele decide em que grupo cai quem se cadastra sozinho, o que é uma decisão
          de segurança: a faixa nomeia o grupo vigente e dá o caminho para trocar ou desligar.
        */}
        <div className={cn(
          "flex flex-col gap-2 rounded-lg border px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:gap-3 sm:px-4",
          grupoPadrao
            ? "border-amber-200 bg-amber-50/60 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
            : "border-border bg-muted/30 text-muted-foreground",
        )}>
          {grupoPadrao ? <Star size={14} className="shrink-0 fill-current" /> : <Info size={14} className="shrink-0" />}
          <p className="min-w-0 flex-1">
            {grupoPadrao ? (
              <>
                Quem se cadastra pelo portal entra em{" "}
                <strong className="font-semibold">{grupoPadrao.name}</strong> automaticamente.
              </>
            ) : (
              <>Nenhum grupo é padrão: contas novas entram sem acesso a módulo nenhum, esperando liberação manual.</>
            )}
          </p>
          {grupoPadrao && (
            <button
              onClick={pedirRemoverPadrao}
              className="shrink-0 self-start font-medium underline underline-offset-2 hover:no-underline sm:self-auto"
            >
              Remover padrão
            </button>
          )}
        </div>

        {/* Busca de grupos: a lista cresce com a empresa, não com o catálogo de módulos. */}
        {groups.length > 4 && (
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={buscaGrupo}
              onChange={(e) => setBuscaGrupo(e.target.value)}
              placeholder="Buscar grupo…"
              className="h-10 pl-9"
            />
            {buscaGrupo && (
              <button
                onClick={() => setBuscaGrupo('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X size={14} />
              </button>
            )}
          </div>
        )}

        {/* Cartões */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {gruposVisiveis.map((group: any) => {
            const resumo = resumirGrupo(group.permissions);
            const userCount = group.userCount ?? 0;
            const areasVisiveis = resumo.areas.slice(0, 3);
            const restantes = resumo.areas.length - areasVisiveis.length;

            return (
              <div
                key={group.id}
                className="flex flex-col overflow-hidden rounded-xl border border-border bg-card transition-shadow hover:shadow-md"
              >
                {/*
                  O corpo inteiro abre o detalhe. O alvo grande é o que substitui a árvore que o
                  cartão desenhava: em vez de mostrar tudo sempre, mostra o resumo e leva ao resto.
                */}
                <button
                  type="button"
                  onClick={() => setDetalheGroupId(group.id)}
                  className="flex-1 space-y-3 p-4 text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
                >
                  <div className="flex items-start gap-2">
                    <Shield size={17} className="mt-0.5 shrink-0 text-indigo-500" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-foreground">{group.name}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                        {group.description || 'Sem descrição.'}
                      </p>
                    </div>
                    {group.isDefault && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-400">
                        <Star size={10} className="fill-current" />
                        Padrão
                      </span>
                    )}
                  </div>

                  {/*
                    Resumo por ÁREA. A altura do cartão passa a depender do que o grupo concede (no
                    máximo 3 chips + "+N"), não do tamanho do catálogo de módulos do portal.
                  */}
                  {resumo.areas.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {areasVisiveis.map((a) => (
                        <span
                          key={a.label}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[11px] text-foreground"
                        >
                          <span className="max-w-[10rem] truncate">{a.label}</span>
                          <span className="tabular-nums text-muted-foreground">
                            {a.concedidas}/{a.total}
                          </span>
                        </span>
                      ))}
                      {restantes > 0 && (
                        <span className="inline-flex items-center rounded-md border border-dashed border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                          +{restantes}
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] italic text-muted-foreground">
                      Não concede nenhum módulo.
                    </p>
                  )}

                  <p className="text-xs text-muted-foreground">
                    {contar(resumo.modulos, 'módulo', 'módulos')} ·{' '}
                    {contar(resumo.acoes, 'ação', 'ações')}
                  </p>
                </button>

                <div className="flex items-center gap-1 border-t border-border px-2 py-2">
                  <button
                    onClick={() => handleOpenUsersModal(group.id)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    title="Ver quem está no grupo"
                  >
                    <Users size={14} className="shrink-0" />
                    <span className="truncate">{contar(userCount, 'usuário', 'usuários')}</span>
                  </button>
                  {!group.isDefault && (
                    <button
                      onClick={() => pedirTornarPadrao(group)}
                      className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-amber-50 hover:text-amber-600 dark:hover:bg-amber-500/10"
                      title="Tornar este o grupo padrão"
                    >
                      <Star size={14} />
                    </button>
                  )}
                  <button
                    onClick={() => openEditDialog(group)}
                    className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    title="Editar grupo"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    onClick={() => handleDelete(group)}
                    className="rounded-md p-2 text-red-500 transition-colors hover:bg-red-50 dark:hover:bg-red-500/10"
                    title="Excluir grupo"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}

          {gruposVisiveis.length === 0 && (
            <div className="col-span-full py-12 text-center">
              <Shield size={40} className="mx-auto mb-3 text-muted-foreground/60" />
              <p className="font-medium text-foreground">
                {groups.length === 0 ? 'Nenhum grupo criado ainda' : 'Nenhum grupo com esse nome'}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {groups.length === 0
                  ? 'Grupos poupam repetir a mesma combinação de acessos em cada pessoa.'
                  : 'Tente outro termo.'}
              </p>
            </div>
          )}
        </div>

        <GrupoDetalheModal
          aberto={!!grupoDetalhe}
          aoFechar={() => setDetalheGroupId(null)}
          grupo={grupoDetalhe}
          aoEditar={() => {
            if (!grupoDetalhe) return;
            setDetalheGroupId(null);
            openEditDialog(grupoDetalhe);
          }}
          aoTornarPadrao={() => {
            if (!grupoDetalhe) return;
            pedirTornarPadrao(grupoDetalhe);
          }}
        />

        {/* Criar */}
        <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
          <DialogContent padded={false} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-2xl lg:max-w-3xl">
            <div className="px-4 pb-4 pr-10 pt-5 sm:px-6 sm:pr-12">
              <DialogHeader>
                <DialogTitle className="text-lg font-semibold">Novo grupo de acesso</DialogTitle>
                <DialogDescription className="mt-0.5 text-xs sm:text-sm">
                  Escolha os módulos que este perfil abre
                </DialogDescription>
              </DialogHeader>
            </div>

            <Separator />

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {renderFormBody('create')}
            </div>

            <Separator />

            <div className="flex shrink-0 flex-col-reverse gap-2 px-4 py-4 sm:flex-row sm:justify-end sm:px-6">
              <Button variant="outline" onClick={() => setIsCreateDialogOpen(false)}>
                Cancelar
              </Button>
              <Button onClick={handleCreate} disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Criando…' : 'Criar grupo'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Editar */}
        <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
          <DialogContent padded={false} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-2xl lg:max-w-3xl">
            <div className="px-4 pb-4 pr-10 pt-5 sm:px-6 sm:pr-12">
              <DialogHeader>
                <DialogTitle className="text-lg font-semibold">Editar grupo</DialogTitle>
                <DialogDescription className="mt-0.5 text-xs sm:text-sm">
                  Salvar aplica as mudanças a todos os usuários do grupo
                </DialogDescription>
              </DialogHeader>
            </div>

            <Separator />

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {renderFormBody('edit')}
            </div>

            <Separator />

            <div className="flex shrink-0 flex-col-reverse gap-2 px-4 py-4 sm:flex-row sm:justify-end sm:px-6">
              <Button variant="outline" onClick={() => setIsEditDialogOpen(false)}>
                Cancelar
              </Button>
              <Button onClick={handleEdit} disabled={updateMutation.isPending}>
                {updateMutation.isPending ? 'Salvando…' : 'Salvar alterações'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Quem está no grupo */}
        <Dialog open={isUsersModalOpen} onOpenChange={setIsUsersModalOpen}>
          <DialogContent padded={false} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-lg">
            <div className="shrink-0 px-4 pb-4 pr-10 pt-5 sm:px-6 sm:pr-12">
              <DialogHeader>
                <DialogTitle className="text-lg font-semibold">
                  Quem está em {groups.find((g: any) => g.id === selectedGroupId)?.name}
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-xs sm:text-sm">
                  {contar(filteredUsers.length, "usuário", "usuários")}{" "}
                  {plural(filteredUsers.length, "vinculado", "vinculados")}
                </DialogDescription>
              </DialogHeader>
            </div>

            <Separator />

            <div className="shrink-0 px-4 py-3 sm:px-6">
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Buscar por nome ou e-mail…"
                  value={usersSearchQuery}
                  onChange={(e) => setUsersSearchQuery(e.target.value)}
                  className="h-10 pl-9"
                />
              </div>
            </div>

            <Separator />

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-6">
              {filteredUsers.length > 0 ? (
                <div className="space-y-1">
                  {filteredUsers.map((user: any) => (
                    <div key={user.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-accent/40">
                      <UserAvatar
                        name={user.name}
                        avatarUrl={user.avatarUrl}
                        className="h-8 w-8 shrink-0"
                        fallbackClassName={user.enabled === false ? 'bg-none bg-muted-foreground/50 text-xs' : 'text-xs'}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{user.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                      </div>
                      {user.enabled === false && (
                        <span className="shrink-0 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] text-red-500">
                          Desabilitado
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-10 text-center">
                  <Users size={30} className="mx-auto mb-3 text-muted-foreground/50" />
                  <p className="text-sm text-muted-foreground">
                    {usersSearchQuery
                      ? 'Nenhum usuário encontrado.'
                      : 'Nenhum usuário neste grupo.'}
                  </p>
                </div>
              )}
            </div>

            <Separator />

            <div className="flex shrink-0 justify-end px-4 py-4 sm:px-6">
              <Button variant="outline" onClick={() => setIsUsersModalOpen(false)}>
                Fechar
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <RegrasDeAcesso open={regrasAbertas} onOpenChange={setRegrasAbertas} />

        {confirmacao.dialogo}
      </div>
    </div>
  );
}
