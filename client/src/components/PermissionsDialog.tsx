import { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogCorpo,
  DialogDescription,
  DialogHeader,
  DialogRodape,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { trpc } from '@/lib/trpc';
import { toast } from 'sonner';
import UserAvatar from '@/components/UserAvatar';
import EditorDeAcessos from '@/components/permissoes/EditorDeAcessos';
import { Lock, Shield } from 'lucide-react';
import { contar, plural } from '@/lib/plural';
import {
  contarAcoes,
  contarModulos,
  normalizarAcessos,
  type AcessosPorModulo,
} from '@shared/gruposPermissao';
import { permissoesEfetivas, subtrairPermissoes } from '@shared/permissoesEfetivas';
import { parsePermissions } from '@shared/permissions';

/**
 * Acessos de UM usuário.
 *
 * A árvore de checkbox é a mesma do formulário de grupo (`EditorDeAcessos`) — eram duas
 * implementações paralelas que tinham divergido, e quem administra o portal passa pelas duas.
 *
 * Atenção: **o que se edita aqui é o EXTRA sobre o grupo.** Desde set/2026 a permissão efetiva é
 * `grupo união individual`, resolvida a cada requisição: o grupo é referência viva, e editá-lo vale
 * na hora para todo mundo que está nele. Por isso o que vem do grupo aparece marcado e **travado**,
 * com cadeado — desmarcar ali seria um gesto sem efeito, porque a união devolveria. Para tirar
 * acesso que vem do grupo, edita-se o grupo ou move-se a pessoa.
 *
 * Nota: antes disto, atribuir um grupo COPIAVA as permissões para a linha do usuário, e reeditar o
 * grupo reescrevia tudo por cima — o acesso concedido a dedo aqui era apagado sem aviso.
 */

interface PermissionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: number;
  userName: string;
  currentPermissions: unknown;
  userAvatarUrl?: string | null;
  /** Grupo do usuário: o piso do que ele pode, e o que não se edita nesta tela. */
  grupo?: { id: number; name: string; permissions: unknown } | null;
}

export function PermissionsDialog({
  open,
  onOpenChange,
  userId,
  userName,
  currentPermissions,
  userAvatarUrl,
  grupo,
}: PermissionsDialogProps) {
  /* O estado é a permissão EFETIVA — é o que responde "o que esta pessoa pode". O que vai para o
     banco é só o excedente, e a subtração acontece no servidor. */
  const [acessos, setAcessos] = useState<AcessosPorModulo>(() =>
    normalizarAcessos(permissoesEfetivas(currentPermissions, grupo?.permissions)),
  );
  const utils = trpc.useUtils();

  useEffect(() => {
    if (open) {
      setAcessos(normalizarAcessos(permissoesEfetivas(currentPermissions, grupo?.permissions)));
    }
  }, [open, currentPermissions, grupo?.permissions]);

  const doGrupo = useMemo(
    () => (grupo ? normalizarAcessos(grupo.permissions) : undefined),
    [grupo],
  );

  const modulos = contarModulos(acessos);
  const acoes = contarAcoes(acessos);
  /* Quanto do que está em tela é extra — o que de fato será gravado nesta pessoa. */
  const extras = useMemo(
    () => contarAcoes(subtrairPermissoes(parsePermissions(acessos), parsePermissions(grupo?.permissions))),
    [acessos, grupo?.permissions],
  );

  const updatePermissionsMutation = trpc.users.updatePermissions.useMutation({
    onSuccess: () => {
      toast.success('Acessos atualizados');
      utils.userManagement.listAll.invalidate();
      utils.auth.me.invalidate();
      onOpenChange(false);
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        padded={false}
        className="flex flex-col gap-0 overflow-hidden sm:max-w-2xl"
      >
        {/* As faixas fixas (cabeçalho, aviso, rodapé) levam `shrink-0`: o `index.css` tem
            `.flex { min-height: 0 }` global, então qualquer faixa `flex` ENCOLHE abaixo do próprio
            texto quando a lista é longa — o aviso do cadeado vazava por cima da busca. */}
        <div className="shrink-0 border-b border-border px-4 pb-4 pr-10 pt-5 sm:px-6 sm:pr-12">
          <DialogHeader className="text-left">
            <DialogTitle className="text-lg">Acessos de {userName.split(' ')[0]}</DialogTitle>
            <DialogDescription className="mt-0.5 text-xs sm:text-sm">
              O que esta pessoa pode fazer em cada módulo do portal.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-3 flex items-center gap-3">
            <UserAvatar
              name={userName}
              avatarUrl={userAvatarUrl}
              className="h-10 w-10 shrink-0"
              fallbackClassName="text-sm"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{userName}</p>
              <p className="truncate text-xs text-muted-foreground">
                {grupo ? `Grupo ${grupo.name}` : 'Sem grupo — tudo aqui é acesso individual'}
              </p>
            </div>
          </div>
        </div>

        {/*
          Explica o cadeado ANTES de a pessoa esbarrar nele. Sem esta linha, um checkbox marcado e
          desabilitado parece defeito da tela, não regra do sistema.
        */}
        {grupo && (
          <div className="flex shrink-0 items-start gap-2 border-b border-border bg-muted/40 px-4 py-2.5 text-xs leading-relaxed text-muted-foreground sm:px-6">
            <Lock size={13} className="mt-0.5 shrink-0" />
            <p>
              O que vem do grupo <strong className="font-semibold text-foreground">{grupo.name}</strong>{' '}
              está travado e vale para todos que estão nele — mudanças ali são feitas no grupo. Aqui
              você concede o que esta pessoa tem <strong className="font-semibold text-foreground">além</strong> do grupo.
            </p>
          </div>
        )}

        <DialogCorpo className="py-3">
          <EditorDeAcessos
            valor={acessos}
            aoMudar={setAcessos}
            prefixoId="usuario"
            base={doGrupo}
            rotuloDaBase={grupo?.name}
          />
        </DialogCorpo>

        <DialogRodape className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Shield size={13} className="shrink-0" />
            {modulos === 0 ? (
              <span>Nenhum módulo — o portal abre vazio.</span>
            ) : (
              <span>
                {contar(modulos, 'módulo', 'módulos')} ·{' '}
                {contar(acoes, 'ação', 'ações')} {plural(acoes, 'liberada', 'liberadas')}
                {grupo && (extras > 0
                  ? ` · ${contar(extras, 'extra', 'extras')} além do grupo`
                  : ' · nada além do grupo')}
              </span>
            )}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => updatePermissionsMutation.mutate({ userId, permissions: acessos })}
              disabled={updatePermissionsMutation.isPending}
            >
              {updatePermissionsMutation.isPending ? 'Salvando…' : 'Salvar acessos'}
            </Button>
          </div>
        </DialogRodape>
      </DialogContent>
    </Dialog>
  );
}
