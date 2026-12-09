/**
 * **Indicadores → Layouts Integração — confirmação de recebimento pelo FTP.** Regras puras.
 *
 * O cliente busca o arquivo do layout pelo FTP do IIS com usuário próprio, e o padrão medido no log é
 * **baixar e apagar** (`RETR` seguido de `DELE`). Então: **recebido = houve exclusão HOJE do usuário
 * configurado, na pasta configurada, depois da última exportação do layout** (`Dat_UltExpCad`).
 *
 * Conferido no log real de 28/10/2026: ALFA-SC exportou 03:49 (Brasília) e `catarinense` apagou os 3
 * ZIPs de `/catarinense/opendesk/pre` às 08:22; MASTERFARMA exportou 04:03 e `redemasterfarma` apagou
 * `ErpSC_2026_10_28.txt` de `/redemasterfarma/opendesksc` às 09:30.
 *
 * ⚠️ A pasta é a do FTP, RELATIVA ao usuário — não a da consulta 1051 (`D:\erp\...`), e as duas
 * não se deduzem uma da outra (ALFA-SC aponta para `...\pre\Bkp`, MASTERFARMA para `Masterfarma\
 * Condicoes` × FTP `/redemasterfarma/opendesksc`). Por isso cada card guarda as suas origens.
 */

import { formatarDataHoraBr, inicioDoDia } from "./datas";
import { estadoDoLayout, intervaloLegivel, type LayoutIntegracao, type SituacaoLayout } from "./layoutsIntegracao";

export interface OrigemFtp {
  /** Usuário do FTP como no log, ex.: `erpDIST\catarinense`. */
  usuario: string;
  /** Pasta como o FTP mostra, ex.: `/catarinense/opendesk/pre`. */
  pasta: string;
}

export interface ExclusaoFtp extends OrigemFtp {
  ocorridoEm: number;
  arquivo: string;
}

/** Comparação sem caixa (o Windows não distingue) e sem barra sobrando no fim. */
export function chaveDaOrigem(o: OrigemFtp): string {
  const pasta = o.pasta.trim().replace(/\\/g, "/").replace(/\/+$/, "") || "/";
  return `${o.usuario.trim().toLowerCase()}|${(pasta.startsWith("/") ? pasta : `/${pasta}`).toLowerCase()}`;
}

/** Só o nome da conta, sem o domínio: `erpDIST\catarinense` → `catarinense` (para exibir). */
export function nomeDoUsuario(usuario: string): string {
  const i = usuario.lastIndexOf("\\");
  return i >= 0 ? usuario.slice(i + 1) : usuario;
}

export type SituacaoRecebimento = "recebido" | "aguardando" | "sem_exportacao";

export interface Recebimento {
  situacao: SituacaoRecebimento;
  /** A PRIMEIRA exclusão depois da exportação — quando o cliente buscou. */
  em: number | null;
  usuario: string | null;
  /** Quantos arquivos o cliente apagou depois da exportação (uma exportação pode gerar vários). */
  arquivos: number;
}

/**
 * Situação do recebimento de UM card no instante `agora`. `exclusoes` podem vir de qualquer origem —
 * só contam as do card.
 *
 * ⚠️ **Vale só o DIA de hoje** (calendário de Brasília — decisão do negócio, 29/10/2026): conta a
 * exclusão depois da última exportação E a partir da meia-noite de hoje. Busca de ontem não deixa o
 * card verde hoje; virou o dia, volta a "aguardando" até o cliente buscar de novo — mesmo num layout
 * que exportou ontem e só exporta de novo amanhã.
 *
 * Sem horário de exportação não há o que confirmar (`sem_exportacao`).
 */
export function recebimentoDoLayout(
  origens: OrigemFtp[],
  exclusoes: ExclusaoFtp[],
  ultimaEm: number | null,
  agora: number,
): Recebimento {
  if (ultimaEm == null) return { situacao: "sem_exportacao", em: null, usuario: null, arquivos: 0 };
  const desde = Math.max(ultimaEm, inicioDoDia(agora));
  const validas = new Set(origens.map(chaveDaOrigem));
  const depois = exclusoes
    .filter((e) => e.ocorridoEm >= desde && e.ocorridoEm <= agora && validas.has(chaveDaOrigem(e)))
    .sort((a, b) => a.ocorridoEm - b.ocorridoEm);
  if (depois.length === 0) return { situacao: "aguardando", em: null, usuario: null, arquivos: 0 };
  return { situacao: "recebido", em: depois[0].ocorridoEm, usuario: depois[0].usuario, arquivos: depois.length };
}

