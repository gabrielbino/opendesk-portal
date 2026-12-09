import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  aguardaSolicitante,
  BASE_RECORTE_ROTULO,
  BASES_RECORTE,
  corteDaMesmaIdade,
  estaAberto,
  estaResolvido,
  etapaDoStatus,
  formatarDuracao,
  janelaAnterior,
  janelaAnteriorDaJanela,
  janelaDoIntervalo,
  janelaDoPeriodo,
  marcosDaTransicao,
  media,
  mediana,
  STATUS_AGUARDANDO_ATENDIMENTO,
  STATUS_CHAMADO,
  STATUS_EM_ANDAMENTO,
  STATUS_RESOLVIDOS,
  taxaResolucao,
  variacaoPct,
  variacaoPontos,
} from "@shared/suporteIndicadores";
import {
  alternarFiltro,
  contarFiltrosAtivos,
  definirFiltro,
  DIMENSOES_FILTRO,
  filtroAtivo,
  intervaloDoPeriodo,
  SEM_ATENDENTE,
  SEM_SETOR,
  semFiltros,
  type FiltrosChamado,
} from "@shared/suporteFiltros";
import { condicoesFiltro } from "./db/suporteFiltros";

const T0 = 1_757_500_000_000; // 10/09/2026

describe("status do chamado", () => {
  it("resolvido cobre os dois status finais", () => {
    expect(estaResolvido("Resolvido / Aguardando Validação")).toBe(true);
    expect(estaResolvido("Concluído")).toBe(true);
    expect(estaResolvido("Em Andamento")).toBe(false);
  });

  it("'Resolvido / Aguardando Validação' NÃO conta como aberto", () => {
    /* Já saiu das mãos do suporte — contá-lo como aberto inflaria o backlog do time. */
    expect(estaAberto("Resolvido / Aguardando Validação")).toBe(false);
    expect(estaAberto("Novos")).toBe(true);
    expect(estaAberto("Pendente Cliente")).toBe(true);
  });

  it("aguardando o solicitante = pendente cliente + aguardando validação", () => {
    expect(aguardaSolicitante("Pendente Cliente")).toBe(true);
    expect(aguardaSolicitante("Resolvido / Aguardando Validação")).toBe(true);
    expect(aguardaSolicitante("Em Análise")).toBe(false);
  });
});

describe("etapas do chamado (Aguardando atendimento · Em andamento · Já resolvidos)", () => {
  it("trava: as três etapas PARTICIONAM os status — cada um cai em exatamente uma", () => {
    /*
      É o que faz os cartões da visão geral somarem as Entradas (aguardando + em andamento + já
      resolvidos = entradas). Status novo no enum que ninguém classificasse cairia em
      "resolvido" pelo `etapaDoStatus` e SUMIRIA do estoque sem a tela reclamar — a soma ainda
      fecharia, só que com o chamado no balde errado.
    */
    const grupos = [STATUS_AGUARDANDO_ATENDIMENTO, STATUS_EM_ANDAMENTO, STATUS_RESOLVIDOS].map(
      (g) => [...g] as string[],
    );
    for (const status of STATUS_CHAMADO) {
      const em = grupos.filter((g) => g.includes(status)).length;
      expect(em, `"${status}" está em ${em} etapas`).toBe(1);
    }
    expect(grupos.flat().length).toBe(STATUS_CHAMADO.length);
  });

  it("saiu de 'Novos' e não resolveu = em andamento, inclusive esperando terceiro", () => {
    expect(etapaDoStatus("Novos")).toBe("aguardando");
    expect(etapaDoStatus("Em Andamento")).toBe("andamento");
    expect(etapaDoStatus("Pendente Cliente")).toBe("andamento");
    expect(etapaDoStatus("Em Análise")).toBe("andamento");
    expect(etapaDoStatus("Pendente ERP")).toBe("andamento");
    expect(etapaDoStatus("Resolvido / Aguardando Validação")).toBe("resolvido");
    expect(etapaDoStatus("Concluído")).toBe("resolvido");
  });

  it("as duas etapas abertas têm base de drill-down própria, com rótulo", () => {
    expect(BASES_RECORTE).toContain("aguardando");
    expect(BASES_RECORTE).toContain("andamento");
    for (const b of BASES_RECORTE) expect(BASE_RECORTE_ROTULO[b].length).toBeGreaterThan(0);
  });
});

