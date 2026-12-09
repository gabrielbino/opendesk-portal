import { useState } from "react";
import { trpc } from "@/lib/trpc";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import SearchCombobox from "@/components/SearchCombobox";
import UserAvatar from "@/components/UserAvatar";
import { toast } from "sonner";
import { AlertTriangle, Building2, Check, Plus, X } from "lucide-react";

/**
 * Edição de usuário pelo admin: nome, e-mail e setor.
 *
 * Atenção: NÃO existe mais "definir a senha de outra pessoa" aqui (set/2026). A aba de senha saiu
 * junto com o endpoint `userManagement.resetPassword`, e a razão é o que ela permitia: um admin que
 * escolhe a senha de alguém passa a poder ENTRAR COMO essa pessoa, e nada no sistema distingue os
 * dois depois disso. Com a recuperação por e-mail no ar, o caminho para quem perdeu o acesso é o
 * link de redefinição, que só a dona da caixa consegue usar.
 *
 * Atenção: **um único Salvar.** O setor era gravado NO INSTANTE em que se escolhia no `Select`, com
 * toast próprio, enquanto nome e e-mail esperavam o botão — dois modelos de gravação no mesmo
 * formulário. Quem trocava o setor e clicava em Cancelar saía achando que tinha desfeito; quem
 * trocava o nome e fechava a modal perdia a edição sem aviso. Agora tudo sai no Salvar, e o botão
 * fica desabilitado enquanto nada mudou.
 *
 * O setor virou `SearchCombobox` (busca) porque a lista é do tamanho da empresa — com 20 setores o
 * `Select` abria uma coluna que atravessava a tela inteira, por cima da própria modal.
 */

interface EditUserModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: {
    id: number;
    name: string;
    email: string;
    avatarUrl?: string | null;
    departmentId?: number | null;
  };
  onSuccess?: () => void;
}

/** "Sem setor" viaja como sentinela de texto: `null` não é valor selecionável num combobox. */
const SEM_SETOR = "none";

export function EditUserModal({ isOpen, onClose, user, onSuccess }: EditUserModalProps) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [departmentId, setDepartmentId] = useState<number | null>(user.departmentId ?? null);
  const [isLoading, setIsLoading] = useState(false);
  const [showNewDepartment, setShowNewDepartment] = useState(false);
  const [newDepartmentName, setNewDepartmentName] = useState("");

  const utils = trpc.useUtils();
  const { data: departments, isLoading: carregandoSetores } = trpc.departments.list.useQuery();
  const updateUserMutation = trpc.userManagement.updateUser.useMutation();
  const assignDepartmentMutation = trpc.departments.assignToUser.useMutation();
  const createDepartmentMutation = trpc.departments.create.useMutation({
    onSuccess: (newDept) => {
      toast.success("Setor criado");
      utils.departments.list.invalidate();
      /* Só seleciona o setor novo no formulário; a gravação continua sendo do Salvar. */
      if (newDept) setDepartmentId(newDept.id);
      setShowNewDepartment(false);
      setNewDepartmentName("");
    },
    onError: (error: any) => toast.error(error.message || "Erro ao criar setor"),
  });

  const nomeMudou = name.trim() !== user.name;
  const emailMudou = email.trim().toLowerCase() !== user.email.toLowerCase();
  const setorMudou = (departmentId ?? null) !== (user.departmentId ?? null);
  const algoMudou = nomeMudou || emailMudou || setorMudou;

  const opcoesSetor = [
    { value: SEM_SETOR, label: "Sem setor" },
    ...(departments ?? []).map((d) => ({ value: String(d.id), label: d.name })),
  ];

  const handleSave = async () => {
    if (!name.trim() || !email.trim()) {
      toast.error("Nome e e-mail são obrigatórios");
      return;
    }

    setIsLoading(true);
    try {
      if (nomeMudou || emailMudou) {
        await updateUserMutation.mutateAsync({
          userId: user.id,
          name: nomeMudou ? name.trim() : undefined,
          email: emailMudou ? email.trim() : undefined,
        });
      }
      if (setorMudou) {
        await assignDepartmentMutation.mutateAsync({ userId: user.id, departmentId });
      }
      toast.success("Usuário atualizado");
      onSuccess?.();
      onClose();
    } catch (error: any) {
      toast.error(error.message || "Erro ao atualizar usuário");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent padded={false} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-md">
        <div className="px-4 pb-4 pr-10 pt-5 sm:px-6 sm:pr-12">
          <DialogHeader>
            <DialogTitle className="text-lg">Editar usuário</DialogTitle>
          </DialogHeader>
          <div className="mt-3 flex items-center gap-3">
            <UserAvatar
              name={user.name}
              avatarUrl={user.avatarUrl}
              className="h-10 w-10 shrink-0"
              fallbackClassName="text-sm"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{user.name}</p>
              <p className="truncate text-xs text-muted-foreground">{user.email}</p>
            </div>
          </div>
        </div>

        <Separator />

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          <div className="space-y-2">
            <Label htmlFor="edit-user-name">Nome</Label>
            <Input
              id="edit-user-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome do usuário"
              className="h-11 sm:h-10"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-user-email">E-mail</Label>
            <Input
              id="edit-user-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="email@empresa-demo.com.br"
              className="h-11 sm:h-10"
            />
            {/*
              O e-mail não é um rótulo: é com ele que a pessoa entra e é para ele que vai o link de
              recuperação de senha. Trocar por um endereço errado tira o acesso dela sem que nada
              pareça ter dado errado — por isso o aviso aparece no momento da edição.
            */}
            {emailMudou && (
              <p className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                <span>
                  É com este endereço que {user.name.split(" ")[0]} faz login e recebe o link de
                  recuperação de senha.
                </span>
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-user-department">Setor</Label>
            {showNewDepartment ? (
              <div className="flex gap-2">
                <Input
                  autoFocus
                  value={newDepartmentName}
                  onChange={(e) => setNewDepartmentName(e.target.value)}
                  placeholder="Nome do setor"
                  className="h-11 sm:h-10"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (newDepartmentName.trim()) {
                        createDepartmentMutation.mutate({ name: newDepartmentName.trim() });
                      }
                    }
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setShowNewDepartment(false);
                      setNewDepartmentName("");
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
                    setNewDepartmentName("");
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
                  value={departmentId === null ? SEM_SETOR : String(departmentId)}
                  onChange={(v) => setDepartmentId(v === SEM_SETOR ? null : Number(v))}
                  placeholder="Selecione um setor"
                  searchPlaceholder="Buscar setor…"
                  emptyLabel="Nenhum setor com esse nome."
                  loading={carregandoSetores}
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
        </div>

        <Separator />

        <div className="flex shrink-0 flex-col-reverse gap-2 px-4 py-4 sm:flex-row sm:justify-end sm:px-6">
          <Button variant="outline" onClick={onClose} disabled={isLoading}>
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={isLoading || !algoMudou}>
            {isLoading ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
