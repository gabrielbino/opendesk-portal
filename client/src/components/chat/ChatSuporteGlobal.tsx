import { useState } from "react";
import { Headphones, History, MessageCircle } from "lucide-react";

import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { ACTIONS, hasPermission, MODULES } from "@shared/permissions";
import ChatBoxWithQueue from "@/components/ChatBoxWithQueue";
import AdminChatView from "@/components/AdminChatView";
import OperatorPanel from "@/components/OperatorPanel";
import { useAcaoFlutuante } from "@/components/chat/AcoesFlutuantes";
import { INTERVALO_FILA_SELO, INTERVALO_NAO_LIDAS } from "@/components/chat/intervalos";
import HistoricoConversas from "@/components/chat/HistoricoConversas";
import { useAvisoDoChat } from "@/hooks/useAvisoDoChat";
import { contar } from "@/lib/plural";

/**
 * **Chat de suporte, em todo o portal.**
 *
 * Vive na casca (`AppLayout`), não numa página: o chat existia só dentro da tela de Suporte, então
 * quem estava no Superestocados, no Precificador ou no Almoxarifado precisava **sair do que estava
 * fazendo** para pedir ajuda — justamente quando a ajuda é sobre o que ele estava fazendo. Estando
 * no layout, aparece em toda tela autenticada de uma vez, sem cada página repetir o botão.
 *
 * ⚠️ Telas cheias (Modo TV, kiosk) usam `ProtectedRoute … bare` e **não** passam por aqui — um
 * balão de chat num painel de parede seria ruído permanente.
 *
 * Quatro peças, cada uma com o seu papel:
 *  • `ChatBoxWithQueue` — quem PEDE atendimento (entra na fila e conversa);
 *  • `OperatorPanel` — a fila de espera e os atendimentos em curso, para quem ATENDE;
 *  • `AdminChatView` — a conversa do lado de quem atende, depois de aceitar;
 *  • `HistoricoConversas` — releitura das conversas passadas, para os DOIS papéis.
 */
