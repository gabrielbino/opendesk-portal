import { useId, type ComponentType, type ReactNode } from "react";
import { Clock } from "lucide-react";
import { smoothPath } from "@/components/Sparkline";

import { trpc } from "@/lib/trpc";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { emojiRuptura, formatPct, FAIXAS_RUPTURA } from "@/lib/rupturas";
import type { MonitorPanelKey } from "@shared/monitorTv";
import { CORTE_ALTO, taxaCorte } from "@shared/pedidosLayout";
import { valorPorHora, type PontoCurva } from "@shared/indicadoresHistorico";
import { formatarDataHoraBr } from "@shared/datas";
import IndicadoresLayoutsIntegracaoTV from "../IndicadoresLayoutsIntegracaoTV";
import InfraestruturaEstatisticasTV from "../InfraestruturaEstatisticasTV";
import InfraestruturaPainelTV from "../InfraestruturaPainelTV";
import RankingTV, {
  RANKING_REGION_LABEL,
  type RankingRegion,
  type RankingSizing,
} from "@/components/RankingTV";
import SuperestocadosHeaderStats from "./SuperestocadosHeaderStats";

/**
 * Registry dos painéis de TV + suas views embutíveis (fetch + RankingTV).
 * Cada view roda standalone (com controles) ou dentro do player /monitor (embedded).
 * Adicionar um painel novo do backlog = criar a view aqui e registrar em TV_PANELS.
 */

export type TvViewProps = {
  regiao: RankingRegion;
  top: number;
  /** Rotação de região interna (só standalone; no player fica 0). */
  rotacao?: number;
  /** Embutido no player: esconde os controles do RankingTV. */
  embedded?: boolean;
  /** Controles extras na barra (ex.: toggle de visão no painel standalone). */
  extraControls?: ReactNode;
  /** Query params preservados ao trocar região/top (ex.: `{ visao: "produtos" }`). */
  extraQuery?: Record<string, string>;
};

/* ─── Rupturas ─── */
type MarcaRow = {
  fornecedor: string;
  comprador: string | null;
  qtdRuptura: number;
  totalAtivos: number;
  qtdZerados: number;
  pctRuptura: number;
};
function corRiscoTV(pct: number): { text: string; ring: string } {
  // Fundo padrão (slate, igual ao Superestocados) — a cor da faixa fica só no CONTORNO,
  // pra não deixar o ranking "vermelho demais" (pedido do time comercial).
  if (pct > 15) return { text: "text-red-400", ring: "ring-red-500/50" };
  if (pct > 10) return { text: "text-orange-400", ring: "ring-orange-500/50" };
  if (pct > 5) return { text: "text-amber-300", ring: "ring-amber-500/50" };
  return { text: "text-emerald-400", ring: "ring-emerald-500/50" };
}
export function RupturasTVView({ regiao, top, rotacao = 0, embedded = false, extraControls, extraQuery }: TvViewProps) {
  const q = trpc.rupturas.getRanking.useQuery(
    { region: regiao, top },
    { refetchOnWindowFocus: false, staleTime: 60 * 60 * 1000 },
  );
  const rows = (q.data?.marcas ?? []) as MarcaRow[];
  return (
    <RankingTV<MarcaRow>
      title="Ranking de Rupturas"
      subtitle={`${RANKING_REGION_LABEL[regiao]} · Top ${top} marcas mais críticas`}
      regiao={regiao}
      top={top}
      rotacao={rotacao}
      basePath="/rupturas/painel"
      exitPath="/rupturas"
      embedded={embedded}
      extraControls={extraControls}
      extraQuery={extraQuery}
      rows={rows}
      rowKey={(r) => r.fornecedor}
      isLoading={q.isLoading}
      isFetching={q.isFetching}
      ultimaAtualizacaoMs={q.data?.ultimaAtualizacaoMs ?? null}
      refetch={q.refetch}
      emptyMessage="Nenhuma marca em ruptura"
      legend={FAIXAS_RUPTURA.map((l) => (
        <span key={l.key} className="flex items-center gap-1.5">
          <span className="leading-none" style={{ fontSize: "1.5em" }}>{l.emoji}</span>
          {l.label}
        </span>
      ))}
      rowAccent={(row) => {
        const c = corRiscoTV(row.pctRuptura);
        return { ring: c.ring, text: c.text };
      }}
      renderRowContent={(row, _i, s: RankingSizing) => {
        const c = corRiscoTV(row.pctRuptura);
        return (
          <>
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold leading-tight text-white" style={{ fontSize: s.fsName }}>{row.fornecedor}</p>
              <p className="truncate leading-tight text-slate-300" style={{ fontSize: s.fsSub }}>
                {row.comprador ? `Comprador: ${row.comprador}` : "Comprador não atribuído"}
                {" · "}{row.qtdRuptura} de {row.totalAtivos} ativos
                {row.qtdZerados > 0 && <span className="font-semibold text-red-300"> · {row.qtdZerados} zerados</span>}
              </p>
            </div>
            <div className="shrink-0 leading-none" style={{ fontSize: s.fs(0.56, 24, 160) }}>{emojiRuptura(row.pctRuptura)}</div>
            <div className={cn("shrink-0 text-right font-black leading-none tabular-nums", c.text)} style={{ fontSize: s.fsMetric }}>{formatPct(row.pctRuptura)}</div>
          </>
        );
      }}
    />
  );
}

