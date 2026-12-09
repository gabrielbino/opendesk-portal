import { Network, Repeat, RotateCcw, Timer } from "lucide-react";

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

const TH = "px-3 py-2.5 text-left text-xs font-semibold text-muted-foreground";

/**
 * Visão **Linhas** dos Layouts Integração (modelo do negócio): uma linha por layout com status,
 * contagem até a próxima execução, barra do que falta, última execução e recorrência — as MESMAS
 * peças do card (`pecasLayout.tsx`), na mesma ordem e no mesmo filtro. Mais layouts por tela que os
 * cards; no celular a tabela rola de lado.
 */
export default function LayoutsLinhas({
  layouts,
  agora,
  recebimentos,
}: {
  layouts: LayoutIntegracao[];
  agora: number;
  recebimentos: Record<string, Recebimento>;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
      <table className="w-full min-w-[860px] border-collapse text-sm">
        <thead>
          <tr className="border-b bg-muted/40">
            <th className={cn(TH, "pl-4")}>Layout</th>
            <th className={TH}>Status</th>
            <th className={TH}>Próxima execução</th>
            <th className={cn(TH, "w-[22%]")}>Progresso</th>
            <th className={TH}>Última execução</th>
            <th className={cn(TH, "pr-4")}>Recorrência</th>
          </tr>
        </thead>
        <tbody>
          {layouts.map((l) => {
            const estado = estadoDoLayout(l, agora);
            const estilo = ESTILO_SITUACAO[estado.situacao];
            const atrasada = estado.situacao === "atrasada";
            const r = recebimentos[l.chave];
            return (
              <tr
                key={l.chave}
                className={cn(
                  "border-b last:border-b-0 transition-colors hover:bg-muted/40",
                  /* Crítica: o mesmo laranja claro do card e do KPI "Críticas". */
                  l.prioridade.nivel >= 5 && "bg-orange-50/70 dark:bg-orange-950/20",
                  estilo.fundo,
                )}
              >
                <td className="py-3 pl-4 pr-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                        estilo.icone,
                      )}
                    >
                      <Network className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 font-semibold leading-tight">
                        <span className="max-w-[220px] truncate" title={l.nome}>
                          {l.nome}
                        </span>
                        {r?.situacao === "recebido" && (
                          <SeloVerificado
                            className="h-6 w-6"
                            title={`Recebido pelo cliente (${nomeDoUsuario(r.usuario ?? "")}) às ${dataHoraCurta(r.em)}`}
                          />
                        )}
                      </p>
                      <span className="mt-0.5 inline-block">
                        <SeloPrioridade layout={l} />
                      </span>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3">
                  <SeloSituacao estado={estado} />
                  {l.reenvio && (
                    <p
                      className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400"
                      title="Data zerada no ERP para reenviar a lista; o atraso conta da última exportação que o portal viu."
                    >
                      <RotateCcw className="h-3 w-3 shrink-0" /> Reenvio solicitado
                    </p>
                  )}
                </td>
                <td className="px-3 py-3">
                  {atrasada && <p className="text-[11px] text-muted-foreground">Atrasada há</p>}
                  {estado.ms != null ? (
                    <p
                      className={cn(
                        "flex items-center gap-1.5 font-mono text-base font-bold tabular-nums leading-tight",
                        atrasada ? estilo.texto : "text-foreground",
                      )}
                    >
                      <Timer className={cn("h-4 w-4 shrink-0", estilo.texto)} aria-hidden />
                      {formatarContagem(estado.ms)}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">Sem agendamento</p>
                  )}
                  {!atrasada && estado.situacao !== "sem_agendamento" && (
                    <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                      {formatarDataHoraBr(l.proximaEm)}
                    </p>
                  )}
                </td>
                <td className="px-3 py-3">
                  <BarraRestante estado={estado} />
                </td>
                <td className="px-3 py-3 text-xs tabular-nums">
                  {dataHoraCurta(l.ultimaEm)}
                  {l.reenvio && <span className="block text-[11px] text-muted-foreground">última vista</span>}
                </td>
                <td className="py-3 pl-3 pr-4">
                  <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1 whitespace-nowrap">
                      <Repeat className="h-3.5 w-3.5" /> {intervaloLegivel(l.intervaloMin)}
                    </span>
                    <BotaoPasta layout={l} />
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
