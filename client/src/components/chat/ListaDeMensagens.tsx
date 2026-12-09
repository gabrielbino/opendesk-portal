import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CheckCheck, Loader2, MessageCircle } from "lucide-react";
import { format, isSameYear, isToday, isYesterday } from "date-fns";
import { ptBR } from "date-fns/locale";

import { cn } from "@/lib/utils";
import { plural } from "@/lib/plural";
import { Button } from "@/components/ui/button";
import { UserAvatarById } from "@/components/UserAvatar";
import MensagemImagem from "@/components/chat/MensagemImagem";
import { agruparPorDia, mesmoGrupo } from "@shared/chatMensagens";
import type { MensagemChat } from "@/hooks/useMensagensDaConversa";

/**
 * **A conversa, desenhada** — balões, avatares, imagens, "está digitando" e o "carregar anteriores".
 *
 * Os dois painéis de chat tinham este bloco COPIADO (uns 60 linhas cada, diferindo só na cor do
 * balão próprio), e o Histórico precisaria de uma terceira cópia. Como já aconteceu com o estado da
 * conversa, três cópias de uma mesma tela é o caminho mais curto para uma delas parar de receber
 * correção — e aqui as correções são visíveis: quebra de linha, imagem, rolagem.
 *
 * ⚠️ **Ele é o contêiner que ROLA**, não um bloco solto dentro de um `div` rolável de cada tela.
 * As três telas repetiam `min-h-0 flex-1 overflow-y-auto overscroll-contain` em volta dele, e quem
 * decide a rolagem (colar no fim, não pular ao carregar as antigas) é este componente — ficava
 * mandando num elemento que não era dele. Agora o viewport é o próprio componente: a tela só diz
 * onde ele fica e quanto respira (`className`).
 *
 * Só desenha: quem busca, pagina e avisa que digita é `useMensagensDaConversa`; quando duas
 * mensagens formam um bloco e quando entra um separador de dia é `@shared/chatMensagens`.
 */

/** Altura máxima de uma mensagem antes de ela ser dobrada (px) — ~12 linhas de `text-sm`. */
const ALTURA_MAXIMA_TEXTO = 240;

/**
 * Distância do fim (px) em que a conversa ainda conta como "estou acompanhando".
 *
 * Abaixo disso, mensagem nova rola sozinha; acima, não — quem subiu para reler algo não pode ser
 * arrastado de volta para o rodapé porque o outro lado escreveu nesse instante.
 */
const PERTO_DO_FIM = 80;

/** "Hoje" · "Ontem" · "12 de setembro" — o ano só entra quando ele não é o corrente. */
function rotuloDoDia(instante: number): string {
  const data = new Date(instante);
  if (isToday(data)) return "Hoje";
  if (isYesterday(data)) return "Ontem";
  if (isSameYear(data, new Date())) return format(data, "d 'de' MMMM", { locale: ptBR });
  return format(data, "d 'de' MMMM 'de' yyyy", { locale: ptBR });
}

/**
 * O texto de uma mensagem, **dobrado quando é longo demais**.
 *
 * Uma mensagem de mil caracteres ocupava a área de leitura inteira e empurrava toda a conversa para
 * fora da tela — quem recebia precisava rolar às cegas para achar onde ela terminava. Aqui ela para
 * em ~12 linhas com um "ver mais", como em qualquer app de mensagem.
 *
 * ⚠️ A decisão de dobrar é **medida, não estimada por número de caracteres**: a mesma mensagem ocupa
 * o dobro de linhas num celular de 375px, e contar caracteres erraria nos dois sentidos.
 */
