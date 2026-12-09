import { describe, expect, it } from "vitest";

import {
  CAUSA_ACAO,
  CAUSA_ROTULO,
  CAUSAS_PENDENCIA,
  CLASSES_SEM_PRECIFICACAO,
  COLUNAS_PLANILHA_FISCAL,
  classificacaoDoItem,
  linhaPlanilhaFiscal,
  pendenciaFiscal,
  pendenciasFiscais,
  resumoFiscal,
} from "@shared/precificadorFiscal";

/* Números reais, medidos chamando a API em set/2026 sobre o catálogo inteiro (4.637 produtos por
   região): SC tem 208 produtos sem cálculo (1 sem classificação, 207 sem regra) e o RS tem 287
   (9 sem classificação, 278 sem regra). São eles que justificam o alerta existir. */

const item = (over: Partial<Parameters<typeof pendenciaFiscal>[0]> = {}) => ({
  cdProduto: 4109,
  descricao: "#AMPICILAB 500MG 10CAPS (AMPICILINA)",
  codClaTri: "71",
  vlCusto: 5.11,
  ...over,
});

describe("pendência fiscal: quem não pode ser precificado, e por quê", () => {
  it("produto com custo não é pendência, tenha o cadastro que tiver", () => {
    /* A pergunta de partida é "tem custo?", e não "tem classificação?": é o que o operador vê na
       tela. Se a conta fechou, não há o que pedir ao fiscal. */
    expect(pendenciaFiscal(item())).toBeNull();
    expect(pendenciaFiscal(item({ codClaTri: "", vlCusto: 5.11 }))).toBeNull();
  });

  it("custo ZERO é valor devolvido, não ausência — produto com vl_cmc 0 precifica", () => {
    /* Medido: 153 de 1.414 produtos do RS têm `vl_cmc = 0` e voltam normalmente da consulta.
       Tratá-los como pendência encheria o arquivo do fiscal com 11% do catálogo sem motivo. */
    expect(pendenciaFiscal(item({ vlCusto: 0 }))).toBeNull();
  });

  it("sem custo E sem classificação → o fiscal preenche o PRODUTO", () => {
    expect(pendenciaFiscal(item({ codClaTri: "", vlCusto: null }))).toBe("sem-classificacao");
    /* A API OMITE a chave quando é nula — o campo chega `undefined`, não string vazia. */
    expect(pendenciaFiscal(item({ codClaTri: undefined, vlCusto: null }))).toBe("sem-classificacao");
    expect(pendenciaFiscal(item({ codClaTri: null, vlCusto: null }))).toBe("sem-classificacao");
    expect(pendenciaFiscal(item({ codClaTri: "   ", vlCusto: null }))).toBe("sem-classificacao");
  });

  it("sem custo COM classificação → o fiscal cadastra a REGRA da classe", () => {
    expect(pendenciaFiscal(item({ codClaTri: "24", vlCusto: null }))).toBe("sem-regra");
  });

  it("as duas causas existem e têm rótulo e ação — é o que vai na planilha", () => {
    for (const c of CAUSAS_PENDENCIA) {
      expect(CAUSA_ROTULO[c]).toBeTruthy();
      expect(CAUSA_ACAO[c]).toBeTruthy();
    }
  });
});

describe("classes que não se precificam (registro)", () => {
  it("nasce VAZIO — nada é escondido por suposição", () => {
    /* A classe 24 (194 produtos em SC, 250 no RS) é a candidata, mas ninguém confirmou se ela é
       "não se vende" ou lacuna de cadastro. Enquanto não se sabe, o alerta MOSTRA: esconder por
       suposição é a falha silenciosa — a tela diria "tudo certo" com centenas sem precificar. */
    expect(CLASSES_SEM_PRECIFICACAO).toEqual([]);
    expect(pendenciaFiscal(item({ codClaTri: "24", vlCusto: null }))).toBe("sem-regra");
  });

  it("classificação em branco NUNCA é ignorada, mesmo que o registro ganhe entradas", () => {
    /* Trava do modo de falhar: uma entrada vazia no registro faria o caso "sem classificação"
       desaparecer junto — justamente o que o operador pediu para ver. */
    const semCt = item({ codClaTri: "", vlCusto: null });
    expect(pendenciaFiscal(semCt)).toBe("sem-classificacao");
    expect(classificacaoDoItem(semCt)).toBe("");
  });
});

