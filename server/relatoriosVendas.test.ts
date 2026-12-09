import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { diaSP, fimDoDia, formatarDataBr, inicioDoDia, inicioDoMes, instanteSP } from "@shared/datas";
import {
  agregarLinhas,
  agregadoVazio,
  blocosDoPeriodo,
  classificarTipo,
  coberturaDaSerie,
  COLUNAS_EXPORT,
  estabelecimentosDa,
  fatiarJanela,
  fundirAgregados,
  fundirTodos,
  DIAS_POR_FATIA,
  inicioDoMesCorrente,
  kpisDoAgregado,
  montarRelatorio,
  periodoLivrePara,
  periodoPronto,
  PRESETS_PERIODO,
  PRESETS_PERIODO_LIVRE,
  rotuloDia,
  semMovimento,
  topDaDimensao,
  validarPeriodo,
  type VendaLinha,
} from "@shared/relatoriosVendas";

/**
 * Instante de um horário de PAREDE em São Paulo.
 *
 * ⚠️ Os testes não podem usar `new Date(2026, 8, 18)`: isso constrói no fuso de QUEM RODA, e as
 * regras deste módulo são ancoradas em SP (a VM roda em UTC, o operador em BRT — foi exatamente
 * essa divergência que causou o bug de "data final no futuro"). Com o construtor local, a suíte
 * passaria na máquina do dev e falharia na VM, que é o pior dos dois mundos.
 */
const sp = (ano: number, mes: number, dia: number, hora = 0, minuto = 0): number =>
  instanteSP(new Date(Date.UTC(ano, mes - 1, dia, 12)), hora, minuto).getTime();

/** Linha da 1036 com os campos que importam; o resto recebe um padrão inofensivo. */
function linha(p: Partial<VendaLinha>): VendaLinha {
  return {
    codPedido: 1,
    codFabricante: 10,
    nomeFabricante: "ECOFITUS",
    qtdProduto: 1,
    razaoSocial: "CLIENTE X",
    cidade: "FARROUPILHA",
    estado: "RS",
    codCliente: 100,
    serNota: "1",
    codVendedor: 333,
    nomeVendedor: "ELOA",
    numNota: 5000,
    tipo: "Venda",
    codEstabe: 2,
    datEmissao: "2026-09-01",
    codProduto: 900,
    cnpj: "92422557019581",
    descricaoProduto: "ECOFLUX",
    codLote: "35141",
    valorLiquido: 100,
    ...p,
  };
}

describe("classificarTipo", () => {
  it("classifica os valores que a consulta devolve hoje", () => {
    /* Medido em 18/09/2026, 33 mil linhas: só estes dois aparecem no cadastro atual. */
    expect(classificarTipo("Venda")).toBe("venda");
    expect(classificarTipo("Devolucao")).toBe("devolucao");
  });

  it("tolera acento, caixa, espaço e plural (o texto vem do cadastro do ERP)", () => {
    expect(classificarTipo("devolução")).toBe("devolucao");
    expect(classificarTipo("  DEVOLUÇÃO  ")).toBe("devolucao");
    expect(classificarTipo("VENDAS")).toBe("venda");
    expect(classificarTipo("Bonificação")).toBe("bonificacao");
    expect(classificarTipo("BONIFICACAO")).toBe("bonificacao");
  });

  /**
   * 🔒 TRAVA — a ordem dos testes dentro de `classificarTipo`.
   *
   * O modo de falhar aqui é **silencioso**: se "venda" for procurada primeiro, um valor composto
   * como "Venda Bonificada" cai no balde de venda, o dinheiro da bonificação entra no "Valor
   * vendido" e o KPI de bonificados fica zerado. A tela responde normalmente e o número está
   * errado — ninguém descobre olhando. Mesma lição do `ehMedicamento` no precificador, onde
   * "NÃO MEDICAMENTO" contém "MEDICAMENTO".
   */
  it("o específico vence o genérico em valores compostos", () => {
    expect(classificarTipo("Venda Bonificada")).toBe("bonificacao");
    expect(classificarTipo("Bonificacao de Venda")).toBe("bonificacao");
    expect(classificarTipo("Devolução de Venda")).toBe("devolucao");
    expect(classificarTipo("Devolucao de Bonificacao")).toBe("bonificacao");
  });

  it("o que não se reconhece vira 'outro', nunca um chute", () => {
    expect(classificarTipo("Transferencia")).toBe("outro");
    expect(classificarTipo("")).toBe("outro");
    expect(classificarTipo(null)).toBe("outro");
    expect(classificarTipo(undefined)).toBe("outro");
  });
});

