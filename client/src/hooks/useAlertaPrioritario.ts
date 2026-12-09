import { useEffect, useReducer, useRef } from "react";

/**
 * **Quem manda na aba e no som quando há mais de um alerta ao mesmo tempo.**
 *
 * O portal tem alertas que disputam os MESMOS dois recursos globais — o título/favicon da aba e o
 * áudio. Dois `useTabAlert` ativos juntos piscam mensagens diferentes no mesmo título, e ao
 * desmontar cada um restaura um valor que o outro já tinha trocado: a aba fica com o texto errado.
 *
 * Aqui há um árbitro: cada alerta se declara ativo com uma **prioridade**, e só o vencedor pinta.
 * Quando o de cima some, o de baixo assume sozinho, sem ninguém precisar saber do outro.
 *
 * ⚠️ Registro em módulo, fora do React, de propósito: os alertas vivem em pontos distantes da
 * árvore (o overlay global e o painel do chat, que nem sempre está montado). Um contexto obrigaria
 * todo mundo a ficar dentro de um provedor comum — e o primeiro que ficasse de fora voltaria a
 * brigar pelo título em silêncio.
 */

/**
 * Ordem de precedência. **Maior vence.**
 *
 * A escala segue a urgência operacional, não a ordem de chegada: pedido travado é dinheiro parado
 * e tem hora para ser resolvido; mensagem de chat espera. Se os dois acontecerem juntos, a aba
 * mostra o pedido travado.
 */
export const PRIORIDADE_ALERTA = {
  /** Mensagem nova no chat de suporte. */
  mensagem: 10,
  /** Layout sem pedidos (CFV). */
  cfv: 20,
  /** Pedido cortado numa política monitorada (Pedidos Cortados). Acontecimento a tratar no dia,
      mas não é a operação parada que um pedido travado é. */
  cortes: 25,
  /** Pedido travado no ERP — o mais severo. */
  travados: 30,
} as const;

interface Inscricao {
  id: number;
  prioridade: number;
}

let proximoId = 1;
const ativos = new Map<number, Inscricao>();
const ouvintes = new Set<() => void>();

const avisar = () => ouvintes.forEach((f) => f());

/** Id do alerta que deve pintar agora: maior prioridade e, no empate, o mais antigo. */
function vencedor(): number | null {
  let escolhido: Inscricao | null = null;
  /* `Array.from` e não `for…of` sobre o Map: o alvo do TS do projeto não faz downlevel de
     iteradores, e o `for…of` direto não compila. */
  for (const a of Array.from(ativos.values())) {
    if (!escolhido || a.prioridade > escolhido.prioridade || (a.prioridade === escolhido.prioridade && a.id < escolhido.id)) {
      escolhido = a;
    }
  }
  return escolhido?.id ?? null;
}

/**
 * Existe algum alerta ativo ACIMA desta prioridade?
 *
 * Para o alerta pontual (o bipe de mensagem nova, que toca e passa): tocar por cima do alarme de
 * pedido travado só embaralharia os dois sons.
 */
export function existeAlertaAcimaDe(prioridade: number): boolean {
  return Array.from(ativos.values()).some((a) => a.prioridade > prioridade);
}

/**
 * Declara um alerta ativo e diz se é ELE quem deve pintar a aba / tocar o som agora.
 *
 * Devolve `false` quando está ativo mas perdeu para um mais urgente — o alerta continua existindo
 * na tela dele, só não toma a aba.
 */
export function useAlertaPrioritario(ativo: boolean, prioridade: number): boolean {
  const idRef = useRef(0);
  if (idRef.current === 0) idRef.current = proximoId++;
  const [, redesenhar] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    ouvintes.add(redesenhar);
    return () => {
      ouvintes.delete(redesenhar);
    };
  }, []);

  useEffect(() => {
    const id = idRef.current;
    if (ativo) ativos.set(id, { id, prioridade });
    else ativos.delete(id);
    avisar();
    return () => {
      /* Desmontar SEM limpar deixaria um alerta fantasma vencendo para sempre — e a aba presa
         piscando uma mensagem de algo que já saiu da tela. */
      if (ativos.delete(id)) avisar();
    };
  }, [ativo, prioridade]);

  return ativo && vencedor() === idRef.current;
}