/* ─── Superestocadas ─── */
type RankItem = {
  fornecedor: string;
  excessoReais: number;
  excessoEntradaReais: number;
  tempoMedioDias: number | null;
  acompPct: number | null;
  produtos: number;
};
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
function corAcomp(pct: number | null): string {
  if (pct === null) return "text-slate-400";
  if (pct >= 20) return "text-emerald-400";
  if (pct > 0) return "text-emerald-300";
  if (pct === 0) return "text-slate-300";
  return "text-red-400";
}
function fmtAcomp(pct: number | null): string {
  if (pct === null) return "—";
  const v = Math.round(pct);
  return `${v > 0 ? "↓" : v < 0 ? "↑" : ""}${Math.abs(v)}%`;
}

/**
 * Colunas de excesso da direita: "entrada → %variação → atual" (lê da esquerda p/ direita:
 * quando entrou tinha X, reduziu/cresceu Y%, agora tem Z). A entrada só aparece quando há
 * base (acompPct != null). Reutilizada pelas views de indústrias e produtos.
 */
function MetricaExcesso({ entrada, acompPct, atual, s }: { entrada: number | null; acompPct: number | null; atual: number; s: RankingSizing }) {
  return (
    <>
      {acompPct !== null && entrada !== null && (
        <div className="shrink-0 text-right leading-tight">
          <div className="uppercase tracking-wide text-slate-500" style={{ fontSize: s.fsSub }}>entrada</div>
          <div className="font-semibold tabular-nums text-slate-300" style={{ fontSize: s.fs(0.3, 12, 64) }}>{brl.format(Math.round(entrada))}</div>
        </div>
      )}
      <div className={cn("shrink-0 text-right font-black leading-none tabular-nums", corAcomp(acompPct))} style={{ fontSize: s.fs(0.34, 16, 90) }}>{fmtAcomp(acompPct)}</div>
      <div className="shrink-0 text-right font-black leading-none tabular-nums text-white" style={{ fontSize: s.fsMetric }}>{brl.format(Math.round(atual))}</div>
    </>
  );
}
export function SuperestocadosTVView({ regiao, top, rotacao = 0, embedded = false, extraControls, extraQuery }: TvViewProps) {
  const q = trpc.superestocados.getRanking.useQuery(
    { region: regiao, top },
    { refetchOnWindowFocus: false, staleTime: 60 * 60 * 1000 },
  );
  const itens = (q.data?.itens ?? []) as RankItem[];
  return (
    <RankingTV<RankItem>
      title="Indústrias Superestocadas"
      subtitle={`${RANKING_REGION_LABEL[regiao]} · Top ${top} indústrias mais superestocadas`}
      regiao={regiao}
      top={top}
      rotacao={rotacao}
      basePath="/superestocados/painel"
      exitPath="/superestocados"
      embedded={embedded}
      extraControls={extraControls}
      extraQuery={extraQuery}
      headerStats={<SuperestocadosHeaderStats region={regiao} />}
      rows={itens}
      rowKey={(r) => r.fornecedor}
      isLoading={q.isLoading}
      isFetching={q.isFetching}
      ultimaAtualizacaoMs={q.data?.ultimaAtualizacaoMs ?? null}
      refetch={q.refetch}
      emptyMessage="Nenhuma indústria superestocada"
      legend={
        <>
          <span className="flex items-center gap-1.5"><span className="text-emerald-400">↓</span> excesso reduziu</span>
          <span className="flex items-center gap-1.5"><span className="text-red-400">↑</span> excesso cresceu</span>
        </>
      }
      rowAccent={(_r, idx) => ({ ring: idx === 0 ? "ring-amber-400/50" : "ring-slate-700/60", text: "text-amber-300", critico: idx === 0 })}
      renderRowContent={(row, _i, s: RankingSizing) => (
        <>
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold leading-tight text-white" style={{ fontSize: s.fsName }}>{row.fornecedor}</p>
            <p className="truncate leading-tight text-slate-300" style={{ fontSize: s.fsSub }}>
              {row.produtos} {row.produtos === 1 ? "produto" : "produtos"}
              {" · "}
              {row.tempoMedioDias !== null ? `${row.tempoMedioDias} dias no painel (média)` : "sem tempo"}
            </p>
          </div>
          <MetricaExcesso entrada={row.excessoEntradaReais} acompPct={row.acompPct} atual={row.excessoReais} s={s} />
        </>
      )}
    />
  );
}

