import { useState } from 'react';
import { Star, CheckCircle, Info, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { trpc } from '@/lib/trpc';
import { toast } from 'sonner';

interface TicketEvaluationModalProps {
  ticketId: number;
  ticketTitle: string;
  onClose: () => void;
  onSuccess: () => void;
}

export default function TicketEvaluationModal({
  ticketId,
  ticketTitle,
  onClose,
  onSuccess,
}: TicketEvaluationModalProps) {
  const [rating, setRating] = useState(0);
  const [hoveredRating, setHoveredRating] = useState(0);
  const [observation, setObservation] = useState('');

  const evaluateMutation = trpc.ticketEvaluations.create.useMutation({
    onSuccess: () => {
      toast.success('Chamado concluído e avaliação registrada! Obrigado pelo feedback.');
      onSuccess();
    },
    onError: (error) => {
      toast.error('Erro ao registrar avaliação: ' + error.message);
    },
  });

  const handleSubmit = () => {
    if (rating === 0) {
      toast.error('Por favor, selecione uma nota de 1 a 5 estrelas.');
      return;
    }
    evaluateMutation.mutate({ ticketId, rating, observation: observation.trim() || undefined });
  };

  const ratingLabels: Record<number, string> = {
    1: 'Muito insatisfeito',
    2: 'Insatisfeito',
    3: 'Regular',
    4: 'Satisfeito',
    5: 'Muito satisfeito',
  };

  const activeRating = hoveredRating || rating;

  /*
    Base `ui/dialog` do projeto (set/2026). Antes: overlay `fixed inset-0` a mao em `z-[200]`
    (acima de TUDO, inclusive das modais do projeto em z-50), fundo `bg-[#0f172a]` fixo — que
    ignora o tema claro — e um X proprio. Ver CLAUDE.md › Modais.
  */
  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-950">
              <CheckCircle size={20} className="text-emerald-700 dark:text-emerald-300" />
            </div>
            <div className="min-w-0">
              <DialogTitle>Avaliar Atendimento</DialogTitle>
              <DialogDescription>Sua avaliação é sigilosa</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-6">
            {/* Ticket info */}
            <div className="bg-card rounded-xl p-4 border border-white/5">
              <p className="text-xs text-muted-foreground mb-1">Chamado</p>
              <p className="text-sm text-foreground font-medium line-clamp-2">{ticketTitle}</p>
            </div>

            {/* Rating stars */}
            <div>
              <label className="text-sm font-semibold text-muted-foreground mb-4 block">
                Como você avalia o atendimento recebido?
              </label>
              <div className="flex items-center justify-center gap-3 mb-3">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    onClick={() => setRating(star)}
                    onMouseEnter={() => setHoveredRating(star)}
                    onMouseLeave={() => setHoveredRating(0)}
                    className="transition-transform hover:scale-110 focus:outline-none"
                  >
                    <Star
                      size={36}
                      className={`transition-colors ${
                        star <= activeRating
                          ? 'fill-amber-400 text-amber-500'
                          : 'fill-transparent text-slate-600'
                      }`}
                    />
                  </button>
                ))}
              </div>
              {activeRating > 0 && (
                <p className="text-center text-sm font-medium text-amber-600">
                  {ratingLabels[activeRating]}
                </p>
              )}
              {activeRating === 0 && (
                <p className="text-center text-sm text-muted-foreground">Clique em uma estrela para avaliar</p>
              )}
            </div>

            {/* Observation */}
            <div>
              <label className="text-sm font-semibold text-muted-foreground mb-2 block">
                Observação <span className="text-muted-foreground font-normal">(opcional)</span>
              </label>
              <textarea
                value={observation}
                onChange={(e) => setObservation(e.target.value)}
                placeholder="Descreva sua experiência com o atendimento..."
                rows={3}
                className="w-full resize-none rounded-lg border border-input bg-background p-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                maxLength={500}
              />
              <p className="text-xs text-muted-foreground text-right mt-1">{observation.length}/500</p>
            </div>

            {/* Sigilo notice */}
            <Alert>
              <Info className="h-4 w-4" />
              <AlertDescription className="text-xs">
                Sua avaliação é <strong>sigilosa</strong>. O administrador visualiza apenas o setor,
                nota e observação — sem identificação pessoal.
              </AlertDescription>
            </Alert>
          </div>

        <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={rating === 0 || evaluateMutation.isPending}
            className="gap-2"
          >
            {evaluateMutation.isPending ? (
              <>
                <Loader2 size={16} className="animate-spin" /> Enviando…
              </>
            ) : (
              <>
                <CheckCircle size={16} /> Concluir e Enviar
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
