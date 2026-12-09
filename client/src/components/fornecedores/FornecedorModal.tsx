import { useEffect, useState } from "react";
import { Factory, List, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { FormCampo, FormSecao, FormSecoes } from "@/components/FormSecao";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import {
  CATEGORIAS_FORNECEDOR,
  CATEGORIAS_PRODUTO,
  rotuloCurto,
  type CategoriaFornecedor,
} from "@shared/fornecedoresClassificacao";
import HistoricoClassificacao from "./HistoricoClassificacao";
import { CategoriaTag, brl, inteiro, type FornecedorLinha } from "./pecas";

/**
 * Um fornecedor (código de fabricante): categoria, como a sugestão do NCM espalha os produtos dele
 * e o histórico. Quem tem Editar troca a categoria; quem tem Excluir a remove.
 */
export default function FornecedorModal({
  fornecedor,
  podeEditar,
  podeExcluir,
  onFechar,
  onVerProdutos,
}: {
  fornecedor: FornecedorLinha | null;
  podeEditar: boolean;
  podeExcluir: boolean;
  onFechar: () => void;
  onVerProdutos: (f: FornecedorLinha) => void;
}) {
  const utils = trpc.useUtils();
  const confirmacao = useConfirmacao();
  const [categoria, setCategoria] = useState<CategoriaFornecedor | "">("");
  const definir = trpc.fornecedoresClassificacao.definirCategoria.useMutation();
  const remover = trpc.fornecedoresClassificacao.removerCategoria.useMutation();

  useEffect(() => {
    setCategoria(fornecedor?.categoria ?? "");
  }, [fornecedor]);

  async function aposGravar() {
    await utils.fornecedoresClassificacao.painel.invalidate();
    utils.fornecedoresClassificacao.historico.invalidate();
  }

  async function salvar() {
    if (!fornecedor || !categoria) return;
    try {
      const r = await definir.mutateAsync({ itens: [{ codFabricante: fornecedor.codFabricante, categoria }] });
      toast.success(r.alterados ? "Categoria salva." : "Nada mudou.");
      await aposGravar();
      onFechar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao salvar.");
    }
  }

  const f = fornecedor;
  const total = f ? f.venda90d || 1 : 1;
  const mudou = !!f && categoria !== (f.categoria ?? "");

  return (
    <Dialog open={!!f} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-2xl">
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-10 text-left sm:px-6 sm:pr-12">
          <DialogTitle className="flex min-w-0 items-center gap-2 text-base">
            <Factory className="h-4 w-4 shrink-0 text-indigo-600" />
            <span className="truncate">{f?.fabricante}</span>
          </DialogTitle>
          <DialogDescription className="truncate text-xs">
            Código {f?.codFabricante} · {f?.fornecedor || "sem razão social ligada"}
          </DialogDescription>
        </DialogHeader>

        {f && (
          <DialogCorpo>
            <FormSecoes>
              <FormSecao
                titulo="Categoria do fornecedor"
                descricao="Vale para todos os produtos dele, salvo os que a curadoria decidiu um a um."
              >
                {podeEditar ? (
                  <Select value={categoria} onValueChange={(v) => setCategoria(v as CategoriaFornecedor)}>
                    <SelectTrigger className="w-full sm:w-80">
                      <SelectValue placeholder="Escolha a categoria…" />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORIAS_FORNECEDOR.map((c) => (
                        <SelectItem key={c.valor} value={c.valor}>
                          {c.rotulo}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <CategoriaTag categoria={f.categoria} />
                )}
                {categoria === "NAO_MEDICAMENTO" && (
                  <p className="text-xs text-muted-foreground">
                    Cada produto ganha a subcategoria do NCM (alimento, higiene, correlato). O que o NCM chamar de
                    medicamento vai para a curadoria.
                  </p>
                )}
              </FormSecao>

              <FormSecao
                titulo={`Produtos ativos (${inteiro.format(f.produtos)})`}
                descricao="Como a sugestão pelo NCM e pela classe tributária distribui os produtos — mais de uma categoria = fornecedor misto."
                acoes={
                  <Button type="button" variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => onVerProdutos(f)}>
                    <List className="h-3.5 w-3.5" /> Ver produtos
                  </Button>
                }
              >
                <dl className="space-y-1.5">
                  {[...CATEGORIAS_PRODUTO.map((c) => c.valor), "SEM" as const]
                    .filter((k) => f.porSugestao[k])
                    .map((k) => {
                      const s = f.porSugestao[k]!;
                      const pct = (100 * s.venda) / total;
                      return (
                        <div key={k} className="grid grid-cols-[1fr_auto] items-center gap-2 text-xs sm:grid-cols-[180px_1fr_auto]">
                          <dt className="truncate">{k === "SEM" ? "Sem sugestão" : rotuloCurto(k)}</dt>
                          <div className="hidden h-2 overflow-hidden rounded bg-slate-100 sm:block">
                            <div className="h-full bg-indigo-400" style={{ width: `${Math.max(2, pct)}%` }} />
                          </div>
                          <dd className="tabular-nums text-muted-foreground">
                            {contar(s.produtos, "produto", "produtos")} · {pct.toFixed(0)}% da venda
                          </dd>
                        </div>
                      );
                    })}
                </dl>
                <FormCampo label="Na curadoria">
                  <p className="text-xs">
                    {f.pendentes > 0 ? contar(f.pendentes, "produto aguardando", "produtos aguardando") : "Nenhum produto pendente."} · venda
                    de 90 dias {brl.format(f.venda90d)}
                  </p>
                </FormCampo>
              </FormSecao>

              <FormSecao titulo="Histórico">
                <HistoricoClassificacao alvo="fornecedor" chave={f.codFabricante} compacto />
              </FormSecao>
            </FormSecoes>
          </DialogCorpo>
        )}

        <DialogRodape className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {podeExcluir && f?.categoria && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="gap-1 text-red-600 hover:text-red-700"
                onClick={() =>
                  confirmacao.confirmar({
                    title: "Tirar a categoria?",
                    description: `${f.fabricante} fica sem categoria: os produtos dele sem decisão da curadoria saem das faixas de repasse e entram no alerta.`,
                    confirmLabel: "Tirar categoria",
                    destructive: true,
                    onConfirm: async () => {
                      await remover.mutateAsync({ codFabricante: f.codFabricante });
                      toast.success("Categoria removida.");
                      await aposGravar();
                      onFechar();
                    },
                  })
                }
              >
                <Trash2 className="h-3.5 w-3.5" /> Tirar categoria
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={onFechar}>
              {podeEditar ? "Cancelar" : "Fechar"}
            </Button>
            {podeEditar && (
              <Button type="button" size="sm" className="flex-1 sm:flex-none" disabled={!mudou || !categoria || definir.isPending} onClick={salvar}>
                {definir.isPending ? "Salvando…" : "Salvar"}
              </Button>
            )}
          </div>
        </DialogRodape>
        {confirmacao.dialogo}
      </DialogContent>
    </Dialog>
  );
}