/* ─── Superestocados: PRODUTOS ───
 * Visão alternativa da de indústrias: 1 linha por produto, com o tempo EXATO no
 * painel (não a média). Mesmo casco/estilo (RankingTV). */
type ProdutoRankItem = {
  codigo: number;
  region: RankingRegion;
  nomeProduto: string;
  fornecedor: string;
  excessoReais: number;
  excessoEntradaReais: number | null;
  diasNoPainel: number | null;
  acompPct: number | null;
};
export function SuperestocadosProdutosTVView({ regiao, top, rotacao = 0, embedded = false, extraControls, extraQuery }: TvViewProps) {
  const q = trpc.superestocados.getProdutosRanking.useQuery(
    { region: regiao, top },
    { refetchOnWindowFocus: false, staleTime: 60 * 60 * 1000 },
  );
  const itens = (q.data?.itens ?? []) as ProdutoRankItem[];
  return (
    <RankingTV<ProdutoRankItem>
      title="Produtos Superestocados"
      subtitle={`${RANKING_REGION_LABEL[regiao]} · Top ${top} produtos mais superestocados`}
      regiao={regiao}
      top={top}
      rotacao={rotacao}
      basePath="/superestocados/painel"
      exitPath="/superestocados"
      embedded={embedded}
      extraControls={extraControls}
      extraQuery={extraQuery}
      headerStats={<SuperestocadosHeaderStats region={regiao} />}
      rows={itens}
      rowKey={(r) => `${r.codigo}-${r.region}`}
      isLoading={q.isLoading}
      isFetching={q.isFetching}
      ultimaAtualizacaoMs={q.data?.ultimaAtualizacaoMs ?? null}
      refetch={q.refetch}
      emptyMessage="Nenhum produto superestocado"
      legend={
        <>
          <span className="flex items-center gap-1.5"><span className="text-emerald-400">↓</span> excesso reduziu</span>
          <span className="flex items-center gap-1.5"><span className="text-red-400">↑</span> excesso cresceu</span>
        </>
      }
      rowAccent={(_r, idx) => ({ ring: idx === 0 ? "ring-amber-400/50" : "ring-slate-700/60", text: "text-amber-300", critico: idx === 0 })}
      renderRowContent={(row, _i, s: RankingSizing) => (
        <>
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold leading-tight text-white" style={{ fontSize: s.fsName }}>{row.nomeProduto}</p>
            <p className="truncate leading-tight text-slate-300" style={{ fontSize: s.fsSub }}>
              {row.fornecedor}
              {" · "}
              {row.diasNoPainel !== null ? `${row.diasNoPainel} ${row.diasNoPainel === 1 ? "dia" : "dias"} no painel` : "sem tempo"}
            </p>
          </div>
          <MetricaExcesso entrada={row.excessoEntradaReais} acompPct={row.acompPct} atual={row.excessoReais} s={s} />
        </>
      )}
    />
  );
}