export default function ChatSuporteGlobal() {
  const { user } = useAuth();
  /**
   * Atender é a permissão **`Suporte → Chat — atendimento`**, e nada além dela.
   *
   * ⚠️ Era `SUPORTE` + `Editar` até set/2026, e isso acoplava duas coisas diferentes: quem ganhava
   * permissão de triagem de chamado virava atendente de chat sem ninguém decidir. A régua do
   * servidor (`podeAtenderChat`) lê a MESMA folha — se divergissem, o botão apareceria aqui e o
   * endpoint recusaria lá, que é o defeito que esta camada já teve uma vez.
   *
   * 📌 **Pedir ajuda não passa por aqui**: o chat é canal de socorro e qualquer usuário logado abre
   * atendimento. A permissão governa só o lado de quem atende.
   */
  const podeAtender = hasPermission(user, MODULES.SUPORTE_CHAT, ACTIONS.READ);

  const [chatAberto, setChatAberto] = useState(false);
  const [minimizado, setMinimizado] = useState(false);
  const [filaAberta, setFilaAberta] = useState(false);
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [atendimento, setAtendimento] = useState<{
    conversationId: number;
    queueId: number;
    userName: string;
  } | null>(null);

  /*
    As ações são DECLARADAS na pilha flutuante, não desenhadas aqui: cada funcionalidade pendurava
    o próprio botão no mesmo canto e eles se sobrepunham (o assistente do Superestocados caía
    exatamente em cima do chat). Ver `AcoesFlutuantes`.
  */
  /**
   * **O que está esperando resposta minha** — com a janela fechada e até com a aba em segundo
   * plano. É a única fonte de "chegou mensagem" para quem não está com a conversa na frente: o
   * aviso antigo vivia dentro do painel do chat e, fechado ele, não havia o que consultar.
   */
  const { data: naoLidas } = trpc.chat.naoLidas.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: INTERVALO_NAO_LIDAS,
    /* ⚠️ A ÚNICA consulta do chat que roda com a aba escondida — ver `intervalos.ts`. Sem isto o
       aviso só apareceria quando a pessoa voltasse para a aba, que é quando ela já não precisa. */
    refetchIntervalInBackground: true,
  });

  /*
    Fila de espera: alimenta o selo do botão e o aviso. Sem ela o atendente só descobre que alguém
    está esperando se abrir o painel — e quem pediu ajuda fica na fila sem ninguém saber.
  */
  /* Quem não atende não consulta: sem a permissão o botão do painel nem é oferecido, então manter o
     polling de 15s seria bater no servidor o dia inteiro para alimentar um número que ninguém vê. */
  const { data: fila } = trpc.chatQueue.getWaitingQueue.useQuery(undefined, {
    enabled: Boolean(user) && podeAtender,
    refetchInterval: INTERVALO_FILA_SELO,
    /* ⚠️ Em segundo plano também, como a de não-lidas: o alerta da aba existe justamente para a
       aba que NÃO está na frente, e sem isto quem entrasse na fila só seria anunciado quando o
       atendente voltasse para cá — quando ele já teria visto o selo de qualquer jeito. */
    refetchIntervalInBackground: true,
  });

  /**
   * A conversa está ABERTA na minha tela agora?
   *
   * O lado é decidido pelo `atendendo` que vem do servidor, e não por adivinhação: do lado de quem
   * atende dá para comparar o id da janela aberta; do lado de quem pede, a conversa é uma só e
   * basta saber se o painel está aberto e não minimizado.
   */
  const naTela = (n: { conversationId: number; atendendo: boolean }) =>
    n.atendendo
      ? n.conversationId === atendimento?.conversationId
      : chatAberto && !minimizado;

  const somar = (itens: { naoLidas: number }[]) => itens.reduce((t, n) => t + n.naoLidas, 0);
  const fora = (naoLidas ?? []).filter((n) => !naTela(n));
  const pendentesMinhas = somar(fora.filter((n) => !n.atendendo));
  const pendentesAtendendo = somar(fora.filter((n) => n.atendendo));

  /**
   * O aviso do chat: **bipe + aba piscando**, para mensagem nova E para gente entrando na fila.
   *
   * A fila só pintava um número no botão. Selo é aviso **passivo**: quem está escrevendo num
   * chamado, noutra aba, não olha para o canto da tela — e a pessoa ficava esperando na fila sem
   * que ninguém soubesse, que é o mesmo buraco que o aviso de mensagem fechou do outro lado.
   *
   * Os dois entram no MESMO alerta de propósito (ver o hook): a aba é um recurso único, e dois
   * alertas disputando o título fariam a frase alternar entre dois assuntos.
   */
  useAvisoDoChat({
    mensagensFora: pendentesMinhas + pendentesAtendendo,
    mensagensNaTela: somar((naoLidas ?? []).filter(naTela)),
    fila: fila?.length ?? 0,
  });

  useAcaoFlutuante(
    user
      ? {
          id: "chat-suporte",
          rotulo: "Chat de suporte",
          ordem: 10,
          icone: <MessageCircle size={20} />,
          badge: pendentesMinhas,
          onClick: () => {
            setChatAberto(true);
            setMinimizado(false);
          },
        }
      : null,
  );

  /**
   * **Histórico** — as conversas de que EU participei, para reler.
   *
   * Vale para os dois papéis (a consulta é escopada pelo próprio usuário), e por isso **não é
   * gateada por permissão**: quem pede vê os seus atendimentos, quem atende vê os que atendeu.
   * Gatear pela permissão de ATENDER esconderia de quem pediu ajuda a releitura da própria
   * conversa — e é dela que ele precisa para lembrar o que o suporte respondeu.
   *
   * ⚠️ Dentro dela, **marcar/desmarcar** (que governa a retenção) segue só para quem atende — ver
   * `podeMarcar` em `HistoricoConversas`.
   */
  useAcaoFlutuante(
    user
      ? {
          id: "historico-conversas",
          rotulo: "Histórico de conversas",
          ordem: 30,
          icone: <History size={20} />,
          onClick: () => setHistoricoAberto(true),
        }
      : null,
  );

  /* `null` (e não desabilitada) quando não atende: quem não é do suporte não precisa saber que a
     fila existe. Desabilitado é para o que existe e está fora do ar. */
  /**
   * O selo do painel soma **fila + mensagens não lidas dos meus atendimentos**.
   *
   * São duas coisas, e o número é um só de propósito: o botão responde "quantas pessoas estão
   * esperando por você", e as duas maneiras de alguém esperar levam ao MESMO lugar (o painel, que
   * separa as duas logo na abertura). Dois seles no mesmo botão não cabem, e escolher só um deixaria
   * o outro invisível — foi o que aconteceu até aqui: só a fila contava, e quem já tinha sido aceito
   * podia escrever à vontade sem nada mudar na tela do atendente. O rótulo (hover) diz a divisão.
   */
  const esperando = (fila?.length ?? 0) + pendentesAtendendo;
  const partesDoSelo = [
    fila?.length ? `${fila.length} na fila` : null,
    pendentesAtendendo ? contar(pendentesAtendendo, "mensagem nova", "mensagens novas") : null,
  ].filter(Boolean);

  useAcaoFlutuante(
    user && podeAtender
      ? {
          id: "fila-atendimento",
          rotulo: partesDoSelo.length
            ? `Painel de atendimento — ${partesDoSelo.join(" · ")}`
            : "Painel de atendimento",
          ordem: 20,
          icone: <Headphones size={20} />,
          classe: "bg-violet-600 text-white hover:bg-violet-700",
          badge: esperando,
          onClick: () => setFilaAberta(true),
        }
      : null,
  );

  if (!user) return null;

  return (
    <>
      {chatAberto && (
        <ChatBoxWithQueue
          onClose={() => setChatAberto(false)}
          minimized={minimizado}
          onToggleMinimize={() => setMinimizado((m) => !m)}
          className="shadow-2xl"
        />
      )}

      {historicoAberto && (
        <HistoricoConversas aberto onFechar={() => setHistoricoAberto(false)} />
      )}

      {filaAberta && (
        <OperatorPanel
          isOpen={filaAberta}
          onClose={() => setFilaAberta(false)}
          onChatAccepted={(conversationId, queueId, userName) => {
            setFilaAberta(false);
            setAtendimento({ conversationId, queueId, userName });
          }}
        />
      )}

      {atendimento && (
        <AdminChatView
          conversationId={atendimento.conversationId}
          queueId={atendimento.queueId}
          userName={atendimento.userName}
          onClose={() => setAtendimento(null)}
          onComplete={() => setAtendimento(null)}
        />
      )}
    </>
  );
}
