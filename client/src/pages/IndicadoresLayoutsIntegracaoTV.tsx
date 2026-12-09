import { useMemo } from "react";
import { useLocation, useSearch } from "wouter";
import { CalendarClock, CheckCircle2, History, Hourglass, PackageCheck, Repeat } from "lucide-react";

import { RankingTVChip } from "@/components/RankingTV";
import {
  BARRA_PRIORIDADE_TV,
  BORDA_ALERTA_TV,
  BORDA_PRIORIDADE_TV,
  BORDA_RECEBIDO_TV,
  BarraControlesTV,
  PainelIncidentesTV,
  PaginaTV,
  PontoTV,
  StatusGeralTV,
  TEMAS_TV,
  TituloTV,
  fs,
  lerTemaTV,
  type StatusTV,
  type TemaTV,
  type TokensTV,
} from "@/components/tv/tvTema";
import { useAgora } from "@/hooks/useAgora";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarDataHoraBr } from "@shared/datas";
import {
  estadoDoLayout,
  formatarContagem,
  intervaloLegivel,
  ordenarLayouts,
  resumoLayouts,
  type EstadoLayout,
  type LayoutIntegracao,
  type SituacaoLayout,
} from "@shared/layoutsIntegracao";
import { nomeDoUsuario, type Recebimento } from "@shared/layoutsRecebimento";

/**
 * **Indicadores → Layouts Integração — Modo TV** (tela cheia, sem a barra global), no padrão do
 * Monitoramento: tema compartilhado `components/tv/tvTema.tsx` (calmo por padrão, cor só na exceção,
 * borda piscante no que está atrasado, dado velho evidente, deriva contra marcação de tela).
 *
 * Um card por layout com a contagem até o próximo acionamento e a barra do que falta; as atrasadas
 * sobem para a faixa de incidentes (a de maior atraso primeiro). Querystring:
 * `?filtro=criticas` (só prioridade crítica) · `?cores=escuro|claro`.
 */

/** Mesmo ritmo da tela do módulo (a 1051 tem cache de 30 s no servidor). */
const REFRESH_MS = 60_000;
/** Foto mais velha que isto = dado desatualizado (2 leituras perdidas + folga). */
const DESATUALIZADO_MS = 3 * 60_000;

const STATUS_TV: Record<SituacaoLayout, StatusTV> = {
  em_dia: "ok",
  em_risco: "atencao",
  atrasada: "falha",
  sem_agendamento: "neutro",
};

const ROTULO: Record<SituacaoLayout, string> = {
  em_dia: "Normal",
  em_risco: "Em risco",
  atrasada: "Atrasada",
  sem_agendamento: "Sem agendamento",
};

export type Filtro = "todos" | "criticas";

function lerParams(search: string): { filtro: Filtro; tema: TemaTV } {
  const p = new URLSearchParams(search);
  return { filtro: p.get("filtro") === "criticas" ? "criticas" : "todos", tema: lerTemaTV(search) };
}

/** Colunas que fazem a grade inteira caber no telão sem rolagem (proporção ~16:9). "Só críticas" fixa 4 por linha (pedido do negócio). */
const colunasPara = (n: number) => Math.min(8, Math.max(3, Math.ceil(Math.sqrt(n * 1.8))));

/** "28/10/2026 17:51" → "17:51" (hoje) ou "28/10 17:51". */
function horaCurta(ms: number | null, agora: number): string {
  const d = formatarDataHoraBr(ms);
  if (d === "—") return d;
  return d.slice(0, 10) === formatarDataHoraBr(agora).slice(0, 10)
    ? d.slice(11, 16)
    : `${d.slice(0, 5)} ${d.slice(11, 16)}`;
}

