import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import SearchCombobox from '@/components/SearchCombobox';
import { trpc } from '@/lib/trpc';
import { toast } from 'sonner';
import { Building2, Check, Plus, Shield, Star, X } from 'lucide-react';
import { SENHA_MIN, problemaNaSenha } from '@shared/senha';

/**
 * Criação de usuário pelo admin — o caminho para quem não vai se cadastrar sozinho.
 *
 * Atenção: **o campo "Grupo" não funcionava.** Ele gravava só o `groupId`, e o modelo de permissão do
 * portal é cópia-na-atribuição: sem copiar as permissões do grupo para `sys_usuarios.permissions`,
 * a conta nascia mostrando o nome do grupo na tela de Usuários e abrindo o portal vazio. Quem
 * grava agora recebe o grupo inteiro (ver `grupoInicial` no shared), e sem escolha o servidor
 * aplica o grupo PADRÃO.
 *
 * A senha segue a mesma política das outras portas (`shared/senha.ts`). Este endpoint pedia
 * `min(6)` e era o único fora da régua — justamente aquele em que a senha é escolhida por uma
 * pessoa e usada por outra.
 */

const SEM_SETOR = 'none';
const SEM_GRUPO = 'none';

interface CreateUserModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateUserModal({ open, onOpenChange }: CreateUserModalProps) {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    departmentId: undefined as number | undefined,
    groupId: undefined as number | undefined,
    role: 'user' as 'admin' | 'user',
  });
  const [showNewDepartment, setShowNewDepartment] = useState(false);
  const [newDepartmentName, setNewDepartmentName] = useState('');

  const utils = trpc.useUtils();
  const { data: departments } = trpc.departments.list.useQuery();
  const { data: groups } = trpc.permissionGroups.list.useQuery();

  const grupoPadrao = groups?.find((g: any) => g.isDefault) ?? null;
  const problemaSenha = formData.password ? problemaNaSenha(formData.password) : null;

  const createDepartmentMutation = trpc.departments.create.useMutation({
    onSuccess: (newDept) => {
      toast.success('Setor criado');
      utils.departments.list.invalidate();
      if (newDept) setFormData((f) => ({ ...f, departmentId: newDept.id }));
      setShowNewDepartment(false);
      setNewDepartmentName('');
    },
    onError: (error: any) => toast.error(error.message || 'Erro ao criar setor'),
  });

  const createUserMutation = trpc.userManagement.createUser.useMutation({
    onSuccess: () => {
      toast.success('Usuário criado');
      utils.userManagement.listAll.invalidate();
      onOpenChange(false);
      setFormData({
        name: '',
        email: '',
        password: '',
        departmentId: undefined,
        groupId: undefined,
        role: 'user',
      });
    },
    onError: (error: any) => toast.error(error.message || 'Erro ao criar usuário'),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.name || !formData.email || !formData.password) {
      toast.error('Preencha nome, e-mail e senha');
      return;
    }

    /* A mesma regra roda no servidor; aqui ela só evita a ida e volta. */
    const problema = problemaNaSenha(formData.password);
    if (problema) {
      toast.error(problema);
      return;
    }

    createUserMutation.mutate(formData);
  };

  const opcoesSetor = [
    { value: SEM_SETOR, label: 'Sem setor' },
    ...(departments ?? []).map((d) => ({ value: String(d.id), label: d.name })),
  ];

  const opcoesGrupo = [
    {
      value: SEM_GRUPO,
      label: grupoPadrao ? `Grupo padrão (${grupoPadrao.name})` : 'Sem grupo — nenhum acesso',
    },
    ...(groups ?? []).map((g: any) => ({
      value: String(g.id),
      label: g.name,
      detalhe: g.description || undefined,
    })),
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent padded={false} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-lg">
        <div className="px-4 pb-4 pr-10 pt-5 sm:px-6 sm:pr-12">
          <DialogHeader>
            <DialogTitle className="text-lg">Novo usuário</DialogTitle>
            <DialogDescription className="mt-0.5 text-xs sm:text-sm">
              Para quem não vai se cadastrar sozinho pelo portal.
            </DialogDescription>
          </DialogHeader>
        </div>

        <Separator />

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
            <div className="space-y-2">
              <Label htmlFor="novo-nome">Nome completo *</Label>
              <Input
                id="novo-nome"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Digite o nome completo"
                className="h-11 sm:h-10"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="novo-email">E-mail *</Label>
              <Input
                id="novo-email"
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="usuario@empresa-demo.com.br"
                className="h-11 sm:h-10"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="nova-senha">Senha provisória *</Label>
              <Input
                id="nova-senha"
                type="password"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                placeholder={`Pelo menos ${SENHA_MIN} caracteres`}
                className="h-11 sm:h-10"
                minLength={SENHA_MIN}
                required
              />
              <p className={problemaSenha ? 'text-xs text-amber-600 dark:text-amber-400' : 'text-xs text-muted-foreground'}>
                {problemaSenha ??
                  `Pelo menos ${SENHA_MIN} caracteres, sem sequências nem o nome da empresa. A pessoa pode trocar depois pelo Perfil.`}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Setor</Label>
                {showNewDepartment ? (
                  <div className="flex gap-2">
                    <Input
                      autoFocus
                      value={newDepartmentName}
                      onChange={(e) => setNewDepartmentName(e.target.value)}
                      placeholder="Nome do setor"
                      className="h-11 sm:h-10"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (newDepartmentName.trim()) {
                            createDepartmentMutation.mutate({ name: newDepartmentName.trim() });
                          }
                        }
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setShowNewDepartment(false);
                          setNewDepartmentName('');
                        }
                      }}
                    />
                    <Button
                      type="button"
                      onClick={() => {
                        if (newDepartmentName.trim()) {
                          createDepartmentMutation.mutate({ name: newDepartmentName.trim() });
                        }
                      }}
                      disabled={!newDepartmentName.trim() || createDepartmentMutation.isPending}
                      className="h-11 shrink-0 bg-emerald-600 text-white hover:bg-emerald-700 sm:h-10"
                      title="Criar setor"
                    >
                      <Check className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setShowNewDepartment(false);
                        setNewDepartmentName('');
                      }}
                      className="h-11 shrink-0 sm:h-10"
                      title="Cancelar"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <SearchCombobox<string>
                      options={opcoesSetor}
                      value={formData.departmentId === undefined ? SEM_SETOR : String(formData.departmentId)}
                      onChange={(v) =>
                        setFormData({ ...formData, departmentId: v === SEM_SETOR ? undefined : Number(v) })
                      }
                      placeholder="Sem setor"
                      searchPlaceholder="Buscar setor…"
                      emptyLabel="Nenhum setor com esse nome."
                      icon={<Building2 size={14} className="shrink-0 text-muted-foreground" />}
                      className="flex-1"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowNewDepartment(true)}
                      className="h-11 shrink-0 sm:h-10"
                      title="Criar novo setor"
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label>Papel</Label>
                <Select
                  value={formData.role}
                  onValueChange={(value: any) => setFormData({ ...formData, role: value })}
                >
                  <SelectTrigger className="h-11 sm:h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="user">Usuário</SelectItem>
                    <SelectItem value="admin">Administrador</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Grupo de acesso</Label>
              <SearchCombobox<string>
                options={opcoesGrupo}
                value={formData.groupId === undefined ? SEM_GRUPO : String(formData.groupId)}
                onChange={(v) =>
                  setFormData({ ...formData, groupId: v === SEM_GRUPO ? undefined : Number(v) })
                }
                placeholder="Grupo padrão"
                searchPlaceholder="Buscar grupo…"
                emptyLabel="Nenhum grupo com esse nome."
                icon={<Shield size={14} className="shrink-0 text-muted-foreground" />}
              />
              {/*
                Dizer o que acontece quando não se escolhe nada. Sem isto, "Sem grupo" e "cai no
                padrão" são a mesma tela em branco, com resultados bem diferentes.
              */}
              {formData.groupId === undefined && (
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  {grupoPadrao ? (
                    <>
                      <Star size={12} className="mt-0.5 shrink-0 fill-current text-amber-500" />
                      <span>
                        Sem escolher, a conta entra em <strong>{grupoPadrao.name}</strong>, o grupo
                        padrão do portal.
                      </span>
                    </>
                  ) : (
                    <span>
                      Nenhum grupo é padrão hoje: a conta entra sem acesso a módulo nenhum, e alguém
                      precisa conceder depois.
                    </span>
                  )}
                </p>
              )}
              {formData.role === 'admin' && (
                <p className="text-xs text-violet-600 dark:text-violet-400">
                  Administrador enxerga tudo, independentemente do grupo.
                </p>
              )}
            </div>
          </div>

          <Separator />

          <div className="flex shrink-0 flex-col-reverse gap-2 px-4 py-4 sm:flex-row sm:justify-end sm:px-6">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={createUserMutation.isPending || !!problemaSenha}>
              {createUserMutation.isPending ? 'Criando…' : 'Criar usuário'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
