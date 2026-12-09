import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { POLITICAS_PESCADOR, politicaAtiva, politicaCarregada, politicaPorId } from "../shared/pescadorPoliticas";

describe("Pescador — uma política por vez (shared/pescadorPoliticas)", () => {
  it("parâmetro com UMA política: é ela", () => {
    expect(politicaAtiva("88371").id).toBe(88371);
    expect(politicaAtiva(" 88372 ").id).toBe(88372);
  });

  it("parâmetro no formato antigo, com duas: vale a primeira DO REGISTRO, nunca as duas", () => {
    /* Era o "88371, 88372" de produção: a carga pedia as duas juntas. */
    expect(politicaAtiva("88371, 88372").id).toBe(POLITICAS_PESCADOR[0].id);
    expect(politicaAtiva("88372,88371").id).toBe(POLITICAS_PESCADOR[0].id);
  });

  it("parâmetro sem política conhecida cai na primeira do registro, em vez de carregar uma sem nome", () => {
    expect(politicaAtiva("").id).toBe(POLITICAS_PESCADOR[0].id);
    expect(politicaAtiva("99999").id).toBe(POLITICAS_PESCADOR[0].id);
  });

  it("os ids do registro são únicos e acháveis", () => {
    const ids = POLITICAS_PESCADOR.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(politicaPorId(id)?.id).toBe(id);
    expect(politicaPorId(1)).toBeUndefined();
  });

  it("de qual política é uma parte: uma só, nenhuma, ou mista (troca que falhou no meio)", () => {
    expect(politicaCarregada(["88371", "88371"])).toBe("88371");
    expect(politicaCarregada([])).toBeNull();
    expect(politicaCarregada(["88372", "88371"])).toBe("mista");
    /* Dia carregado antes da marca existir não conta como a política ativa. */
    expect(politicaCarregada(["88372", null])).toBe("mista");
  });

  it("a carga SEMPRE passa pela política ativa — nunca pede o parâmetro cru à consulta", () => {
    const fonte = readFileSync(new URL("../server/pescadorApiSync.ts", import.meta.url), "utf8");
    const corpo = fonte.slice(fonte.indexOf("export async function loadMcParams"), fonte.indexOf("export async function salvarPoliticaAtiva"));
    expect(corpo).toMatch(/out\.idPolCom = String\(politicaAtiva\(out\.idPolCom\)\.id\);\s*return out;/);
  });
});
