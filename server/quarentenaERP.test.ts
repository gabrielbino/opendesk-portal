import { describe, expect, it } from "vitest";

import {
  COLUNAS_OCULTAS_PADRAO,
  COLUNAS_QUARENTENA,
  casaBuscaQuarentena,
  chaveDoLote,
  colunasParaExportar,
  ZONAS_MAX,
  ZONAS_SEM_FILTRO,
  aplicarFiltroPesquisa,
  estaVencido,
  juntarPartes,
  juntarZonas,
  motivoParaNaoPesquisar,
  partesDaPesquisa,
  ZONAS_POR_PARTE,
  rotuloZona,
  ruasDaZona,
  siglaDoEstab,
  textoDaColunaQuarentena,
  totalizarQuarentena,
  zonasDoEstab,
  type LoteQuarentena,
  type ZonaArmazem,
} from "@shared/quarentenaERP";

/* Linhas reais da consulta 1062 (SC, rua 42, 25/11/2026), já como a borda as normaliza. */
const lote = (p: Partial<LoteQuarentena>): LoteQuarentena => ({
  zona: 42,
  zonaNome: "AVARIA IDENTF CLIENT",
  codigo: 13,
  produto: "CISTEIL 20MG 120ML XAROPE FRAMBOESA (ACETILCISTEINA)",
  fabricante: "GEOLAB-SIM",
  lote: "2514903",
  vencimento: "2027-10-31",
  endereco: "87-01-1",
  saldo: 10,
  unPorCaixa: 1,
  caixas: 0,
  ...p,
});

const L1 = lote({});
const L2 = lote({ lote: "2610110", vencimento: "2028-07-31", saldo: 4, unPorCaixa: 4, caixas: 1 });
const L3 = lote({ codigo: 14, produto: "CISTEIL 40MG 120ML XAROPE AD MORANGO", lote: "2511827", vencimento: "2026-03-01", saldo: 46, unPorCaixa: 24, caixas: 1.916666666666 });
const L4 = lote({ codigo: 99, produto: "SEM VALIDADE", fabricante: "OUTRO LAB", lote: "X1", vencimento: null, saldo: 3 });

const HOJE = "2026-11-25";

describe("Quarentena ERP — vencimento", () => {
  it("vencido = validade ANTES de hoje; no próprio dia ainda vale; sem validade não é vencido", () => {
    expect(estaVencido(L3, HOJE)).toBe(true);
    expect(estaVencido(L1, HOJE)).toBe(false);
    expect(estaVencido(lote({ vencimento: HOJE }), HOJE)).toBe(false);
    expect(estaVencido(L4, HOJE)).toBe(false);
  });
});

describe("Quarentena ERP — totais dos cartões", () => {
  it("conta lotes, produtos e fabricantes distintos, unidades e vencidos", () => {
    expect(totalizarQuarentena([L1, L2, L3, L4], HOJE)).toEqual({
      lotes: 4,
      produtos: 3,
      fabricantes: 2,
      unidades: 63,
      lotesVencidos: 1,
      unidadesVencidas: 46,
    });
  });

  it("lista vazia dá zero em tudo", () => {
    expect(totalizarQuarentena([], HOJE)).toEqual({ lotes: 0, produtos: 0, fabricantes: 0, unidades: 0, lotesVencidos: 0, unidadesVencidas: 0 });
  });
});

describe("Quarentena ERP — colunas", () => {
  it("texto exibido: data em dd/mm/aaaa (sem deslocar o dia), caixas com 2 casas, vazio sem validade", () => {
    expect(textoDaColunaQuarentena(L1, "vencimento")).toBe("31/10/2027");
    expect(textoDaColunaQuarentena(L3, "caixas")).toBe("1,92");
    expect(textoDaColunaQuarentena(L4, "vencimento")).toBe("");
    expect(textoDaColunaQuarentena(L3, "saldo")).toBe("46");
  });

  it("planilha leva números como número e a data como dia ISO (o export vira data de verdade)", () => {
    const porKey = Object.fromEntries(COLUNAS_QUARENTENA.map((c) => [c.key, c.planilha(L3)]));
    expect(porKey.codigo).toBe(14);
    expect(porKey.saldo).toBe(46);
    expect(porKey.vencimento).toBe("2026-03-01");
  });

  it("chave do lote = zona + produto + lote + endereço (dois lotes do mesmo produto não colidem)", () => {
    expect(chaveDoLote(L1)).not.toBe(chaveDoLote(L2));
    expect(chaveDoLote(L1)).toBe("42|13|2514903|87-01-1");
  });

  it("coluna Zona: código e nome; só o código quando o cadastro não deu o nome", () => {
    expect(textoDaColunaQuarentena(L1, "zona")).toBe("42 · AVARIA IDENTF CLIENT");
    expect(textoDaColunaQuarentena(lote({ zonaNome: null }), "zona")).toBe("42");
  });

  it("busca por código, produto (sem acento/caixa), fabricante ou lote", () => {
    expect(casaBuscaQuarentena(L1, "geolab")).toBe(true);
    expect(casaBuscaQuarentena(L1, "acetilcisteína")).toBe(true);
    expect(casaBuscaQuarentena(L2, "2610110")).toBe(true);
    expect(casaBuscaQuarentena(L1, "morango")).toBe(false);
    expect(casaBuscaQuarentena(L1, "  ")).toBe(true);
  });

  it("sigla do estabelecimento", () => {
    expect(siglaDoEstab(1)).toBe("SC");
    expect(siglaDoEstab(2)).toBe("RS");
  });
});