function TextoDaMensagem({ texto }: { texto: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [transborda, setTransborda] = useState(false);
  const [aberto, setAberto] = useState(false);

  /* Mede depois de pintar, e **remede quando a largura muda** (girar o celular, redimensionar a
     janela): o que cabia em 12 linhas no desktop passa a não caber no toque. */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setTransborda(el.scrollHeight > ALTURA_MAXIMA_TEXTO + 1);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, [texto]);

  return (
    /* Um item só na linha do balão: é o que deixa a hora subir para o lado do texto curto (o
       balão fica do tamanho de "ok 14:12", não de uma linha inteira) e descer para a linha
       seguinte quando o texto é longo. */
    <div className="min-w-0">
      <p
        ref={ref}
        /* `whitespace-pre-wrap` preserva as quebras que a pessoa digitou (Shift+Enter);
           `overflow-wrap: anywhere` quebra a palavra gigante SEM deixá-la ditar a largura mínima do
           balão — é o que `break-words` não faz, e por isso um "kkkkk…" sem espaços esticava o balão
           inteiro antes de quebrar. */
        className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]"
        style={aberto ? undefined : { maxHeight: ALTURA_MAXIMA_TEXTO, overflow: "hidden" }}
      >
        {texto}
      </p>
      {transborda && (
        /* Dentro do balão e discreto: é um controle da mensagem, não uma ação da conversa. */
        <button
          type="button"
          onClick={() => setAberto((v) => !v)}
          className="mt-1 text-xs font-medium underline underline-offset-2 opacity-80 hover:opacity-100"
        >
          {aberto ? "Ver menos" : "Ver mais"}
        </button>
      )}
    </div>
  );
}

export interface ListaDeMensagensProps {
  mensagens: MensagemChat[];
  /** Para saber qual balão é meu (fica à direita, com a cor de destaque). */
  meuId: number | undefined;
  carregando?: boolean;
  /** Quem está digitando, já sem mim. */
  digitando?: { userId: number; userName: string }[];
  temMais?: boolean;
  carregandoMais?: boolean;
  onCarregarMais?: () => void;
  /** Cor do balão próprio — é o que distingue o painel de quem pede do de quem atende. */
  classePropria?: string;
  /** Cor do avatar de quem NÃO sou eu (o atendente usa um tom próprio). */
  classeAvatarOutro?: string;
  /** Texto do estado vazio — muda conforme quem está olhando. */
  vazio?: string;
  /** Onde ele fica e quanto respira: `flex-1`, `p-3`, altura mínima. A rolagem já vem pronta. */
  className?: string;
}

