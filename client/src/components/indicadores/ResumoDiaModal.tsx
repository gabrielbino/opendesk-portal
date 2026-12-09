import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogCorpo, DialogDescription, DialogRodape, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import ContatoPicker from "@/components/ContatoPicker";
import DiasSemanaChips from "@/components/DiasSemanaChips";
import { FormCampo, FormInterruptor, FormSecao, FormSecoes } from "@/components/FormSecao";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";

interface Rascunho {
  ativo: boolean;
  hora: number;
  dias: number[];
  destinoIds: number[];
}

const HORAS = Array.from({ length: 24 }, (_, h) => h);
const horaTexto = (h: number) => `${String(h).padStart(2, "0")}:00`;

/**
 * **Resumo do dia** do painel Pedidos por Layout (nov/2026): UMA imagem no WhatsApp com TODOS os
 * layouts que tiveram pedido no dia — pedidos, valor e corte de cada um e o total — na hora e nos dias
 * marcados. Independe dos avisos de recebimento: aqueles acompanham os layouts escolhidos lote a lote;
 * este é o fechamento do dia inteiro. Aberto pelo atalho "Resumo" do cabeçalho.
 */
export default function ResumoDiaModal({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const utils = trpc.useUtils();
  const configQuery = trpc.indicadores.getResumoRecebimento.useQuery(undefined, { enabled: open });
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);

  // Reabre sempre a partir do que está salvo (fechar sem salvar descarta a edição).
  useEffect(() => {
    if (!open) setRascunho(null);
    else if (configQuery.data && !rascunho) {
      const { ativo, hora, dias, destinoIds } = configQuery.data;
      setRascunho({ ativo, hora, dias, destinoIds });
    }
  }, [open, configQuery.data, rascunho]);

  const salvar = trpc.indicadores.salvarResumoRecebimento.useMutation({
    onSuccess: async () => {
      await utils.indicadores.getResumoRecebimento.invalidate();
      toast.success("Resumo do dia salvo.");
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const testar = trpc.indicadores.testarResumoRecebimento.useMutation({
    onSuccess: (r) =>
      toast.success("Teste do resumo enviado", {
        description: `Imagem com os números de agora para ${contar(r.destinos, "destinatário", "destinatários")}. Pode levar alguns segundos para chegar.`,
      }),
    onError: (e) => toast.error(e.message),
  });

  function gravar() {
    if (!rascunho) return;
    if (rascunho.ativo && rascunho.dias.length === 0) return toast.error("Marque ao menos um dia.");
    if (rascunho.ativo && rascunho.destinoIds.length === 0) return toast.error("Escolha ao menos um destinatário.");
    salvar.mutate(rascunho);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-2xl">
        <div className="shrink-0 border-b px-4 py-4 pr-10 sm:px-6 sm:pr-12">
          <DialogTitle className="text-base font-semibold sm:text-lg">Resumo do dia</DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            Uma imagem no WhatsApp com todos os layouts que tiveram pedido no dia — pedidos, valor e corte de cada
            um e o total. Vale para todos os layouts, marcados ou não em algum aviso.
          </DialogDescription>
        </div>

        <DialogCorpo className="py-5">
          {!rascunho ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <FormSecoes>
              <FormSecao titulo="Quando">
                <FormInterruptor
                  titulo="Mandar o resumo do dia"
                  descricao="Sai uma vez por dia, na hora e nos dias marcados."
                  controle={<Switch checked={rascunho.ativo} onCheckedChange={(ativo) => setRascunho({ ...rascunho, ativo })} />}
                />
                <FormCampo label="Hora" dica="Fuso de São Paulo.">
                  <Select value={String(rascunho.hora)} onValueChange={(v) => setRascunho({ ...rascunho, hora: Number(v) })}>
                    <SelectTrigger className="w-28 tabular-nums" aria-label="Hora do resumo">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {HORAS.map((h) => (
                        <SelectItem key={h} value={String(h)} className="tabular-nums">
                          {horaTexto(h)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormCampo>
                <FormCampo label="Dias">
                  <DiasSemanaChips value={rascunho.dias} onChange={(dias) => setRascunho({ ...rascunho, dias })} />
                </FormCampo>
              </FormSecao>

              <FormSecao
                titulo="Quem recebe"
                descricao={`${contar(rascunho.destinoIds.length, "destinatário marcado", "destinatários marcados")}.`}
              >
                <ContatoPicker selectedIds={rascunho.destinoIds} onChange={(destinoIds) => setRascunho({ ...rascunho, destinoIds })} />
              </FormSecao>
            </FormSecoes>
          )}
        </DialogCorpo>

        <DialogRodape className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="px-2 sm:px-3"
            disabled={!rascunho || testar.isPending}
            title="Manda a imagem agora, com os números de hoje, para quem está marcado"
            onClick={() => {
              if (!rascunho?.destinoIds.length) return toast.error("Marque ao menos um destinatário para o teste.");
              testar.mutate({ destinoIds: rascunho.destinoIds });
            }}
          >
            <Send className="h-4 w-4 sm:mr-1.5" />
            <span className="hidden sm:inline">{testar.isPending ? "Enviando…" : "Enviar teste"}</span>
          </Button>
          <div className="ml-auto flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button className="flex-1 sm:flex-none" onClick={gravar} disabled={!rascunho || salvar.isPending}>
              {salvar.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </div>
        </DialogRodape>
      </DialogContent>
    </Dialog>
  );
}
