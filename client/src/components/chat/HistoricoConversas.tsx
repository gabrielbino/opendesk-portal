import { useState } from "react";
import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  History,
  Loader2,
  MessageSquare,
} from "lucide-react";
import { format, isToday, isYesterday } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";

import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { cn } from "@/lib/utils";
import { contar } from "@/lib/plural";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import ListaDeMensagens from "@/components/chat/ListaDeMensagens";
import { useMensagensDaConversa } from "@/hooks/useMensagensDaConversa";
import { rotuloDeRetencao } from "@shared/chatRetencao";
import { ACTIONS, hasPermission, MODULES } from "@shared/permissions";

/**
 * **Histórico de conversas** — as conversas de atendimento de que participei, para reler.
 *
 * Fechava um buraco antigo: o endpoint existia (`getMyConversations`) e **nenhuma tela o chamava**.
 * Sem ele, nada era reaberto — e a retenção de 3 dias, que só existe porque o chat é ferramenta de
 * atendimento e não arquivo, guardava uma conversa que ninguém tinha como ver. Pior no lado de quem
 * atende: **marcar uma conversa para não expirar** sem ter onde revê-la é guardar no escuro.
 *
 * Serve aos dois papéis com a mesma tela, porque a consulta é escopada pelo próprio usuário: quem
 * pediu vê os seus atendimentos; quem atendeu vê os que atendeu.
 *
 * ⚠️ **Leitura apenas.** Continuar a conversa é outro gesto — no atendimento em curso, pelo painel;
 * numa conversa encerrada, entrando na fila de novo. Um campo de digitar aqui dentro sugeriria que
 * escrever num atendimento finalizado chega a alguém.
 */

export interface HistoricoConversasProps {
  aberto: boolean;
  onFechar: () => void;
}

/** "hoje 14:32" / "ontem 09:10" / "12/09 16:05" — o dia por extenso só quando ele não é óbvio. */
function quando(instante: number | null): string {
  if (instante == null) return "—";
  const data = new Date(instante);
  const hora = format(data, "HH:mm", { locale: ptBR });
  if (isToday(data)) return `hoje ${hora}`;
  if (isYesterday(data)) return `ontem ${hora}`;
  return format(data, "dd/MM HH:mm", { locale: ptBR });
}