describe("resumo e lista", () => {
  const itens = [
    item({ cdProduto: 1, vlCusto: 10 }), // ok
    item({ cdProduto: 2, codClaTri: "", vlCusto: null }), // sem classificação
    item({ cdProduto: 3, codClaTri: "24", vlCusto: null }), // sem regra
    item({ cdProduto: 4, codClaTri: "24", vlCusto: null }), // sem regra, MESMA classe
    item({ cdProduto: 5, codClaTri: "150", vlCusto: null }), // sem regra, outra classe
  ];

  it("lista só os pendentes, na ordem da tela", () => {
    expect(pendenciasFiscais(itens).map((p) => p.item.cdProduto)).toEqual([2, 3, 4, 5]);
  });

  it("conta por causa e agrupa as CLASSES distintas", () => {
    /* O nº de classes é o que dimensiona o pedido: 3 produtos sem regra, mas só 2 cadastros a
       fazer. Medido em produção: uma classe resolvida derruba até 250 linhas de uma vez. */
    const r = resumoFiscal(pendenciasFiscais(itens));
    expect(r).toEqual({ total: 4, semClassificacao: 1, semRegra: 3, classes: ["24", "150"] });
  });

  it("ordena as classes por número, não por texto", () => {
    // "150" antes de "24" seria a ordenação alfabética — confunde quem procura na lista.
    const r = resumoFiscal(
      pendenciasFiscais([
        item({ cdProduto: 6, codClaTri: "150", vlCusto: null }),
        item({ cdProduto: 7, codClaTri: "24", vlCusto: null }),
        item({ cdProduto: 8, codClaTri: "7", vlCusto: null }),
      ]),
    );
    expect(r.classes).toEqual(["7", "24", "150"]);
  });

  it("seleção sem pendência devolve vazio (a faixa não é renderizada)", () => {
    expect(pendenciasFiscais([item()])).toEqual([]);
    expect(resumoFiscal([])).toEqual({ total: 0, semClassificacao: 0, semRegra: 0, classes: [] });
  });
});

describe("planilha do setor fiscal", () => {
  const pendente = pendenciasFiscais([
    { ...item({ codClaTri: "", vlCusto: null }), codigoBarra: "7896004780016", fornecedor: "MULTILAB" },
  ])[0]!;

  it("a linha segue a ordem do cabeçalho, com o ESTADO junto", () => {
    const linha = linhaPlanilhaFiscal(pendente, "RS");
    expect(linha).toHaveLength(COLUNAS_PLANILHA_FISCAL.length);
    expect(linha[0]).toBe(4109);
    expect(linha[2]).toBe("7896004780016");
    /* O estado é obrigatório: a MESMA classe pode ter regra em SC e não no RS (medido: a 150 falha
       só no RS). Sem ele o fiscal recebe a lista sem saber para onde cadastrar. */
    expect(linha[5]).toBe("RS");
    expect(linha[6]).toBe(CAUSA_ROTULO["sem-classificacao"]);
    expect(linha[7]).toBe(CAUSA_ACAO["sem-classificacao"]);
  });

  it("classificação ausente vai VAZIA, não como travessão", () => {
    // A célula é preenchida pelo fiscal; "—" viraria texto a apagar antes de digitar.
    expect(linhaPlanilhaFiscal(pendente, "SC")[4]).toBe("");
  });

  it("o cabeçalho é o registro — tela, arquivo e conferência leem do mesmo lugar", () => {
    expect(COLUNAS_PLANILHA_FISCAL).toContain("Estado");
    expect(COLUNAS_PLANILHA_FISCAL).toContain("Ação necessária");
    expect(new Set(COLUNAS_PLANILHA_FISCAL).size).toBe(COLUNAS_PLANILHA_FISCAL.length);
  });
});
