import type { ReactNode } from "react";
import { Check, ChevronLeft } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * Casca de UMA etapa de wizard — uma pergunta por tela, centralizada.
 *
 * Mobile-first: no celular mostra "Etapa X de N · Rótulo" + barra de progresso; do `sm:` pra cima
 * abre a trilha completa (colunas de mesma largura, ocupando o container) com marcação das etapas
 * concluídas.
 *
 * **Card e trilha têm SEMPRE a largura do painel** (herdada do `PAGE_CONTAINER` da página), em todas
 * as etapas: o operador não vê a moldura pular de tamanho ao avançar. O que varia é só o CONTEÚDO —
 * cada etapa passa `conteudoClassName` com o bloco proporcional à sua pergunta (campo único num
 * bloco estreito e centralizado; tabela na largura toda). O painel é clean por construção; detalhe
 * fica em modal.
 *
 * Não conhece regra de negócio: recebe as etapas, a pergunta e os botões. Nasceu dentro do
 * Formação de Preço e subiu para cá (set/2026) ao aparecer o segundo wizard do projeto
 * (Relatórios → Vendas por Fabricante) — o registro de etapas de cada módulo continua no `shared`
 * dele, e aqui só chega a FORMA, que é o que os dois têm em comum.
 */

/** O mínimo que o wizard precisa saber de uma etapa. Cada módulo declara o seu registro. */
export interface EtapaWizard {
  id: string;
  titulo: string;
  pergunta?: string;
}

export interface WizardEtapaProps {
  /** Id da etapa atual (tem de existir em `etapas`). */
  etapa: string;
  /**
   * Etapas que o operador percorre — passe já recortadas quando o contexto dispensar alguma (ex.:
   * SC/precificação não pergunta o Destino). Sem isso a trilha mostraria um passo que nunca
   * acontece, e a contagem "etapa X de N" ficaria errada.
   */
  etapas: readonly EtapaWizard[];
  /** Sobrescreve a pergunta padrão do registro. */
  pergunta?: string;
  /** Linha de apoio abaixo da pergunta (opcional). */
  descricao?: ReactNode;
  /** Ausente = etapa sem retorno (a primeira). */
  onVoltar?: () => void;
  voltarLabel?: string;
  /** Ação principal (Continuar / Finalizar). */
  acao?: ReactNode;
  /** Etapa OPCIONAL: mostra "Pular etapa" ao lado da ação principal. */
  onPular?: () => void;
  /**
   * Largura do CONTEÚDO dentro do card — a ÚNICA coisa que varia de etapa para etapa. O card e a
   * trilha são sempre do tamanho do painel (ver comentário no topo).
   */
  conteudoClassName?: string;
  children: ReactNode;
}

export default function WizardEtapa({
  etapa,
  etapas,
  pergunta,
  descricao,
  onVoltar,
  voltarLabel = "Voltar",
  acao,
  onPular,
  conteudoClassName,
  children,
}: WizardEtapaProps) {
  const idx = etapas.findIndex((e) => e.id === etapa);
  const atual = etapas[idx];
  const total = etapas.length;
  const progresso = ((idx + 1) / total) * 100;

  return (
    /* Sem `max-w-*` aqui de propósito: a largura vem do PAGE_CONTAINER da página — fonte única da
       escada de larguras do projeto (1280 → 1600 → 1800 → 2200), sem repetir a string. */
    <div className="w-full space-y-4">
      {/* Trilha — compacta no mobile, completa no desktop */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground sm:hidden">
          <span className="font-medium text-foreground">{atual?.titulo}</span>
          <span className="tabular-nums">
            Etapa {idx + 1} de {total}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted sm:hidden">
          <div
            className="h-full rounded-full bg-teal-600 transition-all"
            style={{ width: `${progresso}%` }}
          />
        </div>

        {/* Colunas de MESMA largura (grade, não flex por conteúdo): a trilha ocupa o container
            inteiro e o espaçamento não muda com o tamanho do rótulo. Cada etapa desenha as duas
            METADES da sua linha — a da direita encosta na metade esquerda da etapa seguinte, então a
            trilha fecha de ponta a ponta, sem a sobra à direita da última etapa. */}
        <ol
          className="hidden sm:grid"
          style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}
        >
          {etapas.map((e, i) => {
            const concluida = i < idx;
            const ativa = i === idx;
            return (
              <li key={e.id} className="relative flex min-w-0 flex-col items-center gap-1.5 px-1">
                {/* `top-3` = metade da altura do círculo (h-6): a linha nasce no centro dele. */}
                {i > 0 && (
                  <span
                    aria-hidden
                    className={cn(
                      "absolute left-0 top-3 h-px w-1/2 -translate-y-px",
                      i <= idx ? "bg-teal-600" : "bg-border",
                    )}
                  />
                )}
                {i < total - 1 && (
                  <span
                    aria-hidden
                    className={cn(
                      "absolute right-0 top-3 h-px w-1/2 -translate-y-px",
                      i < idx ? "bg-teal-600" : "bg-border",
                    )}
                  />
                )}
                <span
                  className={cn(
                    "relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums",
                    ativa && "border-teal-600 bg-teal-600 text-white",
                    concluida && "border-teal-600 bg-teal-50 text-teal-700 dark:bg-teal-950",
                    !ativa && !concluida && "border-border bg-background text-muted-foreground",
                  )}
                >
                  {concluida ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span
                  className={cn(
                    "w-full truncate text-center text-xs",
                    ativa ? "font-medium text-foreground" : "text-muted-foreground",
                  )}
                  title={e.titulo}
                >
                  {e.titulo}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Pergunta + conteúdo */}
      <div className="rounded-xl border border-border bg-card p-4 sm:p-6">
        <div className="mb-4 space-y-1 text-center">
          <h2 className="text-lg font-semibold text-foreground sm:text-xl">
            {pergunta ?? atual?.pergunta}
          </h2>
          {descricao && <p className="text-sm text-muted-foreground">{descricao}</p>}
        </div>

        <div className={conteudoClassName}>{children}</div>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          {onVoltar ? (
            <Button variant="ghost" onClick={onVoltar} className="w-full sm:w-auto">
              <ChevronLeft className="mr-1 h-4 w-4" />
              {voltarLabel}
            </Button>
          ) : (
            <span className="hidden sm:block" />
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            {onPular && (
              <Button variant="outline" onClick={onPular} className="w-full sm:w-auto">
                Pular etapa
              </Button>
            )}
            {acao}
          </div>
        </div>
      </div>
    </div>
  );
}
