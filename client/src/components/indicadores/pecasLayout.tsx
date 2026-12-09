import { FolderOpen } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { copiarTexto } from "@/lib/copiarTexto";
import { formatarDataHoraBr } from "@shared/datas";
import {
  caminhoDeRede,
  ehCaminhoDeRede,
  type EstadoLayout,
  type LayoutIntegracao,
} from "@shared/layoutsIntegracao";
import { ESTILO_SITUACAO } from "./situacaoLayout";

/**
 * Peças dos Layouts Integração usadas pelas DUAS visões — o card (`LayoutIntegracaoCard`) e a linha
 * (`LayoutsLinhas`). Uma peça só por coisa, senão as duas visões começam a divergir na cor, no texto
 * ou no comportamento (ex.: o que o ícone de pasta copia).
 */

/** "28/10/2026 17:51" → "28/10 17:51": o ano só ocupa espaço (é sempre hoje ou amanhã). */
export function dataHoraCurta(ms: number | null): string {
  const d = formatarDataHoraBr(ms);
  return d === "—" ? d : `${d.slice(0, 5)} ${d.slice(11)}`;
}

/** Selo da prioridade. Crítica é SÓLIDA: é a que não pode parar, e o selo se lê de longe. */
function corDaPrioridade(nivel: number): string {
  if (nivel >= 5) return "border-red-600 bg-red-600 text-white dark:border-red-500";
  if (nivel === 4)
    return "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300";
  if (nivel === 3)
    return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300";
  return "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300";
}

export function SeloPrioridade({ layout }: { layout: LayoutIntegracao }) {
  return (
    <span
      className={cn(
        "inline-block rounded border px-1 py-px text-[9px] font-semibold uppercase tracking-wide",
        corDaPrioridade(layout.prioridade.nivel),
      )}
      title={`Prioridade ${layout.prioridade.nivel ? `${layout.prioridade.nivel} — ` : ""}${layout.prioridade.rotulo}`}
    >
      {layout.prioridade.rotulo}
    </span>
  );
}

/** Selo da situação (Normal · Em risco · Atrasada · Sem agendamento), com o ponto que pulsa no atraso. */
export function SeloSituacao({ estado }: { estado: EstadoLayout }) {
  const estilo = ESTILO_SITUACAO[estado.situacao];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold",
        estilo.selo,
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          estilo.ponto,
          estado.situacao === "atrasada" && "animate-pulse",
        )}
      />
      {estilo.rotulo}
    </span>
  );
}

/**
 * Barra do que FALTA até a próxima execução (cheia logo após a execução, esvazia até a próxima;
 * abaixo de 10% é o "em risco"). Atrasada = 0%: o trilho fica vermelho, senão seria só uma barra vazia.
 * Nada é desenhado sem agendamento.
 */
export function BarraRestante({ estado, className }: { estado: EstadoLayout; className?: string }) {
  if (estado.progresso == null) return null;
  const restante = 1 - estado.progresso;
  const estilo = ESTILO_SITUACAO[estado.situacao];
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div
        className={cn(
          "h-2 flex-1 overflow-hidden rounded-full",
          estado.situacao === "atrasada" ? "bg-red-200 dark:bg-red-900/60" : "bg-muted",
        )}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(restante * 100)}
        title="Quanto do intervalo ainda falta até a próxima execução"
      >
        <div
          className={cn("h-full rounded-full transition-[width] duration-1000", estilo.barra)}
          style={{ width: `${restante * 100}%` }}
        />
      </div>
      <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
        {Math.round(restante * 100)}%
      </span>
    </div>
  );
}

/**
 * Ícone de pasta: COPIA o caminho de rede e ensina a colar no Explorer. O navegador não abre o
 * Windows Explorer (Chrome/Edge bloqueiam `file://`), e o caminho da 1051 é o do servidor do ERP —
 * ver `caminhoDeRede`.
 */
export function BotaoPasta({ layout }: { layout: LayoutIntegracao }) {
  if (!layout.pasta) return null;
  const pastaDeRede = caminhoDeRede(layout.pasta);
  async function copiar(e: React.MouseEvent) {
    e.stopPropagation();
    if (!(await copiarTexto(pastaDeRede))) {
      toast.error("Não foi possível copiar. Caminho: " + pastaDeRede);
      return;
    }
    if (ehCaminhoDeRede(layout.pasta)) {
      toast.success("Caminho copiado", {
        description: "No Explorer (Win+E): Ctrl+L, Ctrl+V e Enter.",
      });
    } else {
      toast.warning("Caminho copiado — é uma pasta local do servidor do ERP", {
        description:
          "Ela não está num compartilhamento conhecido, então só abre no próprio servidor.",
      });
    }
  }
  return (
    <button
      type="button"
      onClick={copiar}
      className="rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      title={`Copiar o caminho da pasta: ${pastaDeRede}`}
      aria-label="Copiar o caminho da pasta"
    >
      <FolderOpen className="h-4 w-4" />
    </button>
  );
}

/**
 * Selo de "verificado" (modelo aprovado pelo negócio): círculo escuro com o visto verde passando da
 * borda. SVG próprio — o lucide não tem esse desenho. Só aparece no layout RECEBIDO pelo cliente.
 */
export function SeloVerificado({ title, className }: { title: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={cn("h-11 w-11 shrink-0", className)}
      role="img"
      aria-label={title}
    >
      <title>{title}</title>
      <circle
        cx="22"
        cy="26"
        r="17"
        fill="none"
        className="stroke-slate-700 dark:stroke-slate-300"
        strokeWidth="4"
      />
      <path
        d="M12 26 L21 35 L44 9"
        fill="none"
        className="stroke-emerald-500"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
