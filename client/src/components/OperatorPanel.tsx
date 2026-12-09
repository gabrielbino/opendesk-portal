import { useEffect, useState } from "react";
import {
  CheckCircle,
  Clock,
  Coffee,
  Headphones,
  Inbox,
  MessageSquare,
  Moon,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { trpc } from "@/lib/trpc";
import { contar } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { UserAvatarById } from "@/components/UserAvatar";
import {
  INTERVALO_NAO_LIDAS,
  INTERVALO_PAINEL_FILA,
  INTERVALO_PAINEL_RESUMO,
} from "@/components/chat/intervalos";
import { contarPorStatus, PRIORIDADE_STATUS, type StatusOperador } from "@shared/chatOperadores";

/**
 * **Painel de Atendimento** — a tela de quem atende o chat: disponibilidade, fila de espera e os
 * atendimentos em curso.
 *
 * Refeito no padrão do projeto em set/2026 (era um overlay `fixed inset-0` desenhado à mão, sem Esc
 * para fechar e sem foco preso). Agora é `Dialog`, que já traz tudo isso resolvido — e o
 * `DialogContent` **já renderiza o X**, então não há um segundo botão de fechar no cabeçalho.
 *
 * 🐛 **A modal nascia estreita** (`max-w-3xl` sem prefixo × `sm:max-w-lg` da base): utilitário com
 * breakpoint não é sobrescrito por um sem breakpoint, e do `sm` para cima ela voltava aos 512px. Era
 * a causa real dos rótulos cortados ("Dis…", "Ocu…", "Offli…") na faixa de KPIs — cinco cartões
 * espremidos em pouco mais de 400px úteis. Corrigido com `sm:max-w-3xl`.
 *
 * 📌 E a faixa de cinco KPIs **saiu**, mesmo cabendo depois da correção: ela repetia o que a tela já
 * dizia logo abaixo (o "Na fila" é o título da seção da fila; os quatro estados são a lista de
 * operadores contada). Isto aqui é ferramenta de trabalho, não painel de indicadores — quem abre
 * quer ficar disponível, pegar alguém da fila e voltar a um atendimento. A ordem das seções passou a
 * ser essa, e as contagens do time viraram um resumo curto no cabeçalho da lista que as origina.
 */

export interface OperatorPanelProps {
  isOpen: boolean;
  onClose: () => void;
  /** Abre a conversa — vale tanto para aceitar da fila quanto para **reabrir** um atendimento. */
  onChatAccepted?: (conversationId: number, queueId: number, userName: string) => void;
}

/**
 * Rótulo, ícone e cor de cada estado — registro único, lido pelo resumo, pela lista e pelo meu
 * próprio cartão. `um`/`varios` existem porque em pt-BR o plural não é somar "s" ("disponível" →
 * "disponíveis"), e o `contar` precisa das duas formas.
 */
const ESTADOS = {
  available: {
    rotulo: "Disponível",
    um: "disponível",
    varios: "disponíveis",
    icone: UserCheck,
    cor: "text-emerald-600",
    ponto: "bg-emerald-500",
  },
  busy: {
    rotulo: "Ocupado",
    um: "ocupado",
    varios: "ocupados",
    icone: Headphones,
    cor: "text-amber-600",
    ponto: "bg-amber-500",
  },
  away: {
    rotulo: "Ausente",
    um: "ausente",
    varios: "ausentes",
    icone: Coffee,
    cor: "text-orange-500",
    ponto: "bg-orange-400",
  },
  offline: {
    rotulo: "Offline",
    um: "offline",
    varios: "offline",
    icone: Moon,
    cor: "text-muted-foreground",
    ponto: "bg-muted-foreground/40",
  },
} as const;

/** A ordem em que os estados aparecem no resumo — a mesma que ordena a lista. */
const ESTADOS_EM_ORDEM = (Object.keys(ESTADOS) as StatusOperador[]).sort(
  (a, b) => PRIORIDADE_STATUS[a] - PRIORIDADE_STATUS[b],
);

function estadoDe(status: string): (typeof ESTADOS)[StatusOperador] {
  return ESTADOS[status as StatusOperador] ?? ESTADOS.offline;
}

/** Ponto colorido + rótulo: diz o estado sem depender de reconhecer o ícone. */
function Estado({ status, className }: { status: string; className?: string }) {
  const { rotulo, ponto } = estadoDe(status);
  return (
    <span className={cn("flex items-center gap-1.5", className)}>
      <span className={cn("h-2 w-2 shrink-0 rounded-full", ponto)} aria-hidden />
      {rotulo}
    </span>
  );
}

/** "Agora" / "3 min" — há quanto tempo a pessoa espera (ou o atendimento começou). */
function haQuantoTempo(desde: number): string {
  const minutos = Math.floor((Date.now() - desde) / 60_000);
  if (minutos < 1) return "Agora";
  return contar(minutos, "min", "min");
}

/** Moldura das três seções — uma só, para elas não divergirem de padding em padding. */
function Secao({
  titulo,
  icone: Icone,
  contagem,
  acessorio,
  children,
}: {
  titulo: string;
  icone: typeof Clock;
  contagem?: number;
  acessorio?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-border bg-card">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-2.5">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Icone className="h-4 w-4 shrink-0 text-muted-foreground" />
          {titulo}
        </h3>
        {contagem != null && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums">
            {contagem}
          </span>
        )}
        {acessorio}
      </header>
      <div className="min-w-0 flex-1 p-3">{children}</div>
    </section>
  );
}

