import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";

import GraficosDisponibilidade, {
  type AparenciaTV,
} from "@/components/infraestrutura/GraficosDisponibilidade";
import { RankingTVChip } from "@/components/RankingTV";
import {
  BarraControlesTV,
  PaginaTV,
  StatusGeralTV,
  TEMAS_TV,
  TituloTV,
  fs,
  lerTemaTV,
  type TemaTV,
  type TokensTV,
} from "@/components/tv/tvTema";
import { useAgora } from "@/hooks/useAgora";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarDataHoraBr } from "@shared/datas";
import { dataHoraCurta, duracaoCurta } from "@shared/infraestrutura";
import {
  PERIODOS_HISTORICO,
  disponibilidadePorDia,
  estatisticas,
  formatarDisponibilidade,
  type PeriodoHistorico,
} from "@shared/infraestruturaHistorico";

/**
 * **Administração → Monitoramento → Estatísticas — Modo TV** (tela cheia, sem a barra global), no
 * tema do telão (`components/tv/tvTema.tsx`). Os MESMOS números e gráficos da modal de Estatísticas
 * (regras puras de `shared/infraestruturaHistorico.ts`, `GraficosDisponibilidade` com a aparência do
 * telão), em cartões grandes e com o gráfico ocupando o resto da tela.
 *
 * Querystring (o link pode ser fixado no telão): `?dias=7|30|90` · `?visao=diario|falha|item` ·
 * `?rotacao=N` (alterna as três visões a cada N s) · `?cores=escuro|claro`.
 */

type Visao = "diario" | "falha" | "item";
const VISOES: Visao[] = ["diario", "falha", "item"];
const ROTULO_VISAO: Record<Visao, string> = {
  diario: "Diário",
  falha: "Por falha",
  item: "Por item",
};
const REFRESH_MS = 2 * 60_000;
/** O job grava a cada 2 min; sem rodada há mais que isto, o histórico está parado. */
const PARADO_MS = 6 * 60_000;

function lerParams(search: string) {
  const p = new URLSearchParams(search);
  const d = Number(p.get("dias"));
  const v = p.get("visao");
  return {
    dias: ((PERIODOS_HISTORICO as readonly number[]).includes(d) ? d : 30) as PeriodoHistorico,
    visao: (v === "falha" || v === "item" ? v : "diario") as Visao,
    rotacao: Math.max(0, Number(p.get("rotacao")) || 0),
    tema: lerTemaTV(search),
  };
}

/** Fonte dos eixos proporcional à altura da tela (o telão lê de longe). */
function useFonteDoTelao(): number {
  const calcular = () => Math.round(Math.min(26, Math.max(12, window.innerHeight * 0.017)));
  const [fonte, setFonte] = useState(calcular);
  useEffect(() => {
    const aoMudar = () => setFonte(calcular());
    window.addEventListener("resize", aoMudar);
    return () => window.removeEventListener("resize", aoMudar);
  }, []);
  return fonte;
}

function CartaoTV({
  t,
  rotulo,
  valor,
  sub,
  cor,
}: {
  t: TokensTV;
  rotulo: string;
  valor: string;
  sub: string;
  cor?: string;
}) {
  return (
    <div className={cn("min-w-0 rounded-xl border px-[1.2vw] py-[1.2vh]", t.superficie)}>
      <p
        className={cn("font-semibold uppercase tracking-[0.12em]", t.suave)}
        style={{ fontSize: fs(1.4, 1.8, 11, 26) }}
      >
        {rotulo}
      </p>
      <p
        className={cn(
          "mt-[0.3vh] truncate font-semibold tabular-nums leading-tight",
          cor ?? t.forte,
        )}
        style={{ fontSize: fs(4.2, 5, 22, 80) }}
      >
        {valor}
      </p>
      <p className={cn("truncate", t.fraco)} style={{ fontSize: fs(1.4, 1.8, 10, 24) }}>
        {sub}
      </p>
    </div>
  );
}

/**
 * `embedded` = dentro do player do Monitor TV: sem barra de controles (o "Sair" tiraria a TV da
 * playlist) e com a configuração padrão — a URL ali é a do `/monitor`, não a deste painel.
 */
