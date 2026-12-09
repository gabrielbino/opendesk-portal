import { Clock, Globe, Mail, Server, Wifi } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatarDataHoraBr } from "@shared/datas";
import {
  uptimeLegivel,
  type SituacaoInfra,
  type StatusAntena,
  type StatusMonitor,
  dataHoraCurta,
  duracaoCurta,
  textoDaParada,
  type InicioParada,
} from "@shared/infraestrutura";

/**
 * Aparência de cada situação do monitoramento — registro ÚNICO para cards, seções e KPIs, na
 * paleta contextual do portal (verde ok · âmbar atenção · vermelho falha · cinza sem dados).
 */
export const ESTILO_INFRA: Record<
  SituacaoInfra,
  {
    rotulo: string;
    faixa: string;
    texto: string;
    selo: string;
    ponto: string;
    icone: string;
    fundo?: string;
  }
> = {
  ok: {
    rotulo: "OK",
    faixa: "border-l-emerald-500",
    texto: "text-emerald-700 dark:text-emerald-400",
    selo: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
    ponto: "bg-emerald-500",
    icone: "bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-400",
    /* Verde bem claro no card inteiro (pedido do negócio): o que está UP/OK se lê pela cor. */
    fundo: "bg-emerald-50/70 dark:bg-emerald-950/20",
  },
  atencao: {
    rotulo: "Atenção",
    faixa: "border-l-amber-500",
    texto: "text-amber-700 dark:text-amber-400",
    selo: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
    ponto: "bg-amber-500",
    icone: "bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400",
  },
  falha: {
    rotulo: "Falha",
    faixa: "border-l-red-500",
    texto: "text-red-600 dark:text-red-400",
    selo: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300",
    ponto: "bg-red-500",
    icone: "bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400",
    fundo: "bg-red-50/50 dark:bg-red-950/20",
  },
  sem_dados: {
    rotulo: "Sem dados",
    faixa: "border-l-slate-400",
    texto: "text-slate-500 dark:text-slate-400",
    selo: "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300",
    ponto: "bg-slate-400",
    icone: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
  },
};

/** Selo com o TEXTO do Grafana (OK, Parado, DOWN…) na cor da situação; o ponto pulsa na falha. */
function Selo({ situacao, texto }: { situacao: SituacaoInfra; texto: string }) {
  /* OK/UP não leva selo (pedido do negócio): o fundo verde já diz; o selo fica para o que exige olhar. */
  if (situacao === "ok") return null;
  const e = ESTILO_INFRA[situacao];
  return (
    <span
      className={cn(
        /* Selo grande (pedido do negócio): é a leitura de longe — UP/OK/Parado bate o olho no telão. */
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-sm font-bold leading-none",
        e.selo,
      )}
    >
      <span
        className={cn("h-2 w-2 rounded-full", e.ponto, situacao === "falha" && "animate-pulse")}
      />
      {texto}
    </span>
  );
}

function iconeDoMonitor(m: StatusMonitor) {
  if (/link|operadora|interface/i.test(m.item) || /link/i.test(m.secao)) return Globe;
  if (/e-?mail/i.test(m.nome)) return Mail;
  return Server;
}

/** "Fora desde 28/10 14:30 · há 1 d 2 h" — o horário que o Zabbix mostra (histórico do item). */
function LinhaParada({ inicio }: { inicio: InicioParada | null }) {
  if (!inicio) return null;
  return (
    <p
      className="flex items-center gap-1.5 rounded-md bg-red-100/80 px-2 py-1 text-xs font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300"
      title={
        inicio.semLeitura
          ? "Última leitura recebida pelo Zabbix"
          : "Início da parada pelo histórico do Zabbix"
      }
    >
      <Clock className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate tabular-nums">{textoDaParada(inicio, Date.now())}</span>
    </p>
  );
}

