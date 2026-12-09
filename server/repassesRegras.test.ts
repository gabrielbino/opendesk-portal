/**
 * Regras estruturadas do contrato de repasse (shared/repassesRegras.ts). Os cenários usam o texto
 * dos contratos reais transcritos em docs/repasses-regras-contratos.md.
 *
 * As travas pegam falhas SILENCIOSAS — a apuração devolve um número plausível e errado: a ordem das
 * linhas ("OL Teuto" antes de "Demais OLs"), item de CNPJ fora do escopo entrando na conta, a faixa
 * pegando o degrau errado, o teto de OL, e o valor pago pela indústria somando no total da OpenDesk.
 */
import { describe, expect, it } from "vitest";

import {
  apurarPeriodo,
  classeDoProduto,
  cruzamentosDeEscopo,
  descreverCruzamento,
  contarSelos,
  descreverSeletor,
  ehPoliticaOl,
  explicarItem,
  FABRICANTES_CITADOS,
  faixaAtingida,
  linhaDoItem,
  regrasDocumentoSchema,
  type ItemCompra,
  type RegrasDocumentoEntrada,
} from "@shared/repassesRegras";

const LOJA = "93487326000176";
const OUTRA = "11111111000191";

function documento(parcial: Partial<RegrasDocumentoEntrada> = {}) {
  return regrasDocumentoSchema.parse({
    versao: 1,
    fonte: { arquivo: "x.pdf", leitura: "texto" },
    escopo: { cnpjs: [{ cnpj: LOJA }] },
    vigencia: {},
    meta: { descontaDevolucao: true, minimos: [] },
    faixas: [{ apartirDe: 0, inclusivo: true }],
    faixasNota: {},
    linhas: [],
    condicoes: { semDebitosPendentes: true },
    pagamento: { apuracao: "mensal", periodicidade: "mensal" },
    observacoes: [],
    ...parcial,
  });
}

function item(p: Partial<ItemCompra>): ItemCompra {
  return { cnpj: LOJA, valor: 100, devolucao: 0, politica: null, classe: null, codFabricante: null, grupos: [], ...p };
}

/* Dalila: "Compras de Genéricos, Similares, Alimentos: 3%" e "OLS todas as industrias (Exceto Higiene e Beleza): 1%". */
const DALILA = documento({
  meta: { descontaDevolucao: true, minimos: [{ valor: 15000, periodo: "mensal" }] },
  linhas: [
    {
      rotulo: "OLs (exceto Higiene e Beleza)",
      seletor: { negociacao: "ol", excluiClasses: ["HIGIENE_BELEZA"] },
      percentuais: [1],
    },
    {
      rotulo: "Genéricos, Similares e Alimentos",
      seletor: {
        negociacao: "fora_ol",
        incluiClasses: ["MED_GENERICO_SIMILAR"],
        incluiFabricantes: [FABRICANTES_CITADOS.ECOFITUS, FABRICANTES_CITADOS.MAXINUTRI],
      },
      percentuais: [3],
    },
  ],
});

describe("classe do produto", () => {
  it("medicamento se divide pelo Genéricos e Similares da classificação", () => {
    expect(classeDoProduto("MEDICAMENTO", true)).toBe("MED_GENERICO_SIMILAR");
    expect(classeDoProduto("MEDICAMENTO", null)).toBe("MED_GENERICO_SIMILAR");
    expect(classeDoProduto("MEDICAMENTO", false)).toBe("MED_REFERENCIA");
    expect(classeDoProduto("HIGIENE_BELEZA", null)).toBe("HIGIENE_BELEZA");
    expect(classeDoProduto(null, null)).toBeNull();
  });
});

describe("política OL", () => {
  it("OL como palavra no nome; não pega palavra que só contém as letras", () => {
    expect(ehPoliticaOl("OL PDVLINK_TEUTO")).toBe(true);
    expect(ehPoliticaOl("PDVLINK_TEUTO OL")).toBe(true);
    expect(ehPoliticaOl("OL_TUDOFARMA")).toBe(true);
    expect(ehPoliticaOl("CONTROLE")).toBe(false);
    expect(ehPoliticaOl("MED 63D")).toBe(false);
    expect(ehPoliticaOl(null)).toBe(false);
  });
});