describe("fuso: o calendário é de São Paulo, não do relógio de quem roda", () => {
  /**
   * 🔒 TRAVA do bug de 22/09/2026 — *"A data final não pode ser no futuro"* ao escolher HOJE.
   *
   * As bordas de dia saíam de `setHours()`, que usa o fuso do RUNTIME. O navegador roda em
   * `America/Sao_Paulo`; **a VM roda em UTC**. O mesmo "fim do dia 22/09" valia
   * `2026-09-23T02:59:59.999Z` no cliente e `2026-09-22T23:59:59.999Z` no servidor — o `ate` do
   * cliente caía 3h **depois** do limite do servidor e era recusado como futuro.
   *
   * ⚠️ O modo de falhar é **assimétrico e silencioso em dev**: só quebra com a data final em HOJE
   * (num dia passado a folga de 3h não alcança a borda) e só na VM (o dev roda em BRT). A varredura
   * do FONTE que impede a volta do `setHours` agora é do projeto inteiro:
   * `server/fusoConvencoes.test.ts` (este módulo está com linha de base zero).
   */

  it("as bordas do dia não mudam com o fuso do processo", () => {
    /* O mesmo instante, qualquer que seja o TZ de quem executa, produz as MESMAS bordas — é o que
       faz cliente (BRT) e servidor (UTC) concordarem sobre o que é "hoje". */
    const meioDia = Date.UTC(2026, 8, 22, 15, 0); // 12:00 em SP
    expect(new Date(inicioDoDia(meioDia)).toISOString()).toBe("2026-09-22T03:00:00.000Z");
    expect(new Date(fimDoDia(meioDia)).toISOString()).toBe("2026-09-23T02:59:59.999Z");
    expect(diaSP(fimDoDia(meioDia))).toBe("2026-09-22");
    expect(formatarDataBr(fimDoDia(meioDia))).toBe("22/09/2026");
  });

  /** O cenário exato do print: período = só hoje, validado no instante seguinte. */
  it("escolher HOJE é aceito — o fim do dia não é 'futuro'", () => {
    const agora = Date.UTC(2026, 8, 22, 20, 0); // 17:00 em SP
    const hoje = { de: inicioDoDia(agora), ate: fimDoDia(agora) };
    expect(validarPeriodo(hoje, agora)).toBeNull();
    expect(periodoPronto(hoje, agora)).toBe(true);
  });
});

describe("período — no máximo o mês corrente", () => {
  const hoje = sp(2026, 9, 18, 15, 30); // 18/09/2026, 15:30 em SP

  it("o limite inferior é o 1º dia do mês corrente", () => {
    expect(inicioDoMesCorrente(hoje)).toBe(sp(2026, 9, 1));
    expect(validarPeriodo({ de: inicioDoMesCorrente(hoje), ate: hoje }, hoje)).toBeNull();
  });

  /**
   * 🔒 TRAVA da regra de negócio (set/2026): o painel é de **gestão à vista** e cobre só o mês
   * corrente. O dia 31 do mês anterior tem de ser recusado — é o vizinho imediato, o caso que uma
   * implementação por "últimos 30 dias" deixaria passar sem ninguém notar.
   */
  it("recusa o último dia do mês ANTERIOR, apontando o campo do balão", () => {
    const ultimoDeAgosto = inicioDoDia(inicioDoMesCorrente(hoje) - 1);
    const erro = validarPeriodo({ de: ultimoDeAgosto, ate: hoje }, hoje);
    expect(erro?.campo).toBe("de");
    expect(erro?.mensagem).toContain("mês corrente");
  });

  it("no dia 1º, o mês inteiro permitido é só aquele dia", () => {
    const primeiroDeOutubro = sp(2026, 10, 1, 9, 0);
    expect(inicioDoMesCorrente(primeiroDeOutubro)).toBe(inicioDoDia(primeiroDeOutubro));
    expect(
      validarPeriodo(
        { de: inicioDoDia(primeiroDeOutubro), ate: fimDoDia(primeiroDeOutubro) },
        primeiroDeOutubro,
      ),
    ).toBeNull();
    // 30/09 já é mês anterior
    expect(
      validarPeriodo(
        { de: inicioDoDia(primeiroDeOutubro) - 1, ate: fimDoDia(primeiroDeOutubro) },
        primeiroDeOutubro,
      )?.campo,
    ).toBe("de");
  });

  it("recusa data final no futuro e intervalo invertido", () => {
    expect(validarPeriodo({ de: hoje, ate: fimDoDia(hoje) + 1 }, hoje)?.campo).toBe("ate");
    const ontem = inicioDoDia(hoje - 24 * 3600 * 1000);
    expect(validarPeriodo({ de: hoje, ate: ontem }, hoje)?.campo).toBe("ate");
  });

  it("período incompleto não é inválido — só não está pronto", () => {
    expect(validarPeriodo({ de: null, ate: hoje }, hoje)).toBeNull();
    expect(periodoPronto({ de: null, ate: hoje }, hoje)).toBe(false);
    expect(periodoPronto({ de: inicioDoDia(hoje), ate: fimDoDia(hoje) }, hoje)).toBe(true);
  });

  it("formata a data como a consulta espera", () => {
    expect(formatarDataBr(sp(2026, 9, 1))).toBe("01/09/2026");
    expect(formatarDataBr(sp(2026, 12, 25))).toBe("25/12/2026");
  });
});