/** Célula "Fora desde" da visão em linhas. */
function CelulaParada({ inicio }: { inicio: InicioParada | null }) {
  if (!inicio) return <span className="text-muted-foreground">—</span>;
  const agora = Date.now();
  return (
    <span
      className="whitespace-nowrap font-semibold tabular-nums text-red-700 dark:text-red-300"
      title={textoDaParada(inicio, agora)}
    >
      {inicio.antesDe ? `há mais de ${duracaoCurta(agora - inicio.em)}` : dataHoraCurta(inicio.em)}
      {!inicio.antesDe && (
        <span className="font-normal text-muted-foreground">
          {" "}
          · há {duracaoCurta(agora - inicio.em)}
        </span>
      )}
    </span>
  );
}

const CARTAO = "flex min-w-0 flex-col gap-2 rounded-xl border border-l-4 bg-card p-3.5 shadow-sm";

/** Card de um quadro do painel principal (link ou serviço). */
export function MonitorCard({ monitor }: { monitor: StatusMonitor }) {
  const e = ESTILO_INFRA[monitor.situacao];
  const Icone = iconeDoMonitor(monitor);
  return (
    <article className={cn(CARTAO, e.faixa, e.fundo)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
              e.icone,
            )}
          >
            <Icone className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold leading-tight" title={monitor.nome}>
              {monitor.nome}
            </h3>
            <p
              className="truncate text-[11px] text-muted-foreground"
              title={`${monitor.host} · ${monitor.item}`}
            >
              {monitor.host}
            </p>
          </div>
        </div>
        <Selo situacao={monitor.situacao} texto={monitor.texto ?? e.rotulo} />
      </div>
      <LinhaParada inicio={monitor.inicioParada} />
      <p className="truncate text-[11px] text-muted-foreground" title={monitor.item}>
        {monitor.item}
        {monitor.em != null && (
          <span className="tabular-nums">
            {" "}
            · lido às {formatarDataHoraBr(monitor.em).slice(11)}
          </span>
        )}
      </p>
    </article>
  );
}

function Dado({ rotulo, valor, alerta }: { rotulo: string; valor: string; alerta?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">{rotulo}</dt>
      <dd
        className={cn(
          "truncate text-sm font-semibold tabular-nums",
          alerta && "text-red-600 dark:text-red-400",
        )}
      >
        {valor}
      </dd>
    </div>
  );
}

function textoDaAntena(a: StatusAntena): string {
  if (a.ping == null) return "Sem dados";
  if (!a.ping) return "Fora do ar";
  return a.snmp === false ? "Sem SNMP" : "Online";
}

/** Card de uma antena Wi-Fi: ping/SNMP no selo, latência, perda e tempo ligado. */
export function AntenaCard({ antena }: { antena: StatusAntena }) {
  const e = ESTILO_INFRA[antena.situacao];
  const texto = textoDaAntena(antena);
  return (
    <article className={cn(CARTAO, e.faixa, e.fundo)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
              e.icone,
            )}
          >
            <Wifi className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold leading-tight" title={antena.host}>
              {antena.nome}
            </h3>
            <p className="truncate text-[11px] text-muted-foreground">{antena.host}</p>
          </div>
        </div>
        <Selo situacao={antena.situacao} texto={texto} />
      </div>
      <LinhaParada inicio={antena.inicioParada} />
      <dl className="grid grid-cols-3 gap-2 border-t pt-2">
        <Dado
          rotulo="Latência"
          valor={
            antena.latenciaMs == null || !antena.ping
              ? "—"
              : `${antena.latenciaMs.toLocaleString("pt-BR")} ms`
          }
        />
        <Dado
          rotulo="Perda"
          valor={antena.perdaPc == null ? "—" : `${Math.round(antena.perdaPc)}%`}
          alerta={(antena.perdaPc ?? 0) > 0}
        />
        <Dado rotulo="Ligada há" valor={antena.ping ? uptimeLegivel(antena.uptimeSeg) : "—"} />
      </dl>
    </article>
  );
}

/* ───────────────────────────── Visão em LINHAS (mesmas peças) ───────────────────────────── */

