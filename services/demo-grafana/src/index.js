/**
 * OpenDesk — Grafana de DEMONSTRAÇÃO (com um "Zabbix" embutido).
 *
 * Responde exatamente o que o portal consome em server/grafanaApi.ts:
 *   GET  /api/dashboards/uid/:uid                          → { dashboard: { panels } }
 *   POST /api/ds/query                                      → { results: { [refId]: { frames } } }
 *   GET  /api/datasources/uid/:uid                          → { id, uid, type, name }
 *   POST /api/datasources/uid/:uid/resources/zabbix-api     → { result }  (host.get, item.get,
 *                                                              history.get, trend.get)
 *
 * Tudo é FICTÍCIO e calculado a partir do relógio (sem banco): links de duas operadoras inventadas,
 * serviços de um servidor de ERP inventado e antenas Wi-Fi — com itens parados, oscilando, em atenção
 * e sem leitura, para a tela mostrar todas as situações. Paradas "longas" contam a partir da subida
 * do serviço (reiniciar o serviço reinicia a história).
 */
import express from "express";

const PORT = Number(process.env.PORT ?? 4100);
const TOKEN = process.env.DEMO_GRAFANA_TOKEN ?? "demo-grafana-token";
const USUARIO = process.env.DEMO_GRAFANA_USUARIO ?? "demo";
const SENHA = process.env.DEMO_GRAFANA_SENHA ?? "demo";

/* Identidades que o portal espera (shared/infraestrutura.ts e server/grafanaApi.ts). */
const PAINEL_UID = "1ZzEtkV7k";
const DS = { type: "alexanderzobnin-zabbix-datasource", uid: "mPFSsARVz" };
const DS_ID = 7;

const PASSO = 60; // coleta de 1 em 1 min (segundos)
const INICIO = Math.floor(Date.now() / 1000 / PASSO) * PASSO; // "subida" do serviço

// ─── Comportamentos (valor em função do instante t, em segundos; null = sem ponto) ───────────────
const sempre = (v) => () => v;
/** `fora` durante `duracaoMin` a cada `periodoMin` (deslocado por `desvioMin`); senão `dentro`. */
const oscila = (periodoMin, duracaoMin, desvioMin, dentro, fora) => (t) =>
  ((t / 60 + desvioMin) % periodoMin) < duracaoMin ? fora : dentro;
