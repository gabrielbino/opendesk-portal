import { useState, useEffect, useRef, useCallback } from "react";
import { contar, plural } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useAvisoDeMensagem } from "@/hooks/useAvisoDeMensagem";
import { enviarImagens, useImagensColadas } from "@/hooks/useImagensColadas";
import { BotaoEscolherImagem, ImagensSelecionadas } from "@/components/ImagensAnexadas";
import ListaDeMensagens from "@/components/chat/ListaDeMensagens";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { 
  Send, 
  X, 
  MessageCircle, 
  Loader2, 
  Minimize2,
  Users,
  Clock,
  UserCheck,
  XCircle,
  CheckCircle,
} from "lucide-react";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { transicaoDaFila, type StatusFila } from "@shared/chatFila";
import {
  INTERVALO_DISPONIBILIDADE,
  INTERVALO_POSICAO_FILA,
  INTERVALO_STATUS_FILA,
} from "@/components/chat/intervalos";
import { useMensagensDaConversa } from "@/hooks/useMensagensDaConversa";
import CampoMensagem, { type CampoMensagemHandle } from "@/components/chat/CampoMensagem";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import RatingModal from "@/components/RatingModal";

interface ChatBoxWithQueueProps {
  ticketId?: number;
  onClose?: () => void;
  className?: string;
  minimized?: boolean;
  onToggleMinimize?: () => void;
}

interface Message {
  id: number;
  conversationId: number;
  senderId: number;
  senderName: string;
  senderRole: 'user' | 'operator' | 'admin' | 'system';
  content: string;
  messageType: 'text' | 'file' | 'image' | 'system';
  attachmentUrl?: string;
  attachmentName?: string;
  isEdited: boolean;
  isDeleted: boolean;
  createdAt: number;
}

type ChatState = 'idle' | 'waiting' | 'connected';