describe("linha do item", () => {
  it("OL de Higiene e Beleza não recebe na Dalila (o contrato exclui), e não cai na linha de G+S", () => {
    const hb = item({ politica: "OL TEUTO", classe: "HIGIENE_BELEZA" });
    expect(linhaDoItem(DALILA.linhas, hb)).toBeNull();
  });

  it("genérico comprado em OL vai para a linha de OL, não para a de G+S", () => {
    expect(linhaDoItem(DALILA.linhas, item({ politica: "OL TEUTO", classe: "MED_GENERICO_SIMILAR" }))).toBe(0);
    expect(linhaDoItem(DALILA.linhas, item({ classe: "MED_GENERICO_SIMILAR" }))).toBe(1);
  });

  it("Ecofitus entra pelo fabricante, qualquer que seja a classe; referência fica de fora", () => {
    expect(linhaDoItem(DALILA.linhas, item({ codFabricante: 10, classe: "ALIMENTO_SUPLEMENTO" }))).toBe(1);
    expect(linhaDoItem(DALILA.linhas, item({ classe: "MED_REFERENCIA" }))).toBeNull();
  });

  /* TRAVA: a primeira linha que aceita leva o item — senão "Demais OLs" engoliria o OL Teuto. */
  it("trava: OL Teuto antes de Demais OLs (CRUZ VERDE)", () => {
    const linhas = documento({
      linhas: [
        { rotulo: "OL Teuto", seletor: { negociacao: "ol", olIndustrias: ["TEUTO"] }, percentuais: [3] },
        { rotulo: "Demais OLs", seletor: { negociacao: "ol" }, percentuais: [1] },
      ],
    }).linhas;
    expect(linhaDoItem(linhas, item({ politica: "OL PDVLINK_TEUTO" }))).toBe(0);
    expect(linhaDoItem(linhas, item({ politica: "OL CLOSEUP" }))).toBe(1);
  });

  it("grupo de fraldas excluído (Farmalan)", () => {
    const linhas = documento({
      linhas: [
        {
          rotulo: "Não medicamentos",
          seletor: { negociacao: "fora_ol", incluiClasses: ["HIGIENE_BELEZA"], excluiGrupos: ["FRALDAS"] },
          percentuais: [1],
        },
      ],
    }).linhas;
    expect(linhaDoItem(linhas, item({ classe: "HIGIENE_BELEZA", grupos: ["FRALDAS"] }))).toBeNull();
    expect(linhaDoItem(linhas, item({ classe: "HIGIENE_BELEZA" }))).toBe(0);
  });
});

describe("faixa", () => {
  it("acima de × a partir de", () => {
    const faixas = [
      { apartirDe: 7000, inclusivo: false },
      { apartirDe: 12000, inclusivo: false },
    ];
    expect(faixaAtingida(faixas, 7000)).toBeNull();
    expect(faixaAtingida(faixas, 7000.01)).toBe(0);
    expect(faixaAtingida(faixas, 12000)).toBe(0);
    expect(faixaAtingida(faixas, 12000.01)).toBe(1);
    expect(faixaAtingida([{ apartirDe: 85000, inclusivo: true }], 85000)).toBe(0);
  });

  it("Franchising: 'até 149.999' começa no zero; os centavos entre faixas ficam com a de baixo", () => {
    const faixas = [
      { apartirDe: 0, inclusivo: true },
      { apartirDe: 150000, inclusivo: true },
      { apartirDe: 180000, inclusivo: false },
    ];
    expect(faixaAtingida(faixas, 1)).toBe(0);
    expect(faixaAtingida(faixas, 149999.5)).toBe(0);
    expect(faixaAtingida(faixas, 179999.5)).toBe(1);
    expect(faixaAtingida(faixas, 180000)).toBe(1);
    expect(faixaAtingida(faixas, 180000.01)).toBe(2);
  });
});

