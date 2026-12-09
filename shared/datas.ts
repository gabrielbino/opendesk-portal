/**
 * Calendário do NEGÓCIO — fonte única de "que dia é", "onde começa e termina um dia" e "como se
 * escreve uma data" no portal. Roda igual no navegador e no servidor.
 *
 * Por que existe (set/2026): a VM de produção roda em **UTC** e o navegador do operador em
 * **America/Sao_Paulo**. Todo getter/setter local de `Date` (`setHours`, `getDate`, `getMonth`,
 * `new Date(ano, mes, dia)`, `"2026-09-25T00:00:00"` sem fuso, `toLocaleDateString()` sem
 * `timeZone`) usa o fuso de QUEM EXECUTA — então a mesma função devolve dias diferentes nas duas
 * pontas. Casos reais que isso produziu:
 *
 * - Relatórios recusavam o período de HOJE como "data final no futuro" (fim do dia 3h deslocado)
 *   e, pior, pediam à API um dia que o operador não escolheu — errado sem erro na tela;
 * - Validades Curtas/Superestocados mostram o vencimento do lote **um dia antes** no navegador
 *   (`new Date("2026-09-25")` é meia-noite UTC = 21h do dia 24 em SP);
 * - status "Vigente"/"Vencido" dos contratos de repasse virava 3h mais cedo na VM.
 *
 * ⚠️ O modo de falhar é traiçoeiro: só aparece perto da virada do dia e só na VM. Na máquina do
 * desenvolvedor (BRT) tudo passa. Por isso a regra é garantida por varredura do FONTE, não por
 * teste de comportamento: `server/fusoConvencoes.test.ts` proíbe os getters/setters locais no
 * projeto inteiro, com uma linha de base que só pode diminuir.
 *
 * Como usar:
 * - **Dia de calendário** (vigência, vencimento, data de emissão) viaja como `DiaIso`
 *   (`"2026-09-25"`), sem hora e sem fuso. Conta de dia é aritmética pura (`somarDias`,
 *   `diasEntre`), que não depende de fuso nenhum.
 * - **Instante** (timestamp de evento, borda de filtro) viaja como epoch em ms. Para saber o dia
 *   dele, `diaSP(ms)`; para as bordas, `inicioDoDia`/`fimDoDia` — sempre em SP.
 * - **Exibição**: `formatarDataBr`/`formatarDataHoraBr`, nunca `toLocaleDateString()` solto.
 *
 * Fuso FIXO America/Sao_Paulo: é o fuso de SC/RS e o fuso em que o ERP grava as datas. Calculado
 * via `Intl`, sem offset escrito à mão — se o Brasil voltar a ter horário de verão, continua certo.
 */

export const FUSO_NEGOCIO = "America/Sao_Paulo";

/** Dia de calendário sem hora e sem fuso: `"2026-09-25"`. */
export type DiaIso = string;

const DIA_MS = 24 * 60 * 60 * 1000;

const p2 = (n: number) => String(n).padStart(2, "0");

/* ────────────────────────────── Fuso de São Paulo ────────────────────────────── */

/** Mapeia o weekday "short" en-GB (Mon..Sun) para o índice 0=dom … 6=sáb. */
const WD_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Partes de data/hora de um instante no fuso de São Paulo (dia da semana 0=dom … 6=sáb). */
export function partesSP(date: Date = new Date()) {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: FUSO_NEGOCIO,
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .formatToParts(date)
    .reduce((acc, x) => ((acc[x.type] = x.value), acc), {} as Record<string, string>);
  // Intl pode devolver "24" para meia-noite em alguns runtimes; normaliza para 0.
  const hora = Number(p.hour) % 24;
  return {
    ano: Number(p.year),
    mes: Number(p.month),
    dia: Number(p.day),
    hora,
    minuto: Number(p.minute),
    diaSemana: WD_INDEX[p.weekday] ?? 0,
  };
}

/**
 * Offset (ms) entre o horário de parede de São Paulo e o UTC no instante `d`. SP fica ATRÁS do
 * UTC, então o valor é negativo.
 */
