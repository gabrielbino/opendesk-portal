import { AlertTriangle, CalendarRange } from "lucide-react";

import IntervaloDataFilter from "@/components/IntervaloDataFilter";
import { cn } from "@/lib/utils";
import { fimDoDia, formatarDataBr } from "@shared/datas";
import {
  inicioDoMesCorrente,
  PRESETS_PERIODO,
  PRESETS_PERIODO_LIVRE,
  validarPeriodo,
  type Periodo,
} from "@shared/relatoriosVendas";

export interface EtapaPeriodoProps {
  periodo: Periodo;
  onChange: (p: Periodo) => void;
  /** "Hoje" — vem da página para tela e validação concordarem sobre a data. */
  agora: number;
  /**
   * Período livre (admin — `periodoLivrePara`): sem o teto do mês corrente. O calendário libera
   * os meses anteriores e os atalhos ganham "Mês anterior"; futuro segue bloqueado.
   */
  livre?: boolean;
}

/**
 * 2ª etapa: **o período**, limitado ao **mês corrente** (o painel é de gestão à vista).
 *
 * A regra é aplicada em **duas camadas, de propósito**:
 *
 * 1. **Prevenção** — o calendário desabilita os dias fora do mês e os posteriores a hoje, e os
 *    atalhos (`PRESETS_PERIODO`) já nascem dentro da janela. É o que responde "o que posso
 *    escolher?" sem o operador ter de descobrir errando.
 * 2. **Validação** — o balão âmbar ancorado no campo, o Continuar travado e o schema do servidor.
 *    Não é redundância: o calendário impede o clique, mas **não** cobre um valor que chegue por
 *    outro caminho — e há um caminho real aqui, a **virada do mês com a tela aberta**, que é
 *    justamente o que acontece num painel de gestão à vista deixado no ar. Sem a validação, esse
 *    período viraria uma recusa incompreensível vinda do servidor.
 */
export default function EtapaPeriodo({ periodo, onChange, agora, livre = false }: EtapaPeriodoProps) {
  const erro = validarPeriodo(periodo, agora, { livre });
  const incompleto = periodo.de == null || periodo.ate == null;
  const primeiroDoMes = inicioDoMesCorrente(agora);

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <label className="text-sm font-medium text-foreground">Período do relatório</label>

        {/* `relative` para o balão se ancorar no campo, e não no card da etapa. */}
        <div className="relative">
          <IntervaloDataFilter
            valor={periodo}
            onChange={(i) => onChange({ de: i.de, ate: i.ate })}
            label="Escolher período"
            align="start"
            presets={livre ? PRESETS_PERIODO_LIVRE : PRESETS_PERIODO}
            minDate={livre ? undefined : new Date(primeiroDoMes)}
            /* Fim do DIA, não o instante: `agora` é lido a cada render, e um limite que muda de
               milissegundo faria o calendário recalcular à toa. Assim ele só muda à meia-noite. */
            maxDate={new Date(fimDoDia(agora))}
            triggerClassName={cn(
              "h-10 w-full justify-between text-sm sm:w-80",
              erro && "border-amber-500 ring-1 ring-amber-500/40",
            )}
          />

          {erro && (
            /* Balão: seta + caixa âmbar logo abaixo do campo. `aria-live` para quem usa leitor de
               tela ouvir o aviso no momento em que o período sai da janela. */
            <div
              role="status"
              aria-live="polite"
              className="absolute left-0 top-full z-20 mt-2 w-full sm:w-80"
            >
              <span
                aria-hidden
                className="absolute -top-1 left-6 h-2 w-2 rotate-45 border-l border-t border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950"
              />
              <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow-sm dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
                <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                <span>{erro.mensagem}</span>
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Espaçador do tamanho do balão: sem ele, o aviso (absoluto) cobriria a linha de apoio. */}
      <div className={cn("text-xs text-muted-foreground", erro && "pt-12")}>
        {incompleto ? (
          <span className="inline-flex items-center gap-1.5">
            <CalendarRange className="h-3.5 w-3.5" />
            {livre
              ? "Administrador: qualquer período até hoje. Períodos longos levam mais tempo para gerar."
              : `O relatório cobre o mês corrente — de ${formatarDataBr(primeiroDoMes)} até hoje.`}
          </span>
        ) : (
          !erro && (
            <span className="tabular-nums">
              De {formatarDataBr(periodo.de!)} a {formatarDataBr(periodo.ate!)}
            </span>
          )
        )}
      </div>
    </div>
  );
}