/* ─── Pedidos por Layout ───
 * Ranking AO VIVO dos layouts do dia pelo valor aceito (a mesma consulta da tela, que já traz as
 * três regiões numa chamada). À esquerda, o resumo POR ESTADO (Unificado, SC e RS, sempre os três);
 * a aba da região só recorta o ranking — no Unificado, o MESMO layout nos dois estados é UMA linha
 * (SC + RS somados, a lista `UNIFICADO` que o servidor já agrupa), como na tela do módulo.
 * O corte é POR VALOR, como na tela: o pedido com corte parcial está nos aceitos E nos cortados,
 * então a taxa por quantidade contaria duas vezes. */
type LayoutLinha = {
  layout: string;
  qtdTotal: number;
  qtdCortados: number;
  valorPedido: number;
  valorCortados: number;
  dtHora: string | null;
};
type LayoutRow = LayoutLinha;
/** Mesma régua do anel da tela: verde < 10%, âmbar até o `CORTE_ALTO`, vermelho acima. */
function corCorteTV(pct: number): string {
  if (pct >= CORTE_ALTO) return "text-red-400";
  if (pct >= 10) return "text-amber-300";
  return "text-emerald-400";
}
/** Cor do anel de corte, mesma régua do anel da tela (`corCorte` em IndicadoresPedidosLayout). */
const corCorteHex = (pct: number): string => (pct < 10 ? "#059669" : pct < CORTE_ALTO ? "#d97706" : "#e11d48");
/** Larguras das colunas de número do ranking — as MESMAS no cabeçalho e nas linhas, para alinharem. */
const COL_NOME_TV = "w-[11vw] min-w-0 shrink-0";
const COL_PEDIDOS_TV = "w-[5vw] shrink-0";
const COL_VALOR_TV = "w-[11vw] shrink-0";
const COL_CORTE_TV = "w-[8vw] shrink-0";
/** Cores do split aceitos × cortados — as mesmas da tela (indigo × rose). */
const COR_ACEITO_TV = "#4f46e5";
const COR_CORTADO_TV = "#e11d48";
/** "HH:mm" do `dtHora` do ERP, que é hora de PAREDE de SP — lido do texto, sem `Date`. */
const horaDoPedido = (dtHora: string | null): string | null =>
  dtHora?.match(/[ T](\d{2}:\d{2})/)?.[1] ?? null;
const pct1 = (v: number) => `${v.toFixed(1).replace(".", ",")}%`;
const INTERVALO_PEDIDOS_MS = 5 * 60_000; // o mesmo da tela

function totaisDe(linhas: LayoutLinha[]) {
  const pedidos = linhas.reduce((t, l) => t + l.qtdTotal, 0);
  const valor = linhas.reduce((t, l) => t + l.valorPedido, 0);
  const cortado = linhas.reduce((t, l) => t + l.valorCortados, 0);
  return { pedidos, valor, cortado, corte: taxaCorte(valor, cortado) };
}

const FS_DETALHE = "clamp(11px, 1.6vh, 30px)";
const brlCentavos = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Barra aceito × cortado dos cards (a mesma leitura do cilindro das linhas). */
function BarraCorteTV({ corte, alta }: { corte: number; alta: string }) {
  return (
    <div className="flex w-full overflow-hidden rounded-full bg-slate-800" style={{ height: alta }}>
      <div style={{ width: `${100 - corte}%`, backgroundColor: COR_ACEITO_TV }} />
      <div style={{ width: `${corte}%`, backgroundColor: COR_CORTADO_TV }} />
    </div>
  );
}

const pedidosTV = (n: number) => `${n.toLocaleString("pt-BR")} ${plural(n, "pedido", "pedidos")}`;
const brlCompactoTV = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 1 });

/**
 * Linha do valor aceito que ENTROU em cada hora do dia (`valorPorHora`: a diferença entre as fotos de
 * 30 min do histórico, somada por hora). A leitura ao vivo (o número do card) fecha a hora corrente.
 * Um ponto por hora, em espaço igual, com a primeira e a última hora nas pontas e o pico no meio.
 * Era a curva ACUMULADA, que só subia e não mostrava o ritmo do dia (pedido do negócio).
 */
