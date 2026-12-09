import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import {
  AlertTriangle,
  CalendarClock,
  Calculator,
  CheckCircle2,
  FilePlus2,
  FileText,
  Handshake,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import KpiGrid from "@/components/KpiGrid";
import PanelHeader from "@/components/PanelHeader";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import SegmentedTabs from "@/components/SegmentedTabs";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import ContratoDetalheModal, { type AcoesDoContrato } from "@/components/repasses/ContratoDetalheModal";
import ContratoFormModal, { type ModoFormulario } from "@/components/repasses/ContratoFormModal";
import ContratosTabela from "@/components/repasses/ContratosTabela";
import ExcluirContratoDialog from "@/components/repasses/ExcluirContratoDialog";
import RepassesRulesModal from "@/components/repasses/RepassesRulesModal";
import ApuracaoPainel from "@/components/repasses/apuracao/ApuracaoPainel";
import { dbToUi, formatarBRL, type Contrato } from "@/components/repasses/contratoTela";
import KpiCard from "@/components/templates/KpiCard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/_core/hooks/useAuth";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { contar, plural } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { ACTIONS, MODULES, hasPermission } from "@shared/permissions";
import { DIAS_A_VENCER, GRUPOS, soDigitos, type Estado, type Grupo, type Situacao } from "@shared/repasses";

type FiltroEstado = Estado | "Todos";
type FiltroGrupo = Grupo | "Todos";
type FiltroSituacao = Situacao | "Todas" | "Exclusão pendente";

const ROTA = "/contratos/repasses";

/**
 * Repasses (Gestão de Negócios → Contratos) — painel dos contratos de repasse. Ver
 * docs/repasses-handoff.md. Esta página só COMPÕE: as peças moram em `components/repasses/*`.
 *
 * De cima para baixo: cabeçalho (Regras + Novo contrato) · estado · grupo · aviso de exclusões
 * pendentes (admin) · KPIs que são filtros · tabela · modais.
 */
export default function Repasses() {
  const [, setLocation] = useLocation();
  const parametros = useSearch();
  const { user } = useAuth();
  const podeCriar = hasPermission(user, MODULES.REPASSES, ACTIONS.CREATE);
  const podeEditar = hasPermission(user, MODULES.REPASSES, ACTIONS.UPDATE);
  const podeExcluir = hasPermission(user, MODULES.REPASSES, ACTIONS.DELETE);
  /* Admin exclui direto e decide os pedidos; os demais PEDEM a exclusão. */
  const isAdmin = user?.role === "admin";

  const [estado, setEstado] = useState<FiltroEstado>("SC");
  const [grupo, setGrupo] = useState<FiltroGrupo>("Todos");
  const [situacao, setSituacao] = useState<FiltroSituacao>("Todas");
  const [busca, setBusca] = useState("");
  const [regrasAbertas, setRegrasAbertas] = useState(false);
  const [detalheId, setDetalheId] = useState<number | null>(null);
  const [formulario, setFormulario] = useState<ModoFormulario | null>(null);
  const [aExcluir, setAExcluir] = useState<Contrato | null>(null);
  const [vista, setVista] = useState<"contratos" | "apuracao">("contratos");
  const confirmacao = useConfirmacao();

  const utils = trpc.useUtils();
  const lista = trpc.repasses.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const recusar = trpc.repasses.recusarExclusao.useMutation({
    onSuccess: () => {
      utils.repasses.list.invalidate();
      toast.success("Exclusão recusada — o contrato voltou ao painel.");
    },
    onError: (e) => toast.error(e.message),
  });

  const todos = useMemo(() => (lista.data ?? []).map(dbToUi), [lista.data]);

  /* Recorte de escopo (estado + grupo) — vale para KPIs, contagens e tabela. */
  const noEscopo = (c: Contrato) =>
    (estado === "Todos" || c.estado === estado) && (grupo === "Todos" || c.grupo === grupo);
  const doEstado = useMemo(() => todos.filter((c) => estado === "Todos" || c.estado === estado), [todos, estado]);
  const ativos = useMemo(() => todos.filter((c) => !c.exclusaoPendente && noEscopo(c)), [todos, estado, grupo]);
  /* Pendente de exclusão sai do painel: só admin o recebe do servidor, e só no filtro próprio. */
  const pendentes = useMemo(() => todos.filter((c) => c.exclusaoPendente), [todos]);

  const kpis = useMemo(() => {
    const conta = (s: Situacao) => ativos.filter((c) => c.situacao === s).length;
    const emVigor = ativos.filter((c) => c.situacao !== "Vencido");
    return {
      vigentes: conta("Vigente"),
      aVencer: conta("A vencer"),
      vencidos: conta("Vencido"),
      /* Média do que está EM VIGOR: gatilho de contrato vencido não é compromisso de ninguém. */
      gatilhoMedio: emVigor.length ? emVigor.reduce((s, c) => s + c.gatilhoMensal, 0) / emVigor.length : 0,
      emVigor: emVigor.length,
    };
  }, [ativos]);

  const visiveis = useMemo(() => {
    const base =
      situacao === "Exclusão pendente"
        ? pendentes.filter(noEscopo)
        : situacao === "Todas"
          ? ativos
          : ativos.filter((c) => c.situacao === situacao);
    const termo = busca.trim().toLowerCase();
    if (!termo) return base;
    const digitos = soDigitos(termo);
    return base.filter(
      (c) =>
        c.parceiro.toLowerCase().includes(termo) ||
        (c.apelidoInterno ?? "").toLowerCase().includes(termo) ||
        (digitos.length >= 2 && soDigitos(c.cnpj).includes(digitos)),
    );
  }, [ativos, pendentes, situacao, busca, estado, grupo]);

  /* O detalhe lê da lista viva: depois de editar, a modal mostra o dado novo sem reabrir. */
  const detalhe = detalheId == null ? null : todos.find((c) => c.id === detalheId) ?? null;

  /* `?contrato=ID` (link do aviso no sino) abre o contrato em foco, uma vez. */
  useEffect(() => {
    const id = Number(new URLSearchParams(parametros).get("contrato"));
    if (!id || !lista.data) return;
    if (todos.some((c) => c.id === id)) setDetalheId(id);
    else toast.info("Esse contrato não está mais disponível — pode ter sido excluído ou restaurado.");
    setLocation(ROTA, { replace: true });
  }, [parametros, lista.data]);

  const restaurar = (c: Contrato) =>
    confirmacao.confirmar({
      title: "Recusar a exclusão?",
      description: `O contrato de ${c.parceiro} volta ao painel e ${
        c.exclusaoPendente?.solicitadaPorNome ?? "quem pediu"
      } é avisado no sino.`,
      confirmLabel: "Restaurar contrato",
      onConfirm: () => recusar.mutateAsync({ id: c.id! }),
    });

  const acoes: AcoesDoContrato = {
    onEditar: podeEditar ? (c) => setFormulario({ tipo: "editar", contrato: c }) : undefined,
    onRenovar: podeEditar ? (c) => setFormulario({ tipo: "renovar", contrato: c }) : undefined,
    onExcluir: podeExcluir ? (c) => setAExcluir(c) : undefined,
    onRestaurar: isAdmin ? restaurar : undefined,
    rotuloExcluir: isAdmin ? "Excluir" : "Pedir exclusão",
  };

  /* Clicar no KPI liga o filtro; clicar de novo desliga. */
  const alternarSituacao = (s: FiltroSituacao) => setSituacao((atual) => (atual === s ? "Todas" : s));

  const tituloDaTabela = [
    estado === "Todos" ? "Unificado" : estado,
    grupo === "Todos" ? "todos os grupos" : grupo,
    ...(situacao === "Todas" ? [] : [situacao]),
  ].join(" · ");

  const carregando = lista.isLoading;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-background">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/contratos")}
          backLabel="Contratos"
          icon={Handshake}
          title="Repasses"
          subtitle="Contratos comerciais de repasse com farmácias e associativismos"
          color="sky"
          tabs={[
            { value: "contratos", label: "Contratos", icon: <FileText className="mr-1.5 h-3.5 w-3.5" /> },
            { value: "apuracao", label: "Apuração", icon: <Calculator className="mr-1.5 h-3.5 w-3.5" /> },
          ]}
          activeTab={vista}
          onTabChange={(v) => setVista(v as "contratos" | "apuracao")}
          tabsClassName="sm:max-w-xs"
          actions={
            <div className="flex items-center gap-2">
              <PanelHeaderActions onRegras={() => setRegrasAbertas(true)} />
              {podeCriar && (
                <Button
                  size="sm"
                  className="gap-1.5 bg-sky-600 text-white hover:bg-sky-700"
                  onClick={() =>
                    setFormulario({
                      tipo: "novo",
                      escopo: {
                        estado: estado === "Todos" ? "SC" : estado,
                        grupo: grupo === "Todos" ? "Farmácias" : grupo,
                      },
                    })
                  }
                >
                  <FilePlus2 className="h-4 w-4" />
                  <span className="hidden sm:inline">Novo contrato</span>
                  <span className="sm:hidden">Novo</span>
                </Button>
              )}
            </div>
          }
        />

        <SegmentedTabs
          value={estado}
          onValueChange={(v) => setEstado(v as FiltroEstado)}
          options={[
            { value: "SC", label: "SC" },
            { value: "RS", label: "RS" },
            { value: "Todos", label: "Unificado" },
          ]}
        />

        {vista === "apuracao" ? (
          <ApuracaoPainel estado={estado} podeEditar={podeEditar} />
        ) : (
        <>
        {/* Grupo: chips com contagem (do estado escolhido, sem os pendentes). */}
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Grupo">
          {(["Todos", ...GRUPOS] as FiltroGrupo[]).map((g) => {
            const ativo = grupo === g;
            const n = doEstado.filter((c) => !c.exclusaoPendente && (g === "Todos" || c.grupo === g)).length;
            return (
              <button
                key={g}
                type="button"
                onClick={() => setGrupo(g)}
                aria-pressed={ativo}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition",
                  ativo
                    ? "border-sky-700 bg-sky-700 text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-border dark:bg-card dark:text-muted-foreground",
                )}
              >
                {g === "Todos" ? "Todos os grupos" : g}
                <span
                  className={cn(
                    "inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1 py-0.5 text-[10px] font-bold tabular-nums",
                    ativo ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500 dark:bg-muted",
                  )}
                >
                  {n}
                </span>
              </button>
            );
          })}
        </div>

        {/* Pedidos de exclusão aguardando o admin: chamar atenção sem esconder o resto do painel. */}
        {isAdmin && pendentes.length > 0 && situacao !== "Exclusão pendente" && (
          <div className="flex flex-col gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            <p className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                <strong>{contar(pendentes.length, "pedido", "pedidos")}</strong> de exclusão{" "}
                {plural(pendentes.length, "aguarda", "aguardam")} a sua decisão.
              </span>
            </p>
            <Button
              size="sm"
              variant="outline"
              className="border-rose-300 bg-white text-rose-800 hover:bg-rose-100 dark:bg-transparent"
              onClick={() => {
                setEstado("Todos");
                setGrupo("Todos");
                setSituacao("Exclusão pendente");
              }}
            >
              Ver pedidos
            </Button>
          </div>
        )}

        <KpiGrid cols={4}>
          <KpiCard
            title="Vigentes"
            value={carregando ? "—" : kpis.vigentes}
            loading={carregando}
            icon={<CheckCircle2 className="h-4 w-4" />}
            iconColor="text-emerald-500"
            sublabel={`vencem em mais de ${DIAS_A_VENCER} dias`}
            valueClassName="tabular-nums text-emerald-700 dark:text-emerald-400"
            onClick={() => alternarSituacao("Vigente")}
            active={situacao === "Vigente"}
            tooltip="Clique para ver só os vigentes; clique de novo para voltar."
          />
          <KpiCard
            title="A vencer"
            value={carregando ? "—" : kpis.aVencer}
            loading={carregando}
            icon={<CalendarClock className="h-4 w-4" />}
            iconColor="text-amber-500"
            sublabel={`vencem em até ${DIAS_A_VENCER} dias — renegociar`}
            tone={kpis.aVencer > 0 ? "warning" : "default"}
            valueClassName="tabular-nums text-amber-700 dark:text-amber-400"
            onClick={() => alternarSituacao("A vencer")}
            active={situacao === "A vencer"}
            tooltip="Clique para ver só os que vencem em breve."
          />
          <KpiCard
            title="Vencidos"
            value={carregando ? "—" : kpis.vencidos}
            loading={carregando}
            icon={<XCircle className="h-4 w-4" />}
            iconColor="text-rose-500"
            sublabel="passaram do fim da vigência"
            tone={kpis.vencidos > 0 ? "danger" : "default"}
            valueClassName="tabular-nums text-rose-700 dark:text-rose-400"
            onClick={() => alternarSituacao("Vencido")}
            active={situacao === "Vencido"}
            tooltip="Clique para ver só os vencidos."
          />
          <KpiCard
            title="Gatilho médio"
            value={carregando ? "—" : formatarBRL(kpis.gatilhoMedio)}
            loading={carregando}
            icon={<TrendingUp className="h-4 w-4" />}
            iconColor="text-sky-500"
            sublabel={`média de ${contar(kpis.emVigor, "contrato em vigor", "contratos em vigor")}`}
            valueClassName="tabular-nums"
            tooltip="Média do gatilho mensal dos contratos vigentes e a vencer (vencido não entra)."
          />
        </KpiGrid>

        {carregando ? (
          <div className="space-y-2 rounded-xl border border-border bg-card p-4" aria-busy="true">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : lista.error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            <p className="font-semibold">Não foi possível carregar os contratos.</p>
            <p className="mt-1 text-xs">{lista.error.message}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => lista.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : (
          <ContratosTabela
            titulo={tituloDaTabela}
            contratos={visiveis}
            busca={busca}
            onBusca={setBusca}
            onAbrir={(c) => setDetalheId(c.id)}
            acoes={acoes}
          />
        )}
        </>
        )}
      </div>

      <RepassesRulesModal open={regrasAbertas} onOpenChange={setRegrasAbertas} />
      <ContratoDetalheModal
        contrato={detalhe}
        onClose={() => setDetalheId(null)}
        acoes={{
          ...acoes,
          /* Ação que abre outra modal fecha o detalhe antes — duas modais empilhadas no celular não cabem. */
          onEditar: acoes.onEditar && ((c) => (setDetalheId(null), acoes.onEditar!(c))),
          onRenovar: acoes.onRenovar && ((c) => (setDetalheId(null), acoes.onRenovar!(c))),
          onExcluir: acoes.onExcluir && ((c) => (setDetalheId(null), acoes.onExcluir!(c))),
          onRestaurar: acoes.onRestaurar && ((c) => (setDetalheId(null), acoes.onRestaurar!(c))),
        }}
      />
      <ContratoFormModal
        modo={formulario}
        onClose={() => setFormulario(null)}
        onSalvo={(escopo) => {
          /* Mostra o contrato recém-salvo: o escopo segue o que foi gravado. */
          if (estado !== "Todos") setEstado(escopo.estado);
          if (grupo !== "Todos") setGrupo(escopo.grupo);
        }}
      />
      <ExcluirContratoDialog
        contrato={aExcluir}
        definitivo={isAdmin}
        onClose={() => setAExcluir(null)}
      />
      {confirmacao.dialogo}
    </div>
  );
}