export default function HistoricoConversas({ aberto, onFechar }: HistoricoConversasProps) {
  const { user } = useAuth();
  const [abertaId, setAbertaId] = useState<number | null>(null);

  const { data: conversas, isLoading } = trpc.chat.getMyConversations.useQuery(undefined, {
    enabled: aberto,
  });
  const aberta = conversas?.find((c) => c.id === abertaId) ?? null;

  /**
   * **Marcar/desmarcar daqui** — e não só durante o atendimento.
   *
   * O botão existia apenas no painel de quem atende, com o atendimento ABERTO. Depois de encerrado,
   * a conversa só reaparece nesta tela: quem esqueceu de marcar não tinha mais como guardar, e quem
   * marcou não tinha mais como soltar — a conversa ficava salva para sempre por falta de botão, que
   * é o oposto de uma retenção de 3 dias.
   *
   * ⚠️ Só para quem ATENDE (mesma régua do servidor): guardar histórico é decisão de documentação, e
   * é o suporte que responde pelo registro. Se o solicitante pudesse desmarcar, ele apagaria em 1
   * dia o que o suporte quis guardar. Quem pediu continua vendo o selo e o prazo — só não os muda.
   */
  const podeMarcar = hasPermission(user, MODULES.SUPORTE_CHAT, ACTIONS.READ);
  const utils = trpc.useUtils();
  const fixarMutation = trpc.chat.fixarConversa.useMutation({
    onSuccess: (_, vars) => {
      utils.chat.getMyConversations.invalidate();
      toast.success(
        vars.fixada
          ? "Conversa salva — não expira até ser desmarcada."
          : "Conversa desmarcada — será apagada na limpeza de amanhã.",
      );
    },
    onError: (e) => toast.error(e.message),
  });

  /* O MESMO hook dos painéis de chat — sem polling, porque aqui ninguém está conversando: o
     `ativo` liga só com uma conversa escolhida, e a leitura é do histórico. */
  const conversa = useMensagensDaConversa(abertaId ?? undefined, abertaId != null, user?.id);

  /* Fechar a modal solta a conversa: reabrir o histórico começa pela lista, que é o ponto de
     partida natural — não pela última que por acaso foi lida. */
  function fechar() {
    setAbertaId(null);
    onFechar();
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && fechar()}>
      {/*
        Altura FIXA, não "a que o conteúdo pedir": a modal servia duas telas (a lista e a conversa)
        e mudava de tamanho ao trocar entre elas — abrir uma conversa curta encolhia a janela, e
        voltar para a lista a estufava de novo. No celular ela ocupa a tela toda, que é o que se
        espera de um chat; no desktop tem altura de painel.
        ⚠️ `sm:max-w-2xl` e não `max-w-2xl`: a base da modal já traz `sm:max-w-lg`, e utilitário com
        prefixo de breakpoint não é sobrescrito por um sem prefixo (o `twMerge` nem os vê como
        conflito) — do `sm` para cima a largura voltava a ser a padrão, e o histórico ficava estreito
        justamente onde havia espaço.
      */}
      <DialogContent
        padded={false}
        className="flex h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:h-[34rem] sm:max-w-2xl"
      >
        {/* `shrink-0`: o cabeçalho não é o que cede espaço quando a conversa é longa — a conversa é
            que rola. Sem isso ele podia ser comprimido e a lista subia por cima do subtítulo. */}
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-10 sm:px-6 sm:pr-12">
          <DialogTitle className="flex min-w-0 items-center gap-2 text-base sm:text-lg">
            {aberta ? (
              <>
                {/* Voltar à lista sem fechar a modal: a navegação é dentro dela. */}
                <Button
                  variant="ghost"
                  size="icon"
                  className="-ml-2 h-7 w-7 shrink-0"
                  aria-label="Voltar para a lista"
                  onClick={() => setAbertaId(null)}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="min-w-0 truncate">{aberta.title || "Conversa"}</span>
                {podeMarcar && (
                  /* Ao lado do título, porque o prazo que ele governa está logo abaixo (o subtítulo
                     é o `rotuloDeRetencao`): marcar e ler o efeito acontecem no mesmo olhar. */
                  <Button
                    variant="ghost"
                    size="icon"
                    className="ml-auto h-7 w-7 shrink-0"
                    title={
                      aberta.fixada
                        ? "Salva — clique para desmarcar (apaga em 1 dia)"
                        : "Salvar esta conversa (não expira)"
                    }
                    aria-label={aberta.fixada ? "Desmarcar conversa salva" : "Salvar conversa"}
                    disabled={fixarMutation.isPending}
                    onClick={() =>
                      fixarMutation.mutate({ id: aberta.id, fixada: !aberta.fixada })
                    }
                  >
                    {fixarMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : aberta.fixada ? (
                      <BookmarkCheck className="h-4 w-4 text-primary" />
                    ) : (
                      <Bookmark className="h-4 w-4" />
                    )}
                  </Button>
                )}
              </>
            ) : (
              <>
                <History className="h-5 w-5 shrink-0" />
                Histórico de conversas
              </>
            )}
          </DialogTitle>
          <DialogDescription className="truncate text-left">
            {aberta
              ? `${aberta.outros.length > 0 ? aberta.outros.join(", ") + " · " : ""}${rotuloDeRetencao(
                  {
                    fixada: aberta.fixada,
                    desmarcadaEm: aberta.desmarcadaEm,
                    lastMessageAt: aberta.lastMessageAt,
                    createdAt: aberta.createdAt,
                  },
                  Date.now(),
                )}`
              : "Conversas de atendimento das quais você participou"}
          </DialogDescription>
        </DialogHeader>

        {aberta ? (
          /* A conversa é quem rola — o `ListaDeMensagens` já é o viewport, com o "colar no fim" e o
             "não pular ao carregar as antigas" que só ele sabe decidir. */
          <ListaDeMensagens
            className="px-4 py-3 sm:px-6"
            mensagens={conversa.mensagens}
            meuId={user?.id}
            carregando={conversa.carregando}
            temMais={conversa.temMais}
            carregandoMais={conversa.carregandoMais}
            onCarregarMais={conversa.carregarMais}
            vazio="Esta conversa não tem mensagens."
          />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2 sm:px-4">
            {isLoading ? (
              <div className="space-y-2 px-2 sm:px-2">
                {[...Array(3)].map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full" />
                ))}
              </div>
            ) : (conversas?.length ?? 0) === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-10 text-center text-muted-foreground">
                <MessageSquare className="mb-2 h-10 w-10 opacity-50" />
                <p className="text-sm">Você ainda não participou de nenhuma conversa.</p>
                {/* Diz por que a lista pode estar vazia mesmo tendo havido conversa — sem isso,
                    "sumiu" viraria suspeita de defeito. */}
                <p className="mt-1 text-xs">
                  Conversas não marcadas são apagadas 3 dias depois da última mensagem.
                </p>
              </div>
            ) : (
              <ul>
                {conversas!.map((c) => (
                  <li key={c.id}>
                    {/*
                      Duas linhas, e a segunda ENVOLVE (`flex-wrap`): estado, participantes, horário
                      e o selo "Salva" numa linha só cabiam no desktop e se espremiam num celular de
                      375px, onde tudo ficava truncado ao mesmo tempo. Empilhado, cada informação
                      cabe inteira e a linha de baixo quebra sozinha quando precisa.
                    */}
                    <button
                      type="button"
                      onClick={() => setAbertaId(c.id)}
                      className="flex w-full flex-col gap-1 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="flex w-full items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">
                          {c.title || "Conversa"}
                        </span>
                        {/* Não-lidas ao lado do título: é o que faz alguém abrir a conversa. */}
                        {c.naoLidas > 0 && (
                          <Badge className="shrink-0">{contar(c.naoLidas, "nova", "novas")}</Badge>
                        )}
                      </div>
                      <div className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                        <span
                          className={cn(
                            "flex shrink-0 items-center gap-1",
                            c.status !== "resolved" && "text-emerald-600",
                          )}
                        >
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              c.status === "resolved" ? "bg-muted-foreground/50" : "bg-emerald-500",
                            )}
                            aria-hidden
                          />
                          {c.status === "resolved" ? "Encerrada" : "Em andamento"}
                        </span>
                        <span className="min-w-0 max-w-full truncate">
                          {c.outros.length > 0 ? c.outros.join(", ") : "Sem outros participantes"}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {quando(c.lastMessageAt ?? c.createdAt)}
                        </span>
                        {/* Só nas marcadas: nas demais o selo repetiria a regra de retenção. */}
                        {c.fixada && (
                          <span className="flex shrink-0 items-center gap-1">
                            <Bookmark className="h-3 w-3" />
                            Salva
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