/** Estado vazio de seção — ícone discreto + frase, no lugar de uma linha de texto solta. */
function Vazio({ icone: Icone, children }: { icone: typeof Clock; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-2 py-6 text-center">
      <Icone className="h-7 w-7 text-muted-foreground/40" aria-hidden />
      <p className="text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

export function OperatorPanel({ isOpen, onClose, onChatAccepted }: OperatorPanelProps) {
  const [disponivel, setDisponivel] = useState(false);

  const utils = trpc.useUtils();
  const erro = (e: { message: string }) => toast.error(e.message);

  const { data: minhaDisponibilidade } = trpc.operatorAvailability.getMyAvailability.useQuery();
  const { data: operadores } = trpc.operatorAvailability.getAllOperators.useQuery(undefined, {
    refetchInterval: INTERVALO_PAINEL_RESUMO,
  });
  const { data: fila, isLoading: carregandoFila } = trpc.chatQueue.getWaitingQueue.useQuery(
    undefined,
    { refetchInterval: INTERVALO_PAINEL_FILA },
  );
  const { data: meusAtendimentos } = trpc.chatQueue.getMyActiveChats.useQuery(undefined, {
    refetchInterval: INTERVALO_PAINEL_RESUMO,
  });
  /* Mesma consulta que alimenta o selo do botão flutuante (o React Query compartilha o cache pela
     chave): aqui ela diz **em qual** atendimento está a novidade — um número no botão que não
     aponta para a conversa deixa o atendente abrindo uma por uma. */
  const { data: naoLidas } = trpc.chat.naoLidas.useQuery(undefined, {
    refetchInterval: INTERVALO_NAO_LIDAS,
    refetchIntervalInBackground: true,
  });
  const naoLidasPorConversa = new Map(
    (naoLidas ?? []).map((n) => [n.conversationId, n.naoLidas]),
  );

  /* As contagens saem da MESMA lista que a tela desenha, em vez de uma consulta de resumo à parte:
     eram dois números com duas origens, e bastava uma delas mudar de régua (operador desligado,
     presença) para o topo da modal discordar da lista logo abaixo. */
  const porStatus = contarPorStatus(operadores ?? []);

  /* Um invalidate só: as consultas desta tela olham o mesmo estado do servidor, e listar os
     refetch um a um é como um deles fica para trás quando a tela ganha o próximo. */
  const atualizarTudo = () => {
    utils.operatorAvailability.invalidate();
    utils.chatQueue.invalidate();
  };

  const mDisponibilidade = trpc.operatorAvailability.updateAvailability.useMutation({
    onSuccess: atualizarTudo,
    onError: erro,
  });
  const mAceitar = trpc.chatQueue.acceptChat.useMutation({
    onSuccess: (r) => {
      toast.success("Atendimento aceito!");
      atualizarTudo();
      if (r.conversation && r.queue) {
        onChatAccepted?.(r.conversation.id, r.queue.id, r.queue.userName);
      }
    },
    onError: erro,
  });
  const mFinalizar = trpc.chatQueue.completeChat.useMutation({
    onSuccess: () => {
      toast.success("Atendimento finalizado!");
      atualizarTudo();
    },
    onError: erro,
  });

  /* O interruptor mostra o que o SERVIDOR diz; o estado local existe só para ele não piscar entre
     o clique e a resposta. */
  useEffect(() => {
    if (minhaDisponibilidade) setDisponivel(minhaDisponibilidade.isAvailableForChat);
  }, [minhaDisponibilidade]);

  function alternarDisponibilidade(ligado: boolean) {
    setDisponivel(ligado);
    mDisponibilidade.mutate({
      isAvailableForChat: ligado,
      status: ligado ? "available" : "offline",
    });
  }

  const abrir = (conversationId: number | null, queueId: number, userName: string) => {
    if (conversationId) onChatAccepted?.(conversationId, queueId, userName);
  };

  const naFila = fila?.length ?? 0;

  return (
    <Dialog open={isOpen} onOpenChange={(aberto) => !aberto && onClose()}>
      {/* Cabeçalho fixo + corpo rolável, o padrão das modais do projeto (flexbox puro, sem altura
          calculada à mão). O `DialogContent` já traz a folga da borda, o `dvh` e o X de fechar. */}
      <DialogContent
        padded={false}
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
      >
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-10 sm:px-6 sm:pr-12">
          <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Headphones className="h-5 w-5 shrink-0" />
            Painel de Atendimento
          </DialogTitle>
          <DialogDescription className="text-left">
            Sua disponibilidade, a fila de espera e os atendimentos em curso
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          {/* ── Minha disponibilidade ──────────────────────────────────────────────────────────
              Primeiro na tela porque é o único CONTROLE daqui — e porque é ele que destrava o
              "Aceitar" da fila logo abaixo. Antes vinha depois de cinco cartões de contexto. */}
          <div
            className={cn(
              "rounded-xl border p-4 transition-colors",
              disponivel ? "border-emerald-500/40 bg-emerald-500/5" : "border-border bg-card",
            )}
          >
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <Label
                  htmlFor="disponibilidade"
                  className="flex cursor-pointer items-center gap-2 text-sm font-semibold"
                >
                  <span
                    className={cn(
                      "h-2.5 w-2.5 shrink-0 rounded-full",
                      disponivel ? "bg-emerald-500" : "bg-muted-foreground/40",
                    )}
                    aria-hidden
                  />
                  {disponivel ? "Recebendo atendimentos" : "Fora do atendimento"}
                </Label>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {disponivel
                    ? "Você aparece como disponível e pode aceitar quem está na fila."
                    : "Ative para aparecer como disponível e aceitar a fila."}
                </p>
              </div>
              <Switch
                id="disponibilidade"
                checked={disponivel}
                onCheckedChange={alternarDisponibilidade}
                disabled={mDisponibilidade.isPending}
                className="shrink-0"
              />
            </div>
            {minhaDisponibilidade && (
              <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {minhaDisponibilidade.currentActiveChats} de{" "}
                  {minhaDisponibilidade.maxConcurrentChats}
                </span>{" "}
                atendimentos simultâneos em uso
              </p>
            )}
          </div>

          {/* ── Fila e meus atendimentos ─────────────────────────────────────────────────── */}
          <div className="grid gap-3 lg:grid-cols-2">
            <Secao titulo="Fila de espera" icone={Clock} contagem={naFila}>
              {carregandoFila ? (
                <div className="space-y-2">
                  {[...Array(2)].map((_, i) => (
                    <Skeleton key={i} className="h-16 w-full" />
                  ))}
                </div>
              ) : naFila === 0 ? (
                <Vazio icone={Inbox}>Ninguém aguardando.</Vazio>
              ) : (
                <ul className="space-y-2">
                  {fila!.map((entrada) => (
                    <li
                      key={entrada.id}
                      className="flex flex-col gap-2 rounded-lg bg-muted/50 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{entrada.userName}</p>
                        <p className="truncate text-sm text-muted-foreground">
                          {entrada.initialMessage || "Sem mensagem inicial"}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                          <Clock className="h-3 w-3 shrink-0" />
                          Aguardando há {haQuantoTempo(entrada.enteredAt)}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        className="shrink-0"
                        onClick={() => mAceitar.mutate({ queueId: entrada.id })}
                        /* Aceitar sem estar disponível deixaria a conta de capacidade mentindo. */
                        disabled={!disponivel || mAceitar.isPending}
                        title={disponivel ? undefined : "Fique disponível para aceitar"}
                      >
                        <CheckCircle className="mr-1 h-4 w-4" />
                        Aceitar
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </Secao>

            <Secao
              titulo="Meus atendimentos"
              icone={MessageSquare}
              contagem={meusAtendimentos?.length ?? 0}
            >
              {(meusAtendimentos?.length ?? 0) === 0 ? (
                <Vazio icone={MessageSquare}>Nenhum atendimento em curso.</Vazio>
              ) : (
                <ul className="space-y-2">
                  {meusAtendimentos!.map((chat) => (
                    <li key={chat.id} className="rounded-lg bg-muted/50 p-3">
                      {/*
                        🐛 Esta lista só oferecia **Finalizar**: quem fechava a janela do chat no X
                        (sem encerrar) não tinha como voltar — e janela fechada não consulta, então o
                        solicitante seguia escrevendo e nada chegava ao atendente. Abrir é a ação
                        principal daqui; por isso a linha inteira é clicável e o botão é o primário.
                      */}
                      <button
                        type="button"
                        className="block w-full min-w-0 rounded text-left hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => abrir(chat.conversationId, chat.id, chat.userName)}
                        title="Abrir este atendimento"
                      >
                        <p className="flex items-center gap-2 text-sm font-medium">
                          <span className="min-w-0 truncate">{chat.userName}</span>
                          {(naoLidasPorConversa.get(chat.conversationId ?? -1) ?? 0) > 0 && (
                            <span className="shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-primary-foreground">
                              {naoLidasPorConversa.get(chat.conversationId ?? -1)}
                            </span>
                          )}
                        </p>
                        <p className="truncate text-sm text-muted-foreground">
                          {chat.initialMessage || "Chat ativo"}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                          <Clock className="h-3 w-3 shrink-0" />
                          Iniciado há {haQuantoTempo(chat.acceptedAt ?? chat.enteredAt)}
                        </p>
                      </button>
                      {/* Ações embaixo e em largura total no celular: lado a lado com o texto, os
                          dois botões roubavam a linha do nome de quem está sendo atendido. */}
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          className="flex-1 sm:flex-none"
                          onClick={() => abrir(chat.conversationId, chat.id, chat.userName)}
                        >
                          <MessageSquare className="mr-1 h-4 w-4" />
                          Abrir
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1 sm:flex-none"
                          onClick={() => mFinalizar.mutate({ queueId: chat.id })}
                          disabled={mFinalizar.isPending}
                        >
                          <CheckCircle className="mr-1 h-4 w-4" />
                          Finalizar
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Secao>
          </div>

          {/* ── Time ─────────────────────────────────────────────────────────────────────────
              ⚠️ A lista só traz usuário ATIVO, e o estado é o EFETIVO (declarado + presença no
              portal) — ver `getAllOperatorsAvailability` e `@shared/chatOperadores`. */}
          <Secao
            titulo="Operadores"
            icone={Users}
            acessorio={
              (operadores?.length ?? 0) > 0 ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground sm:ml-auto">
                  {/* Só os estados com gente: "0 ocupados" é ruído num resumo de uma linha. */}
                  {ESTADOS_EM_ORDEM.filter((chave) => porStatus[chave] > 0).map((chave) => (
                    <span key={chave} className="flex items-center gap-1.5">
                      <span
                        className={cn("h-2 w-2 shrink-0 rounded-full", ESTADOS[chave].ponto)}
                        aria-hidden
                      />
                      <span className="tabular-nums">
                        {contar(porStatus[chave], ESTADOS[chave].um, ESTADOS[chave].varios)}
                      </span>
                    </span>
                  ))}
                </div>
              ) : undefined
            }
          >
            {(operadores?.length ?? 0) === 0 ? (
              <Vazio icone={Users}>Nenhum operador ativo.</Vazio>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {operadores!.map((op) => (
                  <li key={op.id} className="flex items-center gap-2.5 rounded-lg bg-muted/40 p-2">
                    <UserAvatarById
                      userId={op.operatorId}
                      name={op.operatorName}
                      className="h-8 w-8 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium" title={op.operatorName}>
                        {op.operatorName}
                      </p>
                      <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                        <Estado status={op.status} />
                        <span aria-hidden>·</span>
                        <span className="tabular-nums">
                          {op.currentActiveChats}/{op.maxConcurrentChats}
                        </span>
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Secao>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default OperatorPanel;
