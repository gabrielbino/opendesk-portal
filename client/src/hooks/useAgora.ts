import { useEffect, useState } from "react";

/**
 * "Agora" (ms) que se atualiza sozinho a cada `intervaloMs` — para contagens regressivas e relógios
 * em tela. UM intervalo por tela: a página chama o hook e passa o valor aos cards, em vez de cada
 * card manter o seu (40 cards = 40 timers desencontrados, cada um re-renderizando por conta própria).
 */
export function useAgora(intervaloMs = 1000): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), intervaloMs);
    return () => clearInterval(id);
  }, [intervaloMs]);
  return agora;
}
