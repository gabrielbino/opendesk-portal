import { describe, expect, it } from "vitest";
import {
  SEM_DADOS_APOS_MS,
  aplicarMapeamentos,
  extrairMonitores,
  inicioNoHistorico,
  okDoPing,
  okPeloMapeamento,
  textoDaParada,
  leituraValida,
  montarAntenas,
  nomeDaAntena,
  situacaoDaAntena,
  situacaoDoTexto,
  statusDoMonitor,
  ultimaLeitura,
  uptimeLegivel,
  type PainelGrafana,
} from "@shared/infraestrutura";

const UP_DOWN = [{ type: "value", options: { "0": { text: "DOWN" }, "1": { text: "UP" } } }];

describe("aplicarMapeamentos", () => {
  it("valor exato", () => {
    expect(aplicarMapeamentos(UP_DOWN, 1)).toBe("UP");
    expect(aplicarMapeamentos(UP_DOWN, 0)).toBe("DOWN");
  });

  it("faixa", () => {
    const m = [
      { type: "range", options: { from: 0, to: 0, result: { text: "Parado" } } },
      { type: "range", options: { from: 1, to: 9999, result: { text: "OK" } } },
    ];
    expect(aplicarMapeamentos(m, 0)).toBe("Parado");
    expect(aplicarMapeamentos(m, 3)).toBe("OK");
  });

  it("a ORDEM vale: o quadro do provedor de e-mail depende de 1 → OK vir antes de 0..999 → OFFLINE", () => {
    const m = [
      { type: "value", options: { "1": { text: "OK" } } },
      { type: "range", options: { from: 0, to: 999, result: { text: "OFFLINE" } } },
    ];
    expect(aplicarMapeamentos(m, 1)).toBe("OK");
    expect(aplicarMapeamentos(m, 0)).toBe("OFFLINE");
  });

  it("sem casamento devolve o número; sem valor e sem mapeamento de vazio, null", () => {
    expect(aplicarMapeamentos(UP_DOWN, 7)).toBe("7");
    expect(aplicarMapeamentos(UP_DOWN, null)).toBeNull();
    const vazio = [{ type: "special", options: { match: "null+nan", result: { text: "SEM DADOS" } } }];
    expect(aplicarMapeamentos(vazio, null)).toBe("SEM DADOS");
  });
});

describe("situacaoDoTexto", () => {
  it.each([
    ["OK", "ok"],
    ["UP", "ok"],
    ["UP 🟢", "ok"],
    ["Parado", "falha"],
    ["DOWN 🔴", "falha"],
    ["OFFLINE", "falha"],
    ["Verificar", "atencao"],
    ["7", "atencao"],
    [null, "sem_dados"],
  ] as const)("%s → %s", (texto, esperado) => {
    expect(situacaoDoTexto(texto)).toBe(esperado);
  });
});

describe("leitura", () => {
  it("pega o último ponto NÃO nulo", () => {
    expect(ultimaLeitura({ data: { values: [[1, 2, 3], [1, 0, null]] } })).toEqual({ valor: 0, em: 2 });
    expect(ultimaLeitura(undefined)).toEqual({ valor: null, em: null });
  });

  it("leitura velha vira sem dado — um 'OK' de ontem não pode pintar verde", () => {
    const agora = 1_000_000_000;
    const velha = { valor: 1, em: agora - SEM_DADOS_APOS_MS - 1 };
    expect(leituraValida(velha, agora).valor).toBeNull();
    expect(leituraValida({ valor: 1, em: agora - 60_000 }, agora).valor).toBe(1);
  });
});

/** Recorte do painel real "OPENDESK - Executáveis servidores" (posições e mapeamentos medidos). */
const PAINEL: PainelGrafana[] = [
  { type: "text", gridPos: { x: 0, y: 0, w: 24, h: 3 }, options: { content: "<h1>Monitoramento de Serviços OpenDesk</h1>" } },
  { type: "text", gridPos: { x: 0, y: 3, w: 24, h: 2 }, options: { content: "## LINKS DE INTERNET" } },
  {
    type: "stat",
    gridPos: { x: 0, y: 5, w: 6, h: 1 },
    targets: [{ host: { filter: "" } }],
    fieldConfig: { defaults: { mappings: [{ type: "special", options: { match: "null+nan", result: { text: "SC - LINK 1 - OPERADORA" } } }] } },
  },
  {
    type: "stat",
    gridPos: { x: 0, y: 6, w: 6, h: 3 },
    targets: [{ host: { filter: "OPENDESK-SC-FW-INTERNET" }, item: { filter: "Link operadora 2" } }],
    fieldConfig: { defaults: { mappings: UP_DOWN } },
  },
  { type: "text", gridPos: { x: 0, y: 9, w: 24, h: 2 }, options: { content: "OPENDESK-SRV02-ERP" } },
  { type: "text", gridPos: { x: 4, y: 11, w: 4, h: 2 }, options: { content: "ERP E-mail" } },
  {
    type: "stat",
    gridPos: { x: 4, y: 13, w: 4, h: 2 },
    targets: [{ host: { filter: "OPENDESK-SRV02-ERP" }, item: { filter: "ERP Email (ERPEmail.exe)" } }],
    fieldConfig: { defaults: { mappings: [{ type: "value", options: { "0": { text: "Parado" }, "1": { text: "OK" } } }] } },
  },
];