describe("apuração", () => {
  it("Dalila: meta com devolução, OL 1% e G+S 3%", () => {
    const r = apurarPeriodo(
      DALILA,
      [
        [
          item({ valor: 10000, classe: "MED_GENERICO_SIMILAR", devolucao: 500 }),
          item({ valor: 4000, politica: "OL TEUTO", classe: "MED_GENERICO_SIMILAR" }),
          item({ valor: 3000, classe: "HIGIENE_BELEZA" }),
        ],
      ],
      { debitosPendentes: false },
    );
    expect(r.meta).toBe(16500);
    expect(r.status).toBe("devido");
    expect(r.linhas.map((l) => l.valor)).toEqual([40, 285]);
    expect(r.total).toBe(325);
    expect(r.semLinha).toBe(3000);
  });

  /* TRAVA: só os CNPJs do escopo entram. Sem o filtro, a loja de outro contrato somaria aqui. */
  it("trava: item de CNPJ fora do escopo não entra na meta nem na base", () => {
    const r = apurarPeriodo(
      DALILA,
      [[item({ valor: 20000, classe: "MED_GENERICO_SIMILAR" }), item({ cnpj: OUTRA, valor: 50000, classe: "MED_GENERICO_SIMILAR" })]],
      { debitosPendentes: false },
    );
    expect(r.meta).toBe(20000);
    expect(r.total).toBe(600);
  });

  it("abaixo do mínimo, repasse zero", () => {
    const r = apurarPeriodo(DALILA, [[item({ valor: 14999.99, classe: "MED_GENERICO_SIMILAR" })]], {
      debitosPendentes: false,
    });
    expect(r.status).toBe("zero");
    expect(r.total).toBe(0);
  });

  it("débito pendente suspende o pagamento, mas mostra o valor da linha", () => {
    const r = apurarPeriodo(DALILA, [[item({ valor: 20000, classe: "MED_GENERICO_SIMILAR" })]], {
      debitosPendentes: true,
    });
    expect(r.status).toBe("suspenso");
    expect(r.linhas[1].valor).toBe(600);
  });

  it("Morada: mínimo trimestral E mensal — um mês abaixo de 20 mil zera o trimestre", () => {
    const Morada = documento({
      meta: {
        descontaDevolucao: true,
        minimos: [
          { valor: 60000, periodo: "trimestral" },
          { valor: 20000, periodo: "mensal" },
        ],
      },
      pagamento: { apuracao: "trimestral", periodicidade: "trimestral" },
      linhas: [{ rotulo: "G+S", seletor: { negociacao: "fora_ol", incluiClasses: ["MED_GENERICO_SIMILAR"] }, percentuais: [3] }],
    });
    const mes = (v: number) => [item({ valor: v, classe: "MED_GENERICO_SIMILAR" })];
    expect(apurarPeriodo(Morada, [mes(30000), mes(30000), mes(19999)], { debitosPendentes: false }).status).toBe("zero");
    const ok = apurarPeriodo(Morada, [mes(20000), mes(20000), mes(20000)], { debitosPendentes: false });
    expect(ok.status).toBe("devido");
    expect(ok.total).toBe(1800);
  });

  /* TRAVA: o teto limita a BASE de OL a 10% das compras totais (Serena, leitura A1). */
  it("trava: teto da base de OL", () => {
    const Serena = documento({
      linhas: [
        { rotulo: "OLs", seletor: { negociacao: "ol" }, percentuais: [4], tetoBasePctMeta: 10 },
        { rotulo: "G+S", seletor: { negociacao: "fora_ol", incluiClasses: ["MED_GENERICO_SIMILAR"] }, percentuais: [4] },
      ],
    });
    const r = apurarPeriodo(
      Serena,
      [[item({ valor: 5000, politica: "OL X" }), item({ valor: 25000, classe: "MED_GENERICO_SIMILAR" })]],
      { debitosPendentes: false },
    );
    expect(r.linhas[0].baseSemTeto).toBe(5000);
    expect(r.linhas[0].base).toBe(3000);
    expect(r.linhas[0].valor).toBe(120);
  });

  /* TRAVA: o que a indústria paga ("OL GEOLAB … ATRAVÉS DA INDÚSTRIA") não soma no total da OpenDesk. */
  it("trava: linha paga pela indústria fica fora do total", () => {
    const farmalan = documento({
      linhas: [{ rotulo: "OL Geolab", seletor: { negociacao: "ol", olIndustrias: ["GEOLAB"] }, percentuais: [6], pagoPor: "industria" }],
    });
    const r = apurarPeriodo(farmalan, [[item({ valor: 1000, politica: "OL GEOLAB" })]], { debitosPendentes: false });
    expect(r.linhas[0].valor).toBe(60);
    expect(r.total).toBe(0);
  });

  it("Unifarma: abaixo da 1ª faixa nada é pago, nem o OL (leitura A9)", () => {
    const unifarma = documento({
      faixas: [
        { apartirDe: 2500, inclusivo: false },
        { apartirDe: 5000, inclusivo: false },
      ],
      linhas: [{ rotulo: "OL", seletor: { negociacao: "ol" }, percentuais: [1, 1] }],
    });
    expect(apurarPeriodo(unifarma, [[item({ valor: 2000, politica: "OL X" })]], { debitosPendentes: false }).status).toBe("zero");
  });
});

