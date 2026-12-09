/**
 * Regras das colunas de tabela: largura ajustável e filtro por coluna (`shared/tabelaColunas.ts`).
 *
 * São as duas peças compartilhadas que deixam as tabelas do portal parecidas com o Excel. Os testes
 * cobrem o que a UI não consegue mostrar sozinha: os limites do arraste, o que sobrevive ao
 * `localStorage` e a semântica do filtro (OU dentro da coluna, E entre colunas).
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";



import {
  LARGURA_MAX,
  LAYOUT_PADRAO,
  linhasDaFaceta,
  colunasVisiveis,
  moverColuna,
  normalizarLayout,
  ordenarColunas,
  LARGURA_MIN,
  VALOR_VAZIO,
  alternarValorColuna,
  aplicarFiltrosColuna,
  chaveDoValor,
  compararValoresExibidos,
  contarColunasFiltradas,
  larguraParaSalvar,
  limitarLargura,
  limparFiltroColuna,
  mesclarLarguras,
  opcoesDaColuna,
  type FiltroColunas,
} from "@shared/tabelaColunas";

describe("largura ajustável", () => {
  const padroes = { custo: 120, produto: 280 };

  it("respeita os limites do arraste", () => {
    expect(limitarLargura(200, 120)).toBe(200);
    expect(limitarLargura(10, 120)).toBe(LARGURA_MIN);
    expect(limitarLargura(5000, 120)).toBe(LARGURA_MAX);
  });

  it("lixo vindo do localStorage cai no padrão, não quebra a tabela", () => {
    for (const entrada of [NaN, "abc", null, undefined, {}]) {
      expect(limitarLargura(entrada, 120)).toBe(120);
    }
  });

  it("mescla o ajuste do operador por cima dos padrões", () => {
    expect(mesclarLarguras(padroes, { custo: 200 })).toEqual({ custo: 200, produto: 280 });
  });

  it("descarta coluna que não existe mais no registro", () => {
    /* Sem isto, uma coluna renomeada ressuscitaria do navegador de quem usou a tela mês passado. */
    expect(mesclarLarguras(padroes, { colunaAntiga: 300 })).toEqual(padroes);
  });

  it("salva SÓ o que foi mexido — o padrão do código continua valendo", () => {
    expect(larguraParaSalvar(padroes, { custo: 200, produto: 280 })).toEqual({ custo: 200 });
    expect(larguraParaSalvar(padroes, { ...padroes })).toEqual({});
  });

  it("ida e volta: o que foi salvo volta igual", () => {
    const ajustadas = { custo: 200, produto: 280 };
    expect(mesclarLarguras(padroes, larguraParaSalvar(padroes, ajustadas))).toEqual(ajustadas);
  });
});

