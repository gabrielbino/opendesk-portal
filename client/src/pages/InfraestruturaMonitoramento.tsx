import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BellRing,
  Monitor,
  Globe,
  Layers,
  RefreshCw,
  Server,
  Timer,
  Wifi,
} from "lucide-react";

import PanelHeader from "@/components/PanelHeader";
import FreshnessStamp from "@/components/FreshnessStamp";
import AlternarCardsLinhas, { useFormatoLista } from "@/components/AlternarCardsLinhas";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import SegmentedTabs from "@/components/SegmentedTabs";
import {
  AntenaCard,
  AntenasLinhas,
  MonitorCard,
  MonitoresLinhas,
} from "@/components/infraestrutura/CartoesInfra";
import AvisosInfraModal from "@/components/infraestrutura/AvisosInfraModal";
import HistoricoInfraModal from "@/components/infraestrutura/HistoricoInfraModal";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarDataHoraBr } from "@shared/datas";
import {
  agruparPorSecao,
  contarSituacoes,
  ordenarPorUrgencia,
  type StatusMonitor,
} from "@shared/infraestrutura";

/** O Grafana do provedor de TI atualiza a cada 30 s; o servidor guarda a foto pelo mesmo tempo. */
const REFRESH_MS = 30_000;

const GRADE = "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4";
/** Serviços do servidor: 5 por linha a partir do `xl` (pedido do negócio) — são 10 quadros, 2 linhas cheias. */
const GRADE_SERVICOS = "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5";

const ehLink = (m: StatusMonitor) => /link/i.test(m.secao);

/**
 * As visões são assuntos diferentes (link/serviço × rede Wi-Fi), e o operador escolhe qual quer
 * ver — ou o **Unificado**, com todos os grupos, cada um na sua seção. A escolha fica por pessoa no
 * navegador; a aba que NÃO está à vista mostra a contagem de falhas no selo, para um problema do
 * outro lado não passar despercebido.
 */
type Visao = "servicos" | "antenas" | "unificado";
const CHAVE_VISAO = "infraestrutura:visao";

function lerVisao(): Visao {
  try {
    const v = localStorage.getItem(CHAVE_VISAO);
    return v === "antenas" || v === "unificado" ? v : "servicos";
  } catch {
    return "servicos";
  }
}

function SeloFalhas({ n }: { n: number }) {
  if (n === 0) return null;
  return (
    <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold tabular-nums text-white">
      {n}
    </span>
  );
}

/**
 * **Administração → Monitoramento** (só admin, como todo o módulo) — o painel principal do Grafana do provedor de TI (links de
 * internet + serviços do servidor do ERP) e as antenas Wi-Fi, no padrão do portal. Leitura pura:
 * o que é "OK" é o que o mapeamento de cada quadro do Grafana diz (ver `shared/infraestrutura.ts`).
 */
