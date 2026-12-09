import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import {
  assinaturaDoProduto,
  classificarProduto,
  compararImportacao,
  contagemDoAlerta,
  decidirAlerta,
  genericoSimilarPadrao,
  lerCategoria,
  lerPlanilhaFornecedores,
  mensagemDoAlerta,
  problemaNoAlerta,
  sugerirCategoria,
  tipoMedicamento,
  type ConfigAlerta,
} from "@shared/fornecedoresClassificacao";

/* Produtos com NCM e classe tributária copiados de casos reais do catálogo (nov/2026). */
const MED_SIM = { ncm: "30049039", claTri: "MED SIM (+) 12% PMC - CEST 1300300" };
const MED_OUT = { ncm: "30049099", claTri: "MED LIB OUT (-) 12% MVA - CEST 1300401" };
const MED_REF = { ncm: "30049099", claTri: "MED REF (+) 12% PMC" };
const SHAMPOO = { ncm: "33051000", claTri: "PER 17% MVA" };
const SUPLEMENTO = { ncm: "21069030", claTri: "ALI 17%" };
const LUVA = { ncm: "40151900", claTri: "DOM 17%" };
const SEM_NCM = { ncm: "", claTri: "" };

describe("lerCategoria", () => {
  it("testa a negação ANTES de medicamento (a armadilha do ehMedicamento)", () => {
    expect(lerCategoria("NÃO MEDICAMENTO")).toBe("NAO_MEDICAMENTO");
    expect(lerCategoria("nao medicamentos")).toBe("NAO_MEDICAMENTO");
    expect(lerCategoria("Não Medicamento (subcategoria pelo NCM)")).toBe("NAO_MEDICAMENTO");
    expect(lerCategoria("MEDICAMENTO")).toBe("MEDICAMENTO");
    expect(lerCategoria("Medicamentos")).toBe("MEDICAMENTO");
  });

  it("aceita rótulo, valor técnico e apelidos do Trade", () => {
    expect(lerCategoria("Alimento e suplemento")).toBe("ALIMENTO_SUPLEMENTO");
    expect(lerCategoria("ALIMENTO_SUPLEMENTO")).toBe("ALIMENTO_SUPLEMENTO");
    expect(lerCategoria("HB")).toBe("HIGIENE_BELEZA");
    expect(lerCategoria("Higiene e Beleza")).toBe("HIGIENE_BELEZA");
    expect(lerCategoria("correlatos")).toBe("CORRELATO");
  });

  it("não inventa: texto desconhecido e vazio são null", () => {
    expect(lerCategoria("Brinde")).toBeNull();
    expect(lerCategoria("")).toBeNull();
    expect(lerCategoria("Medicamento genérico")).toBeNull();
  });
});

describe("sugestão e tipo", () => {
  it("sugere pela classe tributária e pelo NCM", () => {
    expect(sugerirCategoria(MED_SIM.ncm, MED_SIM.claTri).categoria).toBe("MEDICAMENTO");
    expect(sugerirCategoria(SHAMPOO.ncm, SHAMPOO.claTri).categoria).toBe("HIGIENE_BELEZA");
    expect(sugerirCategoria(SUPLEMENTO.ncm, SUPLEMENTO.claTri).categoria).toBe("ALIMENTO_SUPLEMENTO");
    expect(sugerirCategoria(LUVA.ncm, LUVA.claTri).categoria).toBe("CORRELATO");
    expect(sugerirCategoria("3004.90.99", "").categoria).toBe("MEDICAMENTO");
    expect(sugerirCategoria(SEM_NCM.ncm, SEM_NCM.claTri).categoria).toBeNull();
  });

  it("tipo do medicamento vem da classe tributária", () => {
    expect(tipoMedicamento(MED_SIM.claTri)).toBe("SIMILAR");
    expect(tipoMedicamento(MED_OUT.claTri)).toBe("OUTROS");
    expect(tipoMedicamento("MED LIB GEN 12%")).toBe("GENERICO");
    expect(tipoMedicamento(MED_REF.claTri)).toBe("REFERENCIA");
    expect(tipoMedicamento(SHAMPOO.claTri)).toBeNull();
  });

  it("Outros entram em Genéricos e Similares por padrão; referência não", () => {
    expect(genericoSimilarPadrao("OUTROS")).toBe(true);
    expect(genericoSimilarPadrao("REFERENCIA")).toBe(false);
    expect(genericoSimilarPadrao(null)).toBeNull();
  });
});