const TH = "px-3 py-2.5 text-left text-xs font-semibold text-muted-foreground";
const TABELA = "overflow-x-auto rounded-xl border bg-card shadow-sm";

/** Linhas de um grupo do painel principal (links ou serviços), na mesma cor dos cards. */
export function MonitoresLinhas({ monitores }: { monitores: StatusMonitor[] }) {
  return (
    <div className={TABELA}>
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead>
          <tr className="border-b bg-muted/40">
            <th className={cn(TH, "pl-4")}>Nome</th>
            <th className={TH}>Situação</th>
            <th className={TH}>Fora desde</th>
            <th className={TH}>Host</th>
            <th className={TH}>Item</th>
            <th className={cn(TH, "pr-4 text-right")}>Lido às</th>
          </tr>
        </thead>
        <tbody>
          {monitores.map((m) => {
            const e = ESTILO_INFRA[m.situacao];
            const Icone = iconeDoMonitor(m);
            return (
              <tr
                key={m.id}
                className={cn("border-b border-l-4 last:border-b-0", e.faixa, e.fundo)}
              >
                <td className="py-2.5 pl-4 pr-3">
                  <span className="flex min-w-0 items-center gap-2 font-semibold">
                    <Icone className={cn("h-4 w-4 shrink-0", e.texto)} />
                    <span className="max-w-[260px] truncate" title={m.nome}>
                      {m.nome}
                    </span>
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <Selo situacao={m.situacao} texto={m.texto ?? e.rotulo} />
                </td>
                <td className="px-3 py-2.5 text-xs">
                  <CelulaParada inicio={m.inicioParada} />
                </td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">{m.host}</td>
                <td
                  className="max-w-[260px] truncate px-3 py-2.5 text-xs text-muted-foreground"
                  title={m.item}
                >
                  {m.item}
                </td>
                <td className="py-2.5 pl-3 pr-4 text-right text-xs tabular-nums text-muted-foreground">
                  {m.em != null ? formatarDataHoraBr(m.em).slice(11) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Linhas das antenas Wi-Fi. */
export function AntenasLinhas({ antenas }: { antenas: StatusAntena[] }) {
  return (
    <div className={TABELA}>
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead>
          <tr className="border-b bg-muted/40">
            <th className={cn(TH, "pl-4")}>Antena</th>
            <th className={TH}>Situação</th>
            <th className={TH}>Fora desde</th>
            <th className={TH}>Host</th>
            <th className={cn(TH, "text-right")}>Latência</th>
            <th className={cn(TH, "text-right")}>Perda</th>
            <th className={cn(TH, "pr-4 text-right")}>Ligada há</th>
          </tr>
        </thead>
        <tbody>
          {antenas.map((a) => {
            const e = ESTILO_INFRA[a.situacao];
            return (
              <tr
                key={a.host}
                className={cn("border-b border-l-4 last:border-b-0", e.faixa, e.fundo)}
              >
                <td className="py-2.5 pl-4 pr-3">
                  <span className="flex items-center gap-2 font-semibold">
                    <Wifi className={cn("h-4 w-4 shrink-0", e.texto)} />
                    {a.nome}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <Selo situacao={a.situacao} texto={textoDaAntena(a)} />
                </td>
                <td className="px-3 py-2.5 text-xs">
                  <CelulaParada inicio={a.inicioParada} />
                </td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">{a.host}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {a.latenciaMs == null || !a.ping
                    ? "—"
                    : `${a.latenciaMs.toLocaleString("pt-BR")} ms`}
                </td>
                <td
                  className={cn(
                    "px-3 py-2.5 text-right tabular-nums",
                    (a.perdaPc ?? 0) > 0 && "font-semibold text-red-600 dark:text-red-400",
                  )}
                >
                  {a.perdaPc == null ? "—" : `${Math.round(a.perdaPc)}%`}
                </td>
                <td className="py-2.5 pl-3 pr-4 text-right tabular-nums">
                  {a.ping ? uptimeLegivel(a.uptimeSeg) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