/* ─────────────────────────────── Aviso no WhatsApp (imagem do card) ─────────────────────────────── */

/** Categoria na fila do gateway (`monarq_wa_outbox.categoria`, VARCHAR(16)) — o gateway desenha o PNG. */
export const CATEGORIA_CARD_LAYOUT = "card_layout";

/** Cor da faixa/selo da situação no PNG — as mesmas do card na tela (verde, laranja, vermelho, cinza). */
const COR_DA_SITUACAO: Record<SituacaoLayout, "verde" | "laranja" | "vermelho" | "cinza"> = {
  em_dia: "verde",
  em_risco: "laranja",
  atrasada: "vermelho",
  sem_agendamento: "cinza",
};
const ROTULO_DA_SITUACAO: Record<SituacaoLayout, string> = {
  em_dia: "Normal",
  em_risco: "Em risco",
  atrasada: "Atrasada",
  sem_agendamento: "Sem agendamento",
};

/**
 * O que o gateway desenha (`connector/monitor-wa-gateway/gerar_imagem_card_layout.py`). Texto já
 * formatado aqui — o script só desenha, não decide nem formata data (sem regra duplicada em Python).
 */
export interface PayloadCardRecebido {
  nome: string;
  prioridade: string;
  critica: boolean;
  situacao: string;
  cor: "verde" | "laranja" | "vermelho" | "cinza";
  recebidoPor: string;
  recebidoEm: string;
  /** Partes de `recebidoEm` para o destaque da imagem (formato story, nov/2026): "08:22" e "28/10/2026". */
  recebidoHora: string;
  recebidoDia: string;
  arquivos: number;
  ultima: string;
  proxima: string;
  intervalo: string;
  /** Rodapé da imagem: quando foi gerada. */
  geradoEm: string;
  /** Legenda da imagem no WhatsApp. */
  caption: string;
}

/** Conteúdo da imagem + legenda do aviso "recebido pelo cliente" de UM card, no instante `agora`. */
export function payloadCardRecebido(layout: LayoutIntegracao, r: Recebimento, agora: number): PayloadCardRecebido {
  const estado = estadoDoLayout(layout, agora);
  const cliente = nomeDoUsuario(r.usuario ?? "");
  const recebidoEm = formatarDataHoraBr(r.em);
  const arquivos = r.arquivos === 1 ? "1 arquivo" : `${r.arquivos} arquivos`;
  // As duas partes saem da MESMA string formatada, para a hora grande nunca discordar da legenda.
  const [recebidoDia = "", recebidoHora = recebidoEm] = recebidoEm.includes(" ") ? recebidoEm.split(" ") : [];
  return {
    nome: layout.nome,
    prioridade: layout.prioridade.rotulo,
    critica: layout.prioridade.nivel >= 5,
    situacao: ROTULO_DA_SITUACAO[estado.situacao],
    cor: COR_DA_SITUACAO[estado.situacao],
    recebidoPor: cliente,
    recebidoEm,
    recebidoHora,
    recebidoDia,
    arquivos: r.arquivos,
    ultima: formatarDataHoraBr(layout.ultimaEm),
    proxima: estado.situacao === "sem_agendamento" ? "—" : formatarDataHoraBr(layout.proximaEm),
    intervalo: intervaloLegivel(layout.intervaloMin),
    geradoEm: formatarDataHoraBr(agora),
    caption: `✅ ${layout.nome} — recebido pelo cliente (${cliente}) em ${recebidoEm} · ${arquivos}`,
  };
}

/** O que impede salvar a configuração de um card; `null` = pode. */
export function problemaNoRecebimento(
  origens: OrigemFtp[],
  aviso: { avisarWhatsApp: boolean; destinoIds: number[]; dias?: number[] } = { avisarWhatsApp: false, destinoIds: [] },
): string | null {
  if (origens.length === 0) return "Escolha ao menos um usuário e pasta do FTP.";
  if (origens.some((o) => !o.usuario.trim() || !o.pasta.trim())) return "Usuário e pasta não podem ficar vazios.";
  if (aviso.avisarWhatsApp && aviso.destinoIds.length === 0) return "Escolha ao menos um contato para o aviso no WhatsApp.";
  if (aviso.avisarWhatsApp && aviso.dias && aviso.dias.length === 0) return "Escolha ao menos um dia da semana para o aviso.";
  return null;
}