describe("filtro por coluna", () => {
  const linhas = [
    { curva: "A", fornecedor: "EMS S/A", custo: "10,00" },
    { curva: "B", fornecedor: "EMS S/A", custo: "9,00" },
    { curva: "A", fornecedor: "MULTILAB", custo: "1.000,00" },
    { curva: "", fornecedor: "MULTILAB", custo: "—" },
  ];
  const valorDe = (l: (typeof linhas)[number], coluna: string) =>
    l[coluna as keyof typeof l] as string;

  it("lista os valores com a contagem de cada um", () => {
    expect(opcoesDaColuna(linhas, (l) => l.fornecedor)).toEqual([
      { valor: "EMS S/A", contagem: 2 },
      { valor: "MULTILAB", contagem: 2 },
    ]);
  });

  it("célula vazia vira uma opção de verdade — 'mostre só o que está sem'", () => {
    expect(chaveDoValor("")).toBe(VALOR_VAZIO);
    expect(chaveDoValor("—")).toBe(VALOR_VAZIO);
    expect(opcoesDaColuna(linhas, (l) => l.curva)).toEqual([
      { valor: "A", contagem: 2 },
      { valor: "B", contagem: 1 },
      { valor: VALOR_VAZIO, contagem: 1 },
    ]);
  });

  it("ordena número como NÚMERO, não como texto", () => {
    /* Alfabeticamente "1.000,00" viria antes de "9,00" — o detalhe que faz parecer quebrado. */
    const ordenadas = opcoesDaColuna(linhas, (l) => l.custo).map((o) => o.valor);
    expect(ordenadas).toEqual(["9,00", "10,00", "1.000,00", VALOR_VAZIO]);
  });

  it("entende percentual e moeda na hora de comparar", () => {
    expect(compararValoresExibidos("9,00%", "10,00%")).toBeLessThan(0);
    expect(compararValoresExibidos("R$ 1.000,00", "R$ 999,00")).toBeGreaterThan(0);
    expect(compararValoresExibidos("EMS", "MULTILAB")).toBeLessThan(0);
  });

  it("vazio vai para o FIM da lista", () => {
    expect(compararValoresExibidos(VALOR_VAZIO, "A")).toBeGreaterThan(0);
    expect(compararValoresExibidos("A", VALOR_VAZIO)).toBeLessThan(0);
  });

  it("OU dentro da coluna", () => {
    const r = aplicarFiltrosColuna(linhas, { curva: ["A", "B"] }, valorDe);
    expect(r).toHaveLength(3);
  });

  it("E entre colunas", () => {
    const r = aplicarFiltrosColuna(linhas, { curva: ["A"], fornecedor: ["MULTILAB"] }, valorDe);
    expect(r).toEqual([linhas[2]]);
  });

  it("filtro vazio não filtra nada", () => {
    expect(aplicarFiltrosColuna(linhas, {}, valorDe)).toHaveLength(4);
    expect(aplicarFiltrosColuna(linhas, { curva: [] }, valorDe)).toHaveLength(4);
  });

  it("filtrar pelo vazio acha a linha sem valor", () => {
    expect(aplicarFiltrosColuna(linhas, { curva: [VALOR_VAZIO] }, valorDe)).toEqual([linhas[3]]);
  });

  it("alternar acrescenta, remove e some quando esvazia", () => {
    let f: FiltroColunas = {};
    f = alternarValorColuna(f, "curva", "A");
    expect(f).toEqual({ curva: ["A"] });
    f = alternarValorColuna(f, "curva", "B");
    expect(f).toEqual({ curva: ["A", "B"] });
    f = alternarValorColuna(f, "curva", "A");
    expect(f).toEqual({ curva: ["B"] });
    f = alternarValorColuna(f, "curva", "B");
    expect(f).toEqual({}); // coluna sem valor sai do objeto: nada de filtro fantasma
  });

  it("não muta o filtro recebido", () => {
    const original: FiltroColunas = { curva: ["A"] };
    alternarValorColuna(original, "curva", "B");
    limparFiltroColuna(original, "curva");
    expect(original).toEqual({ curva: ["A"] });
  });

  it("conta as colunas que estão filtrando", () => {
    expect(contarColunasFiltradas({ curva: ["A"], fornecedor: [] })).toBe(1);
    expect(contarColunasFiltradas({ curva: ["A"], fornecedor: ["EMS S/A"] })).toBe(2);
  });
});

/* ─── Trava de UI: conflito de `position` nas classes do cabeçalho ──────────────────────────── */

describe("trava: `relative` não pode conviver com `sticky` na mesma classe", () => {
  /**
   * O bug (set/2026): ao adotar o puxador de largura, foi injetado `relative` na classe de `<th>`
   * que já era `sticky`. Os dois são utilitários de **position**, e o `twMerge` do `cn()` resolve o
   * conflito pelo ÚLTIMO — `relative` venceu e matou o congelamento de 26 cabeçalhos (Superestocados
   * e Pescador). O corpo seguia congelado e o cabeçalho não: colunas desalinhadas com os dados.
   *
   * `relative` nunca é necessário ali: `sticky` já é posicionado, então o puxador `absolute` ancora
   * nele do mesmo jeito.
   */
  it("nenhuma tabela declara as duas na mesma string de classe", () => {
    const suspeitos: string[] = [];
    const varrer = (dir: string) => {
      for (const nome of readdirSync(dir)) {
        if (nome === "node_modules") continue;
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) varrer(caminho);
        else if (nome.endsWith(".tsx")) {
          const linhas = readFileSync(caminho, "utf8").split(/\r?\n/);
          linhas.forEach((linha, i) => {
            /* Só o conflito REAL: as duas palavras dentro da MESMA string de classe. */
            const conflita =
              /"[^"]*\bsticky\b[^"]*\brelative\b[^"]*"/.test(linha) ||
              /"[^"]*\brelative\b[^"]*\bsticky\b[^"]*"/.test(linha);
            if (conflita) suspeitos.push(`${caminho}:${i + 1} — ${linha.trim().slice(0, 110)}`);
          });
        }
      }
    };
    varrer(join("client", "src"));
    expect(suspeitos, `\`relative\` mata o \`sticky\`:\n${suspeitos.join("\n")}`).toEqual([]);
  });
});