describe("classificarProduto", () => {
  it("fornecedor sem categoria: produto sem categoria e pendente", () => {
    const c = classificarProduto(MED_SIM, null, null);
    expect(c.categoria).toBeNull();
    expect(c.pendencias).toEqual(["fornecedor_sem_categoria"]);
  });

  it("fornecedor coerente com a sugestão: resolvido sem curadoria", () => {
    const c = classificarProduto(MED_SIM, "MEDICAMENTO", null);
    expect(c).toMatchObject({ categoria: "MEDICAMENTO", origem: "fornecedor", genericoSimilar: true, pendencias: [] });
  });

  it("sugestão divergente NÃO troca a categoria sozinha: fica a do fornecedor, e vai para a fila", () => {
    const c = classificarProduto(SHAMPOO, "MEDICAMENTO", null);
    expect(c.categoria).toBe("MEDICAMENTO");
    expect(c.pendencias).toEqual(["diverge_do_fornecedor"]);
  });

  it("'Não medicamento' pega a subcategoria do NCM; medicamento pela sugestão vai para a fila", () => {
    expect(classificarProduto(SHAMPOO, "NAO_MEDICAMENTO", null)).toMatchObject({
      categoria: "HIGIENE_BELEZA",
      origem: "fornecedor_ncm",
      pendencias: [],
    });
    const med = classificarProduto(MED_SIM, "NAO_MEDICAMENTO", null);
    expect(med.categoria).toBeNull();
    expect(med.pendencias).toEqual(["diverge_do_fornecedor"]);
    expect(classificarProduto(SEM_NCM, "NAO_MEDICAMENTO", null).pendencias).toEqual(["sem_sugestao"]);
  });

  it("medicamento 'Outros' passa uma vez pela curadoria; decidido, não volta", () => {
    const antes = classificarProduto(MED_OUT, "MEDICAMENTO", null);
    expect(antes.genericoSimilar).toBe(true);
    expect(antes.pendencias).toEqual(["medicamento_outros"]);

    const decisao = { categoria: "MEDICAMENTO" as const, genericoSimilar: true, assinatura: assinaturaDoProduto(MED_OUT) };
    const depois = classificarProduto(MED_OUT, "MEDICAMENTO", decisao);
    expect(depois).toMatchObject({ origem: "curadoria", genericoSimilar: true, pendencias: [] });

    const nao = classificarProduto(MED_OUT, "MEDICAMENTO", { ...decisao, genericoSimilar: false });
    expect(nao.genericoSimilar).toBe(false);
  });

  it("decisão vence o fornecedor, e volta para revisão quando o NCM/classe muda", () => {
    const decisao = { categoria: "HIGIENE_BELEZA" as const, genericoSimilar: null, assinatura: assinaturaDoProduto(SHAMPOO) };
    expect(classificarProduto(SHAMPOO, "MEDICAMENTO", decisao)).toMatchObject({ categoria: "HIGIENE_BELEZA", pendencias: [] });
    const mudou = classificarProduto({ ...SHAMPOO, ncm: "33049990" }, "MEDICAMENTO", decisao);
    expect(mudou.categoria).toBe("HIGIENE_BELEZA");
    expect(mudou.pendencias).toEqual(["sinal_mudou"]);
  });
});

describe("planilha", () => {
  it("lê o modelo, ignora categoria em branco e recusa o que não reconhece", () => {
    const r = lerPlanilhaFornecedores([
      ["Código", "Fabricante", "Fornecedor", "Categoria"],
      [22, "GEOLAB-SIM", "GEOLAB", "MEDICAMENTO"],
      ["53", "NATULAB", "NATULAB", "NÃO MEDICAMENTO"],
      [70, "X", "X", ""],
      ["abc", "Y", "Y", "MEDICAMENTO"],
      [80, "Z", "Z", "Brinde"],
    ]);
    expect(r.erro).toBeNull();
    expect(r.linhas.map((l) => [l.codFabricante, l.categoria])).toEqual([
      [22, "MEDICAMENTO"],
      [53, "NAO_MEDICAMENTO"],
    ]);
    expect(r.emBranco).toBe(1);
    expect(r.rejeitadas.map((x) => x.motivo)).toEqual(["Código do fabricante inválido", "Categoria não reconhecida"]);
  });

  it("código repetido com categorias diferentes recusa (não há como saber qual vale)", () => {
    const r = lerPlanilhaFornecedores([
      ["Código", "Categoria"],
      [22, "MEDICAMENTO"],
      [22, "HB"],
      [30, "HB"],
      [30, "Higiene e beleza"],
    ]);
    expect(r.linhas.map((l) => l.codFabricante)).toEqual([30]);
    expect(r.rejeitadas[0].motivo).toMatch(/repetido/);
  });

  it("sem cabeçalho não lê nada", () => {
    expect(lerPlanilhaFornecedores([["a", "b"]]).erro).toMatch(/Código/);
  });

  it("compara contra o cadastro: altera, mantém e aponta código desconhecido", () => {
    const c = compararImportacao(
      [
        { codFabricante: 1, categoria: "MEDICAMENTO" },
        { codFabricante: 2, categoria: "CORRELATO" },
        { codFabricante: 9, categoria: "CORRELATO" },
      ],
      new Map([[1, "MEDICAMENTO" as const]]),
      new Set([1, 2]),
    );
    expect(c).toEqual({ alterar: [{ codFabricante: 2, de: null, para: "CORRELATO" }], iguais: 1, desconhecidos: [9] });
  });
});

