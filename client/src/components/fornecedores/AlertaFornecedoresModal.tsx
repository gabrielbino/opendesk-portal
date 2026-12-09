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
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import type { Agenda } from "@shared/agenda";
import { formatarDataHoraBr } from "@shared/datas";
import {
  AGENDA_ALERTA_PADRAO,
  INTERVALO_MIN,
  MAX_NA_MENSAGEM,
  problemaNoAlerta,
  type ConfigAlerta,
} from "@shared/fornecedoresClassificacao";

const ATALHOS = [15, 30, 60];

/**
 * Configuração do alerta por WhatsApp da Classificação de Fornecedores: o que vigia, para quem vai,
 * de quanto em quanto tempo repete e em que janela. Só abre para quem tem Editar — o servidor
 * confere de novo.
 */
export default function AlertaFornecedoresModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const utils = trpc.useUtils();
  const configQuery = trpc.fornecedoresClassificacao.alerta.useQuery(undefined, { enabled: open });
  const salvar = trpc.fornecedoresClassificacao.salvarAlerta.useMutation({
    onSuccess: () => {
      toast.success("Alerta salvo.");
      utils.fornecedoresClassificacao.alerta.invalidate();
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const testar = trpc.fornecedoresClassificacao.testarAlerta.useMutation();

  const [cfg, setCfg] = useState<ConfigAlerta>({
    ativo: false,
    destinoIds: [],
    ...AGENDA_ALERTA_PADRAO,
    intervaloMin: INTERVALO_MIN.padrao,
    avisarFornecedores: true,
    avisarCuradoria: false,
    avisarResolvido: true,
  });

  useEffect(() => {
    const c = configQuery.data;
    if (!c || !open) return;
    setCfg({
      ativo: c.ativo,
      destinoIds: c.destinoIds,
      diasSemana: c.diasSemana,
      horaInicio: c.horaInicio,
      horaFim: c.horaFim,
      intervaloMin: c.intervaloMin,
      avisarFornecedores: c.avisarFornecedores,
      avisarCuradoria: c.avisarCuradoria,
      avisarResolvido: c.avisarResolvido,
    });
  }, [configQuery.data, open]);

  const mudar = (parcial: Partial<ConfigAlerta>) => setCfg((c) => ({ ...c, ...parcial }));
  const problema = problemaNoAlerta(cfg);
  const ultimo = configQuery.data?.ultimoEnvioEm;

  async function enviarTeste() {
    try {
      const r = await testar.mutateAsync({
        destinoIds: [...cfg.destinoIds],
        avisarFornecedores: cfg.avisarFornecedores,
        avisarCuradoria: cfg.avisarCuradoria,
      });
      if (r.enviados === 0) toast.error("Nenhum dos contatos escolhidos está ativo.");
      else
        toast.success(
          `Teste enfileirado para ${contar(r.enviados, "contato", "contatos")}${r.pendente ? "" : " — hoje não há pendência, foi o aviso de resolvido"}.`,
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
            Enquanto houver pendência de classificação, avisa e repete no intervalo escolhido. Quando zera, avisa que
            resolveu e para.
          </DialogDescription>
        </DialogHeader>

        <DialogCorpo>
          <FormSecoes>
            <FormSecao titulo="Situação">
              <FormInterruptor
                titulo="Alerta ligado"
                descricao={
                  ultimo
                    ? `Último envio: ${formatarDataHoraBr(ultimo)}${configQuery.data?.avisadoEm ? " · pendência em aberto" : ""}`
                    : "Nenhum envio até agora."
                }
                controle={<Switch checked={cfg.ativo} onCheckedChange={(v) => mudar({ ativo: v })} />}
              />
            </FormSecao>

            <FormSecao titulo="O que avisa">
              <FormInterruptor
                titulo="Fornecedores sem categoria"
                descricao={`Fornecedor com produto ativo e sem categoria — lista até ${MAX_NA_MENSAGEM} nomes, pela venda.`}
                controle={<Switch checked={cfg.avisarFornecedores} onCheckedChange={(v) => mudar({ avisarFornecedores: v })} />}
              />
              <FormInterruptor
                titulo="Produtos aguardando curadoria"
                descricao="Sugestão que diverge do fornecedor, medicamento 'Outros' sem confirmação, NCM que mudou."
                controle={<Switch checked={cfg.avisarCuradoria} onCheckedChange={(v) => mudar({ avisarCuradoria: v })} />}
              />
              <FormInterruptor
                titulo="Avisar quando resolver"
                descricao="Uma mensagem quando as pendências zeram (só se algo tinha sido avisado)."
                controle={<Switch checked={cfg.avisarResolvido} onCheckedChange={(v) => mudar({ avisarResolvido: v })} />}
              />
            </FormSecao>

            <FormSecao titulo="Intervalo entre os avisos" descricao="Enquanto a pendência continuar, o aviso se repete a cada:">
              <div className="flex flex-wrap items-center gap-2">
                {ATALHOS.map((m) => (
                  <Button
                    key={m}
                    type="button"
                    size="sm"
                    variant={cfg.intervaloMin === m ? "default" : "outline"}
                    className="h-8"
                    onClick={() => mudar({ intervaloMin: m })}
                  >
                    {m < 60 ? `${m} min` : `${m / 60} h`}
                  </Button>
                ))}
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={INTERVALO_MIN.min}
                    max={INTERVALO_MIN.max}
                    value={cfg.intervaloMin}
                    onChange={(e) => mudar({ intervaloMin: Math.trunc(Number(e.target.value) || 0) })}
                    className={cn("h-8 w-20 tabular-nums")}
                    aria-label="Intervalo em minutos"
                  />
                  <span className="text-xs text-muted-foreground">minutos</span>
                </div>
              </div>
            </FormSecao>

            <FormSecao
              titulo={`Enviar para (${contar(cfg.destinoIds.length, "contato", "contatos")})`}
              descricao="Base de contatos compartilhada do portal — a mesma do Monitor de Integrações."
            >
              <ContatoPicker selectedIds={[...cfg.destinoIds]} onChange={(ids) => mudar({ destinoIds: ids })} />
            </FormSecao>

            <FormSecao titulo="Quando avisar" descricao="Horário de Brasília. Fora da janela nada sai — nem o resolvido, que espera a próxima.">
              <AgendaConfig
                value={{ diasSemana: cfg.diasSemana, horaInicio: cfg.horaInicio, horaFim: cfg.horaFim }}
                onChange={(a: Agenda) => mudar(a)}
                diasLabel="Dias"
                horarioLabel="Janela de envio"
              />
              {problema && (
                <FormCampo label="Falta">
                  <p className="text-xs text-amber-700">{problema}</p>
                </FormCampo>
              )}
            </FormSecao>
          </FormSecoes>
        </DialogCorpo>

        <DialogRodape className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={enviarTeste}
            disabled={cfg.destinoIds.length === 0 || testar.isPending}
            title={cfg.destinoIds.length === 0 ? "Escolha ao menos um contato" : "Manda agora a mensagem com as pendências de hoje, marcada como teste"}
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
              disabled={salvar.isPending || configQuery.isLoading || !!problema}
              title={problema ?? undefined}
              onClick={() => salvar.mutate({ ...cfg, destinoIds: [...cfg.destinoIds] })}
            >
              {salvar.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </div>
        </DialogRodape>
      </DialogContent>
    </Dialog>
  );
}