describe("taxa de resolução na mesma idade (delta de 'Já resolvidos')", () => {
  const DIA = 86_400_000;

  it("compara TAXA: metade das entradas e metade dos resolvidos não é queda", () => {
    /* O caso real que motivou a correção (nov/2026): o cartão ficava vermelho só porque entrou
       menos chamado. 25 de 28 contra 50 de 56 é a MESMA taxa — delta zero, não −50%. */
    expect(variacaoPct(25, 50)).toBe(-50);
    expect(variacaoPontos(taxaResolucao(25, 28), taxaResolucao(50, 56))).toBeCloseTo(0, 10);
  });

  it("taxa sem entradas é null — não 0% nem 100%", () => {
    expect(taxaResolucao(0, 0)).toBeNull();
    expect(taxaResolucao(3, 4)).toBe(75);
    expect(variacaoPontos(null, 80)).toBeNull();
    expect(variacaoPontos(80, null)).toBeNull();
  });

  it("janela até agora: o corte do anterior cai no fim dele — 'olhado no dia em que terminou'", () => {
    const janela = { de: T0 - 30 * DIA, ate: T0 };
    const anterior = janelaAnteriorDaJanela(janela)!;
    expect(corteDaMesmaIdade(janela, T0)).toBe(anterior.ate);
  });

  it("janela fechada do passado: o anterior ganha o MESMO tempo extra que o atual teve", () => {
    /* Agosto pedido em 10/09: o atual teve 10 dias depois do fim para resolver; o anterior
       (julho) é olhado 10 dias depois do fim dele, não hoje. */
    const janela = { de: T0 - 40 * DIA, ate: T0 - 10 * DIA };
    const anterior = janelaAnteriorDaJanela(janela)!;
    const corte = corteDaMesmaIdade(janela, T0);
    expect(corte - anterior.ate).toBe(T0 - janela.ate);
    /* E o mais velho de cada safra tem a mesma idade no instante em que é olhado. */
    expect(corte - anterior.de).toBe(T0 - janela.de);
  });
});

describe("marcos de tempo (firstResponseAt / resolvedAt)", () => {
  const novo = { status: "Novos", firstResponseAt: null, resolvedAt: null };

  it("grava firstResponseAt na primeira saída de 'Novos'", () => {
    expect(marcosDaTransicao(novo, "Em Andamento", T0)).toEqual({ firstResponseAt: T0 });
  });

  it("não regrava firstResponseAt já existente", () => {
    const pego = { status: "Em Andamento", firstResponseAt: T0, resolvedAt: null };
    expect(marcosDaTransicao(pego, "Em Análise", T0 + 5_000)).toEqual({});
  });

  it("grava resolvedAt ao entrar em status resolvido", () => {
    const pego = { status: "Em Andamento", firstResponseAt: T0, resolvedAt: null };
    expect(marcosDaTransicao(pego, "Resolvido / Aguardando Validação", T0 + 3_600_000)).toEqual({
      resolvedAt: T0 + 3_600_000,
    });
  });

  it("de 'Resolvido' para 'Concluído' NÃO remarca — os dois já são resolvidos", () => {
    const resolvido = {
      status: "Resolvido / Aguardando Validação",
      firstResponseAt: T0,
      resolvedAt: T0 + 3_600_000,
    };
    expect(marcosDaTransicao(resolvido, "Concluído", T0 + 9_999_999)).toEqual({});
  });

  it("reabertura LIMPA resolvedAt, e a nova resolução regrava", () => {
    /* Sem isso um chamado que voltou continuaria "resolvido" na data antiga e o tempo de ciclo
       mentiria para baixo. */
    const resolvido = { status: "Concluído", firstResponseAt: T0, resolvedAt: T0 + 3_600_000 };
    expect(marcosDaTransicao(resolvido, "Em Andamento", T0 + 7_200_000)).toEqual({
      resolvedAt: null,
    });

    const reaberto = { status: "Em Andamento", firstResponseAt: T0, resolvedAt: null };
    expect(marcosDaTransicao(reaberto, "Concluído", T0 + 10_800_000)).toEqual({
      resolvedAt: T0 + 10_800_000,
    });
  });

  it("chamado que nasce e é resolvido direto grava os dois marcos", () => {
    expect(marcosDaTransicao(novo, "Concluído", T0)).toEqual({
      firstResponseAt: T0,
      resolvedAt: T0,
    });
  });
});

