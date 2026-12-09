import { inicioNoHistorico, type InicioParada, type PontoHistorico } from "@shared/infraestrutura";
import { zabbixApi } from "./grafanaApi";

/**
 * **Início da parada** de cada item fora — o "desde quando" que o Zabbix mostra. Lido do HISTÓRICO do
 * item, não dos problemas (triggers): medido em out/2026, a antena COMPRAS estava sem ping havia um
 * dia e não tinha problema aberto para isso no Zabbix, então "horário do problema" deixaria de fora
 * justamente o caso que motivou a funcionalidade.
 *
 * Caminho: último ponto OK no histórico recente → a parada começa no ponto seguinte. Se não houver
 * OK no histórico recente, desce para as médias por hora (`trend.get`, até 90 dias), acha a última
 * hora com OK e refina dentro dela. Item sem leitura usa o `lastclock` (a última leitura recebida).
 *
 * O resultado fica em cache enquanto o item continuar fora — o começo de uma parada não muda —, então
 * o histórico é lido UMA vez por parada, não a cada 30 s.
 *
 * ⚠️ O usuário do portal enxerga hosts de outros clientes do provedor de TI pela API do Zabbix: aqui só se
 * consulta pelo NOME exato dos hosts OPENDESK que vieram dos quadros.
 */

export type ItemFora = {
  chave: string;
  host: string;
  /** Nome do item no Zabbix (exato) ou regex no formato do Grafana (`/…/`). */
  item: string;
  semLeitura: boolean;
  ehOk: (valor: number) => boolean;
};

const PONTOS_RECENTES = 300;
const DIAS_TENDENCIA = 90;

type ItemZabbix = { itemid: string; name: string; value_type: string; lastclock: string };
type PontoZabbix = { clock: string; value: string };

const cache = new Map<string, InicioParada | null>();

function casaItem(filtro: string, nome: string): boolean {
  const m = filtro.match(/^\/(.*)\/([a-z]*)$/);
  if (m) {
    try {
      return new RegExp(m[1], m[2]).test(nome);
    } catch {
      return false;
    }
  }
  return filtro === nome;
}

const pontos = (lista: PontoZabbix[]): PontoHistorico[] =>
  lista.map((p) => ({ clock: Number(p.clock), valor: Number(p.value) }));

async function inicioDoItem(alvo: ItemFora, item: ItemZabbix): Promise<InicioParada | null> {
  if (alvo.semLeitura) {
    const ultima = Number(item.lastclock);
    return ultima > 0 ? { em: ultima * 1000, antesDe: false, semLeitura: true } : null;
  }
  const history = Number(item.value_type);
  const recentes = pontos(
    await zabbixApi<PontoZabbix[]>("history.get", {
      itemids: [item.itemid],
      history,
      sortfield: "clock",
      sortorder: "DESC",
      limit: PONTOS_RECENTES,
      output: ["clock", "value"],
    }),
  );
  const r = inicioNoHistorico(recentes, alvo.ehOk);
  if (r.tipo === "achou") return { em: r.clock * 1000, antesDe: false, semLeitura: false };
  if (r.tipo === "naoParado") return null;

  /* Sem OK nos pontos recentes: a parada é longa. Médias por hora acham a última hora com OK. */
  const desde = Math.floor(Date.now() / 1000) - DIAS_TENDENCIA * 86_400;
  const horas = await zabbixApi<Array<{ clock: string; value_min: string; value_max: string }>>(
    "trend.get",
    { itemids: [item.itemid], time_from: desde, output: ["clock", "value_min", "value_max"] },
  );
  const ultimaHoraOk = horas
    .filter((h) => alvo.ehOk(Number(h.value_max)) || alvo.ehOk(Number(h.value_min)))
    .map((h) => Number(h.clock))
    .sort((a, b) => b - a)[0];
  const maisAntigo = recentes[recentes.length - 1]?.clock ?? Math.floor(Date.now() / 1000);
  if (ultimaHoraOk == null) {
    return { em: desde * 1000, antesDe: true, semLeitura: false };
  }
  const naHora = pontos(
    await zabbixApi<PontoZabbix[]>("history.get", {
      itemids: [item.itemid],
      history,
      time_from: ultimaHoraOk,
      time_till: ultimaHoraOk + 3599,
      sortfield: "clock",
      sortorder: "DESC",
      output: ["clock", "value"],
    }),
  );
  const ultimoOk = naHora.find((p) => alvo.ehOk(p.valor));
  if (!ultimoOk) return { em: maisAntigo * 1000, antesDe: true, semLeitura: false };
  const [seguinte] = pontos(
    await zabbixApi<PontoZabbix[]>("history.get", {
      itemids: [item.itemid],
      history,
      time_from: ultimoOk.clock + 1,
      sortfield: "clock",
      sortorder: "ASC",
      limit: 1,
      output: ["clock", "value"],
    }),
  );
  return { em: (seguinte?.clock ?? maisAntigo) * 1000, antesDe: false, semLeitura: false };
}

/**
 * Início da parada de cada item fora (por chave). Falha de leitura não derruba nada: o item fica sem
 * horário (a tela mostra só o estado) e é tentado de novo na próxima foto.
 */
export async function iniciosDasParadas(
  fora: ItemFora[],
): Promise<Map<string, InicioParada | null>> {
  const vigentes = new Set(fora.map((f) => f.chave));
  for (const chave of Array.from(cache.keys())) if (!vigentes.has(chave)) cache.delete(chave);

  const pendentes = fora.filter((f) => !cache.has(f.chave));
  if (pendentes.length > 0) {
    try {
      const nomes = Array.from(new Set(pendentes.map((p) => p.host)));
      const hosts = await zabbixApi<Array<{ hostid: string; host: string }>>("host.get", {
        output: ["hostid", "host"],
        filter: { host: nomes },
      });
      const porHost = new Map(hosts.map((h) => [h.host, h.hostid]));
      const itens = hosts.length
        ? await zabbixApi<Array<ItemZabbix & { hostid: string }>>("item.get", {
            output: ["itemid", "name", "value_type", "lastclock", "hostid"],
            hostids: hosts.map((h) => h.hostid),
          })
        : [];
      for (const alvo of pendentes) {
        const hostid = porHost.get(alvo.host);
        const item = itens.find((i) => i.hostid === hostid && casaItem(alvo.item, i.name));
        if (!item) continue;
        try {
          cache.set(alvo.chave, await inicioDoItem(alvo, item));
        } catch (e) {
          console.error(`[infraestrutura] início da parada de ${alvo.chave}:`, e);
        }
      }
    } catch (e) {
      console.error("[infraestrutura] início das paradas:", e);
    }
  }
  return new Map(fora.filter((f) => cache.has(f.chave)).map((f) => [f.chave, cache.get(f.chave)!]));
}
