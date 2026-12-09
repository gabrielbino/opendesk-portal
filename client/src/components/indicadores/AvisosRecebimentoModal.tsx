import { useId, useMemo, useState } from "react";
import { ArrowLeft, Inbox, Plus, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogCorpo, DialogDescription, DialogRodape, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import ContatoPicker from "@/components/ContatoPicker";
import DiasSemanaChips from "@/components/DiasSemanaChips";
import { FormCampo, FormInterruptor, FormSecao, FormSecoes } from "@/components/FormSecao";
import SelectableCheckList from "@/components/SelectableCheckList";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { descreverDias, diasOuTodos, TODOS_OS_DIAS } from "@shared/agenda";
import {
  SILENCIO_RECEBIMENTO_PADRAO_MIN,
  silencioMinimoMin,
} from "@shared/avisoRecebimento";

interface Rascunho {
  id?: number;
  nome: string;
  ativo: boolean;
  silencioMin: number;
  layouts: string[];
  destinoIds: number[];
  dias: number[];
}

const NOVO: Rascunho = {
  nome: "",
  ativo: true,
  silencioMin: SILENCIO_RECEBIMENTO_PADRAO_MIN,
  layouts: [],
  destinoIds: [],
  dias: TODOS_OS_DIAS,
};
const MINIMO = silencioMinimoMin();

/**
 * **Avisos de recebimento de pedidos** (Pedidos por Layout, nov/2026): o cadastro dos avisos, numa
 * tela só, aberta pelo atalho "Avisos" do cabeçalho. Cada aviso escolhe os layouts que acompanha,
 * quem recebe a mensagem e o silêncio que fecha o lote — uma mensagem por lote de pedidos de cada
 * layout, nunca uma por pedido (ver shared/avisoRecebimento.ts).
 *
 * Lista → editor na MESMA modal: a seta volta à lista. Um layout fica em um aviso só — os que já estão
 * em outro aviso não aparecem para escolha, e o servidor confere de novo ao salvar.
 */
export default function AvisosRecebimentoModal({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const utils = trpc.useUtils();
  const ids = useId();
  const confirmacao = useConfirmacao();
  const avisosQuery = trpc.indicadores.listAvisosRecebimento.useQuery(undefined, { enabled: open });
  const layoutsQuery = trpc.indicadores.opcoesLayoutAvisoRecebimento.useQuery(undefined, { enabled: open, staleTime: 60_000 });
  const [editando, setEditando] = useState<Rascunho | null>(null);
  const [buscaLayout, setBuscaLayout] = useState("");

  const salvar = trpc.indicadores.salvarAvisoRecebimento.useMutation({
    onSuccess: async () => {
      await utils.indicadores.listAvisosRecebimento.invalidate();
      toast.success("Aviso de recebimento salvo.");
      setEditando(null);
    },
    onError: (e) => toast.error(e.message),
  });
  const excluir = trpc.indicadores.excluirAvisoRecebimento.useMutation({
    onSuccess: async () => {
      await utils.indicadores.listAvisosRecebimento.invalidate();
      toast.success("Aviso excluído.");
      setEditando(null);
    },
    onError: (e) => toast.error(e.message),
  });

  const testar = trpc.indicadores.testarAvisoRecebimento.useMutation({
    onSuccess: (r) =>
      toast.success("Teste enviado", {
        description: `Imagem de ${r.layout} com os números de hoje para ${contar(r.destinos, "destinatário", "destinatários")}. Pode levar alguns segundos para chegar.`,
      }),
    onError: (e) => toast.error(e.message),
  });

  const avisos = avisosQuery.data ?? [];
  const opcoes = layoutsQuery.data ?? [];

  /* Layouts que o aviso em edição pode escolher: os que não estão em OUTRO aviso. */
  const emOutro = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of avisos) if (a.id !== editando?.id) for (const l of a.layouts ?? []) m.set(l, a.nome);
    return m;
  }, [avisos, editando?.id]);
  const escolhiveis = opcoes.filter((l) => !emOutro.has(l));
  const ocupados = opcoes.length - escolhiveis.length;

  const fechar = (v: boolean) => {
    if (!v) setEditando(null);
    onOpenChange(v);
  };

  function gravar() {
    if (!editando) return;
    if (!editando.nome.trim()) return toast.error("Dê um nome ao aviso.");
    if (editando.layouts.length === 0) return toast.error("Escolha ao menos um layout.");
    if (editando.destinoIds.length === 0) return toast.error("Escolha ao menos um destinatário.");
    if (editando.dias.length === 0) return toast.error("Escolha ao menos um dia da semana.");
    salvar.mutate({ ...editando, nome: editando.nome.trim(), silencioMin: Math.max(MINIMO, editando.silencioMin) });
  }

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-2xl">
        <div className="flex shrink-0 items-start gap-2 border-b px-4 py-4 pr-10 sm:px-6 sm:pr-12">
          {editando && (
            <Button variant="ghost" size="icon" className="-ml-2 h-8 w-8 shrink-0" onClick={() => setEditando(null)} aria-label="Voltar à lista">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          )}
          <div className="min-w-0">
            <DialogTitle className="text-base font-semibold sm:text-lg">
              {editando ? (editando.id ? "Editar aviso" : "Novo aviso") : "Avisos de recebimento"}
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs">
              Uma mensagem no WhatsApp quando os pedidos de um layout chegam ao ERP — uma por lote, que fecha
              quando o total do layout para de subir.
            </DialogDescription>
          </div>
        </div>

        <DialogCorpo className="py-5">
          {!editando ? (
            avisosQuery.isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : avisos.length === 0 ? (
              <div className="rounded-xl border border-dashed px-4 py-10 text-center">
                <Inbox className="mx-auto h-7 w-7 text-muted-foreground" />
                <p className="mt-2 text-sm font-medium">Nenhum aviso cadastrado</p>
                <p className="mt-1 text-xs text-muted-foreground">Crie um aviso e escolha os layouts que ele acompanha.</p>
              </div>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {avisos.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setEditando({
                          id: a.id,
                          nome: a.nome,
                          ativo: a.ativo,
                          silencioMin: a.silencioMin,
                          layouts: a.layouts ?? [],
                          destinoIds: a.destinoIds ?? [],
                          dias: diasOuTodos(a.dias),
                        })
                      }
                      className="flex w-full flex-col gap-1 px-3 py-3 text-left transition-colors hover:bg-muted/50 sm:px-4"
                    >
                      <span className="flex items-center gap-2">
                        <span className="min-w-0 truncate text-sm font-medium">{a.nome}</span>
                        <span
                          className={cn(
                            "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium",
                            a.ativo
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                              : "bg-muted text-muted-foreground",
                          )}
                        >
                          {a.ativo ? "ativo" : "desligado"}
                        </span>
                      </span>
                      <span className="truncate text-xs text-muted-foreground" title={(a.layouts ?? []).join(", ")}>
                        {contar((a.layouts ?? []).length, "layout", "layouts")}: {(a.layouts ?? []).join(", ")}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {descreverDias(a.dias)} · fecha após {a.silencioMin} min sem pedido novo ·{" "}
                        {contar((a.destinoIds ?? []).length, "destinatário", "destinatários")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <FormSecoes>
              <FormSecao titulo="Aviso">
                <FormCampo label="Nome" htmlFor={`${ids}-nome`}>
                  <Input
                    id={`${ids}-nome`}
                    value={editando.nome}
                    maxLength={120}
                    onChange={(e) => setEditando({ ...editando, nome: e.target.value })}
                    placeholder="Ex.: Recebimento CFV"
                  />
                </FormCampo>
                <FormInterruptor
                  titulo="Aviso ativo"
                  descricao="Desligado, os lotes abertos são descartados e nada é enviado."
                  controle={<Switch checked={editando.ativo} onCheckedChange={(v) => setEditando({ ...editando, ativo: v })} />}
                />
                <FormCampo
                  label="Fechar o lote após"
                  htmlFor={`${ids}-silencio`}
                  dica={`Minutos sem pedido novo no layout. Mínimo de ${MINIMO} (duas leituras), para não partir um envio grande em dois avisos.`}
                >
                  <div className="flex items-center gap-2">
                    <Input
                      id={`${ids}-silencio`}
                      type="number"
                      inputMode="numeric"
                      min={MINIMO}
                      max={240}
                      value={editando.silencioMin}
                      onChange={(e) => setEditando({ ...editando, silencioMin: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-24 tabular-nums"
                    />
                    <span className="text-sm text-muted-foreground">min sem pedido novo</span>
                  </div>
                </FormCampo>
                <FormCampo
                  label="Dias da semana"
                  dica="O aviso só sai nos dias marcados (horário de Brasília). Pedido que chega num dia desmarcado não é avisado depois."
                >
                  <DiasSemanaChips value={editando.dias} onChange={(dias) => setEditando({ ...editando, dias })} />
                </FormCampo>
              </FormSecao>

              <FormSecao
                titulo="Layouts"
                descricao={`${contar(editando.layouts.length, "layout marcado", "layouts marcados")}. Cada layout tem o seu lote e a sua mensagem.${
                  ocupados ? ` ${contar(ocupados, "layout já está", "layouts já estão")} em outro aviso e não aparece${ocupados === 1 ? "" : "m"} aqui.` : ""
                }`}
              >
                <SelectableCheckList<string>
                  items={escolhiveis}
                  getKey={(l) => l}
                  isSelected={(l) => editando.layouts.includes(l)}
                  onToggle={(l) =>
                    setEditando({
                      ...editando,
                      layouts: editando.layouts.includes(l) ? editando.layouts.filter((x) => x !== l) : [...editando.layouts, l],
                    })
                  }
                  loading={layoutsQuery.isLoading}
                  maxListHeight="max-h-56"
                  emptyLabel="Nenhum layout com pedido nos últimos 14 dias."
                  search={{
                    query: buscaLayout,
                    onChange: setBuscaLayout,
                    matches: (l, q) => l.toLowerCase().includes(q),
                    placeholder: "Buscar layout…",
                  }}
                  renderItem={(l) => <span className="min-w-0 flex-1 truncate text-sm">{l}</span>}
                />
              </FormSecao>

              <FormSecao
                titulo="Quem recebe"
                descricao={`${contar(editando.destinoIds.length, "destinatário marcado", "destinatários marcados")}.`}
              >
                <ContatoPicker selectedIds={editando.destinoIds} onChange={(destinoIds) => setEditando({ ...editando, destinoIds })} />
              </FormSecao>

            </FormSecoes>
          )}
        </DialogCorpo>

        <DialogRodape className="flex items-center gap-2">
          {editando ? (
            <>
              {editando.id && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="px-2 text-red-600 hover:text-red-700 sm:px-3"
                  onClick={() =>
                    confirmacao.confirmar({
                      title: `Excluir o aviso "${editando.nome}"?`,
                      description: "Os layouts dele deixam de receber o aviso de recebimento. Não dá para desfazer.",
                      confirmLabel: "Excluir",
                      destructive: true,
                      onConfirm: () => excluir.mutateAsync({ id: editando.id! }),
                    })
                  }
                >
                  <Trash2 className="h-4 w-4 sm:mr-1.5" />
                  <span className="hidden sm:inline">Excluir</span>
                </Button>
              )}
              {/* Teste: a imagem agora, com os números de hoje do 1º layout marcado, para quem está
                  marcado na tela — antes de salvar. */}
              <Button
                variant="ghost"
                size="sm"
                className="px-2 sm:px-3"
                disabled={testar.isPending}
                title={editando.layouts.length ? `Manda a imagem de ${editando.layouts[0]} com os números de hoje` : "Marque um layout e quem recebe"}
                onClick={() => {
                  if (editando.layouts.length === 0) return toast.error("Marque ao menos um layout para o teste.");
                  if (editando.destinoIds.length === 0) return toast.error("Marque ao menos um destinatário para o teste.");
                  testar.mutate({ layouts: editando.layouts, destinoIds: editando.destinoIds });
                }}
              >
                <Send className="h-4 w-4 sm:mr-1.5" />
                <span className="hidden sm:inline">{testar.isPending ? "Enviando…" : "Enviar teste"}</span>
              </Button>
              <div className="ml-auto flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
                <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => setEditando(null)}>
                  Cancelar
                </Button>
                <Button className="flex-1 sm:flex-none" onClick={gravar} disabled={salvar.isPending}>
                  {salvar.isPending ? "Salvando…" : "Salvar"}
                </Button>
              </div>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => fechar(false)}>
                Fechar
              </Button>
              <Button className="ml-auto" onClick={() => setEditando({ ...NOVO })}>
                <Plus className="mr-1.5 h-4 w-4" /> Novo aviso
              </Button>
            </>
          )}
        </DialogRodape>
        {confirmacao.dialogo}
      </DialogContent>
    </Dialog>
  );
}
