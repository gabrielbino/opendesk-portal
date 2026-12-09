import {
  CalendarClock,
  History,
  Hourglass,
  Network,
  PackageCheck,
  Repeat,
  RotateCcw,
  Timer,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { formatarDataHoraBr } from "@shared/datas";
import {
  estadoDoLayout,
  formatarContagem,
  intervaloLegivel,
  type LayoutIntegracao,
} from "@shared/layoutsIntegracao";
import { nomeDoUsuario, type Recebimento } from "@shared/layoutsRecebimento";
import {
  BarraRestante,
  BotaoPasta,
  SeloPrioridade,
  SeloSituacao,
  SeloVerificado,
  dataHoraCurta,
} from "./pecasLayout";
import { ESTILO_SITUACAO } from "./situacaoLayout";

/**
 * Card de um layout de integração (visão **Cards**), no modelo aprovado: nome com o selo da SITUAÇÃO
 * (verde normal, laranja em risco, vermelho atrasada), a **contagem regressiva** com relógio, a barra
 * do que falta com o percentual, a "Próxima" destacada e a última execução e o intervalo no rodapé.
 * A cor da situação pinta faixa, selo, barra e a próxima. `agora` vem da página (um relógio só).
 * As peças comuns com a visão em linhas moram em `pecasLayout.tsx`.
 */
export default function LayoutIntegracaoCard({
  layout,
  agora,
  recebimento,
}: {
  layout: LayoutIntegracao;
  agora: number;
  /** Confirmação de recebimento pelo FTP; ausente = não ligada neste card. */
  recebimento?: Recebimento;
}) {
  const estado = estadoDoLayout(layout, agora);
  const estilo = ESTILO_SITUACAO[estado.situacao];
  const critica = layout.prioridade.nivel >= 5;
  const atrasada = estado.situacao === "atrasada";

  return (
    /* Pasta e extensão não aparecem no card (nem como dica): o ícone de pasta copia o caminho. */
    <article
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-xl border border-l-4 bg-card p-4 shadow-sm",
        /* Crítica = fundo laranja bem claro, o mesmo do KPI "Críticas" (pedido do negócio, no lugar da
           borda vermelha). Ordem importa: a borda clara vem ANTES da faixa (senão o `cn` apaga a cor
           da esquerda), e o fundo ANTES do da situação — numa crítica ATRASADA vale o vermelho, mais
           urgente; o selo "Crítica" sólido continua dizendo a prioridade. */
        critica && "border-orange-200 bg-orange-50 dark:border-orange-900/60 dark:bg-orange-950/25",
        estilo.faixa,
        estilo.fundo,
      )}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
              estilo.icone,
            )}
          >
            <Network className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold leading-tight" title={layout.nome}>
              {layout.nome}
            </h3>
            <span className="mt-0.5 inline-block">
              <SeloPrioridade layout={layout} />
            </span>
          </div>
        </div>
        <SeloSituacao estado={estado} />
      </header>

      <div className="space-y-2">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">
              {atrasada
                ? "Atrasada há"
                : estado.situacao === "sem_agendamento"
                  ? "Sem agendamento"
                  : "Próxima execução em"}
            </p>
            {estado.ms != null ? (
              <p
                className={cn(
                  "flex items-center gap-1.5 font-mono text-2xl font-bold tabular-nums leading-tight",
                  atrasada ? estilo.texto : "text-foreground",
                )}
              >
                <Timer className={cn("h-5 w-5 shrink-0", estilo.texto)} aria-hidden />
                {formatarContagem(estado.ms)}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Intervalo zerado no cadastro</p>
            )}
          </div>
          {/* Selo de verificado: o cliente já buscou o arquivo hoje (confirmação pelo FTP). */}
          {recebimento?.situacao === "recebido" && (
            <SeloVerificado
              title={`Recebido pelo cliente (${nomeDoUsuario(recebimento.usuario ?? "")})`}
            />
          )}
        </div>
        <BarraRestante estado={estado} />
      </div>

      {/* Data zerada no ERP para reenviar a lista: o atraso acima conta da última exportação que o
          portal viu (ver `aplicarUltimaVista`). */}
      {layout.reenvio && (
        <div
          className="flex items-center gap-1.5 rounded-md bg-red-100 px-2 py-1 text-xs font-semibold text-red-700 dark:bg-red-950/50 dark:text-red-300"
          title="A data da última exportação foi zerada no ERP para reenviar a lista. O atraso conta da última exportação que o portal viu."
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" /> Reenvio solicitado
        </div>
      )}

      {/* "Próxima" numa linha só, destacada na cor da situação — é a linha que o operador procura. */}
      <div
        className={cn(
          "flex items-center justify-between gap-2 text-sm font-semibold",
          estilo.texto,
        )}
      >
        <span className="flex items-center gap-1.5">
          <CalendarClock className="h-4 w-4" /> Próxima
        </span>
        <span className="tabular-nums">
          {estado.situacao === "sem_agendamento" ? "—" : formatarDataHoraBr(layout.proximaEm)}
        </span>
      </div>

      {/* Confirmação de recebimento pelo FTP — só nos cards em que foi ligada (ver RecebimentoLayoutsModal). */}
      {recebimento && recebimento.situacao !== "sem_exportacao" && (
        <div
          className={cn(
            "flex items-center justify-between gap-2 rounded-md px-2 py-1 text-xs font-medium",
            recebimento.situacao === "recebido"
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
          )}
          title={
            recebimento.situacao === "recebido"
              ? `Baixado e apagado pelo FTP por ${recebimento.usuario} (${recebimento.arquivos} arquivo${recebimento.arquivos === 1 ? "" : "s"} depois da última exportação)`
              : "Exportado, mas o cliente ainda não buscou pelo FTP"
          }
        >
          <span className="flex items-center gap-1.5">
            {recebimento.situacao === "recebido" ? (
              <PackageCheck className="h-4 w-4" />
            ) : (
              <Hourglass className="h-4 w-4" />
            )}
            {recebimento.situacao === "recebido"
              ? `Recebido por ${nomeDoUsuario(recebimento.usuario ?? "")}`
              : "Aguardando o cliente"}
          </span>
          {recebimento.em != null && (
            <span className="tabular-nums">{dataHoraCurta(recebimento.em)}</span>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t pt-2 text-xs">
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <History className="h-3.5 w-3.5" /> {layout.reenvio ? "Última vista" : "Última execução"}
          <span className="font-medium tabular-nums text-foreground">
            {dataHoraCurta(layout.ultimaEm)}
          </span>
        </span>
        <span className="flex items-center gap-2 text-muted-foreground">
          <span className="flex items-center gap-1">
            <Repeat className="h-3.5 w-3.5" /> {intervaloLegivel(layout.intervaloMin)}
          </span>
          <BotaoPasta layout={layout} />
        </span>
      </div>
    </article>
  );
}
