import { useCallback, useEffect, useRef, useState } from "react";

import { trpc } from "@/lib/trpc";
import {
  INTERVALO_CONVERSA,
  PARAR_DE_DIGITAR,
  REAVISO_DIGITANDO,
} from "@/components/chat/intervalos";

/**
 * **O estado de uma conversa do chat**: histórico, mensagens novas, quem está digitando e o
 * "carregar mais".
 *
 * Existe porque os dois painéis — o de quem pede (`ChatBoxWithQueue`) e o de quem atende
 * (`AdminChatView`) — tinham o MESMO bloco copiado: carga inicial, polling, deduplicação por id e
 * o acompanhamento do último timestamp. Duas cópias de uma lógica sutil é como uma delas ganha uma
 * correção e a outra não — foi exatamente o que aconteceu com o `lastMessageTimestamp > 0` no
 * `enabled`, que existia nas duas e era armadilha nas duas.
 */

/** Uma mensagem como a API entrega. */
export interface MensagemChat {
  id: number;
  conversationId: number;
  senderId: number;
  senderName: string;
  senderRole: "user" | "operator" | "admin" | "system";
  content: string;
  messageType: "text" | "file" | "image" | "system";
  attachmentUrl?: string;
  attachmentName?: string;
  isEdited: boolean;
  isDeleted: boolean;
  createdAt: number;
}

/**
 * Quantas mensagens por página. 50 cobre com folga uma conversa de atendimento inteira, então o
 * "carregar mais" é a exceção — mas ele precisa existir: sem ele a conversa era **cortada em
 * silêncio**, sem nada na tela dizendo que havia mais acima.
 */
const POR_PAGINA = 50;

export interface UseMensagensDaConversa {
  mensagens: MensagemChat[];
  /** Quem está digitando (já sem o próprio usuário). */
  digitando: { userId: number; userName: string }[];
  carregando: boolean;
  /** Há mensagens mais antigas para buscar? */
  temMais: boolean;
  carregarMais: () => void;
  carregandoMais: boolean;
  /**
   * Acrescenta o que ACABEI de enviar, sem esperar o polling — a própria mensagem tem de aparecer
   * no instante do Enter.
   */
  registrarEnviadas: (novas: MensagemChat[]) => void;
  /** Chame a cada tecla: avisa o outro lado e **reavisa** enquanto a pessoa continua escrevendo. */
  avisarQueDigito: () => void;
  /** Encerra o aviso na hora (ao enviar). */
  pararDeDigitar: () => void;
}

