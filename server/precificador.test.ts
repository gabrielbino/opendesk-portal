import { describe, expect, it } from "vitest";

import { itemDoBanco, itemParaBanco } from "./db/precificadorItem";
import {
  ITEM_COLUNAS,
  itemColunasEmMassa,
  itemColunasExport,
  itemColunasTabela,
  RETENCAO_DIAS,
  descontoDePreco,
  ehMedicamento,
  itemSchema,
  alvoDe,
  alvoPermitido,
  alvosPermitidos,
  aplicarEmMassa,
  dataLimiteRetencao,
  deColunas,
  destinoRotulo,
  etapaAnterior,
  etapaAtual,
  etapaOpcional,
  EM_DESENVOLVIMENTO,
  aplicarCalculo,
  curvaDoItem,
  contarPorCurva,
  CURVAS_ABC,
  aplicarCurva,
  categoriaProduto,
  tipoEmDesenvolvimento,
  ufEmDesenvolvimento,
  ufSoParaAdmin,
  LIBERADO_PARA_ADMIN,
  deducaoTotal,
  fracaoPisCofins,
  etapaAplicavel,
  etapasVisiveis,
  arredondar,
  mcDePreco,
  mcMaxima,
  memoriaCalculo,
  stDoPreco,
  vlComStDePreco,
  vlMcDePreco,
  mkDePreco,
  parametrosProprios,
  aceitaCustoInformado,
  custoInformado,
  editarCusto,
  premissasDoItem,
  precoDeMc,
  precoDeMk,
  recalcularLinha,
  vlIcmsDePreco,
  categoriasDe,
  filtrarPorCategoria,
  limparColunasNaoAplicaveis,
  limparParametrosNaoAplicaveis,
  paraColunas,
  parametroAplicavel,
  valoresDaCategoria,
  proximaEtapa,
  salvarContasSchema,
  salvarItensSchema,
  type ItemPrecificacao,
  type PremissasPreco,
  type PrecificacaoResumo,
} from "@shared/precificador";

/* Contextos dos testes de recorte. A REGIÃO entrou em set/2026, quando passaram a existir colunas e
   parâmetros só do RS (substituição tributária): antes bastava a aplicação. SC é a região de
   referência aqui porque é a que NÃO tem ST — é nela que o recorte por `soEmUf` precisa esconder. */
const PRECIF_SC = { tipo: "precificacao" as const, uf: "SC" as const };
const COTACAO_SC = { tipo: "cotacao" as const, uf: "SC" as const };
const PRECIF_RS = { tipo: "precificacao" as const, uf: "RS" as const };

const base: PrecificacaoResumo = {
  idPrecificacao: 1,
  ufOrigem: "SC",
  tipo: "precificacao",
  status: "rascunho",
  etapa: null,
  cdSolicitante: null,
  cdCliente: null,
  rgTributaria: null,
  temContas: false,
  temParametros: false,
};

/**
 * Item completo e válido — a fábrica dos testes de item.
 *
 * Fica no escopo do módulo porque DOIS blocos precisam dela (aplicação em massa e a limpeza de
 * borda); duplicá-la faria os dois divergirem no dia em que o `itemSchema` ganhar um campo.
 */
const item = (cd: number): ItemPrecificacao => ({
  cdProduto: cd,
  tipoProduto: "MEDICAMENTOS",
  codigoBarra: "7896004780016",
  fornecedor: "MULTILAB - JAGUARIUNA",
  codClaTri: "71",
  ncm: "30041011",
  cest: "1300300",
  prcVendaAtual: 20,
  pcDesconto: null,
  vlVenda: null,
  mcProduto: 10,
  mkProduto: null,
  vlVerba: null,
  pcVerba: null,
  curva: "A",
  pcComissao: null,
  pcExtra: null,
  pcFrete: null,
  pcRedIcms: null,
  qtEstoque: 100,
  vlCusto: 8,
  vlCustoConsulta: 8,
  pcIcms: 17,
  pcPisCofins: 9.25,
  pcDiferimento: null,
  vlIcms: 1.36,
  vlSt: 0,
  vlComSt: 8,
  pcTxStExtra: null,
  pcIcmsNominal: null,
  vlPmpf: null,
  pcMva: null,
  pcRecBaseIcmsSt: null,
  pcDebIcms: null,
});

describe("dataLimiteRetencao", () => {
  it("mantém uma janela de 60 dias incluindo hoje", () => {
    // 2026-08-26 menos 59 dias = 2026-06-28 (o dia 28 continua; anteriores saem)
    expect(dataLimiteRetencao(new Date("2026-08-26T12:00:00Z"))).toBe("2026-06-28");
  });

  it("aceita janela customizada", () => {
    expect(dataLimiteRetencao(new Date("2026-08-26T00:00:00Z"), 1)).toBe("2026-08-26");
    expect(dataLimiteRetencao(new Date("2026-08-26T00:00:00Z"), 2)).toBe("2026-08-25");
  });

  it("atravessa virada de ano", () => {
    expect(dataLimiteRetencao(new Date("2026-01-05T00:00:00Z"), 10)).toBe("2025-12-27");
  });

  it("usa 60 dias por padrão", () => {
    expect(RETENCAO_DIAS).toBe(60);
  });
});

describe("valor OU percentual", () => {
  it("percentual preenche só pc", () => {
    expect(paraColunas({ modo: "percentual", valor: 12.5 })).toEqual({ pc: 12.5, vl: null });
  });

  it("valor preenche só vl", () => {
    expect(paraColunas({ modo: "valor", valor: 1500 })).toEqual({ pc: null, vl: 1500 });
  });

  it("nulo não preenche nada", () => {
    expect(paraColunas(null)).toEqual({ pc: null, vl: null });
  });

  it("faz o caminho de volta sem perder o modo", () => {
    expect(deColunas(12.5, null)).toEqual({ modo: "percentual", valor: 12.5 });
    expect(deColunas(null, 1500)).toEqual({ modo: "valor", valor: 1500 });
    expect(deColunas(null, null)).toBeNull();
  });

  it("zero é um valor válido (não vira null)", () => {
    expect(deColunas(0, null)).toEqual({ modo: "percentual", valor: 0 });
  });
});

describe("salvarContasSchema", () => {
  it("aceita várias contas distintas", () => {
    const r = salvarContasSchema.safeParse({
      idPrecificacao: 1,
      contas: [
        { cdContaCorrente: 10, verba: { modo: "valor", valor: 500 } },
        { cdContaCorrente: 20, verba: { modo: "percentual", valor: 3 } },
      ],
    });
    expect(r.success).toBe(true);
  });

  it("recusa conta corrente repetida", () => {
    const r = salvarContasSchema.safeParse({
      idPrecificacao: 1,
      contas: [
        { cdContaCorrente: 10, verba: { modo: "valor", valor: 500 } },
        { cdContaCorrente: 10, verba: { modo: "valor", valor: 100 } },
      ],
    });
    expect(r.success).toBe(false);
  });

  it("recusa percentual acima de 100", () => {
    const r = salvarContasSchema.safeParse({
      idPrecificacao: 1,
      contas: [{ cdContaCorrente: 10, verba: { modo: "percentual", valor: 101 } }],
    });
    expect(r.success).toBe(false);
  });
});

describe("etapaAtual", () => {
  it("a coluna etapa manda quando existe (etapas opcionais)", () => {
    expect(etapaAtual({ ...base, etapa: "parametros", cdSolicitante: null })).toBe("parametros");
  });

  it("sem tipo definido, começa na escolha da aplicação", () => {
    expect(etapaAtual({ ...base, tipo: null })).toBe("tipo");
  });

  it("com tipo e sem solicitante, cai no solicitante", () => {
    expect(etapaAtual(base)).toBe("solicitante");
  });

  it("precificação NÃO pede alvo nem contas, em região nenhuma", () => {
    expect(etapaAtual({ ...base, cdSolicitante: 7 })).toBe("parametros");
    expect(etapaAtual({ ...base, cdSolicitante: 7, ufOrigem: "RS" })).toBe("parametros");
  });

  it("só a cotação segue pedindo o alvo", () => {
    expect(etapaAtual({ ...base, cdSolicitante: 7, tipo: "cotacao" })).toBe("alvo");
  });

  it("com destino resolvido, precificação vai direto a parâmetros (contas dispensada)", () => {
    expect(etapaAtual({ ...base, cdSolicitante: 7, rgTributaria: 3 })).toBe("parametros");
    expect(etapaAtual({ ...base, cdSolicitante: 7, cdCliente: 99 })).toBe("parametros");
  });

  it("em COTAÇÃO as contas seguem sendo cobradas", () => {
    const cotacao = { ...base, tipo: "cotacao" as const, cdSolicitante: 7, cdCliente: 99 };
    expect(etapaAtual(cotacao)).toBe("contas");
    expect(etapaAtual({ ...cotacao, temContas: true })).toBe("parametros");
  });

  it("cabeçalho completo cai nos itens", () => {
    expect(
      etapaAtual({ ...base, cdSolicitante: 7, cdCliente: 99, temContas: true, temParametros: true }),
    ).toBe("itens");
  });
});

describe("alvoDe", () => {
  it("prioriza regra tributária quando presente", () => {
    expect(alvoDe({ ...base, rgTributaria: 3 })).toEqual({ alvo: "regra", codigo: 3 });
  });

  it("devolve cliente quando é o caso", () => {
    expect(alvoDe({ ...base, cdCliente: 99 })).toEqual({ alvo: "cliente", codigo: 99 });
  });

  it("null sem alvo", () => {
    expect(alvoDe(base)).toBeNull();
  });

  it("cotação aceita SÓ cliente", () => {
    expect(alvosPermitidos("cotacao")).toEqual(["cliente"]);
    expect(alvoPermitido("cotacao", "regra")).toBe(false);
    expect(alvoPermitido("cotacao", "cliente")).toBe(true);
  });

  it("sem tipo definido ainda, não restringe", () => {
    expect(alvosPermitidos(null)).toEqual(["regra", "cliente"]);
  });
});

