import { useCallback, useMemo, useState } from "react";
import {
  BarChart3,
  CalendarRange,
  CheckCircle2,
  Clock,
  Headset,
  Inbox,
  ListFilter,
  MessageSquare,
  Star,
  TrendingUp,
  User,
  Users,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { ACTIONS, hasPermission, MODULES } from "@shared/permissions";
import {
  formatarDuracao,
  variacaoPct,
  variacaoPontos,
  type BaseRecorte,
  type Recorte,
} from "@shared/suporteIndicadores";
import {
  alternarFiltro,
  filtroAtivo,
  intervaloDoPeriodo,
  type DimensaoFiltro,
  type FiltrosChamado,
  type IntervaloData,
} from "@shared/suporteFiltros";
import { contar } from "@/lib/plural";
import { cn } from "@/lib/utils";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import SegmentedTabs from "@/components/SegmentedTabs";
import IntervaloDataFilter from "@/components/IntervaloDataFilter";
import Sparkline from "@/components/Sparkline";
import DistribuicaoBarras from "@/components/DistribuicaoBarras";
import FiltrosChamadosBar from "@/components/suporte/FiltrosChamados";
import DrillDownChamados from "@/components/suporte/DrillDownChamados";
import RegrasIndicadoresSuporteModal from "@/components/suporte/RegrasIndicadoresSuporteModal";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import { UserAvatarById } from "@/components/UserAvatar";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";

/** Cor por status — mesma leitura do kanban: entrada em azul, espera em âmbar, fim em verde. */
const COR_STATUS: Record<string, string> = {
  Novos: "bg-blue-500",
  "Em Andamento": "bg-teal-500",
  "Pendente Cliente": "bg-amber-500",
  "Em Análise": "bg-violet-500",
  "Pendente ERP": "bg-orange-500",
  "Resolvido / Aguardando Validação": "bg-lime-500",
  Concluído: "bg-emerald-600",
};

const COR_PRIORIDADE: Record<string, string> = {
  Crítica: "bg-red-500",
  Alta: "bg-orange-500",
  Média: "bg-amber-500",
  Baixa: "bg-slate-400",
};

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-foreground">{titulo}</h2>
      {children}
    </section>
  );
}

function Esqueleto() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl border border-border bg-card" />
        ))}
      </div>
      <div className="h-56 animate-pulse rounded-xl border border-border bg-card" />
    </div>
  );
}

/** Percentual inteiro pt-BR ("89%"); `null` vira travessão. */
function pct(valor: number | null): string {
  return valor == null ? "—" : `${Math.round(valor)}%`;
}

/**
 * Rodapé dos cartões de ETAPA (Aguardando atendimento · Em andamento): descrição à esquerda e uma
 * barrinha com a fatia das Entradas à direita — o mesmo desenho da linha de tendência dos vizinhos
 * (texto à esquerda, sparkline de 84px à direita), para a fileira ler como um conjunto.
 */
function FatiaDasEntradas({
  texto,
  qtd,
  total,
  cor,
}: {
  texto: string;
  qtd: number;
  total: number;
  cor: string;
}) {
  const largura = total > 0 ? Math.min(100, (qtd / total) * 100) : 0;
  return (
    <>
      <span className="min-w-0 truncate text-xs text-muted-foreground">{texto}</span>
      <span
        className="h-1.5 w-[84px] shrink-0 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${pct(total > 0 ? largura : null)} das entradas`}
      >
        <span className={cn("block h-full rounded-full", cor)} style={{ width: `${largura}%` }} />
      </span>
    </>
  );
}

