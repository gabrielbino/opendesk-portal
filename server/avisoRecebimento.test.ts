/**
 * Aviso de recebimento de pedidos por layout (Pedidos por Layout) — shared/avisoRecebimento.ts e
 * server/avisoRecebimentoPedidos.ts. Horários de SP montados em UTC (SP = UTC−3): a suíte passa em
 * qualquer fuso.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  avaliarLoteRecebimento,
  chegadasDoLayout,
  LOTE_VAZIO,
  msgRecebimento,
  silencioMinimoMin,
} from "@shared/avisoRecebimento";
import { avisaNoDia } from "@shared/agenda";

const sp = (mes: number, dia: number, hora: number, minuto: number) => new Date(Date.UTC(2026, mes - 1, dia, hora + 3, minuto));

describe("lote de recebimento fechado por silêncio", () => {
  it("soma as leituras com pedido novo e só fecha depois do silêncio", () => {
    let lote = LOTE_VAZIO;
    // Envio grande: o ERP importa por 10 minutos, uma leitura por minuto.
    for (let m = 0; m <= 10; m++) {
      const r = avaliarLoteRecebimento(lote, { chegaram: 50, agora: sp(11, 5, 10, 2 + m), silencioMin: 3 });
      expect(r.fechado).toBeUndefined();
      lote = r.lote;
    }
    expect(lote.qtd).toBe(550);
    expect(avaliarLoteRecebimento(lote, { chegaram: 0, agora: sp(11, 5, 10, 14), silencioMin: 3 }).fechado).toBeUndefined();
    const r = avaliarLoteRecebimento(lote, { chegaram: 0, agora: sp(11, 5, 10, 15), silencioMin: 3 });
    expect(r.fechado).toEqual({ qtd: 550, inicioEm: sp(11, 5, 10, 2), fimEm: sp(11, 5, 10, 12) });
    expect(r.lote).toEqual(LOTE_VAZIO);
  });

  it("sem lote aberto e sem pedido novo não faz nada", () => {
    expect(avaliarLoteRecebimento(LOTE_VAZIO, { chegaram: 0, agora: sp(11, 5, 10, 0), silencioMin: 3 })).toEqual({ lote: LOTE_VAZIO });
  });

  it("o silêncio mínimo é de duas leituras", () => {
    expect(silencioMinimoMin(60)).toBe(2);
    expect(silencioMinimoMin()).toBe(2);
    expect(silencioMinimoMin(300)).toBe(10);
  });
});

describe("chegadas a partir do total do dia", () => {
  it("1ª leitura só estabelece a base: o que já estava no ERP não é pedido recebido agora", () => {
    expect(chegadasDoLayout({ dia: null, qtd: 0 }, { dia: "2026-11-05", qtd: 800 })).toBe(0);
  });

  it("no mesmo dia, chega a diferença; total que caiu não é chegada", () => {
    expect(chegadasDoLayout({ dia: "2026-11-05", qtd: 60 }, { dia: "2026-11-05", qtd: 74 })).toBe(14);
    expect(chegadasDoLayout({ dia: "2026-11-05", qtd: 74 }, { dia: "2026-11-05", qtd: 70 })).toBe(0);
  });

  it("na virada do dia o total do ERP zera: a base do dia novo é zero", () => {
    expect(chegadasDoLayout({ dia: "2026-11-04", qtd: 900 }, { dia: "2026-11-05", qtd: 12 })).toBe(12);
  });
});

describe("mensagem do recebimento", () => {
  it("total e intervalo no horário de SP", () => {
    expect(msgRecebimento("CFV", { qtd: 523, inicioEm: sp(11, 5, 10, 2), fimEm: sp(11, 5, 10, 12) })).toBe(
      "📥 *CFV* — recebemos 523 pedidos entre 10:02 e 10:12 de 05/11/26.",
    );
    expect(msgRecebimento("CFV", { qtd: 1523, inicioEm: sp(11, 5, 10, 2), fimEm: sp(11, 5, 10, 12) })).toMatch(/1\.523 pedidos/);
  });

  it("um pedido só, e lote que atravessa a meia-noite leva as datas", () => {
    expect(msgRecebimento("X", { qtd: 1, inicioEm: sp(11, 5, 9, 0), fimEm: sp(11, 5, 9, 0) })).toBe("📥 *X* — recebemos 1 pedido às 09:00 de 05/11/26.");
    expect(msgRecebimento("X", { qtd: 40, inicioEm: sp(11, 5, 23, 58), fimEm: sp(11, 6, 0, 6) })).toBe(
      "📥 *X* — recebemos 40 pedidos entre 05/11/26 23:58 e 06/11/26 00:06.",
    );
  });
});

describe("dados da imagem do aviso (formato story)", () => {
  const linha = (qtdTotal: number, qtdPedidos: number, qtdCortados: number, valorPedido: number, valorCortados: number) => ({
    qtdTotal,
    qtdPedidos,
    qtdCortados,
    valorPedido,
    valorCortados,
  });
  const fechado = { qtd: 14, inicioEm: sp(11, 5, 10, 54), fimEm: sp(11, 5, 11, 6) };

  const valores = (qtdPedidos: number, valorPedido: number, valorCortados: number) => ({ qtdPedidos, valorPedido, valorCortados });

  it("topo = este envio; blocos = acumulado do dia por estado + total; ticket sobre os ACEITOS", async () => {
    const { montarImagemRecebimento } = await import("@shared/avisoRecebimento");
    const p = montarImagemRecebimento({
      layout: "CFV",
      fechado,
      estados: [
        { uf: "SC", linha: linha(11, 11, 1, 6802.36, 31.12), envio: 9, envioValores: valores(9, 4200, 20) },
        { uf: "RS", linha: linha(10, 10, 1, 8524.18, 34.25), envio: 5, envioValores: valores(5, 1000.5, 0) },
      ],
      total: linha(21, 21, 2, 15326.54, 65.37),
      geradoEm: sp(11, 5, 11, 9),
    });
    expect(p.caption).toBe("📥 *CFV* — recebemos 14 pedidos entre 10:54 e 11:06 de 05/11/26.");
    expect([p.envioQtd, p.envioRotulo, p.intervalo]).toEqual(["14", "pedidos recebidos neste envio", "entre 10:54 e 11:06"]);
    // 🔒 O "+N neste envio" NÃO vai nos blocos do dia: colado no R$ do dia, fazia o valor do dia
    // parecer o do envio (nov/2026). O envio tem quadro próprio.
    expect(p.blocos.map((b) => [b.rotulo, b.pedidosDia, b.envio])).toEqual([
      ["SC", "11 pedidos", null],
      ["RS", "10 pedidos", null],
      ["Total do dia", "21 pedidos", null],
    ]);
    expect(p.blocos[0].ticket).toBe("ticket R$ 618,40");
    // Sem o espaço inseparável do Intl: nem toda fonte do servidor o desenha.
    expect(p.blocos[2].valorAceito).toBe("R$ 15.326,54");
    expect(p.alerta).toBeNull();
    // O quadro do envio: soma dos estados, ticket sobre os aceitos DO ENVIO, divisão por estado.
    expect(p.envioBloco).not.toBeNull();
    expect([p.envioBloco!.rotulo, p.envioBloco!.pedidosDia, p.envioBloco!.valorAceito, p.envioBloco!.ticket]).toEqual([
      "Este envio",
      "14 pedidos",
      "R$ 5.200,50",
      "ticket R$ 371,46",
    ]);
    expect(p.envioBloco!.estados).toEqual([
      { uf: "SC", qtd: "9", valor: "R$ 4.200,00" },
      { uf: "RS", qtd: "5", valor: "R$ 1.000,50" },
    ]);
  });

  it("🔒 base de valor desconhecida: sem quadro do envio e com o +N nos blocos (nunca o dia inteiro como envio)", async () => {
    const { montarImagemRecebimento } = await import("@shared/avisoRecebimento");
    const p = montarImagemRecebimento({
      layout: "CFV",
      fechado,
      estados: [
        { uf: "SC", linha: linha(11, 11, 1, 6802.36, 31.12), envio: 9, envioValores: null },
        { uf: "RS", linha: linha(10, 10, 1, 8524.18, 34.25), envio: 5, envioValores: null },
      ],
      total: linha(21, 21, 2, 15326.54, 65.37),
      geradoEm: sp(11, 5, 11, 9),
    });
    expect(p.envioBloco).toBeNull();
    expect(p.blocos.map((b) => b.envio)).toEqual(["+9 neste envio", "+5 neste envio", null]);
  });

  it("corte do dia no limite da tela liga a faixa de alerta; estado sem pedido no dia não ganha bloco", async () => {
    const { montarImagemRecebimento } = await import("@shared/avisoRecebimento");
    const p = montarImagemRecebimento({
      layout: "SESI40",
      fechado,
      estados: [
        { uf: "SC", linha: linha(97, 36, 81, 4130.46, 11013.52), envio: 14, envioValores: valores(5, 400, 900) },
        { uf: "RS", linha: null, envio: 0, envioValores: valores(0, 0, 0) },
      ],
      total: linha(97, 36, 81, 4130.46, 11013.52),
      geradoEm: sp(11, 5, 11, 9),
    });
    expect(p.corteTexto).toBe("72,7%");
    expect(p.alerta).toBe("Corte alto no dia: 72,7% do valor");
    expect(p.blocos.map((b) => b.rotulo)).toEqual(["SC", "Total do dia"]);
    expect(p.blocos[0].corteAlto).toBe(true);
    // Estado sem chegada no envio não ganha cartão no quadro do envio.
    expect(p.envioBloco!.estados.map((e) => e.uf)).toEqual(["SC"]);
  });

  describe("valor deste envio = diferença do valor do dia (aproximação aceita pelo negócio)", () => {
    const hoje = "2026-11-25" as const;
    const zero = { qtdPedidos: 0, valorPedido: 0, valorCortados: 0 };
    const visto = { SC: valores(100, 10000, 2000), RS: valores(20, 1500, 300) };
    const gravada = { SC: valores(90, 9000, 1800), RS: valores(18, 1400, 250) };

    it("lote que abre agora parte do visto na leitura ANTERIOR; lote aberto mantém a base gravada", async () => {
      const { baseDoLote } = await import("@shared/avisoRecebimento");
      expect(baseDoLote({ loteAbertoAntes: false, loteAbertoAgora: true, vistoDia: hoje, vistoValores: visto, loteBase: null }, hoje)).toEqual(visto);
      expect(baseDoLote({ loteAbertoAntes: true, loteAbertoAgora: true, vistoDia: hoje, vistoValores: visto, loteBase: gravada }, hoje)).toEqual(gravada);
    });

    it("virada de dia zera a base (o ERP recomeça); sem lote a base é zero", async () => {
      const { baseDoLote } = await import("@shared/avisoRecebimento");
      expect(baseDoLote({ loteAbertoAntes: false, loteAbertoAgora: true, vistoDia: "2026-11-24", vistoValores: visto, loteBase: null }, hoje)).toEqual({ SC: zero, RS: zero });
      expect(baseDoLote({ loteAbertoAntes: true, loteAbertoAgora: true, vistoDia: "2026-11-24", vistoValores: visto, loteBase: gravada }, hoje)).toEqual({ SC: zero, RS: zero });
      expect(baseDoLote({ loteAbertoAntes: false, loteAbertoAgora: false, vistoDia: hoje, vistoValores: visto, loteBase: null }, hoje)).toEqual({ SC: zero, RS: zero });
    });

    it("🔒 base desconhecida (linha de antes do deploy) é null, NUNCA zero", async () => {
      const { baseDoLote } = await import("@shared/avisoRecebimento");
      expect(baseDoLote({ loteAbertoAntes: false, loteAbertoAgora: true, vistoDia: hoje, vistoValores: null, loteBase: null }, hoje)).toBeNull();
      expect(baseDoLote({ loteAbertoAntes: true, loteAbertoAgora: true, vistoDia: hoje, vistoValores: visto, loteBase: null }, hoje)).toBeNull();
    });

    it("diferença do atual menos a base; valor que DESCEU vira zero", async () => {
      const { valoresDoEnvio } = await import("@shared/avisoRecebimento");
      expect(valoresDoEnvio(valores(100, 10000, 2000), valores(145, 14000.5, 2500))).toEqual(valores(45, 4000.5, 500));
      expect(valoresDoEnvio(valores(100, 10000, 2000), valores(100, 9500, 2600))).toEqual(valores(0, 0, 600));
    });
  });

  it("a faixa de alerta usa o MESMO limite do card Atenção da tela", () => {
    const tela = readFileSync("client/src/pages/IndicadoresPedidosLayout.tsx", "utf8");
    expect(tela).toMatch(/import \{ CORTE_ALTO, taxaCorte \} from "@shared\/pedidosLayout"/);
    expect(tela).not.toMatch(/const CORTE_ALTO =/);
  });
});

describe("resumo do dia (modelo B)", () => {
  const cfg = { ativo: true, hora: 20, dias: [1, 2, 3, 4, 5], ultimoDia: null as string | null };

  it("sai a partir da hora marcada, num dia marcado, uma vez só por dia", async () => {
    const { diaDoResumo } = await import("@shared/avisoRecebimento");
    // 05/11/2026 é quinta-feira.
    expect(diaDoResumo(cfg, sp(11, 5, 19, 59))).toBeNull();
    expect(diaDoResumo(cfg, sp(11, 5, 20, 0))).toBe("2026-11-05");
    expect(diaDoResumo(cfg, sp(11, 5, 21, 30))).toBe("2026-11-05"); // job atrasado: sai na leitura seguinte
    expect(diaDoResumo({ ...cfg, ultimoDia: "2026-11-05" }, sp(11, 5, 20, 1))).toBeNull();
    expect(diaDoResumo(cfg, sp(11, 7, 20, 0))).toBeNull(); // sábado
    expect(diaDoResumo({ ...cfg, ativo: false }, sp(11, 5, 20, 0))).toBeNull();
  });

  it("uma linha por layout, do maior para o menor; sem pedido no fim; selos só de quem teve pedido", async () => {
    const { montarResumoDoDia } = await import("@shared/avisoRecebimento");
    const l = (qtd: number, valor: number, cortado: number) => ({ qtdTotal: qtd, qtdPedidos: qtd, qtdCortados: 0, valorPedido: valor, valorCortados: cortado });
    const p = montarResumoDoDia({
      nome: "Redes",
      layouts: [
        { layout: "CFV", sc: l(27, 1, 0), rs: l(24, 1, 0), total: l(51, 35629.8, 727) },
        { layout: "VAZIO", sc: null, rs: null, total: null },
        { layout: "SESI40", sc: l(287, 1, 0), rs: null, total: l(287, 4560.1, 18484) },
      ],
      geradoEm: sp(11, 5, 20, 0),
    });
    expect(p.linhas.map((x) => [x.layout, x.pedidos, x.selos.map((s) => s.texto).join(" ")])).toEqual([
      ["SESI40", "287 pedidos", "SC 287"],
      ["CFV", "51 pedidos", "SC 27 RS 24"],
      ["VAZIO", "sem pedidos hoje", ""],
    ]);
    expect(p.linhas[0].corteAlto).toBe(true);
    expect(p.totalQtd).toBe("338");
    expect(p.rotulo).toBe("pedidos no dia · 3 layouts");
    expect(p.caption).toMatch(/^📊 \*Redes\* — resumo do dia 05\/11\/26: 338 pedidos em 3 layouts/);
  });

  it("acima do limite de linhas, o excedente vira uma linha somada", async () => {
    const { montarResumoDoDia, RESUMO_MAX_LINHAS } = await import("@shared/avisoRecebimento");
    const layouts = Array.from({ length: 11 }, (_, i) => ({
      layout: `L${i}`,
      sc: null,
      rs: null,
      total: { qtdTotal: 100 - i, qtdPedidos: 100 - i, qtdCortados: 0, valorPedido: 10, valorCortados: 0 },
    }));
    const p = montarResumoDoDia({ nome: "X", layouts, geradoEm: sp(11, 5, 20, 0) });
    expect(p.linhas).toHaveLength(RESUMO_MAX_LINHAS);
    expect(p.linhas.at(-1)!.layout).toBe(`Outros ${11 - (RESUMO_MAX_LINHAS - 1)} layouts`);
    // A linha somada carrega exatamente o que ficou de fora: o total do topo continua o de todos.
    const somaVisivel = p.linhas.reduce((t, x) => t + Number(x.pedidos.replace(/\D/g, "")), 0);
    expect(somaVisivel).toBe(Number(p.totalQtd.replace(/\D/g, "")));
  });

  it("os quadros de SC e RS somam o total do dia, contando todos os layouts (inclusive os de 'Outros')", async () => {
    const { montarResumoDoDia } = await import("@shared/avisoRecebimento");
    const l = (q: number) => ({ qtdTotal: q, qtdPedidos: q, qtdCortados: 0, valorPedido: q * 10, valorCortados: 0 });
    const layouts = Array.from({ length: 9 }, (_, i) => ({ layout: `L${i}`, sc: l(i + 1), rs: i % 2 ? l(2) : null, total: l(i + 1 + (i % 2 ? 2 : 0)) }));
    const p = montarResumoDoDia({ nome: "X", layouts, geradoEm: sp(11, 5, 20, 0) });
    const n = (t: string) => Number(t.replace(/\D/g, ""));
    expect(p.estados.map((e) => e.uf)).toEqual(["SC", "RS"]);
    expect(n(p.estados[0].pedidos) + n(p.estados[1].pedidos)).toBe(n(p.total.pedidos));
  });

  /**
   * 🔒 O job roda a cada minuto e duas leituras podem se sobrepor. O dia do resumo é gravado com
   * UPDATE condicional ANTES de enfileirar, e só quem gravou manda — sem isso o resumo sai duplicado.
   */
  it("grava o dia do resumo antes de enfileirar e só envia quem gravou", () => {
    const fonte = readFileSync("server/avisoRecebimentoPedidos.ts", "utf8");
    const bloco = fonte.slice(fonte.indexOf("export async function enviarResumoDoDia"), fonte.indexOf("function linhasAfetadas"));
    const grava = bloco.indexOf("set({ ultimoDia: dia })");
    const envia = bloco.indexOf('"resumo_layouts"');
    expect(grava).toBeGreaterThan(-1);
    expect(envia).toBeGreaterThan(grava);
    expect(bloco).toMatch(/if \(!linhasAfetadas\(marcado\)\) return false;/);
  });

  /**
   * 🔒 O resumo é do PAINEL: todos os layouts com pedido no dia, marcados ou não em algum aviso
   * (decisão do negócio). Ler os layouts dos avisos aqui faria o resumo mostrar só o Alfa.
   */
  it("o resumo lê todos os layouts do dia, não os dos avisos", () => {
    const fonte = readFileSync("server/avisoRecebimentoPedidos.ts", "utf8");
    const bloco = fonte.slice(fonte.indexOf("async function montarResumoAgora"), fonte.indexOf("export async function enviarResumoDoDia"));
    expect(bloco).toMatch(/dados\.regioes\.UNIFICADO\.linhas/);
    expect(bloco).not.toMatch(/listarAvisos|\.layouts \?\?/);
  });
});

