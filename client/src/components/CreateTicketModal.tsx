import { useState } from 'react';
import { trpc } from '@/lib/trpc';
import { useAuth } from '@/_core/hooks/useAuth';
import { X, AlertCircle, Loader2, Lock, Paperclip, FileIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CATEGORIAS_CHAMADO, PRIORIDADES_CHAMADO } from '@shared/suporteIndicadores';
import { ACTIONS, hasPermission, MODULES } from '@shared/permissions';
import { imagensDoEventoDeColagem } from '@/hooks/useImagensColadas';

/** Radix nao aceita `value=""` num SelectItem — sentinela para "nenhum". */
const NAO_ATRIBUIR = '__nenhum__';

/** Erro de campo no padrao do projeto: icone + `text-destructive`, nunca vermelho cru. */
function ErroCampo({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-1 text-xs text-destructive">
      <AlertCircle size={12} /> {children}
    </p>
  );
}

interface CreateTicketModalProps {
  onClose: () => void;
  onSuccess: () => void;
}

export default function CreateTicketModal({ onClose, onSuccess }: CreateTicketModalProps) {
  const { user } = useAuth();
  /*
    Atribuir na abertura é gesto de TRIAGEM, não de quem pede — por isso a permissão é a de
    **editar** chamado, não a de criar. Antes o campo era `role === 'admin'`, e o time de suporte
    que não é admin do portal abria o chamado e só depois tinha de entrar nele para atribuir.
    Admin continua passando: `hasPermission` devolve tudo para ele.
  */
  const podeAtribuir = hasPermission(user, MODULES.SUPORTE, ACTIONS.UPDATE);
  const [errors, setErrors] = useState<Record<string, string>>({}); 
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    category: 'Técnico' as const,
    priority: 'Média' as const,
    assignedToId: undefined as number | undefined,
  });
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = useState(false);

  /**
   * Extensões aceitas no anexo do chamado.
   *
   * GIF e WebP entraram junto com a colagem de imagem (set/2026): são dois dos quatro formatos que
   * `shared/suporteAnexos.ts` declara como imagem do portal, e sem eles um print colado de um
   * navegador que entrega WebP seria aceito pela colagem e recusado aqui.
   */
  const EXTENSOES_ACEITAS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf', 'xls', 'xlsx'];

  /** Ponto ÚNICO de entrada de arquivo: seletor e colagem passam pela mesma validação. */
  const adicionarArquivos = (arquivos: File[]) => {
    const validos = arquivos.filter((f) =>
      EXTENSOES_ACEITAS.includes(f.name.split('.').pop()?.toLowerCase() ?? ''),
    );
    if (validos.length !== arquivos.length) {
      toast.error('Alguns arquivos foram ignorados. Apenas PNG, JPEG, GIF, WebP, PDF, XLS e XLSX são permitidos.');
    }
    if (validos.length > 0) setSelectedFiles((prev) => [...prev, ...validos]);
  };

  /*
    Setor = o do CADASTRO de quem abre (nov/2026), só leitura. Era um seletor obrigatório, e na
    operação ele era lido como "para onde vai o chamado" — quase tudo saía marcado "TI", e o "Por
    setor" dos indicadores contava o destino em vez de quem pede. O servidor nem recebe mais o
    campo: grava o setor do cadastro (`tickets.create`).
  */
  const { data: departments = [] } = trpc.departments.list.useQuery();
  const meuSetor = user?.departmentId
    ? (departments.find((d) => d.id === user.departmentId)?.name ?? null)
    : null;
  /* `users.list` = seletor padrão do portal: só usuários ATIVOS (aprovados e habilitados).
     Antes vinha de `userManagement.listAll`, que é a lista da TELA DE USUÁRIOS — trazia desligado
     junto e, por ser admin-only, ainda dava FORBIDDEN para quem não é admin abrir a modal. */
  const { data: activeUsers = [] } = trpc.users.list.useQuery();

  const createTicketMutation = trpc.tickets.create.useMutation({
    onSuccess: () => {
      onSuccess();
    },
    onError: (error) => {
      toast.error('Erro ao criar chamado: ' + error.message);
    },
  });

  const validateForm = () => {
    const newErrors: Record<string, string> = {};

    if (!formData.title.trim()) {
      newErrors.title = 'Título é obrigatório';
    }
    if (!formData.description.trim()) {
      newErrors.description = 'Descrição é obrigatória';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const uploadAttachmentMutation = trpc.attachments.create.useMutation();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    try {
      // Create ticket first
      const ticket = await createTicketMutation.mutateAsync({
        title: formData.title,
        description: formData.description,
        category: formData.category,
        priority: formData.priority,
        assignedToId: formData.assignedToId,
      });

      // Upload attachments if any
      if (selectedFiles.length > 0 && ticket) {
        setUploadProgress(true);
        
        for (const file of selectedFiles) {
          try {
            // Convert file to base64
            const reader = new FileReader();
            const fileData = await new Promise<string>((resolve, reject) => {
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = reject;
              reader.readAsDataURL(file);
            });

            // Upload to S3 via tRPC
            const response = await fetch('/api/upload-attachment', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                fileName: file.name,
                fileData: fileData.split(',')[1], // Remove data:mime;base64, prefix
                mimeType: file.type,
                ticketId: ticket.id,
              }),
            });

            if (!response.ok) {
              throw new Error('Falha no upload');
            }

            const { fileKey } = await response.json();

            // Save attachment metadata
            await uploadAttachmentMutation.mutateAsync({
              ticketId: ticket.id,
              fileName: file.name,
              fileKey,
              mimeType: file.type,
              fileSize: file.size,
            });
          } catch (error) {
            console.error('Erro ao fazer upload do arquivo:', file.name, error);
            toast.error(`Erro ao fazer upload de ${file.name}`);
          }
        }

        setUploadProgress(false);
      }

      onSuccess();
    } catch (error: any) {
      toast.error('Erro ao criar chamado: ' + error.message);
    }
  };

  const isLoading = createTicketMutation.isPending;

  /*
    Base `ui/dialog` do projeto (set/2026): antes era um overlay `fixed inset-0` à mão, com
    `max-h-[90vh]` (o `vh` ignora a barra do navegador no celular), sem Escape, sem trap de foco e
    com um X próprio. O `DialogContent` já resolve tudo isso e traz o X — ver CLAUDE.md › Modais.
  */
  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Novo Chamado</DialogTitle>
        </DialogHeader>

        {/*
          Obrigatoriedade é marcada SÓ pelo `*` no rótulo; o que não tem asterisco é opcional.
          O "(opcional)" escrito dizia a mesma coisa ocupando uma linha de texto em cada campo —
          e, pior, obrigava a ler para descobrir o que era obrigatório, porque a ausência do aviso
          não significava nada. Categoria e Prioridade ficam SEM asterisco de propósito: já nascem
          preenchidas, então não há nada que o usuário precise fazer nelas.
        */}
        <form onSubmit={handleSubmit} className="space-y-3 md:space-y-4">
          <div className="space-y-2">
            <Label htmlFor="titulo">Título do Chamado *</Label>
            <Input
              id="titulo"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder="Descreva brevemente"
              disabled={isLoading}
              aria-invalid={!!errors.title}
            />
            {errors.title && <ErroCampo>{errors.title}</ErroCampo>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="descricao">Descrição Detalhada *</Label>
            <Textarea
              id="descricao"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Forneça detalhes — Ctrl+V cola uma imagem como anexo"
              rows={4}
              disabled={isLoading}
              aria-invalid={!!errors.description}
              className="resize-none"
              /* Ctrl+V com print vira anexo do chamado. A descrição é texto puro (não é editor
                 rico), então a imagem não entra NO texto: ela entra na lista de anexos, que é
                 onde o chamado já guarda arquivo. */
              onPaste={(e) => {
                const coladas = imagensDoEventoDeColagem(e.clipboardData);
                if (coladas.length === 0) return; // colagem de texto segue normal
                e.preventDefault();
                adicionarArquivos(coladas);
              }}
            />
            {errors.description && <ErroCampo>{errors.description}</ErroCampo>}
          </div>

          {/*
            `min-w-0` em cada celula + `w-full` nos gatilhos: o `SelectTrigger` do projeto nasce
            `w-fit` com `whitespace-nowrap`, entao um rotulo longo crescia
            alem da coluna e empurrava a modal na horizontal.
          */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 md:gap-4">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="categoria">Categoria</Label>
              <Select
                value={formData.category}
                onValueChange={(v) => setFormData({ ...formData, category: v as any })}
                disabled={isLoading}
              >
                <SelectTrigger id="categoria" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIAS_CHAMADO.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="min-w-0 space-y-2">
              <Label htmlFor="prioridade">Prioridade</Label>
              <Select
                value={formData.priority}
                onValueChange={(v) => setFormData({ ...formData, priority: v as any })}
                disabled={isLoading}
              >
                <SelectTrigger id="prioridade" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORIDADES_CHAMADO.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Só leitura: sem asterisco (não há o que preencher) e com cadeado, que diz por que
                não abre. Sem setor no cadastro o chamado ainda abre — o aviso diz quem resolve. */}
            <div className="min-w-0 space-y-2">
              <Label id="setor-rotulo">Setor</Label>
              <div
                aria-labelledby="setor-rotulo"
                title="O setor do chamado é o do seu cadastro"
                className="flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-input bg-muted/40 px-3 text-sm"
              >
                <Lock size={14} className="shrink-0 text-muted-foreground" />
                {meuSetor ? (
                  <span className="truncate text-foreground">{meuSetor}</span>
                ) : (
                  <span className="truncate text-muted-foreground">Sem setor no cadastro</span>
                )}
              </div>
              {!user?.departmentId && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  Peça ao administrador para cadastrar o seu setor.
                </p>
              )}
            </div>
            {podeAtribuir && (
              <div className="min-w-0 space-y-2">
                <Label htmlFor="atribuir">Atribuir para</Label>
                <Select
                  value={formData.assignedToId?.toString() || NAO_ATRIBUIR}
                  onValueChange={(v) =>
                    setFormData({
                      ...formData,
                      assignedToId: v === NAO_ATRIBUIR ? undefined : parseInt(v),
                    })
                  }
                  disabled={isLoading}
                >
                  <SelectTrigger id="atribuir" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NAO_ATRIBUIR}>Não atribuir</SelectItem>
                    {activeUsers.map((user) => (
                      <SelectItem key={user.id} value={String(user.id)}>
                        {user.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {/* File Upload Section */}
          <div className="mt-3 md:mt-4">
            <Label htmlFor="anexos" className="mb-2 flex items-center gap-1.5">
              <Paperclip size={14} />
              Anexar arquivos
            </Label>
            <div className="space-y-2">
              <input
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.xls,.xlsx"
                onChange={(e) => {
                  adicionarArquivos(Array.from(e.target.files || []));
                  e.target.value = ''; // Reset input
                }}
                id="anexos"
                className="w-full min-w-0 max-w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary-foreground hover:file:opacity-90 sm:text-sm sm:file:text-sm"
                disabled={isLoading || uploadProgress}
              />
              {selectedFiles.length > 0 && (
                <div className="space-y-1">
                  {selectedFiles.map((file, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
                        <FileIcon size={16} className="shrink-0" />
                        <span className="truncate">{file.name}</span>
                        <span className="shrink-0 text-xs tabular-nums">
                          ({(file.size / 1024).toFixed(1)} KB)
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                        disabled={isLoading || uploadProgress}
                        aria-label={`Remover ${file.name}`}
                        className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                      >
                        <X size={15} />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Cancelar a esquerda, confirmar a direita — ordem padrao do projeto. */}
          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={isLoading}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isLoading} className="gap-2">
              {isLoading && <Loader2 size={16} className="animate-spin" />}
              {isLoading ? 'Criando…' : 'Criar Chamado'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
