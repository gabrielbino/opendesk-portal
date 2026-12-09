/**
 * Cliente do **Grafana** do provedor de TI (monitoramento da infraestrutura, sobre o Zabbix) — só
 * LEITURA. Transporte apenas: o que fazer com os painéis mora em `infraestruturaFontes.ts` e nas
 * regras puras de `shared/infraestrutura.ts`.
 *
 * Segredos: `GRAFANA_URL` + (`GRAFANA_TOKEN` **ou** `GRAFANA_USUARIO`/`GRAFANA_SENHA`). O token de
 * service account é o caminho preferível quando o provedor de TI liberar; enquanto isso, um usuário
 * **Viewer** dedicado ao portal. ⚠️ Nunca a senha de uma pessoa.
 */

const URL_BASE = (process.env.GRAFANA_URL ?? "").replace(/\/+$/, "");
const TOKEN = process.env.GRAFANA_TOKEN ?? "";
const USUARIO = process.env.GRAFANA_USUARIO ?? "";
const SENHA = process.env.GRAFANA_SENHA ?? "";
const TIMEOUT_MS = 20_000;

export function grafanaConfigurado(): boolean {
  return Boolean(URL_BASE && (TOKEN || (USUARIO && SENHA)));
}

function autorizacao(): string {
  if (TOKEN) return `Bearer ${TOKEN}`;
  return "Basic " + Buffer.from(`${USUARIO}:${SENHA}`).toString("base64");
}

async function chamar<T>(caminho: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${URL_BASE}/${caminho.replace(/^\/+/, "")}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: autorizacao(),
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // O /api/ds/query responde 400 quando UMA das consultas falha e devolve as outras assim mesmo
  // (cada uma com o seu `error`) — por isso 400 com corpo segue adiante.
  if (!res.ok && res.status !== 400) {
    throw new Error(`Grafana respondeu HTTP ${res.status} em ${caminho}`);
  }
  return (await res.json()) as T;
}

/** Definição de um painel (quadros, consultas e mapeamentos). */
export async function buscarDashboard(uid: string): Promise<{ panels?: unknown[] }> {
  const r = await chamar<{ dashboard?: { panels?: unknown[] } }>(
    `api/dashboards/uid/${encodeURIComponent(uid)}`,
  );
  if (!r.dashboard) throw new Error(`Painel ${uid} não encontrado no Grafana`);
  return r.dashboard;
}

export type ResultadoConsulta = { frames?: unknown[]; error?: string };

/** Executa várias consultas numa chamada só; devolve o resultado por `refId`. */
export async function consultarGrafana(
  consultas: Array<Record<string, unknown> & { refId: string }>,
  janelaMs: number,
): Promise<Record<string, ResultadoConsulta>> {
  const ate = Date.now();
  const r = await chamar<{ results?: Record<string, ResultadoConsulta> }>("api/ds/query", {
    method: "POST",
    body: { queries: consultas, from: String(ate - janelaMs), to: String(ate) },
  });
  return r.results ?? {};
}

/**
 * Datasource Zabbix do provedor de TI no Grafana — o mesmo dos quadros. A API do Zabbix é alcançada
 * pelo recurso do plugin (`/resources/zabbix-api`), que é por onde o próprio painel lê problemas e
 * histórico; o `/api/ds/query` só serve séries ("non-metrics queries are not supported").
 */
export const DATASOURCE_ZABBIX = { type: "alexanderzobnin-zabbix-datasource", uid: "mPFSsARVz" };

let idDoDatasource: number | null = null;

/**
 * Chama um método da API do Zabbix (só leitura: `host.get`, `item.get`, `history.get`, `trend.get`).
 * ⚠️ O usuário do portal enxerga, por aqui, hosts de OUTROS clientes do provedor de TI — toda consulta tem
 * de partir de hosts OPENDESK filtrados pelo nome (ver infraestruturaParadas.ts).
 */
export async function zabbixApi<T>(method: string, params: Record<string, unknown>): Promise<T> {
  if (idDoDatasource == null) {
    const ds = await chamar<{ id?: number }>(`api/datasources/uid/${DATASOURCE_ZABBIX.uid}`);
    if (typeof ds.id !== "number") throw new Error("Datasource Zabbix não encontrado no Grafana");
    idDoDatasource = ds.id;
  }
  const r = await chamar<{ result?: T; error?: unknown }>(
    `api/datasources/uid/${DATASOURCE_ZABBIX.uid}/resources/zabbix-api`,
    { method: "POST", body: { datasourceId: idDoDatasource, method, params } },
  );
  if (r.error || r.result === undefined) {
    throw new Error(`Zabbix ${method}: ${JSON.stringify(r.error ?? "sem resultado")}`);
  }
  return r.result;
}