describe("mediana e média", () => {
  it("mediana de lista ímpar e par", () => {
    expect(mediana([3, 1, 2])).toBe(2);
    expect(mediana([1, 2, 3, 4])).toBe(2.5);
    expect(mediana([])).toBeNull();
  });

  it("a mediana resiste ao chamado esquecido, a média não", () => {
    /* Justificativa de exibir a mediana em destaque: 4 chamados de ~1h e 1 esquecido por 2 semanas. */
    const h = 3_600_000;
    const valores = [h, h, h, h, 336 * h];
    expect(mediana(valores)).toBe(h);
    expect(media(valores)!).toBeGreaterThan(67 * h);
  });
});

describe("períodos", () => {
  it("janela do período e a imediatamente anterior se encaixam", () => {
    const atual = janelaDoPeriodo("7d", T0);
    const anterior = janelaAnterior("7d", T0)!;
    expect(atual.ate).toBe(T0);
    expect(atual.de).toBe(T0 - 7 * 86_400_000);
    expect(anterior.ate).toBe(atual.de); // colados, sem buraco nem sobreposição
    expect(anterior.ate - anterior.de).toBe(atual.ate - atual.de!);
  });

  it("'todo o período' não tem limite inferior nem base de comparação", () => {
    expect(janelaDoPeriodo("all", T0).de).toBeNull();
    expect(janelaAnterior("all", T0)).toBeNull();
  });

  it("variação sem base devolve null em vez de 0% ou infinito", () => {
    expect(variacaoPct(10, 8)).toBeCloseTo(25, 6);
    expect(variacaoPct(10, 0)).toBeNull();
    expect(variacaoPct(10, null)).toBeNull();
  });
});

