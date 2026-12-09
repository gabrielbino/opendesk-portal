/**
 * **Indicadores → Layouts Integração — avisos por WhatsApp.** Regras puras (servidor e tela).
 *
 * Um aviso vigia alguns layouts (cards) e dispara quando um deles está **atrasado há mais de
 * `limiteMin` minutos** — passou do próximo acionamento e a última execução não andou. Sem
 * recorrência, avisa UMA vez por atraso; com recorrência, repete a cada `repetirMin` enquanto o
 * atraso durar. O atraso é identificado por (layout, próximo acionamento): quando o layout executa,
 * o próximo muda, e um novo atraso começa do zero.
 *
 * Uma MENSAGEM por verificação por aviso, listando os layouts da vez — não uma por layout, que
 * lotaria o WhatsApp num dia em que a integração toda cai.
 */

import { descreverDias } from "./agenda";
import { formatarDataHoraBr } from "./datas";
import { estadoDoLayout, formatarContagem, type LayoutIntegracao } from "./layoutsIntegracao";

export const NOME_AVISO_MAX = 80;
export const LIMITE_MIN = { min: 0, max: 1440 };
export const REPETIR_MIN = { min: 15, max: 1440 };

export interface ConfigAvisoLayout {
  nome: string;
  layoutChaves: string[];
  limiteMin: number;
  recorrente: boolean;
  repetirMin: number;
  destinoIds: number[];
  /**
   * Dias da semana em que o aviso manda mensagem (0 = dom … 6 = sáb; regra em `shared/agenda`). Num
   * dia desmarcado a verificação PULA o aviso sem registrar nada: o atraso é condição, então o que
   * ainda estiver atrasado entra na primeira verificação do dia marcado seguinte.
   */
  dias: number[];
}

/** O que impede salvar, em uma frase; `null` = pode. */
export function problemaNoAviso(c: ConfigAvisoLayout): string | null {
  if (!c.nome.trim()) return "Dê um nome ao aviso.";
  if (c.nome.trim().length > NOME_AVISO_MAX) return `Nome com no máximo ${NOME_AVISO_MAX} caracteres.`;
  if (c.layoutChaves.length === 0) return "Escolha ao menos um layout.";
  if (!Number.isInteger(c.limiteMin) || c.limiteMin < LIMITE_MIN.min || c.limiteMin > LIMITE_MIN.max)
    return `O tempo de atraso vai de ${LIMITE_MIN.min} a ${LIMITE_MIN.max} minutos.`;
  if (c.recorrente && (!Number.isInteger(c.repetirMin) || c.repetirMin < REPETIR_MIN.min || c.repetirMin > REPETIR_MIN.max))
    return `A repetição vai de ${REPETIR_MIN.min} a ${REPETIR_MIN.max} minutos.`;
  if (c.destinoIds.length === 0) return "Escolha ao menos um contato de WhatsApp.";
  if (c.dias.length === 0) return "Escolha ao menos um dia da semana.";
  return null;
}

/** Um atraso já avisado (linha de `indicadores_layout_aviso_envio`). */
export interface EnvioRegistrado {
  layoutChave: string;
  proximaEm: number;
  ultimoEnvioEm: number;
}

/** Layout que entra na mensagem desta verificação. */
export interface LayoutAvisado {
  layout: LayoutIntegracao;
  atrasoMs: number;
  /** Já tinha sido avisado neste atraso (é repetição). */
  repeticao: boolean;
}

/**
 * Quais layouts do aviso entram na mensagem AGORA. Atrasado há mais do limite e:
 * - nunca avisado neste atraso → entra;
 * - já avisado e recorrente → entra se `repetirMin` já passou desde o último envio;
 * - já avisado e NÃO recorrente → não entra (uma vez por atraso).
 * Sem agendamento (intervalo 0) nunca entra: não tem horário para atrasar.
 */
export function layoutsParaAvisar(
  aviso: Pick<ConfigAvisoLayout, "layoutChaves" | "limiteMin" | "recorrente" | "repetirMin">,
  layouts: LayoutIntegracao[],
  envios: EnvioRegistrado[],
  agora: number,
): LayoutAvisado[] {
  const vigiados = new Set(aviso.layoutChaves);
  const porAtraso = new Map(envios.map((e) => [`${e.layoutChave}#${e.proximaEm}`, e]));
  const saida: LayoutAvisado[] = [];
  for (const l of layouts) {
    if (!vigiados.has(l.chave) || l.proximaEm == null) continue;
    const e = estadoDoLayout(l, agora);
    if (e.situacao !== "atrasada" || e.ms == null || e.ms < aviso.limiteMin * 60_000) continue;
    const anterior = porAtraso.get(`${l.chave}#${l.proximaEm}`);
    if (!anterior) saida.push({ layout: l, atrasoMs: e.ms, repeticao: false });
    else if (aviso.recorrente && agora - anterior.ultimoEnvioEm >= aviso.repetirMin * 60_000)
      saida.push({ layout: l, atrasoMs: e.ms, repeticao: true });
  }
  return saida.sort((a, b) => b.atrasoMs - a.atrasoMs || a.layout.nome.localeCompare(b.layout.nome, "pt-BR"));
}

/** Até quantos layouts por extenso na mensagem; o resto vira "e mais N". */
export const MAX_NA_MENSAGEM = 15;

/** Texto do WhatsApp de uma verificação. */
export function mensagemDoAviso(nome: string, avisados: LayoutAvisado[]): string {
  const n = avisados.length;
  const linhas = avisados.slice(0, MAX_NA_MENSAGEM).map(({ layout, atrasoMs, repeticao }) => {
    const prioridade = layout.prioridade.nivel >= 5 ? " 🔴 CRÍTICA" : "";
    const reenvio = layout.reenvio ? " · reenvio solicitado (data zerada no ERP)" : "";
    return `• ${layout.nome}${prioridade} — atrasado há ${formatarContagem(atrasoMs)} (próxima era ${formatarDataHoraBr(layout.proximaEm)})${reenvio}${repeticao ? " · ainda atrasado" : ""}`;
  });
  if (n > MAX_NA_MENSAGEM) linhas.push(`• e mais ${n - MAX_NA_MENSAGEM}`);
  const titulo = n === 1 ? "1 layout de integração atrasado" : `${n} layouts de integração atrasados`;
  return `⚠️ ${titulo} — ${nome}\n${linhas.join("\n")}\n\nPortal → Indicadores → Layouts Integração`;
}

/** "seg a sex · atrasado há mais de 30 min · uma vez" / "… · repete a cada 1 h" — para a lista de avisos. */
export function descreverAviso(
  c: Pick<ConfigAvisoLayout, "limiteMin" | "recorrente" | "repetirMin"> & { dias?: number[] | null },
): string {
  const dur = (min: number) => (min % 60 === 0 && min >= 60 ? `${min / 60} h` : `${min} min`);
  const quando = c.limiteMin === 0 ? "assim que atrasar" : `atrasado há mais de ${dur(c.limiteMin)}`;
  return `${descreverDias(c.dias)} · ${quando} · ${c.recorrente ? `repete a cada ${dur(c.repetirMin)}` : "uma vez por atraso"}`;
}
