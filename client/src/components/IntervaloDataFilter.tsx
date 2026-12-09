import { useState, type ReactNode } from "react";
import { CalendarRange, Check, X } from "lucide-react";
import { ptBR } from "date-fns/locale";
import type { DateRange } from "react-day-picker";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  dataDoCalendario,
  diaDoCalendario,
  diaSP,
  fimDoDia,
  formatarDataBrCurta,
  inicioDoDia,
} from "@shared/datas";
import {
  INTERVALO_VAZIO,
  intervaloDoPeriodo,
  temIntervalo,
  type IntervaloData,
} from "@shared/suporteFiltros";
import { PERIODOS, type Periodo } from "@shared/suporteIndicadores";

/**
 * Um atalho da coluna da esquerda. Estrutural de propósito: cada tela declara os seus no `shared`
 * do próprio módulo, e este componente não precisa conhecer nenhum deles.
 */
export interface PresetIntervalo {
  rotulo: string;
  intervalo: (agora: number) => IntervaloData;
}

/** Atalhos padrão — os `PERIODOS` do projeto (7/30/90 dias e todo o histórico). */
const PRESETS_PADRAO: readonly PresetIntervalo[] = PERIODOS.map((p) => ({
  rotulo: p.rotulo,
  intervalo: (agora: number) => intervaloDoPeriodo(p.valor as Periodo, agora),
}));

export interface IntervaloDataFilterProps {
  valor: IntervaloData;
  onChange: (intervalo: IntervaloData) => void;
  /** Rótulo quando nada está selecionado. */
  label?: string;
  triggerClassName?: string;
  align?: "start" | "center" | "end";
  /**
   * Atalhos da coluna da esquerda (padrão: os `PERIODOS` do projeto).
   *
   * Serve a quem precisa de outra régua: um relatório limitado ao mês corrente não pode oferecer
   * "Últimos 90 dias" nem "Todo o histórico" — o primeiro cai fora da janela e o segundo não tem
   * início. **Oferecer um atalho que a própria tela recusa em seguida é pior que não oferecer.**
   */
  presets?: readonly PresetIntervalo[];
  /**
   * Limites do calendário: dias fora de [`minDate`, `maxDate`] ficam desabilitados e os meses
   * vizinhos saem da navegação.
   *
   * ⚠️ Isto é **prevenção**, e não substitui a validação de quem usa: a tela continua responsável
   * por recusar um valor inválido que chegue por outro caminho (um preset, um estado antigo, a
   * virada do mês com a aba aberta). Calendário travado diz o que se pode escolher; só a validação
   * diz o que aconteceu quando algo escapou.
   */
  minDate?: Date;
  maxDate?: Date;
  /** Conteúdo extra no rodapé do calendário (ex.: o aviso de um período fora da regra). */
  rodape?: ReactNode;
}

const dia = (ms: number) => formatarDataBrCurta(ms);

/**
 * Instante → o `Date` que o calendário usa para marcar aquele dia.
 *
 * O filtro guarda INSTANTES ancorados em São Paulo (00:00 e 23:59:59.999 do dia em SP); o
 * calendário desenha dias pelo relógio LOCAL do navegador. Passar o instante cru só coincidiria
 * com o navegador em SP — a ponte por `DiaIso` vale em qualquer fuso.
 */
const noCalendario = (instante: number | Date) => dataDoCalendario(diaSP(instante));

/** Texto do gatilho: presets viram o nome do preset; intervalo manual vira "01/09 – 10/09". */
function rotuloDo(intervalo: IntervaloData): string | null {
  if (!temIntervalo(intervalo)) return null;
  if (intervalo.de != null && intervalo.ate != null) {
    return `${dia(intervalo.de)} – ${dia(intervalo.ate)}`;
  }
  return intervalo.de != null ? `desde ${dia(intervalo.de)}` : `até ${dia(intervalo.ate!)}`;
}

/**
 * Filtro de **intervalo de datas** — presets do projeto + escolha manual no calendário.
 *
 * Fica fora do registro de dimensões de propósito: as outras são "escolha N valores de uma lista"
 * (checkbox), e um intervalo contínuo não cabe nesse molde. Mesmo assim usa o mesmo gatilho
 * (`outline` de 32px + Popover) para não destoar da barra.
 *
 * Os presets reusam `PERIODOS` (7/30/90 dias, todo o histórico), então a lista de chamados fala a
 * mesma língua dos Indicadores e das Avaliações. O intervalo manual normaliza as pontas para
 * **início e fim do dia** — sem isso, escolher "10/09 a 10/09" não traria nada, porque a
 * comparação bateria com 00:00 dos dois lados.
 */
