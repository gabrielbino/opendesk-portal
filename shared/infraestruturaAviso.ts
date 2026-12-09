/**
 * **Infraestrutura → Monitoramento — avisos por WhatsApp.** Regras puras (servidor e tela).
 *
 * Um aviso vigia alguns itens (links, serviços, antenas) e dispara quando um deles está **fora há
 * mais de `limiteMin` minutos**. "Fora" = situação `falha` (Parado, DOWN, OFFLINE, antena sem ping)
 * **ou** `sem_dados` (o Zabbix parou de receber leitura — o servidor inteiro caiu, por exemplo, e aí
 * os quadros dos serviços dele não dizem "Parado", ficam mudos). "Atenção" (ex.: "Verificar") NÃO é
 * parada.
 *
 * Parada é CONDIÇÃO que dura: o estado de cada item fora vive numa linha (`desdeEm` = quando o portal
 * o viu fora pela primeira vez) até ele voltar. Sem recorrência avisa UMA vez por parada; com
 * recorrência repete a cada `repetirMin`. Opcionalmente avisa quando o item VOLTA (só se a parada
 * chegou a ser avisada — quem não soube que caiu não precisa saber que voltou).
 *
 * Uma MENSAGEM por verificação por aviso — não uma por item, que lotaria o WhatsApp no dia em que o
 * servidor do ERP cai e leva os dez serviços junto.
 */

import { formatarDataHoraBr } from "./datas";
import { dataHoraCurta, duracaoCurta, type SituacaoInfra } from "./infraestrutura";

export const NOME_AVISO_MAX = 80;
export const LIMITE_MIN = { min: 0, max: 1440 };
export const REPETIR_MIN = { min: 5, max: 1440 };

export interface ConfigAvisoInfra {
  nome: string;
  /** Chaves dos itens vigiados (`chaveDoMonitor`/`chaveDaAntena`). */
  itens: string[];
  limiteMin: number;
  recorrente: boolean;
  repetirMin: number;
  /** Avisar também quando o item volta (depois de uma parada avisada). */
  avisarRetorno: boolean;
  destinoIds: number[];
}

/** O que impede salvar, em uma frase; `null` = pode. */
export function problemaNoAviso(c: ConfigAvisoInfra): string | null {
  if (!c.nome.trim()) return "Dê um nome ao aviso.";
  if (c.nome.trim().length > NOME_AVISO_MAX)
    return `Nome com no máximo ${NOME_AVISO_MAX} caracteres.`;
  if (c.itens.length === 0) return "Escolha ao menos um item para vigiar.";
  if (
    !Number.isInteger(c.limiteMin) ||
    c.limiteMin < LIMITE_MIN.min ||
    c.limiteMin > LIMITE_MIN.max
  )
    return `O tempo fora vai de ${LIMITE_MIN.min} a ${LIMITE_MIN.max} minutos.`;
  if (
    c.recorrente &&
    (!Number.isInteger(c.repetirMin) ||
      c.repetirMin < REPETIR_MIN.min ||
      c.repetirMin > REPETIR_MIN.max)
  )
    return `A repetição vai de ${REPETIR_MIN.min} a ${REPETIR_MIN.max} minutos.`;
  if (c.destinoIds.length === 0) return "Escolha ao menos um contato de WhatsApp.";
  return null;
}

/** Um item como o aviso o enxerga (vem de um monitor OU de uma antena). */
export interface ItemVigiado {
  chave: string;
  nome: string;
  /** Host ou seção — o "onde" da mensagem. */
  onde: string;
  situacao: SituacaoInfra;
  /** Texto do Grafana (Parado, DOWN…) ou equivalente; `null` sem leitura. */
  texto: string | null;
  /**
   * Início da parada pelo histórico do Zabbix, quando o servidor conseguiu ler. Vira o `desdeEm` da
   * parada nova — a mensagem diz quando o item caiu de fato, não quando o portal percebeu.
   */
  foraDesde?: number | null;
  /** Para o ícone da imagem do alerta. */
  tipo?: TipoItem;
}

export type TipoItem = "antena" | "link" | "servico";

/** Linha de estado de uma parada (tabela `infraestrutura_aviso_estado`). */
export interface EstadoParada {
  chave: string;
  desdeEm: number;
  /** `null` = ainda não avisada (está dentro do limite). */
  avisadoEm: number | null;
  ultimoEnvioEm: number | null;
}