describe("fatiarJanela", () => {
  const dia = (d: number, m = 9) => sp(2026, m, d);

  it("cobre a janela inteira sem furo e sem sobreposição", () => {
    const fatias = fatiarJanela(dia(1), fimDoDia(dia(10)), 3);
    expect(fatias[0].de).toBe(inicioDoDia(dia(1)));
    expect(fatias[fatias.length - 1].ate).toBe(fimDoDia(dia(10)));
    for (let i = 1; i < fatias.length; i++) {
      // a fatia seguinte começa no instante logo após o fim da anterior
      expect(inicioDoDia(fatias[i].de)).toBe(inicioDoDia(fatias[i - 1].ate + 1));
    }
  });

  it("um dia só vira uma fatia de um dia", () => {
    const fatias = fatiarJanela(dia(5), fimDoDia(dia(5)), 3);
    expect(fatias).toHaveLength(1);
    expect(inicioDoDia(fatias[0].de)).toBe(inicioDoDia(fatias[0].ate));
  });

  it("janela invertida não gera fatia (não vale bater na API à toa)", () => {
    expect(fatiarJanela(dia(10), dia(1))).toEqual([]);
  });
});

describe("blocosDoPeriodo", () => {
  const dia = (d: number) => sp(2026, 9, d); // setembro/2026

  it("cobre o período inteiro, sem furo e sem sobreposição", () => {
    const blocos = blocosDoPeriodo(dia(1), fimDoDia(dia(30)));
    expect(blocos[0].de).toBe(inicioDoDia(dia(1)));
    expect(blocos[blocos.length - 1].ate).toBe(fimDoDia(dia(30)));
    for (let i = 1; i < blocos.length; i++) {
      expect(inicioDoDia(blocos[i].de)).toBe(inicioDoDia(blocos[i - 1].ate + 1));
    }
  });

  it("nenhum bloco escapa das pontas do período (buscar fora infla o total)", () => {
    const de = dia(8);
    const ate = fimDoDia(dia(19));
    for (const b of blocosDoPeriodo(de, ate)) {
      expect(b.de).toBeGreaterThanOrEqual(inicioDoDia(de));
      expect(b.ate).toBeLessThanOrEqual(ate);
    }
  });

  /**
   * 🔒 TRAVA do alinhamento ao mês — é o que sustenta o cache do servidor.
   *
   * As bordas internas têm de cair nos mesmos instantes independentemente de onde o período começa;
   * alinhar ao `de` deslocaria tudo a cada escolha e **nenhum bloco seria reaproveitado**. O modo de
   * falhar é silencioso: a tela continuaria correta, só ficaria lenta e bateria na API sem precisar.
   */
  it("as bordas internas são as mesmas, comece o período onde começar", () => {
    const bordasDe = (inicio: number) =>
      blocosDoPeriodo(inicio, fimDoDia(dia(28)))
        .map((b) => b.ate)
        .slice(0, -1); // a última é a ponta do período, que é recortada

    const a = bordasDe(dia(1));
    const b = bordasDe(dia(8));
    // as bordas de `b` são um sufixo das de `a`
    expect(a).toEqual(expect.arrayContaining(b));
    expect(b.every((x) => a.includes(x))).toBe(true);
  });

  it("a primeira borda sai do 1º do MÊS, não do início do período", () => {
    // Começando em 08/09 com fatia de 5 dias, as bordas do mês caem em 05, 10, 15…
    const blocos = blocosDoPeriodo(dia(8), fimDoDia(dia(20)));
    expect(inicioDoMes(dia(8))).toBe(dia(1));
    expect(blocos[0].de).toBe(inicioDoDia(dia(8))); // recortado na ponta
    /* `diaSP` e não `new Date(...).getDate()`: o getter é LOCAL, e em UTC o fim do dia 10
       em SP já é dia 11 — a asserção passaria em BRT e falharia na VM. */
    expect(diaSP(blocos[0].ate)).toBe(diaSP(dia(DIAS_POR_FATIA * 2)));
  });

  it("um dia só vira um bloco; período invertido não gera nenhum", () => {
    expect(blocosDoPeriodo(dia(9), fimDoDia(dia(9)))).toHaveLength(1);
    expect(blocosDoPeriodo(dia(20), dia(2))).toEqual([]);
  });
});