export function ChatBoxWithQueue({ 
  ticketId,
  onClose, 
  className,
  minimized = false,
  onToggleMinimize
}: ChatBoxWithQueueProps) {
  const { user } = useAuth();
  const [message, setMessage] = useState("");
  const [initialMessage, setInitialMessage] = useState("");
  const [conversationId, setConversationId] = useState<number | undefined>();
  const [chatState, setChatState] = useState<ChatState>('idle');
  const [waitStartTime, setWaitStartTime] = useState<number | null>(null);
  const [waitTime, setWaitTime] = useState(0);
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [ratingOperatorId, setRatingOperatorId] = useState<number | null>(null);
  const [ratingOperatorName, setRatingOperatorName] = useState<string>('');
  const [ratingConversationId, setRatingConversationId] = useState<number | null>(null);
  const inputRef = useRef<CampoMensagemHandle>(null);

  // Get available operators count
  const { data: availableOperators } = trpc.operatorAvailability.getAvailable.useQuery(
    undefined,
    { refetchInterval: INTERVALO_DISPONIBILIDADE, enabled: chatState === 'idle' }
  );

  // Get operator stats
  const { data: stats } = trpc.operatorAvailability.getStats.useQuery(
    undefined,
    { refetchInterval: INTERVALO_DISPONIBILIDADE, enabled: chatState !== 'connected' }
  );

  // Get my queue status (poll during waiting AND connected to detect completion)
  const { data: myQueueStatus, refetch: refetchQueueStatus } = trpc.chatQueue.getMyStatus.useQuery(
    undefined,
    {
      refetchInterval: INTERVALO_STATUS_FILA,
      enabled: chatState === 'waiting' || chatState === 'connected',
    }
  );

  // Get my position in queue
  const { data: myPosition } = trpc.chatQueue.getMyPosition.useQuery(
    undefined,
    {
      refetchInterval: INTERVALO_POSICAO_FILA,
      enabled: chatState === 'waiting',
    }
  );

  // Get messages
  /* Histórico, polling, "carregar mais" e quem digita — o mesmo hook do painel do atendente. */
  const conversa = useMensagensDaConversa(conversationId, chatState === 'connected', user?.id);
  const messages = conversa.mensagens;
  const typingUsers = conversa.digitando;
  const loadingMessages = conversa.carregando;

  // Mutations
  const sendMessageMutation = trpc.chat.sendMessage.useMutation();
  const markAsReadMutation = trpc.chat.markAsRead.useMutation();
  const enterQueueMutation = trpc.chatQueue.enterQueue.useMutation();
  const leaveQueueMutation = trpc.chatQueue.leaveQueue.useMutation();

  /**
   * Reage às TRANSIÇÕES da fila (entrou em atendimento, foi encerrado) — uma vez cada.
   *
   * 🐛 O aviso "Um operador aceitou seu atendimento!" aparecia repetido, empilhado na tela. Duas
   * causas somadas: o `onClose` estava nas dependências e, sendo uma arrow function do pai, mudava
   * de identidade a cada render dele — o efeito rodava de novo e avisava de novo; e a consulta de
   * status é um POLLING de 3s, que devolve o mesmo `status` indefinidamente.
   *
   * A correção é guardar o último status TRATADO e comparar os dois em `transicaoDaFila` (regra
   * pura, testada). O `onClose` saiu das dependências e passou a ser lido de uma ref: ele é um
   * callback, não um dado do efeito.
   *
   * 🐛 **E o ramo "encerrou" nunca executava** (set/2026): `getMyStatus` não devolvia `completed`,
   * então ao finalizar o atendimento a consulta passava a responder `null` e nada aqui disparava —
   * a janela ficava "conectada" para sempre e **a avaliação jamais abria**. A lista de status agora
   * é a mesma nas duas pontas (`STATUS_ACOMPANHADOS`); ver `shared/chatFila.ts`.
   */
  const ultimoStatusRef = useRef<StatusFila | null>(null);
  /* Quem encerrou, para o aviso não dizer "finalizado pelo operador" logo depois de EU finalizar.
     Ref, e não estado: é lido dentro do efeito da transição e não deve provocar render. */
  const euEncerreiRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  /**
   * Volta a tela ao estado inicial — usado ao encerrar e ao fechar a avaliação.
   * As mensagens não são limpas aqui: quem as guarda é `useMensagensDaConversa`, e soltar o
   * `conversationId` já as descarta (é a mesma limpeza, num lugar só).
   */
  const limparAtendimento = useCallback(() => {
    setChatState('idle');
    setConversationId(undefined);
    setWaitStartTime(null);
    setWaitTime(0);
  }, []);

  useEffect(() => {
    const status = (myQueueStatus?.status ?? null) as StatusFila | null;
    const transicao = transicaoDaFila(ultimoStatusRef.current, status);
    ultimoStatusRef.current = status;

    /* Sincronizar o estado é IDEMPOTENTE e não depende de transição: retomar um atendimento já em
       curso (recarreguei a página, reabri o painel) precisa reconectar a tela sem anunciar nada. */
    if (status === 'in_progress' && myQueueStatus?.conversationId) {
      setConversationId(myQueueStatus.conversationId);
      setChatState('connected');
    }
    if (transicao === 'iniciou') {
      /* Atendimento novo: quem encerrou o anterior não vale para este. */
      euEncerreiRef.current = false;
      toast.success("Um operador aceitou seu atendimento!");
    }

    if (transicao === 'encerrou' && myQueueStatus) {
      /* Encerrado — pelo atendente ou por mim mesmo. O texto muda porque "finalizado pelo
         operador" logo depois de EU clicar em Encerrar soa como se outra pessoa tivesse fechado. */
      toast.info(
        euEncerreiRef.current ? "Atendimento encerrado." : "Atendimento finalizado pelo operador.",
      );

      /* A conversa acabou nos dois casos: o que a avaliação decide é se ainda há uma pergunta a
         fazer antes de fechar a janela, não se o atendimento terminou. */
      setChatState('idle');
      setWaitStartTime(null);
      setWaitTime(0);

      if (myQueueStatus.assignedOperatorId && myQueueStatus.conversationId) {
        setRatingOperatorId(myQueueStatus.assignedOperatorId);
        setRatingOperatorName(myQueueStatus.assignedOperatorName || 'Operador');
        setRatingConversationId(myQueueStatus.conversationId);
        setShowRatingModal(true);
      } else {
        /* Sem operador não há quem avaliar (encerrado ainda na fila, por exemplo): limpa e fecha. */
        limparAtendimento();
        setTimeout(() => onCloseRef.current?.(), 1000);
      }
    }
  }, [myQueueStatus, limparAtendimento]);

  // Update wait time every second
  useEffect(() => {
    if (!waitStartTime || chatState !== 'waiting') return;

    const interval = setInterval(() => {
      setWaitTime(Math.floor((Date.now() - waitStartTime) / 1000));
    }, 1000);

    return () => clearInterval(interval);
  }, [waitStartTime, chatState]);

  /**
   * Encerrar o próprio atendimento.
   *
   * O `queueId` vem do STATUS do servidor, não de estado local: é o mesmo objeto que já governa as
   * transições da fila, então não há como encerrar um atendimento que não é o meu. O servidor
   * confere o dono de novo — aqui é conveniência, lá é a guarda.
   */
  const meuQueueId = myQueueStatus?.id ?? null;
  const completeChatMutation = trpc.chatQueue.completeChat.useMutation({
    /* Puxa o status na hora em vez de esperar o polling de 3s. O encerramento tem UM caminho só —
       a transição da fila —, valha ele para o meu clique ou para o do atendente; dois caminhos
       resetando a tela por conta própria é como se chega a dois comportamentos diferentes para o
       mesmo fim. */
    onSuccess: () => {
      euEncerreiRef.current = true;
      void refetchQueueStatus();
    },
    onError: (e) => toast.error("Erro ao encerrar: " + e.message),
  });

  const confirmacao = useConfirmacao();
  const pedirEncerramento = () => {
    if (meuQueueId == null) return;
    confirmacao.confirmar({
      title: "Encerrar este atendimento?",
      description:
        "A conversa é finalizada para os dois lados e você poderá avaliar o atendimento. Para falar de novo, é preciso entrar na fila outra vez.",
      confirmLabel: "Encerrar",
      onConfirm: () => completeChatMutation.mutateAsync({ queueId: meuQueueId }),
    });
  };

  /* Até 3 imagens por envio: a janela do chat é pequena e uma pilha maior esconde a conversa. */
  const imagens = useImagensColadas(3);
  const [enviandoImagens, setEnviandoImagens] = useState(false);
  /* Ocupado durante o upload TAMBÉM: sem isso o botão segue ativo enquanto a imagem sobe e um
     duplo clique posta a conversa duas vezes. */
  const ocupado = sendMessageMutation.isPending || enviandoImagens;

  /* Bipe + aba piscando quando o atendente responde e o usuário não está olhando. Minimizado
     conta como "não olhando": a janelinha do canto não mostra a mensagem. */
  useAvisoDeMensagem({
    mensagens: messages,
    meuId: user?.id,
    aberto: !minimized && chatState === "connected",
    rotuloAba: "💬 Suporte respondeu",
  });

  // Mark messages as read when conversation is opened
  useEffect(() => {
    if (conversationId && !minimized && chatState === 'connected') {
      markAsReadMutation.mutate({ conversationId });
    }
  }, [conversationId, minimized, chatState]);

  // Check if already in queue on mount
  useEffect(() => {
    const checkExistingQueue = async () => {
      const status = await refetchQueueStatus();
      if (status.data) {
        if (status.data.status === 'in_progress' && status.data.conversationId) {
          setConversationId(status.data.conversationId);
          setChatState('connected');
        } else if (['waiting', 'assigned'].includes(status.data.status)) {
          setChatState('waiting');
          setWaitStartTime(status.data.enteredAt);
        }
      }
    };
    checkExistingQueue();
  }, []);

  // Join queue
  const handleJoinQueue = () => {
    enterQueueMutation.mutate({
      initialMessage: initialMessage.trim() || undefined,
      ticketId,
    }, {
      onSuccess: (result) => {
        setChatState('waiting');
        setWaitStartTime(result.enteredAt);
        toast.success("Você entrou na fila de atendimento!");
      },
      onError: (error) => {
        toast.error("Erro ao entrar na fila: " + error.message);
      },
    });
  };

  // Leave queue
  const handleLeaveQueue = () => {
    leaveQueueMutation.mutate(undefined, {
      onSuccess: () => {
        setChatState('idle');
        setWaitStartTime(null);
        setWaitTime(0);
        toast.info("Você saiu da fila de atendimento");
      },
      onError: (error) => {
        toast.error("Erro ao sair da fila: " + error.message);
      },
    });
  };

  // Send message
  const handleSendMessage = async () => {
    const texto = message.trim();
    if ((!texto && imagens.itens.length === 0) || !user || !conversationId || chatState !== 'connected') return;

    /*
      As imagens sobem ANTES de qualquer mensagem: se o upload falhar, nada é postado. O contrário
      deixaria na conversa um "segue o print" sem print.
    */
    let enviadas: Awaited<ReturnType<typeof enviarImagens>> = [];
    if (imagens.itens.length > 0) {
      setEnviandoImagens(true);
      try {
        enviadas = await enviarImagens({ conversationId }, imagens.itens);
      } catch (erro) {
        toast.error(erro instanceof Error ? erro.message : "Erro ao enviar a imagem");
        return;
      } finally {
        setEnviandoImagens(false);
      }
    }

    const novas: Message[] = [];
    /* Texto primeiro, imagens depois — a ordem em que a pessoa compôs ("é isto, e seguem os
       prints"). Uma mensagem por imagem porque o modelo guarda um anexo por mensagem. */
    if (texto) {
      novas.push(await sendMessageMutation.mutateAsync({ conversationId, content: texto }));
    }
    for (const img of enviadas) {
      novas.push(
        await sendMessageMutation.mutateAsync({
          conversationId,
          content: img.fileName,
          messageType: "image",
          attachmentKey: img.fileKey,
          attachmentName: img.fileName,
        }),
      );
    }

    conversa.registrarEnviadas(novas);
    setMessage("");
    imagens.limpar();
    /* O foco VOLTA para o campo: conversa é uma sequência, e obrigar a clicar de novo a cada Enter
       transforma cada frase em dois gestos. `requestAnimationFrame` porque o campo acabou de ser
       re-renderizado (e esteve `disabled` durante o envio) — focar antes disso não pega. */
    requestAnimationFrame(() => inputRef.current?.focus());
    conversa.pararDeDigitar();
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (chatState === 'idle') {
        handleJoinQueue();
      } else if (chatState === 'connected') {
        handleSendMessage();
      }
    }
  };

  const formatWaitTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins === 0) return `${secs}s`;
    return `${mins}m ${secs}s`;
  };


  const availableCount = availableOperators?.length || 0;
  const hasAvailableOperators = availableCount > 0;

  if (minimized) {
    return (
      <div 
        className={cn(
          "fixed bottom-4 right-4 z-50 cursor-pointer",
          className
        )}
        onClick={onToggleMinimize}
      >
        <div className="bg-primary text-primary-foreground rounded-full p-4 shadow-lg hover:scale-105 transition-transform">
          <MessageCircle className="h-6 w-6" />
          {chatState === 'waiting' && (
            <span className="absolute -top-1 -right-1 bg-yellow-500 text-foreground text-xs rounded-full h-5 w-5 flex items-center justify-center animate-pulse">
              !
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={cn(
      /* Mobile-first: `w-96` (384px) era mais largo que um celular de 375px e o painel sangrava
         para fora da tela. No toque ocupa a largura com 8px de folga; do `sm` para cima volta ao
         painel flutuante no canto. `dvh` (e não `vh`) para a barra do navegador não comer o campo
         de digitar. */
      "fixed inset-x-2 bottom-2 z-50 bg-background border rounded-lg shadow-xl flex flex-col",
      "sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-96",
      "max-h-[80dvh] sm:max-h-[600px]",
      className
    )}>
      {/* Header */}
      <div className="flex items-center justify-between p-3 border-b bg-primary text-primary-foreground rounded-t-lg">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-5 w-5" />
          <span className="font-semibold">
            {chatState === 'idle' ? 'Iniciar Atendimento' :
             chatState === 'waiting' ? 'Aguardando...' : 'Chat de Suporte'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {/*
            Encerrar é de quem PEDIU também, não só de quem atende: resolvido o problema (ou aberto
            por engano), o atendimento ficava preso ocupando a fila e o operador até alguém do
            suporte lembrar de fechar. Só aparece com a conversa em andamento — na fila o caminho
            é "Sair da fila", que é outra coisa.
          */}
          {chatState === 'connected' && meuQueueId != null && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1 px-2 text-xs text-primary-foreground hover:bg-primary-foreground/20"
              disabled={completeChatMutation.isPending}
              onClick={pedirEncerramento}
            >
              {completeChatMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <CheckCircle className="h-4 w-4" />
                  Encerrar
                </>
              )}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-primary-foreground hover:bg-primary-foreground/20"
            onClick={onToggleMinimize}
          >
            <Minimize2 className="h-4 w-4" />
          </Button>
          <Button 
            variant="ghost" 
            size="icon" 
            className="h-8 w-8 text-primary-foreground hover:bg-primary-foreground/20"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Content based on state */}
      {chatState === 'idle' && (
        <div className="p-4 space-y-4">
          {/* Operator Status */}
          <div className="text-center">
            <div className={`mx-auto w-16 h-16 rounded-full flex items-center justify-center ${
              hasAvailableOperators ? 'bg-green-100 dark:bg-green-900/30' : 'bg-yellow-100 dark:bg-yellow-900/30'
            }`}>
              {hasAvailableOperators ? (
                <UserCheck className="h-8 w-8 text-green-600" />
              ) : (
                <Clock className="h-8 w-8 text-yellow-600" />
              )}
            </div>
            <h3 className="mt-3 font-semibold">
              {hasAvailableOperators ? "Operadores Disponíveis" : "Aguarde um momento"}
            </h3>
            <p className="text-sm text-muted-foreground">
              {hasAvailableOperators 
                ? `${contar(availableCount, "operador", "operadores")} ` +
                  `${plural(availableCount, "pronto", "prontos")} para atender`
                : "Entre na fila e será atendido em breve"}
            </p>
          </div>

          {/* Stats */}
          {stats && (
            <div className="flex justify-center gap-4 text-sm">
              <div className="flex items-center gap-1">
                <Users className="h-4 w-4 text-muted-foreground" />
                <span>{stats.totalInQueue} na fila</span>
              </div>
              <div className="flex items-center gap-1">
                <UserCheck className="h-4 w-4 text-green-500" />
                {/* `availableCount` (getAvailable), NÃO `stats.available` (getStats): as duas
                    consultas contam coisas diferentes e apareciam juntas nesta tela. `getStats`
                    agrupa só por `status`, então operador com status "available" que desmarcou o
                    atendimento por chat ou já está com a agenda cheia entrava na conta — dava
                    "6 disponíveis" embaixo de "Aguarde um momento". `getAvailable` aplica as três
                    condições reais, e é a mesma fonte da linha de cima. */}
                <span>{contar(availableCount, "disponível", "disponíveis")}</span>
              </div>
            </div>
          )}

          {/* Initial Message Input */}
          <div className="space-y-2">
            <label className="text-sm font-medium">Descreva sua dúvida (opcional)</label>
            <Input
              value={initialMessage}
              onChange={(e) => setInitialMessage(e.target.value)}
              placeholder="Ex: Preciso de ajuda com..."
              onKeyPress={handleKeyPress}
            />
          </div>

          {/* Join Queue Button */}
          <Button 
            onClick={handleJoinQueue}
            disabled={enterQueueMutation.isPending}
            className="w-full"
          >
            {enterQueueMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Entrando na fila...
              </>
            ) : (
              <>
                <MessageCircle className="h-4 w-4 mr-2" />
                Iniciar Atendimento
              </>
            )}
          </Button>
        </div>
      )}

      {chatState === 'waiting' && (
        <div className="p-4 space-y-4">
          {/* Waiting Animation */}
          <div className="text-center">
            <div className="mx-auto w-16 h-16 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center animate-pulse">
              <Loader2 className="h-8 w-8 text-blue-600 animate-spin" />
            </div>
            <h3 className="mt-3 font-semibold">Aguardando Atendimento</h3>
            <p className="text-sm text-muted-foreground">
              Um operador irá atendê-lo em breve
            </p>
          </div>

          {/* Position and Wait Time */}
          <div className="grid grid-cols-2 gap-3">
            <Card>
              <CardContent className="p-3 text-center">
                <div className="text-2xl font-bold text-primary">
                  {myPosition?.position || "..."}º
                </div>
                <div className="text-xs text-muted-foreground">
                  de {myPosition?.total || "..."} na fila
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3 text-center">
                <div className="text-2xl font-bold text-primary">
                  {formatWaitTime(waitTime)}
                </div>
                <div className="text-xs text-muted-foreground">
                  tempo de espera
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Progress */}
          {myPosition && myPosition.total > 0 && (
            <div className="space-y-2">
              <Progress 
                value={((myPosition.total - myPosition.position + 1) / myPosition.total) * 100} 
                className="h-2"
              />
              <p className="text-xs text-center text-muted-foreground">
                {myPosition.position === 1 
                  ? "Você é o próximo!" 
                  : `${contar(myPosition.position - 1, "pessoa", "pessoas")} na sua frente`}
              </p>
            </div>
          )}

          {/* Leave Queue Button */}
          <Button 
            variant="outline"
            onClick={handleLeaveQueue}
            disabled={leaveQueueMutation.isPending}
            className="w-full"
          >
            {leaveQueueMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Saindo...
              </>
            ) : (
              <>
                <XCircle className="h-4 w-4 mr-2" />
                Sair da Fila
              </>
            )}
          </Button>
        </div>
      )}

      {chatState === 'connected' && (
        <>
          {/*
            A rolagem é do próprio `ListaDeMensagens` (nativa, não `ScrollArea`): aqui só se diz que
            ele ocupa a altura que sobra e quanto respira.

            ⚠️ O `ScrollArea` do Radix põe o conteúdo num viewport `height: 100%`, e 100% de um
            painel de altura AUTOMÁTICA (este, que só tem `max-h`) não é altura nenhuma: o viewport
            crescia com o conteúdo, nunca transbordava e por isso **nunca rolava** — a conversa só
            ficava cortada.
          */}
          <ListaDeMensagens
            className="p-3 sm:min-h-[280px]"
            mensagens={messages}
            meuId={user?.id}
            carregando={loadingMessages}
            digitando={typingUsers}
            temMais={conversa.temMais}
            carregandoMais={conversa.carregandoMais}
            onCarregarMais={conversa.carregarMais}
            vazio="Envie uma mensagem para começar"
          />

          {/* Input Area */}
          <div className="p-3 border-t">
            <ImagensSelecionadas
              itens={imagens.itens}
              onRemover={imagens.remover}
              desabilitado={ocupado}
            />
            {/* `items-end`: com a caixa crescida, os botões acompanham a BASE dela. */}
            <div className="flex items-end gap-2">
              <CampoMensagem
                ref={inputRef}
                value={message}
                onChange={(valor) => {
                  setMessage(valor);
                  conversa.avisarQueDigito();
                }}
                onEnviar={handleSendMessage}
                /* Ctrl+V com print cola direto na conversa; colagem de texto segue normal. */
                onPaste={imagens.aoColar}
                placeholder="Digite sua mensagem…"
                disabled={ocupado}
              />
              <BotaoEscolherImagem
                onEscolher={(arquivos) => arquivos && imagens.adicionar(Array.from(arquivos))}
                desabilitado={ocupado || imagens.restantes === 0}
              />
              <Button
                onClick={handleSendMessage}
                disabled={(!message.trim() && imagens.itens.length === 0) || ocupado}
                size="icon"
                className="shrink-0"
              >
                {ocupado ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>
         </>
      )}

      {/* Rating Modal */}
      {showRatingModal && ratingConversationId && ratingOperatorId && (
        <RatingModal
          isOpen={showRatingModal}
          /* Fechar a avaliação (enviando ou pulando) é o fim do ciclo: limpa e fecha a janela.
             O `onRatingSubmitted` não repete a limpeza — a modal chama `onClose` logo depois dele,
             e duas limpezas com listas de campos escritas à mão é como uma delas fica para trás. */
          onClose={() => {
            setShowRatingModal(false);
            limparAtendimento();
            setRatingOperatorId(null);
            setRatingOperatorName('');
            setRatingConversationId(null);
            setTimeout(() => onCloseRef.current?.(), 500);
          }}
          conversationId={ratingConversationId}
          operatorId={ratingOperatorId}
          operatorName={ratingOperatorName}
        />
      )}

      {confirmacao.dialogo}
    </div>
  );
}
export default ChatBoxWithQueue;