export const estaFora = (s: SituacaoInfra) => s === "falha" || s === "sem_dados";

export interface ItemAvisado {
  item: ItemVigiado;
  foraMs: number;
  desdeEm: number;
  repeticao: boolean;
}

export interface Avaliacao {
  /** Estados a gravar (novos ou atualizados), já com o envio desta rodada carimbado. */
  gravar: EstadoParada[];
  /** Chaves cujo estado sai (o item voltou ou deixou de ser vigiado). */
  remover: string[];
  avisar: ItemAvisado[];
  voltaram: ItemVigiado[];
}

/**
 * O que um aviso faz NESTA verificação. Item vigiado que não veio na foto (ex.: a leitura das
 * antenas falhou desta vez) fica como está — sem leitura do portal não é prova de nada, e apagar o
 * estado faria a parada recomeçar do zero e ser avisada de novo.
 */
export function avaliarAviso(
  aviso: Pick<
    ConfigAvisoInfra,
    "itens" | "limiteMin" | "recorrente" | "repetirMin" | "avisarRetorno"
  >,
  itens: ItemVigiado[],
  estados: EstadoParada[],
  agora: number,
): Avaliacao {
  const vigiados = new Set(aviso.itens);
  const porChave = new Map(estados.map((e) => [e.chave, e]));
  const naFoto = new Map(itens.map((i) => [i.chave, i]));
  const saida: Avaliacao = { gravar: [], remover: [], avisar: [], voltaram: [] };

  for (const e of estados) {
    if (!vigiados.has(e.chave)) saida.remover.push(e.chave);
  }

  for (const chave of Array.from(vigiados)) {
    const item = naFoto.get(chave);
    if (!item) continue;
    const anterior = porChave.get(chave);

    if (!estaFora(item.situacao)) {
      if (anterior) {
        saida.remover.push(chave);
        if (anterior.avisadoEm != null && aviso.avisarRetorno) saida.voltaram.push(item);
      }
      continue;
    }

    const estado: EstadoParada = anterior ?? {
      chave,
      desdeEm: Math.min(item.foraDesde ?? agora, agora),
      avisadoEm: null,
      ultimoEnvioEm: null,
    };
    const foraMs = agora - estado.desdeEm;
    let novo = estado;
    if (foraMs >= aviso.limiteMin * 60_000) {
      if (estado.avisadoEm == null) {
        saida.avisar.push({ item, foraMs, desdeEm: estado.desdeEm, repeticao: false });
        novo = { ...estado, avisadoEm: agora, ultimoEnvioEm: agora };
      } else if (
        aviso.recorrente &&
        agora - (estado.ultimoEnvioEm ?? estado.avisadoEm) >= aviso.repetirMin * 60_000
      ) {
        saida.avisar.push({ item, foraMs, desdeEm: estado.desdeEm, repeticao: true });
        novo = { ...estado, ultimoEnvioEm: agora };
      }
    }
    if (novo !== anterior) saida.gravar.push(novo);
  }

  saida.avisar.sort(
    (a, b) => b.foraMs - a.foraMs || a.item.nome.localeCompare(b.item.nome, "pt-BR"),
  );
  return saida;
}

/* ─────────────────────────── Imagem do alerta (como os Layouts Integração) ─────────────────────────── */

/** Categoria na fila do gateway (`monarq_wa_outbox.categoria`, VARCHAR(16)) — o gateway desenha o PNG. */
export const CATEGORIA_CARD_INFRA = "card_infra";

/** Até quantos cards a imagem desenha; o resto vira "e mais N" (a legenda conta o total). */
export const MAX_CARDS_NA_IMAGEM = 8;

/**
 * O que o gateway desenha (`connector/monitor-wa-gateway/gerar_imagem_card_infra.py`). Texto já
 * formatado aqui — o script só desenha (sem regra nem data formatada em Python).
 */