describe("documento", () => {
  it("recusa linha com um percentual a menos que as faixas", () => {
    const r = regrasDocumentoSchema.safeParse({
      ...documento(),
      faixas: [
        { apartirDe: 6000, inclusivo: false },
        { apartirDe: 10000, inclusivo: false },
      ],
      linhas: [{ rotulo: "G+S", seletor: { negociacao: "fora_ol" }, percentuais: [2] }],
    });
    expect(r.success).toBe(false);
  });

  it("conta os selos", () => {
    const d = documento({
      vigencia: { nota: { trecho: "x", ambiguos: [{ codigo: "A4", pergunta: "qual início?", leitura: "a cláusula de vigência" }] } },
    });
    expect(contarSelos(d)).toEqual({ ambiguos: 1, respondidas: 0, naoConformes: 0 });
  });

  it("dúvida respondida sai dos ambíguos, conta uma vez e não entra nas leituras usadas", () => {
    const A24 = { codigo: "A24", pergunta: "Toda devolução desconta?", resposta: "Sim.", por: "Negócio", em: 1 };
    const d = documento({
      meta: { descontaDevolucao: true, minimos: [], nota: { respostas: [A24] }, notaDevolucao: { respostas: [A24] } },
    });
    expect(contarSelos(d)).toEqual({ ambiguos: 0, respondidas: 1, naoConformes: 0 });
    expect(apurarPeriodo(d, [[item({ valor: 10 })]], { debitosPendentes: false }).ambiguosUsados).toEqual([]);
  });

  it("a MOVA entra como Ecofitus (A20 respondida)", () => {
    expect(linhaDoItem(DALILA.linhas, item({ codFabricante: 538525, classe: "CORRELATO" }))).toBe(1);
  });

  it("descreve o seletor em português", () => {
    expect(descreverSeletor(DALILA.linhas[0].seletor)).toBe("OL (qualquer indústria) · exceto Higiene e beleza");
    expect(descreverSeletor(DALILA.linhas[1].seletor)).toBe("Genéricos e Similares, Ecofitus e Maxinutri · fora de OL");
  });
});

describe("memória de cálculo", () => {
  const A5 = { codigo: "A5", pergunta: "Alimentos é a categoria inteira?", leitura: "Ecofitus e Maxinutri." };
  const A6 = { codigo: "A6", pergunta: "Base exclui OL, escala paga OL?", leitura: "A escala." };
  const comDuvidas = documento({
    ...DALILA,
    linhas: [
      { ...DALILA.linhas[0], nota: { trecho: "\"OLS … 1%\"", ambiguos: [A6] } },
      { ...DALILA.linhas[1], nota: { trecho: "\"Genéricos, Similares, Alimentos: 3%\"", ambiguos: [A5] } },
    ],
  });

  it("os passos seguem a ordem da conta e o último é o total", () => {
    const r = apurarPeriodo(
      comDuvidas,
      [[item({ valor: 20000, classe: "MED_GENERICO_SIMILAR", devolucao: 1000 }), item({ cnpj: OUTRA, valor: 9 })]],
      { debitosPendentes: false },
    );
    expect(r.passos.map((p) => p.etapa)).toEqual(["escopo", "meta", "minimo", "faixa", "linha", "linha", "sem_linha", "condicao", "resultado"]);
    expect(r.passos[1].valor).toBe(19000);
    /* O Intl separa "R$" do número com espaço sem quebra. */
    expect(r.passos[1].conta?.replace(/ /g, " ")).toBe("R$ 20.000,00 em compras − R$ 1.000,00 de devoluções");
    expect(r.passos.at(-1)).toMatchObject({ etapa: "resultado", valor: r.total, situacao: "ok" });
    expect(r.foraDoEscopo).toEqual({ itens: 1, valor: 9 });
  });

  it("só a dúvida de linha que levou algum item entra nas leituras usadas", () => {
    const r = apurarPeriodo(comDuvidas, [[item({ valor: 20000, classe: "MED_GENERICO_SIMILAR" })]], { debitosPendentes: false });
    expect(r.ambiguosUsados.map((a) => a.codigo)).toEqual(["A5"]);
  });

  it("sem compra no período não há repasse, nem em contrato sem mínimo", () => {
    const semMinimo = documento({ linhas: [{ rotulo: "Tudo", seletor: { negociacao: "qualquer" }, percentuais: [1] }] });
    const r = apurarPeriodo(semMinimo, [[]], { debitosPendentes: null });
    expect(r.status).toBe("zero");
    expect(r.passos.find((p) => p.etapa === "faixa")?.conta).toBe("Nenhuma compra no período");
  });

  it("débito não verificado não é afirmado como inexistente", () => {
    const r = apurarPeriodo(DALILA, [[item({ valor: 20000, classe: "MED_GENERICO_SIMILAR" })]], { debitosPendentes: null });
    expect(r.status).toBe("devido");
    expect(r.passos.find((p) => p.etapa === "condicao")).toMatchObject({ conta: "Não verificado", situacao: "info" });
  });

  it("o passo que barra o repasse é marcado", () => {
    const r = apurarPeriodo(DALILA, [[item({ valor: 100, classe: "MED_GENERICO_SIMILAR" })]], { debitosPendentes: false });
    expect(r.passos.find((p) => p.etapa === "minimo")?.situacao).toBe("barrou");
    expect(r.passos.at(-1)).toMatchObject({ valor: 0, situacao: "barrou" });
  });

  it("o caminho do produto pelas linhas diz por que cada uma recusou", () => {
    const hb = explicarItem(DALILA.linhas, item({ politica: "OL TEUTO", classe: "HIGIENE_BELEZA" }));
    expect(hb.linha).toBeNull();
    expect(hb.avaliacoes.map((a) => a.motivo)).toEqual([
      "Higiene e beleza está excluída desta linha",
      "foi comprado em OL (OL TEUTO), negociação à parte",
    ]);
    const gs = explicarItem(DALILA.linhas, item({ classe: "MED_GENERICO_SIMILAR" }));
    expect(gs).toMatchObject({ linha: 1, avaliacoes: [{ aceita: false }, { aceita: true, motivo: "fora de OL · Genéricos e Similares" }] });
    expect(explicarItem(DALILA.linhas, item({ classe: null })).avaliacoes[1].motivo).toContain("sem categoria");
  });
});

