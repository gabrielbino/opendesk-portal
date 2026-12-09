import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { AlertTriangle, PackageX, Scissors, X } from "lucide-react";

import { trpc } from "@/lib/trpc";
import { contar } from "@/lib/plural";
import { useAuth } from "@/_core/hooks/useAuth";
import { useTabAlert, type FaviconColor } from "@/hooks/useTabAlert";
import { PRIORIDADE_ALERTA } from "@/hooks/useAlertaPrioritario";
import { useAlertSound } from "@/hooks/useAlertSound";
import { useDismissableAlert } from "@/hooks/useDismissableAlert";
import { cn } from "@/lib/utils";
import { descreverAviso } from "@shared/pedidosCortadosMonitor";
import { ACTIONS, MODULES, hasPermission } from "@shared/permissions";

/**
 * Overlay GLOBAL de alertas do portal (montado 1x no App). Concentra os alertas "bate o olho" que
 * podem aparecer em qualquer tela, sem duplicar lógica:
 *  - CFV (âmbar): layout de Pedidos por Layout sem pedidos por X min (indicadores.getAlertaCfvStatus).
 *  - Pedidos travados (vermelho): integração do Monitor com pedido que caiu e não foi lido pelo
 *    ERP dentro do SLA (monitorArquivos.getAlertaTravadosStatus).
 *  - Pedidos cortados (rosa): pedido de uma política monitorada recusado total ou parcialmente
 *    (pedidosCortados.alertaStatus). Diferente dos outros dois, é ACONTECIMENTO: fechar marca os
 *    pedidos como vistos (no banco, vale em todo aparelho) e um corte novo volta a acender.
 *
 * Cada alerta tem tom/ícone/título/aba/som próprios (diferenciação visual) e é dispensável de forma
 * independente. Quando há mais de um, eles EMPILHAM sobre um único backdrop, o de maior prioridade
 * (`PRIORIDADE_ALERTA`) no topo — e é ele que pinta a aba e escolhe o som.
 */

type Tone = "amber" | "red" | "rose";

interface ToneStyle {
  card: string;
  iconWrap: string;
  icon: string;
  title: string;
  desc: string;
  hint: string;
  close: string;
  button: string;
  favicon: FaviconColor;
  frequency: number;
  tabLabel: string;
}

