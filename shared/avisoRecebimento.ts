/**
 * AVISO DE RECEBIMENTO de pedidos por layout (Indicadores → Pedidos por Layout, nov/2026): uma
 * mensagem de WhatsApp confirmando que os pedidos de um layout chegaram ao ERP — só nos layouts
 * escolhidos na tela de avisos.
 *
 * ⚠️ O problema que define a regra: nada no ERP diz que um pedido é o ÚLTIMO de um envio. Há layouts
 * que despejam 500+ pedidos e o ERP leva ~10 minutos para importar todos; uma mensagem por pedido
 * bloquearia o número do WhatsApp, e uma mensagem no 1º pedido diria "recebemos 3". Por isso a
 * confirmação é por LOTE, fechado por SILÊNCIO: o job lê, a cada minuto, o total de pedidos do dia de
 * cada layout (a mesma consulta da tela); o que subiu desde a leitura anterior soma no lote, e quando o
 * total fica X minutos parado o lote fecha e sai UMA mensagem com o total e o intervalo.
 *
 * O relógio é o da LEITURA (a hora do job), não a hora gravada no pedido.
 *
 * Regras puras (sem banco), testadas em server/avisoRecebimento.test.ts.
 */
import { diaSP, formatarDataBrCurta, partesSP, type DiaIso } from "./datas";
import { CORTE_ALTO, taxaCorte } from "./pedidosLayout";

/** Silêncio padrão para fechar o lote. */
export const SILENCIO_RECEBIMENTO_PADRAO_MIN = 3;

/** De quanto em quanto tempo o job lê os layouts (a linha do cron é `* * * * *`). */
export const INTERVALO_LEITURA_SEG = 60;

/**
 * O menor silêncio que faz sentido: pelo menos DUAS leituras. Com menos, uma leitura atrasada (API
 * lenta, job pulado) fecharia o lote no meio do envio e o resto chegaria como um segundo aviso.
 */
export function silencioMinimoMin(intervaloLeituraSeg: number = INTERVALO_LEITURA_SEG): number {
  return Math.max(1, Math.ceil((2 * Math.max(5, intervaloLeituraSeg)) / 60));
}

/**
 * Dias da semana do aviso: a regra é a de `shared/agenda` (`avisaNoDia`). Aqui quem decide é o dia do
 * FECHAMENTO do lote (a hora em que a mensagem sairia), e o lote fechado em dia desmarcado é
 * DESCARTADO, não guardado: o job segue lendo todos os dias para manter a base das chegadas, senão a
 * 1ª leitura do dia marcado seguinte acumularia o que chegou no dia desmarcado.
 */

/** Estado do lote aberto. `qtd` 0 = nenhum lote aberto. */
export interface LoteRecebimento {
  qtd: number;
  inicioEm: Date | null;
  ultimoEm: Date | null;
}

export const LOTE_VAZIO: LoteRecebimento = { qtd: 0, inicioEm: null, ultimoEm: null };

export interface AvaliacaoLote {
  /** O estado a gravar depois desta leitura. */
  lote: LoteRecebimento;
  /** Presente quando o lote fechou agora: o que vai na mensagem. */
  fechado?: { qtd: number; inicioEm: Date; fimEm: Date };
}

/**
 * Uma leitura: soma os pedidos novos ao lote ou, sem pedido novo, fecha o lote quando o silêncio
 * já passou do limite. `chegaram` > 0 sempre adia o fechamento — é o que segura o lote de 10 minutos
 * aberto até o fim.
 */
export function avaliarLoteRecebimento(
  lote: LoteRecebimento,
  { chegaram, agora, silencioMin }: { chegaram: number; agora: Date; silencioMin: number },
): AvaliacaoLote {
  if (chegaram > 0) {
    return { lote: { qtd: lote.qtd + chegaram, inicioEm: lote.inicioEm ?? agora, ultimoEm: agora } };
  }
  if (lote.qtd > 0 && lote.inicioEm && lote.ultimoEm) {
    const silencioMs = agora.getTime() - lote.ultimoEm.getTime();
    if (silencioMs >= silencioMin * 60_000) {
      return { lote: LOTE_VAZIO, fechado: { qtd: lote.qtd, inicioEm: lote.inicioEm, fimEm: lote.ultimoEm } };
    }
  }
  return { lote };
}

