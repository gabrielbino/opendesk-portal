import { useState } from 'react';
import { Star, Send, MessageSquare } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { trpc } from '@/lib/trpc';
import { contar } from '@/lib/plural';
import { toast } from 'sonner';

interface RatingModalProps {
  isOpen: boolean;
  onClose: () => void;
  conversationId: number;
  operatorId: number;
  operatorName: string;
  onRatingSubmitted?: () => void;
}

export default function RatingModal({
  isOpen,
  onClose,
  conversationId,
  operatorId,
  operatorName,
  onRatingSubmitted,
}: RatingModalProps) {
  const [rating, setRating] = useState(0);
  const [hoveredRating, setHoveredRating] = useState(0);
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submitRatingMutation = trpc.chatRatings.submit.useMutation();

  const handleSubmit = async () => {
    if (rating === 0) {
      toast.error('Por favor, selecione uma avaliação');
      return;
    }

    setIsSubmitting(true);
    try {
      await submitRatingMutation.mutateAsync({
        conversationId,
        operatorId,
        operatorName,
        rating,
        comment: comment.trim() || undefined,
      });
      toast.success('Obrigado pela sua avaliação!');
      onRatingSubmitted?.();
      onClose();
    } catch (error) {
      toast.error('Erro ao enviar avaliação. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSkip = () => {
    onClose();
  };

  if (!isOpen) return null;

  const ratingLabels = [
    '',
    'Muito Ruim',
    'Ruim',
    'Regular',
    'Bom',
    'Excelente',
  ];

  /*
    Base `ui/dialog` do projeto (set/2026): era um overlay `fixed inset-0` à mão, com faixa em
    gradiente e um X PRÓPRIO — o `DialogContent` já renderiza o X, então havia risco dos "dois X"
    que o CLAUDE.md descreve. Cabeçalho padronizado no `DialogHeader`.
  */
  return (
    <Dialog open onOpenChange={(aberto) => !aberto && handleSkip()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-blue-600" />
            Avalie o Atendimento
          </DialogTitle>
          <DialogDescription>
            Atendido por <span className="font-medium text-foreground">{operatorName}</span>
          </DialogDescription>
        </DialogHeader>

        <div>
          {/* Stars */}
          <div className="text-center mb-6">
            <p className="text-sm text-muted-foreground mb-3">
              Como foi seu atendimento?
            </p>
            <div className="flex justify-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  onMouseEnter={() => setHoveredRating(star)}
                  onMouseLeave={() => setHoveredRating(0)}
                  /* Botão só de ícone precisa de nome acessível — sem isto o leitor de tela
                     anuncia cinco "botão" iguais e não há como avaliar sem enxergar. */
                  aria-label={`${contar(star, 'estrela', 'estrelas')} — ${ratingLabels[star]}`}
                  title={ratingLabels[star]}
                  className="p-1 transition-transform hover:scale-110 focus:outline-none"
                >
                  <Star
                    className={`w-10 h-10 transition-colors ${
                      star <= (hoveredRating || rating)
                        ? 'fill-yellow-400 text-amber-700'
                        : 'text-muted-foreground'
                    }`}
                  />
                </button>
              ))}
            </div>
            {/*
              ⚠️ O rótulo ("Regular", "Bom") fica SEMPRE no fluxo, com altura reservada — antes ele
              só existia depois de escolher a nota, e nascer empurrava tudo para baixo. Como a modal
              é centrada na tela (`translate-y-[-50%]`), crescer 20px a deslocava 10px para cima: ela
              **pulava a cada estrela que o cursor tocava**, e as estrelas fugiam de debaixo do
              ponteiro no meio do clique. `h-5` = a altura de uma linha de `text-sm`, então vazio ele
              é invisível e o espaço já está pago.
              `aria-live`: o rótulo muda sem clique (no hover), e mudança silenciosa não chega a quem
              usa leitor de tela.
            */}
            <p
              className="mt-2 h-5 text-sm font-medium text-foreground"
              aria-live="polite"
            >
              {ratingLabels[hoveredRating || rating]}
            </p>
          </div>

          {/* Comment */}
          <div className="mb-6">
            <label className="text-sm text-muted-foreground mb-2 block">
              Deixe um comentário (opcional)
            </label>
            <Textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Conte-nos mais sobre sua experiência..."
              className="resize-none h-24"
              maxLength={500}
            />
            <p className="text-xs text-muted-foreground mt-1 text-right">
              {comment.length}/500
            </p>
          </div>

          {/* Actions */}
          <div className="flex gap-3">
            <Button
              variant="outline"
              onClick={handleSkip}
              className="flex-1"
              disabled={isSubmitting}
            >
              Pular
            </Button>
            <Button
              onClick={handleSubmit}
              className="flex-1"
              disabled={isSubmitting || rating === 0}
            >
              {isSubmitting ? (
                <span className="flex items-center gap-2">
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Enviando...
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <Send className="w-4 h-4" />
                  Enviar Avaliação
                </span>
              )}
            </Button>
          </div>
        </div>

        <p className="border-t border-border pt-3 text-center text-xs text-muted-foreground">
          Sua avaliação nos ajuda a melhorar nosso atendimento
        </p>
      </DialogContent>
    </Dialog>
  );
}