const TONE: Record<Tone, ToneStyle> = {
  amber: {
    card: "border-amber-400 bg-amber-50 shadow-amber-200/50 dark:border-amber-600 dark:bg-amber-950/90 dark:shadow-amber-900/30",
    iconWrap: "bg-amber-200/80 dark:bg-amber-800/50",
    icon: "text-amber-700 dark:text-amber-300",
    title: "text-amber-900 dark:text-amber-100",
    desc: "text-amber-800 dark:text-amber-200",
    hint: "text-amber-600 dark:text-amber-400",
    close: "text-amber-700 hover:bg-amber-200 hover:text-amber-900 dark:text-amber-300 dark:hover:bg-amber-800/60 dark:hover:text-amber-100",
    button:
      "border-amber-400 bg-white text-amber-800 hover:border-amber-500 hover:bg-amber-100 hover:text-amber-900 dark:border-amber-600 dark:bg-amber-900/40 dark:text-amber-200 dark:hover:bg-amber-800/60 dark:hover:text-amber-100",
    favicon: { fill: "#f59e0b", stroke: "#b45309" },
    frequency: 880,
    tabLabel: "🟡 Alerta de pedidos",
  },
  red: {
    card: "border-red-500 bg-red-50 shadow-red-200/50 dark:border-red-600 dark:bg-red-950/90 dark:shadow-red-900/30",
    iconWrap: "bg-red-200/80 dark:bg-red-800/50",
    icon: "text-red-700 dark:text-red-300",
    title: "text-red-900 dark:text-red-100",
    desc: "text-red-800 dark:text-red-200",
    hint: "text-red-600 dark:text-red-400",
    close: "text-red-700 hover:bg-red-200 hover:text-red-900 dark:text-red-300 dark:hover:bg-red-800/60 dark:hover:text-red-100",
    button:
      "border-red-500 bg-white text-red-800 hover:border-red-600 hover:bg-red-100 hover:text-red-900 dark:border-red-600 dark:bg-red-900/40 dark:text-red-200 dark:hover:bg-red-800/60 dark:hover:text-red-100",
    favicon: { fill: "#dc2626", stroke: "#7f1d1d" },
    frequency: 620,
    tabLabel: "🔴 Pedido travado",
  },
  rose: {
    card: "border-rose-500 bg-rose-50 shadow-rose-200/50 dark:border-rose-600 dark:bg-rose-950/90 dark:shadow-rose-900/30",
    iconWrap: "bg-rose-200/80 dark:bg-rose-800/50",
    icon: "text-rose-700 dark:text-rose-300",
    title: "text-rose-900 dark:text-rose-100",
    desc: "text-rose-800 dark:text-rose-200",
    hint: "text-rose-600 dark:text-rose-400",
    close: "text-rose-700 hover:bg-rose-200 hover:text-rose-900 dark:text-rose-300 dark:hover:bg-rose-800/60 dark:hover:text-rose-100",
    button:
      "border-rose-500 bg-white text-rose-800 hover:border-rose-600 hover:bg-rose-100 hover:text-rose-900 dark:border-rose-600 dark:bg-rose-900/40 dark:text-rose-200 dark:hover:bg-rose-800/60 dark:hover:text-rose-100",
    favicon: { fill: "#e11d48", stroke: "#881337" },
    frequency: 740,
    tabLabel: "✂️ Pedido cortado",
  },
};

interface AlertaCardData {
  key: string;
  tone: Tone;
  /** Ordem na pilha e dono da aba/som (`PRIORIDADE_ALERTA`). */
  prioridade: number;
  title: string;
  message: string;
  hint: string;
  icon: ReactNode;
  /** Conteúdo extra abaixo da mensagem (ex.: a lista de pedidos cortados). */
  conteudo?: ReactNode;
  onDismiss: () => void;
}

/** Card de UM alerta em tela (visual dirigido por `tone`). Reutilizável — sem cor hardcoded fora do TONE. */
function AlertaCard({ tone, title, message, hint, icon, conteudo, onDismiss }: Omit<AlertaCardData, "key" | "prioridade">) {
  const t = TONE[tone];
  return (
    <div
      className={cn(
        "animate-pulse-slow relative mx-4 w-full max-w-md rounded-2xl border-2 p-6 shadow-2xl",
        t.card,
      )}
      role="alertdialog"
      aria-modal="true"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label="Fechar alerta"
        className={cn(
          "absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full transition-colors active:scale-95",
          t.close,
        )}
        onClick={onDismiss}
      >
        <X className="h-4 w-4" />
      </button>

      <div className="flex flex-col items-center gap-4 text-center">
        <div className={cn("flex h-14 w-14 items-center justify-center rounded-full", t.iconWrap)}>
          <span className={cn("[&>svg]:h-7 [&>svg]:w-7", t.icon)}>{icon}</span>
        </div>
        <div>
          <h3 className={cn("text-lg font-bold", t.title)}>{title}</h3>
          <p className={cn("mt-1.5 text-sm", t.desc)}>{message}</p>
          {conteudo}
          <p className={cn("mt-3 text-xs", t.hint)}>{hint}</p>
        </div>
        <button
          type="button"
          className={cn(
            "mt-2 inline-flex items-center justify-center rounded-lg border-2 px-5 py-2 text-sm font-semibold shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 active:scale-95",
            t.button,
          )}
          onClick={onDismiss}
        >
          Entendi
        </button>
      </div>
    </div>
  );
}

