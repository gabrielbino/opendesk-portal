import { estaFora } from "@shared/infraestruturaAviso";
import {
  ANTENAS_FILTRO,
  chaveDoMonitor,
  okDoPing,
  okPeloMapeamento,
  ITENS_ANTENA,
  PAINEL_SERVICOS_UID,
  extrairMonitores,
  hostDoFrame,
  leituraValida,
  montarAntenas,
  statusDoMonitor,
  ultimaLeitura,
  type FrameGrafana,
  type ItemAntena,
  type Leitura,
  type Monitor,
  type PainelGrafana,
  type StatusAntena,
  type StatusMonitor,
} from "@shared/infraestrutura";
import { DATASOURCE_ZABBIX, buscarDashboard, consultarGrafana } from "./grafanaApi";
import { iniciosDasParadas, type ItemFora } from "./infraestruturaParadas";

/**
 * **Infraestrutura — Monitoramento**: lê do Grafana o painel principal (links + serviços) e as
 * antenas, com cache curto — várias telas abertas (mesa + telão) não viram uma consulta cada.
 *
 * A DEFINIÇÃO do painel (quais quadros, nomes, mapeamentos) muda raramente e fica 10 min em cache;
 * os VALORES, 30 s (o Grafana do provedor de TI atualiza a cada 30 s).
 */

const TTL_VALORES_MS = 30_000;
const PISO_FORCAR_MS = 10_000;
const TTL_DEFINICAO_MS = 10 * 60_000;
/** Janela pedida ao Zabbix: cobre o intervalo de coleta mais longo (5 min) com folga. */
const JANELA_MS = 60 * 60_000;

export type FotoInfra = {
  monitores: StatusMonitor[];
  antenas: StatusAntena[];
  /** Falha parcial (ex.: as antenas não responderam): a tela mostra o resto e avisa. */
  avisos: string[];
  buscadoEm: number;
};

let definicao: { monitores: Monitor[]; em: number } | null = null;

async function monitoresDoPainel(): Promise<Monitor[]> {
  if (definicao && Date.now() - definicao.em < TTL_DEFINICAO_MS) return definicao.monitores;
  const dash = await buscarDashboard(PAINEL_SERVICOS_UID);
  const monitores = extrairMonitores((dash.panels ?? []) as PainelGrafana[]);
  definicao = { monitores, em: Date.now() };
  return monitores;
}

async function lerServicos(agora: number): Promise<StatusMonitor[]> {
  const monitores = await monitoresDoPainel();
  if (!monitores.length) return [];
  const resultados = await consultarGrafana(
    monitores.map((m, i) => ({ ...m.alvo, refId: `S${i}`, datasource: m.datasource })),
    JANELA_MS,
  );
  return monitores.map((m, i) => {
    const frame = resultados[`S${i}`]?.frames?.[0] as FrameGrafana | undefined;
    return statusDoMonitor(m, leituraValida(ultimaLeitura(frame), agora));
  });
}

async function lerAntenas(agora: number): Promise<StatusAntena[]> {
  const itens = Object.entries(ITENS_ANTENA) as Array<[ItemAntena, string]>;
  const resultados = await consultarGrafana(
    itens.map(([chave, item]) => ({
      refId: chave,
      datasource: DATASOURCE_ZABBIX,
      queryType: "0",
      group: { filter: ANTENAS_FILTRO.grupo },
      host: { filter: ANTENAS_FILTRO.host },
      application: { filter: "" },
      itemTag: { filter: "" },
      item: { filter: item },
      functions: [],
      options: { showDisabledItems: false, skipEmptyValues: false },
      resultFormat: "time_series",
    })),
    JANELA_MS,
  );
  const porItem: Partial<Record<ItemAntena, Record<string, Leitura>>> = {};
  for (const [chave] of itens) {
    const leituras: Record<string, Leitura> = {};
    for (const frame of (resultados[chave]?.frames ?? []) as FrameGrafana[]) {
      const host = hostDoFrame(frame);
      if (host) leituras[host] = leituraValida(ultimaLeitura(frame), agora);
    }
    porItem[chave] = leituras;
  }
  return montarAntenas(porItem);
}

/** Preenche `inicioParada` dos itens fora (histórico do Zabbix; ver infraestruturaParadas.ts). */
async function anotarInicioDasParadas(monitores: StatusMonitor[], antenas: StatusAntena[]) {
  const definicoes = new Map((definicao?.monitores ?? []).map((m) => [chaveDoMonitor(m), m]));
  const fora: ItemFora[] = [];
  for (const m of monitores) {
    const def = definicoes.get(m.chave);
    if (!def || !estaFora(m.situacao)) continue;
    fora.push({
      chave: m.chave,
      host: m.host,
      item: m.item,
      semLeitura: m.situacao === "sem_dados",
      ehOk: okPeloMapeamento(def.mapeamentos),
    });
  }
  for (const a of antenas) {
    if (!estaFora(a.situacao)) continue;
    fora.push({
      chave: a.chave,
      host: a.host,
      item: ITENS_ANTENA.ping,
      semLeitura: a.situacao === "sem_dados",
      ehOk: okDoPing,
    });
  }
  if (fora.length === 0) return;
  const inicios = await iniciosDasParadas(fora);
  for (const item of [...monitores, ...antenas])
    item.inicioParada = inicios.get(item.chave) ?? null;
}

async function ler(): Promise<FotoInfra> {
  const agora = Date.now();
  // As duas leituras são independentes: uma falhar não apaga a outra da tela.
  const [servicos, antenas] = await Promise.allSettled([lerServicos(agora), lerAntenas(agora)]);
  if (servicos.status === "rejected" && antenas.status === "rejected") {
    throw servicos.reason;
  }
  const avisos: string[] = [];
  if (servicos.status === "rejected") {
    console.error("[infraestrutura] serviços:", servicos.reason);
    avisos.push("Não foi possível ler os links e serviços agora.");
  }
  if (antenas.status === "rejected") {
    console.error("[infraestrutura] antenas:", antenas.reason);
    avisos.push("Não foi possível ler as antenas agora.");
  }
  const monitores = servicos.status === "fulfilled" ? servicos.value : [];
  const radios = antenas.status === "fulfilled" ? antenas.value : [];
  await anotarInicioDasParadas(monitores, radios);
  return { monitores, antenas: radios, avisos, buscadoEm: agora };
}

let cache: FotoInfra | null = null;
let emAndamento: Promise<FotoInfra> | null = null;

export async function carregarInfraestrutura(forcar = false): Promise<FotoInfra> {
  const idade = cache ? Date.now() - cache.buscadoEm : Infinity;
  if (cache && idade < (forcar ? PISO_FORCAR_MS : TTL_VALORES_MS)) return cache;
  if (emAndamento) return emAndamento;
  emAndamento = ler()
    .then((foto) => (cache = foto))
    .finally(() => (emAndamento = null));
  return emAndamento;
}