export function useMensagensDaConversa(
  conversationId: number | undefined,
  /** Enquanto falso, nada é consultado (conversa fechada, atendimento não iniciado). */
  ativo: boolean,
  meuId: number | undefined,
): UseMensagensDaConversa {
  const [mensagens, setMensagens] = useState<MensagemChat[]>([]);
  const [ultimoInstante, setUltimoInstante] = useState(0);
  const [temMais, setTemMais] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  /* Ids já exibidos. Ref, não estado: serve só para deduplicar, e derivá-lo da lista a cada poll
     obrigaria a ler `mensagens` dentro dos efeitos (e a recriá-los a cada mensagem). */
  const idsConhecidosRef = useRef<Set<number>>(new Set());

  const ligado = Boolean(conversationId) && ativo;
  const utils = trpc.useUtils();

  const { data: iniciais, isLoading: carregando } = trpc.chat.getMessages.useQuery(
    { conversationId: conversationId!, limit: POR_PAGINA },
    { enabled: ligado },
  );

  /**
   * Polling da conversa: mensagens novas **e** quem digita, numa chamada só (`chat.novidades`).
   *
   * ⚠️ Sem `ultimoInstante > 0` no `enabled`. A condição parecia inofensiva e era armadilha: numa
   * conversa ainda sem mensagem o instante fica 0, o polling **nunca começava** e a tela ficava
   * muda até alguém escrever. Só não acontecia porque aceitar o atendimento insere a mensagem de
   * sistema — ou seja, dependia de um detalhe de outro lugar. Com `afterTimestamp: 0` vem tudo, e a
   * deduplicação por id resolve.
   */
  const { data: novidades } = trpc.chat.novidades.useQuery(
    { conversationId: conversationId!, afterTimestamp: ultimoInstante },
    {
      enabled: ligado,
      refetchInterval: INTERVALO_CONVERSA,
      /**
       * ⚠️ **Segura o dado anterior enquanto a chave muda.** O cursor (`afterTimestamp`) faz parte
       * da chave, então toda mensagem nova cria uma consulta NOVA — e uma consulta nova nasce sem
       * dado. Sem isto, o "está digitando" **pisca para fora** a cada mensagem trocada, que é
       * justamente quando ele mais importa: no meio da conversa.
       */
      placeholderData: (anterior) => anterior,
    },
  );

  /* Trocar de conversa zera tudo — sem isto a lista da conversa anterior apareceria por um instante
     na nova, com o instante de corte errado por baixo. Declarado ANTES dos efeitos que preenchem:
     se os dois disparassem no mesmo commit, a limpeza apagaria o que acabou de chegar. */
  useEffect(() => {
    setMensagens([]);
    setUltimoInstante(0);
    setTemMais(false);
    idsConhecidosRef.current = new Set();
  }, [conversationId]);

  /* Carga inicial: substitui a lista e define o instante de corte do polling. */
  useEffect(() => {
    if (!iniciais) return;
    idsConhecidosRef.current = new Set((iniciais as MensagemChat[]).map((m) => m.id));
    setMensagens(iniciais as MensagemChat[]);
    /* Página cheia = pode haver mais acima. Não é certeza (o total pode ser exatamente 50), e é
       por isso que o botão some quando uma busca volta com menos que a página. */
    setTemMais(iniciais.length === POR_PAGINA);
    const ultima = iniciais[iniciais.length - 1];
    if (ultima) setUltimoInstante(ultima.createdAt);
  }, [iniciais]);

  /**
   * **A ÚNICA porta de entrada da lista** — o polling e o que eu acabei de enviar passam pela
   * mesma função.
   *
   * 🐛 Eram duas portas, e só uma deduplicava. O `registrarEnviadas` acrescentava direto, sem
   * conferir se a mensagem já estava na lista — e ela podia estar: entre o servidor gravar e a
   * `mutateAsync` devolver, o polling de 3s roda e traz a mensagem recém-criada. Quando isso
   * acontecia, a MINHA mensagem aparecia **duas vezes na minha tela** (com o mesmo id, o mesmo
   * horário), e só na minha — do outro lado, que só recebe pelo polling, chegava uma. Corrida de
   * milissegundos: bastava o poll cair na janela do envio, o que é mais provável na primeira
   * mensagem, logo depois de a conversa abrir.
   *
   * ⚠️ O cursor é avançado **fora** do `setMensagens`. Chamar um `setState` de dentro da função
   * atualizadora de outro é padrão não suportado pelo React: o atualizador pode ser reexecutado
   * (StrictMode reexecuta) e tem de ser puro. Aqui a lista conhecida vem de uma ref, que é lida
   * sem depender de render.
   */
  const acrescentar = useCallback((novas: MensagemChat[]) => {
    if (novas.length === 0) return;
    const inéditas = novas.filter((m) => !idsConhecidosRef.current.has(m.id));
    /* Tudo já conhecido: nem lista nem cursor se mexem. Recuar o cursor para o instante de uma
       mensagem que o poll já trouxe faria a próxima consulta rebuscar o que ela já tinha. */
    if (inéditas.length === 0) return;
    for (const m of inéditas) idsConhecidosRef.current.add(m.id);
    /* Ordenado por instante: na mesma corrida acima, a resposta do outro lado pode chegar pelo
       poll ANTES de a minha resolver, e um append cego deixaria as duas fora de ordem na tela. */
    setMensagens((atuais) =>
      [...atuais, ...inéditas].sort((a, b) => a.createdAt - b.createdAt || a.id - b.id),
    );
    setUltimoInstante(inéditas[inéditas.length - 1]!.createdAt);
  }, []);

  /* Novas do polling. */
  useEffect(() => {
    acrescentar((novidades?.mensagens as MensagemChat[] | undefined) ?? []);
  }, [novidades, acrescentar]);

  const registrarEnviadas = acrescentar;

  /* ─── Avisar que estou digitando ─────────────────────────────────────────────────────────────
     Mora aqui, e não nos componentes, pelo mesmo motivo do resto: os dois painéis tinham a MESMA
     mecânica copiada (estado `isTyping` + timeout), e a correção abaixo só teria chegado a um. */
  const avisoDigitando = trpc.chat.updateTyping.useMutation();
  const ultimoAvisoRef = useRef(0);
  const pararTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Chamado a cada tecla. **Reavisa** enquanto a pessoa continua escrevendo.
   *
   * 🐛 Antes o aviso saía UMA vez, no primeiro caractere (`if (!isTyping)`), e o servidor só
   * considera "digitando" por 5s a partir do último aviso: num texto longo — justamente quando
   * avisar importa — o indicador do outro lado sumia no quinto segundo e não voltava.
   */
  const avisarQueDigito = useCallback(() => {
    if (!conversationId || !ativo) return;
    const agora = Date.now();
    if (agora - ultimoAvisoRef.current > REAVISO_DIGITANDO) {
      ultimoAvisoRef.current = agora;
      avisoDigitando.mutate({ conversationId, isTyping: true });
    }
    if (pararTimeoutRef.current) clearTimeout(pararTimeoutRef.current);
    pararTimeoutRef.current = setTimeout(() => {
      ultimoAvisoRef.current = 0;
      avisoDigitando.mutate({ conversationId, isTyping: false });
    }, PARAR_DE_DIGITAR);
  }, [conversationId, ativo, avisoDigitando]);

  /** Parar AGORA — usado ao enviar: a mensagem chegou, não há mais o que anunciar. */
  const pararDeDigitar = useCallback(() => {
    if (pararTimeoutRef.current) clearTimeout(pararTimeoutRef.current);
    ultimoAvisoRef.current = 0;
    if (conversationId) avisoDigitando.mutate({ conversationId, isTyping: false });
  }, [conversationId, avisoDigitando]);

  /* Sair da tela no meio de uma frase deixaria o "está digitando" aceso do outro lado até a janela
     de 5s expirar — curto, mas é ruído que não custa nada evitar. */
  useEffect(() => () => {
    if (pararTimeoutRef.current) clearTimeout(pararTimeoutRef.current);
  }, []);

  /** Busca a página anterior e a coloca ANTES do que já está na tela. */
  const carregarMais = useCallback(async () => {
    const maisAntiga = mensagens[0];
    if (!conversationId || !maisAntiga || carregandoMais) return;
    setCarregandoMais(true);
    try {
      const anteriores = (await utils.chat.getMessages.fetch({
        conversationId,
        limit: POR_PAGINA,
        before: maisAntiga.createdAt,
      })) as MensagemChat[];
      setTemMais(anteriores.length === POR_PAGINA);
      if (anteriores.length > 0) {
        setMensagens((atuais) => {
          const conhecidas = new Set(atuais.map((m) => m.id));
          return [...anteriores.filter((m) => !conhecidas.has(m.id)), ...atuais];
        });
      }
    } finally {
      setCarregandoMais(false);
    }
  }, [conversationId, mensagens, carregandoMais, utils]);

  return {
    mensagens,
    digitando: (novidades?.digitando ?? []).filter((t) => t.userId !== meuId),
    carregando,
    temMais,
    carregarMais,
    carregandoMais,
    registrarEnviadas,
    avisarQueDigito,
    pararDeDigitar,
  };
}