describe("extrairMonitores", () => {
  const ms = extrairMonitores(PAINEL);

  it("um monitor por quadro com host — rótulos e faixas não viram monitor", () => {
    expect(ms.map((m) => m.host)).toEqual(["OPENDESK-SC-FW-INTERNET", "OPENDESK-SRV02-ERP"]);
  });

  it("nome do link vem do quadro-rótulo acima (mapeamento de vazio)", () => {
    expect(ms[0].nome).toBe("SC - LINK 1 - OPERADORA");
    expect(ms[0].secao).toBe("LINKS DE INTERNET");
  });

  it("nome do serviço vem do texto acima; seção, da faixa mais próxima", () => {
    expect(ms[1].nome).toBe("ERP E-mail");
    expect(ms[1].secao).toBe("OPENDESK-SRV02-ERP");
  });

  it("status: o texto do Grafana decide a situação", () => {
    expect(statusDoMonitor(ms[1], { valor: 0, em: 1 })).toMatchObject({ texto: "Parado", situacao: "falha" });
    expect(statusDoMonitor(ms[0], { valor: 1, em: 1 })).toMatchObject({ texto: "UP", situacao: "ok" });
    expect(statusDoMonitor(ms[0], { valor: null, em: null })).toMatchObject({ texto: null, situacao: "sem_dados" });
  });
});

describe("antenas", () => {
  it("sem ping = falha; sem SNMP ou perdendo pacote = atenção", () => {
    expect(situacaoDaAntena({ ping: false, snmp: false, perdaPc: 100 })).toBe("falha");
    expect(situacaoDaAntena({ ping: true, snmp: false, perdaPc: 0 })).toBe("atencao");
    expect(situacaoDaAntena({ ping: true, snmp: true, perdaPc: 30 })).toBe("atencao");
    expect(situacaoDaAntena({ ping: true, snmp: true, perdaPc: 0 })).toBe("ok");
    expect(situacaoDaAntena({ ping: null, snmp: null, perdaPc: null })).toBe("sem_dados");
  });

  it("monta por host e converte latência de segundos para ms", () => {
    const [a] = montarAntenas({
      ping: { "OPENDESK-SC-WIFI-AP-ADM": { valor: 1, em: 5 } },
      snmp: { "OPENDESK-SC-WIFI-AP-ADM": { valor: 1, em: 5 } },
      latencia: { "OPENDESK-SC-WIFI-AP-ADM": { valor: 0.0004, em: 5 } },
    });
    expect(a).toMatchObject({ nome: "SC · ADM", situacao: "ok", latenciaMs: 0.4, em: 5 });
  });

  it("nomes e uptime legíveis", () => {
    expect(nomeDaAntena("OPENDESK-AP-RECEBIMENTO")).toBe("RECEBIMENTO");
    expect(uptimeLegivel(2372998)).toBe("27d 11h");
    expect(uptimeLegivel(3 * 3600 + 120)).toBe("3h 2min");
    expect(uptimeLegivel(null)).toBe("—");
  });
});

describe("início da parada pelo histórico", () => {
  const p = (clock: number, valor: number) => ({ clock, valor });

  it("começa no ponto logo depois do último OK", () => {
    expect(inicioNoHistorico([p(30, 0), p(20, 0), p(10, 1)], okDoPing)).toEqual({ tipo: "achou", clock: 20 });
  });

  it("ponto mais novo OK = o Zabbix não confirma a parada; nenhum OK = mais antiga que o trecho", () => {
    expect(inicioNoHistorico([p(30, 1), p(20, 0)], okDoPing)).toEqual({ tipo: "naoParado" });
    expect(inicioNoHistorico([p(30, 0), p(20, 0)], okDoPing)).toEqual({ tipo: "semOk" });
  });

  it("serviço: OK é o que o MAPEAMENTO do quadro diz (Reports: 2 = OK, 1 = Verificar)", () => {
    const ok = okPeloMapeamento([
      { type: "value", options: { "0": { text: "Parado" }, "1": { text: "Verificar" }, "2": { text: "OK" } } },
    ]);
    expect(inicioNoHistorico([p(30, 0), p(20, 1), p(10, 2)], ok)).toEqual({ tipo: "achou", clock: 20 });
  });

  it("texto da tela", () => {
    const agora = Date.UTC(2026, 9, 29, 18, 0);
    const em = Date.UTC(2026, 9, 28, 17, 30); // 14:30 em SP
    expect(textoDaParada({ em, antesDe: false, semLeitura: false }, agora)).toBe("Fora desde 28/10 14:30 · há 1 d 0 h");
    expect(textoDaParada({ em, antesDe: false, semLeitura: true }, agora)).toMatch(/^Sem leitura desde 28\/10 14:30/);
    expect(textoDaParada({ em, antesDe: true, semLeitura: false }, agora)).toBe("Fora há mais de 1 d 0 h");
  });
});
