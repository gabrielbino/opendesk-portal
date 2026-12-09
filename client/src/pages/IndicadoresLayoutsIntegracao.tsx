import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  LayoutGrid,
  Monitor,
  Network,
  PackageCheck,
  Rows3,
  PauseCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";

import PanelHeader from "@/components/PanelHeader";
import FreshnessStamp from "@/components/FreshnessStamp";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import LayoutIntegracaoCard from "@/components/indicadores/LayoutIntegracaoCard";
import AvisosLayoutsModal from "@/components/indicadores/AvisosLayoutsModal";
import RecebimentoLayoutsModal from "@/components/indicadores/RecebimentoLayoutsModal";
import { useAuth } from "@/_core/hooks/useAuth";
import { ACTIONS, MODULES, hasPermission } from "@shared/permissions";
import LayoutsLinhas from "@/components/indicadores/LayoutsLinhas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { useAgora } from "@/hooks/useAgora";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarDataHoraBr } from "@shared/datas";
import {
  estadoDoLayout,
  formatarContagem,
  ordenarLayouts,
  resumoLayouts,
} from "@shared/layoutsIntegracao";

/** A API é revisitada a cada minuto; a contagem dos cards anda a cada segundo, no navegador. */
const REFRESH_MS = 60_000;

/** Filtro ligado pelos KPIs clicáveis. */
type Foco = "todos" | "atrasadas" | "criticas";