/**
 * Quantos pedidos de um layout CHEGARAM desde a leitura anterior, a partir do total do dia.
 *
 * - **Primeira leitura do layout** (`vistoDia` nulo): só registra a base. O que já estava no ERP não é
 *   pedido recebido agora — sem isso, ligar o aviso às 15h mandaria "recebemos 800 pedidos" de manhã.
 * - **Virada de dia**: o total do ERP zera à meia-noite, então a base do dia novo é zero.
 * - **Total que caiu** (pedido excluído/corrigido no ERP): não é chegada; a base acompanha.
 */
export function chegadasDoLayout(
  visto: { dia: DiaIso | null; qtd: number },
  agora: { dia: DiaIso; qtd: number },
): number {
  if (!visto.dia) return 0;
  const base = visto.dia === agora.dia ? visto.qtd : 0;
  return Math.max(0, agora.qtd - base);
}

const NUMERO = new Intl.NumberFormat("pt-BR");

const hhmm = (d: Date) => {
  const { hora, minuto } = partesSP(d);
  return `${String(hora).padStart(2, "0")}:${String(minuto).padStart(2, "0")}`;
};

/**
 * A mensagem do lote fechado. Horário em SP; a data entra quando o lote atravessa a meia-noite (o
 * horário sozinho diria "entre 23:58 e 00:06" sem dizer de que dia).
 */
export function msgRecebimento(layout: string, f: { qtd: number; inicioEm: Date; fimEm: Date }): string {
  const pedidos = f.qtd === 1 ? "1 pedido" : `${NUMERO.format(f.qtd)} pedidos`;
  const mesmoDia = formatarDataBrCurta(f.inicioEm) === formatarDataBrCurta(f.fimEm);
  const quando =
    f.qtd === 1 || hhmm(f.inicioEm) === hhmm(f.fimEm)
      ? `às ${hhmm(f.fimEm)} de ${formatarDataBrCurta(f.fimEm)}`
      : mesmoDia
        ? `entre ${hhmm(f.inicioEm)} e ${hhmm(f.fimEm)} de ${formatarDataBrCurta(f.fimEm)}`
        : `entre ${formatarDataBrCurta(f.inicioEm)} ${hhmm(f.inicioEm)} e ${formatarDataBrCurta(f.fimEm)} ${hhmm(f.fimEm)}`;
  return `📥 *${layout}* — recebemos ${pedidos} ${quando}.`;
}

// ─── Imagem do aviso (formato story) ──────────────────────────────────────────

/** O que a imagem precisa de uma linha do painel (dia, por estado ou unificado). */
export interface LinhaDoDia {
  qtdTotal: number;
  qtdPedidos: number;
  qtdCortados: number;
  valorPedido: number;
  valorCortados: number;
}

// ─── Valores deste envio (nov/2026) ───────────────────────────────────────────

/**
 * O que o aviso guarda do VALOR do dia de um estado. O valor de um envio é a DIFERENÇA entre o valor
 * do dia no fechamento do lote e o valor do dia no início dele (decisão do negócio, nov/2026).
 *
 * ⚠️ É uma APROXIMAÇÃO, aceita como tal: se nos minutos do envio o ERP cortar ou ajustar um pedido
 * ANTIGO do mesmo layout, essa mudança entra no "este envio" junto com os pedidos novos. Não há na
 * consulta de hoje (a 16/1018) como separar o valor por horário de chegada.
 */
export interface ValoresEstado {
  /** Pedidos ACEITOS (base do ticket). */
  qtdPedidos: number;
  valorPedido: number;
  valorCortados: number;
}

export interface ValoresPorEstado {
  SC: ValoresEstado;
  RS: ValoresEstado;
}

export const VALORES_ZERO: ValoresEstado = { qtdPedidos: 0, valorPedido: 0, valorCortados: 0 };
export const VALORES_POR_ESTADO_ZERO: ValoresPorEstado = { SC: VALORES_ZERO, RS: VALORES_ZERO };

export function valoresDaLinha(l: LinhaDoDia | null | undefined): ValoresEstado {
  return l ? { qtdPedidos: l.qtdPedidos, valorPedido: l.valorPedido, valorCortados: l.valorCortados } : VALORES_ZERO;
}