function offsetSPms(d: Date): number {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO_NEGOCIO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })
    .formatToParts(d)
    .reduce((acc, x) => ((acc[x.type] = x.value), acc), {} as Record<string, string>);
  const asUTC = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour) % 24,
    Number(p.minute),
    Number(p.second),
  );
  /* ⚠️ Descontar os MILISSEGUNDOS de `d` (set/2026): `asUTC` tem precisão de segundo, e subtrair o
     instante cru faria o "offset" carregar os ms de quem chamou — um `instanteSP` pedido a partir
     de um horário `.999` voltava 999ms adiantado. O offset é do FUSO, não da fração de segundo. */
  return asUTC - (d.getTime() - d.getMilliseconds());
}

/**
 * Instante (Date UTC) do horário de PAREDE `hora:minuto` em São Paulo, no dia de calendário SP do
 * instante `agora`.
 */
export function instanteSP(agora: Date, hora: number, minuto: number): Date {
  const { ano, mes, dia } = partesSP(agora);
  const off = offsetSPms(agora);
  const h = Math.min(23, Math.max(0, Math.trunc(hora)));
  const m = Math.min(59, Math.max(0, Math.trunc(minuto)));
  return new Date(Date.UTC(ano, mes - 1, dia, h, m, 0) - off);
}

/* ────────────────────────────── Dia de calendário (DiaIso) ────────────────────────────── */

const RE_DIA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function partesDoDia(dia: DiaIso): { ano: number; mes: number; dia: number } | null {
  const m = RE_DIA_ISO.exec(dia);
  if (!m) return null;
  const partes = { ano: Number(m[1]), mes: Number(m[2]), dia: Number(m[3]) };
  if (partes.mes < 1 || partes.mes > 12) return null;
  if (partes.dia < 1 || partes.dia > ultimoDiaDoMes(partes.ano, partes.mes)) return null;
  return partes;
}

function montarDia(ano: number, mes: number, dia: number): DiaIso {
  return `${ano}-${p2(mes)}-${p2(dia)}`;
}

/** É um `"AAAA-MM-DD"` que existe no calendário? (`"2026-02-30"` não é.) */
export function ehDiaIso(valor: unknown): valor is DiaIso {
  return typeof valor === "string" && partesDoDia(valor) !== null;
}

/**
 * Texto de data vindo de FORA (API, conector, banco) → `DiaIso`, ou `null` se não for um dia válido.
 *
 * Aceita as duas formas que chegam no projeto: `"AAAA-MM-DD"` (com ou sem hora depois — o
 * `"2026-09-25 00:00:00.0"` da API vira `"2026-09-25"`) e `"DD/MM/AAAA"` (planilhas e o conector).
 * Lê só o texto, nunca passa por `new Date()`: a hora que vem junto é ignorada, e não há fuso para
 * empurrar o dia para o vizinho. Dia inexistente (`"2026-02-30"`) é `null`, não "o mais próximo".
 */
export function paraDiaIso(valor: unknown): DiaIso | null {
  if (typeof valor !== "string") return null;
  const texto = valor.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(texto);
  const br = iso ? null : /^(\d{2})\/(\d{2})\/(\d{4})(?:$|\s)/.exec(texto);
  const dia = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : br ? `${br[3]}-${br[2]}-${br[1]}` : null;
  return dia && ehDiaIso(dia) ? dia : null;
}

/** Último dia do mês (1–12): `ultimoDiaDoMes(2028, 2)` → 29. */
export function ultimoDiaDoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

/**
 * Corrige um dia que passou do fim do mês para o último dia válido: `"2026-06-31"` → `"2026-06-30"`.
 *
 * Existe porque dia digitado ou extraído de documento costuma sair assim ("vigência até 31/06").
 * Texto que não tem a forma `AAAA-MM-DD`, ou mês fora de 1–12, volta **como veio** — quem valida
 * (Zod) é que recusa; esta função não inventa data.
 */
export function corrigirDiaIso(texto: string): string {
  const m = RE_DIA_ISO.exec(texto);
  if (!m) return texto;
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12) return texto;
  return montarDia(ano, mes, Math.max(1, Math.min(Number(m[3]), ultimoDiaDoMes(ano, mes))));
}