function CurvaTV({
  pontos,
  anterior,
  diaAnterior,
  agora,
  cor,
}: {
  pontos: PontoCurva[];
  /** Fotos do último dia útil anterior: vira uma 2ª linha, tracejada e apagada, para comparar o ritmo. */
  anterior: PontoCurva[];
  /** "AAAA-MM-DD" do dia comparado (rótulo da legenda). */
  diaAnterior: string | null;
  agora: number;
  cor: string;
}) {
  const id = useId().replace(/:/g, "");
  const porHora = valorPorHora(pontos, { hhmm: formatarDataHoraBr(Date.now()).slice(11, 16), valor: agora });
  const porHoraAnt = valorPorHora(anterior, null);
  if (porHora.length < 2) {
    return (
      <div className="flex min-h-[5vh] flex-1 items-end justify-center text-slate-600" style={{ fontSize: "clamp(10px, 1.3vh, 22px)" }}>
        valor por hora a partir das 08:00
      </div>
    );
  }
  /* Eixo único de HORAS para as duas linhas: hoje é parcial (para na hora corrente) e o dia anterior
     vai até a última foto. Mesma escala de valor, senão a comparação mentiria. */
  const horas = [...porHora, ...porHoraAnt].map((h) => Number(h.hora));
  const h0 = Math.min(...horas);
  const h1 = Math.max(...horas);
  const passos = Math.max(1, h1 - h0);
  const x = (hora: string) => ((Number(hora) - h0) / passos) * 100;
  const serie = porHora.map((h) => h.valor);
  const max = Math.max(...serie, ...porHoraAnt.map((h) => h.valor), 1);
  const pico = porHora[serie.indexOf(Math.max(...serie))]!;
  const y = (v: number) => 38 - (v / max) * 34;
  /* Curva suave (Catmull-Rom, a mesma do Sparkline) em vez de segmentos retos entre as horas. */
  const linha = smoothPath(porHora.map((h) => [x(h.hora), y(h.valor)] as const));
  const linhaAnt = porHoraAnt.length >= 2 ? smoothPath(porHoraAnt.map((h) => [x(h.hora), y(h.valor)] as const)) : null;
  const fimHoje = x(porHora.at(-1)!.hora);
  const inicioHoje = x(porHora[0]!.hora);
  const fsEixo = "clamp(9px, 1.15vh, 20px)";
  return (
    <div className="flex min-h-[5vh] flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
          <defs>
            <linearGradient id={`curva-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={cor} stopOpacity={0.35} />
              <stop offset="100%" stopColor={cor} stopOpacity={0} />
            </linearGradient>
          </defs>
          {linhaAnt && (
            <path d={linhaAnt} fill="none" stroke="#94a3b8" strokeOpacity={0.55} strokeWidth={1.5} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
          )}
          <path d={`${linha} L${fimHoje},40 L${inicioHoje},40 Z`} fill={`url(#curva-${id})`} />
          <path d={linha} fill="none" stroke={cor} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="flex items-center justify-between gap-2 tabular-nums text-slate-500" style={{ fontSize: fsEixo }}>
        <span>{String(h0).padStart(2, "0")}h</span>
        <span className="flex min-w-0 items-center gap-[0.8em] truncate">
          <span className="flex items-center gap-[0.3em]">
            <span className="inline-block h-[2px] w-[1.4em] rounded" style={{ backgroundColor: cor }} />
            hoje · pico {brlCompactoTV.format(pico.valor)} às {pico.hora}h
          </span>
          {linhaAnt && diaAnterior && (
            <span className="flex items-center gap-[0.3em]">
              <span className="inline-block w-[1.4em] border-t-2 border-dashed border-slate-400/60" />
              {diaAnterior.slice(8, 10)}/{diaAnterior.slice(5, 7)}
            </span>
          )}
        </span>
        <span>{String(h1).padStart(2, "0")}h</span>
      </div>
    </div>
  );
}

/**
 * Card de um estado — o desenho do resumo do dia que vai pelo WhatsApp (selo, pedidos, valor, % de
 * corte e a barra). O % só fica vermelho acima do `CORTE_ALTO`; abaixo, cinza, como na imagem.
 */
function CardEstadoTV({ estado, t, curva, anterior, diaAnterior }: { estado: "SC" | "RS"; t: ReturnType<typeof totaisDe>; curva: PontoCurva[]; anterior: PontoCurva[]; diaAnterior: string | null }) {
  const selo = estado === "SC" ? "bg-sky-500/20 text-sky-300" : "bg-violet-500/20 text-violet-300";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-[0.8vh] rounded-2xl bg-slate-900/80 px-[1.2vw] py-[1.4vh] ring-1 ring-inset ring-slate-700/60">
      <div className="flex items-center justify-between gap-2" style={{ fontSize: FS_DETALHE }}>
        <span className={cn("rounded-md px-[0.6em] py-[0.1em] font-black", selo)}>{estado}</span>
        <span className="truncate font-semibold tabular-nums text-slate-200">{pedidosTV(t.pedidos)}</span>
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate font-black tabular-nums text-white" style={{ fontSize: "clamp(15px, 2.7vh, 54px)" }}>
          {brlCentavos.format(t.valor)}
        </span>
        <span
          className={cn("shrink-0 font-semibold tabular-nums", t.corte >= CORTE_ALTO ? "text-red-400" : "text-slate-400")}
          style={{ fontSize: FS_DETALHE }}
        >
          {pct1(t.corte)} corte
        </span>
      </div>
      <BarraCorteTV corte={t.corte} alta="clamp(6px, 1vh, 18px)" />
      <CurvaTV pontos={curva} anterior={anterior} diaAnterior={diaAnterior} agora={t.valor} cor={estado === "SC" ? "#7dd3fc" : "#c4b5fd"} />
    </div>
  );
}

/** Card do total do dia (SC + RS): o maior da coluna, com o valor cortado em reais. */
function CardTotalTV({ t, curva, anterior, diaAnterior }: { t: ReturnType<typeof totaisDe>; curva: PontoCurva[]; anterior: PontoCurva[]; diaAnterior: string | null }) {
  return (
    <div className="flex min-h-0 flex-[1.3] flex-col gap-[1.2vh] rounded-2xl bg-slate-900/80 px-[1.2vw] py-[1.6vh] ring-2 ring-inset ring-slate-500/70">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-black text-white" style={{ fontSize: "clamp(15px, 2.5vh, 50px)" }}>Total do dia</span>
        <span className="truncate font-semibold tabular-nums text-slate-200" style={{ fontSize: "clamp(12px, 1.9vh, 36px)" }}>
          {pedidosTV(t.pedidos)}
        </span>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-black tabular-nums text-white" style={{ fontSize: "clamp(18px, 3.6vh, 72px)" }}>
          {brlCentavos.format(t.valor)}
        </span>
        <span className="tabular-nums text-slate-400" style={{ fontSize: FS_DETALHE }}>
          {brlCentavos.format(t.cortado)} cortados
        </span>
      </div>
      <BarraCorteTV corte={t.corte} alta="clamp(8px, 1.5vh, 26px)" />
      <CurvaTV pontos={curva} anterior={anterior} diaAnterior={diaAnterior} agora={t.valor} cor="#a5b4fc" />
    </div>
  );
}

export function PedidosLayoutTVView({ regiao, top, rotacao = 0, embedded = false, extraControls, extraQuery }: TvViewProps) {
  const q = trpc.indicadores.getPedidosPorLayout.useQuery(undefined, {
    refetchOnWindowFocus: false,
    staleTime: INTERVALO_PEDIDOS_MS,
  });
  /* Curva do dia: as fotos de 30 min do histórico — muda no máximo a cada 30 min. */
  const curva = trpc.indicadores.getCurvaDoDia.useQuery(undefined, {
    refetchOnWindowFocus: false,
    refetchInterval: INTERVALO_PEDIDOS_MS,
    staleTime: INTERVALO_PEDIDOS_MS,
  });
  const sc = (q.data?.regioes.SC.linhas ?? []) as LayoutLinha[];
  const rs = (q.data?.regioes.RS.linhas ?? []) as LayoutLinha[];
  const unificado = (q.data?.regioes.UNIFICADO.linhas ?? []) as LayoutLinha[];
  const candidatas: LayoutRow[] = regiao === "SC" ? sc : regiao === "RS" ? rs : unificado;
  const rows = [...candidatas].sort((a, b) => b.valorPedido - a.valorPedido).slice(0, top);
  const buscadoEm = q.data?.buscadoEm ? new Date(q.data.buscadoEm).getTime() : null;

  return (
    <RankingTV<LayoutRow>
      title="Pedidos por Layout"
      subtitle={`${RANKING_REGION_LABEL[regiao]} · Top ${top} layouts do dia por valor`}
      regiao={regiao}
      top={top}
      rotacao={rotacao}
      basePath="/indicadores/pedidos-layout/painel"
      exitPath="/indicadores/pedidos-layout"
      embedded={embedded}
      extraControls={extraControls}
      extraQuery={extraQuery}
      rows={rows}
      rowKey={(r) => r.layout}
      isLoading={q.isLoading}
      isFetching={q.isFetching}
      ultimaAtualizacaoMs={buscadoEm}
      refetch={q.refetch}
      intervaloMs={INTERVALO_PEDIDOS_MS}
      emptyMessage="Nenhum pedido registrado hoje"
      aside={
        q.data && (
          <>
            <CardEstadoTV estado="SC" t={totaisDe(sc)} curva={curva.data?.SC ?? []} anterior={curva.data?.anterior?.SC ?? []} diaAnterior={curva.data?.anterior?.dia ?? null} />
            <CardEstadoTV estado="RS" t={totaisDe(rs)} curva={curva.data?.RS ?? []} anterior={curva.data?.anterior?.RS ?? []} diaAnterior={curva.data?.anterior?.dia ?? null} />
            <CardTotalTV t={totaisDe(unificado)} curva={curva.data?.UNIFICADO ?? []} anterior={curva.data?.anterior?.UNIFICADO ?? []} diaAnterior={curva.data?.anterior?.dia ?? null} />
          </>
        )
      }
      legend={
        <>
          <span className="flex items-center gap-1.5"><span className="h-[0.7em] w-[0.7em] rounded-full" style={{ backgroundColor: COR_ACEITO_TV }} />aceito</span>
          <span className="flex items-center gap-1.5"><span className="h-[0.7em] w-[0.7em] rounded-full" style={{ backgroundColor: COR_CORTADO_TV }} />cortado</span>
        </>
      }
      /* Sem contorno de destaque (pedido do negócio: "mais atrapalha do que ajuda") — o corte alto já
         aparece no anel e no % em vermelho. `critico: false` também tira o realce padrão do 1º lugar. */
      rowAccent={() => ({ ring: "ring-slate-700/60", critico: false })}
      cabecalho={() => (
        <div className="flex min-w-0 flex-1 items-center gap-[1vw] pr-[0.8vw]">
          <span className={COL_NOME_TV}>Layout</span>
          <span className="min-w-0 flex-1" />
          <span className={cn(COL_PEDIDOS_TV, "text-right")}>Pedidos</span>
          <span className={cn(COL_VALOR_TV, "text-right")}>Valor (R$)</span>
          <span className={cn(COL_CORTE_TV, "text-center")}>Corte</span>
        </div>
      )}
      renderRowContent={(row, _i, s: RankingSizing) => {
        const corte = taxaCorte(row.valorPedido, row.valorCortados);
        const hora = horaDoPedido(row.dtHora);
        /* O desenho da linha da tela do módulo, com o NOME em coluna própria, na mesma altura da barra
           (como o valor): hora do último pedido centralizada sobre a barra, os dois percentuais
           embaixo, e pedidos · valor · anel de corte em colunas de largura fixa (alinham entre as
           linhas e com o cabeçalho), com folga à direita. */
        return (
          <div className="flex min-w-0 flex-1 items-center gap-[1vw] pr-[0.8vw]">
            <p
              className={cn(COL_NOME_TV, "truncate font-bold leading-tight text-white")}
              style={{ fontSize: s.fs(0.22, 12, 56) }}
              title={row.layout}
            >
              {row.layout}
            </p>
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-[0.4vh]">
              <span
                className="flex items-center justify-center gap-[0.3em] tabular-nums text-slate-400"
                style={{ fontSize: s.fsSub, visibility: hora ? "visible" : "hidden" }}
              >
                <Clock className="h-[1em] w-[1em]" aria-hidden />
                {hora ?? "--:--"}
              </span>
              <div
                className="flex w-full overflow-hidden rounded-full bg-slate-800"
                style={{ height: `clamp(6px, ${(s.rowVh * 0.22).toFixed(2)}vh, 48px)` }}
              >
                <div style={{ width: `${100 - corte}%`, backgroundColor: COR_ACEITO_TV }} />
                <div style={{ width: `${corte}%`, backgroundColor: COR_CORTADO_TV }} />
              </div>
              <div className="flex justify-between tabular-nums" style={{ fontSize: s.fsSub }}>
                <span className="text-indigo-300">{pct1(100 - corte)} aceitos</span>
                <span className="text-rose-400">{pct1(corte)} cortados</span>
              </div>
            </div>
            <span
              className={cn(COL_PEDIDOS_TV, "text-right font-bold tabular-nums leading-none text-white")}
              style={{ fontSize: s.fs(0.3, 14, 80) }}
            >
              {row.qtdTotal.toLocaleString("pt-BR")}
            </span>
            <span
              className={cn(COL_VALOR_TV, "text-right font-black tabular-nums leading-none text-white")}
              style={{ fontSize: `clamp(14px, min(${(s.rowVh * 0.3).toFixed(2)}vh, 1.45vw), 80px)` }}
            >
              {brlCentavos.format(row.valorPedido)}
            </span>
            {/* Corte alto (vermelho) pulsa: é o único destaque da linha, já que o contorno saiu. */}
            <span className={cn(COL_CORTE_TV, "flex items-center justify-center gap-[0.6vw]", corte >= CORTE_ALTO && "animate-pulse")}>
              <span
                className="aspect-square shrink-0 rounded-full"
                style={{
                  height: `clamp(20px, ${(s.rowVh * 0.6).toFixed(2)}vh, 110px)`,
                  background: `conic-gradient(${corCorteHex(corte)} 0 ${corte}%, #334155 0)`,
                  mask: "radial-gradient(circle, transparent 55%, #000 56%)",
                  WebkitMask: "radial-gradient(circle, transparent 55%, #000 56%)",
                }}
                aria-hidden
              />
              <span className="leading-tight">
                <span className={cn("block font-black tabular-nums", corCorteTV(corte))} style={{ fontSize: s.fs(0.28, 13, 72) }}>
                  {pct1(corte)}
                </span>
                <span className="block text-slate-400" style={{ fontSize: s.fsSub }}>corte</span>
              </span>
            </span>
          </div>
        );
      }}
    />
  );
}

/* ─── Telas de status (sem região/Top) ───
 * São as páginas de Modo TV standalone, montadas com `embedded`. Região e Top não se aplicam
 * (`usaRegiao: false` no shared), então as props do player são ignoradas. */
const LayoutsIntegracaoTVView = () => <IndicadoresLayoutsIntegracaoTV embedded />;
const LayoutsCriticasTVView = () => <IndicadoresLayoutsIntegracaoTV embedded filtroEmbutido="criticas" />;
const InfraMonitoramentoTVView = () => <InfraestruturaPainelTV embedded />;
const InfraEstatisticasTVView = () => <InfraestruturaEstatisticasTV embedded />;

/* ─── Registry ───
 * key → view embutível. Chaves, rótulos, uso de região e permissão vêm do shared
 * (`MONITOR_PANELS`, fonte única validada no server); aqui só mapeamos para o componente.
 * Painel novo = 1 entrada aqui + 1 em shared/monitorTv.ts (o Record obriga as duas). */
export const TV_PANELS: Record<MonitorPanelKey, ComponentType<TvViewProps>> = {
  superestocados: SuperestocadosTVView,
  superestocados_produtos: SuperestocadosProdutosTVView,
  rupturas: RupturasTVView,
  pedidos_layout: PedidosLayoutTVView,
  layouts_integracao: LayoutsIntegracaoTVView,
  layouts_integracao_criticas: LayoutsCriticasTVView,
  infra_monitoramento: InfraMonitoramentoTVView,
  infra_estatisticas: InfraEstatisticasTVView,
};