/**
 * A base de valor do lote DEPOIS desta leitura.
 *
 * - **Lote que abre agora**: a base é o que foi visto na leitura ANTERIOR (antes das chegadas), do
 *   mesmo dia; de outro dia, zero — o total do ERP zera à meia-noite, a mesma regra de `chegadasDoLayout`.
 * - **Lote que já estava aberto**: mantém a base gravada. Se o dia virou com o lote aberto, a base vai
 *   a zero: os números do ERP recomeçaram, e o envio passa a contar só o que entrou no dia novo.
 * - **Sem lote**: a base não importa (zero).
 *
 * ⚠️ **Base DESCONHECIDA = null**, nunca zero: linha gravada antes de existir o valor visto (o
 * primeiro envio depois do deploy) não tem de onde tirar a base, e zero faria o valor do DIA INTEIRO
 * aparecer como valor do envio — um número errado com cara de certo. Com null a imagem sai sem os
 * valores do envio (`montarImagemRecebimento`).
 */
export function baseDoLote(
  args: {
    loteAbertoAntes: boolean;
    loteAbertoAgora: boolean;
    vistoDia: DiaIso | null;
    vistoValores: ValoresPorEstado | null;
    loteBase: ValoresPorEstado | null;
  },
  hoje: DiaIso,
): ValoresPorEstado | null {
  if (!args.loteAbertoAgora) return VALORES_POR_ESTADO_ZERO;
  if (args.vistoDia !== hoje) return VALORES_POR_ESTADO_ZERO;
  return args.loteAbertoAntes ? args.loteBase : args.vistoValores;
}

/**
 * O valor deste envio num estado: o atual menos a base. Diferença negativa (o ERP cortou ou ajustou
 * pedido antigo e o valor do dia DESCEU) vira zero — a imagem não mostra valor negativo de envio.
 */
export function valoresDoEnvio(base: ValoresEstado, atual: ValoresEstado): ValoresEstado {
  const dif = (a: number, b: number) => Math.max(0, a - b);
  return {
    qtdPedidos: dif(atual.qtdPedidos, base.qtdPedidos),
    valorPedido: dif(atual.valorPedido, base.valorPedido),
    valorCortados: dif(atual.valorCortados, base.valorCortados),
  };
}

export interface BlocoImagem {
  /** "SC", "RS", "Total do dia" ou "Este envio". */
  rotulo: string;
  /** Só nos estados: a cor do selo. */
  uf: "SC" | "RS" | null;
  pedidosDia: string;
  /**
   * "+12 neste envio". Desde que o envio ganhou quadro próprio (nov/2026) os blocos do dia vêm sem ele
   * (null); o campo fica para o desenho antigo do gateway, que ainda o lê.
   */
  envio: string | null;
  valorAceito: string;
  ticket: string;
  /** % do valor aceito (0–100), para a barra. */
  pctAceito: number;
  aceitoTexto: string;
  corteTexto: string;
  cortadoValor: string;
  corteAlto: boolean;
}

/** Payload que o portal manda ao gateway; o renderer (gerar_imagem_recebimento.py) só desenha. */
export interface PayloadImagemRecebimento {
  /** Legenda da imagem no WhatsApp (o texto do aviso, para quem não abrir a imagem). */
  caption: string;
  layout: string;
  data: string;
  envioQtd: string;
  envioRotulo: string;
  intervalo: string;
  /** Índice de corte por VALOR do dia, unificado (o anel). */
  corte: number;
  corteTexto: string;
  /** Faixa vermelha no topo: o corte do dia passou do `CORTE_ALTO` da tela. */
  alerta: string | null;
  /**
   * Quadro "Este envio": quantidade e VALORES do lote (diferença do valor do dia, ver `ValoresEstado`),
   * com a divisão por estado. null = o gateway desenha sem ele.
   */
  envioBloco: (BlocoImagem & { estados: { uf: "SC" | "RS"; qtd: string; valor: string }[] }) | null;
  /** Os blocos do ACUMULADO DO DIA (estados + total). */
  blocos: BlocoImagem[];
  geradoEm: string;
}

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
/** Moeda sem o espaço inseparável do Intl (nem toda fonte do servidor o desenha). */
const reais = (v: number) => BRL.format(v).replace(/ /g, " ");
const PCT = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const pct = (v: number) => `${PCT.format(v)}%`;