export default function AlertasOverlay() {
  const { isAuthenticated, user } = useAuth();
  const [, setLocation] = useLocation();

  /* ─── CFV (âmbar) — Pedidos por Layout sem pedidos ─────────────────────────── */
  const [testeCfv, setTesteCfv] = useState<string | null>(null);
  useEffect(() => {
    function handler(e: Event) {
      const detail = (e as CustomEvent).detail;
      if (detail?.mensagem) setTesteCfv(detail.mensagem);
    }
    window.addEventListener("cfv-alert-test", handler);
    return () => window.removeEventListener("cfv-alert-test", handler);
  }, []);

  const cfvQuery = trpc.indicadores.getAlertaCfvStatus.useQuery(undefined, {
    enabled: isAuthenticated,
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
    retry: false,
  });
  const cfvAtivo = testeCfv !== null || cfvQuery.data?.alerta === true;
  const cfv = useDismissableAlert(cfvAtivo, "cfv_alert_dismissed", cfvQuery.isFetched);

  /* ─── Pedidos travados (vermelho) — Monitor de Integrações ─────────────────── */
  const [testeTrav, setTesteTrav] = useState<string | null>(null);
  useEffect(() => {
    function handler(e: Event) {
      const detail = (e as CustomEvent).detail;
      if (detail?.mensagem) setTesteTrav(detail.mensagem);
    }
    window.addEventListener("monitor-travados-test", handler);
    return () => window.removeEventListener("monitor-travados-test", handler);
  }, []);

  const travQuery = trpc.monitorArquivos.getAlertaTravadosStatus.useQuery(undefined, {
    enabled: isAuthenticated,
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
    retry: false,
  });
  const travAtivo = testeTrav !== null || travQuery.data?.alerta === true;
  const trav = useDismissableAlert(travAtivo, "monitor_travados_dismissed", travQuery.isFetched);

  /* ─── Pedidos cortados (rosa) — monitoramento por política ─────────────────── */
  const [testeCortes, setTesteCortes] = useState<string | null>(null);
  useEffect(() => {
    function handler(e: Event) {
      const detail = (e as CustomEvent).detail;
      if (detail?.mensagem) setTesteCortes(detail.mensagem);
    }
    window.addEventListener("pedidos-cortados-alert-test", handler);
    return () => window.removeEventListener("pedidos-cortados-alert-test", handler);
  }, []);

  const cortesQuery = trpc.pedidosCortados.alertaStatus.useQuery(undefined, {
    enabled: isAuthenticated,
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
    retry: false,
  });
  const marcarVistos = trpc.pedidosCortados.marcarAvisosVistos.useMutation();
  /* O cartão some NO clique, sem esperar o servidor; o servidor guarda para os outros aparelhos. */
  const [vistoAte, setVistoAte] = useState(0);
  const cortes = cortesQuery.data;
  const cortesVisivel = testeCortes !== null || (!!cortes && cortes.total > 0 && cortes.ultimoId > vistoAte);
  const podeAbrirPainel = hasPermission(user, MODULES.COMERCIAL_PEDIDOS_CORTADOS, ACTIONS.READ);
  const dispensarCortes = () => {
    setTesteCortes(null);
    if (cortes && cortes.ultimoId > vistoAte) {
      setVistoAte(cortes.ultimoId);
      marcarVistos.mutate({ ateId: cortes.ultimoId });
    }
  };

  /* ─── Monta a pilha de cards visíveis (maior prioridade no topo) ─── */
  const cards: AlertaCardData[] = [];
  if (cortesVisivel) {
    const avisos = testeCortes ? [] : (cortes?.avisos ?? []);
    const total = testeCortes ? 0 : (cortes?.total ?? 0);
    cards.push({
      key: "cortes",
      tone: "rose",
      prioridade: PRIORIDADE_ALERTA.cortes,
      title: total === 1 ? "Pedido cortado" : "Pedidos cortados",
      message: testeCortes ?? `${contar(total, "pedido", "pedidos")} com corte nas políticas monitoradas.`,
      hint: "Fechar marca como visto. Um corte novo volta a avisar.",
      icon: <Scissors />,
      conteudo: avisos.length > 0 && (
        <ul className="mt-3 max-h-64 divide-y divide-rose-200 overflow-y-auto overscroll-contain rounded-lg border border-rose-200 bg-white/70 text-left dark:divide-rose-900 dark:border-rose-900 dark:bg-rose-950/40">
          {avisos.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-rose-950 dark:text-rose-50" title={a.razaoSocial}>
                  {a.razaoSocial || "Cliente"}
                </p>
                <p className="text-xs text-rose-800 dark:text-rose-200">{descreverAviso(a)}</p>
                {a.motivo && (
                  <p className="truncate text-[11px] text-rose-700/80 dark:text-rose-300/80" title={a.motivo}>
                    {a.motivo}
                  </p>
                )}
              </div>
              {podeAbrirPainel && a.cnpj && (
                <button
                  type="button"
                  onClick={() => {
                    dispensarCortes();
                    setLocation(`/comercial/pedidos-cortados?cnpj=${a.cnpj}`);
                  }}
                  className="shrink-0 rounded-md border border-rose-300 px-2 py-1 text-xs font-medium text-rose-800 hover:bg-rose-100 dark:border-rose-700 dark:text-rose-200 dark:hover:bg-rose-900/60"
                >
                  Abrir
                </button>
              )}
            </li>
          ))}
          {total > avisos.length && (
            <li className="px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              e mais {contar(total - avisos.length, "pedido", "pedidos")}
            </li>
          )}
        </ul>
      ),
      onDismiss: dispensarCortes,
    });
  }
  if (trav.visivel) {
    cards.push({
      key: "travados",
      tone: "red",
      prioridade: PRIORIDADE_ALERTA.travados,
      title: "Pedido travado no ERP",
      message: testeTrav ?? travQuery.data?.mensagem ?? "Há pedidos travados em uma integração.",
      hint: "O pedido caiu na pasta e não foi lido pelo ERP dentro do prazo. Acione o TI para verificar a integração.",
      icon: <PackageX />,
      onDismiss: () => {
        setTesteTrav(null);
        trav.dispensar();
      },
    });
  }
  if (cfv.visivel) {
    cards.push({
      key: "cfv",
      tone: "amber",
      prioridade: PRIORIDADE_ALERTA.cfv,
      title: "Alerta de Pedidos",
      message: testeCfv ?? cfvQuery.data?.mensagem ?? "Layout sem pedidos.",
      hint: "Comunique ao TI para verificar se está tudo ok ou se há pedidos travados.",
      icon: <AlertTriangle />,
      onDismiss: () => {
        setTesteCfv(null);
        cfv.dispensar();
      },
    });
  }

  cards.sort((a, b) => b.prioridade - a.prioridade);
  const algum = cards.length > 0;
  /* Aba e som seguem o alerta do topo da pilha. A mesma prioridade disputa com o alerta de
     mensagem do chat, que fica abaixo de todos estes. */
  const topo = cards[0];
  const estilo = TONE[topo?.tone ?? "amber"];
  useTabAlert(algum, estilo.tabLabel, estilo.favicon, topo?.prioridade ?? PRIORIDADE_ALERTA.cfv);
  useAlertSound(algum, 3000, estilo.frequency);

  if (!algum) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex flex-col items-center justify-center gap-3 overflow-y-auto bg-black/40 py-6 backdrop-blur-sm"
      style={{ pointerEvents: "all" }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {cards.map((c) => (
        <AlertaCard
          key={c.key}
          tone={c.tone}
          title={c.title}
          message={c.message}
          hint={c.hint}
          icon={c.icon}
          conteudo={c.conteudo}
          onDismiss={c.onDismiss}
        />
      ))}
    </div>
  );
}