export default function InfraestruturaMonitoramento() {
  const [, setLocation] = useLocation();
  const [avisosAbertos, setAvisosAbertos] = useState(false);
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [soProblemas, setSoProblemas] = useState(false);
  const [visao, setVisaoState] = useState<Visao>(lerVisao);
  /* Cards | Linhas — por pessoa, e vale para as duas abas (os grupos ficam nas duas formas). */
  const [formato, setFormato] = useFormatoLista("infraestrutura:formato");
  const setVisao = (v: Visao) => {
    setVisaoState(v);
    try {
      localStorage.setItem(CHAVE_VISAO, v);
    } catch {
      /* sem armazenamento (aba anônima): a escolha vale só nesta visita */
    }
  };

  const query = trpc.infraestrutura.monitoramento.useQuery(undefined, {
    refetchInterval: REFRESH_MS,
    staleTime: REFRESH_MS,
    retry: 1,
  });
  const utils = trpc.useUtils();
  const [atualizando, setAtualizando] = useState(false);

  async function atualizar() {
    setAtualizando(true);
    try {
      utils.infraestrutura.monitoramento.setData(
        undefined,
        await utils.infraestrutura.monitoramento.fetch({ forcar: true }),
      );
    } finally {
      setAtualizando(false);
    }
  }

  const monitores = useMemo(() => query.data?.monitores ?? [], [query.data]);
  const antenas = useMemo(() => query.data?.antenas ?? [], [query.data]);
  /* Itens monitorados hoje: entram nas estatísticas com 100% quando não falharam. */
  const catalogo = useMemo(
    () => [
      ...monitores.map((m) => ({
        chave: m.chave,
        nome: m.nome,
        onde: m.host,
        grupo: m.secao || "Serviços",
        tipo: ehLink(m) ? ("link" as const) : ("servico" as const),
      })),
      ...antenas.map((a) => ({
        chave: a.chave,
        nome: `Antena ${a.nome}`,
        onde: a.host,
        grupo: "Antenas Wi-Fi",
        tipo: "antena" as const,
      })),
    ],
    [monitores, antenas],
  );
  const links = contarSituacoes(monitores.filter(ehLink));
  const servicos = contarSituacoes(monitores.filter((m) => !ehLink(m)));
  const radios = contarSituacoes(antenas);
  const falhasServicos = links.falha + servicos.falha;
  const atencaoServicos = links.atencao + servicos.atencao + links.sem_dados + servicos.sem_dados;
  const atencaoAntenas = radios.atencao + radios.sem_dados;
  const mostrarServicos = visao !== "antenas";
  const mostrarAntenas = visao !== "servicos";
  const falhas = (mostrarServicos ? falhasServicos : 0) + (mostrarAntenas ? radios.falha : 0);
  const atencao = (mostrarServicos ? atencaoServicos : 0) + (mostrarAntenas ? atencaoAntenas : 0);
  const comLatencia = antenas.filter((a) => a.ping && a.latenciaMs != null);
  const latenciaMedia = comLatencia.length
    ? comLatencia.reduce((t, a) => t + (a.latenciaMs ?? 0), 0) / comLatencia.length
    : null;

  const secoes = useMemo(
    () =>
      agruparPorSecao(monitores)
        .map((s) => ({
          ...s,
          monitores: ordenarPorUrgencia(
            soProblemas ? s.monitores.filter((m) => m.situacao !== "ok") : s.monitores,
          ),
        }))
        .filter((s) => s.monitores.length > 0),
    [monitores, soProblemas],
  );
  const antenasVisiveis = useMemo(
    () => ordenarPorUrgencia(soProblemas ? antenas.filter((a) => a.situacao !== "ok") : antenas),
    [antenas, soProblemas],
  );

  const carregando = query.isLoading;
  const buscadoEm = query.data?.buscadoEm;
  const nada =
    !carregando &&
    !query.isError &&
    (!mostrarServicos || secoes.length === 0) &&
    (!mostrarAntenas || antenasVisiveis.length === 0);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-background">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/admin")}
          icon={Activity}
          title="Monitoramento"
          subtitle="Links de internet, serviços do servidor do ERP e antenas Wi-Fi"
          color="sky"
          actions={
            <>
              <FreshnessStamp
                primary={buscadoEm ? formatarDataHoraBr(buscadoEm).slice(11) : null}
                primaryLabel="Atualizado às"
                primaryTitle="Última leitura do Grafana (revisita a cada 30 segundos)"
                live={!query.isError}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="rounded-lg text-muted-foreground hover:text-foreground"
                onClick={atualizar}
                disabled={atualizando || query.isFetching}
                title="Ler o Grafana agora"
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
                onClick={() => setLocation("/admin/monitoramento/painel")}
                title="Abrir em tela cheia para o telão"
              >
                <Monitor className="mr-1 h-4 w-4" />
                <span className="hidden text-xs sm:inline">Modo TV</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="rounded-lg text-muted-foreground hover:text-foreground"
                onClick={() => setHistoricoAberto(true)}
                title="Histórico de falhas e reativações (até 90 dias)"
              >
                <BarChart3 className="mr-1 h-4 w-4" />
                <span className="hidden text-xs sm:inline">Estatísticas</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="rounded-lg text-muted-foreground hover:text-foreground"
                onClick={() => setAvisosAbertos(true)}
                title="Configurar avisos por WhatsApp de serviço parado"
              >
                <BellRing className="mr-1 h-4 w-4" />
                <span className="hidden text-xs sm:inline">Avisos</span>
              </Button>
            </>
          }
        />

        <SegmentedTabs
          value={visao}
          onValueChange={(v) => setVisao(v as Visao)}
          options={[
            {
              value: "servicos",
              label: "Links e serviços",
              icon: <Globe className="h-4 w-4" />,
              badge: visao === "servicos" ? null : <SeloFalhas n={falhasServicos} />,
            },
            {
              value: "antenas",
              label: "Antenas",
              icon: <Wifi className="h-4 w-4" />,
              badge: visao === "antenas" ? null : <SeloFalhas n={radios.falha} />,
            },
            {
              value: "unificado",
              label: "Unificado",
              icon: <Layers className="h-4 w-4" />,
              badge:
                visao === "unificado" ? null : <SeloFalhas n={falhasServicos + radios.falha} />,
            },
          ]}
        />

        <KpiGrid cols={visao === "unificado" ? 4 : 3}>
          <KpiCard
            title="Problemas"
            value={falhas}
            sublabel={
              atencao > 0
                ? `${contar(atencao, "item", "itens")} em atenção ou sem dados`
                : "nada fora do normal"
            }
            loading={carregando}
            icon={<AlertTriangle className="h-4 w-4" />}
            iconColor="text-red-500"
            tone={falhas > 0 ? "danger" : atencao > 0 ? "warning" : "success"}
            pulse={falhas > 0}
            tooltip="Clique para ver só o que não está OK"
            onClick={() => setSoProblemas((v) => !v)}
            active={soProblemas}
            valueClassName={cn("tabular-nums", falhas > 0 && "text-red-600")}
          />
          {mostrarServicos && (
            <>
              <KpiCard
                title="Links de internet"
                value={`${links.ok}/${links.total}`}
                sublabel={links.falha > 0 ? `${contar(links.falha, "link", "links")} fora` : "UP"}
                loading={carregando}
                icon={<Globe className="h-4 w-4" />}
                iconColor="text-sky-600"
                tone={links.falha > 0 ? "danger" : "default"}
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Serviços"
                value={`${servicos.ok}/${servicos.total}`}
                sublabel={
                  servicos.falha > 0 ? contar(servicos.falha, "parado", "parados") : "todos rodando"
                }
                loading={carregando}
                icon={<Server className="h-4 w-4" />}
                iconColor="text-indigo-600"
                tone={servicos.falha > 0 ? "danger" : "default"}
                valueClassName="tabular-nums"
              />
            </>
          )}
          {mostrarAntenas && (
            <>
              <KpiCard
                title="Antenas online"
                value={`${radios.ok + radios.atencao}/${radios.total}`}
                sublabel={radios.falha > 0 ? `${radios.falha} fora do ar` : "todas respondendo"}
                loading={carregando}
                icon={<Wifi className="h-4 w-4" />}
                iconColor="text-emerald-600"
                tone={radios.falha > 0 ? "danger" : "default"}
                valueClassName="tabular-nums"
              />
              {/* No Unificado o espaço é de Links · Serviços · Antenas; a latência fica na aba Antenas. */}
              {visao === "antenas" && (
                <KpiCard
                  title="Latência média"
                  value={
                    latenciaMedia == null
                      ? "—"
                      : `${latenciaMedia.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ms`
                  }
                  sublabel="das antenas online (ping)"
                  loading={carregando}
                  icon={<Timer className="h-4 w-4" />}
                  iconColor="text-sky-600"
                  valueClassName="tabular-nums"
                />
              )}
            </>
          )}
        </KpiGrid>

        {query.isError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            {query.error.message}
          </div>
        )}
        {query.data?.avisos.map((a) => (
          <div
            key={a}
            className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300"
          >
            {a}
          </div>
        ))}

        {carregando ? (
          <div className={GRADE}>
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-24 rounded-xl" />
            ))}
          </div>
        ) : (
          <>
            {/* Cards | Linhas — à direita, acima dos grupos. */}
            <div className="flex justify-end">
              <AlternarCardsLinhas valor={formato} onChange={setFormato} />
            </div>
            {mostrarServicos &&
              secoes.map((s) => (
                <section key={s.titulo} className="space-y-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {s.titulo || "Serviços"}
                  </h2>
                  {formato === "linhas" ? (
                    <MonitoresLinhas monitores={s.monitores} />
                  ) : (
                    <div className={s.monitores.some(ehLink) ? GRADE : GRADE_SERVICOS}>
                      {s.monitores.map((m) => (
                        <MonitorCard key={m.id} monitor={m} />
                      ))}
                    </div>
                  )}
                </section>
              ))}
            {mostrarAntenas && antenasVisiveis.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Antenas Wi-Fi
                </h2>
                {formato === "linhas" ? (
                  <AntenasLinhas antenas={antenasVisiveis} />
                ) : (
                  /* Antenas numa linha só a partir do lg (pedido do negócio): são poucas (6) e se comparam lado a lado. */
                  <div
                    className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:[grid-template-columns:var(--cols)]"
                    style={{
                      ["--cols" as string]: `repeat(${Math.max(antenasVisiveis.length, 1)}, minmax(0, 1fr))`,
                    }}
                  >
                    {antenasVisiveis.map((a) => (
                      <AntenaCard key={a.host} antena={a} />
                    ))}
                  </div>
                )}
              </section>
            )}
            {nada && (
              <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
                {soProblemas ? "Tudo OK — nenhum item fora do normal." : "Nada a mostrar."}
              </p>
            )}
          </>
        )}
        <HistoricoInfraModal
          open={historicoAberto}
          onOpenChange={setHistoricoAberto}
          catalogo={catalogo}
        />
        <AvisosInfraModal
          open={avisosAbertos}
          onOpenChange={setAvisosAbertos}
          monitores={monitores}
          antenas={antenas}
        />
      </div>
    </div>
  );
}