export default function InfraestruturaEstatisticasTV({ embedded = false }: { embedded?: boolean }) {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const { dias, visao: visaoUrl, rotacao, tema } = useMemo(
    () => lerParams(embedded ? "" : search),
    [embedded, search],
  );
  const t = TEMAS_TV[tema];
  const agora = useAgora(1000);
  const fonte = useFonteDoTelao();

  const setParams = (
    p: Partial<{ dias: PeriodoHistorico; visao: Visao; rotacao: number; tema: TemaTV }>,
  ) => {
    const q = new URLSearchParams();
    const d = p.dias ?? dias;
    const v = p.visao ?? visaoUrl;
    const r = p.rotacao ?? rotacao;
    const c = p.tema ?? tema;
    if (d !== 30) q.set("dias", String(d));
    if (v !== "diario") q.set("visao", v);
    if (r > 0) q.set("rotacao", String(r));
    if (c !== "escuro") q.set("cores", c);
    setLocation(`/admin/monitoramento/estatisticas/painel${q.size ? `?${q}` : ""}`);
  };

  /* Rotação: Diário → Por falha → Por item, sem mexer na URL (o link fixado no telão não muda). */
  const [fase, setFase] = useState(0);
  useEffect(() => {
    if (!rotacao) return;
    const id = setInterval(() => setFase((f) => f + 1), rotacao * 1000);
    return () => clearInterval(id);
  }, [rotacao]);
  const visao: Visao = rotacao ? VISOES[fase % VISOES.length] : visaoUrl;

  const historico = trpc.infraestrutura.historico.useQuery(
    { dias },
    { refetchInterval: REFRESH_MS, refetchIntervalInBackground: true, staleTime: REFRESH_MS },
  );
  /* Catálogo (itens monitorados hoje): quem não falhou entra com 100% na média. */
  const monitoramento = trpc.infraestrutura.monitoramento.useQuery(undefined, {
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: true,
    staleTime: REFRESH_MS,
  });
  const catalogo = useMemo(
    () => [
      ...(monitoramento.data?.monitores ?? []).map((m) => ({
        chave: m.chave,
        nome: m.nome,
        onde: m.host,
        grupo: m.secao || "Serviços",
        tipo: /link/i.test(m.secao) ? ("link" as const) : ("servico" as const),
      })),
      ...(monitoramento.data?.antenas ?? []).map((a) => ({
        chave: a.chave,
        nome: `Antena ${a.nome}`,
        onde: a.host,
        grupo: "Antenas Wi-Fi",
        tipo: "antena" as const,
      })),
    ],
    [monitoramento.data],
  );

  const dados = historico.data;
  const e = useMemo(
    () =>
      dados
        ? estatisticas(dados.incidentes, catalogo, dados.de, dados.ate, dados.inicioHistorico)
        : null,
    [dados, catalogo],
  );
  const serie = useMemo(
    () =>
      dados && e
        ? disponibilidadePorDia(
            dados.incidentes,
            e.porItem.length,
            dados.de,
            dados.ate,
            dados.inicioHistorico,
          )
        : [],
    [dados, e],
  );
  const falhas = useMemo(
    () => (dados?.incidentes ?? []).filter((i) => i.inicioEm <= dados!.ate),
    [dados],
  );

  const parado = dados?.ultimaColeta != null && agora - dados.ultimaColeta > PARADO_MS;
  const aparencia: AparenciaTV = {
    fonte,
    secao: cn("rounded-xl border p-[1.2vh]", t.superficie),
    titulo: cn("!text-[clamp(14px,2.2vh,34px)]", t.forte),
    legenda: cn("!text-[clamp(11px,1.5vh,24px)]", t.suave),
    grafico:
      tema === "escuro"
        ? "[&_.recharts-cartesian-axis-tick_text]:fill-slate-400"
        : "[&_.recharts-cartesian-axis-tick_text]:fill-slate-600",
  };

  return (
    <PaginaTV t={t}>
      <BarraControlesTV
        embedded={embedded}
        onSair={() => setLocation("/admin/monitoramento")}
        tema={tema}
        onTema={(c) => setParams({ tema: c })}
      >
        {PERIODOS_HISTORICO.map((d) => (
          <RankingTVChip key={d} ativo={dias === d} onClick={() => setParams({ dias: d })}>
            {d} dias
          </RankingTVChip>
        ))}
        <span className="mx-1 h-4 w-px bg-slate-700" />
        {VISOES.map((v) => (
          <RankingTVChip
            key={v}
            ativo={!rotacao && visaoUrl === v}
            onClick={() => setParams({ visao: v, rotacao: 0 })}
          >
            {ROTULO_VISAO[v]}
          </RankingTVChip>
        ))}
        <span className="mx-1 h-4 w-px bg-slate-700" />
        <RankingTVChip
          ativo={rotacao > 0}
          onClick={() => setParams({ rotacao: rotacao > 0 ? 0 : 30 })}
        >
          {rotacao > 0 ? "Rotação on" : "Rotação off"}
        </RankingTVChip>
      </BarraControlesTV>

      <header
        className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 sm:px-12"
        style={{ paddingTop: "clamp(28px, 4vh, 80px)", paddingBottom: "1.6vh" }}
      >
        <TituloTV
          t={t}
          sobre="Infraestrutura · Monitoramento"
          titulo="Estatísticas"
          sub={`Últimos ${dias} dias · ${ROTULO_VISAO[visao]}${
            e?.parcial && dados?.inicioHistorico != null
              ? ` · histórico desde ${dataHoraCurta(dados.inicioHistorico)}`
              : ""
          }`}
        />
        <div className="flex flex-wrap items-center gap-x-[1.6vw] gap-y-2">
          {e && (
            <StatusGeralTV
              t={t}
              incidentes={e.emAberto}
              textoOk="Nenhuma falha em aberto"
              textoIncidente={
                e.emAberto === 1 ? "1 falha em aberto" : `${e.emAberto} falhas em aberto`
              }
              desatualizadoHa={
                parado && dados?.ultimaColeta != null
                  ? duracaoCurta(agora - dados.ultimaColeta)
                  : null
              }
            />
          )}
          <p
            className={cn("font-medium tabular-nums leading-none", t.forte)}
            style={{ fontSize: fs(2.8, 3.4, 18, 52) }}
          >
            {formatarDataHoraBr(agora).slice(11, 16)}
          </p>
        </div>
      </header>

      <main
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-[1.6vh] overflow-y-auto px-6 pb-[2.4vh] transition-opacity sm:overflow-hidden sm:px-12",
          parado && "opacity-60",
        )}
      >
        {historico.isError && !dados && (
          <p
            className={cn("rounded-xl border p-4 text-center", t.superficie, t.suave)}
            style={{ fontSize: fs(2, 3, 14, 36) }}
          >
            {historico.error.message}
          </p>
        )}
        {e && (
          <>
            <div className="grid shrink-0 grid-cols-2 gap-[1vh] lg:grid-cols-4">
              <CartaoTV
                t={t}
                rotulo="Falhas"
                valor={String(e.falhas)}
                sub={e.emAberto ? `${e.emAberto} em aberto agora` : "nenhuma em aberto"}
                cor={e.emAberto ? t.status.falha.texto : undefined}
              />
              <CartaoTV
                t={t}
                rotulo="Tempo fora"
                valor={e.foraMs ? duracaoCurta(e.foraMs) : "—"}
                sub="somando todos os itens"
              />
              <CartaoTV
                t={t}
                rotulo="Duração média"
                valor={e.duracaoMediaMs != null ? duracaoCurta(e.duracaoMediaMs) : "—"}
                sub="das falhas já resolvidas"
              />
              <CartaoTV
                t={t}
                rotulo="Disponibilidade"
                valor={formatarDisponibilidade(e.disponibilidade)}
                sub="média dos itens no período"
                cor={
                  e.disponibilidade < 95
                    ? t.status.falha.texto
                    : e.disponibilidade < 99
                      ? t.status.atencao.texto
                      : t.status.ok.texto
                }
              />
            </div>
            <GraficosDisponibilidade
              modo={visao === "item" ? "barras" : visao === "falha" ? "falhas" : "linha"}
              serie={serie}
              porItem={e.porItem}
              falhas={falhas}
              agora={dados!.ate}
              legenda="média de todos os itens"
              tv={aparencia}
            />
          </>
        )}
      </main>
    </PaginaTV>
  );
}