describe("registro de colunas dos itens", () => {
  it("não tem key duplicada", () => {
    const keys = ITEM_COLUNAS.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("os 4 campos de aplicação em massa são os combinados com o negócio", () => {
    expect(itemColunasEmMassa(COTACAO_SC).map((c) => c.key)).toEqual([
      "mcProduto",
      "mkProduto",
      "vlVerba",
      "pcVerba",
    ]);
  });

  it("todo campo aplicável em massa também é editável linha a linha", () => {
    for (const c of itemColunasEmMassa(COTACAO_SC)) expect(c.editavel).toBe(true);
  });
});

describe("colunas por aplicação (verba só em cotação)", () => {
  const VERBA = ["vlVerba", "pcVerba"];
  const temVerba = (cs: { key: string }[]) => cs.some((c) => VERBA.includes(c.key));

  it("some das QUATRO saídas ao mesmo tempo em precificação", () => {
    /*
      ⚠️ O modo de falhar aqui é o parcial: a coluna sai da grade e fica na planilha, ou sai da
      grade e sobra na modal. O operador então preenche um campo que a tela diz não existir, ou
      exporta um número que ele nunca viu. Por isso as quatro listas nascem do MESMO `soEm` — e por
      isso este teste cobre as quatro juntas, não uma.
    */
    expect(temVerba(itemColunasTabela(PRECIF_SC))).toBe(false);
    expect(temVerba(itemColunasEmMassa(PRECIF_SC))).toBe(false);
    expect(temVerba(itemColunasExport(PRECIF_SC))).toBe(false);
    expect(temVerba(itemColunasTabela(PRECIF_SC).filter((c) => c.editavel))).toBe(false);
  });

  it("continua inteira em cotação — é lá que a verba vale", () => {
    expect(temVerba(itemColunasTabela(COTACAO_SC))).toBe(true);
    expect(temVerba(itemColunasEmMassa(COTACAO_SC))).toBe(true);
    expect(temVerba(itemColunasExport(COTACAO_SC))).toBe(true);
  });

  it("aplicação ainda não escolhida NÃO esconde nada", () => {
    /* Mesma regra do `parametroAplicavel`: some por decisão, nunca por falta de informação — uma
       coluna que pisca ao carregar o registro é pior que uma coluna a mais. */
    expect(temVerba(itemColunasTabela(null))).toBe(true);
    expect(temVerba(itemColunasExport(undefined))).toBe(true);
  });

  it("o recorte tira SÓ o que declarou `soEm` — o resto da grade fica igual", () => {
    const semVerba = itemColunasTabela(COTACAO_SC).filter((c) => !VERBA.includes(c.key));
    expect(itemColunasTabela(PRECIF_SC).map((c) => c.key)).toEqual(semVerba.map((c) => c.key));
  });
});

describe("limparColunasNaoAplicaveis (a borda antes do banco)", () => {
  const comVerba: ItemPrecificacao = { ...item(1), vlVerba: 500, pcVerba: 3.5 };

  it("PRECIFICAÇÃO zera a verba — inclusive a que já estava gravada no rascunho", () => {
    /*
      ⚠️ É o caso que motivou a guarda existir e o que ela custa: rascunho de precificação salvo
      ANTES da regra mudar tinha verba, e ao ser salvo de novo ela vai a null. Decisão consciente do
      negócio (set/2026) — o campo não se aplica, então o número guardado seria dado órfão: nenhuma
      tela o mostra, nenhuma planilha o exporta, e um dia ele reaparece num relatório sem dono.
    */
    const limpo = limparColunasNaoAplicaveis(PRECIF_SC, comVerba);
    expect(limpo.vlVerba).toBeNull();
    expect(limpo.pcVerba).toBeNull();
  });

  it("COTAÇÃO preserva a verba — é lá que ela vale", () => {
    const limpo = limparColunasNaoAplicaveis(COTACAO_SC, comVerba);
    expect(limpo.vlVerba).toBe(500);
    expect(limpo.pcVerba).toBe(3.5);
  });

  it("aplicação indefinida não apaga nada", () => {
    /* Mesma régua do resto: some por decisão, nunca por falta de informação. Zerar aqui destruiria
       dado de um registro cujo tipo ainda não foi lido. */
    expect(limparColunasNaoAplicaveis(null, comVerba).vlVerba).toBe(500);
  });

  it("não encosta em NENHUM outro campo do item", () => {
    /* O erro fácil numa limpeza derivada de registro é varrer demais. As chaves e os valores dos
       demais campos têm de sair idênticos — só o que declarou recorte muda.
       ⚠️ Em SC isso é a verba (`soEm`) **e as colunas de ST** (`soEmUf`): substituição tributária
       não existe ali, e guardar ST numa precificação de SC seria dado órfão pelo mesmo motivo. */
    const RECORTADOS = [
      "vlVerba", "pcVerba",
      "vlSt", "vlComSt", "pcTxStExtra", "pcIcmsNominal",
      "vlPmpf", "pcMva", "pcRecBaseIcmsSt", "pcDebIcms",
    ];
    const limpo = limparColunasNaoAplicaveis(PRECIF_SC, comVerba);
    expect(Object.keys(limpo).sort()).toEqual(Object.keys(comVerba).sort());
    for (const k of Object.keys(comVerba)) {
      if (RECORTADOS.includes(k)) continue;
      expect(limpo[k as keyof ItemPrecificacao]).toEqual(comVerba[k as keyof ItemPrecificacao]);
    }
  });

  it("no RS o ST SOBREVIVE — o recorte é por região, não uma limpeza geral", () => {
    /* Trava do erro oposto: um `soEmUf` mal escrito zeraria o ST em toda região, e a precificação
       do RS perderia justamente a conta que a distingue — em silêncio, porque a tela mostraria "—"
       como se o produto não tivesse ST. */
    const comSt = { ...comVerba, vlSt: 1.94, vlPmpf: 90.13, pcDebIcms: 17 };
    const limpo = limparColunasNaoAplicaveis(PRECIF_RS, comSt);
    expect(limpo.vlSt).toBe(1.94);
    expect(limpo.vlPmpf).toBe(90.13);
    expect(limpo.pcDebIcms).toBe(17);
    expect(limpo.vlVerba).toBeNull(); // verba segue fora de precificação, nas duas regiões
  });

  it("o resultado continua válido para o `itemSchema`", () => {
    /* Zerar não pode produzir item que o próprio contrato recusa — seria trocar dado órfão por
       erro de gravação. */
    expect(itemSchema.safeParse(limparColunasNaoAplicaveis(PRECIF_SC, comVerba)).success).toBe(
      true,
    );
  });

});

describe("navegação entre etapas", () => {
  it("a ordem começa no tipo e termina nos itens", () => {
    expect(proximaEtapa("tipo")).toBe("solicitante");
    expect(proximaEtapa("solicitante")).toBe("alvo");
    expect(proximaEtapa("alvo")).toBe("contas");
    expect(proximaEtapa("contas")).toBe("parametros");
    expect(proximaEtapa("parametros")).toBe("itens");
    expect(proximaEtapa("itens")).toBeNull();
  });

  it("etapaAnterior é o caminho de volta", () => {
    expect(etapaAnterior("tipo")).toBeNull();
    expect(etapaAnterior("itens")).toBe("parametros");
    expect(etapaAnterior("solicitante")).toBe("tipo");
  });

  it("só contas correntes e parâmetros são opcionais", () => {
    expect(etapaOpcional("contas")).toBe(true);
    expect(etapaOpcional("parametros")).toBe(true);
    expect(etapaOpcional("tipo")).toBe(false);
    expect(etapaOpcional("solicitante")).toBe(false);
    expect(etapaOpcional("alvo")).toBe(false);
    expect(etapaOpcional("itens")).toBe(false);
  });
});

describe("etapas opcionais podem ficar vazias", () => {
  it("contas correntes aceita lista vazia", () => {
    const r = salvarContasSchema.safeParse({ idPrecificacao: 1, contas: [] });
    expect(r.success).toBe(true);
  });
});

describe("itens", () => {

  it("aplicarEmMassa altera o campo em TODOS os itens", () => {
    const r = aplicarEmMassa([item(1), item(2), item(3)], "mcProduto", 12.5);
    expect(r.map((i) => i.mcProduto)).toEqual([12.5, 12.5, 12.5]);
  });

  it("aplicarEmMassa sobrescreve ajuste individual anterior", () => {
    const itens = [{ ...item(1), mcProduto: 30 }, item(2)];
    expect(aplicarEmMassa(itens, "mcProduto", 5).map((i) => i.mcProduto)).toEqual([5, 5]);
  });

  it("aplicarEmMassa não mexe nos outros campos", () => {
    const r = aplicarEmMassa([item(1)], "vlVerba", 2);
    expect(r[0]!.mcProduto).toBe(10);
    expect(r[0]!.vlCusto).toBe(8);
    expect(r[0]!.vlVerba).toBe(2);
  });

  it("aplicarEmMassa aceita limpar o campo (null)", () => {
    expect(aplicarEmMassa([item(1)], "mcProduto", null)[0]!.mcProduto).toBeNull();
  });

  it("não é mutação: a lista original fica intacta", () => {
    const original = [item(1)];
    aplicarEmMassa(original, "mcProduto", 99);
    expect(original[0]!.mcProduto).toBe(10);
  });

  it("schema recusa o mesmo produto duas vezes", () => {
    const r = salvarItensSchema.safeParse({ idPrecificacao: 1, itens: [item(5), item(5)] });
    expect(r.success).toBe(false);
  });

  it("schema aceita lista vazia e produtos distintos", () => {
    expect(salvarItensSchema.safeParse({ idPrecificacao: 1, itens: [] }).success).toBe(true);
    expect(salvarItensSchema.safeParse({ idPrecificacao: 1, itens: [item(1), item(2)] }).success).toBe(true);
  });
});

describe("destinoRotulo", () => {
  it("usa 'Regra tributária' (não 'região')", () => {
    expect(destinoRotulo({ rgTributaria: 3, cdCliente: null })).toBe("Regra tributária 3");
  });

  it("cliente quando é o caso", () => {
    expect(destinoRotulo({ rgTributaria: null, cdCliente: 1004 })).toBe("Cliente 1004");
  });

  it("travessão quando não há destino", () => {
    expect(destinoRotulo({ rgTributaria: null, cdCliente: null })).toBe("—");
  });
});

describe("parâmetros por aplicação (investimento só em cotação)", () => {
  const cheio = { pcComissao: 3, pcFrete: 4, investimento: { modo: "valor", valor: 250 } as const };

  it("precificação não usa investimento; cotação usa", () => {
    expect(parametroAplicavel(PRECIF_SC, "investimento")).toBe(false);
    expect(parametroAplicavel(COTACAO_SC, "investimento")).toBe(true);
  });

  it("comissão e frete valem nas duas aplicações", () => {
    for (const t of ["precificacao", "cotacao"] as const) {
      expect(parametroAplicavel({ tipo: t, uf: "SC" }, "pcComissao")).toBe(true);
      expect(parametroAplicavel({ tipo: t, uf: "SC" }, "pcFrete")).toBe(true);
    }
  });

  it("tipo ainda não escolhido não esconde nada", () => {
    expect(parametroAplicavel(null, "investimento")).toBe(true);
    expect(parametroAplicavel(null, "pcTxStExtra")).toBe(true);
  });

  it("servidor zera o investimento numa precificação, preservando o resto", () => {
    /* ⚠️ A taxa extra some junto em SC — não por ser de precificação, mas por ser de REGIÃO: ela
       pressupõe substituição tributária, que não existe ali. */
    expect(limparParametrosNaoAplicaveis(PRECIF_SC, cheio)).toEqual({
      pcComissao: 3,
      pcFrete: 4,
      pcTxStExtra: null,
      investimento: null,
    });
  });

  it("não mexe em nada numa cotação", () => {
    expect(limparParametrosNaoAplicaveis(COTACAO_SC, cheio)).toEqual({ ...cheio, pcTxStExtra: null });
  });

  it("a taxa extra sobre o ST é por REGIÃO, não por aplicação", () => {
    /* É a primeira regra do módulo que recorta por região em vez de aplicação. O modo de falhar é
       silencioso: se o recorte olhasse só a aplicação, o campo apareceria em SC, o operador o
       preencheria e a 1026 — que não declara `txst_extra` — nem o receberia. Número digitado sem
       efeito nenhum é pior que campo ausente. */
    expect(parametroAplicavel(PRECIF_RS, "pcTxStExtra")).toBe(true);
    expect(parametroAplicavel(PRECIF_SC, "pcTxStExtra")).toBe(false);
    expect(parametroAplicavel({ tipo: "cotacao", uf: "RS" }, "pcTxStExtra")).toBe(true);
    /* O PR tem ST (1039, cópia da regra do RS): ganha o parâmetro e as colunas do ST, SC não. */
    const PRECIF_PR = { tipo: "precificacao" as const, uf: "PR" as const };
    expect(parametroAplicavel(PRECIF_PR, "pcTxStExtra")).toBe(true);
    const chaves = (ctx: typeof PRECIF_PR | typeof PRECIF_SC) =>
      itemColunasTabela(ctx).map((c) => c.key as string);
    expect(chaves(PRECIF_PR)).toEqual(expect.arrayContaining(["vlSt", "vlComSt"]));
    expect(chaves(PRECIF_SC)).not.toContain("vlSt");
    /* E os demais parâmetros seguem valendo nas duas regiões — o recorte tira só quem se declarou. */
    for (const campo of ["pcComissao", "pcExtra", "pcFrete"] as const) {
      expect(parametroAplicavel(PRECIF_SC, campo)).toBe(true);
      expect(parametroAplicavel(PRECIF_RS, campo)).toBe(true);
    }
  });

  it("o servidor PRESERVA a taxa extra no RS e a zera em SC", () => {
    const comTxSt = { ...cheio, pcTxStExtra: 1.5 };
    expect(limparParametrosNaoAplicaveis(PRECIF_RS, comTxSt).pcTxStExtra).toBe(1.5);
    expect(limparParametrosNaoAplicaveis(PRECIF_SC, comTxSt).pcTxStExtra).toBeNull();
  });

  it("é idempotente e não muta a entrada", () => {
    const uma = limparParametrosNaoAplicaveis(PRECIF_SC, cheio);
    expect(limparParametrosNaoAplicaveis(PRECIF_SC, uma)).toEqual(uma);
    expect(cheio.investimento).not.toBeNull();
  });
});

describe("catálogo de produtos: categoria → valores → itens", () => {
  /** Catálogo mínimo com fornecedor e sub-linha REPETIDOS — é o que dá o que agrupar. */
  const p = (
    cdProduto: number,
    descricao: string,
    fornecedor: string,
    subLinha: string,
    qtEstoque: number | null = null,
  ) => ({
    cdProduto, descricao, fornecedor, subLinha, qtEstoque,
    vlCusto: null, pcIcms: null, pcPisCofins: null, prcSugerido: null, mcSugerida: null,
    mkSugerido: null, vlIcms: null, vlSt: null, vlComSt: null,
    pcIcmsNominal: null, pcDiferimento: null, vlPmpf: null, pcMva: null, pcRecBaseIcmsSt: null, pcDebIcms: null,
  });
  const catalogo = [
    p(1, "AMPICILINA 500MG", "MULTILAB", "SIMILAR"),
    p(2, "DIPIRONA 500MG", "MULTILAB", "GENERICO"),
    p(3, "OMEPRAZOL 20MG", "EMS", "GENERICO"),
    p(4, "SEM FORNECEDOR", "", "SIMILAR"),
  ];

  it("agrupa por fornecedor contando os itens e descarta o vazio", () => {
    expect(valoresDaCategoria(catalogo, "fornecedor")).toEqual([
      { valor: "EMS", qtdItens: 1 },
      { valor: "MULTILAB", qtdItens: 2 },
    ]);
  });

  it("agrupa por sub-linha", () => {
    expect(valoresDaCategoria(catalogo, "subLinha")).toEqual([
      { valor: "GENERICO", qtdItens: 2 },
      { valor: "SIMILAR", qtdItens: 2 },
    ]);
  });

  it("a categoria 'produto' usa a descrição — um valor por item", () => {
    const valores = valoresDaCategoria(catalogo, "produto");
    expect(valores).toHaveLength(catalogo.length);
    expect(valores.every((v) => v.qtdItens === 1)).toBe(true);
  });

  it("categoria por produto mostra ESTOQUE somado; as outras, contagem de itens", () => {
    const comEstoque = [p(1, "A", "F", "S", 10), p(2, "A", "F", "S", 5), p(3, "B", "F", "S", null)];
    const porProduto = valoresDaCategoria(comEstoque, "produto");
    // Mesmo nome em dois códigos: soma os estoques.
    expect(porProduto.find((v) => v.valor === "A")).toEqual({
      valor: "A", qtdItens: 2, codigos: [1, 2], qtEstoque: 15,
    });
    // Sem estoque informado fica null (≠ 0, que diria "acabou").
    expect(porProduto.find((v) => v.valor === "B")?.qtEstoque).toBeNull();
    // Fornecedor continua contando itens, sem estoque.
    expect(valoresDaCategoria(comEstoque, "fornecedor")[0]).toEqual({ valor: "F", qtdItens: 3 });
  });

  it("só a categoria de produto carrega os códigos (é ela que busca por código)", () => {
    /* Fornecedor agrupa centenas de itens: carregar todos os códigos só encheria o payload. */
    expect(valoresDaCategoria(catalogo, "fornecedor")[0].codigos).toBeUndefined();
    expect(valoresDaCategoria(catalogo, "subLinha")[0].codigos).toBeUndefined();

    const produtos = valoresDaCategoria(catalogo, "produto");
    expect(produtos.find((v) => v.valor === "AMPICILINA 500MG")?.codigos).toEqual([1]);
  });

  it("valor com mais de um produto agrupa os códigos", () => {
    const repetidos = [
      p(10, "MESMO NOME", "A", "X"),
      p(11, "MESMO NOME", "B", "Y"),
    ];
    expect(valoresDaCategoria(repetidos, "produto")[0]).toEqual({
      valor: "MESMO NOME",
      qtdItens: 2,
      codigos: [10, 11],
      qtEstoque: null,
    });
  });

  it("ordena em pt-BR", () => {
    const acentos = [p(9, "Ômega", "ÔMEGA", "X"), p(10, "Alfa", "ALFA", "X")];
    expect(valoresDaCategoria(acentos, "fornecedor").map((v) => v.valor)).toEqual(["ALFA", "ÔMEGA"]);
  });

  it("filtra os itens dos valores escolhidos", () => {
    expect(filtrarPorCategoria(catalogo, "fornecedor", ["MULTILAB"]).map((x) => x.cdProduto)).toEqual([1, 2]);
    expect(filtrarPorCategoria(catalogo, "subLinha", ["GENERICO", "SIMILAR"])).toHaveLength(4);
  });

  it("sem valores escolhidos devolve VAZIO (nunca o catálogo inteiro)", () => {
    expect(filtrarPorCategoria(catalogo, "fornecedor", [])).toEqual([]);
  });

  it("valor inexistente não traz nada", () => {
    expect(filtrarPorCategoria(catalogo, "fornecedor", ["NÃO EXISTE"])).toEqual([]);
  });

  it("as três categorias existem nas duas aplicações e têm campo válido", () => {
    for (const t of ["precificacao", "cotacao"] as const) {
      const cats = categoriasDe(t);
      expect(cats.map((c) => c.id)).toEqual(["fornecedor", "produto", "subLinha"]);
      for (const c of cats) expect(catalogo[0]).toHaveProperty(c.campo);
    }
  });

  it("categoria desconhecida falha alto (não devolve undefined silencioso)", () => {
    // @ts-expect-error id inválido de propósito
    expect(() => categoriaProduto("marca")).toThrow();
  });
});

describe("junção catálogo + cálculo (custo e impostos)", () => {
  const produto = (cdProduto: number) => ({
    cdProduto, descricao: `P${cdProduto}`, fornecedor: "EMS", subLinha: "GENERICO",
    qtEstoque: 10, vlCusto: null, pcIcms: null, vlIcms: null, vlSt: null, vlComSt: null,
    pcIcmsNominal: null, pcDiferimento: null, vlPmpf: null, pcMva: null, pcRecBaseIcmsSt: null, pcDebIcms: null,
    curva: null, pcCurva: null, qtVendida: null,
  });

  it("preenche custo e ICMS do produto que a consulta calculou", () => {
    const calc = new Map([[1, { cdProduto: 1, vlCusto: 6.99, pcIcms: 12 }]]);
    const [p] = aplicarCalculo([produto(1)], calc);
    expect(p.vlCusto).toBe(6.99);
    expect(p.pcIcms).toBe(12);
  });

  it("produto sem cálculo CONTINUA na lista, com os campos nulos", () => {
    const saida = aplicarCalculo([produto(1), produto(2)], new Map([[1, { cdProduto: 1, vlCusto: 5, pcIcms: 17 }]]));
    expect(saida).toHaveLength(2);
    expect(saida[1].vlCusto).toBeNull();
  });

  it("não altera os campos que vêm do catálogo", () => {
    const [p] = aplicarCalculo([produto(1)], new Map([[1, { cdProduto: 1, vlCusto: 5, pcIcms: 17 }]]));
    expect(p).toMatchObject({ descricao: "P1", fornecedor: "EMS", subLinha: "GENERICO", qtEstoque: 10 });
  });

  it("não muta a entrada", () => {
    const entrada = [produto(1)];
    aplicarCalculo(entrada, new Map([[1, { cdProduto: 1, vlCusto: 5, pcIcms: 17 }]]));
    expect(entrada[0].vlCusto).toBeNull();
  });

  it("curva: casa por código e só nos produtos da seleção", () => {
    /* A consulta 1030 devolve a base inteira; o alinhamento é por código. O produto 2 está na
       curva mas NÃO na seleção — não deve aparecer no resultado. */
    const curvas = new Map([
      [1, { cdProduto: 1, curva: "A", pcAcumulado: 26.13, qtVendida: 75 }],
      [2, { cdProduto: 2, curva: "C", pcAcumulado: 98.4, qtVendida: 3 }],
    ]);
    const saida = aplicarCurva([produto(1)], curvas);
    expect(saida).toHaveLength(1);
    expect(saida[0]).toMatchObject({ curva: "A", pcCurva: 26.13, qtVendida: 75 });
  });

  it("curva: produto sem venda na janela fica null (não vira 'C')", () => {
    /* "Sem venda" e "cauda da curva" são coisas diferentes — inventar C mentiria para quem decide
       preço olhando a coluna. */
    const saida = aplicarCurva([produto(1), produto(2)], new Map([
      [1, { cdProduto: 1, curva: "B", pcAcumulado: 70, qtVendida: 12 }],
    ]));
    expect(saida[0].curva).toBe("B");
    expect(saida[1].curva).toBeNull();
  });

  it("curva: não muta a entrada e mapa vazio devolve a lista intacta", () => {
    const entrada = [produto(1)];
    aplicarCurva(entrada, new Map([[1, { cdProduto: 1, curva: "A", pcAcumulado: 1, qtVendida: 1 }]]));
    expect(entrada[0].curva).toBeNull();
    expect(aplicarCurva([produto(1)], new Map())).toEqual([produto(1)]);
  });

  it("mapa vazio devolve a lista intacta", () => {
    expect(aplicarCalculo([produto(1)], new Map())).toEqual([produto(1)]);
  });
});

describe("cálculo de preço (fórmula da consulta calc_precificacao_sc)", () => {
  /* Caso REAL devolvido pela 1026 para o produto 820 — é a régua destes testes:
     preço 27,22 · custo 6,99 · ICMS 12% · PIS/COFINS 0 · comissão 1,5% · extra 1,5% · frete 4%
     → mc 55,32 · mkp 289,41 */
  const prem = { pcIcms: 12, pcPisCofins: 0, pcComissao: 1.5, pcExtra: 1.5, pcFrete: 4 };
  const P = 27.22;
  const C = 6.99;

  it("reproduz a MC% da consulta", () => {
    expect(mcDePreco(P, C, prem)).toBeCloseTo(55.32, 2);
  });

  it("reproduz o markup da consulta", () => {
    expect(mkDePreco(P, C)).toBeCloseTo(289.41, 2);
  });

  it("volta ao mesmo preço a partir da MC% (ida e volta)", () => {
    const mc = mcDePreco(P, C, prem)!;
    expect(precoDeMc(mc, C, prem)).toBeCloseTo(P, 6);
  });

  it("volta ao mesmo preço a partir do markup", () => {
    const mk = mkDePreco(P, C)!;
    expect(precoDeMk(mk, C)).toBeCloseTo(P, 6);
  });

  it("deduções somam as cinco parcelas, em fração", () => {
    expect(deducaoTotal(prem)).toBeCloseTo(0.19, 6);
  });

  it("ICMS R$ é o percentual sobre o preço", () => {
    expect(vlIcmsDePreco(P, 12)).toBeCloseTo(3.2664, 4);
  });

  it("MC% acima do teto não tem preço (em vez de devolver negativo)", () => {
    expect(mcMaxima(prem)).toBeCloseTo(81, 6);
    expect(precoDeMc(85, C, prem)).toBeNull();
    expect(precoDeMc(80, C, prem)).toBeGreaterThan(0);
  });

  /**
   * 🔒 Custo ou preço zerado: MC%, MC em reais e markup = 0, como o `CASE WHEN prc_fabric17 <= 0 OR
   * vl_cmc <= 0 THEN 0` da 1032 (07/10/2026). Medido: 238 produtos do RS caem nessa guarda, e a
   * MC em reais era o único dos três que o portal não zerava — o resumo da modal mostrava "MC % 0"
   * ao lado de uma "MC R$" positiva.
   */
  it("custo zero segue o CASE da consulta: MC, MC em reais e markup = 0", () => {
    expect(mcDePreco(P, 0, prem)).toBe(0);
    expect(vlMcDePreco(P, 0, prem)).toBe(0);
    expect(mkDePreco(P, 0)).toBe(0);
  });

  it("preço zero: MC, MC em reais e markup = 0 como na consulta (e não −100% nem '—')", () => {
    // Produto com prc_fabric17 = 0 existe na base — a consulta devolve 0 pela guarda do CASE.
    expect(mcDePreco(0, C, prem)).toBe(0);
    expect(vlMcDePreco(0, C, prem)).toBe(0);
    expect(mkDePreco(0, C)).toBe(0);
  });

  it("a memória diz por que a sobra é zero, em vez de terminar num número que a conta não explica", () => {
    const [mc] = memoriaCalculo({ vlVenda: P, vlCusto: 0 }, prem);
    const sobra = mc!.passos.find((x) => x.rotulo === "Sobra")!;
    expect(sobra.valor).toBe(0);
    expect(sobra.detalhe).toContain("não apura MC");
    expect(mc!.passos.find((x) => x.rotulo === "MC %")!.detalhe).toBeUndefined();
  });

  it("sem custo conhecido não afirma MC (fica indefinida)", () => {
    expect(mcDePreco(P, null, prem)).toBeNull();
  });
});

describe("redução da base do ICMS (produto 52634, conferido contra a 1026)", () => {
  /* Régua REAL, validada com o negócio em 10/09/2026 — FENAFLAN ICE MASSAGEADOR AEROS 150ML:
       custo 7,77 · ICMS 25% com redução de base de 52% · sem PIS/COFINS.
     A consulta devolve mc = 62,18 no preço sugerido 41,29, e é a conta pela BASE REDUZIDA que
     chega nesse número — pela alíquota cheia daria 49,18%. A redução de 52% sobre 25% dá uma
     alíquota EFETIVA de 12%, e é ela que `pcIcms` carrega daqui para dentro (normalizada em
     `icmsEfetivo`, em server/erpQueries.ts). */
  const C = 7.77;
  const premissas = {
    pcIcms: 12, // efetiva: 25% com 52% de redução
    pcRedIcms: 52,
    pcPisCofins: 0,
    pcComissao: 1.5,
    pcExtra: 1.5,
    pcFrete: 4,
  };

  it("reproduz a MC da consulta no preço sugerido (41,29 → 62,18)", () => {
    expect(mcDePreco(41.29, C, premissas)).toBeCloseTo(62.18, 2);
  });

  it("a alíquota CHEIA daria 49,18 — era a divergência de 13 p.p.", () => {
    /* Trava a regressão: se alguém voltar a usar a nominal sobre o preço cheio, o teste acusa. */
    expect(mcDePreco(41.29, C, { ...premissas, pcIcms: 25 })).toBeCloseTo(49.18, 2);
  });

  it("simulação validada: 12,99 com comissão 5,5% → MC 17,18 e markup 67,18", () => {
    const p = { ...premissas, pcComissao: 5.5 };
    expect(mcDePreco(12.99, C, p)).toBeCloseTo(17.18, 2);
    expect(mkDePreco(12.99, C)).toBeCloseTo(67.18, 2);
  });

  it("a memória mostra a BASE reduzida e o ICMS sobre ela — o passo da consulta", () => {
    const passos = memoriaCalculo({ vlVenda: 12.99, vlCusto: C }, premissas)[0]!.passos;
    const base = passos.find((x) => x.rotulo === "Base do ICMS")!;
    expect(base.valor).toBe(6.24); // 12,99 − 52%
    expect(base.detalhe).toContain("52% de redução");
    expect(base.desconta).toBeUndefined(); // informativo: a base não desconta do preço

    const icms = passos.find((x) => x.rotulo === "ICMS")!;
    expect(icms.detalhe).toBe("25% de 6,24"); // nominal sobre a base, em pt-BR como o resto da memória
    expect(icms.valor).toBe(1.56); // = 12% de 12,99, o mesmo da coluna ICMS R$
  });

  it("a redução NÃO entra na dedução (senão descontaria duas vezes)", () => {
    const semCampo = { ...premissas, pcRedIcms: null };
    expect(deducaoTotal(premissas)).toBeCloseTo(deducaoTotal(semCampo), 10);
    expect(mcDePreco(12.99, C, premissas)).toBeCloseTo(mcDePreco(12.99, C, semCampo)!, 10);
  });

  it("sem redução, o passo da base não aparece", () => {
    for (const red of [null, 0]) {
      const passos = memoriaCalculo(
        { vlVenda: 12.99, vlCusto: C },
        { ...premissas, pcRedIcms: red },
      )[0]!.passos;
      expect(passos.find((x) => x.rotulo === "Base do ICMS")).toBeUndefined();
      expect(passos.find((x) => x.rotulo === "ICMS")!.detalhe).toBe("12% de 12,99");
    }
  });
});

describe("RS: substituição tributária (réguas medidas na 1032 em set/2026)", () => {
  /* Todos os números abaixo saíram de uma chamada REAL à `calc_precificacao_rs` (1032) com
     comissao/extra/frete/txst_extra = 1,5%, e a fórmula foi conferida contra 1.414 produtos do
     catálogo do RS: 1.414/1.414 batem em `mc` e em `vl_mc`.

     ⚠️ `pcIcms` chega EFETIVO (a borda multiplica a nominal por (1 − red)); `pcIcmsNominal` é o que
     a 1032 devolve cru. Nos produtos sem redução os dois são iguais — são os com redução que
     provam que as duas alíquotas fazem papéis diferentes na mesma conta. */
  const params = { pcComissao: 1.5, pcExtra: 1.5, pcFrete: 1.5, pcTxStExtra: 1.5 };

  /** Produto e cálculo do 8559, na forma que as duas consultas entregam. */
  const PRODUTO_BASE = {
    cdProduto: 8559, descricao: "AERODINI 100MCG", tipoProduto: "MEDICAMENTOS", fornecedor: "TEUTO-SIM",
    subLinha: "SIMILAR", codClaTri: "81", ncm: "30049099", cest: "1300300", qtEstoque: 10, descricaoGenerica: "", descricaoComercial: "",
    principio: "", unidadeVenda: "UN", caixaFechada: null, codigoBarra: "", dun14: "", ncm: "", cest: "",
    curva: null, pcCurva: null, qtVendida: null, vlCusto: null, pcIcms: null, pcPisCofins: null,
    pcRedIcms: null, vlIcms: null, vlSt: null, vlComSt: null, pcIcmsNominal: null, pcDiferimento: null, vlPmpf: null,
    pcMva: null, pcRecBaseIcmsSt: null, pcDebIcms: null, prcVendaAtual: null, prcSugerido: null,
    mcSugerida: null, mkSugerido: null,
  };
  const CALCULO_BASE = {
    cdProduto: 8559, vlCusto: 9.28, pcIcms: 7, pcIcmsNominal: 17, pcPisCofins: 0, pcRedIcms: 58.8235,
    prcVendaAtual: 26.9, prcSugerido: 26.9, mcSugerida: 53.86, mkSugerido: 189.87,
    pcDiferimento: 0, vlPmpf: 0, pcMva: 65.6, pcRecBaseIcmsSt: 58.8235, pcDebIcms: 17,
  };

  /** 820 — sem PIS/COFINS, sem redução; tem PMPF, mas o crédito próprio zera o ST. */
  const p820 = {
    ...params, pcIcms: 17, pcIcmsNominal: 17, pcRedIcms: 0, pcPisCofins: 0,
    vlPmpf: 21.01, pcMva: 65.6, pcRecBaseIcmsSt: 0, pcDebIcms: 17,
  };
  /**
   * 2733 — COM PIS/COFINS 9,25% **e diferimento de 29,4118%**, sem ST.
   *
   * `pcIcms` chega **12** porque a borda já aplicou o diferimento (17 × 0,7059); `pcIcmsNominal`
   * guarda os 17 crus, que é o que a base do PIS/COFINS e o ST usam.
   */
  const p2733 = {
    ...params, pcIcms: 12, pcIcmsNominal: 17, pcRedIcms: 0, pcPisCofins: 9.25,
    pcDiferimento: 29.4118, vlPmpf: 0, pcMva: 0, pcRecBaseIcmsSt: 0, pcDebIcms: 17,
  };
  /** 1482 — ST pelo ramo MVA **e** redução de base de 58,8235% (as duas alíquotas em jogo). */
  const p1482 = {
    ...params, pcIcms: 7, pcIcmsNominal: 17, pcRedIcms: 58.8235, pcPisCofins: 0,
    vlPmpf: 0, pcMva: 65.6, pcRecBaseIcmsSt: 58.8235, pcDebIcms: 17,
  };
  /** 4109 — mesma regra do 1482, mas com PMPF: o ST cai no piso. */
  const p4109 = {
    ...params, pcIcms: 7, pcIcmsNominal: 17, pcRedIcms: 58.8235, pcPisCofins: 0,
    vlPmpf: 26.56, pcMva: 65.6, pcRecBaseIcmsSt: 58.8235, pcDebIcms: 17,
  };
  /** 8559 — ramo MVA com redução: o produto que expôs o sentido da `pc_recbaseicmssst` (set/2026). */
  const p8559 = {
    ...params, pcIcms: 7, pcIcmsNominal: 17, pcRedIcms: 58.8235, pcPisCofins: 0,
    vlPmpf: 0, pcMva: 65.6, pcRecBaseIcmsSt: 58.8235, pcDebIcms: 17,
  };
  /**
   * 5301 — **diferimento SEM redução de base**, o caso que faltava.
   *
   * O 2733 tem `red = 0` e `dif > 0` também, mas foi o 5301 que expôs o campo não repassado: a
   * memória mostrou "9,25% de 83,00 (preço − ICMS)" com o ICMS logo acima valendo 12,00 — e
   * 100 − 12 é 88, não 83. Régua da consulta: preço 91,76 · custo 47,28 → `vl_mc` 14,9883.
   */
  const p5301 = {
    ...params, pcComissao: 6.5, pcExtra: 1.5, pcFrete: 4,
    pcIcms: 12, pcIcmsNominal: 17, pcRedIcms: 0, pcPisCofins: 9.25, pcDiferimento: 29.4118,
    vlPmpf: 0, pcMva: 0, pcRecBaseIcmsSt: 0, pcDebIcms: 17,
  };
  /** 1184 — ST pelo ramo PMPF com valor POSITIVO: é o caso em que o ST encolhe com o preço. */
  const p1184 = {
    ...params, pcIcms: 17, pcIcmsNominal: 17, pcRedIcms: 0, pcPisCofins: 0,
    vlPmpf: 90.13, pcMva: 65.6, pcRecBaseIcmsSt: 0, pcDebIcms: 17,
  };

  it("ramo MVA: reproduz o vl_st da consulta (1482 e 8559)", () => {
    expect(stDoPreco(15.08, p1482)).toBeCloseTo(0.692474, 4);
    expect(stDoPreco(26.9, p8559)).toBeCloseTo(1.235249, 4);
  });

  /**
   * 🔒 **O sentido da `pc_recbaseicmssst`**: ela REDUZ a base presumida — entra como `(1 − rec)`,
   * nunca como `× rec`. O nome não denuncia isso, e o erro é silencioso: dá um ST plausível, maior,
   * com a MC saindo coerente consigo mesma e divergindo do ERP. Foi o bug do produto 8559 em
   * set/2026 — ST 2,57 no painel contra 1,24 na consulta.
   *
   * A régua fecha os dois lados: o valor certo E o valor que a versão errada produzia.
   */
  it("a redução da base do ST entra como (1 − rec), não multiplicando por rec", () => {
    expect(stDoPreco(26.9, p8559)).toBeCloseTo(1.235249, 4);
    /* O que a forma invertida daria — se este número voltar a aparecer, o sentido foi trocado. */
    const invertido = 26.9 * (1 + 0.656) * 0.588235 * 0.17 - 26.9 * 0.07;
    expect(invertido).toBeCloseTo(2.5716, 3);
    expect(stDoPreco(26.9, p8559)).not.toBeCloseTo(invertido, 2);
  });

  it("os dois ramos tratam a redução do MESMO jeito", () => {
    /* O ramo PMPF sempre escreveu `(pmpf − pmpf × rec)`; o de MVA só passou a concordar em
       set/2026. Com a mesma redução, quem tem PMPF e quem não tem leem a base pela mesma régua. */
    expect(stDoPreco(31.1, p4109)).toBe(0); // base 1,8592 × crédito próprio 2,1770
    const semReducao = { ...p8559, pcRecBaseIcmsSt: 0 };
    expect(stDoPreco(26.9, semReducao)).toBeCloseTo(26.9 * (1.656 * 0.17 - 0.07), 4);
  });

  it("ramo PMPF: reproduz o vl_st da consulta (1184 → 1,9397)", () => {
    expect(stDoPreco(78.72, p1184)).toBeCloseTo(1.9397, 4);
  });

  it("o piso em zero vale: crédito próprio acima da base presumida não vira ST negativo", () => {
    expect(stDoPreco(27.22, p820)).toBe(0); // 3,5717 de base × 4,6274 de crédito
    expect(stDoPreco(31.1, p4109)).toBe(0); // 1,8592 × 2,1770
  });

  it("redução + diferimento: a linha do ICMS fecha (alíquota diferida sobre a base reduzida)", () => {
    /* Combinação que não existe no catálogo de hoje, mas a consulta suporta: 17% · red 58,8235% ·
       dif 29,4118% → efetiva 17 × 0,411765 × 0,705882 = 4,94%. Na base 41,18% do preço, a alíquota
       mostrada tem de ser 12% (a diferida), não 17%. */
    const p = { ...p1482, pcIcms: 4.9412, pcDiferimento: 29.4118 };
    const [mc] = memoriaCalculo({ vlVenda: 100, vlCusto: 30 }, p);
    const icms = mc!.passos.find((x) => x.rotulo === "ICMS")!;
    expect(icms.detalhe).toBe("12% de 41,18");
    expect(icms.valor).toBeCloseTo(0.12 * 41.1765, 2);
  });

  it("preço zero com PMPF: o ST é a base presumida inteira, como na consulta (5836 → 2,25)", () => {
    const p5836 = {
      ...params, pcIcms: 25, pcIcmsNominal: 25, pcRedIcms: 0, pcPisCofins: 0,
      vlPmpf: 9, pcMva: 0, pcRecBaseIcmsSt: 0, pcDebIcms: 25,
    };
    expect(stDoPreco(0, p5836)).toBeCloseTo(2.25, 4);
  });

  it("região SEM ST devolve null, não zero — 'não existe' ≠ 'deu zero'", () => {
    const sc = { pcIcms: 12, pcPisCofins: 0, pcComissao: 1.5, pcExtra: 1.5, pcFrete: 4 };
    expect(stDoPreco(27.22, sc)).toBeNull();
    expect(stDoPreco(27.22, p2733)).toBe(0);
  });

  it("reproduz a MC% da consulta nos cinco produtos", () => {
    expect(mcDePreco(27.22, 6.99, p820)).toBeCloseTo(52.82, 2);
    expect(mcDePreco(36.13, 18.62, p2733)).toBeCloseTo(23.82, 2);
    expect(mcDePreco(15.08, 3.12, p1482)).toBeCloseTo(67.67, 2);
    expect(mcDePreco(31.1, 5.11, p4109)).toBeCloseTo(72.07, 2);
    expect(mcDePreco(78.72, 27.69, p1184)).toBeCloseTo(43.25, 2);
    expect(mcDePreco(26.9, 9.28, p8559)).toBeCloseTo(53.86, 2);
  });

  it("o ST é cobrado DUAS vezes: frete sobre (preço + ST) e a taxa extra sobre o ST", () => {
    /* Sem os dois termos a MC do 1184 sobraria 0,07 p.p. — some o ST da conta e ela não fecha. */
    const semSt = { ...p1184, vlPmpf: null, pcMva: null, pcRecBaseIcmsSt: null, pcDebIcms: null };
    expect(mcDePreco(78.72, 27.69, semSt)! - mcDePreco(78.72, 27.69, p1184)!).toBeCloseTo(
      (1.9397 * 0.03 * 100) / 78.72,
      4,
    );
  });

  it("a base do PIS/COFINS do RS usa a NOMINAL; a de SC, a efetiva", () => {
    /* Mesmo produto hipotético nas duas regras: ICMS nominal 17 com 58,8235% de redução. A conta do
       RS tira 17% do preço para formar a base; a de SC tira 7%. */
    const comPis = { ...p1482, pcPisCofins: 9.25 };
    expect(fracaoPisCofins(comPis)).toBeCloseTo((1 - 0.17) * 0.0925, 6);
    const regraSc = { ...comPis, pcIcmsNominal: null };
    expect(fracaoPisCofins(regraSc)).toBeCloseTo((1 - 0.07) * 0.0925, 6);
  });

  it("ida e volta pelo ramo em que o ST é POSITIVO (1184)", () => {
    const mc = mcDePreco(78.72, 27.69, p1184)!;
    const preco = precoDeMc(mc, 27.69, p1184)!;
    expect(preco).toBeCloseTo(78.72, 4);
    expect(stDoPreco(preco, p1184)).toBeGreaterThan(0);
  });

  it("ida e volta pelo ramo MVA, em que o ST cresce com o preço (1482)", () => {
    const mc = mcDePreco(15.08, 3.12, p1482)!;
    expect(precoDeMc(mc, 3.12, p1482)).toBeCloseTo(15.08, 4);
  });

  /**
   * **O joelho.** No ramo PMPF o ST encolhe conforme o preço sobe e ZERA a partir de um ponto
   * (aqui, 90,13). Uma inversão que resolvesse só o lado com ST devolveria um preço que não produz
   * a MC pedida — o operador digitaria 55% e veria outro número aparecer na linha.
   */
  it("a inversão atravessa o joelho: MC alta cai no ramo SEM ST e ainda fecha", () => {
    const preco = precoDeMc(55, 27.69, p1184)!;
    expect(stDoPreco(preco, p1184)).toBe(0);
    expect(mcDePreco(preco, 27.69, p1184)).toBeCloseTo(55, 6);
  });

  it("o teto de MC% desce quando o ST nunca some (ramo MVA) e não desce quando ele some", () => {
    /* MVA: o ST é proporcional ao preço, então sobra menos margem por mais caro que se venda. */
    expect(mcMaxima(p1482)).toBeLessThan((1 - deducaoTotal(p1482)) * 100);
    /* PMPF: preço alto zera o ST, e o teto volta a ser o de sempre. */
    expect(mcMaxima(p1184)).toBeCloseTo((1 - deducaoTotal(p1184)) * 100, 6);
  });

  /** `vl_mc` é o único campo da 1032 que o portal RECALCULA em vez de só exibir — vale travar. */
  it("a MC em reais reproduz o vl_mc da consulta nos cinco produtos", () => {
    expect(vlMcDePreco(27.22, 6.99, p820)).toBeCloseTo(14.3777, 3);
    expect(vlMcDePreco(36.13, 18.62, p2733)).toBeCloseTo(8.6076, 3);
    expect(vlMcDePreco(15.08, 3.12, p1482)).toBeCloseTo(10.205, 3);
    expect(vlMcDePreco(31.1, 5.11, p4109)).toBeCloseTo(22.4135, 3);
    expect(vlMcDePreco(78.72, 27.69, p1184)).toBeCloseTo(34.047, 3);
    expect(vlMcDePreco(26.9, 9.28, p8559)).toBeCloseTo(14.4894, 3);
  });

  it("a MC em reais É a 'Sobra' da memória — mesma função, um número só", () => {
    /* O resumo fixo da modal e a aba Memória mostram este valor lado a lado; se cada um fizesse a
       própria conta, a explicação poderia contradizer o que ela explica. */
    for (const [p, preco, custo] of [
      [p1184, 78.72, 27.69],
      [p1482, 15.08, 3.12],
      [p820, 27.22, 6.99],
    ] as const) {
      const sobra = memoriaCalculo({ vlVenda: preco, vlCusto: custo }, p)[0]!.passos.find(
        (x) => x.rotulo === "Sobra",
      )!.valor;
      expect(sobra).toBe(arredondar(vlMcDePreco(preco, custo, p)));
    }
  });

  /**
   * 🔒 **ST e Pç. c/ ST vêm da MESMA conta.** Eram duas fontes: a tabela recebia o `vl_comst` da
   * CONSULTA e a modal recalculava o ST — e o resumo do produto 8559 mostrou "ST 2,57" ao lado de
   * "Pç. c/ ST 28,14" num preço de 26,90, dois números que não fecham entre si. Com fonte única a
   * contradição é impossível; o teste fixa isso na chegada do catálogo, que era o lado copiado.
   */
  it("na chegada do catálogo, Pç. c/ ST = preço + ST — sem segunda fonte", () => {
    const catalogo = [{ ...PRODUTO_BASE, cdProduto: 8559 }];
    const calc = new Map([[8559, { ...CALCULO_BASE, cdProduto: 8559 }]]);
    const [linha] = aplicarCalculo(catalogo, calc);
    expect(linha!.vlSt).toBeCloseTo(1.24, 2);
    expect(linha!.vlComSt).toBeCloseTo(26.9 + linha!.vlSt!, 2);
  });

  it("sem ST, a Pç. c/ ST é o próprio preço (nunca vazio)", () => {
    expect(vlComStDePreco(26.9, 0)).toBe(26.9);
    expect(vlComStDePreco(26.9, null)).toBeNull();
    expect(vlComStDePreco(null, 1.5)).toBeNull();
  });

  /**
   * 🔒 **Diferimento: três combinações das MESMAS duas alíquotas.** A 1032 usa, no mesmo produto:
   *   • dedução do ICMS → `icms × (1 − red) × (1 − dif)`  (chega pronta em `pcIcms`)
   *   • base do PIS/COFINS → desconta `icms × (1 − dif)`  — diferida, mas **sem** a redução
   *   • crédito próprio do ST → `icms × (1 − red)`        — reduzido, mas **sem** o diferimento
   * Uma só das três serviria para tudo se elas coincidissem; não coincidem. Régua real: produto
   * 2733 (17% · dif 29,4118% · PIS 9,25%) → MC 23,82 e vl_mc 8,6076 na consulta.
   */
  it("o diferimento entra na dedução e na base do PIS — mas NÃO no ST", () => {
    expect(mcDePreco(36.13, 18.62, p2733)).toBeCloseTo(23.82, 2);
    /* Base do PIS desconta 12% (diferida), não 17% nem a efetiva de outra conta. */
    expect(fracaoPisCofins(p2733)).toBeCloseTo((1 - 0.12) * 0.0925, 6);
    /* O ST do 1482 não muda ao ganhar diferimento: ele lê nominal e redução, nunca `pcIcms`. */
    const comDif = { ...p1482, pcDiferimento: 29.4118, pcPisCofins: 9.25 };
    expect(stDoPreco(15.08, comDif)).toBeCloseTo(stDoPreco(15.08, p1482)!, 6);
  });

  it("a base do PIS desconta o ICMS DIFERIDO, não a alíquota cheia (5301)", () => {
    /* Foi exatamente aqui que o campo faltando se escondia: o ICMS saía certo (12%, normalizado na
       borda) e só a base do PIS ficava errada, com a tela contradizendo o próprio rótulo. */
    expect(fracaoPisCofins(p5301)).toBeCloseTo((1 - 0.12) * 0.0925, 6);
    expect(vlMcDePreco(91.76, 47.28, p5301)).toBeCloseTo(14.9883, 3);
    /* O que a versão sem o diferimento produzia — se voltar, o teste acusa. */
    const semDif = { ...p5301, pcDiferimento: null };
    expect(fracaoPisCofins(semDif)).toBeCloseTo((1 - 0.17) * 0.0925, 6);
    expect(vlMcDePreco(91.76, 47.28, semDif)).not.toBeCloseTo(14.9883, 2);
  });

  /**
   * Sem PIS/COFINS o diferimento TAMBÉM se aplica (1032 de 07/10/2026; antes ela o ignorava nesse
   * ramo). Régua real: produto 53294 (ICMS 17% · dif 29,4118% · sem PIS · P 13,68 · C 3,35) → MC
   * 59,01 na consulta; com a alíquota cheia daria 54,01.
   */
  it("sem PIS/COFINS o diferimento também se aplica (53294)", () => {
    const p53294 = { ...p2733, pcIcms: 12, pcPisCofins: 0 };
    expect(fracaoPisCofins(p53294)).toBe(0);
    expect(mcDePreco(13.68, 3.35, p53294)).toBeCloseTo(59.01, 2);
    const aliquota = memoriaCalculo({ vlVenda: 13.68, vlCusto: 3.35 }, p53294)
      .find((b) => b.titulo === "ICMS em reais")!
      .passos.find((x) => x.rotulo === "Alíquota de saída")!;
    expect(aliquota.detalhe).toContain("diferimento de 29,41%");
  });

  it("a memória explica a alíquota quando há redução e/ou diferimento", () => {
    const bloco = memoriaCalculo({ vlVenda: 36.13, vlCusto: 18.62 }, p2733).find(
      (b) => b.titulo === "ICMS em reais",
    )!;
    const aliquota = bloco.passos.find((x) => x.rotulo === "Alíquota de saída")!;
    expect(aliquota.detalhe).toContain("diferimento de 29,41%");
    expect(aliquota.detalhe).toContain("12% efetivos");
  });

  it("a memória ganha o bloco do ST — e só onde ele existe", () => {
    const sc = { pcIcms: 12, pcPisCofins: 0, pcComissao: 1.5, pcExtra: 1.5, pcFrete: 4 };
    const titulos = (p: typeof p1184 | typeof sc) =>
      memoriaCalculo({ vlVenda: 78.72, vlCusto: 27.69 }, p).map((b) => b.titulo);
    expect(titulos(p1184)).toContain("Substituição tributária (ST)");
    expect(titulos(sc)).not.toContain("Substituição tributária (ST)");
  });

  it("o bloco do ST abre os dois lados da conta (1184)", () => {
    const bloco = memoriaCalculo({ vlVenda: 78.72, vlCusto: 27.69 }, p1184).find(
      (b) => b.titulo === "Substituição tributária (ST)",
    )!;
    const passo = (r: string) => bloco.passos.find((x) => x.rotulo === r)!;
    expect(passo("Base presumida do ICMS-ST").valor).toBe(15.32);
    expect(passo("Base presumida do ICMS-ST").detalhe).toContain("PMPF 90,13");
    expect(passo("ICMS próprio").valor).toBe(13.38);
    expect(passo("ST").valor).toBe(1.94);
  });

  it("ST no piso se EXPLICA em vez de aparecer como zero sem motivo (4109)", () => {
    const bloco = memoriaCalculo({ vlVenda: 31.1, vlCusto: 5.11 }, p4109).find(
      (b) => b.titulo === "Substituição tributária (ST)",
    )!;
    expect(bloco.passos.find((x) => x.rotulo === "Base presumida do ICMS-ST")!.valor).toBe(1.86);
    expect(bloco.passos.find((x) => x.rotulo === "ICMS próprio")!.valor).toBe(2.18);
    const st = bloco.passos.find((x) => x.rotulo === "ST")!;
    expect(st.valor).toBe(0);
    expect(st.detalhe).toContain("supera a base presumida");
  });

  it("o frete mostra a base 'preço + ST', não o preço cru", () => {
    const mc = memoriaCalculo({ vlVenda: 78.72, vlCusto: 27.69 }, p1184)[0]!;
    const frete = mc.passos.find((x) => x.rotulo === "Frete")!;
    expect(frete.detalhe).toContain("80,66");
    expect(frete.detalhe).toContain("preço + ST");
    expect(frete.valor).toBe(1.21); // 1,5% de 80,66 — e não 1,18 (1,5% de 78,72)
    expect(mc.passos.find((x) => x.rotulo === "Taxa extra sobre o ST")!.valor).toBe(0.03);
  });

  it("sem ST, o passo da taxa extra não aparece (0,00 ao lado de 0,00 não informa)", () => {
    const mc = memoriaCalculo({ vlVenda: 27.22, vlCusto: 6.99 }, p820)[0]!;
    expect(mc.passos.find((x) => x.rotulo === "Taxa extra sobre o ST")).toBeUndefined();
    expect(mc.passos.find((x) => x.rotulo === "Frete")!.detalhe).not.toContain("preço + ST");
  });

  /** A "Sobra" da memória é, por construção, o `vl_mc` que a 1032 devolve — o mesmo número. */
  it("a Sobra bate com o vl_mc da consulta (1184 → 34,047)", () => {
    const mc = memoriaCalculo({ vlVenda: 78.72, vlCusto: 27.69 }, p1184)[0]!;
    expect(mc.passos.find((x) => x.rotulo === "Sobra")!.valor).toBe(34.05);
    expect(mc.passos.find((x) => x.rotulo === "MC %")!.valor).toBe(43.25);
  });

  it("a memória usa a MESMA base de PIS/COFINS que a dedução (a nominal, no RS)", () => {
    const comPis = { ...p1482, pcPisCofins: 9.25 };
    const mc = memoriaCalculo({ vlVenda: 15.08, vlCusto: 3.12 }, comPis)[0]!;
    const pis = mc.passos.find((x) => x.rotulo === "PIS/COFINS")!;
    // base = 15,08 − 17% (nominal) = 12,52; não 15,08 − 7% (efetiva) = 14,02
    expect(pis.detalhe).toContain("12,52");
    expect(pis.valor).toBe(arredondar(15.08 * fracaoPisCofins(comPis)));
  });

  it("toda MC abaixo do teto tem preço, e o preço devolve a MC pedida", () => {
    for (const alvo of [10, 25, 40, 55, 65]) {
      for (const [p, custo] of [[p1184, 27.69], [p1482, 3.12], [p4109, 5.11]] as const) {
        if (alvo >= mcMaxima(p)) continue;
        const preco = precoDeMc(alvo, custo, p);
        expect(preco).not.toBeNull();
        expect(mcDePreco(preco, custo, p)).toBeCloseTo(alvo, 6);
      }
    }
  });
});

describe("curva na aplicação em massa", () => {
  const item = (curva: string | null) => ({ curva });

  it("normaliza a curva (maiúscula, sem espaço) e recusa o que não é A/B/C", () => {
    expect(curvaDoItem(item("a"))).toBe("A");
    expect(curvaDoItem(item(" b "))).toBe("B");
    expect(curvaDoItem(item(null))).toBeNull();
    expect(curvaDoItem(item(""))).toBeNull();
    expect(curvaDoItem(item("D"))).toBeNull(); // curva desconhecida não vira grupo
  });

  it("conta por curva e separa os SEM curva", () => {
    const conta = contarPorCurva([
      item("A"),
      item("A"),
      item("B"),
      item("C"),
      item(null),
      item(null),
      item(null),
    ]);
    expect(conta).toEqual({ A: 2, B: 1, C: 1, semCurva: 3 });
  });

  it("as três curvas NÃO cobrem todos os itens — os sem venda ficam de fora", () => {
    /* É o que a UI precisa dizer ao operador: produto sem venda em 60 dias não aparece na 1030 e só
       é alcançado pelo campo geral de MC. */
    const itens = [item("A"), item(null)];
    const conta = contarPorCurva(itens);
    expect(conta.A + conta.B + conta.C).toBe(1);
    expect(conta.semCurva).toBe(1);
  });

  it("as curvas são exatamente A, B e C", () => {
    expect(CURVAS_ABC).toEqual(["A", "B", "C"]);
  });
});

describe("parâmetros por item (override do registro)", () => {
  const registro = { pcComissao: 5, pcExtra: 1.5, pcFrete: 4, pcTxStExtra: 1.5 };
  const impostos = { pcIcms: 12, pcPisCofins: 0 };

  it("item sem parâmetro próprio herda os QUATRO do registro", () => {
    /* `pcRedIcms` entra nas premissas como DESCRITIVO (não soma dedução) — nulo quando o item
       não tem redução de base. Os insumos do ST vêm do ITEM e **não têm herança**: são fato do
       cadastro fiscal do produto, não escolha do operador, então ausentes viram nulos. */
    expect(premissasDoItem(impostos, registro)).toEqual({
      ...impostos,
      ...registro,
      pcRedIcms: null,
      pcIcmsNominal: null,
      pcDiferimento: null,
      vlPmpf: null,
      pcMva: null,
      pcRecBaseIcmsSt: null,
      pcDebIcms: null,
    });
    expect(parametrosProprios(impostos)).toEqual([]);
  });

  /**
   * 🔒 **`premissasDoItem` tem de repassar TODO campo de `PremissasPreco`.**
   *
   * Ela é o ponto único que monta as premissas de cada item — tabela, modal, memória e export leem
   * dela. Esquecer um campo ali **não quebra nada**: os campos regionais são opcionais no tipo, o TS
   * aceita a omissão, e a conta segue rodando com o valor faltando como `undefined`.
   *
   * Aconteceu duas vezes em set/2026, as duas silenciosas:
   *   • `pcTxStExtra` omitido ao montar o `ParametrosBase` → taxa de ST sumia do item;
   *   • `pcDiferimento` omitido AQUI → a base do PIS/COFINS usava a alíquota cheia, e a MC do
   *     produto 5301 saía 21,04% onde a consulta diz 20,58%.
   *
   * O teste compara as CHAVES contra um objeto de premissas completo: campo novo em
   * `PremissasPreco` que ninguém repassar falha aqui, apontando o nome.
   */
  it("premissasDoItem repassa TODO campo das premissas — nenhum fica para trás", () => {
    /* Referência: uma premissa com todos os campos que o cálculo conhece, preenchidos. */
    const completa: Required<PremissasPreco> = {
      pcIcms: 12, pcPisCofins: 9.25, pcRedIcms: 0, pcIcmsNominal: 17, pcDiferimento: 29.4118,
      pcComissao: 6.5, pcExtra: 1.5, pcFrete: 4, pcTxStExtra: 1.5,
      vlPmpf: 0, pcMva: 0, pcRecBaseIcmsSt: 0, pcDebIcms: 17,
    };
    const item = { ...completa };
    const resolvido = premissasDoItem(item, {
      pcComissao: 6.5, pcExtra: 1.5, pcFrete: 4, pcTxStExtra: 1.5,
    });
    expect(Object.keys(resolvido).sort()).toEqual(Object.keys(completa).sort());
    /* E os valores têm de CHEGAR, não só as chaves existirem: um `?? null` no campo errado
       devolveria a chave com null e o teste de chaves passaria de graça. */
    for (const [k, v] of Object.entries(completa)) {
      expect(resolvido[k as keyof PremissasPreco]).toBe(v);
    }
  });

  it("os insumos do ST NÃO herdam do registro — vêm do item ou não existem", () => {
    /* O modo de falhar seria silencioso: herdar o PMPF de outro produto daria um ST plausível e
       errado, e a MC sairia coerente consigo mesma sem bater com o ERP. */
    const comSt = { ...impostos, vlPmpf: 90.13, pcMva: 65.6, pcRecBaseIcmsSt: 0, pcDebIcms: 17 };
    expect(premissasDoItem(comSt, registro).vlPmpf).toBe(90.13);
    expect(premissasDoItem(impostos, { ...registro }).vlPmpf).toBeNull();
  });

  it("o parâmetro do item vence o do registro, campo a campo", () => {
    const p = premissasDoItem({ ...impostos, pcComissao: 2 }, registro);
    expect(p.pcComissao).toBe(2);
    expect(p.pcExtra).toBe(1.5); // os outros dois seguem herdados
    expect(p.pcFrete).toBe(4);
  });

  it("ZERO no item é override, não 'não mexi'", () => {
    /* É por isso que o campo é anulável em vez de nascer copiado: comissão 0 escolhida a dedo tem
       de zerar a dedução, e não cair de volta nos 5% do registro. */
    const p = premissasDoItem({ ...impostos, pcComissao: 0 }, registro);
    expect(p.pcComissao).toBe(0);
    expect(parametrosProprios({ ...impostos, pcComissao: 0 })).toEqual(["pcComissao"]);
  });

  it("o override muda a MC do item, e só dele", () => {
    const P = 27.22;
    const C = 6.99;
    const semOverride = mcDePreco(P, C, premissasDoItem(impostos, registro))!;
    const comOverride = mcDePreco(P, C, premissasDoItem({ ...impostos, pcComissao: 0 }, registro))!;
    // Zerar 5% de comissão devolve 5 pontos percentuais de MC.
    expect(comOverride - semOverride).toBeCloseTo(5, 6);
  });

  it("lista os ajustes na ordem do formulário (para o aviso na linha)", () => {
    expect(parametrosProprios({ ...impostos, pcFrete: 1, pcComissao: 2 })).toEqual([
      "pcComissao",
      "pcFrete",
    ]);
  });

  it("registro sem parâmetro e item sem override: premissas nulas, não zero", () => {
    /* `null` é "não informado" e a conta trata como 0 — mas quem lê a premissa precisa saber a
       diferença, senão a modal mostraria "0%" onde o operador não preencheu nada. */
    const p = premissasDoItem(impostos, { pcComissao: null, pcExtra: null, pcFrete: null });
    expect(p.pcComissao).toBeNull();
    expect(deducaoTotal(p)).toBeCloseTo(0.12, 6);
  });
});

describe("PIS/COFINS não incide sobre o ICMS", () => {
  /* Mesmo produto 820, agora com PIS/COFINS de 9,25% (CST fora de 4/6). A conta da consulta:
       27,22 − 3,2664 (ICMS) − 2,2157 (9,25% de 23,9536) − 0,4083 − 0,4083 − 1,0888 − 6,99
       = 12,8425 ÷ 27,22 → mc 47,18 */
  const prem = { pcIcms: 12, pcPisCofins: 9.25, pcComissao: 1.5, pcExtra: 1.5, pcFrete: 4 };
  const P = 27.22;
  const C = 6.99;

  it("a base do PIS/COFINS é o preço menos o ICMS", () => {
    // 9,25% × (1 − 12%) = 8,14% do preço, não 9,25%.
    expect(fracaoPisCofins(prem)).toBeCloseTo(0.0814, 6);
  });

  it("reproduz a MC% da consulta com o CASE de PIS/COFINS", () => {
    expect(deducaoTotal(prem)).toBeCloseTo(0.2714, 6);
    expect(mcDePreco(P, C, prem)).toBeCloseTo(47.18, 2);
  });

  it("imposto sobre imposto daria MC menor — a diferença é real", () => {
    /* Guarda contra regressão: se alguém voltar a somar o PIS/COFINS cheio, a MC cai ~1,11 p.p.
       (0,0925 − 0,0814). O teste falha em vez de a tela mostrar margem a menos. */
    const cheio = 1 - (0.12 + 0.0925 + 0.07) - C / P;
    expect(mcDePreco(P, C, prem)! - cheio * 100).toBeCloseTo(1.11, 2);
  });

  it("volta ao mesmo preço a partir da MC% (ida e volta)", () => {
    expect(precoDeMc(mcDePreco(P, C, prem)!, C, prem)).toBeCloseTo(P, 6);
  });

  it("com PIS/COFINS zerado, os dois ramos do CASE coincidem", () => {
    // É por isso que o código não precisa do CASE: a fração vira 0 e a conta é a antiga.
    const zerado = { ...prem, pcPisCofins: 0 };
    expect(fracaoPisCofins(zerado)).toBe(0);
    expect(deducaoTotal(zerado)).toBeCloseTo(0.19, 6);
  });

  it("teto de MC% cai junto com a dedução maior", () => {
    expect(mcMaxima(prem)).toBeCloseTo(72.86, 6);
  });

  it("a memória mostra a base do PIS/COFINS, não o preço cheio", () => {
    const blocos = memoriaCalculo({ vlVenda: P, vlCusto: C }, prem);
    const pis = blocos[0].passos.find((s) => s.rotulo === "PIS/COFINS")!;
    expect(pis.valor).toBe(2.22); // 8,14% de 27,22 — e não 2,52 (9,25% de 27,22)
    expect(pis.detalhe).toContain("de 23,95"); // mesma formatação dos outros passos
    expect(blocos[0].passos.find((s) => s.rotulo === "MC %")!.valor).toBe(47.18);
  });
});

describe("recalcularLinha: os três campos se amarram pelo preço", () => {
  const prem = { pcIcms: 12, pcPisCofins: 0, pcComissao: 1.5, pcExtra: 1.5, pcFrete: 4 };
  const linha = { vlVenda: 27.22, mcProduto: 55.32, mkProduto: 289.41, vlCusto: 6.99 };

  it("editar o PREÇO recalcula MC%, markup e ICMS R$", () => {
    const r = recalcularLinha(linha, "vlVenda", 30, prem);
    expect(r.vlVenda).toBe(30);
    expect(r.mcProduto).toBeCloseTo(57.7, 1);
    expect(r.mkProduto).toBeCloseTo(329.18, 2);
    expect(r.vlIcms).toBeCloseTo(3.6, 2);
  });

  it("editar a MC% acha o preço e o markup, e NÃO reescreve o que foi digitado", () => {
    const r = recalcularLinha(linha, "mcProduto", 60, prem);
    expect(r.mcProduto).toBe(60);
    /* Valores exatos, não aproximados: com o arredondamento em 2 casas o resultado é determinístico
       (6,99 / (1 − 0,19 − 0,60) = 33,2857… → 33,29; e o markup sai desse preço). */
    expect(r.vlVenda).toBe(33.29);
    expect(r.mkProduto).toBe(376.25);
  });

  it("editar o markup acha o preço e a MC%", () => {
    const r = recalcularLinha(linha, "mkProduto", 200, prem);
    expect(r.mkProduto).toBe(200);
    expect(r.vlVenda).toBeCloseTo(20.97, 2);
    expect(r.mcProduto).toBeCloseTo(47.67, 1);
  });

  it("tudo que o cálculo produz sai com DUAS casas", () => {
    /* Antes: markup 50 devolvia preço 6,675000000 e MC 14,333333 na tela. */
    const linha6 = { vlVenda: null, mcProduto: null, mkProduto: null, vlCusto: 4.45 };
    const r = recalcularLinha(linha6, "mkProduto", 50, prem);
    for (const v of [r.vlVenda, r.mcProduto, r.vlIcms]) {
      expect(v).not.toBeNull();
      expect(Number.isInteger(Math.round(v! * 100) - v! * 100)).toBe(true);
      expect(String(v).split(".")[1]?.length ?? 0).toBeLessThanOrEqual(2);
    }
    expect(r.mkProduto).toBe(50); // o campo digitado não é tocado
  });

  it("os derivados saem do preço JÁ arredondado (colunas coerentes entre si)", () => {
    const r = recalcularLinha(linha, "mcProduto", 60, prem);
    // A MC% exibida é a digitada; o markup tem de bater com o preço que está na tela.
    expect(r.mkProduto).toBeCloseTo(((r.vlVenda! - 6.99) / 6.99) * 100, 2);
  });

  it("MC% inalcançável zera o preço em vez de inventar número", () => {
    const r = recalcularLinha(linha, "mcProduto", 95, prem);
    expect(r.vlVenda).toBeNull();
    expect(r.mcProduto).toBe(95);
  });

  it("limpar o campo limpa os derivados", () => {
    const r = recalcularLinha(linha, "vlVenda", null, prem);
    expect(r.vlVenda).toBeNull();
    expect(r.mcProduto).toBeNull();
    expect(r.vlIcms).toBeNull();
    expect(r.pcDesconto).toBeNull();
  });
});

describe("custo informado: muda preço e MC%, mantém o markup (out/2026)", () => {
  const prem = { pcIcms: 12, pcPisCofins: 0, pcComissao: 1.5, pcExtra: 1.5, pcFrete: 4 };
  const linha = {
    vlVenda: 27.22,
    mcProduto: 55.32,
    mkProduto: 289.41,
    vlCusto: 6.99,
    vlCustoConsulta: 6.99,
  };

  it("trocar o custo mantém o markup e refaz preço e MC% a partir dele", () => {
    const r = editarCusto(linha, 8, prem);
    expect(r.vlCusto).toBe(8);
    expect(r.mkProduto).toBe(289.41); // a âncora não é reescrita
    expect(r.vlVenda).toBe(arredondar(8 * (1 + 289.41 / 100))); // 31,15
    expect(r.mcProduto).toBe(arredondar(mcDePreco(r.vlVenda, 8, prem)));
    expect(r.vlCustoConsulta).toBe(6.99); // o da consulta continua guardado
  });

  it("editar preço, MC% ou markup NUNCA mexe no custo", () => {
    const comCusto = editarCusto(linha, 8, prem);
    for (const campo of ["vlVenda", "mcProduto", "mkProduto"] as const) {
      const valor = campo === "vlVenda" ? 40 : 30;
      const r = recalcularLinha(comCusto, campo, valor, prem);
      expect(r.vlCusto).toBe(8);
      /* E a conta usa o custo INFORMADO, não o da consulta. */
      expect(r.mcProduto).toBe(
        campo === "mcProduto" ? 30 : arredondar(mcDePreco(r.vlVenda, 8, prem)),
      );
    }
  });

  it("apagar o campo volta ao custo da consulta (e deixa de contar como informado)", () => {
    const r = editarCusto(editarCusto(linha, 8, prem), null, prem);
    expect(r.vlCusto).toBe(6.99);
    expect(custoInformado(r)).toBe(false);
  });

  it("sem markup (ou custo zero) o preço fica e só a MC% acompanha o custo", () => {
    const semMk = { ...linha, mkProduto: null };
    const r = editarCusto(semMk, 8, prem);
    expect(r.vlVenda).toBe(27.22);
    expect(r.mcProduto).toBe(arredondar(mcDePreco(27.22, 8, prem)));
    const zero = editarCusto(linha, 0, prem);
    expect(zero.vlVenda).toBe(27.22);
  });

  it("rascunho anterior (sem custo da consulta guardado) captura o original na 1ª troca", () => {
    const antigo = { ...linha, vlCustoConsulta: null };
    expect(custoInformado(antigo)).toBe(false); // a ausência não inventa simulação
    const r = editarCusto(antigo, 8, prem);
    expect(r.vlCustoConsulta).toBe(6.99);
    expect(custoInformado(r)).toBe(true);
  });

  it("produto sem linha de cálculo (pendência fiscal) não aceita custo — o alerta não pode sumir", () => {
    const pendente = { ...linha, vlCusto: null, vlCustoConsulta: null };
    expect(aceitaCustoInformado(pendente)).toBe(false);
    expect(editarCusto(pendente, 8, prem)).toBe(pendente);
  });

  it("a memória chama o custo pelo nome certo e mostra o da consulta", () => {
    const passos = (l: typeof linha) => memoriaCalculo(l, prem).flatMap((b) => b.passos);
    expect(passos(linha).some((p) => p.rotulo === "Custo médio comercial")).toBe(true);
    const informado = passos(editarCusto(linha, 8, prem)).find((p) => p.rotulo === "Custo informado");
    expect(informado?.valor).toBe(8);
    expect(informado?.detalhe).toBe("consulta: 6,99");
  });

  it("a planilha leva o custo da consulta ao lado do efetivo", () => {
    const keys = itemColunasExport(PRECIF_SC).map((c) => c.key);
    expect(keys).toContain("vlCustoConsulta");
    expect(itemColunasTabela(PRECIF_SC).map((c) => c.key)).not.toContain("vlCustoConsulta");
  });
});

describe("desconto sobre o preço atual do ERP", () => {
  it("a fórmula do negócio: 100 − (novo preço × 100 / preço atual)", () => {
    // 90 sobre 100 = 10% de desconto; 75 sobre 100 = 25%.
    expect(descontoDePreco(90, 100)).toBeCloseTo(10, 10);
    expect(descontoDePreco(75, 100)).toBeCloseTo(25, 10);
    // Caso do print: 29,48 sobre um preço atual de 32,00.
    expect(descontoDePreco(29.48, 32)).toBeCloseTo(7.875, 10);
  });

  it("preço igual ao atual é desconto ZERO (não é null)", () => {
    expect(descontoDePreco(19.9, 19.9)).toBe(0);
  });

  it("preço ACIMA do atual devolve negativo — é acréscimo, e a tabela mostra assim", () => {
    expect(descontoDePreco(25, 20)).toBeCloseTo(-25, 10);
  });

  it("sem preço atual (ou zerado) fica null: a conta divide por ele", () => {
    /* Produto novo não tem preço anterior. Devolver 100% ali seria afirmar um desconto que não
       existe — a coluna mostra "—". */
    expect(descontoDePreco(30, null)).toBeNull();
    expect(descontoDePreco(30, 0)).toBeNull();
    expect(descontoDePreco(30, -5)).toBeNull();
    expect(descontoDePreco(null, 30)).toBeNull();
  });

  it("preço ZERADO é 100% de desconto (o preço existe, é a base que não pode faltar)", () => {
    expect(descontoDePreco(0, 40)).toBe(100);
  });

  it("recalcularLinha atualiza o desconto junto do preço, vindo de QUALQUER campo", () => {
    const prem = { pcIcms: 12, pcPisCofins: 0, pcComissao: 1.5, pcExtra: 1.5, pcFrete: 4 };
    const linha = {
      vlVenda: 27.22,
      mcProduto: 55.32,
      mkProduto: 289.41,
      vlCusto: 6.99,
      prcVendaAtual: 40,
    };
    // Editando o preço direto.
    expect(recalcularLinha(linha, "vlVenda", 30, prem).pcDesconto).toBe(25);
    /* Editando a MC%: o preço sai da meta (33,29) e o desconto sai DESSE preço já arredondado —
       100 − (33,29 × 100 / 40) = 16,775 → 16,78. */
    const porMc = recalcularLinha(linha, "mcProduto", 60, prem);
    expect(porMc.vlVenda).toBe(33.29);
    expect(porMc.pcDesconto).toBe(16.78);
  });

  it("sem preço atual na linha, o recálculo não inventa desconto", () => {
    const prem = { pcIcms: 12, pcPisCofins: 0, pcComissao: 0, pcExtra: 0, pcFrete: 0 };
    const r = recalcularLinha(
      { vlVenda: 10, mcProduto: null, mkProduto: null, vlCusto: 5 },
      "vlVenda",
      12,
      prem,
    );
    expect(r.vlVenda).toBe(12);
    expect(r.pcDesconto).toBeNull();
  });

  it("a coluna Desconto fica ENTRE Custo e Pç. venda, como o negócio pediu", () => {
    const keys = ITEM_COLUNAS.map((c) => c.key);
    expect(keys.indexOf("vlCusto")).toBeLessThan(keys.indexOf("pcDesconto"));
    expect(keys.indexOf("pcDesconto")).toBeLessThan(keys.indexOf("vlVenda"));
    // Derivada: o operador não digita desconto (ele sai do preço).
    expect(ITEM_COLUNAS.find((c) => c.key === "pcDesconto")!.editavel).toBe(false);
    // Na GRADE (o preço de referência fica só na modal e no export, que já tem 14 colunas).
    expect(itemColunasTabela(COTACAO_SC).map((c) => c.key)).toContain("pcDesconto");
    expect(itemColunasTabela(COTACAO_SC).map((c) => c.key)).not.toContain("prcVendaAtual");
  });
});

describe("classificação do produto (medicamento × não medicamento)", () => {
  /* Os DOIS valores que a 1027 devolve hoje no catálogo de SC — 1.900 e 2.764 produtos. */
  it("os dois textos da consulta são classificados corretamente", () => {
    expect(ehMedicamento("MEDICAMENTOS")).toBe(true);
    expect(ehMedicamento("NÃO MEDICAMENTO")).toBe(false);
  });

  /**
   * A armadilha que motiva a função existir: "NÃO MEDICAMENTO" **contém** "MEDICAMENTO", então um
   * `includes` solto na UI marcaria o catálogo inteiro como remédio.
   */
  it("a negação não passa por conter a palavra", () => {
    for (const t of ["NÃO MEDICAMENTO", "NAO MEDICAMENTO", "não medicamentos", "Não  Medicamento"]) {
      expect(ehMedicamento(t)).toBe(false);
    }
  });

  it("tolera caixa, acento e espaço — o texto vem do cadastro do ERP", () => {
    for (const t of ["medicamentos", " Medicamento ", "MEDICAMENTO"]) {
      expect(ehMedicamento(t)).toBe(true);
    }
  });

  it("sem valor não é medicamento (a tabela simplesmente não marca a linha)", () => {
    expect(ehMedicamento(null)).toBe(false);
    expect(ehMedicamento(undefined)).toBe(false);
    expect(ehMedicamento("   ")).toBe(false);
    expect(ehMedicamento("PERFUMARIA")).toBe(false);
  });

  it("o tipo vai ao export mas NÃO vira coluna da grade (lá ele é símbolo)", () => {
    expect(ITEM_COLUNAS.map((c) => c.key)).toContain("tipoProduto");
    expect(itemColunasTabela(COTACAO_SC).map((c) => c.key)).not.toContain("tipoProduto");
    expect(ITEM_COLUNAS.find((c) => c.key === "tipoProduto")!.editavel).toBe(false);
  });
});

describe("compatibilidade do payload entre versões (trava)", () => {
  /**
   * 🔒 **Item montado por uma versão ANTERIOR da tela tem de continuar entrando.**
   *
   * O `itemSchema` exige a chave presente, então acrescentar um campo torna inválido todo payload
   * que a aba aberta já tinha em memória. Aconteceu com NCM/CEST: Exportar e Finalizar passaram a
   * falhar com um erro de zod cru, e em produção isso custa o trabalho de quem está com o painel
   * aberto durante o deploy.
   *
   * Por isso todo campo **vindo da consulta** tem `.default(null)`. O teste remove os campos novos
   * de um item completo e exige que ele continue válido — é o cenário exato do deploy.
   */
  it("aceita item sem os campos que a versão anterior não conhecia", () => {
    const completo = itemSchema.parse(item(1));
    const { ncm: _n, cest: _c, pcDiferimento: _d, codClaTri: _ct, ...antigo } = completo;
    const r = itemSchema.safeParse(antigo);
    expect(r.success).toBe(true);
    /* E os ausentes chegam como `null`, não `undefined` — o de/para do banco grava NULL, e
       `undefined` viraria coluna intocada num UPDATE. */
    expect(r.success && r.data.ncm).toBeNull();
    expect(r.success && r.data.cest).toBeNull();
    expect(r.success && r.data.pcDiferimento).toBeNull();
  });

  it("o que o operador DIGITA segue obrigatório — ausência ali é payload quebrado", () => {
    /* A tolerância é para campo descritivo. Preço e MC% sumindo do payload não é versão antiga, é
       defeito — e defeito tem de falhar alto em vez de gravar a linha pela metade. */
    const completo = itemSchema.parse(item(1));
    for (const campo of ["vlVenda", "mcProduto", "mkProduto"] as const) {
      const { [campo]: _x, ...semCampo } = completo;
      expect(itemSchema.safeParse(semCampo).success).toBe(false);
    }
  });
});

describe("identificação fiscal na planilha (NCM e CEST)", () => {
  const ctx = { tipo: "precificacao" as const, uf: "RS" as const };

  it("vão ao EXPORT e ficam fora da grade", () => {
    /* São códigos de cadastro: servem para conferir o item e cruzar a planilha com outra base, não
       para decidir preço. Coluna na grade custaria largura numa tabela que já rola na horizontal. */
    const naPlanilha = itemColunasExport(ctx).map((c) => c.key);
    const naGrade = itemColunasTabela(ctx).map((c) => c.key);
    for (const campo of ["ncm", "cest"]) {
      expect(naPlanilha).toContain(campo);
      expect(naGrade).not.toContain(campo);
    }
  });

  it("valem nas DUAS aplicações e nas DUAS regiões — cadastro não é regional", () => {
    for (const c of [
      { tipo: "precificacao" as const, uf: "SC" as const },
      { tipo: "cotacao" as const, uf: "RS" as const },
    ]) {
      const keys = itemColunasExport(c).map((x) => x.key);
      expect(keys).toContain("ncm");
      expect(keys).toContain("cest");
    }
  });
});

describe("registro × persistência dos itens (trava)", () => {
  /** Item com TODOS os campos preenchidos — é o que faz a ida e volta detectar campo esquecido. */
  const exemplo: ItemPrecificacao = {
    cdProduto: 7,
    tipoProduto: "NÃO MEDICAMENTO",
    codigoBarra: "7896112102441",
    fornecedor: "TEUTO-PER",
    codClaTri: "386",
    ncm: "30049099",
    cest: "1300300",
    prcVendaAtual: 32,
    pcDesconto: 7.88,
    vlVenda: 29.48,
    mcProduto: 41.2,
    mkProduto: 54.99,
    vlVerba: 1.5,
    pcVerba: 5,
    curva: "A",
    pcComissao: 2.5,
    pcExtra: 1.5,
    pcFrete: 4,
    qtEstoque: 120,
    vlCusto: 19.02,
    vlCustoConsulta: 17.5,
    pcIcms: 17,
    pcPisCofins: 9.25,
    pcRedIcms: 29.41,
    vlIcms: 5.01,
    vlSt: 1.94,
    vlComSt: 20.96,
    pcTxStExtra: 1.5,
    pcIcmsNominal: 17,
    pcDiferimento: 0,
    vlPmpf: 90.13,
    pcMva: 65.6,
    pcRecBaseIcmsSt: 58.8235,
    pcDebIcms: 17,
  };

  /* Toda coluna do registro é um campo do item — senão a planilha teria um cabeçalho sem dado. */
  it("ITEM_COLUNAS e itemSchema falam dos MESMOS campos", () => {
    const doSchema = Object.keys(itemSchema.shape).sort();
    const doRegistro = ITEM_COLUNAS.map((c) => c.key).sort();
    expect(doRegistro).toEqual(doSchema);
  });

  /**
   * **Trava**: o mapeamento para o banco é escrito à mão, e esquecer um campo não quebra nada na
   * hora — só some o dado ao reabrir o rascunho. Foi o que aconteceu com `pcPisCofins` (set/2026),
   * gravado em lugar nenhum enquanto era lido de volta: a MC% recalculada saía 9,25 p.p. alta.
   */
  it("itemParaBanco grava TODOS os campos do item", () => {
    const gravados = Object.keys(itemParaBanco(1, exemplo));
    for (const campo of Object.keys(itemSchema.shape)) {
      expect(gravados).toContain(campo);
    }
  });

  it("itemDoBanco devolve exatamente o que itemParaBanco gravou (ida e volta)", () => {
    /* O driver devolve DECIMAL como string; `itemDoBanco` é quem converte de volta para número. */
    const volta = itemDoBanco(itemParaBanco(1, exemplo) as never);
    expect(volta).toEqual(exemplo);
  });
});

describe("etapas dispensadas (Destino e Contas em toda precificação)", () => {
  it("precificação não tem destino NEM contas: 4 etapas", () => {
    const ctx = { tipo: "precificacao" as const, uf: "SC" as const };
    expect(etapaAplicavel("alvo", ctx)).toBe(false);
    expect(etapaAplicavel("contas", ctx)).toBe(false);
    expect(etapasVisiveis(ctx).map((e) => e.id)).toEqual([
      "tipo",
      "solicitante",
      "parametros",
      "itens",
    ]);
  });

  /* As DUAS entradas são sem `uf`: a dispensa segue a APLICAÇÃO, não a região. Se alguém voltar a
     fixar `uf` numa delas, é aqui que quebra — RS e SC têm de responder igual em precificação. */
  it("destino e contas são dispensados em precificação de QUALQUER região", () => {
    for (const uf of ["SC", "RS"] as const) {
      const ctx = { tipo: "precificacao" as const, uf };
      expect(etapaAplicavel("alvo", ctx)).toBe(false);
      expect(etapaAplicavel("contas", ctx)).toBe(false);
      expect(etapasVisiveis(ctx)).toHaveLength(4);
    }
  });

  it("COTAÇÃO segue com o fluxo completo, nas duas regiões", () => {
    for (const uf of ["SC", "RS"] as const) {
      const ctx = { tipo: "cotacao" as const, uf };
      expect(etapaAplicavel("alvo", ctx)).toBe(true);
      expect(etapaAplicavel("contas", ctx)).toBe(true);
      expect(etapasVisiveis(ctx)).toHaveLength(6);
    }
  });

  it("a navegação pula as etapas nos dois sentidos", () => {
    const ctx = { tipo: "precificacao" as const, uf: "SC" as const };
    expect(proximaEtapa("solicitante", ctx)).toBe("parametros");
    expect(etapaAnterior("parametros", ctx)).toBe("solicitante");
    // Sem contexto, o fluxo completo continua valendo.
    expect(proximaEtapa("solicitante")).toBe("alvo");
    expect(proximaEtapa("alvo")).toBe("contas");
  });

  it("em RS/precificação a navegação pula as mesmas etapas que em SC", () => {
    const ctx = { tipo: "precificacao" as const, uf: "RS" as const };
    expect(proximaEtapa("solicitante", ctx)).toBe("parametros");
    expect(etapaAnterior("parametros", ctx)).toBe("solicitante");
  });
});

describe("memória do cálculo", () => {
  /* Mesmo caso real do produto 820: preço 27,22 · custo 6,99 · ICMS 12% · comissão/extra 1,5% ·
     frete 4% → MC 55,32 · markup 289,41. */
  const prem = { pcIcms: 12, pcPisCofins: 0, pcComissao: 1.5, pcExtra: 1.5, pcFrete: 4 };
  const linha = { vlVenda: 27.22, vlCusto: 6.99 };
  const blocos = memoriaCalculo(linha, prem);
  const passo = (titulo: string, rotulo: string) =>
    blocos.find((b) => b.titulo.includes(titulo))!.passos.find((p) => p.rotulo === rotulo)!;

  it("abre a conta em três blocos (MC, markup e ICMS)", () => {
    expect(blocos.map((b) => b.titulo)).toEqual([
      "Margem de contribuição (MC %)",
      "Markup",
      "ICMS em reais",
    ]);
  });

  it("cada dedução aparece em reais sobre o preço, em 2 casas", () => {
    /* 27,22 × 12% = 3,2664 → exibe 3,27. Arredondar aqui é o que faz a conta FECHAR na tela: as
       parcelas mostradas somam exatamente a sobra mostrada. */
    expect(passo("MC", "ICMS").valor).toBe(3.27);
    expect(passo("MC", "Comissão").valor).toBe(0.41);
    expect(passo("MC", "Frete").valor).toBe(1.09);
    expect(passo("MC", "ICMS").desconta).toBe(true);
  });

  it("a sobra é o preço menos as deduções e o custo", () => {
    expect(passo("MC", "Sobra").valor).toBe(15.06); // 27,22 − 5,1718 − 6,99
    expect(passo("MC", "MC %").valor).toBe(55.32);
  });

  it("o resultado de cada bloco é o MESMO número que a tabela mostra", () => {
    /* A tabela arredonda em 2 casas; a memória tem de mostrar o mesmo número, senão o operador
       confere dois valores diferentes para a mesma coisa (era 45,059% × 45,06%). */
    const em2 = (v: number) => Math.round(v * 100) / 100;
    expect(passo("MC", "MC %").valor).toBe(em2(mcDePreco(27.22, 6.99, prem)!));
    expect(passo("Markup", "Markup %").valor).toBe(em2(mkDePreco(27.22, 6.99)!));
    expect(passo("ICMS em reais", "ICMS R$").valor).toBe(em2(vlIcmsDePreco(27.22, 12)!));
  });

  it("sem preço, os passos ficam nulos em vez de inventar zero", () => {
    const vazio = memoriaCalculo({ vlVenda: null, vlCusto: 6.99 }, prem);
    expect(vazio[0].passos.every((p) => p.valor == null || p.rotulo.includes("Custo"))).toBe(true);
  });
});

describe("trava de release (EM_DESENVOLVIMENTO)", () => {
  /* RS saiu da trava em set/2026 e foi liberado com consulta de cálculo própria (1032). A cotação
     segue travada para todos (sem consultas e sem regras definidas); o PR (out/2026) está travado
     para operadores e aberto para admins testarem. */
  it("hoje: SC e RS abrem para todos; cotação travada para todos", () => {
    for (const admin of [false, true]) {
      expect(ufEmDesenvolvimento("RS", admin)).toBe(false);
      expect(ufEmDesenvolvimento("SC", admin)).toBe(false);
    }
    expect(tipoEmDesenvolvimento("cotacao")).toBe(true);
    expect(tipoEmDesenvolvimento("precificacao")).toBe(false);
  });

  /**
   * 🔒 O PR abre SÓ para admin. O modo de falhar perigoso é o silencioso: a região aberta para
   * operador antes da validação, com a tela funcionando normalmente.
   */
  it("PR: travado para operador, aberto para admin, com selo de 'só admin'", () => {
    expect(ufEmDesenvolvimento("PR", false)).toBe(true);
    expect(ufEmDesenvolvimento("PR", true)).toBe(false);
    expect(ufSoParaAdmin("PR")).toBe(true);
    expect(ufSoParaAdmin("SC")).toBe(false);
    expect(ufSoParaAdmin("RS")).toBe(false);
  });

  it("a liberação para admin só vale para o que está em desenvolvimento", () => {
    /* Toda região em LIBERADO_PARA_ADMIN tem de estar em EM_DESENVOLVIMENTO: fora dele a entrada é
       sobra de quando a região foi liberada de vez, e o selo "admin" mentiria. */
    for (const uf of LIBERADO_PARA_ADMIN.ufs) expect(EM_DESENVOLVIMENTO.ufs).toContain(uf);
  });

  it("é declarativo: esvaziar a lista libera tudo", () => {
    /* Guarda o contrato de que a trava é SÓ este registro — se alguém espalhar `if (uf === "RS")`
       pelo código, este teste continua passando mas a promessa de "liberar numa linha" morre.
       Por isso o teste checa a FORMA do registro, não só o efeito. */
    expect(Object.keys(EM_DESENVOLVIMENTO).sort()).toEqual(["tipos", "ufs"]);
    expect(Array.isArray(EM_DESENVOLVIMENTO.ufs)).toBe(true);
    expect(Array.isArray(EM_DESENVOLVIMENTO.tipos)).toBe(true);
  });
});