describe("Estoque por Endereço — pesquisa exige filtro (tela abre vazia)", () => {
  const nenhum = { fabricantes: [], produtos: [] };

  it("🔒 sem zona não pesquisa; até o limite pesquisa sem filtro; acima dele exige fabricante ou produto", () => {
    expect(motivoParaNaoPesquisar(0, nenhum)).toMatch(/ao menos uma zona/);
    expect(motivoParaNaoPesquisar(1, nenhum)).toBeNull();
    expect(motivoParaNaoPesquisar(ZONAS_SEM_FILTRO, nenhum)).toBeNull();
    expect(motivoParaNaoPesquisar(ZONAS_SEM_FILTRO + 1, nenhum)).toMatch(/fabricante ou produto/);
    expect(motivoParaNaoPesquisar(41, { fabricantes: ["GEOLAB-SIM"], produtos: [] })).toBeNull();
    expect(motivoParaNaoPesquisar(41, { fabricantes: [], produtos: [13] })).toBeNull();
    expect(motivoParaNaoPesquisar(ZONAS_MAX + 1, { fabricantes: ["X"], produtos: [] })).toMatch(/no máximo/);
  });

  it("filtro da pesquisa: fabricante E produto (a cascata da tela); sem filtro, tudo", () => {
    const lotes = [L1, L3, L4];
    expect(aplicarFiltroPesquisa(lotes, nenhum)).toHaveLength(3);
    expect(aplicarFiltroPesquisa(lotes, { fabricantes: ["GEOLAB-SIM"], produtos: [] }).map((l) => l.codigo)).toEqual([13, 14]);
    expect(aplicarFiltroPesquisa(lotes, { fabricantes: ["GEOLAB-SIM"], produtos: [14] }).map((l) => l.codigo)).toEqual([14]);
    expect(aplicarFiltroPesquisa(lotes, { fabricantes: [], produtos: [99] }).map((l) => l.codigo)).toEqual([99]);
    /* Produto de OUTRO fabricante não passa quando o fabricante está marcado. */
    expect(aplicarFiltroPesquisa(lotes, { fabricantes: ["GEOLAB-SIM"], produtos: [99] })).toEqual([]);
  });
});

describe("Estoque por Endereço — várias zonas (uma consulta por zona, juntadas)", () => {
  const semZona = ({ zona: _z, zonaNome: _n, ...resto }: LoteQuarentena) => resto;

  it("marca cada lote com a zona da consulta de onde veio e o nome do cadastro", () => {
    const nomes = new Map([[41, "PICKING ALIMENTOS"], [42, "AVARIA IDENTF CLIENT"]]);
    const juntos = juntarZonas(
      [
        { zona: 41, lotes: [semZona(L3)] },
        { zona: 42, lotes: [semZona(L1), semZona(L2)] },
      ],
      nomes,
    );
    expect(juntos.map((l) => [l.zona, l.zonaNome, l.codigo, l.lote])).toEqual([
      [41, "PICKING ALIMENTOS", 14, "2511827"],
      [42, "AVARIA IDENTF CLIENT", 13, "2514903"],
      [42, "AVARIA IDENTF CLIENT", 13, "2610110"],
    ]);
  });

  it("zona sem nome no cadastro sai com nome nulo; lote repetido entre zonas aparece uma vez", () => {
    const juntos = juntarZonas(
      [
        { zona: 7, lotes: [semZona(L1)] },
        { zona: 8, lotes: [semZona(L1)] },
      ],
      new Map(),
    );
    expect(juntos).toHaveLength(1);
    expect([juntos[0].zona, juntos[0].zonaNome]).toEqual([7, null]);
  });
});

