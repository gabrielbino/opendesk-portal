/**
 * Regra PURA do histórico do painel "Pedidos por Layout" (Indicadores).
 *
 * O painel é ao vivo (API "do dia"); para comparar com o passado, gravamos fotos periódicas (a
 * cada 30 min, janela 08:00–22:00 SP). Aqui ficam só os helpers puros (janela, slot, clamp,
 * variação) e os tipos das séries — testáveis sem banco. O acesso ao banco fica em
 * server/indicadoresHistorico.ts. Ver docs/indicadores-handoff.md.
 */

/** Janela de gravação (horário de parede SP). Fora dela o snapshot não roda. */
export const HHMM_INICIO = "08:00";
export const HHMM_FIM = "22:00";
/** Minutos-do-dia da janela (inclusiva nas duas pontas: 08:00 … 22:00). */
export const MIN_INICIO = 8 * 60;
export const MIN_FIM = 22 * 60;

/** `true` se o minuto-do-dia está dentro da janela de gravação (inclusiva). */
export function dentroDaJanela(minutosDoDia: number): boolean {
  return minutosDoDia >= MIN_INICIO && minutosDoDia <= MIN_FIM;
}

/** "HH:MM" de hora:minuto (já em fuso SP), com zero à esquerda. */
export function formatarHHMM(hora: number, minuto: number): string {
  const h = Math.min(23, Math.max(0, Math.trunc(hora)));
  const m = Math.min(59, Math.max(0, Math.trunc(minuto)));
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Slot de 30 min: piso do minuto em :00 ou :30. Ex.: (8,47) → "08:30". */
export function slot30(hora: number, minuto: number): string {
  return formatarHHMM(hora, minuto < 30 ? 0 : 30);
}

/** Limita um "HH:MM" à janela [08:00, 22:00] (usado como alvo da leitura "mesmo horário"). */
export function clampHHMM(hhmm: string): string {
  if (hhmm < HHMM_INICIO) return HHMM_INICIO;
  if (hhmm > HHMM_FIM) return HHMM_FIM;
  return hhmm;
}

/** Variação percentual (atual vs anterior). null se não dá pra comparar (sem base ou base 0). */
export function variacaoPct(atual: number, anterior: number | null | undefined): number | null {
  if (anterior == null || anterior === 0) return null;
  return (atual / anterior - 1) * 100;
}

/**
 * `true` se a data 'AAAA-MM-DD' é dia ÚTIL (seg–sex). Fim de semana é excluído da série do histórico
 * (sparkline e "vs. período anterior") — senão a segunda compara com o domingo (quase zero) e o
 * comparativo fica sem sentido. Feriados NÃO são tratados (exigiriam calendário próprio). Determinístico
 * (independe do fuso): usa só os componentes da data.
 */
export function ehDiaUtil(dia: string): boolean {
  const [y, m, d] = dia.split("-").map(Number);
  if (!y || !m || !d) return false;
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = domingo, 6 = sábado
  return wd !== 0 && wd !== 6;
}

/** Um ponto da série (um dia, no "mesmo horário" da consulta). */
export type PontoHistorico = {
  dia: string; // 'AAAA-MM-DD' (SP)
  /** Aceitos. */
  qtd: number;
  valor: number;
  qtdCort: number;
  valorCort: number;
  /** Total de pedidos do dia (query 1018 — todos os status). */
  total: number;
};

/** Histórico por região (últimos N dias, mesmo-horário-do-dia). */
export type HistoricoLayout = {
  SC: PontoHistorico[];
  RS: PontoHistorico[];
  UNIFICADO: PontoHistorico[];
  /** Dia mais antigo disponível (para o painel avisar "histórico desde…"). */
  desde: string | null;
  /** Horário-alvo usado na leitura ("mesmo horário de agora"), p/ exibir "até HH:MM". */
  alvo: string;
};

/* ─── Curva do dia (Modo TV) ─────────────────────────────────────────────────────────────── */

/** Um ponto da curva de HOJE: o acumulado do dia (valor aceito e pedidos) na foto daquele horário. */
export type PontoCurva = { hhmm: string; valor: number; pedidos: number };

/** Curva do dia por região — Unificado = SC + RS na mesma foto. */
export type CurvaDoDia = { SC: PontoCurva[]; RS: PontoCurva[]; UNIFICADO: PontoCurva[] };

/**
 * Monta a curva de hoje a partir das fotos de 30 min (`indicadores_pedido_layout_hist`, UMA linha por
 * layout por foto). Cada foto já é ACUMULADO do dia até aquele horário, então o ponto é a soma dos
 * layouts naquela foto — nada de somar fotos entre si (isso contaria o dia várias vezes).
 *
 * Só entram horários com foto: hora sem foto (cron parado) não vira zero, senão a linha despencaria
 * no meio do dia por falta de leitura, não de pedido. Estado fora de SC/RS é ignorado.
 */
export function curvaDoDia(
  fotos: ReadonlyArray<{ hhmm: string; estado: string; valorPedido: number; qtdTotal: number }>,
): CurvaDoDia {
  const porHora = new Map<string, { SC: PontoCurva; RS: PontoCurva }>();
  for (const f of fotos) {
    if (f.estado !== "SC" && f.estado !== "RS") continue;
    let h = porHora.get(f.hhmm);
    if (!h) {
      h = { SC: { hhmm: f.hhmm, valor: 0, pedidos: 0 }, RS: { hhmm: f.hhmm, valor: 0, pedidos: 0 } };
      porHora.set(f.hhmm, h);
    }
    h[f.estado].valor += f.valorPedido;
    h[f.estado].pedidos += f.qtdTotal;
  }
  const horas = Array.from(porHora.keys()).sort();
  return {
    SC: horas.map((k) => porHora.get(k)!.SC),
    RS: horas.map((k) => porHora.get(k)!.RS),
    UNIFICADO: horas.map((k) => {
      const { SC, RS } = porHora.get(k)!;
      return { hhmm: k, valor: SC.valor + RS.valor, pedidos: SC.pedidos + RS.pedidos };
    }),
  };
}

/** Valor aceito que ENTROU numa hora do dia (`hora` = "08" para 08:00–08:59). */
export type ValorDaHora = { hora: string; valor: number };

/**
 * Transforma a curva ACUMULADA (cada foto = total do dia até ali) em valor que entrou POR HORA: a
 * diferença entre duas leituras seguidas vai para a hora em que o intervalo COMEÇOU (fotos às :00 e
 * :30, então 08:00→08:30 e 08:30→09:00 caem em "08"). `agora` é a leitura ao vivo (o número do
 * card), que fecha o último intervalo — sem ela a hora corrente ficaria vazia até a próxima foto.
 *
 * A 1ª foto traz tudo o que entrou ANTES dela (pedidos da madrugada), então vira a hora anterior à
 * foto ("07" para a foto das 08:00). Queda entre leituras (corte reclassificando aceito) conta zero:
 * "entrou" não é negativo. Hora sem movimento entre a primeira e a última aparece com zero, para a
 * linha não pular o buraco.
 */
export function valorPorHora(
  pontos: ReadonlyArray<{ hhmm: string; valor: number }>,
  agora: { hhmm: string; valor: number } | null,
): ValorDaHora[] {
  const serie = agora && pontos.length > 0 && agora.hhmm > pontos[pontos.length - 1]!.hhmm
    ? [...pontos, agora]
    : [...pontos];
  if (serie.length === 0) return [];
  const porHora = new Map<number, number>();
  const somar = (h: number, v: number) => porHora.set(h, (porHora.get(h) ?? 0) + Math.max(0, v));
  const horaDe = (hhmm: string) => Number(hhmm.slice(0, 2));
  somar(Math.max(0, horaDe(serie[0]!.hhmm) - 1), serie[0]!.valor);
  for (let i = 1; i < serie.length; i++) {
    somar(horaDe(serie[i - 1]!.hhmm), serie[i]!.valor - serie[i - 1]!.valor);
  }
  const horas = Array.from(porHora.keys());
  const de = Math.min(...horas);
  const ate = Math.max(...horas);
  const saida: ValorDaHora[] = [];
  for (let h = de; h <= ate; h++) {
    saida.push({ hora: String(h).padStart(2, "0"), valor: Math.round((porHora.get(h) ?? 0) * 100) / 100 });
  }
  return saida;
}

/** Curva de hoje + a do último dia útil anterior com fotos (`null` = sem dia para comparar). */
export type CurvaComparada = CurvaDoDia & { anterior: (CurvaDoDia & { dia: string }) | null };