describe("alerta", () => {
  const cfg: ConfigAlerta = {
    ativo: true,
    destinoIds: [1],
    diasSemana: [1, 2, 3, 4, 5],
    horaInicio: 8,
    horaFim: 18,
    intervaloMin: 15,
    avisarFornecedores: true,
    avisarCuradoria: false,
    avisarResolvido: true,
  };
  /* Quinta, 05/11/2026, horário de SP (UTC-3, sem horário de verão) — a VM roda em UTC. */
  const as = (h: number, m = 0) => new Date(Date.UTC(2026, 10, 5, h + 3, m));
  const vazio = { avisadoEm: null, ultimoEnvioEm: null };

  it("primeiro aviso, repetição no intervalo (com folga do cron) e silêncio entre eles", () => {
    expect(decidirAlerta(cfg, vazio, 3, as(10))).toEqual({ acao: "avisar", repeticao: false });
    const enviado = { avisadoEm: as(10).getTime() + 2_000, ultimoEnvioEm: as(10).getTime() + 2_000 };
    expect(decidirAlerta(cfg, enviado, 3, as(10, 10)).acao).toBe("nada");
    expect(decidirAlerta(cfg, enviado, 3, new Date(as(10, 15).getTime() + 1_000))).toEqual({ acao: "avisar", repeticao: true });
  });

  it("zerou: resolvido só se algo foi avisado, e só dentro da agenda", () => {
    const avisado = { avisadoEm: as(9).getTime(), ultimoEnvioEm: as(9).getTime() };
    expect(decidirAlerta(cfg, avisado, 0, as(10)).acao).toBe("resolvido");
    expect(decidirAlerta(cfg, vazio, 0, as(10)).acao).toBe("nada");
    expect(decidirAlerta(cfg, avisado, 0, as(19)).acao).toBe("nada");
    expect(decidirAlerta({ ...cfg, avisarResolvido: false }, avisado, 0, as(10)).acao).toBe("limpar");
  });

  it("fora da agenda (sábado, ou 18h com fim exclusivo) não avisa", () => {
    expect(decidirAlerta(cfg, vazio, 3, new Date(Date.UTC(2026, 10, 7, 13, 0))).acao).toBe("nada");
    expect(decidirAlerta(cfg, vazio, 3, as(18)).acao).toBe("nada");
  });

  it("a contagem respeita o que o alerta vigia", () => {
    const p = { fornecedores: ["A", "B"], produtos: 40 };
    expect(contagemDoAlerta(cfg, p)).toBe(2);
    expect(contagemDoAlerta({ avisarFornecedores: false, avisarCuradoria: true }, p)).toBe(40);
    expect(mensagemDoAlerta({ avisarFornecedores: false, avisarCuradoria: false }, p, null)).toBeNull();
    expect(mensagemDoAlerta(cfg, p, "https://x/negocios/fornecedores")).toMatch(/2 fornecedores[\s\S]*• A[\s\S]*https:\/\/x/);
  });

  it("valida a configuração", () => {
    expect(problemaNoAlerta(cfg)).toBeNull();
    expect(problemaNoAlerta({ ...cfg, intervaloMin: 2 })).toMatch(/intervalo/);
    expect(problemaNoAlerta({ ...cfg, destinoIds: [] })).toMatch(/contato/);
    expect(problemaNoAlerta({ ...cfg, ativo: false, destinoIds: [] })).toBeNull();
  });
});

describe("trava: o servidor não deixa a sugestão gravar sozinha", () => {
  it("a única escrita de decisão de produto passa por quem confirmou (decididoPor)", () => {
    const fonte = readFileSync("server/fornecedoresClassificacao.ts", "utf8");
    const inserts = fonte.match(/insert\(gnProdutoDecisao\)/g) ?? [];
    expect(inserts.length).toBe(1);
    expect(fonte).toMatch(/decididoPor:\s*userId/);
  });
});
