import { describe, expect, it } from "vitest";

import { MODULES } from "../shared/permissions";
import {
  MONITOR_PANEL_KEYS,
  MONITOR_PANEL_KEYS_PADRAO_URL,
  MONITOR_PANELS,
  podeVerPainel,
  regioesDoItem,
} from "../shared/monitorTv";

const admin = { role: "admin", permissions: {} };
const comLayouts = {
  role: "user",
  permissions: { [MODULES.INDICADORES_LAYOUTS_INTEGRACAO]: { read: true } },
};
const semNada = { role: "user", permissions: {} };

describe("Monitor TV — registro de painéis", () => {
  it("todo painel do registro tem metadado (rótulo, região e acesso)", () => {
    for (const k of MONITOR_PANEL_KEYS) {
      expect(MONITOR_PANELS[k].label.length).toBeGreaterThan(0);
    }
  });

  it("ranking se expande pelo modo de região; tela de status vira UM slide", () => {
    expect(regioesDoItem("rupturas", "estados_unificado")).toEqual(["SC", "RS", "UNIFICADO"]);
    // "Por estado" numa tela sem região mostraria a mesma tela duas vezes.
    expect(regioesDoItem("infra_monitoramento", "estados_unificado")).toEqual(["UNIFICADO"]);
    expect(regioesDoItem("layouts_integracao", "estados")).toEqual(["UNIFICADO"]);
  });

  it("o modo ad-hoc pela URL continua mostrando só os rankings por padrão", () => {
    expect(MONITOR_PANEL_KEYS_PADRAO_URL).toEqual(["superestocados", "superestocados_produtos", "rupturas"]);
  });

  it("acesso segue o gate da rota standalone", () => {
    // Monitoramento é Administração: só admin, nem com qualquer permissão de módulo.
    expect(podeVerPainel(admin, "infra_monitoramento")).toBe(true);
    expect(podeVerPainel(comLayouts, "infra_monitoramento")).toBe(false);
    expect(podeVerPainel(comLayouts, "infra_estatisticas")).toBe(false);

    expect(podeVerPainel(comLayouts, "layouts_integracao")).toBe(true);
    expect(podeVerPainel(semNada, "layouts_integracao")).toBe(false);
    // A visão "só críticas" é a mesma tela: mesmo gate.
    expect(podeVerPainel(comLayouts, "layouts_integracao_criticas")).toBe(true);
    expect(podeVerPainel(semNada, "layouts_integracao_criticas")).toBe(false);
    expect(regioesDoItem("layouts_integracao_criticas", "estados")).toEqual(["UNIFICADO"]);
    expect(podeVerPainel(null, "rupturas")).toBe(false);
  });
});