describe("leitura do job (travas do fonte)", () => {
  const fonte = readFileSync("server/avisoRecebimentoPedidos.ts", "utf8");

  /**
   * 🔒 Pedido com corte PARCIAL está na lista de aceitos E na de cortados. Contar aceitos + cortados
   * dobraria esse pedido — medido no SESI40 em 05/11/2026: total 66 × aceitos+cortados 83. O total é
   * a coluna "Pedidos" da tela (a 1018).
   */
  it("conta o total do dia (qtdTotal), nunca aceitos + cortados", () => {
    /* `\r?\n`: no checkout do Windows (CRLF) cada linha terminaria em `\r` e o `$` abaixo nunca casaria. */
    const linha = fonte.split(/\r?\n/).find((l) => l.startsWith("const totalDoLayout"))!;
    expect(linha).toMatch(/=> l\.qtdTotal;$/);
  });

  /**
   * 🔒 Layout que deixa de ser coberto tem o estado APAGADO. Senão, ao voltar dias depois, a base
   * seria de um dia velho, a conta partiria do zero e o 1º aviso mandaria o dia inteiro de uma vez.
   */
  it("apaga o estado dos layouts que nenhum aviso ativo cobre", () => {
    expect(fonte).toMatch(/notInArray\(indicadoresPedidoAvisoLote\.layout, cobertos\)/);
  });

  /**
   * 🔒 O envio de teste vai para as MESMAS pessoas do aviso real (às vezes o cliente), com números
   * reais do dia. Sem a marca de teste na legenda e no topo, ele seria lido como um recebimento.
   */
  it("o envio de teste se identifica como teste", () => {
    const testar = fonte.slice(fonte.indexOf("export async function testarAviso"), fonte.indexOf("// ─── Leitura (job)"));
    expect(testar).toMatch(/payload\.caption = `🧪 TESTE/);
    expect(testar).toMatch(/payload\.envioRotulo = "pedidos hoje \(teste\)"/);
  });

  /** 🔒 Um layout tem um lote: em dois avisos, o silêncio que o fecha seria ambíguo. */
  it("o cadastro recusa layout que já está em outro aviso", () => {
    const salvar = fonte.slice(fonte.indexOf("export async function salvarAviso"), fonte.indexOf("export async function excluirAviso"));
    expect(salvar).toMatch(/outros\.find\(\(a\) => \(a\.layouts \?\? \[\]\)\.includes\(layout\)\)/);
    expect(salvar).toMatch(/silencioMinimoMin\(\)/);
  });
});

describe("dias da semana do aviso", () => {
  // 09/11/2026 é segunda; 08/11 domingo; 14/11 sábado.
  it("só avisa nos dias marcados, no dia de SP", () => {
    expect(avisaNoDia([1, 2, 3, 4, 5], sp(11, 9, 10, 0))).toBe(true);
    expect(avisaNoDia([1, 2, 3, 4, 5], sp(11, 8, 10, 0))).toBe(false);
    expect(avisaNoDia([1, 2, 3, 4, 5], sp(11, 14, 10, 0))).toBe(false);
    expect(avisaNoDia([0, 6], sp(11, 14, 10, 0))).toBe(true);
  });

  it("usa o dia de SP, não o de UTC: domingo 22h em SP já é segunda em UTC", () => {
    expect(avisaNoDia([0], sp(11, 8, 22, 0))).toBe(true);
    expect(avisaNoDia([1], sp(11, 8, 22, 0))).toBe(false);
  });

  /** 🔒 Avisos criados antes da coluna têm `dias` NULL: continuam avisando todo dia. */
  it("NULL ou vazio = todos os dias", () => {
    expect(avisaNoDia(null, sp(11, 8, 10, 0))).toBe(true);
    expect(avisaNoDia([], sp(11, 14, 10, 0))).toBe(true);
  });

  /**
   * 🔒 Dia desmarcado fecha o lote e o ZERA sem mandar. Se o zerar ficasse dentro do envio, o lote de
   * sábado sobreviveria e sairia somado ao 1º lote de segunda.
   */
  it("o job descarta o lote fechado em dia desmarcado", () => {
    const fonte = readFileSync("server/avisoRecebimentoPedidos.ts", "utf8");
    expect(fonte).toMatch(/if \(fechado && avisaNoDia\(aviso\.dias, agora\)\) \{/);
    expect(fonte).toMatch(/if \(fechado\) \{\s*loteSC = 0;\s*loteRS = 0;/);
  });
});