/** Igual a `oscila`, mas diz se está no trecho "fora" (para derivar os outros itens da antena). */
const noTrecho = (periodoMin, duracaoMin, desvioMin) => (t) => ((t / 60 + desvioMin) % periodoMin) < duracaoMin;
/** OK até `minAntes` minutos antes da subida, parado desde então. */
const paradoDesde = (minAntes, ok, parado) => (t) => (t >= INICIO - minAntes * 60 ? parado : ok);
/** Para de reportar `minAntes` minutos antes da subida (o coletor caiu): sem ponto depois disso. */
const semLeituraDesde = (minAntes, v) => (t) => (t > INICIO - minAntes * 60 ? null : v);
/** Ruído determinístico 0..1 (sem estado). */
const ruido = (t, semente) => {
  const x = Math.sin((t / PASSO) * 12.9898 + semente * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

// ─── Hosts e itens ───────────────────────────────────────────────────────────────────────────────
const hosts = [];
const itens = [];
let proximoItem = 30001;

function host(hostid, nome, grupo, itensDoHost) {
  hosts.push({ hostid: String(hostid), host: nome, name: nome, grupo });
  for (const [name, value_type, fn] of itensDoHost) {
    itens.push({ itemid: String(proximoItem++), hostid: String(hostid), host: nome, name, value_type: String(value_type), fn });
  }
}

// value_type do Zabbix: 0 = float, 3 = inteiro sem sinal
host(10101, "OPENDESK-FW-MATRIZ", "OPENDESK", [
  ["Link Litoral Fibra - status", 3, sempre(1)],
  ["Link Conecta Sul - status", 3, oscila(47, 5, 6, 1, 0)], // cai 5 min a cada 47 min
]);

host(10102, "OPENDESK-SRV-ERP-DEMO", "OPENDESK", [
  ["ERP Aplicação (erpapp.exe)", 3, sempre(1)],
  ["Banco de dados (dbserver.exe)", 3, sempre(1)],
  ["Exportador de layouts (ExportaLayouts.exe)", 3, sempre(1)],
  ["Integrador de pedidos (IntegraPedidos.exe)", 3, oscila(25, 3, 9, 1, 2)], // 2 = "Reiniciando" (atenção)
  ["Servidor FTP (ftpsvc)", 3, sempre(1)],
  ["Agente de backup (BackupAgent.exe)", 3, paradoDesde(137, 1, 0)], // parado há 2h17 na subida
  ["Relay de e-mail (SmtpRelay.exe)", 3, sempre(1)],
  ["Coletor de arquivos (ColetorArquivos.exe) - status", 3, semLeituraDesde(45, 1)], // sem leitura
]);

/** Antena: `estado(t)` → "ok" | "fora"; `extra` muda SNMP/perda. */
function antena(hostid, nome, { fora = () => false, snmp = 1, perda = () => 0, latMs = 2, bootDiasAntes = 18, grupo = "AP" } = {}) {
  const boot = INICIO - bootDiasAntes * 86_400;
  host(hostid, nome, grupo, [
    ["ICMP ping", 3, (t) => (fora(t) ? 0 : 1)],
    ["SNMP agent availability", 3, (t) => (fora(t) ? 0 : snmp)],
    ["ICMP response time", 0, (t) => (fora(t) ? 0 : Math.round((latMs + ruido(t, hostid) * latMs) * 10) / 10000)],
    ["ICMP loss", 0, (t) => (fora(t) ? 100 : perda(t))],
    ["Uptime", 3, (t) => (fora(t) || snmp === 0 ? null : t - boot)],
  ]);
}

antena(10201, "OPENDESK-SC-WIFI-AP-ADM");
antena(10202, "OPENDESK-SC-WIFI-AP-EXPEDICAO", { latMs: 3, bootDiasAntes: 41 });
antena(10203, "OPENDESK-SC-WIFI-AP-ESTOQUE", { fora: noTrecho(55, 3, 11), latMs: 4, bootDiasAntes: 6 }); // cai 3 min a cada 55
antena(10204, "OPENDESK-RS-WIFI-AP-ADM", { snmp: 0, latMs: 9 }); // responde ping, SNMP fora → atenção
antena(10205, "OPENDESK-AP-RECEBIMENTO", { perda: (t) => 25 + Math.round(ruido(t, 5) * 20), latMs: 14, bootDiasAntes: 3 }); // perda alta
antena(10206, "OPENDESK-AP-COMPRAS", { fora: (t) => t >= INICIO - 26 * 3600, bootDiasAntes: 60 }); // fora há 26 h
// Host de OUTRO cliente do provedor no mesmo grupo: o filtro /.*OPENDESK/ do portal tem de deixá-lo de fora.
antena(10299, "CLIENTE-VIZINHO-AP-LOJA", { latMs: 5 });

// ─── Painel principal ("OPENDESK - Executáveis servidores", fictício) ─────────────────────────────
const UP_DOWN = [{ type: "value", options: { 0: { text: "DOWN" }, 1: { text: "UP" } } }];
const OK_PARADO = [{ type: "value", options: { 0: { text: "Parado" }, 1: { text: "OK" }, 2: { text: "Reiniciando" } } }];
/* Como o quadro do provedor de e-mail real: a ORDEM importa (1 → OK antes de 0..999 → OFFLINE). */
const OK_OFFLINE = [
  { type: "value", options: { 1: { text: "OK" } } },
  { type: "range", options: { from: 0, to: 999, result: { text: "OFFLINE" } } },
];
const SEM_DADOS = { type: "special", options: { match: "null+nan", result: { text: "SEM DADOS" } } };

let painelId = 1;
const texto = (x, y, w, h, content) => ({ id: painelId++, type: "text", gridPos: { x, y, w, h }, options: { mode: "markdown", content } });
const alvo = (host, item) => ({
  refId: "A",
  datasource: DS,
  queryType: "0",
  group: { filter: "OPENDESK" },
  host: { filter: host },
  application: { filter: "" },
  itemTag: { filter: "" },
  item: { filter: item },
  functions: [],
  options: { showDisabledItems: false, skipEmptyValues: false },
  resultFormat: "time_series",
});
const quadro = (x, y, w, h, host, item, mappings, title = "") => ({
  id: painelId++,
  type: "stat",
  title,
  gridPos: { x, y, w, h },
  datasource: DS,
  targets: [alvo(host, item)],
  fieldConfig: { defaults: { mappings: [...mappings, SEM_DADOS] } },
  options: { reduceOptions: { calcs: ["lastNotNull"] }, colorMode: "background" },
});
/** Quadro-rótulo dos links: stat SEM host cujo único mapeamento é o de vazio (o nome do link). */
const rotuloLink = (x, y, w, h, nome) => ({
  id: painelId++,
  type: "stat",
  gridPos: { x, y, w, h },
  datasource: DS,
  targets: [{ ...alvo("", ""), group: { filter: "" } }],
  fieldConfig: { defaults: { mappings: [{ type: "special", options: { match: "null+nan", result: { text: nome } } }] } },
});

const SRV = "OPENDESK-SRV-ERP-DEMO";
const servicos = [
  ["ERP Aplicação", "ERP Aplicação (erpapp.exe)", OK_PARADO],
  ["Banco de dados", "Banco de dados (dbserver.exe)", OK_PARADO],
  ["Exportador de layouts", "Exportador de layouts (ExportaLayouts.exe)", OK_PARADO],
  ["Integrador de pedidos", "Integrador de pedidos (IntegraPedidos.exe)", OK_PARADO],
  ["Servidor FTP", "Servidor FTP (ftpsvc)", OK_PARADO],
  ["Agente de backup", "Agente de backup (BackupAgent.exe)", OK_PARADO],
  ["Relay de e-mail", "Relay de e-mail (SmtpRelay.exe)", OK_OFFLINE],
  ["Coletor de arquivos", "/Coletor de arquivos.*status/", OK_PARADO], // filtro em regex, como no Grafana
];

const paineis = [
  texto(0, 0, 24, 3, "<h1>Monitoramento de Serviços OpenDesk (demo)</h1>"),
  texto(0, 3, 24, 2, "## Links de Internet"),
  rotuloLink(0, 5, 12, 1, "SC - LINK 1 - LITORAL FIBRA 500 MB"),
  rotuloLink(12, 5, 12, 1, "SC - LINK 2 - CONECTA SUL 300 MB"),
  quadro(0, 6, 12, 3, "OPENDESK-FW-MATRIZ", "Link Litoral Fibra - status", UP_DOWN),
  quadro(12, 6, 12, 3, "OPENDESK-FW-MATRIZ", "Link Conecta Sul - status", UP_DOWN),
  texto(0, 9, 24, 2, `## Servidor ERP — ${SRV}`),
];
servicos.forEach(([nome, item, map], i) => {
  const x = (i % 4) * 6;
  const y = 11 + Math.floor(i / 4) * 4;
  paineis.push(texto(x, y, 6, 2, nome));
  paineis.push(quadro(x, y + 2, 6, 2, SRV, item, map));
});

// ─── Filtros no estilo do plugin do Zabbix ("/regex/flags" ou nome exato; vazio = tudo) ──────────
function casa(filtro, nome) {
  const f = String(filtro ?? "");
  if (!f) return true;
  const m = f.match(/^\/(.*)\/([a-z]*)$/);
  if (m) {
    try {
      return new RegExp(m[1], m[2]).test(nome);
    } catch {
      return false;
    }
  }
  return f === nome;
}

/** Pontos [t, v] do item entre `de` e `ate` (segundos, inclusive), alinhados à coleta. */
function pontos(item, de, ate) {
  const saida = [];
  const agora = Math.floor(Date.now() / 1000);
  const fim = Math.min(ate, agora);
  for (let t = Math.ceil(de / PASSO) * PASSO; t <= fim; t += PASSO) {
    const v = item.fn(t);
    if (v != null) saida.push([t, v]);
  }
  return saida;
}

function frameDe(item, refId, deMs, ateMs) {
  const ps = pontos(item, Math.floor(deMs / 1000), Math.floor(ateMs / 1000));
  return {
    schema: {
      name: item.name,
      refId,
      fields: [
        { name: "time", type: "time", typeInfo: { frame: "time.Time" } },
        {
          name: "value",
          type: "number",
          typeInfo: { frame: "float64", nullable: true },
          labels: { host: item.host, item: item.name },
          config: { displayNameFromDS: `${item.host}: ${item.name}` },
        },
      ],
    },
    data: { values: [ps.map(([t]) => t * 1000), ps.map(([, v]) => v)] },
  };
}

// ─── Servidor ────────────────────────────────────────────────────────────────────────────────────
const app = express();
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => res.json({ database: "ok", version: "demo", commit: "opendesk-demo" }));

app.use("/api", (req, res, next) => {
  const h = req.get("authorization") ?? "";
  const basic = "Basic " + Buffer.from(`${USUARIO}:${SENHA}`).toString("base64");
  if (h === `Bearer ${TOKEN}` || h === basic) return next();
  res.status(401).json({ message: "Unauthorized" });
});

app.get("/api/dashboards/uid/:uid", (req, res) => {
  if (req.params.uid !== PAINEL_UID) return res.status(404).json({ message: "Dashboard not found" });
  res.json({
    meta: { type: "db", slug: "opendesk-executaveis-servidores", canSave: false, canEdit: false },
    dashboard: { uid: PAINEL_UID, title: "OPENDESK - Executáveis servidores (demo)", refresh: "30s", panels: paineis },
  });
});

app.post("/api/ds/query", (req, res) => {
  const { queries = [], from, to } = req.body ?? {};
  const ateMs = Number(to) || Date.now();
  const deMs = Number(from) || ateMs - 3_600_000;
  const results = {};
  let algumErro = false;
  for (const q of queries) {
    const refId = q.refId ?? "A";
    const uid = q.datasource?.uid ?? q.datasource;
    if (uid !== DS.uid) {
      results[refId] = { error: `datasource ${JSON.stringify(uid)} não encontrado`, frames: [] };
      algumErro = true;
      continue;
    }
    const alvos = itens.filter((i) => {
      const h = hosts.find((x) => x.hostid === i.hostid);
      return casa(q.group?.filter, h.grupo) && casa(q.host?.filter, i.host) && casa(q.item?.filter, i.name);
    });
    /* Consulta sem host nem item (o quadro-rótulo) não tem série — como no Grafana, volta vazia. */
    const vazio = !q.host?.filter && !q.item?.filter;
    results[refId] = { status: 200, frames: vazio ? [] : alvos.map((i) => frameDe(i, refId, deMs, ateMs)) };
  }
  res.status(algumErro ? 400 : 200).json({ results });
});

app.get("/api/datasources/uid/:uid", (req, res) => {
  if (req.params.uid !== DS.uid) return res.status(404).json({ message: "Data source not found" });
  res.json({ id: DS_ID, uid: DS.uid, type: DS.type, name: "Zabbix (demo)", access: "proxy" });
});

app.post("/api/datasources/uid/:uid/resources/zabbix-api", (req, res) => {
  if (req.params.uid !== DS.uid) return res.status(404).json({ message: "Data source not found" });
  const { method, params = {} } = req.body ?? {};
  try {
    res.json({ result: zabbix(method, params) });
  } catch (e) {
    res.json({ error: { code: -32602, message: String(e.message ?? e) } });
  }
});

/** API do Zabbix — só os métodos de leitura que o portal usa (server/infraestruturaParadas.ts). */
function zabbix(method, p) {
  const agora = Math.floor(Date.now() / 1000);
  const porIds = (lista) => new Set((lista ?? []).map(String));
  switch (method) {
    case "host.get": {
      const nomes = p.filter?.host ? [].concat(p.filter.host) : null;
      return hosts.filter((h) => !nomes || nomes.includes(h.host)).map((h) => ({ hostid: h.hostid, host: h.host, name: h.name }));
    }
    case "item.get": {
      const ids = p.hostids ? porIds([].concat(p.hostids)) : null;
      return itens
        .filter((i) => !ids || ids.has(i.hostid))
        .map((i) => {
          const ultimo = pontos(i, agora - 3 * 86_400, agora).at(-1);
          return {
            itemid: i.itemid,
            hostid: i.hostid,
            name: i.name,
            value_type: i.value_type,
            lastclock: String(ultimo?.[0] ?? 0),
            lastvalue: String(ultimo?.[1] ?? 0),
          };
        });
    }
    case "history.get": {
      const ids = porIds([].concat(p.itemids ?? []));
      const limite = p.limit ? Number(p.limit) : null;
      const asc = String(p.sortorder ?? "ASC").toUpperCase() !== "DESC";
      let ate = p.time_till != null ? Number(p.time_till) : agora;
      let de = p.time_from != null ? Number(p.time_from) : ate - (limite ?? 1440) * PASSO;
      if (p.time_from != null && p.time_till == null && asc && limite) ate = Math.min(agora, de + (limite + 1) * PASSO);
      const saida = [];
      for (const i of itens.filter((x) => ids.has(x.itemid))) {
        for (const [t, v] of pontos(i, de, ate)) saida.push({ itemid: i.itemid, clock: String(t), value: String(v), ns: "0" });
      }
      saida.sort((a, b) => (asc ? a.clock - b.clock : b.clock - a.clock));
      return limite ? saida.slice(0, limite) : saida;
    }
    case "trend.get": {
      const ids = porIds([].concat(p.itemids ?? []));
      const de = Math.floor(Number(p.time_from ?? agora - 7 * 86_400) / 3600) * 3600;
      const ate = Number(p.time_till ?? agora);
      const saida = [];
      for (const i of itens.filter((x) => ids.has(x.itemid))) {
        for (let h = de; h + 3600 <= ate; h += 3600) {
          const vs = pontos(i, h, h + 3599).map(([, v]) => v);
          if (!vs.length) continue;
          const soma = vs.reduce((a, b) => a + b, 0);
          saida.push({
            itemid: i.itemid,
            clock: String(h),
            num: String(vs.length),
            value_min: String(Math.min(...vs)),
            value_avg: String(soma / vs.length),
            value_max: String(Math.max(...vs)),
          });
        }
      }
      return saida;
    }
    default:
      throw new Error(`método não suportado na demo: ${method}`);
  }
}

app.listen(PORT, () => {
  console.log(`demo-grafana ouvindo em http://localhost:${PORT} (painel ${PAINEL_UID}, datasource ${DS.uid})`);
});