describe("PRESETS_PERIODO", () => {
  const hoje = sp(2026, 9, 18, 15, 30); // 18/09/2026, 15:30 em SP

  it("todo atalho cai dentro da janela permitida", () => {
    for (const p of PRESETS_PERIODO) {
      expect(validarPeriodo(p.intervalo(hoje), hoje), `preset "${p.rotulo}"`).toBeNull();
    }
  });

  /**
   * 🔒 O caso que quebraria: "Últimos 7 dias" na PRIMEIRA semana do mês cairia no mês anterior. O
   * preset é grampeado no 1º dia — sem isso, o atalho entregaria um período que a própria tela
   * recusa em seguida, que é o pior dos dois mundos.
   */
  it("'Últimos 7 dias' é grampeado no 1º do mês", () => {
    const diaTres = sp(2026, 9, 3, 10, 0);
    for (const p of PRESETS_PERIODO) {
      expect(validarPeriodo(p.intervalo(diaTres), diaTres), `preset "${p.rotulo}"`).toBeNull();
    }
    const seteDias = PRESETS_PERIODO.find((p) => p.rotulo === "Últimos 7 dias")!;
    expect(seteDias.intervalo(diaTres).de).toBe(inicioDoMesCorrente(diaTres));
  });

  it("'Hoje' e 'Mês atual' fazem o que o nome diz", () => {
    const hojePreset = PRESETS_PERIODO.find((p) => p.rotulo === "Hoje")!;
    expect(hojePreset.intervalo(hoje).de).toBe(inicioDoDia(hoje));

    const mes = PRESETS_PERIODO.find((p) => p.rotulo === "Mês atual")!;
    expect(mes.intervalo(hoje).de).toBe(inicioDoMesCorrente(hoje));
    expect(mes.intervalo(hoje).ate).toBe(fimDoDia(hoje));
  });
});