export default function ListaDeMensagens({
  mensagens,
  meuId,
  carregando,
  digitando = [],
  temMais,
  carregandoMais,
  onCarregarMais,
  classePropria = "bg-primary text-primary-foreground",
  classeAvatarOutro = "bg-muted text-foreground",
  vazio = "Nenhuma mensagem ainda",
  className,
}: ListaDeMensagensProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  /**
   * Rola para o fim quando chega mensagem — com duas exceções, as duas medidas aqui porque só este
   * componente sabe o que mudou na lista:
   *  • **carregar as antigas** entra ACIMA, e rolar para baixo ali jogaria o leitor para fora do
   *    trecho que ele acabou de pedir (o sinal é a lista crescer "pelo topo": muda o primeiro id);
   *  • **estar lendo mais acima** — quem subiu para reler não é arrastado de volta ao rodapé.
   */
  const anteriorRef = useRef({ total: 0, primeiroId: 0 });
  const coladoNoFimRef = useRef(true);

  useEffect(() => {
    /* Lista vazia = trocou de conversa (ou ela ainda não chegou). Zerar aqui é o que faz a PRÓXIMA
       abrir no fim: sem isso ela herdaria o "estou lendo lá em cima" e a contagem da anterior, e
       abriria no meio — a conversa de antes é que estava rolada, não esta. */
    if (mensagens.length === 0) {
      anteriorRef.current = { total: 0, primeiroId: 0 };
      coladoNoFimRef.current = true;
      return;
    }
    const el = viewportRef.current;
    if (!el) return;
    const primeiroId = mensagens[0]?.id ?? 0;
    const { total, primeiroId: primeiroAntes } = anteriorRef.current;
    anteriorRef.current = { total: mensagens.length, primeiroId };

    /* Mudou o PRIMEIRO da lista e ela cresceu = entrou gente no topo (carregar anteriores). */
    const cresceuPeloTopo =
      mensagens.length > total && primeiroAntes !== 0 && primeiroId !== primeiroAntes;
    if (cresceuPeloTopo) return;

    /* A 1ª carga cai direto no fim, sem animação: é a posição em que a conversa abre, não um
       movimento que a pessoa precise ver acontecer. */
    const primeiraCarga = total === 0;
    if (!primeiraCarga && !coladoNoFimRef.current) return;
    /* `scrollTo` no PRÓPRIO elemento, nunca `scrollIntoView`: aquele rola todo ancestral rolável
       junto — inclusive a modal em volta, que é `overflow-hidden` e mesmo assim aceita rolagem por
       script, e ficava com o cabeçalho deslizado para fora enquanto a conversa aparecia por cima
       dele. Aqui a rolagem morre dentro do viewport da conversa. */
    el.scrollTo({ top: el.scrollHeight, behavior: primeiraCarga ? "auto" : "smooth" });
    // `digitando` entra no fim e cresce a lista: sem ele o indicador nasce fora da vista.
  }, [mensagens, digitando.length]);

  /* Quem decide se a mensagem nova rola a tela é a POSIÇÃO de quem lê, e ela é lida a cada rolagem
     em vez de medida na hora de rolar: no instante do efeito o conteúdo novo já entrou no DOM e a
     distância do fim já está contaminada por ele. */
  function aoRolar(evento: React.UIEvent<HTMLDivElement>) {
    const el = evento.currentTarget;
    coladoNoFimRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < PERTO_DO_FIM;
  }

  /* Uma classe só para os três estados (carregando, vazio, conversa): o painel não pode encolher e
     crescer conforme a resposta chega. */
  const viewport = cn("min-h-0 flex-1 overflow-y-auto overscroll-contain", className);

  if (carregando) {
    return (
      <div className={cn(viewport, "flex items-center justify-center")}>
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (mensagens.length === 0) {
    return (
      <div
        className={cn(
          viewport,
          "flex flex-col items-center justify-center text-center text-muted-foreground",
        )}
      >
        <MessageCircle className="mb-2 h-10 w-10 opacity-50" />
        <p className="text-sm">{vazio}</p>
      </div>
    );
  }

  return (
    /* Sem `space-y-*`: o espaçamento é decidido POR MENSAGEM (colado dentro do grupo, folgado entre
       grupos), e um espaçamento uniforme do contêiner brigaria com essa decisão. */
    <div ref={viewportRef} onScroll={aoRolar} className={viewport}>
      {/* Sem isto a conversa vinha CORTADA em 50 mensagens, sem nada dizendo que havia mais. */}
      {temMais && onCarregarMais && (
        <div className="mb-3 flex justify-center">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs text-muted-foreground"
            disabled={carregandoMais}
            onClick={onCarregarMais}
          >
            {carregandoMais ? "Carregando…" : "Carregar mensagens anteriores"}
          </Button>
        </div>
      )}

      {agruparPorDia(mensagens).map((dia) => (
        <section key={dia.inicio}>
          {/* Gruda no topo enquanto o dia rola: numa conversa longa, saber "que dia é este que
              estou lendo" sem precisar subir até o separador é metade da orientação. Gruda porque
              é o pai das mensagens DAQUELE dia — pendurado numa mensagem, sumiria com ela. */}
          <div className="sticky top-0 z-10 flex justify-center py-1.5">
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground shadow-sm">
              {rotuloDoDia(dia.inicio)}
            </span>
          </div>

          {dia.mensagens.map((msg, i) => {
            const minha = msg.senderId === meuId;
            /* Agrupamento: mensagens seguidas da mesma pessoa formam um bloco, e só a PRIMEIRA leva
               avatar e nome. Com textos longos é o que devolve a conversa ao leitor — antes cada
               parágrafo repetia avatar e nome, e a tela virava uma coluna de cabeçalhos ao lado dos
               blocos de texto. */
            const emGrupo = mesmoGrupo(dia.mensagens[i - 1], msg);

            /**
             * Mensagem do sistema ("Fulano aceitou o atendimento") não tem dono: vai centralizada,
             * sem avatar nem lado, para não parecer fala de ninguém.
             *
             * 🐛 Era um `Badge`, e o `Badge` é **`whitespace-nowrap w-fit shrink-0`** por
             * identidade — ele existe para rótulos de uma palavra. Com uma frase inteira ("Admin
             * Teste transferiu o atendimento para Felipe Pacheco Ferreira") ele não quebrava, não
             * encolhia e, centralizado, **vazava pelos dois lados do painel**. Não dá para consertar
             * com três overrides: é o componente errado para um texto que cresce. Aqui é um selo
             * próprio, com a mesma linguagem do separador de dia (o outro elemento que não é fala de
             * ninguém) e com teto de largura para quebrar em vez de vazar.
             */
            if (msg.senderRole === "system") {
              return (
                <div key={msg.id} className="my-3 flex justify-center">
                  <span className="max-w-[90%] rounded-md bg-muted px-2.5 py-1 text-center text-[11px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
                    {msg.content}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={msg.id}
                className={cn(
                  "flex gap-2",
                  minha ? "flex-row-reverse" : "flex-row",
                  /* Dentro do grupo as mensagens quase se tocam; entre grupos, respira. */
                  emGrupo ? "mt-0.5" : "mt-3",
                )}
              >
                {/* Avatar só do OUTRO lado: o meu balão já se identifica pela cor e pelo lado, e os
                    40px que ele custava viram largura de texto num celular de 375px. */}
                {!minha &&
                  (emGrupo ? (
                    /* Espaçador da largura do avatar: mantém os balões do grupo alinhados sem
                       repetir a foto (que, repetida, vira uma coluna de bolinhas ao lado de um
                       texto longo). */
                    <span className="w-8 shrink-0" aria-hidden />
                  ) : (
                    <UserAvatarById
                      userId={msg.senderId}
                      name={msg.senderName}
                      className="h-8 w-8 shrink-0"
                      fallbackClassName={cn("bg-none text-xs", classeAvatarOutro)}
                    />
                  ))}
                <div
                  className={cn(
                    /* Mobile-first: 85% num celular de 375px ainda deixa o avatar e a folga
                       visíveis; 70% ali espremia o texto numa coluna estreita e alta. No
                       desktop, 75%. */
                    "min-w-0 max-w-[85%] rounded-2xl px-3 py-2 sm:max-w-[75%]",
                    minha ? classePropria : "bg-muted",
                  )}
                >
                  {/* O nome só aparece no balão do outro, e só na primeira do grupo. */}
                  {!minha && !emGrupo && (
                    <p className="mb-0.5 text-xs font-medium opacity-70">{msg.senderName}</p>
                  )}
                  {/*
                    Hora e recibo na MESMA linha do texto quando cabem, como em qualquer app de
                    mensagem: eles ocupavam uma linha inteira embaixo de cada balão, e numa conversa
                    de respostas curtas ("ok", "sim") isso é mais altura de metadado do que de
                    conversa — cada mensagem de duas letras custava três linhas de tela.
                    `flex-wrap` faz a hora descer sozinha quando o texto ocupa a largura toda.
                  */}
                  <div className="flex flex-wrap items-end justify-end gap-x-2">
                    {msg.messageType === "image" && msg.attachmentUrl ? (
                      <MensagemImagem url={msg.attachmentUrl} nome={msg.attachmentName} />
                    ) : (
                      <TextoDaMensagem texto={msg.content} />
                    )}
                    <span className="flex shrink-0 items-center gap-1 text-[11px] leading-5 tabular-nums opacity-70">
                      {format(new Date(msg.createdAt), "HH:mm", { locale: ptBR })}
                      {minha && <CheckCheck className="h-3 w-3" />}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      ))}

      {digitando.length > 0 && (
        <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <div className="flex gap-1">
            <span className="animate-bounce">.</span>
            <span className="animate-bounce delay-100">.</span>
            <span className="animate-bounce delay-200">.</span>
          </div>
          {/* `plural` (e não `contar`): o "número" aqui são os nomes, não um algarismo. */}
          <span className="min-w-0 truncate">
            {digitando.map((t) => t.userName).join(", ")}{" "}
            {plural(digitando.length, "está digitando", "estão digitando")}
          </span>
        </div>
      )}
    </div>
  );
}
