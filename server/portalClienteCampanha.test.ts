import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getTableColumns } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { externoCampanhaEvento } from "../drizzle/schema";
import { diaSP } from "../shared/datas";
import {
  MAX_DIAS_SERIE,
  campanhasParaListar,
  diaDoNumero,
  funilDaCampanha,
  inicioDaSerie,
  numeroDoDiaSP,
  participacao,
  serieDaCampanha,
  visitanteValido,
} from "../shared/portalClienteCampanha";
import { LIMITE_LEITURA_CAMPANHA, cabeNoLimiteIp, zerarLimitesIp } from "./limitePorIp";

const fonte = (...partes: string[]) => readFileSync(join(...partes), "utf8");

describe("visitante (identificador anônimo do aparelho)", () => {
  it("aceita só 32 hex minúsculos", () => {
    expect(visitanteValido("0123456789abcdef0123456789abcdef")).toBe("0123456789abcdef0123456789abcdef");
  });

  it("o resto é descartado, nunca recusa", () => {
    for (const v of ["", "ABCDEF0123456789abcdef0123456789", "abc", "g".repeat(32), "a".repeat(33), null, 1]) {
      expect(visitanteValido(v), String(v)).toBeNull();
    }
  });
});

/*
  TRAVA. O SQL agrupa por `FLOOR((ms + OFFSET_SP_MS) / 86400000)` e o TS devolve o dia por
  `diaDoNumero`. Se a conta divergir do calendário de SP, a leitura das 22h aparece no dia seguinte
  — e só na VM, que roda em UTC.
*/
describe("trava: dia civil de SP calculado no SQL", () => {
  it("bate com diaSP nas bordas do dia", () => {
    const instantes = [
      Date.UTC(2026, 10, 19, 2, 59, 59, 999), // 23:59:59.999 de 18/11 em SP
      Date.UTC(2026, 10, 19, 3, 0, 0, 0), // 00:00 de 19/11 em SP
      Date.UTC(2026, 10, 19, 15, 0),
      Date.UTC(2026, 11, 31, 23, 30), // 20:30 de 31/12 em SP
      Date.UTC(2027, 0, 1, 3, 0),
      Date.UTC(2028, 1, 29, 12, 0),
    ];
    for (const ms of instantes) expect(diaDoNumero(numeroDoDiaSP(ms)), new Date(ms).toISOString()).toBe(diaSP(ms));
  });

  it("o SQL usa a mesma conta, nunca DATE()/FROM_UNIXTIME (dependem do fuso da sessão)", () => {
    const sql = fonte("server", "db", "externoCampanha.ts").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(sql).toMatch(/FLOOR\(\(\$\{ms\} \+ \$\{OFFSET_SP_MS\}\) \/ 86400000\)/);
    expect(sql).not.toMatch(/FROM_UNIXTIME|\bDATE\(/);
  });
});

describe("funil", () => {
  it("quedas entre as etapas e conversão sobre as leituras", () => {
    const f = funilDaCampanha({ leituras: 40, pedidos: 26, contas: 18 });
    expect(f.etapas.map((e) => e.qtd)).toEqual([40, 26, 18]);
    expect(f.quedas).toEqual([14, 8]);
    expect(f.conversao).toBeCloseTo(0.45);
    expect(f.etapas[0].fracao).toBe(1);
  });

  it("sem leitura não há conversão (nem 0% nem 100%)", () => {
    expect(funilDaCampanha({ leituras: 0, pedidos: 0, contas: 0 }).conversao).toBeNull();
  });

  it("etapa seguinte maior que a anterior (registro perdido): barra não estoura e queda não fica negativa", () => {
    const f = funilDaCampanha({ leituras: 3, pedidos: 5, contas: 4 });
    expect(Math.max(...f.etapas.map((e) => e.fracao))).toBe(1);
    expect(f.quedas).toEqual([0, 1]);
  });

  it("participação nas contas novas", () => {
    expect(participacao(3, 12)).toBe(0.25);
    expect(participacao(0, 0)).toBeNull();
  });
});

describe("série diária", () => {
  it("um ponto por dia, zero nos dias sem movimento", () => {
    const s = serieDaCampanha({
      inicio: "2026-11-17",
      fim: "2026-11-20",
      leituras: new Map([["2026-11-18", 5]]),
      contas: new Map([["2026-11-20", 2]]),
    });
    expect(s).toEqual([
      { dia: "2026-11-17", leituras: 0, contas: 0 },
      { dia: "2026-11-18", leituras: 5, contas: 0 },
      { dia: "2026-11-19", leituras: 0, contas: 0 },
      { dia: "2026-11-20", leituras: 0, contas: 2 },
    ]);
  });

  it("teto de dias: mostra os mais recentes", () => {
    const s = serieDaCampanha({ inicio: "2020-01-01", fim: "2026-11-20", leituras: new Map(), contas: new Map() });
    expect(s).toHaveLength(MAX_DIAS_SERIE);
    expect(s[s.length - 1].dia).toBe("2026-11-20");
  });

  it("início: o do período, ou o primeiro dia com movimento em 'todo o histórico'", () => {
    const ate = Date.UTC(2026, 10, 20, 15);
    expect(inicioDaSerie({ de: Date.UTC(2026, 10, 10, 15), ate, primeiroDia: "2026-11-01" })).toBe("2026-11-10");
    expect(inicioDaSerie({ de: null, ate, primeiroDia: "2026-11-01" })).toBe("2026-11-01");
    expect(inicioDaSerie({ de: null, ate, primeiroDia: null })).toBe("2026-11-20");
  });
});

describe("lista de campanhas", () => {
  it("a conhecida aparece mesmo zerada; mais movimento primeiro", () => {
    expect(campanhasParaListar([])).toEqual([{ origem: "nf", leituras: 0, contas: 0 }]);
    const l = campanhasParaListar([{ origem: "feira-2026", leituras: 10, contas: 2 }]);
    expect(l.map((c) => c.origem)).toEqual(["feira-2026", "nf"]);
  });
});

/*
  TRAVA. O medidor não pode guardar quem a pessoa é: a tabela tem só a campanha, a etapa, o aparelho
  anônimo e o instante. Coluna nova aqui (CNPJ, e-mail, IP) quebra este teste de propósito.
*/
describe("trava: o evento não guarda dado pessoal", () => {
  it("colunas da externo_campanha_evento", () => {
    expect(Object.keys(getTableColumns(externoCampanhaEvento)).sort()).toEqual(
      ["criadoEm", "etapa", "id", "origem", "visitante"].sort(),
    );
  });
});

describe("trava: o medidor nunca atrapalha o acesso", () => {
  beforeEach(() => zerarLimitesIp());

  it("leitura acima do limite por IP é descartada, sem erro", () => {
    const req = { socket: { remoteAddress: "10.0.0.7" }, headers: {} };
    for (let i = 0; i < LIMITE_LEITURA_CAMPANHA.max; i++) {
      expect(cabeNoLimiteIp(req, "campanha-leitura", LIMITE_LEITURA_CAMPANHA)).toBe(true);
    }
    expect(cabeNoLimiteIp(req, "campanha-leitura", LIMITE_LEITURA_CAMPANHA)).toBe(false);
  });

  it("registrarLeitura não usa a porta que recusa, e registrarEtapa engole a falha", () => {
    const acesso = fonte("server", "routers", "cliente", "acesso.ts");
    const leitura = acesso.slice(acesso.indexOf("registrarLeitura:"), acesso.indexOf("pedirCodigo:"));
    expect(leitura).toContain("cabeNoLimiteIp(");
    expect(leitura).not.toContain("exigirLimiteIp(");
    const registrar = acesso.slice(acesso.indexOf("async function registrarEtapa"), acesso.indexOf("export const acessoRouter"));
    expect(registrar).toMatch(/try\s*\{[\s\S]*registrarEtapaCampanha[\s\S]*\}\s*catch/);
  });

  /*
    O pedido de código é registrado ANTES de consultar o cadastro, em todo pedido igual. Registrar só
    no sucesso faria o tempo de resposta voltar a dizer quem é cliente (a resposta já é neutra).
  */
  it("pedirCodigo registra antes de olhar o cadastro", () => {
    const acesso = fonte("server", "routers", "cliente", "acesso.ts");
    const pedir = acesso.slice(acesso.indexOf("pedirCodigo:"), acesso.indexOf("confirmarCodigo:"));
    const registro = pedir.indexOf('registrarEtapa("pedido_codigo"');
    expect(registro).toBeGreaterThan(-1);
    expect(registro).toBeLessThan(pedir.indexOf("buscarCadastro("));
  });
});