function bloco(rotulo: string, uf: "SC" | "RS" | null, l: LinhaDoDia, envio: number | null, corteAlto: number): BlocoImagem {
  const corte = taxaCorte(l.valorPedido, l.valorCortados);
  return {
    rotulo,
    uf,
    pedidosDia: l.qtdTotal === 1 ? "1 pedido" : `${NUMERO.format(l.qtdTotal)} pedidos`,
    envio: envio && envio > 0 ? `+${NUMERO.format(envio)} neste envio` : null,
    valorAceito: reais(l.valorPedido),
    // Ticket = valor aceito ÷ pedidos ACEITOS (a mesma conta do card da tela).
    ticket: l.qtdPedidos > 0 ? `ticket ${reais(l.valorPedido / l.qtdPedidos)}` : "ticket —",
    pctAceito: 100 - corte,
    aceitoTexto: `${pct(100 - corte)} aceito`,
    corteTexto: `${pct(corte)} corte`,
    cortadoValor: `${reais(l.valorCortados)} cortados`,
    corteAlto: corte >= corteAlto,
  };
}

/**
 * Os dados da imagem do lote fechado: no TOPO o que chegou neste envio (o lote) e o quadro "Este
 * envio" com quantidade e VALORES do lote por estado; embaixo, os blocos do ACUMULADO DO DIA de cada
 * estado e o total — a leitura da tela. Estado sem pedido no dia não ganha bloco. O anel e a faixa de
 * alerta usam o corte por VALOR do dia, unificado.
 *
 * ⚠️ Os blocos do dia NÃO levam mais o "+N neste envio" (nov/2026): colado no R$ do dia, ele fazia o
 * valor do dia parecer o valor do envio. O envio tem o quadro dele.
 */
export function montarImagemRecebimento(args: {
  layout: string;
  fechado: { qtd: number; inicioEm: Date; fimEm: Date };
  /**
   * `envio` = pedidos do lote no estado; `envioValores` = valores do lote no estado (`valoresDoEnvio`),
   * null quando a base é desconhecida — aí a imagem sai sem o quadro do envio e com o "+N neste envio"
   * nos blocos, como antes.
   */
  estados: { uf: "SC" | "RS"; linha: LinhaDoDia | null; envio: number; envioValores: ValoresEstado | null }[];
  total: LinhaDoDia;
  geradoEm: Date;
  corteAlto?: number;
}): PayloadImagemRecebimento {
  const limite = args.corteAlto ?? CORTE_ALTO;
  const caption = msgRecebimento(args.layout, args.fechado);
  const corte = taxaCorte(args.total.valorPedido, args.total.valorCortados);
  const comValores = args.estados.every((e) => e.envioValores !== null);
  const blocos = args.estados
    .filter((e) => e.linha && e.linha.qtdTotal > 0)
    .map((e) => bloco(e.uf, e.uf, e.linha!, comValores ? null : e.envio, limite));
  blocos.push(bloco("Total do dia", null, args.total, null, limite));

  let envioBloco: PayloadImagemRecebimento["envioBloco"] = null;
  if (comValores) {
    const somaEnvio = args.estados.reduce<LinhaDoDia>(
      (a, e) => ({
        qtdTotal: a.qtdTotal,
        qtdPedidos: a.qtdPedidos + e.envioValores!.qtdPedidos,
        qtdCortados: 0,
        valorPedido: a.valorPedido + e.envioValores!.valorPedido,
        valorCortados: a.valorCortados + e.envioValores!.valorCortados,
      }),
      { qtdTotal: args.fechado.qtd, qtdPedidos: 0, qtdCortados: 0, valorPedido: 0, valorCortados: 0 },
    );
    envioBloco = {
      ...bloco("Este envio", null, somaEnvio, null, limite),
      estados: args.estados
        .filter((e) => e.envio > 0)
        .map((e) => ({ uf: e.uf, qtd: NUMERO.format(e.envio), valor: reais(e.envioValores!.valorPedido) })),
    };
  }
  const { inicioEm, fimEm, qtd } = args.fechado;
  return {
    caption,
    layout: args.layout,
    data: formatarDataBrCurta(fimEm),
    envioQtd: NUMERO.format(qtd),
    envioRotulo: qtd === 1 ? "pedido recebido neste envio" : "pedidos recebidos neste envio",
    intervalo: qtd === 1 || hhmm(inicioEm) === hhmm(fimEm) ? `às ${hhmm(fimEm)}` : `entre ${hhmm(inicioEm)} e ${hhmm(fimEm)}`,
    corte,
    corteTexto: pct(corte),
    alerta: corte >= limite ? `Corte alto no dia: ${pct(corte)} do valor` : null,
    envioBloco,
    blocos,
    geradoEm: `${formatarDataBrCurta(args.geradoEm)} ${hhmm(args.geradoEm)}`,
  };
}

