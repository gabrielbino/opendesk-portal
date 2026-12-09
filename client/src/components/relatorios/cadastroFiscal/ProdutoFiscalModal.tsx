import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogCorpo,
  DialogDescription,
  DialogHeader,
  DialogRodape,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { COLUNAS_FISCAL, type ProdutoFiscal } from "@shared/cadastroFiscal";

/**
 * Todas as informações de um produto do Cadastro Fiscal — inclusive as colunas que ficam fora da
 * grade (EAN, CEST, origem). Visualizar ≠ editar: é leitura (`dl`), e a correção é no ERP.
 * `‹ Anterior` / `Próximo ›` andam na ORDEM EXIBIDA (busca, filtro e ordenação já aplicados).
 */
export default function ProdutoFiscalModal({
  produto,
  lista,
  onTrocar,
  onFechar,
}: {
  produto: ProdutoFiscal | null;
  /** As linhas como estão na tela, para navegar entre elas. */
  lista: ProdutoFiscal[];
  onTrocar: (p: ProdutoFiscal) => void;
  onFechar: () => void;
}) {
  const i = produto ? lista.findIndex((p) => p.codigo === produto.codigo) : -1;
  const anterior = i > 0 ? lista[i - 1] : null;
  const proximo = i >= 0 && i < lista.length - 1 ? lista[i + 1] : null;
  const campos = COLUNAS_FISCAL.filter((c) => c.key !== "codigo" && c.key !== "produto" && c.key !== "prcRefFcia");

  return (
    <Dialog open={produto != null} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-xl">
        {produto && (
          <>
            <DialogHeader className="shrink-0 border-b px-4 py-3 pr-10 text-left sm:px-6 sm:pr-12">
              <DialogTitle className="text-base leading-snug">{produto.produto}</DialogTitle>
              <DialogDescription className="font-mono text-xs">Cód. {produto.codigo}</DialogDescription>
            </DialogHeader>

            <DialogCorpo className="space-y-4">
              {/* O campo que falta — o motivo de o produto estar na lista. */}
              <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0 text-sm">
                  <p className="font-medium">
                    Prç Ref. FCIA POP: <span className="tabular-nums">{COLUNAS_FISCAL.find((c) => c.key === "prcRefFcia")!.texto(produto)}</span>
                  </p>
                  <p className="mt-0.5 text-xs">
                    A classe tributária é FCIA POP, mas o preço de referência da Farmácia Popular não está
                    preenchido. Corrigido no ERP, o produto sai desta lista na próxima atualização.
                  </p>
                </div>
              </div>

              <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                {campos.map((c) => {
                  const valor = c.texto(produto);
                  return (
                    <div key={c.key} className={cn("min-w-0", c.key === "descricaoCt" && "sm:col-span-2")}>
                      <dt className="text-xs text-muted-foreground">{c.rotulo}</dt>
                      <dd className={cn("break-words text-sm text-foreground", !valor && "text-muted-foreground")}>
                        {valor || "—"}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </DialogCorpo>

            <DialogRodape className="flex items-center justify-between gap-2">
              <Button variant="outline" size="sm" disabled={!anterior} onClick={() => anterior && onTrocar(anterior)}>
                <ChevronLeft className="mr-1 h-4 w-4" />
                Anterior
              </Button>
              <span className="text-xs tabular-nums text-muted-foreground">
                {i + 1} de {lista.length}
              </span>
              <Button variant="outline" size="sm" disabled={!proximo} onClick={() => proximo && onTrocar(proximo)}>
                Próximo
                <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </DialogRodape>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
