import { afterEach, describe, expect, it } from "vitest";

import { CONTA_DEMO_CLIENTE, CONTA_DEMO_PORTAL, ehContaDemo } from "@shared/demo";
import { ENV } from "./_core/env";
import { contasDemoPublicas, recusarSeContaDemo } from "./demo";

const original = ENV.demoMode;
afterEach(() => {
  ENV.demoMode = original;
});

describe("modo demonstração", () => {
  it("reconhece as contas públicas sem diferenciar caixa nem espaços", () => {
    expect(ehContaDemo(" Demo@OpenDesk.local ")).toBe(true);
    expect(ehContaDemo(CONTA_DEMO_CLIENTE.email)).toBe(true);
    expect(ehContaDemo("ana.ribeiro@opendesk.local")).toBe(false);
    expect(ehContaDemo(null)).toBe(false);
  });

  /* TRAVA: a senha da conta demo está na tela de login; se ela puder ser trocada, o primeiro
     visitante tranca todos os outros até o reset da base. */
  it("no DEMO_MODE recusa alterar a conta pública e deixa as demais", () => {
    ENV.demoMode = true;
    expect(() => recusarSeContaDemo(CONTA_DEMO_PORTAL.email)).toThrow(/demonstração/);
    expect(() => recusarSeContaDemo(CONTA_DEMO_CLIENTE.email)).toThrow(/demonstração/);
    expect(() => recusarSeContaDemo("ana.ribeiro@opendesk.local")).not.toThrow();
  });

  it("fora do DEMO_MODE não trava nada nem expõe as contas", () => {
    ENV.demoMode = false;
    expect(() => recusarSeContaDemo(CONTA_DEMO_PORTAL.email)).not.toThrow();
    expect(contasDemoPublicas("portal")).toBeNull();
  });

  it("no DEMO_MODE cada tela de login mostra só a sua conta", () => {
    ENV.demoMode = true;
    expect(contasDemoPublicas("portal")).toEqual([CONTA_DEMO_PORTAL]);
    expect(contasDemoPublicas("cliente")).toEqual([CONTA_DEMO_CLIENTE]);
  });
});
