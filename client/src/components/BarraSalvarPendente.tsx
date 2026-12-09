import { Save } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * Barra de salvar FIXA (sticky, no rodapé do conteúdo) para telas de configuração.
 *
 * Fica grudada na base da janela enquanto a seção estiver em tela e dá o retorno que faltava: avisa
 * "Alterações pendentes" (dirty), mostra quando foi a última config salva e oferece Descartar. O
 * Salvar só habilita quando há mudança real. Reutilizável por qualquer tela com formulário longo.
 *
 * Obs.: `sticky bottom-0` é PROIBIDO dentro de modal (corpo do ui/dialog) — aqui é página, é o lugar
 * certo dele. Não use este componente dentro de um DialogContent.
 */
export interface BarraSalvarPendenteProps {
  dirty: boolean;
  salvando?: boolean;
  onSalvar: () => void;
  onDescartar: () => void;
  /** Horário já formatado da última config salva (ex.: "14:03"). */
  ultimaSalva?: string | null;
  className?: string;
}

export default function BarraSalvarPendente({
  dirty,
  salvando = false,
  onSalvar,
  onDescartar,
  ultimaSalva,
  className,
}: BarraSalvarPendenteProps) {
  return (
    <div
      className={cn(
        "sticky bottom-0 z-20 -mx-3 -mb-3 mt-1 flex items-center justify-between gap-3 border-t bg-card/95 px-3 py-2.5 backdrop-blur sm:-mx-4 sm:-mb-4 sm:px-4",
        dirty ? "border-amber-300 dark:border-amber-900/60" : "border-border",
        className,
      )}
    >
      <span className="min-w-0 flex-1 truncate text-xs">
        {dirty ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
            Alterações pendentes
          </span>
        ) : (
          <span className="text-muted-foreground">
            {ultimaSalva ? `Salvo às ${ultimaSalva}` : "Tudo salvo"}
          </span>
        )}
      </span>
      <div className="flex shrink-0 items-center gap-2">
        {dirty && (
          <Button type="button" variant="ghost" size="sm" onClick={onDescartar} disabled={salvando} className="text-xs">
            Descartar
          </Button>
        )}
        <Button type="button" size="sm" onClick={onSalvar} disabled={!dirty || salvando}>
          <Save size={15} className="mr-1.5" /> {salvando ? "Salvando..." : "Salvar"}
        </Button>
      </div>
    </div>
  );
}