export interface PayloadAlertaInfra {
  aviso: string;
  titulo: string;
  /**
   * O topo da imagem no formato story (nov/2026): o número grande, o que ele conta e a linha de
   * baixo. `tom` "fora" pinta o topo de vermelho; "voltou" (só retornos) de verde. Contam TODOS os
   * itens, não só os que cabem na imagem.
   */
  destaque: { tom: "fora" | "voltou"; qtd: string; rotulo: string; sub: string };
  itens: Array<{
    nome: string;
    onde: string;
    tipo: TipoItem;
    /** "fora" = card de alerta (rosa); "voltou" = card verde. */
    estado: "fora" | "voltou";
    /** Selo: Parado, DOWN, Sem leitura, Voltou… */
    selo: string;
    /** "Fora desde 28/10 14:30 · há 1 d 2 h" / "Voltou a funcionar". */
    detalhe: string;
    repeticao: boolean;
  }>;
  /** "e mais N" quando passa de MAX_CARDS_NA_IMAGEM. */
  restantes: number;
  geradoEm: string;
  /** Legenda da imagem no WhatsApp. */
  caption: string;
}

/** Imagem + legenda de uma verificação (paradas e retornos). `null` = nada a mandar. */
export function payloadDoAviso(
  nome: string,
  avisar: ItemAvisado[],
  voltaram: ItemVigiado[],
  agora: number,
): PayloadAlertaInfra | null {
  if (avisar.length === 0 && voltaram.length === 0) return null;
  const todos: PayloadAlertaInfra["itens"] = [
    ...avisar.map(({ item, foraMs, desdeEm, repeticao }) => ({
      nome: item.nome,
      onde: item.onde,
      tipo: item.tipo ?? "servico",
      estado: "fora" as const,
      selo: item.situacao === "sem_dados" ? "Sem leitura" : (item.texto ?? "Fora"),
      detalhe: `Fora desde ${dataHoraCurta(desdeEm)} · há ${duracaoCurta(foraMs)}`,
      repeticao,
    })),
    ...voltaram.map((item) => ({
      nome: item.nome,
      onde: item.onde,
      tipo: item.tipo ?? "servico",
      estado: "voltou" as const,
      selo: item.texto ?? "OK",
      detalhe: "Voltou a funcionar",
      repeticao: false,
    })),
  ];
  const partes: string[] = [];
  if (avisar.length) partes.push(avisar.length === 1 ? "1 item fora" : `${avisar.length} itens fora`);
  if (voltaram.length)
    partes.push(voltaram.length === 1 ? "1 item voltou" : `${voltaram.length} itens voltaram`);
  const titulo = partes.join(" · ");
  const icone = avisar.length ? "🔴" : "✅";
  const voltouTexto = voltaram.length === 1 ? "1 voltou" : `${voltaram.length} voltaram`;
  const destaque: PayloadAlertaInfra["destaque"] = avisar.length
    ? {
        tom: "fora",
        qtd: String(avisar.length),
        rotulo: avisar.length === 1 ? "item fora do ar" : "itens fora do ar",
        sub: [voltaram.length ? voltouTexto : "", `Aviso: ${nome}`].filter(Boolean).join(" · "),
      }
    : {
        tom: "voltou",
        qtd: String(voltaram.length),
        rotulo: voltaram.length === 1 ? "item voltou a funcionar" : "itens voltaram a funcionar",
        sub: `Aviso: ${nome}`,
      };
  return {
    aviso: nome,
    titulo,
    destaque,
    itens: todos.slice(0, MAX_CARDS_NA_IMAGEM),
    restantes: Math.max(0, todos.length - MAX_CARDS_NA_IMAGEM),
    geradoEm: formatarDataHoraBr(agora),
    caption: `${icone} ${titulo} — ${nome}
Portal → Administração → Monitoramento`,
  };
}

/** "fora há mais de 5 min · uma vez · avisa a volta" — para a lista de avisos. */
export function descreverAviso(
  c: Pick<ConfigAvisoInfra, "limiteMin" | "recorrente" | "repetirMin" | "avisarRetorno">,
): string {
  const dur = (min: number) => (min % 60 === 0 && min >= 60 ? `${min / 60} h` : `${min} min`);
  const quando = c.limiteMin === 0 ? "assim que parar" : `fora há mais de ${dur(c.limiteMin)}`;
  const repete = c.recorrente ? `repete a cada ${dur(c.repetirMin)}` : "uma vez por parada";
  return `${quando} · ${repete}${c.avisarRetorno ? " · avisa a volta" : ""}`;
}
