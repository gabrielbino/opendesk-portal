import { useState, useEffect, useRef } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useAvisoDeMensagem } from "@/hooks/useAvisoDeMensagem";
import { enviarImagens, useImagensColadas } from "@/hooks/useImagensColadas";
import { BotaoEscolherImagem, ImagensSelecionadas } from "@/components/ImagensAnexadas";
import ListaDeMensagens from "@/components/chat/ListaDeMensagens";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  ArrowRightLeft,
  Send,
  X,
  Loader2,
  User,
  CheckCircle,
  Bookmark,
  BookmarkCheck,
} from "lucide-react";
import TransferirAtendimento from "@/components/chat/TransferirAtendimento";
import { rotuloDeRetencao } from "@shared/chatRetencao";
import { INTERVALO_CONVERSA_ENCERRADA } from "@/components/chat/intervalos";
import { useMensagensDaConversa } from "@/hooks/useMensagensDaConversa";
import CampoMensagem, { type CampoMensagemHandle } from "@/components/chat/CampoMensagem";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface AdminChatViewProps {
  conversationId: number;
  queueId?: number;
  userName?: string;
  onClose: () => void;
  onComplete?: () => void;
  className?: string;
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

export function AdminChatView({ 
  conversationId,
  queueId,
  userName,
  onClose,
  onComplete,
  className
}: AdminChatViewProps) {
  const { user } = useAuth();
  const [message, setMessage] = useState("");
  const [transferindo, setTransferindo] = useState(false);
  const inputRef = useRef<CampoMensagemHandle>(null);

  /* Histórico, polling, "carregar mais" e quem digita — o mesmo hook do painel do solicitante. */
  const historico = useMensagensDaConversa(conversationId, !!conversationId, user?.id);
  const messages = historico.mensagens;
  const typingUsers = historico.digitando;
  const loadingMessages = historico.carregando;

  // Mutations
  const sendMessageMutation = trpc.chat.sendMessage.useMutation();
  const markAsReadMutation = trpc.chat.markAsRead.useMutation();
  const completeChatMutation = trpc.chatQueue.completeChat.useMutation();


  /**
   * Retenção da conversa: 3 dias por padrão, para sempre enquanto estiver marcada, 1 dia depois de
   * desmarcada. A regra é pura (`shared/chatRetencao.ts`) — aqui só se lê o estado e se pinta.
   */
  /**
   * A conversa também é o canal por onde o atendente descobre que **o outro lado encerrou**.
   *
   * 🐛 Encerrar é dos dois lados desde set/2026, mas só o solicitante era avisado: quando ELE
   * finalizava, esta janela seguia aberta e o atendente continuava digitando num atendimento morto.
   * `completeChatFromQueue` marca a conversa como `resolved`, então basta esta consulta — que já
   * existia para o rótulo de retenção — passar a repetir. 10s: saber que o outro saiu não é urgente
   * como receber mensagem, e uma consulta a cada 2s por atendimento aberto custaria o dia inteiro.
   */
  const { data: conversa } = trpc.chat.getConversation.useQuery(
    { id: conversationId },
    { enabled: conversationId > 0, refetchInterval: INTERVALO_CONVERSA_ENCERRADA },
  );
  const fixada = conversa?.fixada ?? false;
  const rotuloRetencao = conversa
    ? rotuloDeRetencao(
        {
          fixada,
          desmarcadaEm: conversa.desmarcadaEm ?? null,
          lastMessageAt: conversa.lastMessageAt ?? null,
          createdAt: conversa.createdAt,
        },
        Date.now(),
      )
    : "Atendimento em andamento";

  const utils = trpc.useUtils();
  const fixarMutation = trpc.chat.fixarConversa.useMutation({
    onSuccess: (_, vars) => {
      utils.chat.getConversation.invalidate({ id: conversationId });
      toast.success(
        vars.fixada
          ? "Conversa salva — não expira até ser desmarcada."
          : "Conversa desmarcada — será apagada em 1 dia.",
      );
    },
    onError: (e) => toast.error(e.message),
  });

  /* Até 3 imagens por envio — mesma razão do painel do solicitante: a janela é pequena. */
  const imagens = useImagensColadas(3);
  const [enviandoImagens, setEnviandoImagens] = useState(false);
  const ocupado = sendMessageMutation.isPending || enviandoImagens;

  /* O atendente também é avisado: a janela do atendimento fica aberta enquanto ele trabalha em
     outra aba, e sem bipe a resposta do solicitante esperaria até ele lembrar de olhar. */
  useAvisoDeMensagem({
    mensagens: messages,
    meuId: user?.id,
    aberto: true,
    rotuloAba: `💬 ${userName}`,
  });

  // Mark messages as read when conversation is opened
  useEffect(() => {
    if (conversationId) {
      markAsReadMutation.mutate({ conversationId });
    }
  }, [conversationId]);

  // Focus input on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Send message
  const handleSendMessage = async () => {
    const texto = message.trim();
    if ((!texto && imagens.itens.length === 0) || !user || !conversationId) return;

    /* Upload ANTES de postar: se falhar, nada vai para a conversa (ver o painel do solicitante). */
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

    historico.registrarEnviadas(novas);
    setMessage("");
    imagens.limpar();
    /* Foco de volta no campo — quem atende responde várias vezes seguidas, e clicar a cada Enter
       custa mais para ele do que para qualquer outro usuário do portal. */
    requestAnimationFrame(() => inputRef.current?.focus());
    historico.pararDeDigitar();
  };

  /* Quem encerrou. Sem isto, o `resolved` que o MEU clique acabou de gravar voltaria no polling e
     diria ao atendente que "o solicitante encerrou" — sobre o encerramento dele mesmo. */
  const euFinalizeiRef = useRef(false);

  /* Encerrado por fora desta janela: avisa e fecha. O texto não atribui a autoria de propósito —
     na prática é o solicitante, mas o mesmo `resolved` chega quando o próprio atendente finaliza
     pela lista "Meus Atendimentos" do painel, e um aviso que erra o autor é pior que um genérico.
     Registrar quem encerrou exigiria coluna nova em `chat_fila`. */
  useEffect(() => {
    if (conversa?.status !== "resolved" || euFinalizeiRef.current) return;
    toast.info("Este atendimento foi encerrado.");
    onComplete?.();
    onClose();
    // `onComplete`/`onClose` ficam fora das dependências de propósito: são callbacks do pai e mudam
    // de identidade a cada render dele, o que reexecutaria o efeito (a mesma armadilha do toast
    // repetido no painel do solicitante).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversa?.status]);

  // Complete chat
  const handleCompleteChat = () => {
    if (!queueId) return;

    euFinalizeiRef.current = true;
    completeChatMutation.mutate({ queueId }, {
      onSuccess: () => {
        toast.success("Atendimento finalizado com sucesso!");
        onComplete?.();
        onClose();
      },
      onError: (error) => {
        /* Falhou: eu NÃO finalizei. Sem devolver a ref, o aviso de encerramento por fora ficaria
           desarmado para o resto da sessão. */
        euFinalizeiRef.current = false;
        toast.error("Erro ao finalizar atendimento: " + error.message);
      },
    });
  };

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map(n => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <div className={cn(
      /* Mobile-first: no celular ocupa a largura da tela com 8px de folga; a partir do `sm` volta
         a ser o painel flutuante de 420px no canto. `max-w-[420px]` sozinho não bastava — com
         `w-full` e `right-4` a caixa passava da borda esquerda em telas de 375px. */
      "fixed inset-x-2 bottom-2 z-50 bg-background border rounded-lg shadow-xl flex flex-col",
      "sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[420px]",
      /* `dvh` desconta a barra do navegador no celular; com `vh` o rodapé de digitar some. */
      "max-h-[80dvh] sm:max-h-[600px]",
      className
    )}>
      {/* Header */}
      <div className="flex items-center justify-between p-3 border-b bg-green-600 text-white rounded-t-lg">
        <div className="flex items-center gap-2">
          <div className="relative">
            <Avatar className="h-8 w-8 border-2 border-white/30">
              <AvatarFallback className="bg-white/20 text-foreground text-xs">
                {userName ? getInitials(userName) : <User className="h-4 w-4" />}
              </AvatarFallback>
            </Avatar>
            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-green-400 rounded-full border-2 border-green-600" />
          </div>
          <div className="min-w-0">
            <span className="block truncate text-sm font-semibold">{userName || "Usuário"}</span>
            {/* Diz o destino da conversa, não só o estado do atendimento: "some em 3 dias" é
                informação acionável enquanto dá tempo de marcar. */}
            <p className="truncate text-xs text-white/80">{rotuloRetencao}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {/* Marcar é do ATENDENTE: guardar histórico é decisão de documentação, e é o suporte que
              responde pelo registro (o servidor exige a permissão de editar chamado). */}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-white hover:bg-white/20"
            title={fixada ? "Salva — clique para desmarcar (apaga em 1 dia)" : "Salvar esta conversa"}
            aria-label={fixada ? "Desmarcar conversa salva" : "Salvar conversa"}
            disabled={fixarMutation.isPending}
            onClick={() => fixarMutation.mutate({ id: conversationId, fixada: !fixada })}
          >
            {fixarMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : fixada ? (
              <BookmarkCheck className="h-4 w-4" />
            ) : (
              <Bookmark className="h-4 w-4" />
            )}
          </Button>
          {/* Transferir fica ao lado de Finalizar porque são as duas saídas do atendimento: uma
              passa adiante, a outra encerra. Ícone só (o rótulo vai no hover) — no celular o
              cabeçalho já divide a linha com o nome de quem está sendo atendido. */}
          {queueId && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-white hover:bg-white/20"
              title="Transferir para outro atendente"
              aria-label="Transferir atendimento"
              onClick={() => setTransferindo(true)}
            >
              <ArrowRightLeft className="h-4 w-4" />
            </Button>
          )}
          {queueId && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-foreground hover:bg-accent text-xs"
              onClick={handleCompleteChat}
              disabled={completeChatMutation.isPending}
            >
              {completeChatMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <CheckCircle className="h-4 w-4 mr-1" />
                  Finalizar
                </>
              )}
            </Button>
          )}
          <Button 
            variant="ghost" 
            size="icon" 
            className="h-8 w-8 text-foreground hover:bg-accent"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Messages Area */}
      {/*
        A rolagem é do próprio `ListaDeMensagens` (nativa, não `ScrollArea` — mesma razão do painel
        do solicitante: o viewport do Radix é `height: 100%`, e 100% de um painel de altura
        automática não constrange nada, então ele crescia com o conteúdo e a conversa nunca rolava).
      */}
      <ListaDeMensagens
        className="p-3 sm:min-h-[280px]"
        mensagens={messages}
        meuId={user?.id}
        carregando={loadingMessages}
        digitando={typingUsers}
        temMais={historico.temMais}
        carregandoMais={historico.carregandoMais}
        onCarregarMais={historico.carregarMais}
        classePropria="bg-green-600 text-white"
        classeAvatarOutro="bg-blue-100 text-blue-700"
        vazio="Envie uma mensagem para começar o atendimento"
      />

      {/* Input Area */}
      <div className="p-3 border-t">
        <ImagensSelecionadas
          itens={imagens.itens}
          onRemover={imagens.remover}
          desabilitado={ocupado}
        />
        {/* `items-end`: com a caixa crescida, os botões acompanham a BASE dela — centralizados,
            ficariam boiando no meio de um texto de seis linhas. */}
        <div className="flex items-end gap-2">
          <CampoMensagem
            ref={inputRef}
            value={message}
            onChange={(valor) => {
              setMessage(valor);
              historico.avisarQueDigito();
            }}
            onEnviar={handleSendMessage}
            onPaste={imagens.aoColar}
            placeholder="Digite sua resposta ou cole uma imagem…"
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
            className="shrink-0 bg-green-600 hover:bg-green-700"
          >
            {ocupado ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </Button>
        </div>
      </div>

      {/* Transferido, o atendimento não é mais meu: o painel fecha pelo `onClose` — deixá-lo aberto
          mostrando uma conversa que passou para outra pessoa convidaria a responder por ela. */}
      {queueId && transferindo && (
        <TransferirAtendimento
          aberto
          queueId={queueId}
          userName={userName || "este usuário"}
          onFechar={() => setTransferindo(false)}
          onTransferido={onClose}
        />
      )}
    </div>
  );
}

export default AdminChatView;