// ─── Resumo do dia (modelo B: uma linha por layout) ─────────────────────────────

/** Padrão do resumo do dia: 20h, de segunda a sexta. */
export const RESUMO_HORA_PADRAO = 20;
export const RESUMO_DIAS_PADRAO = [1, 2, 3, 4, 5];

/**
 * O resumo do dia sai HOJE? Devolve o dia (SP) quando sim. Sai na 1ª leitura do job a partir da hora
 * marcada, num dia marcado, e uma vez só por dia (`ultimoDia` = o último dia enviado). Se o job
 * atrasar, sai na leitura seguinte; virou o dia, o resumo do dia anterior não sai mais (os números do
 * ERP já zeraram).
 */
export function diaDoResumo(
  cfg: { ativo: boolean; hora: number; dias: number[]; ultimoDia: DiaIso | null },
  agora: Date,
): DiaIso | null {
  if (!cfg.ativo) return null;
  const p = partesSP(agora);
  if (!cfg.dias.includes(p.diaSemana) || p.hora < cfg.hora) return null;
  const hoje = diaSP(agora);
  return cfg.ultimoDia === hoje ? null : hoje;
}

/**
 * Quantas linhas de layout cabem num story com letra legível no celular; o resto vira "Outros N
 * layouts". Medido gerando a imagem com os 11 layouts de 05/11/2026: com 8 linhas a letra caía a ~60%
 * e o total invadia o rodapé; com 6 ela fica em ~80%.
 */
export const RESUMO_MAX_LINHAS = 6;

export interface LinhaResumo {
  layout: string;
  pedidos: string;
  /** "SC 462", "RS 76" — só os estados com pedido. */
  selos: { uf: "SC" | "RS"; texto: string }[];
  valor: string;
  pctAceito: number;
  corteTexto: string;
  corteAlto: boolean;
  semPedido: boolean;
}

export interface PayloadResumoDia {
  caption: string;
  titulo: string;
  data: string;
  rotulo: string;
  totalQtd: string;
  totalValor: string;
  corte: number;
  corteTexto: string;
  alerta: string | null;
  linhas: LinhaResumo[];
  total: { pedidos: string; valor: string; cortadoValor: string; pctAceito: number };
  /** Quadros do rodapé, um por estado (SC e RS), acima do total do dia — que é a soma dos dois. */
  estados: {
    uf: "SC" | "RS";
    pedidos: string;
    valor: string;
    cortadoValor: string;
    pctAceito: number;
    corteTexto: string;
    corteAlto: boolean;
  }[];
  geradoEm: string;
}

const somarLinhas = (ls: (LinhaDoDia | null)[]): LinhaDoDia =>
  ls.reduce<LinhaDoDia>(
    (a, l) =>
      l
        ? {
            qtdTotal: a.qtdTotal + l.qtdTotal,
            qtdPedidos: a.qtdPedidos + l.qtdPedidos,
            qtdCortados: a.qtdCortados + l.qtdCortados,
            valorPedido: a.valorPedido + l.valorPedido,
            valorCortados: a.valorCortados + l.valorCortados,
          }
        : a,
    { qtdTotal: 0, qtdPedidos: 0, qtdCortados: 0, valorPedido: 0, valorCortados: 0 },
  );

/**
 * Os dados da imagem do resumo do dia do painel: o total do dia de TODOS os layouts no topo
 * (pedidos, valor aceito, anel do corte) e uma linha por layout, do maior para o menor, com os selos
 * de SC e RS — é o que mostra qual layout puxou o número (escolha do negócio: modelo B). Layout sem
 * pedido no dia entra no fim, como "sem pedidos hoje" (a ausência também é informação). Passou de
 * `RESUMO_MAX_LINHAS`, o excedente vira uma linha "Outros N layouts", somada.
 */