describe("agregarLinhas + KPIs", () => {
  it("separa venda, devolução e bonificação nos baldes certos", () => {
    const ag = agregarLinhas([
      linha({ tipo: "Venda", valorLiquido: 100, qtdProduto: 10 }),
      linha({ tipo: "Devolucao", valorLiquido: 30, qtdProduto: 3, codPedido: 2 }),
      linha({ tipo: "Bonificacao", valorLiquido: 5, qtdProduto: 7, codPedido: 3 }),
    ]);
    const k = kpisDoAgregado(ag);

    expect(k.valorVendido).toBe(70); // 100 − 30 (líquido, decisão do negócio)
    expect(k.totalProdutos).toBe(10);
    expect(k.totalDevolvidos).toBe(3);
    expect(k.totalBonificados).toBe(7);
  });

  it("devolução e bonificação também saem em R$, não só em unidades", () => {
    const k = kpisDoAgregado(
      agregarLinhas([
        linha({ tipo: "Venda", valorLiquido: 1000, qtdProduto: 50 }),
        linha({ tipo: "Devolucao", valorLiquido: 80, qtdProduto: 4, codPedido: 2 }),
        linha({ tipo: "Bonificacao", valorLiquido: 30, qtdProduto: 3, codPedido: 3 }),
      ]),
    );
    expect(k.valorDevolvido).toBe(80);
    expect(k.valorBonificado).toBe(30);
    // a quantidade continua exposta — o painel a leva para o sublabel
    expect(k.totalDevolvidos).toBe(4);
    expect(k.totalBonificados).toBe(3);
  });

  /**
   * 🔒 TRAVA — `valorBruto` é a venda SEM abater devolução, e é ele que serve de base às proporções.
   *
   * Com o líquido no lugar dele a conta se contradiz: num dia em que a devolução supera a venda o
   * líquido é **negativo**, e "devolvido ÷ líquido" daria percentual negativo no cartão — medido em
   * produção (21/09/2026). Contra o bruto a leitura continua verdadeira em qualquer dia: quanto do
   * que saiu voltou.
   */
  it("`valorBruto` é a venda BRUTA — a proporção não fica negativa nem no dia ruim", () => {
    const k = kpisDoAgregado(
      agregarLinhas([
        linha({ tipo: "Venda", valorLiquido: 10 }),
        linha({ tipo: "Devolucao", valorLiquido: 123.75, codPedido: 2 }),
      ]),
    );
    expect(k.valorBruto).toBe(10); // bruto, não os −113,75 do líquido
    expect(k.valorVendido).toBeCloseTo(-113.75, 2);
    expect(k.valorDevolvido / k.valorBruto).toBeGreaterThan(0);
  });

  it("ticket médio é o líquido dividido por PEDIDOS distintos", () => {
    const ag = agregarLinhas([
      linha({ codPedido: 1, valorLiquido: 100 }),
      linha({ codPedido: 1, valorLiquido: 50 }), // mesma nota-pedido: não dobra o denominador
      linha({ codPedido: 2, valorLiquido: 150 }),
    ]);
    const k = kpisDoAgregado(ag);
    expect(k.pedidos).toBe(2);
    expect(k.ticketMedio).toBe(150); // 300 / 2
  });

  it("sem pedido o ticket é indefinido, não zero", () => {
    expect(kpisDoAgregado(agregadoVazio()).ticketMedio).toBeNull();
  });

  it("mix e positivação contam só quem VENDEU", () => {
    const ag = agregarLinhas([
      linha({ tipo: "Venda", codProduto: 1, codCliente: 10 }),
      linha({ tipo: "Devolucao", codProduto: 2, codCliente: 20 }), // não entra no mix nem positiva
    ]);
    const k = kpisDoAgregado(ag);
    expect(k.mix).toBe(1);
    expect(k.positivacao).toBe(1);
  });

  it("movimento não classificado conta linha mas não entra em KPI nenhum", () => {
    const ag = agregarLinhas([linha({ tipo: "Transferencia", valorLiquido: 999, qtdProduto: 9 })]);
    const k = kpisDoAgregado(ag);
    expect(k.linhas).toBe(1);
    expect(k.valorVendido).toBe(0);
    expect(k.totalProdutos).toBe(0);
  });
});

describe("fundirAgregados", () => {
  /**
   * 🔒 TRAVA — os distintos precisam ser UNIÃO DE IDS, não soma de contagens.
   *
   * É o modo de falhar mais perigoso deste módulo, porque o número sai **plausível**: o cliente que
   * compra todos os meses seria contado doze vezes na positivação, e o relatório afirmaria uma
   * carteira que não existe. Só um teste que funde o MESMO id em dois blocos pega isso — um teste
   * de "não quebrou" passaria de graça.
   */
  it("não infla mix e positivação ao fundir blocos que repetem o mesmo id", () => {
    const janeiro = agregarLinhas([linha({ codCliente: 10, codProduto: 1, codPedido: 1 })]);
    const fevereiro = agregarLinhas([linha({ codCliente: 10, codProduto: 1, codPedido: 2 })]);

    const k = kpisDoAgregado(fundirAgregados(janeiro, fevereiro));
    expect(k.positivacao).toBe(1); // o MESMO cliente, não dois
    expect(k.mix).toBe(1);
    expect(k.pedidos).toBe(2); // pedidos realmente diferentes
  });

  it("é associativa: fatias, blocos e regiões podem ser fundidos em qualquer ordem", () => {
    const a = agregarLinhas([linha({ codPedido: 1, codCliente: 1, valorLiquido: 10 })]);
    const b = agregarLinhas([linha({ codPedido: 2, codCliente: 2, valorLiquido: 20 })]);
    const c = agregarLinhas([linha({ codPedido: 3, codCliente: 1, valorLiquido: 30 })]);

    const esquerda = fundirAgregados(fundirAgregados(a, b), c);
    const direita = fundirAgregados(a, fundirAgregados(b, c));

    expect(kpisDoAgregado(esquerda)).toEqual(kpisDoAgregado(direita));
    expect(kpisDoAgregado(fundirTodos([a, b, c]))).toEqual(kpisDoAgregado(esquerda));
  });

  it("fundir com o vazio não muda nada (é o ponto de partida do acumulador)", () => {
    const a = agregarLinhas([linha({})]);
    expect(kpisDoAgregado(fundirAgregados(a, agregadoVazio()))).toEqual(kpisDoAgregado(a));
  });

  it("soma as dimensões da mesma chave em vez de duplicar a entrada", () => {
    const a = agregarLinhas([linha({ codProduto: 900, valorLiquido: 10, qtdProduto: 1 })]);
    const b = agregarLinhas([linha({ codProduto: 900, valorLiquido: 15, qtdProduto: 2 })]);
    const top = topDaDimensao(fundirAgregados(a, b).porProduto);

    expect(top).toHaveLength(1);
    expect(top[0].valor).toBe(25);
    expect(top[0].qtd).toBe(3);
  });
});