describe("Quarentena ERP — zonas do armazém (consulta 1063)", () => {
  /* Linhas reais da 1063 (25/11/2026): a 1063 devolve TODOS os estabelecimentos, e a zona 1 do RS
     aparece em dois depósitos. */
  const zonas: ZonaArmazem[] = [
    { estab: 0, codigo: 42, descricao: "AVARIA TRANSP/CLIENT", ruaIni: 87, ruaFim: 87 },
    { estab: 1, codigo: 42, descricao: "AVARIA IDENTF CLIENT", ruaIni: 87, ruaFim: 87 },
    { estab: 1, codigo: 1, descricao: "CONTROLADOS PICKING", ruaIni: 2, ruaFim: 2 },
    { estab: 2, codigo: 1, descricao: "TRS", ruaIni: 10, ruaFim: 10 },
    { estab: 2, codigo: 1, descricao: "PULMÃO", ruaIni: 50, ruaFim: 69 },
    { estab: 2, codigo: 1, descricao: "PULMÃO", ruaIni: 50, ruaFim: 69 },
    { estab: 2, codigo: 10, descricao: "OUTRA", ruaIni: 10, ruaFim: 10 },
  ];

  it("só as zonas do estabelecimento pedido, em ordem de código", () => {
    expect(zonasDoEstab(zonas, 1).map((z) => [z.codigo, z.descricao])).toEqual([
      [1, "CONTROLADOS PICKING"],
      [42, "AVARIA IDENTF CLIENT"],
    ]);
  });

  it("🔒 a mesma zona em vários depósitos vira UMA, com os nomes distintos juntos e as ruas somadas", () => {
    const rs = zonasDoEstab(zonas, 2);
    expect(rs.map((z) => z.codigo)).toEqual([1, 10]);
    /* Ficar só com o 1º nome ("TRS") esconderia o "PULMÃO", cujos lotes a 1062 também traz. */
    expect(rs[0].descricao).toBe("TRS / PULMÃO");
    expect([rs[0].ruaIni, rs[0].ruaFim]).toEqual([10, 69]);
  });

  it("não altera a lista recebida (o cache do servidor é compartilhado)", () => {
    zonasDoEstab(zonas, 2);
    expect(zonas[3]).toEqual({ estab: 2, codigo: 1, descricao: "TRS", ruaIni: 10, ruaFim: 10 });
  });

  it("rótulo e faixa de ruas para o seletor", () => {
    expect(rotuloZona(zonas[1])).toBe("42 · AVARIA IDENTF CLIENT");
    expect(ruasDaZona(zonas[1])).toBe("rua 87");
    expect(ruasDaZona({ ruaIni: 20, ruaFim: 30 })).toBe("ruas 20 a 30");
    expect(ruasDaZona({ ruaIni: null, ruaFim: null })).toBe("");
  });
});

describe("Estoque por Endereço — pesquisa em partes (barra de progresso)", () => {
  it("divide as zonas em partes de ZONAS_POR_PARTE, na ordem, sem repetidas", () => {
    const zonas = Array.from({ length: 14 }, (_, i) => i + 1);
    const partes = partesDaPesquisa(zonas);
    expect(partes.map((p) => p.length)).toEqual([ZONAS_POR_PARTE, ZONAS_POR_PARTE, 14 - 2 * ZONAS_POR_PARTE]);
    expect(partes.flat()).toEqual(zonas);
    expect(partesDaPesquisa([3, 3, 4], 2)).toEqual([[3, 4]]);
    expect(partesDaPesquisa([])).toEqual([]);
  });

  it("🔒 juntar as partes dá o MESMO resultado que a pesquisa inteira (lote repetido entre partes entra uma vez)", () => {
    const semZona = ({ zona: _z, zonaNome: _n, ...resto }: LoteQuarentena) => resto;
    const porZona = [
      { zona: 41, lotes: [semZona(L3), semZona(L1)] },
      { zona: 42, lotes: [semZona(L1), semZona(L2)] },
      { zona: 43, lotes: [semZona(L4)] },
    ];
    const nomes = new Map<number, string>();
    const inteira = juntarZonas(porZona, nomes);
    const emPartes = juntarPartes([juntarZonas(porZona.slice(0, 1), nomes), juntarZonas(porZona.slice(1), nomes)]);
    expect(emPartes).toEqual(inteira);
    expect(emPartes).toHaveLength(4);
  });
});

describe("Estoque por Endereço — planilha como está na tela", () => {
  it("🔒 colunas na ORDEM da tela e só as visíveis; chave desconhecida ou repetida é ignorada", () => {
    expect(colunasParaExportar(["saldo", "produto", "zona", "saldo", "inexistente"]).map((c) => c.key)).toEqual([
      "saldo",
      "produto",
      "zona",
    ]);
  });

  it("sem coluna válida (não informado ou tudo oculto) volta ao registro inteiro", () => {
    expect(colunasParaExportar(undefined)).toBe(COLUNAS_QUARENTENA);
    expect(colunasParaExportar([])).toBe(COLUNAS_QUARENTENA);
    expect(colunasParaExportar(["x"])).toBe(COLUNAS_QUARENTENA);
  });

  it("o saldo se chama Saldo Lote (tela e planilha leem o mesmo rótulo)", () => {
    expect(COLUNAS_QUARENTENA.find((c) => c.key === "saldo")?.rotulo).toBe("Saldo Lote");
  });
});

describe("Estoque por Endereço — grade padrão para todos", () => {
  it("🔒 ordem padrão da tela e as colunas que nascem ocultas", () => {
    expect(COLUNAS_QUARENTENA.map((c) => c.key)).toEqual([
      "endereco", "codigo", "produto", "fabricante", "lote", "vencimento", "saldo", "zona", "caixas", "unPorCaixa",
    ]);
    const chaves = new Set(COLUNAS_QUARENTENA.map((c) => c.key));
    expect(COLUNAS_OCULTAS_PADRAO.every((k) => chaves.has(k))).toBe(true);
    expect([...COLUNAS_OCULTAS_PADRAO]).toEqual(["zona", "caixas", "unPorCaixa"]);
  });
});
