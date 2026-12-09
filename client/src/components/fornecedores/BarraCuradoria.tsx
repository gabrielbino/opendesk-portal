import { useState } from "react";
import { Check, Undo2, Wand2 } from "lucide-react";
import { toast } from "sonner";

import BarraDeSelecao from "@/components/BarraDeSelecao";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { CATEGORIAS_PRODUTO, type CategoriaProduto } from "@shared/fornecedoresClassificacao";
import type { ProdutoLinha } from "./pecas";

type Item = { codProduto: number; categoria: CategoriaProduto; genericoSimilar: boolean | null };

const BOTAO = "h-7 gap-1 bg-background text-xs";

/**
 * Ações em lote da curadoria sobre os produtos marcados. Toda ação GRAVA uma decisão por produto
 * (quem e quando), e decisão gravada não volta para a fila — a não ser que o NCM ou a classe
 * tributária mudem. O Genéricos e Similares de cada medicamento segue o que está em vigor, salvo
 * quando a pessoa escolhe Sim/Não explicitamente.
 */
export default function BarraCuradoria({
  marcados,
  podeExcluir,
  onLimpar,
  marcarTodos,
}: {
  marcados: ProdutoLinha[];
  podeExcluir: boolean;
  onLimpar: () => void;
  marcarTodos?: { rotulo: string; onClick: () => void };
}) {
  const utils = trpc.useUtils();
  const confirmacao = useConfirmacao();
  const [categoria, setCategoria] = useState<CategoriaProduto | "">("");
  const decidir = trpc.fornecedoresClassificacao.decidir.useMutation();
  const desfazer = trpc.fornecedoresClassificacao.desfazerDecisao.useMutation();
  const ocupado = decidir.isPending || desfazer.isPending;

  async function gravar(itens: Item[], pulados: number, rotulo: string) {
    if (itens.length === 0) {
      toast.info(`Nenhum dos marcados se aplica a "${rotulo}".`);
      return;
    }
    try {
      const r = await decidir.mutateAsync({ itens });
      const extra = pulados > 0 ? ` · ${contar(pulados, "não se aplicava", "não se aplicavam")}` : "";
      toast.success(`${contar(r.gravados, "decisão gravada", "decisões gravadas")}${extra}.`);
      await utils.fornecedoresClassificacao.painel.invalidate();
      utils.fornecedoresClassificacao.historico.invalidate();
      onLimpar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao gravar.");
    }
  }

  const genSimDe = (p: ProdutoLinha, cat: CategoriaProduto) => (cat === "MEDICAMENTO" ? p.genericoSimilar ?? true : null);

  function aceitarSugestao() {
    const itens = marcados.flatMap((p) =>
      p.sugestao.categoria ? [{ codProduto: p.codigo, categoria: p.sugestao.categoria, genericoSimilar: genSimDe(p, p.sugestao.categoria) }] : [],
    );
    return gravar(itens, marcados.length - itens.length, "Aceitar sugestão");
  }

  function manterAtual() {
    const itens = marcados.flatMap((p) =>
      p.categoria ? [{ codProduto: p.codigo, categoria: p.categoria, genericoSimilar: genSimDe(p, p.categoria) }] : [],
    );
    return gravar(itens, marcados.length - itens.length, "Confirmar atual");
  }

  function definir(cat: CategoriaProduto) {
    const itens = marcados.map((p) => ({ codProduto: p.codigo, categoria: cat, genericoSimilar: genSimDe(p, cat) }));
    return gravar(itens, 0, "Definir categoria");
  }

  function genSim(valor: boolean) {
    const itens = marcados.flatMap((p) =>
      p.categoria === "MEDICAMENTO" ? [{ codProduto: p.codigo, categoria: p.categoria, genericoSimilar: valor }] : [],
    );
    return gravar(itens, marcados.length - itens.length, valor ? "Genéricos e Similares: Sim" : "Genéricos e Similares: Não");
  }

  const comDecisao = marcados.filter((p) => p.origem === "curadoria");

  return (
    <BarraDeSelecao
      rotulo={contar(marcados.length, "produto marcado", "produtos marcados")}
      onLimpar={onLimpar}
      marcarTodos={marcarTodos}
      ocupado={ocupado}
    >
      <Button size="sm" variant="outline" className={BOTAO} disabled={ocupado} onClick={aceitarSugestao} title="Grava a categoria sugerida pelo NCM">
        <Wand2 className="h-3.5 w-3.5" /> Aceitar sugestão
      </Button>
      <Button size="sm" variant="outline" className={BOTAO} disabled={ocupado} onClick={manterAtual} title="Confirma a categoria em vigor (a do fornecedor) e tira da fila">
        <Check className="h-3.5 w-3.5" /> Confirmar atual
      </Button>
      <Select
        value={categoria}
        onValueChange={(v) => {
          setCategoria("");
          definir(v as CategoriaProduto);
        }}
        disabled={ocupado}
      >
        <SelectTrigger className="h-7 w-[170px] bg-background text-xs">
          <SelectValue placeholder="Definir categoria…" />
        </SelectTrigger>
        <SelectContent>
          {CATEGORIAS_PRODUTO.map((c) => (
            <SelectItem key={c.valor} value={c.valor} className="text-xs">
              {c.rotulo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="mx-1 hidden h-5 w-px bg-teal-200 dark:bg-teal-800 lg:block" />
      <span className="text-xs text-teal-900 dark:text-teal-200">Genéricos e Similares:</span>
      <Button size="sm" variant="outline" className={BOTAO} disabled={ocupado} onClick={() => genSim(true)}>
        Sim
      </Button>
      <Button size="sm" variant="outline" className={BOTAO} disabled={ocupado} onClick={() => genSim(false)}>
        Não
      </Button>
      {podeExcluir && comDecisao.length > 0 && (
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1 text-xs text-muted-foreground"
          disabled={ocupado}
          onClick={() =>
            confirmacao.confirmar({
              title: "Desfazer decisões?",
              description: `${contar(comDecisao.length, "produto volta", "produtos voltam")} a seguir a categoria do fornecedor e a sugestão do NCM — e podem voltar para a fila.`,
              confirmLabel: "Desfazer",
              destructive: true,
              onConfirm: async () => {
                const r = await desfazer.mutateAsync({ codProdutos: comDecisao.map((p) => p.codigo) });
                toast.success(`${contar(r.desfeitos, "decisão desfeita", "decisões desfeitas")}.`);
                await utils.fornecedoresClassificacao.painel.invalidate();
                utils.fornecedoresClassificacao.historico.invalidate();
                onLimpar();
              },
            })
          }
        >
          <Undo2 className="h-3.5 w-3.5" /> Desfazer decisão ({comDecisao.length})
        </Button>
      )}
      {confirmacao.dialogo}
    </BarraDeSelecao>
  );
}