describe("topDaDimensao", () => {
  it("ordena por valor líquido, do maior para o menor", () => {
    const ag = agregarLinhas([
      linha({ codCliente: 1, razaoSocial: "A", valorLiquido: 10 }),
      linha({ codCliente: 2, razaoSocial: "B", valorLiquido: 30 }),
      linha({ codCliente: 3, razaoSocial: "C", valorLiquido: 20 }),
    ]);
    expect(topDaDimensao(ag.porCliente).map((t) => t.rotulo)).toEqual(["B", "C", "A"]);
  });

  it("desconta a devolução do ranking (coerente com o KPI)", () => {
    const ag = agregarLinhas([
      linha({ codCliente: 1, razaoSocial: "A", tipo: "Venda", valorLiquido: 100 }),
      linha({ codCliente: 1, razaoSocial: "A", tipo: "Devolucao", valorLiquido: 90 }),
      linha({ codCliente: 2, razaoSocial: "B", tipo: "Venda", valorLiquido: 50 }),
    ]);
    expect(topDaDimensao(ag.porCliente).map((t) => t.rotulo)).toEqual(["B", "A"]);
  });

  it("empate desempata pelo rótulo — a ordem não pode dançar entre execuções", () => {
    const ag = agregarLinhas([
      linha({ codCliente: 1, razaoSocial: "ZETA", valorLiquido: 10 }),
      linha({ codCliente: 2, razaoSocial: "ALFA", valorLiquido: 10 }),
    ]);
    expect(topDaDimensao(ag.porCliente).map((t) => t.rotulo)).toEqual(["ALFA", "ZETA"]);
  });

  it("corta em 5", () => {
    const ag = agregarLinhas(
      Array.from({ length: 12 }, (_, i) =>
        linha({ codProduto: i, descricaoProduto: `P${i}`, valorLiquido: i }),
      ),
    );
    expect(topDaDimensao(ag.porProduto)).toHaveLength(5);
  });
});

describe("montarRelatorio", () => {
  it("entrega tops cortados e a lista COMPLETA de fabricantes escolhidos", () => {
    const ag = agregarLinhas(
      Array.from({ length: 8 }, (_, i) =>
        linha({
          codFabricante: i,
          nomeFabricante: `FAB${i}`,
          codProduto: i,
          descricaoProduto: `P${i}`,
          valorLiquido: 10 + i,
        }),
      ),
    );
    const r = montarRelatorio(ag);

    expect(r.topProdutos).toHaveLength(5);
    // o operador escolheu os fabricantes: cortar em 5 esconderia parte do total que ele pediu
    expect(r.porFabricante).toHaveLength(8);
  });

  /**
   * A série era MENSAL e virou DIÁRIA (set/2026): com o período limitado ao mês corrente, a mensal
   * teria sempre um ponto e o gráfico nunca renderizaria.
   */
  it("a série diária sai em ordem cronológica, com rótulo legível", () => {
    const ag = agregarLinhas([
      linha({ datEmissao: "2026-09-10" }),
      linha({ datEmissao: "2026-09-02" }),
      linha({ datEmissao: "2026-09-21" }),
    ]);
    const serie = montarRelatorio(ag).serieDiaria;
    expect(serie.map((s) => s.dia)).toEqual(["2026-09-02", "2026-09-10", "2026-09-21"]);
    expect(serie.map((s) => s.rotulo)).toEqual(["02/09", "10/09", "21/09"]);
  });

  it("a ordenação é por TEXTO e ainda assim cronológica (YYYY-MM-DD ordena sozinho)", () => {
    // o dia 9 antes do 10 é justamente o que uma ordenação ingênua de "9/9" erraria
    const ag = agregarLinhas([linha({ datEmissao: "2026-09-10" }), linha({ datEmissao: "2026-09-09" })]);
    expect(montarRelatorio(ag).serieDiaria.map((s) => s.rotulo)).toEqual(["09/09", "10/09"]);
  });

  it("rotuloDia devolve o valor cru quando não reconhece (não inventa data)", () => {
    expect(rotuloDia("2026-9-1")).toBe("2026-9-1");
    expect(rotuloDia("")).toBe("");
  });
});