/* ─── Trava de UI: ordenar não pode mudar a largura do cabeçalho ───────────────────────────── */

describe("trava: o cabeçalho cabe na coluna, ordenado ou não", () => {
  /**
   * O bug (out/2026): ordenar uma coluna acrescentava o texto "ASC"/"DESC" ao lado da seta. O
   * cabeçalho crescia NO CLIQUE e, com a largura da coluna travada, invadia a vizinha ("Pedido"
   * sobre "Trânsito" no Mapa de Compras). E o rótulo quebrava linha ou perdia caractere porque a
   * coluna não sabia quanto o cabeçalho pedia. Duas partes da correção, travadas aqui:
   */
  const fonte = (arquivo: string) => readFileSync(join("client", "src", arquivo), "utf8");

  it("a direção da ordem é só o ícone — nenhum texto que aparece ao ativar", () => {
    const sortable = fonte("components/SortableHeader.tsx");
    expect(sortable).not.toMatch(/\{\s*direction\s*\}/);
    expect(sortable).toMatch(/ArrowUp\b/);
    expect(sortable).toMatch(/ArrowDown\b/);
  });

  it("o rótulo não quebra linha, e o cabeçalho registra o piso de largura no hook", () => {
    expect(fonte("components/SortableHeader.tsx")).toMatch(/whitespace-nowrap/);
    expect(fonte("components/tabela/ColunaCabecalho.tsx")).toMatch(/registrarPiso\(coluna/);
    /* E o hook respeita o piso na largura em vigor, não só no arraste. */
    expect(fonte("hooks/useLarguraColunas.ts")).toMatch(/Math\.max\([^)]*pisos\[coluna\]/s);
  });
});

describe("ordem, ocultas e destaque", () => {
  const chaves = ["produto", "a", "b", "c", "d"];
  const fixas = new Set(["produto"]);

  it("normaliza o salvo: descarta chave desconhecida, coluna fixa e cor inválida", () => {
    const l = normalizarLayout(
      { ordem: ["c", "x", "produto", "a"], ocultas: ["b", "produto", "zz"], destaques: { a: "amarelo", b: "roxo", zz: "rosa" } },
      chaves,
      fixas,
    );
    expect(l).toEqual({ ordem: ["c", "a"], ocultas: ["b"], destaques: { a: "amarelo" } });
    expect(normalizarLayout("lixo", chaves)).toEqual(LAYOUT_PADRAO);
  });

  it("fixa fica no lugar do registro; coluna nova entra junto da vizinha, não no fim", () => {
    expect(ordenarColunas(chaves, ["d", "c", "b", "a"], fixas)).toEqual(["produto", "d", "c", "b", "a"]);
    // "b" nunca foi arrumada pelo operador (coluna nova): entra logo depois de "a"
    expect(ordenarColunas(chaves, ["c", "a", "d"], fixas)).toEqual(["produto", "c", "a", "b", "d"]);
  });

  it("recorte do registro (coluna condicional ausente) mantém a ordem do resto", () => {
    expect(ordenarColunas(["produto", "a", "c"], ["c", "b", "a"], fixas)).toEqual(["produto", "c", "a"]);
  });

  it("oculta some, fixa nunca", () => {
    expect(colunasVisiveis(chaves, { ordem: [], ocultas: ["b", "produto"], destaques: {} }, fixas)).toEqual([
      "produto",
      "a",
      "c",
      "d",
    ]);
  });

  it("mover: antes/depois do alvo; voltar ao padrão salva vazio; fixa não se move", () => {
    expect(moverColuna(chaves, chaves, "d", "a", "antes", fixas)).toEqual(["d", "a", "b", "c"]);
    expect(moverColuna(chaves, chaves, "a", "b", "depois", fixas)).toEqual(["b", "a", "c", "d"]);
    expect(moverColuna(["produto", "b", "a", "c", "d"], chaves, "b", "a", "depois", fixas)).toEqual([]);
    expect(moverColuna(chaves, chaves, "produto", "c", "depois", fixas)).toEqual([]);
  });
});

describe("contagem por faceta", () => {
  type L = { fab: string; cat: string };
  const linhas: L[] = [
    { fab: "Neo", cat: "Med" },
    { fab: "Neo", cat: "HB" },
    { fab: "EMS", cat: "Med" },
    { fab: "EMS", cat: "Med" },
  ];
  const valor = (l: L, c: string) => (c === "fab" ? l.fab : l.cat);

  it("conta com os OUTROS filtros aplicados, nunca com o próprio", () => {
    const filtros = { fab: ["Neo"], cat: ["Med"] };
    // a faceta de categoria enxerga só a Neo (o filtro de fabricante vale), com as duas categorias
    expect(opcoesDaColuna(linhasDaFaceta(linhas, filtros, "cat", valor), (l) => l.cat)).toEqual([
      { valor: "HB", contagem: 1 },
      { valor: "Med", contagem: 1 },
    ]);
    // a de fabricante não se recorta pela própria seleção: EMS segue na lista para somar
    expect(linhasDaFaceta(linhas, filtros, "fab", valor).map((l) => l.fab)).toEqual(["Neo", "EMS", "EMS"]);
  });

  it("valor marcado nunca some da lista, mesmo zerado por outro filtro", () => {
    const daFaceta = linhasDaFaceta(linhas, { fab: ["EMS"], cat: ["HB"] }, "cat", valor);
    expect(opcoesDaColuna(daFaceta, (l) => l.cat, ["HB"])).toEqual([
      { valor: "HB", contagem: 0 },
      { valor: "Med", contagem: 2 },
    ]);
  });
});

/* ─── Trava: funil de coluna conta pela faceta ──────────────────────────────────────────────── */

describe("trava: todo funil de coluna sobre linhas do navegador conta pela faceta", () => {
  /**
   * Padrão de nov/2026: o funil recebe `valorDaColuna` (a mesma função que o painel passa ao
   * `aplicarFiltrosColuna`) e conta com os filtros das OUTRAS colunas aplicados. Sem ela o funil
   * volta a contar o catálogo inteiro — nada quebra, só a contagem deixa de descrever a tabela da
   * tela, que é exatamente o modo de falhar que ninguém percebe. Tabela de servidor passa `opcoes`
   * (a faceta é feita na consulta) e não entra na conta.
   */
  it("cada `valorDe:` de funil vem acompanhado de `valorDaColuna:` no mesmo arquivo", () => {
    const faltando: string[] = [];
    const varrer = (dir: string) => {
      for (const nome of readdirSync(dir)) {
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) {
          if (nome !== "tabela") varrer(caminho);
        } else if (nome.endsWith(".tsx")) {
          const fonte = readFileSync(caminho, "utf8");
          if (!/ColunaCabecalho|ColunaFiltro/.test(fonte)) continue;
          const funis = (fonte.match(/\bvalorDe:/g) ?? []).length;
          const comFaceta = (fonte.match(/\bvalorDaColuna:/g) ?? []).length;
          if (funis > comFaceta) faltando.push(`${caminho}: ${funis} funil(is), ${comFaceta} com valorDaColuna`);
        }
      }
    };
    varrer(join("client", "src"));
    expect(faltando, `Funil sem faceta (passe valorDaColuna):\n${faltando.join("\n")}`).toEqual([]);
  });
});