/** O dia de calendário SP de um instante: `diaSP(Date.now())` → `"2026-09-25"`. */
export function diaSP(instante: Date | number = Date.now()): DiaIso {
  const { ano, mes, dia } = partesSP(new Date(instante));
  return montarDia(ano, mes, dia);
}

/** Hoje, no calendário de São Paulo. */
export function hojeSP(agora: Date | number = Date.now()): DiaIso {
  return diaSP(agora);
}

/** `somarDias("2026-09-25", 7)` → `"2026-10-02"`. Aritmética de calendário, sem fuso. */
export function somarDias(dia: DiaIso, dias: number): DiaIso {
  const p = partesDoDia(dia);
  if (!p) throw new RangeError(`Dia inválido: "${dia}"`);
  const d = new Date(Date.UTC(p.ano, p.mes - 1, p.dia + Math.trunc(dias)));
  return montarDia(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * `somarMeses("2026-01-31", 1)` → `"2026-02-28"`: o dia estourado vai ao fim do mês (o `setMonth`
 * do `Date` transbordaria para 03/03).
 */
export function somarMeses(dia: DiaIso, meses: number): DiaIso {
  const p = partesDoDia(dia);
  if (!p) throw new RangeError(`Dia inválido: "${dia}"`);
  const total = p.ano * 12 + (p.mes - 1) + Math.trunc(meses);
  const ano = Math.floor(total / 12);
  const mes = total - ano * 12 + 1;
  return montarDia(ano, mes, Math.min(p.dia, ultimoDiaDoMes(ano, mes)));
}

/**
 * Dia da semana de um dia de calendário, 0 = domingo … 6 = sábado: `diaDaSemana("2026-09-28")` → 1
 * (segunda). Aritmética de calendário, sem fuso — o dia já é o de SP.
 */
export function diaDaSemana(dia: DiaIso): number {
  const p = partesDoDia(dia);
  if (!p) throw new RangeError(`Dia inválido: "${dia}"`);
  return new Date(Date.UTC(p.ano, p.mes - 1, p.dia)).getUTCDay();
}

/**
 * Quantos dias de `de` até `ate` (negativo se `ate` é anterior): `diasEntre("2026-09-25",
 * "2026-10-02")` → 7. Sempre inteiro — não há hora envolvida para arredondar.
 */
export function diasEntre(de: DiaIso, ate: DiaIso): number {
  const a = partesDoDia(de);
  const b = partesDoDia(ate);
  if (!a || !b) throw new RangeError(`Dia inválido: "${!a ? de : ate}"`);
  return Math.round(
    (Date.UTC(b.ano, b.mes - 1, b.dia) - Date.UTC(a.ano, a.mes - 1, a.dia)) / DIA_MS,
  );
}

/* ────────────────────────────── Bordas de dia (instantes) ────────────────────────────── */

/**
 * Meio-dia UTC de um dia de calendário — instante seguro para ancorar aquele dia em SP: meio-dia
 * UTC é 09:00 em SP, e nunca escorrega para o dia vizinho, qualquer que seja o offset.
 */
function ancoraDoDia(valor: Date | number | DiaIso): Date {
  if (typeof valor !== "string") return new Date(valor);
  const p = partesDoDia(valor);
  if (!p) throw new RangeError(`Dia inválido: "${valor}"`);
  return new Date(Date.UTC(p.ano, p.mes - 1, p.dia, 12, 0, 0));
}

/** Primeiro instante (00:00 em SP) do dia — de um instante ou de um `DiaIso`. */
export function inicioDoDia(valor: Date | number | DiaIso): number {
  return instanteSP(ancoraDoDia(valor), 0, 0).getTime();
}

/** Último instante (23:59:59.999 em SP) do dia — de um instante ou de um `DiaIso`. */
export function fimDoDia(valor: Date | number | DiaIso): number {
  /* `instanteSP` só aceita hora e minuto; os segundos entram aqui. */
  return instanteSP(ancoraDoDia(valor), 23, 59).getTime() + 59_999;
}

/**
 * Texto de data-hora do ERP (`"2026-10-28 15:14:00.0"`, `"2026-10-28T15:14"`) → instante (ms),
 * lendo o horário como **parede de São Paulo** — o ERP grava sem fuso, e `new Date(texto)` o leria
 * no fuso do runtime (UTC na VM, 3h de diferença). Vazio ou inválido → `null`.
 */
export function instanteDaParedeSP(texto: unknown): number | null {
  const m = String(texto ?? "")
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m || !ehDiaIso(m[1])) return null;
  const [, dia, h, min, s] = m;
  return instanteSP(ancoraDoDia(dia), Number(h), Number(min)).getTime() + Number(s ?? 0) * 1000;
}

/** Primeiro instante (00:00 em SP) do dia 1º do mês de `valor`. */
export function inicioDoMes(valor: Date | number | DiaIso): number {
  const dia = typeof valor === "string" ? valor : diaSP(valor);
  return inicioDoDia(`${dia.slice(0, 8)}01`);
}

/* ────────────────────────────── Exibição ────────────────────────────── */

/**
 * `"2026-09-25"` ou um instante → `"25/09/2026"`, sempre no calendário SP.
 *
 * Um `DiaIso` é formatado pelo texto, sem virar `Date` — é exatamente a conversão
 * `new Date("2026-09-25")` que mostrava o vencimento um dia antes. Vazio ou inválido vira `"—"`.
 */
export function formatarDataBr(valor: Date | number | DiaIso | null | undefined): string {
  if (valor == null || valor === "") return "—";
  if (typeof valor === "string") {
    const p = partesDoDia(valor);
    return p ? `${p2(p.dia)}/${p2(p.mes)}/${p.ano}` : "—";
  }
  if (Number.isNaN(new Date(valor).getTime())) return "—";
  const { ano, mes, dia } = partesSP(new Date(valor));
  return `${p2(dia)}/${p2(mes)}/${ano}`;
}

/** Igual a `formatarDataBr`, com o ano em 2 dígitos: `"25/09/26"` (gatilhos de filtro, rótulos). */
export function formatarDataBrCurta(valor: Date | number | DiaIso | null | undefined): string {
  const completa = formatarDataBr(valor);
  return completa === "—" ? completa : completa.slice(0, 6) + completa.slice(8);
}

/** Instante → `"25/09/2026 14:03"` em SP. Vazio ou inválido vira `"—"`. */
export function formatarDataHoraBr(valor: Date | number | null | undefined): string {
  if (valor == null || Number.isNaN(new Date(valor).getTime())) return "—";
  const { ano, mes, dia, hora, minuto } = partesSP(new Date(valor));
  return `${p2(dia)}/${p2(mes)}/${ano} ${p2(hora)}:${p2(minuto)}`;
}

/* ────────────────────────────── Ponte com componentes de calendário ────────────────────────────── */

/*
 * Componentes de calendário (react-day-picker, `<input type="date">` via valueAsDate) falam em
 * `Date` à MEIA-NOITE LOCAL do navegador: o dia que a pessoa clicou é o dia do calendário local
 * daquele objeto. Estas duas funções são a única ponte autorizada entre esse mundo e o `DiaIso` —
 * e por isso são o único lugar que usa getter/construtor local de propósito.
 */

/** O dia que a pessoa escolheu num componente de calendário → `DiaIso`. */
export function diaDoCalendario(data: Date): DiaIso {
  // fuso-ok: o Date do calendário É a meia-noite local do dia clicado; ler local é ler o que ela viu.
  return montarDia(data.getFullYear(), data.getMonth() + 1, data.getDate());
}

/** `DiaIso` → o `Date` que um componente de calendário precisa para marcar aquele dia. */
export function dataDoCalendario(dia: DiaIso): Date {
  const p = partesDoDia(dia);
  if (!p) throw new RangeError(`Dia inválido: "${dia}"`);
  // fuso-ok: o componente de calendário desenha o dia pelo relógio local; é o que ele espera.
  return new Date(p.ano, p.mes - 1, p.dia);
}