describe("escopo entre contratos", () => {
  const VIG = { vigenciaInicio: "2026-04-01", vigenciaFim: "2026-06-30" };
  const CRUZ_AZUL = { id: 300011, parceiro: "CRUZ VERDE", ...VIG, titular: "09.975.558/0001-67", cnpjs: ["09975558000167"] };
  const MORADA = {
    id: 300012,
    parceiro: "MORADA",
    ...VIG,
    titular: "09.403.284/0004-84",
    cnpjs: ["09403284000484", "09975558000167"],
  };

  it("titular de um e loja do outro é ACEITO, dos dois lados (Morada × CRUZ VERDE)", () => {
    expect(cruzamentosDeEscopo(MORADA, [CRUZ_AZUL, MORADA])).toEqual([
      { cnpj: "09.975.558/0001-67", contratoId: 300011, parceiro: "CRUZ VERDE", papelAqui: "loja", papelLa: "titular", aceito: true },
    ]);
    expect(cruzamentosDeEscopo(CRUZ_AZUL, [CRUZ_AZUL, MORADA])[0]).toMatchObject({ papelAqui: "titular", papelLa: "loja", aceito: true });
  });

  it("titular dos dois é duplicidade, mesmo com o escopo vazio (TETA cadastrada duas vezes)", () => {
    const a = { id: 300004, parceiro: "REDE TETA", vigenciaInicio: "2026-03-01", vigenciaFim: "2027-02-28", titular: "09751629000148", cnpjs: [] };
    const b = { ...a, id: 300020, parceiro: "TETA" };
    const [c] = cruzamentosDeEscopo(a, [a, b]);
    expect(c).toMatchObject({ contratoId: 300020, papelAqui: "titular", papelLa: "titular", aceito: false });
    expect(descreverCruzamento(c)).toContain("duplicidade");
  });

  it("loja dos dois é conflito; vigências que não se cruzam não contam; conflito vem primeiro", () => {
    const a = { id: 1, parceiro: "A", ...VIG, titular: "11111111000191", cnpjs: ["09971111000110", "09975558000167"] };
    const b = { id: 2, parceiro: "B", ...VIG, titular: "22222222000191", cnpjs: ["09971111000110"] };
    const futuro = { ...b, id: 3, vigenciaInicio: "2027-01-01", vigenciaFim: "2027-12-31" };
    const r = cruzamentosDeEscopo(a, [CRUZ_AZUL, a, b, futuro]);
    expect(r.map((c) => [c.contratoId, c.aceito])).toEqual([
      [2, false],
      [300011, true],
    ]);
  });
});