describe("janela a partir do intervalo (data inicial e final)", () => {
  const DIA = 86_400_000;

  it("respeita as duas pontas escolhidas — o fim NÃO vira 'agora'", () => {
    /* O ponto da mudança de set/2026: pedir um mês fechado do passado ("01/08 a 31/08") e não
       receber nada de setembro. Antes o `ate` era sempre `agora`. */
    const janela = janelaDoIntervalo({ de: T0 - 30 * DIA, ate: T0 - 10 * DIA }, T0);
    expect(janela.de).toBe(T0 - 30 * DIA);
    expect(janela.ate).toBe(T0 - 10 * DIA);
  });

  it("sem fim informado, vai até agora", () => {
    expect(janelaDoIntervalo({ de: T0 - 7 * DIA, ate: null }, T0).ate).toBe(T0);
  });

  it("intervalo ausente = desde sempre até agora", () => {
    expect(janelaDoIntervalo(undefined, T0)).toEqual({ de: null, ate: T0 });
  });

  it("a janela anterior tem o mesmo tamanho e encosta na atual", () => {
    const atual = janelaDoIntervalo({ de: T0 - 30 * DIA, ate: T0 - 10 * DIA }, T0);
    const anterior = janelaAnteriorDaJanela(atual)!;
    expect(anterior.ate).toBe(atual.de); // colados, sem buraco nem sobreposição
    expect(anterior.ate - anterior.de).toBe(atual.ate - atual.de!);
  });

  it("sem início não há tamanho, logo não há período anterior", () => {
    /* "Todo o histórico" e "até 10/09": o painel esconde o delta em vez de inventar 0%. */
    expect(janelaAnteriorDaJanela({ de: null, ate: T0 })).toBeNull();
  });

  it("janela de duração zero não gera comparação", () => {
    expect(janelaAnteriorDaJanela({ de: T0, ate: T0 })).toBeNull();
  });

  it("trava: a janela recorta SÓ por abertura em todo o arquivo de dados", () => {
    /**
     * O painel fala de UMA população — "os chamados abertos no intervalo" (set/2026). Antes cada
     * métrica tinha a sua base: resolvidos pela data de RESOLUÇÃO, nota pela data da AVALIAÇÃO,
     * status sem janela nenhuma. Três recortes na mesma tela produziam leituras que pareciam
     * defeito: 6 chamados abertos convivendo com 12 resolvidos, e mediana de "86 dias" sob um
     * filtro de 7 (a duração de um chamado de junho resolvido anteontem).
     *
     * Esta trava é sobre o CÓDIGO porque a regra vive em SQL e não há função pura para testar:
     * quem voltar a janelar por `resolvedAt` ou `evaluatedAt` quebra aqui, com arquivo:linha.
     */
    const caminho = join("server", "db", "suporteIndicadores.ts");
    const todas = readFileSync(caminho, "utf8").split(/\r?\n/);

    /* A varredura para na aba AVALIAÇÕES, que mora no mesmo arquivo e tem seletor de período
       próprio: lá a janela é a da data da avaliação, e isso está certo. O corte é na faixa de
       seção, e a asserção logo abaixo garante que ele não some sem ninguém notar. */
    const corte = todas.findIndex((l) => l.includes("Avaliações por atendente (aba Avaliações)"));
    expect(corte, "a faixa de seção da aba Avaliações sumiu — a trava perdeu o limite").toBeGreaterThan(0);
    const linhas = todas.slice(0, corte);
    const permitidas = ["tickets.createdAt", "JANELA_POR_ABERTURA", "coluna"];

    const suspeitas: string[] = [];
    linhas.forEach((linha, i) => {
      if (linha.trimStart().startsWith("function naJanela")) return; // a própria definição
      const m = /naJanela\(\s*([A-Za-z_$][\w.$]*)/.exec(linha);
      if (m && !permitidas.includes(m[1]!)) {
        suspeitas.push(`${caminho}:${i + 1} — janela sobre \`${m[1]}\`: ${linha.trim().slice(0, 90)}`);
      }
    });

    expect(
      suspeitas,
      `A janela dos Indicadores recorta por ABERTURA (ver JANELA_POR_ABERTURA):\n${suspeitas.join("\n")}`,
    ).toEqual([]);
  });

  it("o preset vira intervalo e cai na MESMA janela do caminho antigo", () => {
    /* Trava da migração: a tela converte o preset em intervalo antes de enviar, então
       "últimos 7 dias" precisa continuar significando exatamente o que significava. */
    const pelaJanelaAntiga = janelaDoPeriodo("7d", T0);
    const peloIntervalo = janelaDoIntervalo(intervaloDoPeriodo("7d", T0), T0);
    expect(peloIntervalo).toEqual(pelaJanelaAntiga);

    expect(janelaDoIntervalo(intervaloDoPeriodo("all", T0), T0)).toEqual(
      janelaDoPeriodo("all", T0),
    );
  });
});

describe("filtros da visão geral", () => {
  it("dimensão vazia é REMOVIDA, não deixada como array vazio", () => {
    /* Senão `semFiltros`/a contagem tratariam eixo sem restrição como filtro ativo, e a barra
       mostraria "1 filtro" com nada filtrado. */
    const f = alternarFiltro({}, "status", "Novos");
    expect(f).toEqual({ status: ["Novos"] });
    expect(contarFiltrosAtivos(f)).toBe(1);

    const vazio = alternarFiltro(f, "status", "Novos");
    expect(vazio).toEqual({});
    expect(semFiltros(vazio)).toBe(true);
    expect(contarFiltrosAtivos(vazio)).toBe(0);
  });

  it("alternar acumula valores na mesma dimensão", () => {
    let f: FiltrosChamado = {};
    f = alternarFiltro(f, "status", "Novos");
    f = alternarFiltro(f, "status", "Em Andamento");
    expect(f.status).toEqual(["Novos", "Em Andamento"]);
    expect(contarFiltrosAtivos(f)).toBe(1); // 1 dimensão, 2 valores
  });

  it("conta DIMENSÕES ativas, não valores", () => {
    const f = definirFiltro(definirFiltro({}, "status", ["Novos", "Em Análise"]), "atendentes", [
      "7",
    ]);
    expect(contarFiltrosAtivos(f)).toBe(2);
  });

  it("é imutável — não muta o objeto recebido", () => {
    const antes: FiltrosChamado = { status: ["Novos"] };
    const depois = alternarFiltro(antes, "categorias", "Técnico");
    expect(antes).toEqual({ status: ["Novos"] });
    expect(depois.categorias).toEqual(["Técnico"]);
  });

  it("filtroAtivo responde por valor", () => {
    const f: FiltrosChamado = { prioridades: ["Alta"] };
    expect(filtroAtivo(f, "prioridades", "Alta")).toBe(true);
    expect(filtroAtivo(f, "prioridades", "Baixa")).toBe(false);
    expect(filtroAtivo(f, "status", "Alta")).toBe(false);
  });

  it("toda dimensão do registro tem rótulo e plural próprios", () => {
    /* Trava o registro: dimensão nova sem rótulo quebraria a barra de filtros silenciosamente. */
    for (const d of DIMENSOES_FILTRO) {
      expect(d.rotulo.length).toBeGreaterThan(0);
      expect(d.singular.length).toBeGreaterThan(0);
      expect(d.plural.length).toBeGreaterThan(0);
    }
    expect(new Set(DIMENSOES_FILTRO.map((d) => d.chave)).size).toBe(DIMENSOES_FILTRO.length);
  });

  it("cada dimensão de pessoa incide numa coluna DIFERENTE", () => {
    /*
      A armadilha desta família: "Solicitante" e "Atendente" têm a MESMA forma (lista de ids de
      usuário), então a entrada nova nasce de um copiar-e-colar da vizinha — e um `assignedToId`
      esquecido faz o filtro de quem ABRIU devolver os chamados de quem ATENDE. Ninguém percebe:
      a tela responde, filtra, e os dois eixos existem. Só bate errado.

      Quem garante que toda dimensão TEM condição é o TypeScript (`Record<DimensaoFiltro, …>`).
      O que ele não vê é a condição apontar para a coluna errada — daí esta varredura.
    */
    const fonte = readFileSync(join(__dirname, "db", "suporteFiltros.ts"), "utf8");
    const mapa = fonte.slice(fonte.indexOf("CONDICAO_DA_DIMENSAO"));

    const colunaDe = (chave: string): string | null => {
      const bloco = mapa.slice(mapa.indexOf(`${chave}: (valores)`));
      return bloco.slice(0, 260).match(/tickets\.(\w+)/)?.[1] ?? null;
    };

    expect(colunaDe("atendentes")).toBe("assignedToId");
    expect(colunaDe("solicitantes")).toBe("createdById");
  });
});

describe('sentinela do vazio ("Não atribuído" / "Sem setor")', () => {
  /** Texto SQL da condição, descendo nas expressões aninhadas (o `or(...)` embrulha as outras). */
  function textoDe(no: unknown): string {
    const chunks = (no as { queryChunks?: unknown[] })?.queryChunks;
    if (!chunks) return "";
    return chunks
      .map((c) => {
        const v = (c as { value?: unknown })?.value;
        if (Array.isArray(v)) return v.join("");
        return textoDe(c);
      })
      .join(" ");
  }

  it("marcar só a sentinela vira IS NULL — nunca 'sem restrição'", () => {
    /*
      ⚠️ É o modo de falhar deste recurso, e ele é SILENCIOSO: a sentinela não é número, então um
      `paraIds` desacompanhado a descartaria, a condição sairia `undefined` e `condicoesFiltro`
      devolveria lista VAZIA — que significa "não filtre nada". Marcar "Não atribuído" mostraria
      TODOS os chamados, inclusive os que têm responsável. Um filtro que mente em vez de falhar.
    */
    const condicoes = condicoesFiltro({ atendentes: [SEM_ATENDENTE] });
    expect(condicoes).toHaveLength(1);
    expect(textoDe(condicoes[0]).toLowerCase()).toContain("is null");
  });

  it("sentinela junto de ids vira OR — as duas coisas, não uma só", () => {
    const texto = textoDe(condicoesFiltro({ atendentes: [SEM_ATENDENTE, "7"] })[0]).toLowerCase();
    expect(texto).toContain("is null");
    expect(texto).toContain("in ");
  });

  it("a mesma regra vale para o setor — uma função, duas dimensões", () => {
    const condicoes = condicoesFiltro({ setores: [SEM_SETOR] });
    expect(condicoes).toHaveLength(1);
    expect(textoDe(condicoes[0]).toLowerCase()).toContain("is null");
  });

  it("solicitante NÃO tem sentinela: valor inválido continua sendo ignorado", () => {
    /* `createdById` é NOT NULL — chamado sempre tem quem o abriu. Aqui "sem restrição" é o certo. */
    expect(condicoesFiltro({ solicitantes: ["sem-atendente"] })).toEqual([]);
  });
});

describe("formatação de duração", () => {
  it("cobre a escala de minutos a dias", () => {
    expect(formatarDuracao(45 * 60_000)).toBe("45min");
    expect(formatarDuracao(3 * 3_600_000 + 20 * 60_000)).toBe("3h 20min");
    expect(formatarDuracao(5 * 3_600_000)).toBe("5h");
    expect(formatarDuracao(52 * 3_600_000)).toBe("2d 4h");
    expect(formatarDuracao(48 * 3_600_000)).toBe("2d");
  });

  it("ausência de dado vira travessão, não 0min", () => {
    expect(formatarDuracao(null)).toBe("—");
    expect(formatarDuracao(-1)).toBe("—");
    expect(formatarDuracao(NaN)).toBe("—");
  });
});
