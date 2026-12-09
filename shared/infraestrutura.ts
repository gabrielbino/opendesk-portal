/**
 * **Infraestrutura — Monitoramento** — regras puras sobre os painéis do Grafana do provedor de TI (que
 * lê o Zabbix). O portal não tem regra própria de "o que é OK": quem diz é o MAPEAMENTO que a
 * provedor de TI configurou em cada quadro (0 → Parado, 1 → OK, 0 → DOWN…), aplicado aqui do mesmo jeito
 * que o Grafana aplica. Assim o que o portal mostra é o que o Grafana mostraria, e quadro novo lá
 * aparece aqui sem mudar código.
 *
 * Escopo combinado com o negócio (out/2026): só o painel principal (links + serviços) e o das
 * antenas. Nada mais.
 */

import { formatarDataHoraBr } from "./datas";

/** Painel principal: "OPENDESK - Executáveis servidores" (links de internet + serviços). */
export const PAINEL_SERVICOS_UID = "1ZzEtkV7k";

/**
 * Antenas: o painel "Antenas Unifi" do Grafana é POR ANTENA (escolhida numa variável), então o
 * portal consulta todas de uma vez com o mesmo filtro da variável dele: grupo `AP`, host com OPENDESK.
 */
export const ANTENAS_FILTRO = { grupo: "AP", host: "/.*OPENDESK/" } as const;

/** Itens do Zabbix lidos de cada antena (chave interna → nome do item). */
export const ITENS_ANTENA = {
  ping: "ICMP ping",
  snmp: "SNMP agent availability",
  latencia: "ICMP response time",
  perda: "ICMP loss",
  uptime: "Uptime",
} as const;
export type ItemAntena = keyof typeof ITENS_ANTENA;

/**
 * Ponto mais novo mais velho que isto = "sem dados": o Zabbix coleta de 1 a 5 minutos, então 20
 * minutos sem leitura já é o coletor (ou a máquina) fora, não um intervalo normal.
 */
export const SEM_DADOS_APOS_MS = 20 * 60_000;

/** Perda de pacote a partir da qual a antena online vira "atenção". */
export const PERDA_ATENCAO_PC = 20;

export type SituacaoInfra = "ok" | "atencao" | "falha" | "sem_dados";

/** Ordem de urgência (menor primeiro) — falha no topo, como no resto do portal. */
export const ORDEM_SITUACAO: Record<SituacaoInfra, number> = {
  falha: 0,
  atencao: 1,
  sem_dados: 2,
  ok: 3,
};

// ─── Formato do Grafana (só o que usamos) ──────────────────────────────────────────────────────

export type GridPos = { x: number; y: number; w: number; h: number };

export type MapeamentoGrafana = {
  type: string;
  options?: Record<string, unknown>;
};

export type PainelGrafana = {
  type: string;
  title?: string;
  gridPos?: GridPos;
  datasource?: unknown;
  targets?: Array<Record<string, unknown>>;
  options?: { content?: unknown };
  fieldConfig?: { defaults?: { mappings?: MapeamentoGrafana[] } };
};

export type FrameGrafana = {
  schema?: { fields?: Array<{ labels?: Record<string, string> }> };
  data?: { values?: unknown[][] };
};

// ─── Mapeamentos ───────────────────────────────────────────────────────────────────────────────

function textoDoResultado(r: unknown): string | null {
  const t = (r as { text?: unknown } | undefined)?.text;
  return typeof t === "string" ? t : null;
}

/**
 * Aplica os mapeamentos de um quadro, como o Grafana: na ORDEM declarada, o primeiro que casa vence
 * (o quadro do provedor de e-mail depende disso: `1 → OK` vem antes de `0..999 → OFFLINE`). Sem casamento,
 * devolve o próprio número; sem valor e sem mapeamento de vazio, `null`.
 */
