import { FileText, Tag } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  AVISO_EM_DESENVOLVIMENTO,
  TIPOS,
  TIPO_ROTULO,
  tipoEmDesenvolvimento,
  type TipoAplicacao,
} from "@shared/precificador";

/**
 * Etapa 1 — **qual aplicação**: precificação ou cotação. É a primeira pergunta depois do "Começar"
 * (o registro já existe: usuário, data/hora e id foram gravados no clique).
 *
 * O fluxo das etapas seguintes é o mesmo nas duas; muda a obrigatoriedade — em **cotação** o destino
 * é sempre um cliente (regra tributária fica indisponível), conforme `alvosPermitidos`.
 *
 * Mobile-first: cartões empilhados no celular, lado a lado do `sm:` pra cima.
 */

const DESCRICAO: Record<TipoAplicacao, string> = {
  precificacao: "Formar o preço de venda dos produtos para uma regra tributária ou um cliente.",
  cotacao: "Montar uma proposta de preço para um cliente específico.",
};

const ICONE: Record<TipoAplicacao, typeof Tag> = {
  precificacao: Tag,
  cotacao: FileText,
};

export interface EtapaTipoProps {
  value: TipoAplicacao | null;
  onChange: (tipo: TipoAplicacao) => void;
}

export default function EtapaTipo({ value, onChange }: EtapaTipoProps) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {TIPOS.map((tipo) => {
        const Icone = ICONE[tipo];
        const ativo = value === tipo;
        /* Aplicação em desenvolvimento fica visível mas travada, com o motivo no hover: o operador
           enxerga que ela existe sem cair num fluxo incompleto. Liberar = tirar do
           EM_DESENVOLVIMENTO (shared/precificador.ts). */
        const travado = tipoEmDesenvolvimento(tipo);
        return (
          <button
            key={tipo}
            type="button"
            aria-pressed={ativo}
            disabled={travado}
            title={travado ? AVISO_EM_DESENVOLVIMENTO : undefined}
            onClick={() => onChange(tipo)}
            className={cn(
              "flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors sm:p-5",
              travado && "cursor-not-allowed opacity-50",
              ativo
                ? "border-teal-600 bg-teal-50 dark:bg-teal-950"
                : "border-border bg-background",
              !travado && !ativo && "hover:bg-muted",
            )}
          >
            <span
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-lg",
                ativo ? "bg-teal-600 text-white" : "bg-muted text-muted-foreground",
              )}
            >
              <Icone className="h-5 w-5" />
            </span>
            <span
              className={cn(
                "text-base font-semibold",
                ativo ? "text-teal-900 dark:text-teal-100" : "text-foreground",
              )}
            >
              {TIPO_ROTULO[tipo]}
            </span>
            <span className="text-sm text-muted-foreground">{DESCRICAO[tipo]}</span>
          </button>
        );
      })}
    </div>
  );
}