/** Nota em estrelas + valor. `null` vira travessão — nunca 0, que leria como "nota zero". */
function Nota({ valor, qtd }: { valor: number | null; qtd: number }) {
  if (valor == null || qtd === 0) {
    return <span className="text-sm text-muted-foreground" title="Sem avaliações no período">—</span>;
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <Star size={13} className="fill-amber-400 text-amber-500" />
      <span
        className={cn(
          "text-sm font-semibold tabular-nums",
          valor >= 4 ? "text-emerald-700" : valor >= 3 ? "text-amber-600" : "text-red-600",
        )}
      >
        {valor.toFixed(1)}
      </span>
      <span className="text-xs text-muted-foreground">({qtd})</span>
    </span>
  );
}

// ─── Visão pessoal ────────────────────────────────────────────────────────────

function VisaoPessoal({ intervalo }: { intervalo: IntervaloData }) {
  const { data, isLoading } = trpc.suporteIndicadores.meus.useQuery({ intervalo });

  if (isLoading) return <Esqueleto />;
  if (!data) {
    return (
      <p className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
        Não foi possível carregar seus indicadores.
      </p>
    );
  }

  const s = data.comoSolicitante;
  const a = data.comoAtendente;

  return (
    <div className="space-y-6">
      {a && (
        <Secao titulo="Meu atendimento">
          <KpiGrid cols={4}>
            <KpiCard
              title="Na minha fila"
              value={a.abertos}
              icon={<Inbox size={18} />}
              iconColor="text-blue-500"
              sublabel="Do período, sem resolução"
              tooltip="Chamados abertos no período escolhido, atribuídos a você e ainda não resolvidos."
              tone={a.abertos > 10 ? "warning" : "default"}
            />
            <KpiCard
              title="Já resolvidos"
              value={a.resolvidosNoPeriodo}
              icon={<CheckCircle2 size={18} />}
              iconColor="text-emerald-600"
              sublabel={`${pct(a.taxaResolucaoPct)} dos atribuídos no período`}
              tooltip="Dos chamados abertos no período e atribuídos a você, quantos já foram resolvidos. A comparação é da TAXA, com o período anterior olhado na mesma idade — senão ele sempre pareceria melhor só por ter tido mais tempo."
              delta={variacaoPontos(a.taxaResolucaoPct, a.taxaResolucaoAnteriorPct)}
              deltaUnidade="p.p."
              deltaLabel="vs. período anterior"
            />
            <KpiCard
              title="Tempo de resolução"
              value={formatarDuracao(a.tempoMedianoMs)}
              icon={<Clock size={18} />}
              iconColor="text-violet-500"
              sublabel={`Mediana · média ${formatarDuracao(a.tempoMedioMs)}`}
              tooltip="Da abertura até a resolução. A mediana não se abala com um chamado esquecido; a média sim."
            />
            <KpiCard
              title="Minha nota"
              value={a.notaMedia != null ? a.notaMedia.toFixed(1) : "—"}
              unit={a.notaMedia != null ? "/ 5" : undefined}
              icon={<Star size={18} />}
              iconColor="text-amber-500"
              sublabel={
                a.qtdAvaliacoes > 0
                  ? contar(a.qtdAvaliacoes, "avaliação", "avaliações")
                  : "Sem avaliações no período"
              }
              tooltip="Média das avaliações dos chamados que você atendeu. Quem avaliou continua sigiloso."
            />
          </KpiGrid>

          <DistribuicaoBarras
            titulo="Minha fila por status (no período)"
            fatias={a.porStatus.map((p) => ({ ...p, cor: COR_STATUS[p.rotulo] }))}
            ordenar={false}
            vazio="Nenhum chamado atribuído a você."
          />
        </Secao>
      )}

      <Secao titulo="Meus chamados (que eu abri)">
        <KpiGrid cols={4}>
          <KpiCard
            title="Em aberto"
            value={s.abertos}
            icon={<Inbox size={18} />}
            iconColor="text-blue-500"
            sublabel="Do período, sem resolução"
          />
          <KpiCard
            title="Aguardam você"
            value={s.aguardandoMinhaResposta}
            icon={<MessageSquare size={18} />}
            iconColor="text-amber-500"
            sublabel="Pendente cliente ou validação"
            tooltip="Chamados parados esperando a sua resposta ou o seu aceite — destravar depende de você."
            tone={s.aguardandoMinhaResposta > 0 ? "warning" : "default"}
            pulse={s.aguardandoMinhaResposta > 0}
          />
          <KpiCard
            title="Abri no período"
            value={s.criadosNoPeriodo}
            icon={<BarChart3 size={18} />}
            iconColor="text-violet-500"
            sublabel={`${contar(s.resolvidosNoPeriodo, "resolvido", "resolvidos")} no período`}
          />
          <KpiCard
            title="Tempo até resolver"
            value={formatarDuracao(s.tempoMedianoMs)}
            icon={<Clock size={18} />}
            iconColor="text-teal-500"
            sublabel="Mediana dos meus"
            tooltip="Quanto o suporte levou, na mediana, para resolver os chamados que você abriu."
          />
        </KpiGrid>

        <DistribuicaoBarras
          titulo="Meus chamados por status (no período)"
          fatias={s.porStatus.map((p) => ({ ...p, cor: COR_STATUS[p.rotulo] }))}
          ordenar={false}
          vazio="Você ainda não abriu chamados."
        />
      </Secao>
    </div>
  );
}

