import { useState } from "react";
import { toast } from "sonner";

import BarraDeSelecao from "@/components/BarraDeSelecao";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { CATEGORIAS_FORNECEDOR, rotuloCategoria, type CategoriaFornecedor } from "@shared/fornecedoresClassificacao";
import type { FornecedorLinha } from "./pecas";

/**
 * Categoria em lote para os fornecedores marcados. Confirma antes, porque a categoria do
 * fornecedor vale para todos os produtos dele (só a curadoria a sobrepõe).
 */
export default function BarraFornecedores({
  marcados,
  onLimpar,
  marcarTodos,
}: {
  marcados: FornecedorLinha[];
  onLimpar: () => void;
  marcarTodos?: { rotulo: string; onClick: () => void };
}) {
  const utils = trpc.useUtils();
  const confirmacao = useConfirmacao();
  const [valor, setValor] = useState<CategoriaFornecedor | "">("");
  const definir = trpc.fornecedoresClassificacao.definirCategoria.useMutation();

  function escolher(cat: CategoriaFornecedor) {
    setValor("");
    const produtos = marcados.reduce((s, f) => s + f.produtos, 0);
    confirmacao.confirmar({
      title: `${rotuloCategoria(cat)} para ${contar(marcados.length, "fornecedor", "fornecedores")}?`,
      description: `Vale para ${contar(produtos, "produto ativo", "produtos ativos")} desses fornecedores, salvo os que a curadoria já decidiu um a um. Produto cujo NCM sugerir outra categoria vai para a curadoria.`,
      confirmLabel: "Aplicar",
      onConfirm: async () => {
        const r = await definir.mutateAsync({ itens: marcados.map((f) => ({ codFabricante: f.codFabricante, categoria: cat })) });
        toast.success(r.alterados ? `${contar(r.alterados, "fornecedor atualizado", "fornecedores atualizados")}.` : "Nada mudou.");
        await utils.fornecedoresClassificacao.painel.invalidate();
        utils.fornecedoresClassificacao.historico.invalidate();
        onLimpar();
      },
    });
  }

  return (
    <BarraDeSelecao
      rotulo={contar(marcados.length, "fornecedor marcado", "fornecedores marcados")}
      onLimpar={onLimpar}
      marcarTodos={marcarTodos}
      ocupado={definir.isPending}
    >
      <Select value={valor} onValueChange={(v) => escolher(v as CategoriaFornecedor)} disabled={definir.isPending}>
        <SelectTrigger className="h-7 w-[240px] bg-background text-xs">
          <SelectValue placeholder="Definir categoria dos marcados…" />
        </SelectTrigger>
        <SelectContent>
          {CATEGORIAS_FORNECEDOR.map((c) => (
            <SelectItem key={c.valor} value={c.valor} className="text-xs">
              {c.rotulo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {confirmacao.dialogo}
    </BarraDeSelecao>
  );
}
