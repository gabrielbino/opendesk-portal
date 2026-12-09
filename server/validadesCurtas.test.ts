import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  COLUNAS_EXPORTACAO_VC,
  ROTULOS_COLUNAS_VC,
  formatarDiasAteVencer,
  type ColunaVC,
} from "@shared/validadesCurtas";

const fonte = (caminho: string) => readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");

/** O registro de colunas da grade (`COLUNAS_TABELA_VC`) como texto. */
function registroDaTela(): string {
  const t = fonte("client/src/pages/ValidadesCurtasDashboard.tsx");
  const ini = t.indexOf("const COLUNAS_TABELA_VC");
  expect(ini, "registro COLUNAS_TABELA_VC sumiu da tela").toBeGreaterThan(0);
  return t.slice(ini, t.indexOf("];", ini));
}

describe("Validades Curtas — colunas da tela e da planilha", () => {
  it("a planilha leva toda coluna do registro, uma vez cada", () => {
    const chaves = Object.keys(ROTULOS_COLUNAS_VC) as ColunaVC[];
    expect([...COLUNAS_EXPORTACAO_VC].sort()).toEqual([...chaves].sort());
  });

  it("lote e dias até vencer ficam ao lado do vencimento, na tela e na planilha", () => {
    const i = COLUNAS_EXPORTACAO_VC.indexOf("vencimentoLote");
    expect(COLUNAS_EXPORTACAO_VC.slice(i - 1, i + 2)).toEqual(["codLote", "vencimentoLote", "diasAteVencer"]);
    /* A grade desenha pelo registro `COLUNAS_TABELA_VC` (a ordem PADRÃO; o operador pode
       rearrumar a dele, mas a de quem chega é esta). */
    const tela = registroDaTela();
    const pos = (k: string) => tela.indexOf(`key: "${k}"`);
    expect(pos("codLote")).toBeGreaterThan(0);
    expect(pos("codLote")).toBeLessThan(pos("vencimentoLote"));
    expect(pos("vencimentoLote")).toBeLessThan(pos("diasAteVencer"));
  });

  it("nenhum dos dois lados escreve rótulo à mão (era assim que eles divergiam)", () => {
    /* O cabeçalho da tela recebe só a CHAVE; o rótulo sai do registro. Um rótulo escrito à mão
       ("Vencimento") no 1º argumento não seria chave do registro. */
    const chamadas = Array.from(registroDaTela().matchAll(/key: "([^"]*)"/g), (m) => m[1]);
    expect(chamadas.length).toBeGreaterThan(5);
    for (const c of chamadas) expect(Object.keys(ROTULOS_COLUNAS_VC), `"${c}" não é coluna do registro`).toContain(c);
    /* O registro da tela não carrega rótulo, e o cabeçalho lê o rótulo pela chave. */
    expect(registroDaTela()).not.toMatch(/rotulo:/);
    expect(fonte("client/src/pages/ValidadesCurtasDashboard.tsx")).toMatch(/rotulo=\{ROTULOS_COLUNAS_VC\[key\]\}/);
    /* A planilha monta o cabeçalho do registro — o nome antigo não pode voltar escrito. */
    const router = fonte("server/routers/validadesCurtas.ts");
    expect(router).toMatch(/COLUNAS_EXPORTACAO_VC\.map\(\(c\) => ROTULOS_COLUNAS_VC\[c\]\)/);
    expect(router).not.toMatch(/Dias até Vencer/);
  });

  it("dias até vencer: o mesmo número da planilha, com o vencido negativo", () => {
    expect(formatarDiasAteVencer(12)).toBe("12d");
    expect(formatarDiasAteVencer(0)).toBe("0d");
    expect(formatarDiasAteVencer(-3)).toBe("-3d");
  });
});
