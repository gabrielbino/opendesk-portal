import { History } from "lucide-react";

import { Dialog, DialogContent, DialogCorpo, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import HistoricoClassificacao from "./HistoricoClassificacao";

/**
 * Histórico de toda alteração de classificação. Mora numa modal (botão do cabeçalho, como Regras),
 * não numa aba: é consulta de auditoria, não uma visão de trabalho — as abas ficam só para o que se
 * trabalha (fornecedores, fila, produtos).
 */
export default function HistoricoModal({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-5xl">
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-10 text-left sm:px-6 sm:pr-12">
          <DialogTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4 text-indigo-600" />
            Histórico
          </DialogTitle>
          <DialogDescription className="text-xs">
            Toda alteração de categoria — pela tela, pela planilha ou pela curadoria — com quem fez e quando.
          </DialogDescription>
        </DialogHeader>
        <DialogCorpo>{open && <HistoricoClassificacao />}</DialogCorpo>
      </DialogContent>
    </Dialog>
  );
}