// ─── Visão geral ──────────────────────────────────────────────────────────────

/**
 * Um KPI e o recorte que ele representa.
 *
 * O drill-down só é oferecido quando a lista **provadamente** bate com o número: os três KPIs de
 * volume têm base própria (`abertos`/`criados`/`resolvidos`) e o tempo de resolução compartilha a
 * população dos resolvidos. "1ª resposta" fica SEM clique de propósito — sua população são os
 * chamados com `firstResponseAt` na janela, que não é nenhuma das bases; oferecer uma lista
 * parecida seria pior que não oferecer nenhuma.
 */
function cartaoComDrill(
  base: BaseRecorte,
  titulo: string,
  filtros: FiltrosChamado,
  abrir: (r: Recorte) => void,
): { onClick: () => void; tooltipExtra: string } {
  return {
    onClick: () => abrir({ titulo, base, filtros }),
    tooltipExtra: "Clique para ver os chamados.",
  };
}

function VisaoGeral({ intervalo }: { intervalo: IntervaloData }) {
  const [filtros, setFiltros] = useState<FiltrosChamado>({});
  const [recorte, setRecorte] = useState<Recorte | null>(null);

  const { data, isLoading, isFetching } = trpc.suporteIndicadores.gerais.useQuery(
    { intervalo, filtros },
    /* Mantém os números anteriores em tela enquanto refaz a consulta: o painel não "pisca" a
       cada clique de filtro, só esmaece. */
    { placeholderData: (anterior) => anterior },
  );
  const { data: opcoes } = trpc.suporteIndicadores.opcoes.useQuery(undefined, {
    staleTime: 5 * 60_000, // atendentes/setores mudam raramente
  });

  /**
   * Cross-filter das barras: o rótulo exibido não é sempre o valor do filtro (setor mostra o
   * NOME e filtra por id), então resolve pelo registro de opções, com o próprio rótulo como
   * fallback — status/categoria/prioridade, onde rótulo e valor coincidem.
   */
  const alternarPorRotulo = useCallback(
    (dimensao: DimensaoFiltro, rotulo: string) => {
      const valor = opcoes?.[dimensao]?.find((o) => o.rotulo === rotulo)?.valor ?? rotulo;
      setFiltros((atual) => alternarFiltro(atual, dimensao, valor));
    },
    [opcoes],
  );

  /** Rótulos com filtro ligado, para a barra se destacar (o inverso do `alternarPorRotulo`). */
  const rotulosAtivos = useCallback(
    (dimensao: DimensaoFiltro): Set<string> => {
      const valores = filtros[dimensao] ?? [];
      return new Set(
        valores.map((v) => opcoes?.[dimensao]?.find((o) => o.valor === v)?.rotulo ?? v),
      );
    },
    [filtros, opcoes],
  );

  if (isLoading && !data) {
    return (
      <div className="space-y-4">
        <FiltrosChamadosBar filtros={filtros} onChange={setFiltros} opcoes={opcoes} />
        <Esqueleto />
      </div>
    );
  }
  if (!data) {
    return (
      <p className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
        Não foi possível carregar os indicadores.
      </p>
    );
  }

  const serieCriados = data.tendencia.map((t) => t.criados);
  const serieResolvidos = data.tendencia.map((t) => t.resolvidos);
  const entradas = data.criadosNoPeriodo;
  /** Fatia das Entradas, como texto ("11% das entradas"). */
  const parte = (qtd: number) =>
    entradas > 0 ? `${pct((qtd / entradas) * 100)} das entradas` : "Sem entradas no período";
  const drillCriados = cartaoComDrill("criados", "Chamados abertos no período", filtros, setRecorte);
  const drillAguardando = cartaoComDrill(
    "aguardando",
    "Chamados aguardando atendimento",
    filtros,
    setRecorte,
  );
  const drillAndamento = cartaoComDrill("andamento", "Chamados em andamento", filtros, setRecorte);
  const drillResolvidos = cartaoComDrill("resolvidos", "Chamados resolvidos", filtros, setRecorte);

  return (
    <div className="space-y-5">
      <FiltrosChamadosBar filtros={filtros} onChange={setFiltros} opcoes={opcoes} />

      {/* `isFetching` sem `isLoading` = refazendo com filtro novo. Esmaece em vez de sumir. */}
      <div
        className={cn(
          "space-y-5 transition-opacity duration-200",
          isFetching && "pointer-events-none opacity-60",
        )}
      >
        {/*
          A 1ª fileira é a jornada das Entradas, da esquerda para a direita (nov/2026): o que chegou
          e onde está agora. As três etapas PARTICIONAM as Entradas (`etapaDoStatus`, trava em
          teste) — aguardando + em andamento + já resolvidos = entradas —, então a fileira se lê
          como uma soma, e cada fatia diz quanto pesa nela.

          📌 Substitui o antigo "Em aberto", que juntava a fila parada ("Novos") com o que o
          suporte já estava atendendo: o número parecia uma fila esperando quando a maior parte
          já tinha dono. "Entradas" segue sendo FLUXO (par de "Já resolvidos", a saída) e as duas
          etapas do meio são o ESTOQUE, agora separado pelo que importa — tem ou não tem alguém
          atuando.
        */}
        <KpiGrid cols={4}>
          <KpiCard
            title="Entradas"
            value={entradas}
            icon={<TrendingUp size={18} />}
            iconColor="text-violet-500"
            sublabel="Abertos no período"
            tooltip={drillCriados.tooltipExtra}
            delta={variacaoPct(entradas, data.criadosPeriodoAnterior)}
            deltaLabel="vs. período anterior"
            deltaInvert
            sparkline={serieCriados}
            onClick={drillCriados.onClick}
          />
          {/* O balde ACIONÁVEL da triagem: tinta âmbar enquanto houver chamado sem ninguém. */}
          <KpiCard
            title="Aguardando atendimento"
            value={data.aguardandoAtendimento}
            icon={<Inbox size={18} />}
            iconColor="text-blue-500"
            sublabel={parte(data.aguardandoAtendimento)}
            tooltip={`Chamados abertos no período que ainda estão em "Novos" — ninguém do suporte assumiu. Para o backlog inteiro, escolha "Todo o histórico". ${drillAguardando.tooltipExtra}`}
            tone={data.aguardandoAtendimento > 0 ? "warning" : "default"}
            rodape={
              <FatiaDasEntradas
                texto={data.aguardandoAtendimento > 0 ? "Sem ninguém atuando" : "Fila zerada"}
                qtd={data.aguardandoAtendimento}
                total={entradas}
                cor="bg-blue-500"
              />
            }
            onClick={drillAguardando.onClick}
          />
          <KpiCard
            title="Em andamento"
            value={data.emAndamento}
            icon={<Headset size={18} />}
            iconColor="text-teal-600"
            sublabel={parte(data.emAndamento)}
            tooltip={`Chamados abertos no período que o suporte já está atendendo: saíram de "Novos" e ainda não foram resolvidos. Inclui Pendente Cliente, Em Análise e Pendente ERP. ${drillAndamento.tooltipExtra}`}
            rodape={
              <FatiaDasEntradas
                texto="Suporte já atuando"
                qtd={data.emAndamento}
                total={entradas}
                cor="bg-teal-500"
              />
            }
            onClick={drillAndamento.onClick}
          />
          {/*
            O delta compara a TAXA de resolução, com o período anterior olhado NA MESMA IDADE
            (`corteDaMesmaIdade`). A contagem crua acompanhava o volume (entrou metade, resolve-se
            metade → vermelho sem queda nenhuma) e ainda favorecia o passado, que teve um período
            inteiro a mais para resolver.
          */}
          <KpiCard
            title="Já resolvidos"
            value={data.resolvidosNoPeriodo}
            icon={<CheckCircle2 size={18} />}
            iconColor="text-emerald-600"
            sublabel={parte(data.resolvidosNoPeriodo)}
            tooltip={`Dos chamados abertos no período, quantos já foram resolvidos. A comparação é da TAXA de resolução, com o período anterior na mesma idade — senão ele sempre pareceria melhor só por ter tido mais tempo. ${drillResolvidos.tooltipExtra}`}
            delta={variacaoPontos(data.taxaResolucaoPct, data.taxaResolucaoAnteriorPct)}
            deltaUnidade="p.p."
            deltaLabel="vs. período anterior"
            sparkline={serieResolvidos}
            onClick={drillResolvidos.onClick}
          />
        </KpiGrid>

        <KpiGrid cols={4}>
          <KpiCard
            title="1ª resposta"
            value={formatarDuracao(data.tempoPrimeiraRespostaMedianoMs)}
            icon={<Clock size={18} />}
            iconColor="text-blue-500"
            sublabel="Mediana dos abertos no período"
            tooltip="Da abertura até o chamado sair de 'Novos' — quanto o solicitante espera para ser atendido. Considera os chamados abertos no período que já foram pegos."
          />
          <KpiCard
            title="Tempo de resolução"
            value={formatarDuracao(data.tempoResolucaoMedianoMs)}
            icon={<CheckCircle2 size={18} />}
            iconColor="text-emerald-600"
            sublabel={`Mediana · média ${formatarDuracao(data.tempoResolucaoMedioMs)}`}
            tooltip={`Da abertura até a resolução, entre os chamados abertos no período que já foram resolvidos. Média muito acima da mediana indica poucos chamados arrastados puxando o número. ${drillResolvidos.tooltipExtra}`}
            onClick={drillResolvidos.onClick}
          />
          <KpiCard
            title="Nota média"
            value={data.notaMedia != null ? data.notaMedia.toFixed(1) : "—"}
            unit={data.notaMedia != null ? "/ 5" : undefined}
            icon={<Star size={18} />}
            iconColor="text-amber-500"
            sublabel={
              data.qtdAvaliacoes > 0
                ? contar(data.qtdAvaliacoes, "avaliação", "avaliações")
                : "Sem avaliações no período"
            }
          />
          <KpiCard
            title="Atendentes ativos"
            value={data.porAtendente.length}
            icon={<Users size={18} />}
            iconColor="text-violet-500"
            /* Conta quem tem chamado do período na fila, resolvido OU avaliado — "nas mãos"
               prometia só a fila. É o número de linhas da tabela por atendente. */
            sublabel="Na tabela por atendente"
          />
        </KpiGrid>

        {data.tendencia.length >= 2 && (
          <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h3
                className="text-sm font-semibold text-muted-foreground"
                title="Por dia de ABERTURA: quantos entraram naquele dia e quantos desses já foram resolvidos."
              >
                Entradas × já resolvidos
              </h3>
              <div className="flex items-center gap-3 text-xs">
                <span className="flex items-center gap-1.5 text-violet-600">
                  <span className="h-2 w-2 rounded-full bg-violet-500" /> Entradas
                </span>
                <span className="flex items-center gap-1.5 text-emerald-700">
                  <span className="h-2 w-2 rounded-full bg-emerald-600" /> Já resolvidos
                </span>
              </div>
            </div>
            {/* Duas sparklines empilhadas na mesma caixa: comparação de FORMA (a inclinação de
                cada curva), não de valor absoluto ponto a ponto. */}
            <div className="relative h-24">
              <Sparkline
                data={serieCriados}
                width={800}
                height={96}
                color="rgb(139 92 246)"
                fill
                className="absolute inset-0 h-full w-full"
              />
              <Sparkline
                data={serieResolvidos}
                width={800}
                height={96}
                color="rgb(5 150 105)"
                className="absolute inset-0 h-full w-full"
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {contar(data.tendencia.length, "dia com movimento", "dias com movimento")} no período
            </p>
          </div>
        )}

        {/* `items-start` para o cartão curto não esticar até a altura do vizinho. */}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <DistribuicaoBarras
            /* "Por status", não "Backlog": a distribuição traz TODOS os status das entradas,
               inclusive os resolvidos — mesmo recorte das três vizinhas. */
            titulo="Por status (abertos no período)"
            fatias={data.porStatus.map((p) => ({ ...p, cor: COR_STATUS[p.rotulo] }))}
            ordenar={false}
            onSelecionar={(r) => alternarPorRotulo("status", r)}
            selecionados={rotulosAtivos("status")}
            dicaSelecionar="Filtrar por status"
          />
          <DistribuicaoBarras
            titulo="Por categoria (abertos no período)"
            fatias={data.porCategoria}
            onSelecionar={(r) => alternarPorRotulo("categorias", r)}
            selecionados={rotulosAtivos("categorias")}
            dicaSelecionar="Filtrar por categoria"
          />
          <DistribuicaoBarras
            titulo="Por prioridade (abertos no período)"
            fatias={data.porPrioridade.map((p) => ({ ...p, cor: COR_PRIORIDADE[p.rotulo] }))}
            onSelecionar={(r) => alternarPorRotulo("prioridades", r)}
            selecionados={rotulosAtivos("prioridades")}
            dicaSelecionar="Filtrar por prioridade"
          />
          <DistribuicaoBarras
            titulo="Por setor (abertos no período)"
            fatias={data.porSetor}
            onSelecionar={(r) => alternarPorRotulo("setores", r)}
            selecionados={rotulosAtivos("setores")}
            dicaSelecionar="Filtrar por setor"
          />
        </div>

        <Secao titulo="Por atendente">
          {data.porAtendente.length === 0 ? (
            <p className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Nenhum atendente com fila ou resolução no período.
            </p>
          ) : (
            <div className={DATA_TABLE_SHELL}>
              <table className={DATA_TABLE_EL}>
                <thead>
                  <tr className={DATA_TABLE_HEAD_ROW}>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold">Atendente</th>
                    <th className="px-3 py-2.5 text-right text-xs font-semibold">Na fila</th>
                    <th className="px-3 py-2.5 text-right text-xs font-semibold">Resolvidos</th>
                    <th className="px-3 py-2.5 text-right text-xs font-semibold">
                      Tempo (mediana)
                    </th>
                    <th className="px-3 py-2.5 text-right text-xs font-semibold">Nota</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {data.porAtendente.map((a, i) => {
                    const ativo = filtroAtivo(filtros, "atendentes", String(a.id));
                    const temSelecao = (filtros.atendentes?.length ?? 0) > 0;
                    return (
                      <tr
                        key={a.id}
                        className={cn(
                          "border-b border-border/60 transition-colors",
                          i % 2 ? "bg-muted/20" : "bg-card",
                          ativo && "bg-teal-50/80 dark:bg-teal-950/40",
                          temSelecao && !ativo && "opacity-50",
                        )}
                      >
                        <td className="px-3 py-2.5">
                          {/* Clicar no atendente filtra o painel inteiro por ele. */}
                          <button
                            type="button"
                            onClick={() => setFiltros((f) => alternarFiltro(f, "atendentes", String(a.id)))}
                            aria-pressed={ativo}
                            title={
                              ativo
                                ? `Remover o filtro de ${a.nome}`
                                : `Filtrar o painel por ${a.nome}`
                            }
                            className="flex min-w-0 items-center gap-2 rounded-md text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                          >
                            <UserAvatarById
                              userId={a.id}
                              name={a.nome}
                              className="h-6 w-6 shrink-0"
                            />
                            <span
                              className={cn(
                                "min-w-0 truncate text-sm",
                                ativo && "font-semibold text-teal-900 dark:text-teal-100",
                              )}
                              title={a.nome}
                            >
                              {a.nome}
                            </span>
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-right text-sm tabular-nums">{a.abertos}</td>
                        <td className="px-3 py-2.5 text-right text-sm font-medium tabular-nums">
                          {a.resolvidos}
                        </td>
                        <td className="px-3 py-2.5 text-right text-sm tabular-nums text-muted-foreground">
                          {formatarDuracao(a.tempoMedianoMs)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Nota valor={a.notaMedia} qtd={a.qtdAvaliacoes} />
                        </td>
                        <td className="px-2 py-2.5">
                          {/* Drill direto na fila DESTE atendente, sem mexer no filtro do painel. */}
                          <button
                            type="button"
                            onClick={() =>
                              setRecorte({
                                titulo: `Fila de ${a.nome}`,
                                base: "abertos",
                                filtros: { ...filtros, atendentes: [String(a.id)] },
                              })
                            }
                            title={`Ver os chamados em aberto de ${a.nome}`}
                            className="inline-flex text-muted-foreground transition-colors hover:text-primary"
                          >
                            <ListFilter size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Secao>

        <Secao titulo="Feedbacks dos solicitantes">
          {data.feedbacks.length === 0 ? (
            <p className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Nenhuma avaliação com comentário no período.
            </p>
          ) : (
            <div className="space-y-2.5">
              {data.feedbacks.map((f) => (
                <div key={f.id} className="rounded-xl border border-border bg-card p-4">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">
                      {f.ticketDisplayId}
                    </span>
                    <span className="rounded-full bg-muted/60 px-2 py-0.5 text-xs text-muted-foreground">
                      {f.ticketCategory}
                    </span>
                    {f.setor && (
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700 dark:bg-blue-950 dark:text-blue-200">
                        {f.setor}
                      </span>
                    )}
                    <span className="ml-auto flex items-center gap-2">
                      <Nota valor={f.nota} qtd={1} />
                      <span className="text-xs text-muted-foreground">
                        {formatDistanceToNow(new Date(f.quando), { addSuffix: true, locale: ptBR })}
                      </span>
                    </span>
                  </div>
                  <p className="truncate text-sm font-medium text-foreground" title={f.ticketTitle}>
                    {f.ticketTitle}
                  </p>
                  <p className="mt-1.5 text-sm italic text-muted-foreground">
                    &ldquo;{f.observacao}&rdquo;
                  </p>
                  {f.atendente && (
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <User size={11} />
                      Atendido por {f.atendente}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </Secao>
      </div>

      <DrillDownChamados recorte={recorte} intervalo={intervalo} onClose={() => setRecorte(null)} />
    </div>
  );
}

// ─── Painel ───────────────────────────────────────────────────────────────────

/**
 * Indicadores do Suporte — visão **pessoal** para todo mundo e visão **geral** para quem tem
 * `suporte_indicadores` (concedível por grupo: diretor vê sem ser admin do portal).
 *
 * Sem meta de SLA nesta fase (decisão do negócio): os tempos são descritivos. Onde a leitura
 * depende de contexto — "foto do agora" × "no período" —, o rótulo diz qual é, porque backlog e
 * fluxo respondem a perguntas diferentes e misturá-los é o jeito mais fácil de ler errado.
 *
 * **Interação da visão geral**, em duas camadas que não competem:
 *  - **cross-filter** (barra, chip, linha de atendente) reconfigura o painel INTEIRO;
 *  - **drill-down** (clique no KPI, ícone de filtro na linha) abre a lista de chamados daquele
 *    recorte, sem alterar o painel.
 */
export default function SuporteIndicadores() {
  const { user } = useAuth();
  const podeVerGeral = hasPermission(user, MODULES.SUPORTE_INDICADORES, ACTIONS.READ);

  /*
    A janela do painel é um INTERVALO, não um preset — mesmo filtro da aba Chamados
    (`IntervaloDataFilter`), com os presets do projeto de um lado e o calendário do outro.
    Abre em "últimos 30 dias" (o padrão anterior), já convertido em datas.
  */
  const [intervalo, setIntervalo] = useState<IntervaloData>(() =>
    intervaloDoPeriodo("30d", Date.now()),
  );
  const [visao, setVisao] = useState<"meus" | "geral">(podeVerGeral ? "geral" : "meus");
  const [regrasAbertas, setRegrasAbertas] = useState(false);

  const abas = useMemo(
    () => [
      { value: "meus", label: "Meu desempenho", icon: <User size={14} /> },
      ...(podeVerGeral
        ? [{ value: "geral", label: "Visão geral", icon: <Users size={14} /> }]
        : []),
    ],
    [podeVerGeral],
  );

  /* Sem a permissão só existe uma visão — a barra de abas não teria função. */
  const visaoAtiva = podeVerGeral ? visao : "meus";

  return (
    /*
      Mesmo desenho das outras abas do painel (set/2026): título `text-lg sm:text-xl` + subtítulo
      à esquerda e a ação à direita — igual a "Central de Chamados" e "Avaliações Gerenciais".
      As três abas viram irmãs em vez de cada uma abrir com uma cara própria.
    */
    <div className="space-y-4">
      {/* Page header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-foreground sm:text-xl">Indicadores</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {podeVerGeral
              ? "Seu desempenho e o do time de suporte"
              : "Seus chamados e seu atendimento"}
          </p>
        </div>
        {/* Regras ao lado do período: é ele que define o que todo número conta, e a primeira
            pergunta de quem lê a modal costuma ser justamente essa. */}
        <div className="flex w-full items-center gap-1 sm:w-auto">
          <div className="min-w-0 flex-1">
            <IntervaloDataFilter
              valor={intervalo}
              onChange={setIntervalo}
              label="Período"
              align="end"
              triggerClassName="w-full sm:w-[210px]"
            />
          </div>
          <PanelHeaderActions onRegras={() => setRegrasAbertas(true)} />
        </div>
      </div>

      <RegrasIndicadoresSuporteModal
        open={regrasAbertas}
        onOpenChange={setRegrasAbertas}
        podeVerGeral={podeVerGeral}
      />

      {/* Alternador de visão só existe quando há duas — com uma, seria decoração. */}
      {abas.length > 1 && (
        <SegmentedTabs
          value={visaoAtiva}
          onValueChange={(v) => setVisao(v as "meus" | "geral")}
          options={abas}
          className="sm:max-w-xs"
        />
      )}

      {visaoAtiva === "geral" ? (
        <VisaoGeral intervalo={intervalo} />
      ) : (
        <VisaoPessoal intervalo={intervalo} />
      )}
    </div>
  );
}
