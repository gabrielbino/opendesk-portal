import { useEffect, useRef, useState } from "react";

import { tocarBipe } from "./useAlertSound";
import { useTabAlert } from "./useTabAlert";
import { PRIORIDADE_ALERTA, existeAlertaAcimaDe } from "./useAlertaPrioritario";

/**
 * **Aviso de mensagem nova** no chat — bipe + alerta na aba, para os dois lados da conversa.
 *
 * Vale igual para quem pede atendimento e para quem atende: chat que só avisa um dos lados faz a
 * conversa morrer esperando resposta que já chegou.
 *
 * ─── Quando avisa ──────────────────────────────────────────────────────────────────────────────
 * Só quando a mensagem é **de outra pessoa** e o usuário **não está olhando** — chat fechado,
 * minimizado ou aba em segundo plano. Bipar com a conversa aberta na frente seria ruído, e é o
 * jeito mais rápido de o operador desligar o som do navegador e perder todos os avisos seguintes.
 *
 * O bipe é **único** por chegada (`tocarBipe`), não o repetido do `useAlertSound`: aquele é para
 * condição que persiste (integração travada), este para evento que acontece e passa. Já a ABA
 * segue piscando enquanto houver não lida — é o que a pessoa vê quando volta de outra tela.
 */
export interface UseAvisoDeMensagem {
  /** Quantas mensagens chegaram sem o usuário ver. Zera quando ele olha. */
  naoLidas: number;
}

/**
 * Azul do chat no favicon — diferencia do âmbar do CFV e do vermelho dos travados.
 *
 * Exportado para o `useAvisoDoChat` (o aviso com a janela fechada) pintar a aba da MESMA cor:
 * são dois caminhos para o mesmo recado, e duas cores diriam que são coisas diferentes.
 */
export const FAVICON_CHAT = { fill: "#2563eb", stroke: "#1e40af" }; // blue-600 / blue-800

export function useAvisoDeMensagem({
  mensagens,
  meuId,
  aberto,
  rotuloAba = "💬 Nova mensagem",
}: {
  /** Mensagens da conversa, em qualquer ordem — o hook olha o maior id. */
  mensagens: readonly { id: number; senderId: number }[];
  meuId: number | undefined;
  /** O chat está aberto e à vista? (fechado ou minimizado = false) */
  aberto: boolean;
  rotuloAba?: string;
}): UseAvisoDeMensagem {
  const [naoLidas, setNaoLidas] = useState(0);
  /**
   * Maior id JÁ VISTO. `null` até a primeira carga.
   *
   * ⚠️ A primeira carga nunca alerta: ela traz o histórico inteiro, e sem esta guarda abrir o
   * portal com 30 mensagens antigas dispararia um bipe e a aba piscando por mensagem que a pessoa
   * já leu ontem.
   */
  const ultimoVisto = useRef<number | null>(null);
  /** Aba em primeiro plano? Mensagem que chega com a aba escondida precisa avisar. */
  const [abaVisivel, setAbaVisivel] = useState(
    () => typeof document === "undefined" || !document.hidden,
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    const aoTrocar = () => setAbaVisivel(!document.hidden);
    document.addEventListener("visibilitychange", aoTrocar);
    return () => document.removeEventListener("visibilitychange", aoTrocar);
  }, []);

  const olhando = aberto && abaVisivel;

  useEffect(() => {
    if (mensagens.length === 0) return;
    const maiorId = mensagens.reduce((a, m) => (m.id > a ? m.id : a), 0);

    if (ultimoVisto.current == null) {
      ultimoVisto.current = maiorId; // carga inicial: marca o ponto de partida, sem alertar
      return;
    }
    if (maiorId <= ultimoVisto.current) return;

    const novasDeOutros = mensagens.filter(
      (m) => m.id > ultimoVisto.current! && m.senderId !== meuId,
    ).length;
    ultimoVisto.current = maiorId;

    if (novasDeOutros === 0) return; // eco da minha própria mensagem
    if (olhando) return; // já está lendo

    /* Alarme mais urgente tocando (pedido travado, CFV) fica com o som sozinho: dois alertas
       sobrepostos viram um ruído do qual não se distingue nenhum. A contagem sobe do mesmo jeito,
       e a aba volta a piscar a mensagem assim que o alarme de cima sair. */
    if (!existeAlertaAcimaDe(PRIORIDADE_ALERTA.mensagem)) tocarBipe();
    setNaoLidas((n) => n + novasDeOutros);
  }, [mensagens, meuId, olhando]);

  /* Olhar a conversa zera o contador — é o gesto que significa "li". */
  useEffect(() => {
    if (olhando) setNaoLidas(0);
  }, [olhando]);

  /* Prioridade mais baixa da escala: um pedido travado toma a aba deste alerta, nunca o contrário. */
  useTabAlert(naoLidas > 0, rotuloAba, FAVICON_CHAT, PRIORIDADE_ALERTA.mensagem);

  return { naoLidas };
}