describe("período sem movimento", () => {
  const dia = (d: number) => sp(2026, 9, d); // setembro/2026

  it("sem lançamento nenhum, `semMovimento` é verdadeiro e a série fica vazia", () => {
    const r = montarRelatorio(agregadoVazio());
    expect(semMovimento(r)).toBe(true);
    expect(r.serieDiaria).toEqual([]);
    expect(r.kpis.ticketMedio).toBeNull();
  });

  /**
   * 🔒 TRAVA — "sem movimento" lê `linhas`, **nunca o valor**.
   *
   * Um dia com uma venda pequena e uma devolução maior fecha em valor NEGATIVO, e isso é movimento.
   * Medido em produção (21/09/2026): 2 lançamentos, líquido de −R$ 113,75. Se o predicado olhasse o
   * valor, esse dia seria anunciado como "sem movimento" e a devolução sumiria da tela — o operador
   * concluiria que não houve nada, quando houve justamente o que ele precisa ver.
   */
  it("dia com líquido NEGATIVO é movimento, não vazio", () => {
    const r = montarRelatorio(
      agregarLinhas([
        linha({ tipo: "Venda", valorLiquido: 10, datEmissao: "2026-09-21" }),
        linha({ tipo: "Devolucao", valorLiquido: 123.75, datEmissao: "2026-09-21", codPedido: 2 }),
      ]),
    );
    expect(r.kpis.valorVendido).toBeCloseTo(-113.75, 2);
    expect(semMovimento(r)).toBe(false);
  });
});

describe("coberturaDaSerie", () => {
  const dia = (d: number) => sp(2026, 9, d);
  const serie = (...dias: number[]) =>
    dias.map((d) => ({ dia: `2026-09-${String(d).padStart(2, "0")}` }));

  it("diaSP fala a MESMA língua da chave de porDia", () => {
    expect(diaSP(dia(8))).toBe("2026-09-08");
    expect(diaSP(fimDoDia(dia(21)))).toBe("2026-09-21");
  });

  it("cobrindo o período inteiro, não é parcial", () => {
    const c = coberturaDaSerie(serie(8, 9, 10), { de: dia(8), ate: fimDoDia(dia(10)) });
    expect(c).toEqual({ primeiro: "2026-09-08", ultimo: "2026-09-10", parcial: false });
  });

  /**
   * O caso que motivou tudo: o operador pede até hoje, hoje ainda não faturou, e o gráfico termina
   * antes do fim escolhido. A série está CERTA — dia sem lançamento não entra —, mas a tela precisa
   * dizer até onde foi, senão a falta vira suspeita de erro.
   */
  it("fim sem movimento é parcial (o caso do dia corrente sem faturamento)", () => {
    const c = coberturaDaSerie(serie(14, 15, 16, 17, 18), { de: dia(14), ate: fimDoDia(dia(21)) });
    expect(c.ultimo).toBe("2026-09-18");
    expect(c.parcial).toBe(true);
  });

  it("começo sem movimento também é parcial (período aberto num fim de semana)", () => {
    const c = coberturaDaSerie(serie(14, 15), { de: dia(12), ate: fimDoDia(dia(15)) });
    expect(c.primeiro).toBe("2026-09-14");
    expect(c.parcial).toBe(true);
  });

  it("série vazia é parcial, com as pontas nulas", () => {
    expect(coberturaDaSerie([], { de: dia(20), ate: fimDoDia(dia(20)) })).toEqual({
      primeiro: null,
      ultimo: null,
      parcial: true,
    });
  });

  /**
   * 🔒 A série NUNCA inventa dia. É o que sustenta o pedido "traga só as datas com movimentação":
   * se alguém um dia preencher os buracos com zero, o gráfico passa a desenhar barras vazias em
   * sábado e domingo — e a cobertura deixaria de ser parcial, apagando o aviso junto.
   */
  it("só entram na série os dias que tiveram lançamento", () => {
    const r = montarRelatorio(
      agregarLinhas([
        linha({ datEmissao: "2026-09-11" }),
        linha({ datEmissao: "2026-09-14" }), // 12 e 13 (fim de semana) não existem
      ]),
    );
    expect(r.serieDiaria.map((s) => s.dia)).toEqual(["2026-09-11", "2026-09-14"]);
    expect(coberturaDaSerie(r.serieDiaria, { de: dia(11), ate: fimDoDia(dia(14)) }).parcial).toBe(
      false,
    );
  });
});