export function aplicarMapeamentos(
  mapeamentos: MapeamentoGrafana[] | undefined,
  valor: number | null,
): string | null {
  for (const m of mapeamentos ?? []) {
    const o = m.options ?? {};
    if (m.type === "value" && valor != null) {
      const t = textoDoResultado(o[String(valor)]);
      if (t != null) return t;
    } else if (m.type === "range" && valor != null) {
      const de = typeof o.from === "number" ? o.from : -Infinity;
      const ate = typeof o.to === "number" ? o.to : Infinity;
      if (valor >= de && valor <= ate) {
        const t = textoDoResultado(o.result);
        if (t != null) return t;
      }
    } else if (m.type === "special" && valor == null) {
      const match = String(o.match ?? "");
      if (match.includes("null") || match.includes("nan")) {
        const t = textoDoResultado(o.result);
        if (t != null) return t;
      }
    }
  }
  return valor == null ? null : String(valor);
}

function semAcentoMaiusculo(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
}

/**
 * Situação a partir do TEXTO mapeado. As palavras são as que o provedor de TI usa nos quadros; texto que
 * não é nenhuma delas (ex.: um número sem mapeamento) é "atenção" — o quadro está dizendo algo que
 * o portal não sabe ler, e isso merece um olho humano, não um verde.
 */
export function situacaoDoTexto(texto: string | null): SituacaoInfra {
  if (texto == null || texto.trim() === "") return "sem_dados";
  const t = semAcentoMaiusculo(texto);
  if (/\b(PARADO|DOWN|OFFLINE|FALHA|ERRO)\b/.test(t)) return "falha";
  if (/\b(OK|UP|ONLINE)\b/.test(t)) return "ok";
  if (/SEM DADOS/.test(t)) return "sem_dados";
  return "atencao";
}

// ─── Leitura de resultado ──────────────────────────────────────────────────────────────────────

export type Leitura = { valor: number | null; em: number | null };

/** Último ponto NÃO nulo de um frame (`values = [tempos, valores]`). */
export function ultimaLeitura(frame: FrameGrafana | undefined): Leitura {
  const tempos = frame?.data?.values?.[0] ?? [];
  const valores = frame?.data?.values?.[1] ?? [];
  for (let i = valores.length - 1; i >= 0; i--) {
    const v = valores[i];
    if (typeof v === "number" && Number.isFinite(v)) {
      const t = tempos[i];
      return { valor: v, em: typeof t === "number" ? t : null };
    }
  }
  return { valor: null, em: null };
}

/** Leitura velha demais conta como ausente — ver `SEM_DADOS_APOS_MS`. */
export function leituraValida(l: Leitura, agora: number): Leitura {
  if (l.em != null && agora - l.em > SEM_DADOS_APOS_MS) return { valor: null, em: l.em };
  return l;
}

// ─── Painel principal: quadros → monitores ─────────────────────────────────────────────────────

