import { useEffect, useRef, useState } from "react";

import { contar } from "@/lib/plural";
import { tocarBipe } from "./useAlertSound";
import { useTabAlert } from "./useTabAlert";
import { FAVICON_CHAT } from "./useAvisoDeMensagem";
import { PRIORIDADE_ALERTA, existeAlertaAcimaDe } from "./useAlertaPrioritario";

/**
 * **O aviso do chat com a janela FECHADA** — bipe + aba piscando, para tudo que espera por mim.
 *
 * Irmão do `useAvisoDeMensagem`, que só funciona com a conversa montada na tela: fechada a janela,
 * não há o que consultar. Aqui a fonte são as contagens do servidor, que não precisam de janela
 * aberta — só do portal aberto em alguma aba.
 *
 * ⚠️ **Um alerta só para o chat inteiro**, e não um por assunto. Título e favicon da aba são
 * recursos ÚNICOS: dois alertas ativos juntos disputariam o mesmo título e a pessoa leria ora um,
 * ora outro (foi o que criou o `useAlertaPrioritario`). Então as duas coisas que esperam por alguém
 * — mensagem nova e gente na fila — entram na MESMA contagem e a frase da aba nomeia as duas.
 */

export interface AvisoDoChat {
  /** Não-lidas em conversas **fora da tela** — sempre contam. */
  mensagensFora: number;
  /** Não-lidas em conversa aberta: só contam com a **aba escondida**, quando ninguém lê. */
  mensagensNaTela?: number;
  /**
   * Gente esperando na fila, para quem atende.
   *
   * Conta **sempre**, inclusive com o painel aberto: quem está na fila não foi atendido por alguém
   * ter olhado a lista, e o alerta some sozinho quando a fila zera (alguém aceitou ou desistiu).
   */
  fila?: number;
}

/** "💬 2 mensagens novas · 1 pessoa na fila" — a aba diz O QUE espera, não só que algo espera. */
function frasePara(mensagens: number, fila: number): string {
  const partes = [
    mensagens > 0 ? contar(mensagens, "mensagem nova", "mensagens novas") : null,
    fila > 0 ? `${contar(fila, "pessoa", "pessoas")} na fila` : null,
  ].filter(Boolean);
  /* Ícone pelo que há de mais urgente na frase: fone quando é só fila (ninguém escreveu ainda),
     balão quando há conversa esperando resposta. */
  const icone = mensagens > 0 ? "💬" : "🎧";
  return `${icone} ${partes.join(" · ")}`;
}

export function useAvisoDoChat({ mensagensFora, mensagensNaTela = 0, fila = 0 }: AvisoDoChat): void {
  /* Aba em primeiro plano? Mensagem que chega com a aba escondida precisa avisar mesmo com a
     conversa aberta atrás — a janela está aberta, mas não há ninguém olhando. */
  const [abaVisivel, setAbaVisivel] = useState(
    () => typeof document === "undefined" || !document.hidden,
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    const aoTrocar = () => setAbaVisivel(!document.hidden);
    document.addEventListener("visibilitychange", aoTrocar);
    return () => document.removeEventListener("visibilitychange", aoTrocar);
  }, []);

  const mensagens = abaVisivel ? mensagensFora : mensagensFora + mensagensNaTela;
  const total = mensagens + fila;

  /**
   * Total já visto. `null` até a primeira resposta.
   *
   * ⚠️ A primeira leitura nunca bipa: ela traz o acumulado, e abrir o portal com três mensagens de
   * ontem dispararia som por coisa que a pessoa já sabe. O bipe é para o que **mudou agora**, por
   * isso ele olha o AUMENTO — enquanto a ABA pisca pelo estado, que é o que se vê ao voltar.
   */
  const anteriorRef = useRef<number | null>(null);

  useEffect(() => {
    const anterior = anteriorRef.current;
    anteriorRef.current = total;
    if (anterior == null || total <= anterior) return;
    /* Alarme mais urgente tocando (pedido travado, CFV) fica com o som sozinho: dois alertas
       sobrepostos viram um ruído do qual não se distingue nenhum. A aba continua contando. */
    if (!existeAlertaAcimaDe(PRIORIDADE_ALERTA.mensagem)) tocarBipe();
  }, [total]);

  /* A aba pisca enquanto HOUVER pendência — não só no instante da chegada: é o que a pessoa vê
     quando volta de outra tela, minutos depois. */
  useTabAlert(total > 0, frasePara(mensagens, fila), FAVICON_CHAT, PRIORIDADE_ALERTA.mensagem);
}
