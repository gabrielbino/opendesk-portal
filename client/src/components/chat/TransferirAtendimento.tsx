import { ArrowRightLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { contar } from "@/lib/plural";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatarById } from "@/components/UserAvatar";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { INTERVALO_PAINEL_RESUMO } from "@/components/chat/intervalos";
import { podeReceberTransferencia } from "@shared/chatOperadores";

/**
 * **Passar o atendimento para outro atendente.**
 *
 * Vai **direto para quem foi escolhido** — não volta para a fila: devolver à fila faria o
 * solicitante perder a vez e recomeçar a espera por alguém que talvez não soubesse mais do assunto
 * que o primeiro. E o **histórico acompanha**: o novo atendente entra lendo o que já foi dito, em
 * vez de o solicitante ter de contar o problema de novo.
 *
 * ⚠️ Só aparecem os que podem receber AGORA: ativos, presentes no portal, disponíveis e com vaga
 * (`podeReceberTransferencia`, a MESMA regra com que o servidor recusa). Oferecer quem fechou o
 * navegador seria transferir para o vazio — e agora sem ninguém responsável pela conversa.
 */

export interface TransferirAtendimentoProps {
  aberto: boolean;
  onFechar: () => void;
  queueId: number;
  /** Nome de quem está sendo atendido — é o que dá contexto à confirmação. */
  userName: string;
  /** Depois de transferir, o atendimento não é mais meu: o painel de conversa fecha. */
  onTransferido: () => void;
}

export default function TransferirAtendimento({
  aberto,
  onFechar,
  queueId,
  userName,
  onTransferido,
}: TransferirAtendimentoProps) {
  const { user } = useAuth();
  const confirmacao = useConfirmacao();
  const utils = trpc.useUtils();

  const { data: operadores, isLoading } = trpc.operatorAvailability.getAllOperators.useQuery(
    undefined,
    { enabled: aberto, refetchInterval: INTERVALO_PAINEL_RESUMO },
  );

  const candidatos = (operadores ?? []).filter((op) =>
    podeReceberTransferencia(op, user?.id ?? 0),
  );

  const transferir = trpc.chatQueue.transferirAtendimento.useMutation({
    onSuccess: () => {
      toast.success("Atendimento transferido.");
      utils.chatQueue.invalidate();
      utils.operatorAvailability.invalidate();
      utils.chat.invalidate();
      onFechar();
      onTransferido();
    },
    onError: (e) => toast.error(e.message),
  });

  function pedirConfirmacao(paraOperadorId: number, paraNome: string) {
    confirmacao.confirmar({
      title: `Transferir para ${paraNome}?`,
      description:
        `O atendimento de ${userName} passa para ${paraNome}, que entra na conversa e lê todo o ` +
        `histórico. Você sai do atendimento — a conversa continua no seu histórico.`,
      confirmLabel: "Transferir",
      onConfirm: () => transferir.mutateAsync({ queueId, paraOperadorId }),
    });
  }

  return (
    <>
      <Dialog open={aberto} onOpenChange={(v) => !v && onFechar()}>
        <DialogContent
          padded={false}
          className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
        >
          <DialogHeader className="shrink-0 border-b px-4 py-3 pr-10 sm:px-6 sm:pr-12">
            <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
              <ArrowRightLeft className="h-5 w-5 shrink-0" />
              Transferir atendimento
            </DialogTitle>
            <DialogDescription className="text-left">
              {userName} continua na mesma conversa, com todo o histórico.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
            {isLoading ? (
              <div className="space-y-2">
                {[...Array(3)].map((_, i) => (
                  <Skeleton key={i} className="h-14 w-full" />
                ))}
              </div>
            ) : candidatos.length === 0 ? (
              /* Diz POR QUE a lista está vazia: sem isso, "ninguém aqui" parece defeito da tela. */
              <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                <p>Ninguém disponível para receber agora.</p>
                <p className="mt-1 text-xs">
                  Só entram nesta lista atendentes com o portal aberto, marcados como disponíveis e
                  com vaga livre.
                </p>
              </div>
            ) : (
              <ul className="space-y-1">
                {candidatos.map((op) => (
                  <li key={op.id}>
                    <button
                      type="button"
                      disabled={transferir.isPending}
                      onClick={() => pedirConfirmacao(op.operatorId, op.operatorName)}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                    >
                      <UserAvatarById
                        userId={op.operatorId}
                        name={op.operatorName}
                        className="h-9 w-9 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{op.operatorName}</p>
                        <p className="text-xs text-muted-foreground">
                          {contar(
                            op.maxConcurrentChats - op.currentActiveChats,
                            "vaga livre",
                            "vagas livres",
                          )}
                        </p>
                      </div>
                      {transferir.isPending ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                      ) : (
                        <ArrowRightLeft
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {confirmacao.dialogo}
    </>
  );
}