/** Visualização escolhida — preferência de cada pessoa, guardada no navegador. */
type Visao = "cards" | "linhas";
const CHAVE_VISAO = "layouts-integracao:visao";
function lerVisao(): Visao {
  try {
    return localStorage.getItem(CHAVE_VISAO) === "linhas" ? "linhas" : "cards";
  } catch {
    return "cards";
  }
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * **Indicadores → Layouts Integração.**
 *
 * Um card por layout da consulta 1051, com a última exportação, o próximo acionamento e a contagem
 * regressiva até ele. Painel "bate o olho": as atrasadas sobem para o topo em vermelho, e os KPIs
 * filtram ao clicar. Regras em `shared/layoutsIntegracao.ts`.
 */
export default function IndicadoresLayoutsIntegracao() {
  const [, setLocation] = useLocation();
  const agora = useAgora(1000);
  const [busca, setBusca] = useState("");
  const [foco, setFoco] = useState<Foco>("todos");
  const [visao, setVisao] = useState<Visao>(lerVisao);
  const escolherVisao = (v: Visao) => {
    setVisao(v);
    try {
      localStorage.setItem(CHAVE_VISAO, v);
    } catch {
      /* navegador sem armazenamento (aba anônima, bloqueio): a escolha vale só nesta visita */
    }
  };
  const [avisosAbertos, setAvisosAbertos] = useState(false);
  const [recebimentoAberto, setRecebimentoAberto] = useState(false);
  const { user } = useAuth();
  /* Configurar avisos é de quem EDITA o painel — o servidor confere de novo em cada endpoint. */
  const podeEditar = hasPermission(user, MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.UPDATE);

  const query = trpc.indicadores.getLayoutsIntegracao.useQuery(undefined, {
    refetchInterval: REFRESH_MS,
    staleTime: REFRESH_MS,
  });
  const utils = trpc.useUtils();
  const [atualizando, setAtualizando] = useState(false);

  async function atualizar() {
    setAtualizando(true);
    try {
      utils.indicadores.getLayoutsIntegracao.setData(
        undefined,
        await utils.indicadores.getLayoutsIntegracao.fetch({ forcar: true }),
      );
    } finally {
      setAtualizando(false);
    }
  }

  const layouts = useMemo(() => query.data?.layouts ?? [], [query.data]);
  /* Recebimento pelo FTP dos cards que o têm ligado — no mesmo ritmo da 1051. */
  const recebimentosQuery = trpc.indicadores.getLayoutsRecebimento.useQuery(undefined, {
    refetchInterval: REFRESH_MS,
    staleTime: REFRESH_MS,
  });
  const recebimentos = recebimentosQuery.data ?? {};
  const resumo = resumoLayouts(layouts, agora);

  /* Ordenação e filtro a cada segundo: a ordem depende do tempo (quem atrasa sobe), e são ~40 itens. */
  const visiveis = useMemo(() => {
    const termo = semAcento(busca.trim());
    return ordenarLayouts(layouts, agora).filter((l) => {
      if (foco === "atrasadas" && estadoDoLayout(l, agora).situacao !== "atrasada") return false;
      if (foco === "criticas" && l.prioridade.nivel < 5) return false;
      if (!termo) return true;
      return semAcento(l.nome).includes(termo) || semAcento(l.pasta).includes(termo);
    });
  }, [layouts, agora, busca, foco]);

  const alternarFoco = (f: Foco) => setFoco((atual) => (atual === f ? "todos" : f));
  const carregando = query.isLoading;
  const buscadoEm = query.data?.buscadoEm;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-background">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/indicadores")}
          icon={Network}
          title="Layouts Integração"
          subtitle="Última atualização e contagem para a próxima, por layout"
          color="cyan"
          actions={
            <>
              <FreshnessStamp
                primary={buscadoEm ? formatarDataHoraBr(buscadoEm).slice(11) : null}
                primaryLabel="Atualizado às"
                primaryTitle="Última leitura do painel na API (revisita a cada minuto)"
                live={!query.isError}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="rounded-lg text-muted-foreground hover:text-foreground"
                onClick={atualizar}
                disabled={atualizando || query.isFetching}
                title="Atualizar os layouts pela API"
              >
                <RefreshCw
                  className={cn(
                    "mr-1 h-4 w-4",
                    (atualizando || query.isFetching) && "animate-spin",
                  )}
                />
                <span className="hidden text-xs sm:inline">
                  {atualizando ? "Atualizando..." : "Atualizar"}
                </span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="rounded-lg text-muted-foreground hover:text-foreground"
                onClick={() => setLocation("/indicadores/layouts-integracao/painel")}
                title="Abrir em tela cheia para o telão"
              >
                <Monitor className="mr-1 h-4 w-4" />
                <span className="hidden text-xs sm:inline">Modo TV</span>
              </Button>
              {podeEditar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="rounded-lg text-muted-foreground hover:text-foreground"
                  onClick={() => setAvisosAbertos(true)}
                  title="Configurar avisos por WhatsApp de layout atrasado"
                >
                  <BellRing className="mr-1 h-4 w-4" />
                  <span className="hidden text-xs sm:inline">Avisos</span>
                </Button>
              )}
              {podeEditar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="rounded-lg text-muted-foreground hover:text-foreground"
                  onClick={() => setRecebimentoAberto(true)}
                  title="Configurar a confirmação de recebimento pelo FTP"
                >
                  <PackageCheck className="mr-1 h-4 w-4" />
                  <span className="hidden text-xs sm:inline">Recebimento</span>
                </Button>
              )}
            </>
          }
        />

        <KpiGrid cols={4}>
          <KpiCard
            title="Layouts"
            value={resumo.total}
            sublabel={`${resumo.emDia} normais · ${resumo.emRisco} em risco${resumo.semAgendamento ? ` · ${resumo.semAgendamento} sem agendamento` : ""}`}
            loading={carregando}
            icon={<Network className="h-4 w-4" />}
            iconColor="text-cyan-600"
            onClick={() => setFoco("todos")}
            active={foco === "todos"}
            valueClassName="tabular-nums"
          />
          <KpiCard
            title="Atrasadas"
            value={resumo.atrasadas}
            sublabel="passaram do próximo acionamento"
            loading={carregando}
            icon={<AlertTriangle className="h-4 w-4" />}
            iconColor="text-red-500"
            tone={resumo.atrasadas > 0 ? "danger" : "default"}
            pulse={resumo.atrasadas > 0}
            tooltip="Clique para ver só as atrasadas"
            onClick={() => alternarFoco("atrasadas")}
            active={foco === "atrasadas"}
            valueClassName={cn("tabular-nums", resumo.atrasadas > 0 && "text-red-600")}
          />
          <KpiCard
            title="Próxima atualização"
            value={resumo.proximaEm != null ? formatarContagem(resumo.proximaEm - agora) : "—"}
            sublabel={
              resumo.proximaEm != null
                ? `às ${formatarDataHoraBr(resumo.proximaEm).slice(11)}`
                : "nenhuma agendada"
            }
            loading={carregando}
            icon={<CalendarClock className="h-4 w-4" />}
            iconColor="text-emerald-600"
            valueClassName="font-mono tabular-nums"
          />
          <KpiCard
            title="Críticas"
            value={resumo.criticas}
            sublabel="prioridade 5"
            loading={carregando}
            icon={<ShieldAlert className="h-4 w-4" />}
            iconColor="text-orange-500"
            tooltip="Clique para ver só os layouts de prioridade crítica"
            onClick={() => alternarFoco("criticas")}
            active={foco === "criticas"}
            valueClassName="tabular-nums"
            /* Mesmo laranja claro dos cards de prioridade crítica — o KPI e os cards falam da mesma coisa. */
            className="border-orange-200 bg-orange-50 dark:border-orange-900/60 dark:bg-orange-950/25"
          />
        </KpiGrid>

        {/* Mesma grade do KpiGrid acima (1 → 2 → 4 colunas, gap-3): o seletor + a busca ocupam a
            coluna do card "Críticas" e alinham com ele em qualquer largura. */}
        <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <p className="text-sm text-muted-foreground lg:col-span-3">
            {contar(visiveis.length, "layout", "layouts")}
            {foco === "atrasadas" && " atrasados"}
            {foco === "criticas" && " críticos"}
          </p>
          <div className="flex min-w-0 items-center gap-2">
            {/* Cards | Linhas — a escolha fica no navegador de cada pessoa. */}
            <div
              className="flex shrink-0 rounded-lg border bg-card p-0.5"
              role="group"
              aria-label="Visualização"
            >
              {(
                [
                  { valor: "cards", rotulo: "Cards", Icone: LayoutGrid },
                  { valor: "linhas", rotulo: "Linhas", Icone: Rows3 },
                ] as const
              ).map(({ valor, rotulo, Icone }) => (
                <button
                  key={valor}
                  type="button"
                  onClick={() => escolherVisao(valor)}
                  aria-pressed={visao === valor}
                  title={`Ver em ${rotulo.toLowerCase()}`}
                  className={cn(
                    "flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition",
                    visao === valor
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icone className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">{rotulo}</span>
                </button>
              ))}
            </div>
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Buscar layout ou pasta..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
              {busca && (
                <button
                  type="button"
                  onClick={() => setBusca("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Limpar busca"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {carregando ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-56 w-full rounded-xl" />
            ))}
          </div>
        ) : query.error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            {query.error.message}
          </div>
        ) : visiveis.length === 0 ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-center text-muted-foreground">
            <PauseCircle className="h-8 w-8" />
            <p className="text-sm">
              {layouts.length === 0
                ? "A consulta não devolveu layouts."
                : "Nenhum layout no filtro atual."}
            </p>
          </div>
        ) : visao === "linhas" ? (
          <LayoutsLinhas layouts={visiveis} agora={agora} recebimentos={recebimentos} />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {visiveis.map((l) => (
              <LayoutIntegracaoCard
                key={l.chave}
                layout={l}
                agora={agora}
                recebimento={recebimentos[l.chave]}
              />
            ))}
          </div>
        )}
      </div>
      {podeEditar && (
        <AvisosLayoutsModal
          open={avisosAbertos}
          onOpenChange={setAvisosAbertos}
          layouts={layouts}
        />
      )}
      {podeEditar && (
        <RecebimentoLayoutsModal
          open={recebimentoAberto}
          onOpenChange={setRecebimentoAberto}
          layouts={layouts}
        />
      )}
    </div>
  );
}