/** Texto de um painel de texto do Grafana, sem HTML/markdown. */
export function textoDoPainel(p: PainelGrafana): string {
  return String(p.options?.content ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/[#*_`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type Monitor = {
  /** Posição no painel ("y:x") — estável enquanto o provedor de TI não mover o quadro. */
  id: string;
  secao: string;
  nome: string;
  host: string;
  item: string;
  mapeamentos: MapeamentoGrafana[];
  /** Consulta do quadro como está no Grafana (o servidor só acrescenta refId e datasource). */
  alvo: Record<string, unknown>;
  datasource: unknown;
  /** Ordem de leitura do painel (de cima para baixo, da esquerda para a direita). */
  ordem: number;
};

const LARGURA_TOTAL = 24;

function filtroDe(alvo: Record<string, unknown> | undefined, campo: string): string {
  const f = (alvo?.[campo] as { filter?: unknown } | undefined)?.filter;
  return typeof f === "string" ? f : "";
}

/** O quadro está colado logo abaixo de `acima` e no mesmo trecho horizontal? */
function ehLogoAbaixo(acima: GridPos, quadro: GridPos): boolean {
  const centro = quadro.x + quadro.w / 2;
  return acima.y + acima.h === quadro.y && acima.x <= centro && acima.x + acima.w >= centro;
}

/**
 * Lê o painel principal e devolve um monitor por quadro de status. O NOME não está no quadro: no
 * Grafana ele é o painel de texto logo acima (serviços) ou um quadro-rótulo sem host cujo único
 * mapeamento é o de vazio (links). A SEÇÃO é a faixa de texto de largura total mais próxima acima.
 * Quadro sem rótulo acima cai no título ou no item.
 */
export function extrairMonitores(paineis: PainelGrafana[]): Monitor[] {
  const comPos = paineis.filter((p): p is PainelGrafana & { gridPos: GridPos } => !!p.gridPos);
  const faixas = comPos
    .filter((p) => p.type === "text" && p.gridPos.w >= LARGURA_TOTAL)
    .map((p) => ({ y: p.gridPos.y, texto: textoDoPainel(p) }))
    .sort((a, b) => a.y - b.y);

  const rotulos: Array<{ g: GridPos; texto: string }> = [];
  for (const p of comPos) {
    if (p.type === "text" && p.gridPos.w < LARGURA_TOTAL) {
      rotulos.push({ g: p.gridPos, texto: textoDoPainel(p) });
    } else if (p.type === "stat" && !filtroDe(p.targets?.[0], "host")) {
      const vazio = (p.fieldConfig?.defaults?.mappings ?? []).find((m) => m.type === "special");
      const texto = textoDoResultado(vazio?.options?.result);
      if (texto) rotulos.push({ g: p.gridPos, texto });
    }
  }

  const quadros = comPos
    .filter((p) => p.type === "stat" && filtroDe(p.targets?.[0], "host"))
    .sort((a, b) => a.gridPos.y - b.gridPos.y || a.gridPos.x - b.gridPos.x);

  return quadros.map((p, ordem) => {
    const alvo = p.targets![0];
    const g = p.gridPos;
    // A faixa mais próxima acima (o título do painel também é faixa, mas sempre há uma mais perto).
    const faixa = [...faixas].reverse().find((f) => f.y < g.y);
    const rotulo = rotulos.find((r) => ehLogoAbaixo(r.g, g));
    const item = filtroDe(alvo, "item");
    return {
      id: `${g.y}:${g.x}`,
      secao: faixa?.texto ?? "",
      nome: rotulo?.texto || p.title?.trim() || item,
      host: filtroDe(alvo, "host"),
      item,
      mapeamentos: p.fieldConfig?.defaults?.mappings ?? [],
      alvo,
      datasource: p.datasource ?? alvo.datasource,
      ordem,
    };
  });
}

/**
 * Quando a parada começou, segundo o HISTÓRICO do Zabbix (o mesmo horário que o Zabbix mostra) — só
 * em item fora. `antesDe` = não achou ponto OK na janela pesquisada: a parada é mais antiga que `em`.
 * `semLeitura` = o item parou de reportar; `em` é a última leitura recebida.
 */
export type InicioParada = { em: number; antesDe: boolean; semLeitura: boolean };

export type StatusMonitor = {
  id: string;
  /**
   * Identidade ESTÁVEL do quadro (para os avisos guardarem o que vigiam): host + item + nome. O
   * `id` é a posição no painel e muda se o provedor de TI reorganizar; o item sozinho repete (o DmdPe.exe
   * aparece em dois quadros, com nomes diferentes).
   */
  chave: string;
  secao: string;
  nome: string;
  host: string;
  item: string;
  /** Texto do Grafana (OK, Parado, DOWN…); `null` sem leitura. */
  texto: string | null;
  valor: number | null;
  situacao: SituacaoInfra;
  /** Instante da leitura (ms), para "lido às". */
  em: number | null;
  /** Início da parada (preenchido pelo servidor só quando o item está fora). */
  inicioParada: InicioParada | null;
};

export function chaveDoMonitor(m: Pick<Monitor, "host" | "item" | "nome">): string {
  return `m:${m.host}|${m.item}|${m.nome}`;
}

export function chaveDaAntena(host: string): string {
  return `a:${host}`;
}

export function statusDoMonitor(m: Monitor, leitura: Leitura): StatusMonitor {
  const texto = aplicarMapeamentos(m.mapeamentos, leitura.valor);
  return {
    id: m.id,
    chave: chaveDoMonitor(m),
    secao: m.secao,
    nome: m.nome,
    host: m.host,
    item: m.item,
    texto: leitura.valor == null ? null : texto,
    valor: leitura.valor,
    situacao: leitura.valor == null ? "sem_dados" : situacaoDoTexto(texto),
    em: leitura.em,
    inicioParada: null,
  };
}

export type Secao = { titulo: string; monitores: StatusMonitor[] };

/** Agrupa por seção, na ordem do painel (a ordem das seções e dos quadros é a do Grafana). */
export function agruparPorSecao(monitores: StatusMonitor[]): Secao[] {
  const secoes: Secao[] = [];
  for (const m of monitores) {
    const atual = secoes.find((s) => s.titulo === m.secao);
    if (atual) atual.monitores.push(m);
    else secoes.push({ titulo: m.secao, monitores: [m] });
  }
  return secoes;
}

// ─── Antenas ───────────────────────────────────────────────────────────────────────────────────

export type StatusAntena = {
  /** Identidade estável (`a:<host>`), a mesma dos avisos. */
  chave: string;
  host: string;
  nome: string;
  situacao: SituacaoInfra;
  /** Responde ping (o Zabbix devolve 1/0). */
  ping: boolean | null;
  snmp: boolean | null;
  /** Latência em ms (o Zabbix guarda em segundos). */
  latenciaMs: number | null;
  perdaPc: number | null;
  uptimeSeg: number | null;
  em: number | null;
  /** Início da parada (preenchido pelo servidor só quando a antena está fora). */
  inicioParada: InicioParada | null;
};

/** "OPENDESK-SC-WIFI-AP-ADM" → "SC · ADM"; "OPENDESK-AP-RECEBIMENTO" → "RECEBIMENTO". */
export function nomeDaAntena(host: string): string {
  const partes = host
    .replace(/^OPENDESK-/i, "")
    .split("-")
    .filter((p) => !/^(WIFI|AP)$/i.test(p));
  return partes.join(" · ") || host;
}

/**
 * Situação da antena: sem ping = **falha** (fora do ar); com ping mas sem SNMP, ou perdendo
 * pacote, = **atenção** (está lá, mas não está bem); sem leitura nenhuma = sem dados.
 */
export function situacaoDaAntena(
  a: Pick<StatusAntena, "ping" | "snmp" | "perdaPc">,
): SituacaoInfra {
  if (a.ping == null) return "sem_dados";
  if (!a.ping) return "falha";
  if (a.snmp === false) return "atencao";
  if (a.perdaPc != null && a.perdaPc >= PERDA_ATENCAO_PC) return "atencao";
  return "ok";
}

/** Monta as antenas a partir das leituras por item (`porItem[item][host]`). */
export function montarAntenas(
  porItem: Partial<Record<ItemAntena, Record<string, Leitura>>>,
): StatusAntena[] {
  const hosts = new Set<string>();
  for (const leituras of Object.values(porItem))
    for (const h of Object.keys(leituras ?? {})) hosts.add(h);
  const valor = (item: ItemAntena, host: string) => porItem[item]?.[host]?.valor ?? null;
  return Array.from(hosts).map((host) => {
    const ping = valor("ping", host);
    const snmp = valor("snmp", host);
    const latencia = valor("latencia", host);
    const base = {
      chave: chaveDaAntena(host),
      host,
      nome: nomeDaAntena(host),
      ping: ping == null ? null : ping >= 1,
      snmp: snmp == null ? null : snmp >= 1,
      latenciaMs: latencia == null ? null : Math.round(latencia * 1000 * 10) / 10,
      perdaPc: valor("perda", host),
      uptimeSeg: valor("uptime", host),
      em: porItem.ping?.[host]?.em ?? null,
      inicioParada: null,
    };
    return { ...base, situacao: situacaoDaAntena(base) };
  });
}

/** Host de um frame do Zabbix (o rótulo `host` do campo de valor). */
export function hostDoFrame(frame: FrameGrafana): string | null {
  return frame.schema?.fields?.[1]?.labels?.host ?? null;
}

// ─── Exibição e resumo ─────────────────────────────────────────────────────────────────────────

/** 2372998 s → "27d 11h"; menos de um dia → "5h 12min". */
export function uptimeLegivel(seg: number | null): string {
  if (seg == null) return "—";
  const d = Math.floor(seg / 86400);
  const h = Math.floor((seg % 86400) / 3600);
  const min = Math.floor((seg % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${min}min`;
  return `${min}min`;
}

export function ordenarPorUrgencia<T extends { situacao: SituacaoInfra }>(itens: T[]): T[] {
  return [...itens].sort((a, b) => ORDEM_SITUACAO[a.situacao] - ORDEM_SITUACAO[b.situacao]);
}

export type ContagemSituacao = Record<SituacaoInfra, number> & { total: number };

export function contarSituacoes(itens: Array<{ situacao: SituacaoInfra }>): ContagemSituacao {
  const c: ContagemSituacao = { ok: 0, atencao: 0, falha: 0, sem_dados: 0, total: itens.length };
  for (const i of itens) c[i.situacao]++;
  return c;
}

// ─── Início da parada (histórico do Zabbix) ───────────────────────────────────────────────────

export type PontoHistorico = { clock: number; valor: number };

/**
 * Dado o histórico de um item do MAIS NOVO para o mais velho, onde começa a parada atual: o ponto
 * logo depois do último OK. `semOk` = nenhum OK no trecho (a parada é mais antiga que ele);
 * `naoParado` = o ponto mais novo já é OK (o Zabbix não confirma a parada).
 */
export function inicioNoHistorico(
  pontosDesc: PontoHistorico[],
  ehOk: (valor: number) => boolean,
): { tipo: "achou"; clock: number } | { tipo: "semOk" } | { tipo: "naoParado" } {
  const i = pontosDesc.findIndex((p) => ehOk(p.valor));
  if (i === 0) return { tipo: "naoParado" };
  if (i < 0) return { tipo: "semOk" };
  return { tipo: "achou", clock: pontosDesc[i - 1].clock };
}

/** "Fora desde" do monitor: o valor é OK quando o mapeamento do quadro diz OK. */
export const okPeloMapeamento =
  (mapeamentos: MapeamentoGrafana[]) =>
  (valor: number): boolean =>
    situacaoDoTexto(aplicarMapeamentos(mapeamentos, valor)) === "ok";

/** Antena: OK é responder ping (1). */
export const okDoPing = (valor: number): boolean => valor >= 1;

// ─── Texto de duração/horário (tela e WhatsApp) ───────────────────────────────────────────────

/** "3 min", "1 h 05 min", "2 d 4 h" — duração curta. */
export function duracaoCurta(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${String(min % 60).padStart(2, "0")} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

/** "28/10/2026 14:30" → "28/10 14:30" (fuso de SP, pelo `formatarDataHoraBr`). */
export function dataHoraCurta(ms: number): string {
  const d = formatarDataHoraBr(ms);
  return d === "—" ? d : `${d.slice(0, 5)} ${d.slice(11, 16)}`;
}

/** "Fora desde 28/10 14:30 · há 1 d 2 h" / "Sem leitura desde …" / "Fora há mais de 90 d". */
export function textoDaParada(i: InicioParada, agora: number): string {
  if (i.antesDe) return `Fora há mais de ${duracaoCurta(agora - i.em)}`;
  const o = i.semLeitura ? "Sem leitura desde" : "Fora desde";
  return `${o} ${dataHoraCurta(i.em)} · há ${duracaoCurta(agora - i.em)}`;
}