function CardLayout({
  t,
  layout,
  estado,
  recebimento,
  agora,
  detalhado = false,
}: {
  t: TokensTV;
  layout: LayoutIntegracao;
  estado: EstadoLayout;
  recebimento?: Recebimento;
  agora: number;
  /**
   * Card COMPLETO, com tudo o que o card da tela do módulo mostra (situação escrita, rótulo da
   * contagem, percentual, próxima por extenso, recebido por quem, última execução e intervalo). Usado
   * em "Só críticas", que tem poucos cards e espaço sobrando; na grade de todos, o card fica compacto.
   */
  detalhado?: boolean;
}) {
  const s = t.status[STATUS_TV[estado.situacao]];
  const atrasada = estado.situacao === "atrasada";
  const critica = layout.prioridade.nivel >= 5;
  const restante = estado.progresso == null ? null : 1 - estado.progresso;
  const recebido = recebimento?.situacao === "recebido" ? recebimento : null;
  const fsLinha = fs(1.35, 1.7, 10, 26);
  /* Linhas na cor da situação (verde quando em dia): maiores que o resto, são as que se leem de longe. */
  const fsVerde = fs(2, 2.4, 13, 38);
  if (detalhado) {
    const aguardando = recebimento?.situacao === "aguardando" ? recebimento : null;
    return (
      <div
        className={cn(
          "flex min-w-0 flex-col justify-between gap-[1vh] rounded-xl border px-[1.2vw] py-[1.4vh]",
          t.superficie,
          s.card,
          atrasada ? BORDA_ALERTA_TV : recebido ? BORDA_RECEBIDO_TV : critica && BORDA_PRIORIDADE_TV,
        )}
      >
        <div className="flex min-w-0 items-start gap-[0.6vw]">
          <div className="min-w-0 flex-1">
            <p
              className={cn("truncate font-semibold leading-tight", t.forte)}
              style={{ fontSize: fs(2.3, 2.6, 14, 44) }}
              title={layout.nome}
            >
              {layout.nome}
            </p>
            {critica && (
              <span
                className="mt-[0.4vh] inline-block rounded bg-red-600 px-[0.5vw] font-semibold uppercase leading-snug text-white"
                style={{ fontSize: fs(1.1, 1.3, 9, 18) }}
              >
                Crítica
              </span>
            )}
          </div>
          <span
            className={cn("flex shrink-0 items-center gap-[0.4vw] font-semibold", s.texto)}
            style={{ fontSize: fsVerde }}
          >
            <PontoTV classe={s.ponto} respira={atrasada} />
            {layout.reenvio ? "Reenvio solicitado" : ROTULO[estado.situacao]}
          </span>
        </div>

        <div className="space-y-[0.6vh]">
          <p className={t.fraco} style={{ fontSize: fs(1.2, 1.5, 9, 22) }}>
            {atrasada
              ? "Atrasada há"
              : estado.situacao === "sem_agendamento"
                ? "Sem agendamento"
                : "Próxima execução em"}
          </p>
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span
              className={cn(
                "font-mono font-semibold tabular-nums leading-none",
                atrasada ? s.texto : t.forte,
              )}
              style={{ fontSize: fs(3.6, 4, 20, 72) }}
            >
              {estado.ms == null ? "—" : formatarContagem(estado.ms)}
            </span>
            {recebido && (
              <CheckCircle2
                className={cn("h-[4.5vh] w-[4.5vh] shrink-0", t.status.ok.texto)}
                strokeWidth={2.5}
                aria-label="Recebido pelo cliente"
              />
            )}
          </div>
          {restante != null && (
            <div className="flex items-center gap-[0.6vw]">
              <div className={cn("h-[0.8vh] min-h-[4px] flex-1 overflow-hidden rounded-full", t.trilho)}>
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-1000",
                    critica && !recebido ? BARRA_PRIORIDADE_TV : s.barra,
                  )}
                  style={{ width: `${restante * 100}%` }}
                />
              </div>
              <span className={cn("shrink-0 tabular-nums", t.fraco)} style={{ fontSize: fs(1.2, 1.5, 9, 22) }}>
                {Math.round(restante * 100)}%
              </span>
            </div>
          )}
        </div>

        <div
          className={cn("flex min-w-0 items-center justify-between gap-2 font-semibold", s.texto)}
          style={{ fontSize: fsVerde }}
        >
          <span className="flex items-center gap-[0.4vw]">
            <CalendarClock className="h-[1em] w-[1em] shrink-0" /> Próxima
          </span>
          <span className="truncate tabular-nums">
            {estado.situacao === "sem_agendamento" ? "—" : formatarDataHoraBr(layout.proximaEm)}
          </span>
        </div>

        {(recebido || aguardando) && (
          /* Duas linhas: quem buscou em cima e, embaixo, a HORA em fonte grande — é o número que se
             procura de longe nos cards críticos. */
          <div
            className={cn(
              "flex min-w-0 flex-col gap-[0.4vh] rounded-lg px-[0.8vw] py-[0.8vh] font-semibold leading-tight",
              recebido ? t.status.ok.texto : t.status.atencao.texto,
            )}
            style={{ backgroundColor: "color-mix(in srgb, currentColor 14%, transparent)" }}
          >
            <span className="flex min-w-0 items-center gap-[0.5vw]" style={{ fontSize: fs(2.2, 2.6, 14, 42) }}>
              {recebido ? (
                <PackageCheck className="h-[1.2em] w-[1.2em] shrink-0" strokeWidth={2.5} />
              ) : (
                <Hourglass className="h-[1.2em] w-[1.2em] shrink-0" strokeWidth={2.5} />
              )}
              <span className="truncate">
                {recebido ? `Recebido por ${nomeDoUsuario(recebido.usuario ?? "")}` : "Aguardando o cliente"}
              </span>
            </span>
            {recebido?.em != null && (
              <span
                className="font-bold tabular-nums leading-none"
                style={{ fontSize: fs(6, 6.5, 32, 120) }}
              >
                {horaCurta(recebido.em, agora)}
              </span>
            )}
          </div>
        )}

        <div
          className={cn("flex min-w-0 flex-wrap items-center justify-between gap-x-[1vw] border-t pt-[0.8vh]", t.fraco)}
          style={{ fontSize: fsLinha, borderColor: "color-mix(in srgb, currentColor 25%, transparent)" }}
        >
          <span className="flex min-w-0 items-center gap-[0.4vw] truncate">
            <History className="h-[1em] w-[1em] shrink-0" /> {layout.reenvio ? "Última vista" : "Última execução"}
            <span className={cn("font-semibold tabular-nums", t.forte)}>{horaCurta(layout.ultimaEm, agora)}</span>
          </span>
          <span className="flex shrink-0 items-center gap-[0.4vw]">
            <Repeat className="h-[1em] w-[1em]" /> {intervaloLegivel(layout.intervaloMin)}
          </span>
        </div>
      </div>
    );
  }
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col justify-between gap-[0.6vh] rounded-xl border px-[1vw] py-[1vh]",
        t.superficie,
        s.card,
        /* Atrasada = vermelho piscante (mais urgente); recebido pelo cliente = verde pulsante; crítica em
           dia ainda sem recebido = laranja pulsante (pedidos do negócio). */
        atrasada ? BORDA_ALERTA_TV : recebido ? BORDA_RECEBIDO_TV : critica && BORDA_PRIORIDADE_TV,
      )}
    >
      <div className="flex min-w-0 items-center gap-[0.5vw]">
        <p
          className={cn("min-w-0 flex-1 truncate font-medium leading-tight", t.forte)}
          style={{ fontSize: fs(1.7, 2, 12, 34) }}
          title={layout.nome}
        >
          {layout.nome}
        </p>
        {critica && (
          <span
            className={cn(
              "shrink-0 rounded border px-[0.4vw] font-semibold uppercase leading-tight",
              t.suave,
            )}
            style={{ fontSize: fs(1, 1.2, 8, 16), borderColor: "currentColor" }}
          >
            Crítica
          </span>
        )}
        <PontoTV classe={s.ponto} respira={atrasada} />
      </div>

      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <span
          className={cn(
            "font-mono font-semibold tabular-nums leading-none",
            atrasada ? s.texto : t.forte,
          )}
          style={{ fontSize: fs(2.6, 3, 16, 52) }}
        >
          {estado.ms == null ? "—" : formatarContagem(estado.ms)}
        </span>
        {estado.situacao !== "em_dia" && (
          <span
            className={cn("shrink-0 font-semibold", s.texto)}
            style={{ fontSize: fs(1.2, 1.5, 9, 22) }}
          >
            {layout.reenvio ? "reenvio" : atrasada ? "atrasada" : ROTULO[estado.situacao]}
          </span>
        )}
      </div>

      {restante != null && (
        <div className={cn("h-[0.5vh] min-h-[3px] overflow-hidden rounded-full", t.trilho)}>
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-1000",
              critica && !recebido ? BARRA_PRIORIDADE_TV : s.barra,
            )}
            style={{ width: `${restante * 100}%` }}
          />
        </div>
      )}

      {/* Crítica recebida: o recebido vira faixa própria, grande e com a hora — é o que se procura
          de longe nesses cards. Fundo = a própria cor do status a 14%, para valer nos dois temas. */}
      {critica && recebido && (
        <div
          className={cn(
            "flex min-w-0 items-center gap-[0.5vw] rounded-lg px-[0.6vw] py-[0.4vh] font-semibold leading-tight",
            t.status.ok.texto,
          )}
          style={{
            fontSize: fs(1.9, 2.3, 12, 36),
            backgroundColor: "color-mix(in srgb, currentColor 14%, transparent)",
          }}
          title={`Recebido por ${nomeDoUsuario(recebido.usuario ?? "")}`}
        >
          <CheckCircle2 className="h-[1.2em] w-[1.2em] shrink-0" strokeWidth={2.5} />
          <span className="truncate">Recebido</span>
          {recebido.em != null && (
            <span className="ml-auto shrink-0 tabular-nums">{horaCurta(recebido.em, agora)}</span>
          )}
        </div>
      )}

      <div
        className={cn("flex min-w-0 items-center justify-between gap-2", t.fraco)}
        style={{ fontSize: fs(1.2, 1.5, 9, 22) }}
      >
        <span className="flex min-w-0 items-center gap-1 truncate">
          <CalendarClock className="h-[1em] w-[1em] shrink-0" />
          {estado.situacao === "sem_agendamento"
            ? "sem agendamento"
            : horaCurta(layout.proximaEm, agora)}
        </span>
        {recebido && !critica && (
          <span
            className={cn("flex shrink-0 items-center gap-1 font-medium", t.status.ok.texto)}
            title={`Recebido por ${nomeDoUsuario(recebido.usuario ?? "")}`}
          >
            <CheckCircle2 className="h-[1em] w-[1em]" /> recebido
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * `embedded` = dentro do player do Monitor TV: sem barra de controles (o "Sair" tiraria a TV da
 * playlist) e com a configuração padrão — a URL ali é a do `/monitor`, não a deste painel. Por isso
 * o filtro chega por prop (`filtroEmbutido`): cada visão é um painel próprio do Monitor TV.
 */
export default function IndicadoresLayoutsIntegracaoTV({
  embedded = false,
  filtroEmbutido = "todos",
}: {
  embedded?: boolean;
  filtroEmbutido?: Filtro;
}) {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const { filtro, tema } = useMemo(
    () => (embedded ? { ...lerParams(""), filtro: filtroEmbutido } : lerParams(search)),
    [embedded, filtroEmbutido, search],
  );
  const t = TEMAS_TV[tema];
  const agora = useAgora(1000);

  const setParams = (p: Partial<{ filtro: Filtro; tema: TemaTV }>) => {
    const f = p.filtro ?? filtro;
    const c = p.tema ?? tema;
    const q = new URLSearchParams();
    if (f !== "todos") q.set("filtro", f);
    if (c !== "escuro") q.set("cores", c);
    setLocation(`/indicadores/layouts-integracao/painel${q.size ? `?${q}` : ""}`);
  };

  const query = trpc.indicadores.getLayoutsIntegracao.useQuery(undefined, {
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: true,
    staleTime: REFRESH_MS,
  });
  const recebimentos =
    trpc.indicadores.getLayoutsRecebimento.useQuery(undefined, {
      refetchInterval: REFRESH_MS,
      refetchIntervalInBackground: true,
      staleTime: REFRESH_MS,
    }).data ?? {};

  const todos = useMemo(() => query.data?.layouts ?? [], [query.data]);
  /* A ordem depende do tempo (quem atrasa sobe), por isso é refeita a cada segundo — são ~40 itens. */
  const visiveis = ordenarLayouts(
    filtro === "criticas" ? todos.filter((l) => l.prioridade.nivel >= 5) : todos,
    agora,
  );
  const resumo = resumoLayouts(visiveis, agora);
  const atrasadas = visiveis
    .map((l) => ({ l, e: estadoDoLayout(l, agora) }))
    .filter(({ e }) => e.situacao === "atrasada")
    .sort((a, b) => (b.e.ms ?? 0) - (a.e.ms ?? 0));

  const buscadoEm = query.data?.buscadoEm ?? null;
  const desatualizado = buscadoEm != null && agora - buscadoEm > DESATUALIZADO_MS;

  return (
    <PaginaTV t={t}>
      <BarraControlesTV
        embedded={embedded}
        onSair={() => setLocation("/indicadores/layouts-integracao")}
        tema={tema}
        onTema={(c) => setParams({ tema: c })}
      >
        <RankingTVChip ativo={filtro === "todos"} onClick={() => setParams({ filtro: "todos" })}>
          Todos
        </RankingTVChip>
        <RankingTVChip
          ativo={filtro === "criticas"}
          onClick={() => setParams({ filtro: "criticas" })}
        >
          Só críticas
        </RankingTVChip>
      </BarraControlesTV>

      <header
        className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 sm:px-12"
        style={{ paddingTop: "clamp(28px, 4vh, 80px)", paddingBottom: "1.6vh" }}
      >
        <TituloTV
          t={t}
          sobre="Indicadores"
          titulo="Layouts Integração"
          sub={
            resumo.proximaEm != null
              ? `Próxima atualização em ${formatarContagem(resumo.proximaEm - agora)}`
              : filtro === "criticas"
                ? "Só prioridade crítica"
                : undefined
          }
        />
        <div className="flex flex-wrap items-center gap-x-[1.6vw] gap-y-2">
          {resumo.total > 0 && (
            <StatusGeralTV
              t={t}
              incidentes={resumo.atrasadas}
              textoOk="Todos os layouts em dia"
              textoIncidente={
                resumo.atrasadas === 1
                  ? "1 layout atrasado"
                  : `${resumo.atrasadas} layouts atrasados`
              }
              desatualizadoHa={
                desatualizado ? formatarContagem(agora - (buscadoEm ?? agora)) : null
              }
            />
          )}
          <div className={cn("tabular-nums", t.suave)} style={{ fontSize: fs(1.6, 2, 12, 30) }}>
            <span className={cn("font-semibold", t.forte)}>{resumo.emDia}</span> em dia
            <span className="mx-[0.6vw] opacity-40">·</span>
            <span
              className={cn("font-semibold", resumo.emRisco ? t.status.atencao.texto : t.forte)}
            >
              {resumo.emRisco}
            </span>{" "}
            em risco
            <span className="mx-[0.6vw] opacity-40">·</span>
            <span
              className={cn("font-semibold", resumo.atrasadas ? t.status.falha.texto : t.forte)}
            >
              {resumo.atrasadas}
            </span>{" "}
            {resumo.atrasadas === 1 ? "atrasado" : "atrasados"}
          </div>
          <div className="text-right">
            <p
              className={cn("font-medium tabular-nums leading-none", t.forte)}
              style={{ fontSize: fs(2.8, 3.4, 18, 52) }}
            >
              {formatarDataHoraBr(agora).slice(11, 16)}
            </p>
            {buscadoEm != null && (
              <p className={t.fraco} style={{ fontSize: fs(1.2, 1.5, 10, 20) }}>
                lido às {formatarDataHoraBr(buscadoEm).slice(11)}
              </p>
            )}
          </div>
        </div>
      </header>

      <main
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-[1.6vh] overflow-y-auto px-6 pb-[2.4vh] transition-opacity sm:overflow-hidden sm:px-12",
          desatualizado && "opacity-60",
        )}
      >
        {atrasadas.length > 0 && (
          <PainelIncidentesTV
            t={t}
            titulo={
              atrasadas.length === 1 ? "1 layout atrasado" : `${atrasadas.length} layouts atrasados`
            }
            linhas={atrasadas.map(({ l, e }) => ({
              chave: l.chave,
              nome: l.nome,
              detalhe: l.prioridade.nivel >= 5 ? "Crítica" : undefined,
              texto: `há ${formatarContagem(e.ms ?? 0)}`,
              quando: `próxima era ${horaCurta(l.proximaEm, agora)}`,
            }))}
          />
        )}
        {query.isError && !query.data && (
          <p
            className={cn("rounded-xl border p-4 text-center", t.superficie, t.suave)}
            style={{ fontSize: fs(2, 3, 14, 36) }}
          >
            {query.error.message}
          </p>
        )}
        {visiveis.length > 0 && (
          <div
            className="grid min-h-0 flex-1 auto-rows-fr gap-[1vh] grid-cols-1 sm:[grid-template-columns:var(--cols)]"
            style={{
              ["--cols" as string]: `repeat(${filtro === "criticas" ? 4 : colunasPara(visiveis.length)}, minmax(0, 1fr))`,
            }}
          >
            {visiveis.map((l) => (
              <CardLayout
                key={l.chave}
                t={t}
                layout={l}
                estado={estadoDoLayout(l, agora)}
                recebimento={recebimentos[l.chave]}
                detalhado={filtro === "criticas"}
                agora={agora}
              />
            ))}
          </div>
        )}
      </main>
    </PaginaTV>
  );
}
