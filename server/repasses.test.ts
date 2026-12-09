import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { somarDias } from "@shared/datas";
import {
  ACOES_LOG,
  CNPJS_OPENDESK,
  DIAS_A_VENCER,
  camposEditaveisSchema,
  cnpjValido,
  contratoRepasseSchema,
  ehCnpjDaOpenDesk,
  formatarCnpj,
  primeiroErro,
  situacaoDoContrato,
} from "@shared/repasses";

const HOJE = "2026-09-25";

describe("situacaoDoContrato — derivada da vigência", () => {
  it("vale até o dia do fim, inclusive, e vence no dia seguinte", () => {
    expect(situacaoDoContrato(HOJE, HOJE)).toEqual({ situacao: "A vencer", diasParaVencer: 0 });
    expect(situacaoDoContrato(somarDias(HOJE, -1), HOJE)).toEqual({ situacao: "Vencido", diasParaVencer: -1 });
  });

  it(`"A vencer" cobre os últimos ${DIAS_A_VENCER} dias`, () => {
    expect(situacaoDoContrato(somarDias(HOJE, DIAS_A_VENCER), HOJE).situacao).toBe("A vencer");
    expect(situacaoDoContrato(somarDias(HOJE, DIAS_A_VENCER + 1), HOJE).situacao).toBe("Vigente");
  });

  it("o mesmo contrato muda de situação só com a passagem do tempo (nada a regravar)", () => {
    const fim = "2026-12-31";
    expect(situacaoDoContrato(fim, "2026-09-01").situacao).toBe("Vigente");
    expect(situacaoDoContrato(fim, "2026-11-15").situacao).toBe("A vencer");
    expect(situacaoDoContrato(fim, "2027-01-01").situacao).toBe("Vencido");
  });
});

describe("CNPJ", () => {
  it("confere os dígitos verificadores, com ou sem pontuação", () => {
    expect(cnpjValido("09.589.145/0002-25")).toBe(true);
    expect(cnpjValido(CNPJS_OPENDESK.RS)).toBe(true);
    expect(cnpjValido("91.226.199/0001-26")).toBe(true);
    /* Três dos 21 cadastrados em dev (set/2026) não passam — um deles é o próprio molde: */
    expect(cnpjValido("99.224.071/0001-94")).toBe(false);
    expect(cnpjValido("XX.XXX.XXX/XXXX-XX")).toBe(false);
    expect(cnpjValido("11.111.111/1111-11")).toBe(false); // dígitos repetidos "passam" na conta
    expect(cnpjValido("9589145000225")).toBe(false); // 13 dígitos: o zero à esquerda faz falta
  });

  it("reconhece os CNPJs da OpenDesk (nunca são o parceiro)", () => {
    expect(ehCnpjDaOpenDesk("09.589.145/0002-25")).toBe(true);
    expect(ehCnpjDaOpenDesk("09589145000144")).toBe(true);
    expect(ehCnpjDaOpenDesk("91.226.199/0001-26")).toBe(false);
  });

  it("formata só o que tem 14 dígitos", () => {
    expect(formatarCnpj("09589145000225")).toBe("09.589.145/0002-25");
    expect(formatarCnpj("123")).toBe("123");
  });
});

describe("validação do contrato (o mesmo schema na tela e no servidor)", () => {
  const valido = {
    parceiro: "Farmácia Exemplo Ltda",
    cnpj: "91226199000126",
    estado: "SC" as const,
    grupo: "Farmácias" as const,
    gatilhoMensal: 25000,
    vigenciaInicio: "2026-01-01",
    vigenciaFim: "2026-06-31", // estourado de propósito: vira 30/06
    apelidoInterno: "  ",
    observacoes: null,
    taxas: [{ categoria: "Genéricos", percentual: 3 }],
    filiais: ["Centro"],
    pdfFileName: null,
    pdfFileKey: null,
  };

  it("aceita, normalizando CNPJ, data estourada e texto vazio", () => {
    const r = contratoRepasseSchema.parse(valido);
    expect(r.cnpj).toBe("91.226.199/0001-26");
    expect(r.vigenciaFim).toBe("2026-06-30");
    expect(r.apelidoInterno).toBeNull();
  });

  const erroDe = (dados: unknown) => {
    const r = contratoRepasseSchema.safeParse(dados);
    return r.success ? null : primeiroErro(r.error);
  };

  it("recusa com a mensagem que a tela mostra", () => {
    expect(erroDe({ ...valido, cnpj: "99.224.071/0001-94" })).toMatch(/CNPJ inválido/);
    expect(erroDe({ ...valido, cnpj: CNPJS_OPENDESK.SC })).toMatch(/CNPJ da OpenDesk/);
    expect(erroDe({ ...valido, vigenciaInicio: "2026-07-01", vigenciaFim: "2026-06-30" })).toMatch(
      /anterior ao início/,
    );
    expect(erroDe({ ...valido, vigenciaFim: "" })).toMatch(/fim da vigência/);
    expect(erroDe({ ...valido, parceiro: "   " })).toMatch(/razão social/);
    expect(erroDe({ ...valido, taxas: [{ categoria: "EMS", percentual: 150 }] })).toMatch(/acima de 100/);
    expect(erroDe({ ...valido, gatilhoMensal: -1 })).toMatch(/negativo/);
  });

  it("a edição não aceita trocar a identidade (parceiro/CNPJ ficam de fora do schema)", () => {
    const r = camposEditaveisSchema.parse({ ...valido, cnpj: "outro", parceiro: "outro" });
    expect(r).not.toHaveProperty("cnpj");
    expect(r).not.toHaveProperty("parceiro");
  });
});

describe("travas do módulo", () => {
  it("a situação não volta a ser COLUNA do contrato (era o status congelado)", () => {
    /* A coluna `status` segue no banco, sem uso, até sair num deploy posterior; o espelho do
       Drizzle não pode declará-la de novo — ela voltaria a ser lida e a envelhecer. */
    const schema = readFileSync(join("drizzle", "schema.ts"), "utf8");
    const inicio = schema.indexOf('mysqlTable("repasses_contratos"');
    const bloco = schema.slice(inicio, schema.indexOf("]);", inicio));
    expect(bloco).not.toMatch(/mysqlEnum\("status"/);
  });

  it("a tela não tem dados de exemplo nem modo 'local' (banco fora do ar é erro, não fixture)", () => {
    const tela = readFileSync(join("client", "src", "pages", "Repasses.tsx"), "utf8");
    expect(tela).not.toMatch(/mock/i);
    expect(tela).not.toMatch(/isLocal|localContracts/);
  });

  it("o ENUM de ações do histórico no apply-schema é o mesmo de shared/repasses.ts", () => {
    const script = readFileSync(join("server", "scripts", "repasses", "apply-schema.mjs"), "utf8");
    const m = /const ACOES_LOG = \[([^\]]*)\]/.exec(script);
    const doScript = (m?.[1] ?? "").match(/"[^"]+"/g)?.map((s) => s.slice(1, -1)) ?? [];
    expect([...doScript].sort()).toEqual([...ACOES_LOG].sort());
  });
});