describe("região", () => {
  it("Unificado é a fusão de SC e RS, não um estabelecimento próprio", () => {
    expect(estabelecimentosDa("SC")).toEqual(["SC"]);
    expect(estabelecimentosDa("RS")).toEqual(["RS"]);
    expect(estabelecimentosDa("UNIFICADO")).toEqual(["SC", "RS"]);
  });
});

describe("COLUNAS_EXPORT", () => {
  it("toda coluna aponta para um campo que existe na linha", () => {
    const modelo = linha({});
    for (const c of COLUNAS_EXPORT) {
      expect(Object.prototype.hasOwnProperty.call(modelo, c.campo)).toBe(true);
    }
  });

  it("não repete campo nem rótulo", () => {
    expect(new Set(COLUNAS_EXPORT.map((c) => c.campo)).size).toBe(COLUNAS_EXPORT.length);
    expect(new Set(COLUNAS_EXPORT.map((c) => c.rotulo)).size).toBe(COLUNAS_EXPORT.length);
  });
});

/**
 * Período LIVRE (nov/2026): admin escolhe qualquer período, para análise retroativa. Só o teto do
 * mês corrente cai — futuro e período invertido seguem recusados.
 */
describe("período livre (admin)", () => {
  const hoje = sp(2026, 11, 3, 10, 0); // 03/11/2026 em SP
  const umAnoAtras = sp(2025, 11, 1);

  it("só admin tem período livre", () => {
    expect(periodoLivrePara({ role: "admin" })).toBe(true);
    expect(periodoLivrePara({ role: "user" })).toBe(false);
    expect(periodoLivrePara(null)).toBe(false);
  });

  it("libera o passado, mas não o futuro nem o período invertido", () => {
    const passado = { de: umAnoAtras, ate: hoje };
    expect(validarPeriodo(passado, hoje)?.campo).toBe("de");
    expect(validarPeriodo(passado, hoje, { livre: true })).toBeNull();
    expect(periodoPronto(passado, hoje, { livre: true })).toBe(true);

    expect(validarPeriodo({ de: umAnoAtras, ate: fimDoDia(hoje) + 1 }, hoje, { livre: true })?.campo).toBe("ate");
    expect(validarPeriodo({ de: hoje, ate: umAnoAtras }, hoje, { livre: true })?.campo).toBe("ate");
  });

  it("atalhos do admin: 7 dias sem grampo e o mês anterior fechado", () => {
    const diaTres = sp(2026, 11, 3, 10, 0);
    for (const p of PRESETS_PERIODO_LIVRE) {
      expect(validarPeriodo(p.intervalo(diaTres), diaTres, { livre: true }), `preset "${p.rotulo}"`).toBeNull();
    }
    const seteDias = PRESETS_PERIODO_LIVRE.find((p) => p.rotulo === "Últimos 7 dias")!;
    expect(seteDias.intervalo(diaTres).de).toBe(inicioDoDia(sp(2026, 10, 28)));

    const anterior = PRESETS_PERIODO_LIVRE.find((p) => p.rotulo === "Mês anterior")!;
    expect(anterior.intervalo(diaTres)).toEqual({ de: sp(2026, 10, 1), ate: fimDoDia(sp(2026, 10, 31)) });
  });

  /**
   * 🔒 O período deixou o schema (que não enxerga a sessão) e passou a ser checado em cada
   * procedure. O modo de falhar é CALADO: uma procedure nova que receba `selecaoSchema` sem chamar
   * `exigirPeriodo` aceitaria qualquer período de qualquer usuário — e funcionaria normalmente.
   */
  it("toda procedure que recebe a seleção checa o período", () => {
    const fonte = readFileSync("server/routers/relatorios.ts", "utf8");
    const blocos = fonte.split(/\n  (?=\w+: protectedProcedure)/).filter((b) => b.includes("selecaoSchema"));
    const procedures = blocos.filter((b) => /^\w+: protectedProcedure/.test(b));
    expect(procedures.length).toBeGreaterThanOrEqual(3);
    for (const b of procedures) {
      expect(b, b.slice(0, 40)).toContain("exigirPeriodo(input, ctx.user)");
    }
  });
});
