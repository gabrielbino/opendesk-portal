/**
 * Backup REMOTO do banco — regras puras (retenção, limite do plano gratuito, atraso).
 * Ver docs/backup-remoto.md.
 *
 * O backup de verdade é o `mysqldump` diário da VM (`/var/backups/opendesk`, 14 dias). Isto é a
 * REDUNDÂNCIA fora dela: o mesmo dump, criptografado, numa conta Cloudflare R2 — protege contra
 * perder a VM (disco, exclusão, invasão), que levaria junto o backup local.
 */
import { diasEntre, ehDiaIso, type DiaIso } from "./datas";

/** Cópias guardadas: as dos últimos 30 dias + a primeira de cada um dos últimos 12 meses. */
export const RETENCAO = { diarias: 30, mensais: 12 } as const;

/** Limite do plano gratuito do R2 (10 GB-mês). Decimal, e não GiB: o conservador. */
export const LIMITE_GRATUITO_PADRAO_GB = 10;
export const BYTES_POR_GB = 1_000_000_000;

/** Faixas de uso que geram aviso no sino — uma vez por faixa, para decidir com antecedência. */
export const FAIXAS_DE_AVISO = [70, 90] as const;

/** Sem cópia remota nova há mais que isto = algo parou (o job roda 1x por dia). */
export const HORAS_ATE_ATRASO = 36;

const PREFIXO = "opendesk-";
const SUFIXO = ".sql.gz.enc";

/** Nome do objeto remoto do dump de um dia: `opendesk-2026-09-25.sql.gz.enc`. */
export const nomeDaCopia = (dia: DiaIso) => `${PREFIXO}${dia}${SUFIXO}`;

/** Dia de uma cópia remota pelo nome — `null` para qualquer outro objeto do bucket. */
export function diaDaCopia(nome: string): DiaIso | null {
  if (!nome.startsWith(PREFIXO) || !nome.endsWith(SUFIXO)) return null;
  const dia = nome.slice(PREFIXO.length, -SUFIXO.length);
  return ehDiaIso(dia) ? dia : null;
}

/** Dia de um dump LOCAL pelo nome (`opendesk-2026-09-25.sql.gz`, o que o cron da VM grava). */
export function diaDoDumpLocal(nome: string): DiaIso | null {
  const m = /^opendesk-(\d{4}-\d{2}-\d{2})\.sql\.gz$/.exec(nome);
  return m && ehDiaIso(m[1]) ? m[1] : null;
}

/**
 * Quais cópias apagar hoje. Fica: toda cópia dos últimos `diarias` dias e a PRIMEIRA cópia de cada
 * um dos últimos `mensais` meses (a mais antiga do mês, que é a que resta quando o mês acaba).
 * Nunca apaga a mais recente — nem se o relógio estiver errado e tudo parecer "velho".
 */
export function copiasParaApagar(dias: DiaIso[], hoje: DiaIso, retencao = RETENCAO): DiaIso[] {
  const ordenados = Array.from(new Set(dias)).sort();
  if (ordenados.length === 0) return [];
  const maisRecente = ordenados[ordenados.length - 1];

  const mesDe = (d: DiaIso) => d.slice(0, 7);
  const mesesGuardados = new Set<string>();
  const [anoHoje, mesHoje] = hoje.split("-").map(Number);
  for (let i = 0; i < retencao.mensais; i++) {
    const total = anoHoje * 12 + (mesHoje - 1) - i;
    mesesGuardados.add(`${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`);
  }
  const primeiraDoMes = new Map<string, DiaIso>();
  for (const d of ordenados) if (!primeiraDoMes.has(mesDe(d))) primeiraDoMes.set(mesDe(d), d);

  return ordenados.filter((d) => {
    if (d === maisRecente) return false;
    if (diasEntre(d, hoje) < retencao.diarias) return false;
    if (mesesGuardados.has(mesDe(d)) && primeiraDoMes.get(mesDe(d)) === d) return false;
    return true;
  });
}

/** Maior faixa de aviso já alcançada pelo uso (0 = abaixo de todas). */
export function faixaDeUso(bytes: number, limiteGb = LIMITE_GRATUITO_PADRAO_GB): number {
  const pct = (bytes / (limiteGb * BYTES_POR_GB)) * 100;
  return FAIXAS_DE_AVISO.filter((f) => pct >= f).at(-1) ?? 0;
}

/**
 * Avisar agora? Só ao SUBIR de faixa — o mesmo aviso todo dia viraria ruído que ninguém lê. Se o
 * uso cair (limpeza), a faixa avisada acompanha, para o próximo aumento avisar de novo.
 */
export function avisoDeUso(faixaAtual: number, faixaAvisada: number): { avisar: boolean; novaFaixa: number } {
  return { avisar: faixaAtual > faixaAvisada, novaFaixa: faixaAtual };
}

/** A última cópia remota boa está velha demais (ou nunca houve uma)? */
export function copiaAtrasada(ultimoSucessoEm: number | null, agora: number): boolean {
  return ultimoSucessoEm == null || agora - ultimoSucessoEm > HORAS_ATE_ATRASO * 3_600_000;
}