export default function IntervaloDataFilter({
  valor,
  onChange,
  label = "Data",
  triggerClassName = "w-full sm:w-auto",
  align = "start",
  presets,
  minDate,
  maxDate,
  rodape,
}: IntervaloDataFilterProps) {
  const [aberto, setAberto] = useState(false);
  const rotulo = rotuloDo(valor);
  const periodos = presets ?? PRESETS_PADRAO;

  const range: DateRange | undefined =
    valor.de != null || valor.ate != null
      ? {
          from: valor.de != null ? noCalendario(valor.de) : undefined,
          to: valor.ate != null ? noCalendario(valor.ate) : undefined,
        }
      : undefined;
  const minimo = minDate ? noCalendario(minDate) : undefined;
  const maximo = maxDate ? noCalendario(maxDate) : undefined;

  const aplicarPreset = (preset: PresetIntervalo) => {
    onChange(preset.intervalo(Date.now()));
    setAberto(false);
  };

  /**
   * ⚠️ **Dois matchers separados, nunca um objeto com as duas chaves.** No react-day-picker,
   * `{before}` e `{after}` sozinhos significam "antes de" e "depois de", mas `{before, after}`
   * JUNTOS formam um `DateInterval`, que significa o **intervalo entre as duas datas** — ou seja,
   * exatamente o contrário: desabilitaria o miolo e liberaria as pontas. Em lista, os matchers se
   * somam (antes do mínimo **ou** depois do máximo), que é o que queremos.
   */
  const diasBloqueados = [
    ...(minimo ? [{ before: minimo }] : []),
    ...(maximo ? [{ after: maximo }] : []),
  ];

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("h-8 justify-between gap-1.5 text-xs", triggerClassName)}
        >
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
            <CalendarRange size={13} />
            <span className={cn("truncate", rotulo && "font-medium")}>{rotulo ?? label}</span>
          </span>
          {rotulo ? (
            /* `span` e não `button`: botão dentro de botão é HTML inválido e o React reclama. */
            <span
              role="button"
              tabIndex={0}
              aria-label="Limpar o filtro de data"
              onClick={(e) => {
                e.stopPropagation();
                onChange(INTERVALO_VAZIO);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onChange(INTERVALO_VAZIO);
                }
              }}
              className="shrink-0 rounded opacity-50 transition-opacity hover:opacity-100"
            >
              <X className="h-3 w-3" />
            </span>
          ) : (
            <CalendarRange className="h-3 w-3 shrink-0 opacity-0" aria-hidden />
          )}
        </Button>
      </PopoverTrigger>

      <PopoverContent className="w-auto p-0" align={align}>
        <div className="flex flex-col sm:flex-row">
          {/* Presets: cobrem a pergunta do dia a dia sem obrigar a escolher duas datas. */}
          <div className="flex shrink-0 flex-row gap-1 border-b border-border p-2 sm:flex-col sm:border-b-0 sm:border-r">
            {periodos.map((p) => (
              <Button
                key={p.rotulo}
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => aplicarPreset(p)}
                className="h-8 justify-start whitespace-nowrap text-xs font-normal"
              >
                {p.rotulo}
              </Button>
            ))}
          </div>

          <div className="p-2">
            <Calendar
              mode="range"
              locale={ptBR}
              selected={range}
              defaultMonth={range?.from ?? minimo ?? maximo}
              disabled={diasBloqueados.length ? diasBloqueados : undefined}
              startMonth={minimo}
              endMonth={maximo}
              onSelect={(r) =>
                onChange({
                  de: r?.from ? inicioDoDia(diaDoCalendario(r.from)) : null,
                  ate: r?.to ? fimDoDia(diaDoCalendario(r.to)) : null,
                })
              }
            />
            {rodape}
            <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
              <span className="text-xs text-muted-foreground">
                {rotulo ?? "Escolha o início e o fim"}
              </span>
              <Button
                type="button"
                size="sm"
                onClick={() => setAberto(false)}
                className="h-7 gap-1.5 text-xs"
              >
                <Check size={13} />
                Pronto
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
