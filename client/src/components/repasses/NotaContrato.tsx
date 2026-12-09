import type { ReactNode } from "react";
import { FileSearch } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatarDataHoraBr } from "@shared/datas";
import type { Nota } from "@shared/repassesRegras";

export const temConteudo = (n: Nota) => Boolean(n.trecho || n.ambiguos.length || n.respostas.length || n.naoConforme);

/**
 * O trecho do contrato e os selos de uma parte da regra (ambíguo, respondida, não conforme). Usado na
 * aba Regras e na memória da apuração: o operador lê a origem da regra do mesmo jeito nos dois.
 */
export default function NotaContrato({ nota, rotulo }: { nota: Nota; rotulo?: string }) {
  if (!temConteudo(nota)) return null;
  return (
    <div className="space-y-1.5">
      {nota.trecho && (
        <Linha icone={<FileSearch className="h-3 w-3" />} classe="text-muted-foreground">
          {rotulo && <span className="font-medium">{rotulo}: </span>}
          <span className="italic">{nota.trecho}</span>
        </Linha>
      )}
      {nota.ambiguos.map((a) => (
        <div
          key={a.codigo}
          className="rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100"
        >
          <p>
            <span className="font-semibold">Ambíguo {a.codigo}:</span> {a.pergunta}
          </p>
          <p className="mt-0.5 text-amber-800 dark:text-amber-300">Leitura adotada até a resposta: {a.leitura}</p>
        </div>
      ))}
      {nota.respostas.map((r) => (
        <div
          key={r.codigo}
          className="rounded-md border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100"
        >
          <p>
            <span className="font-semibold">Respondida {r.codigo}:</span> {r.pergunta}
          </p>
          <p className="mt-0.5 font-medium">{r.resposta}</p>
          <p className="mt-0.5 text-emerald-800 dark:text-emerald-300">
            {r.por ?? "—"} · {formatarDataHoraBr(r.em)}
          </p>
        </div>
      ))}
      {nota.naoConforme && (
        <div className="rounded-md border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-xs text-rose-950 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-100">
          <p>
            <span className="font-semibold">Não conforme com o contrato:</span> {nota.naoConforme.motivo}
          </p>
          <p className="mt-0.5 text-rose-800 dark:text-rose-300">
            {nota.naoConforme.por ?? "—"} · {formatarDataHoraBr(nota.naoConforme.em)}
          </p>
        </div>
      )}
    </div>
  );
}

/** Linha de texto pequena com ícone à esquerda. */
export function Linha({ icone, classe, children }: { icone: ReactNode; classe: string; children: ReactNode }) {
  return (
    <p className={cn("flex gap-1.5 break-words text-xs", classe)}>
      <span className="mt-0.5 shrink-0">{icone}</span>
      <span className="min-w-0">{children}</span>
    </p>
  );
}
