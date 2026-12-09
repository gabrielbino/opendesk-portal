import { describe, expect, it } from "vitest";
import {
  disponibilidadePorDia,
  estatisticas,
  foraNaJanela,
  formatarDisponibilidade,
  reconciliarIncidentes,
  type Incidente,
  type ItemHistorico,
} from "@shared/infraestruturaHistorico";

const MIN = 60_000;
const H = 60 * MIN;
const T0 = 1_800_000_000_000;

const item = (situacao: ItemHistorico["situacao"], extra: Partial<ItemHistorico> = {}): ItemHistorico => ({
  chave: "a:AP-COMPRAS",
  nome: "Antena COMPRAS",
  onde: "OPENDESK-SC-WIFI-AP-COMPRAS",
  grupo: "Antenas Wi-Fi",
  tipo: "antena",
  situacao,
  texto: situacao === "ok" ? "Online" : "Fora do ar",
  ...extra,
});

describe("reconciliarIncidentes", () => {
  it("item fora sem incidente aberto → abre, com o horário do Zabbix quando houver", () => {
    const r = reconciliarIncidentes([], [item("falha", { foraDesde: T0 - H })], T0);
    expect(r.abrir).toEqual([expect.objectContaining({ chave: "a:AP-COMPRAS", inicioEm: T0 - H, texto: "Fora do ar" })]);
    expect(r.fechar).toEqual([]);
  });

  it("sem horário do Zabbix, o início é agora; horário no futuro nunca passa de agora", () => {
    expect(reconciliarIncidentes([], [item("falha")], T0).abrir[0].inicioEm).toBe(T0);
    expect(reconciliarIncidentes([], [item("falha", { foraDesde: T0 + MIN })], T0).abrir[0].inicioEm).toBe(T0);
  });

  it("já aberto e ainda fora → nada; voltou → fecha com o instante da rodada", () => {
    const aberto = [{ id: 7, chave: "a:AP-COMPRAS" }];
    expect(reconciliarIncidentes(aberto, [item("falha")], T0)).toEqual({ abrir: [], fechar: [] });
    expect(reconciliarIncidentes(aberto, [item("ok")], T0).fechar).toEqual([{ id: 7, fimEm: T0 }]);
  });

  it("sem leitura também é falha registrada; 'Verificar' (atenção) não", () => {
    expect(reconciliarIncidentes([], [item("sem_dados", { texto: null })], T0).abrir[0].texto).toBe("Sem leitura");
    expect(reconciliarIncidentes([], [item("atencao")], T0).abrir).toEqual([]);
  });

  it("item ausente da foto (leitura parcial) não fecha o incidente aberto", () => {
    expect(reconciliarIncidentes([{ id: 7, chave: "a:AP-COMPRAS" }], [], T0)).toEqual({ abrir: [], fechar: [] });
  });
});

const inc = (inicioEm: number, fimEm: number | null, chave = "a:AP-COMPRAS"): Incidente => ({
  id: inicioEm,
  chave,
  nome: chave,
  onde: "x",
  grupo: "g",
  tipo: "antena",
  situacao: "falha",
  texto: "Fora do ar",
  inicioEm,
  fimEm,
});

describe("estatísticas", () => {
  it("só conta o pedaço do incidente dentro da janela; aberto conta até o fim da janela", () => {
    expect(foraNaJanela(inc(T0 - 2 * H, T0 + H), T0, T0 + 10 * H)).toBe(H);
    expect(foraNaJanela(inc(T0 + 9 * H, null), T0, T0 + 10 * H)).toBe(H);
    expect(foraNaJanela(inc(T0 - 5 * H, T0 - 4 * H), T0, T0 + 10 * H)).toBe(0);
  });

  it("disponibilidade por item e média sobre o CATÁLOGO (quem não falhou entra com 100%)", () => {
    const catalogo = [inc(0, 0, "a"), inc(0, 0, "b")];
    const e = estatisticas([inc(T0, T0 + H, "a")], catalogo, T0, T0 + 10 * H, null);
    expect(e.falhas).toBe(1);
    expect(e.porItem[0]).toMatchObject({ chave: "a", falhas: 1, foraMs: H, disponibilidade: 90 });
    expect(e.porItem[1]).toMatchObject({ chave: "b", disponibilidade: 100 });
    expect(e.disponibilidade).toBe(95);
    expect(e.duracaoMediaMs).toBe(H);
  });

  it("histórico mais novo que o período: a base é o início do histórico e o resultado é parcial", () => {
    const e = estatisticas([inc(T0 + 5 * H, T0 + 6 * H, "a")], [], T0, T0 + 10 * H, T0 + 5 * H);
    expect(e).toMatchObject({ de: T0 + 5 * H, parcial: true });
    expect(e.porItem[0].disponibilidade).toBe(80);
  });

  it("incidente em aberto conta em 'emAberto' e fica fora da duração média", () => {
    const e = estatisticas([inc(T0 + H, null, "a")], [], T0, T0 + 2 * H, null);
    expect(e).toMatchObject({ emAberto: 1, duracaoMediaMs: null });
    expect(e.porItem[0].emAberto).toBe(true);
  });

  it("formata com duas casas", () => {
    expect(formatarDisponibilidade(99.987)).toBe("99,99%");
  });
});

describe("disponibilidade por dia (gráfico)", () => {
  const dia = (iso: string, hh = 0) => Date.parse(`${iso}T${String(hh + 3).padStart(2, "0")}:00:00Z`); // hh em SP (UTC−3)

  it("um ponto por dia de SP; o dia de hoje vale só até agora", () => {
    const de = dia("2026-10-01");
    const ate = dia("2026-10-03", 12);
    const pts = disponibilidadePorDia([], 1, de, ate, null);
    expect(pts.map((p) => p.rotulo)).toEqual(["01/10", "02/10", "03/10"]);
    expect(pts.every((p) => p.disponibilidade === 100)).toBe(true);
  });

  it("falha de 6 h num dia com 1 item = 75%; a falha conta no dia em que começou", () => {
    const de = dia("2026-10-01");
    const ate = dia("2026-10-03");
    const pts = disponibilidadePorDia([inc(dia("2026-10-01", 6), dia("2026-10-01", 12))], 1, de, ate, null);
    expect(pts[0]).toMatchObject({ rotulo: "01/10", falhas: 1, foraMs: 6 * H, disponibilidade: 75 });
    expect(pts[1]).toMatchObject({ disponibilidade: 100, falhas: 0 });
  });

  it("dia antes do início do histórico não entra (seria 100% inventado)", () => {
    const pts = disponibilidadePorDia([], 1, dia("2026-10-01"), dia("2026-10-05"), dia("2026-10-03", 9));
    expect(pts[0].rotulo).toBe("03/10");
  });
});
