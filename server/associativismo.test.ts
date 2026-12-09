import { describe, it, expect } from "vitest";
import { cnpjDaPlanilha, reconciliar, normalizarCnpj, type MembroGrupo } from "@shared/associativismo";

/* CNPJs fictícios com dígito verificador válido (nenhum é de cliente real). */
const COM_ZERO = "01234567000195"; // começa com zero — o Excel o transforma em "1234567000195"
const DOIS_ZEROS = "00946904000104";
const VALIDO = "11222333000181";

const membros: MembroGrupo[] = [
  { cnpj: "09768039000209", codGrupo: 1, desGrupo: "SC ASSOCDEMO" }, // no grupo alvo
  { cnpj: "09768039000128", codGrupo: 1, desGrupo: "SC ASSOCDEMO" }, // no grupo alvo, some da planilha → remover
  { cnpj: "11111111000191", codGrupo: 2, desGrupo: "OUTRO GRUPO" }, // em outro grupo → cadastrar
  { cnpj: COM_ZERO, codGrupo: 3, desGrupo: "SC INDEPENDENTES" }, // "sem grupo" no ERP = grupo independente
];

describe("associativismo.reconciliar", () => {
  it("normalizarCnpj remove máscara e mantém dígitos", () => {
    expect(normalizarCnpj("09.768.039/0002-09")).toBe("09768039000209");
    expect(normalizarCnpj(" 123 ")).toBe("123");
    expect(normalizarCnpj(null)).toBe("");
  });

  it("classifica em jaNoGrupo / aCadastrar / aRemover / semCadastro", () => {
    const r = reconciliar({
      codGrupos: [1],
      cnpjsPlanilha: ["09.768.039/0002-09", "11111111000191", VALIDO],
      membros,
    });
    expect(r.jaNoGrupo.map((i) => i.cnpj)).toEqual(["09768039000209"]);
    expect(r.aCadastrar.map((i) => i.cnpj)).toEqual(["11111111000191"]);
    // aCadastrar carrega o grupo ATUAL (de onde ele sai)
    expect(r.aCadastrar[0]).toMatchObject({ grupoAtualCod: 2, grupoAtualDesc: "OUTRO GRUPO" });
    // 09768039000128 está no grupo 1 mas não veio na planilha → remover
    expect(r.aRemover.map((i) => i.cnpj)).toEqual(["09768039000128"]);
    // CNPJ válido que não existe na 1019 → sem cadastro no ERP
    expect(r.semCadastro.map((i) => i.cnpj)).toEqual([VALIDO]);
    expect(r.totalPlanilha).toBe(3);
  });

  it("cliente em grupo INDEPENDENTES é cadastrado (vai para A cadastrar), não 'sem cadastro'", () => {
    const r = reconciliar({ codGrupos: [1], cnpjsPlanilha: [COM_ZERO], membros });
    expect(r.aCadastrar).toEqual([{ cnpj: COM_ZERO, grupoAtualCod: 3, grupoAtualDesc: "SC INDEPENDENTES" }]);
    expect(r.semCadastro).toHaveLength(0);
  });

  it("deduplica a planilha e ignora células sem dígito (cabeçalho, vazio)", () => {
    const r = reconciliar({
      codGrupos: [1],
      cnpjsPlanilha: ["CNPJ", "09768039000209", "09768039000209", "", "  "],
      membros,
    });
    expect(r.totalPlanilha).toBe(1);
    expect(r.jaNoGrupo).toHaveLength(1);
  });

  it("planilha vazia → tudo do grupo alvo vira aRemover", () => {
    const r = reconciliar({ codGrupos: [1], cnpjsPlanilha: [], membros });
    expect(r.aRemover.map((i) => i.cnpj).sort()).toEqual(["09768039000128", "09768039000209"].sort());
    expect(r.jaNoGrupo).toHaveLength(0);
    expect(r.aCadastrar).toHaveLength(0);
  });

  it("multi-grupo (escopo consolidado): grupos 1 e 2 no escopo", () => {
    const r = reconciliar({
      codGrupos: [1, 2],
      // 11111111000191 está no grupo 2 (agora dentro do escopo) → já no grupo
      cnpjsPlanilha: ["09768039000209", "11111111000191"],
      membros,
    });
    expect(r.jaNoGrupo.map((i) => i.cnpj).sort()).toEqual(["09768039000209", "11111111000191"].sort());
    expect(r.aCadastrar).toHaveLength(0); // ninguém fora do escopo {1,2}
    // 09768039000128 (grupo 1, no escopo) não veio na planilha → remover
    expect(r.aRemover.map((i) => i.cnpj)).toEqual(["09768039000128"]);
  });
});

describe("associativismo — CNPJ da planilha (zero à esquerda e inválidos)", () => {
  it("TRAVA: CNPJ que perdeu o zero no Excel e EXISTE na base casa com o cliente, marcado como corrigido", () => {
    // Sem a correção, "1234567000195" não casaria com "01234567000195" e o cliente apareceria como
    // "sem cadastro no ERP" — o comercial tentaria cadastrar um cliente que já existe.
    const r = reconciliar({ codGrupos: [3], cnpjsPlanilha: ["1234567000195"], membros });
    expect(r.jaNoGrupo).toEqual([
      { cnpj: COM_ZERO, grupoAtualCod: 3, grupoAtualDesc: "SC INDEPENDENTES", corrigidoDe: "1234567000195" },
    ]);
    expect(r.semCadastro).toHaveLength(0);
    expect(r.corrigidos).toBe(1);
  });

  it("zeros perdidos fora da base: aceita se o dígito verificador fechar (sem cadastro, corrigido)", () => {
    const r = reconciliar({ codGrupos: [1], cnpjsPlanilha: ["946904000104"], membros });
    expect(r.semCadastro).toEqual([{ cnpj: DOIS_ZEROS, grupoAtualCod: null, grupoAtualDesc: null, corrigidoDe: "946904000104" }]);
  });

  it("TRAVA: CNPJ com dígito verificador errado vai para inválidos, não para 'sem cadastro'", () => {
    const r = reconciliar({ codGrupos: [1], cnpjsPlanilha: ["11222333000199", "123", "123456789012345"], membros });
    expect(r.semCadastro).toHaveLength(0);
    expect(r.invalidos).toEqual(["11222333000199", "123", "123456789012345"].sort());
    expect(r.totalPlanilha).toBe(3);
  });

  it("estar na base vence o dígito verificador (cadastro antigo fora da regra continua casando)", () => {
    const antigo: MembroGrupo = { cnpj: "12345678000100", codGrupo: 1, desGrupo: "SC ASSOCDEMO" };
    expect(cnpjDaPlanilha("12345678000100", () => false)).toEqual({ invalido: "12345678000100" });
    const r = reconciliar({ codGrupos: [1], cnpjsPlanilha: ["12345678000100"], membros: [...membros, antigo] });
    expect(r.jaNoGrupo.map((i) => i.cnpj)).toContain("12345678000100");
    expect(r.invalidos).toHaveLength(0);
  });

  it("o mesmo CNPJ digitado certo e sem o zero conta uma vez, e prevalece a forma certa", () => {
    const r = reconciliar({ codGrupos: [3], cnpjsPlanilha: ["1234567000195", COM_ZERO], membros });
    expect(r.totalPlanilha).toBe(1);
    expect(r.jaNoGrupo[0]!.corrigidoDe).toBeUndefined();
    expect(r.corrigidos).toBe(0);
  });
});