export function montarResumoDoDia(args: {
  /** Nome que vai na legenda ("Pedidos por layout"). */
  nome: string;
  layouts: { layout: string; sc: LinhaDoDia | null; rs: LinhaDoDia | null; total: LinhaDoDia | null }[];
  geradoEm: Date;
  corteAlto?: number;
}): PayloadResumoDia {
  const limite = args.corteAlto ?? CORTE_ALTO;
  const ordenados = [...args.layouts].sort((a, b) => (b.total?.qtdTotal ?? 0) - (a.total?.qtdTotal ?? 0) || a.layout.localeCompare(b.layout));
  let grupos = ordenados.map((l) => ({ ...l, rotulo: l.layout }));
  if (grupos.length > RESUMO_MAX_LINHAS) {
    const resto = grupos.slice(RESUMO_MAX_LINHAS - 1);
    grupos = [
      ...grupos.slice(0, RESUMO_MAX_LINHAS - 1),
      {
        layout: "",
        rotulo: `Outros ${resto.length} layouts`,
        sc: somarLinhas(resto.map((r) => r.sc)),
        rs: somarLinhas(resto.map((r) => r.rs)),
        total: somarLinhas(resto.map((r) => r.total)),
      },
    ];
  }
  const total = somarLinhas(args.layouts.map((l) => l.total));
  const corte = taxaCorte(total.valorPedido, total.valorCortados);
  const pedidos = (n: number) => (n === 1 ? "1 pedido" : `${NUMERO.format(n)} pedidos`);
  const linhas: LinhaResumo[] = grupos.map((g) => {
    const t = g.total ?? somarLinhas([]);
    const c = taxaCorte(t.valorPedido, t.valorCortados);
    const selos: LinhaResumo["selos"] = [];
    if (g.sc && g.sc.qtdTotal > 0) selos.push({ uf: "SC", texto: `SC ${NUMERO.format(g.sc.qtdTotal)}` });
    if (g.rs && g.rs.qtdTotal > 0) selos.push({ uf: "RS", texto: `RS ${NUMERO.format(g.rs.qtdTotal)}` });
    return {
      layout: g.rotulo,
      pedidos: t.qtdTotal > 0 ? pedidos(t.qtdTotal) : "sem pedidos hoje",
      selos,
      valor: reais(t.valorPedido),
      pctAceito: 100 - c,
      corteTexto: `${pct(c)} corte`,
      corteAlto: c >= limite,
      semPedido: t.qtdTotal === 0,
    };
  });
  const data = formatarDataBrCurta(args.geradoEm);
  const k = args.layouts.length;
  return {
    caption: `📊 *${args.nome}* — resumo do dia ${data}: ${pedidos(total.qtdTotal)} em ${k === 1 ? "1 layout" : `${k} layouts`} · corte de ${pct(corte)} do valor.`,
    titulo: "Resumo do dia",
    data,
    rotulo: `pedidos no dia · ${k === 1 ? "1 layout" : `${k} layouts`}`,
    totalQtd: NUMERO.format(total.qtdTotal),
    totalValor: `${reais(total.valorPedido)} aceito`,
    corte,
    corteTexto: pct(corte),
    alerta: corte >= limite ? `Corte alto no dia: ${pct(corte)} do valor` : null,
    linhas,
    total: {
      pedidos: pedidos(total.qtdTotal),
      valor: reais(total.valorPedido),
      cortadoValor: `${reais(total.valorCortados)} cortados`,
      pctAceito: 100 - corte,
    },
    estados: (["SC", "RS"] as const).map((uf) => {
      const e = somarLinhas(args.layouts.map((l) => (uf === "SC" ? l.sc : l.rs)));
      const c = taxaCorte(e.valorPedido, e.valorCortados);
      return {
        uf,
        pedidos: e.qtdTotal > 0 ? pedidos(e.qtdTotal) : "sem pedidos",
        valor: reais(e.valorPedido),
        cortadoValor: `${reais(e.valorCortados)} cortados`,
        pctAceito: 100 - c,
        corteTexto: `${pct(c)} corte`,
        corteAlto: c >= limite,
      };
    }),
    geradoEm: `${data} ${hhmm(args.geradoEm)}`,
  };
}
