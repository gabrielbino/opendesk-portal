import { useEffect, useState } from "react";
import { Bell, MessageSquare } from "lucide-react";
import { toast } from "sonner";

import { AgendaConfig } from "@/components/AgendaConfig";
import ContatoPicker from "@/components/ContatoPicker";
import { FormCampo, FormInterruptor, FormSecao, FormSecoes } from "@/components/FormSecao";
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
import { Switch } from "@/components/ui/switch";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { AGENDA_ALERTA_PADRAO, MAX_PRODUTOS_NA_MENSAGEM } from "@shared/cadastroFiscal";
import { formatarDataHoraBr } from "@shared/datas";
import type { Agenda } from "@shared/agenda";

/**
 * Configuração do alerta por WhatsApp do Cadastro Fiscal: liga/desliga, para quem vai (base de
 * contatos compartilhada) e em que dias/horas checa. Só abre para quem tem "Editar" no painel — o
 * servidor confere de novo.
 */
export default function AlertaCadastroFiscalModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const utils = trpc.useUtils();
  const configQuery = trpc.cadastroFiscal.alerta.useQuery(undefined, { enabled: open });
  const salvar = trpc.cadastroFiscal.salvarAlerta.useMutation({
    onSuccess: () => {
      toast.success("Alerta salvo.");
      utils.cadastroFiscal.alerta.invalidate();
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const testar = trpc.cadastroFiscal.testarAlerta.useMutation();

  const [ativo, setAtivo] = useState(true);
  const [destinoIds, setDestinoIds] = useState<number[]>([]);
  const [agenda, setAgenda] = useState<Agenda>(AGENDA_ALERTA_PADRAO);

  useEffect(() => {
    const c = configQuery.data;
    if (!c || !open) return;
    setAtivo(c.ativo);
    setDestinoIds(c.destinoIds);
    setAgenda({ diasSemana: c.diasSemana, horaInicio: c.horaInicio, horaFim: c.horaFim });
  }, [configQuery.data, open]);

  const checagensPorDia = Math.max(0, Math.min(agenda.horaFim, 23) - agenda.horaInicio + 1);
  const ultimo = configQuery.data?.ultimoEnvioEm;

  async function enviarTeste() {
    try {
      const r = await testar.mutateAsync({ destinoIds });
      if (r.enviados === 0) toast.error("Nenhum dos contatos escolhidos está ativo.");
      else if (r.produtos === 0)
        toast.success(
          `Teste de canal enfileirado para ${contar(r.enviados, "contato", "contatos")} — hoje não há produto pendente.`,
        );
      else
        toast.success(
          `Teste enfileirado para ${contar(r.enviados, "contato", "contatos")} com ${contar(r.produtos, "produto", "produtos")}.`,
        );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao enviar o teste.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-xl">
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-10 text-left sm:px-6 sm:pr-12">
          <DialogTitle className="flex items-center gap-2 text-base">
            <MessageSquare className="h-4 w-4 text-emerald-600" />
            Alerta por WhatsApp
          </DialogTitle>
          <DialogDescription className="text-xs">
            Se houver produto com cadastro inconsistente, avisa de hora em hora. Sem produto, não manda nada.
          </DialogDescription>
        </DialogHeader>

        <DialogCorpo>
          <FormSecoes>
            <FormSecao titulo="Situação">
              <FormInterruptor
                titulo="Alerta ligado"
                descricao={
                  ultimo
                    ? `Último envio: ${formatarDataHoraBr(ultimo)} · ${contar(configQuery.data?.ultimoEnvioQtd ?? 0, "produto", "produtos")}`
                    : "Nenhum envio até agora."
                }
                controle={<Switch checked={ativo} onCheckedChange={setAtivo} />}
              />
            </FormSecao>

            <FormSecao
              titulo={`Enviar para (${contar(destinoIds.length, "contato", "contatos")})`}
              descricao="Base de contatos compartilhada do portal — a mesma do Monitor de Integrações."
            >
              <ContatoPicker selectedIds={destinoIds} onChange={setDestinoIds} />
            </FormSecao>

            <FormSecao titulo="Quando checar" descricao="Horário de Brasília.">
              <AgendaConfig
                value={agenda}
                onChange={setAgenda}
                diasLabel="Dias"
                horarioLabel="Checagens de hora em hora"
              />
              <FormCampo label="Resumo">
                <p className="text-xs text-muted-foreground">
                  As duas pontas contam: das {String(agenda.horaInicio).padStart(2, "0")}h às{" "}
                  {String(Math.min(agenda.horaFim, 23)).padStart(2, "0")}h são{" "}
                  {contar(checagensPorDia, "checagem", "checagens")} por dia marcado. A mensagem traz a
                  contagem e até {MAX_PRODUTOS_NA_MENSAGEM} produtos.
                </p>
              </FormCampo>
            </FormSecao>
          </FormSecoes>
        </DialogCorpo>

        <DialogRodape className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={enviarTeste}
            disabled={destinoIds.length === 0 || testar.isPending}
            title={
              destinoIds.length === 0
                ? "Escolha ao menos um contato"
                : "Manda agora a mensagem com a lista atual, marcada como teste (sem pendência, manda um aviso de canal OK)"
            }
          >
            <Bell className="mr-1.5 h-3.5 w-3.5" />
            {testar.isPending ? "Enviando…" : "Enviar teste"}
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              className="flex-1 sm:flex-none"
              disabled={salvar.isPending || configQuery.isLoading}
              onClick={() => salvar.mutate({ ativo, destinoIds, ...agenda })}
            >
              {salvar.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </div>
        </DialogRodape>
      </DialogContent>
    </Dialog>
  );
}
