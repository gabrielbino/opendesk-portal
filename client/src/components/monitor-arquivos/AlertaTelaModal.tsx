import { useEffect, useState } from "react";
import { Bell, PackageX, X } from "lucide-react";
import { toast } from "sonner";

import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import {
  Dialog,
  DialogContent,
  DialogCorpo,
  DialogDescription,
  DialogHeader,
  DialogRodape,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import SelectableCheckList from "@/components/SelectableCheckList";

interface Props {
  open: boolean;
  onClose: () => void;
}

/**
 * Config do ALERTA EM TELA de pedidos travados (overlay + aba + som). Define quem vê (destinatários)
 * e liga/desliga. A janela/dias/SLA já vêm de cada integração — aqui só decidimos QUEM e SE. Espelha
 * o seletor de usuários do Alerta CFV. Dispara para TODAS as integrações de pedidos que travarem.
 */
export default function AlertaTelaModal({ open, onClose }: Props) {
  const configQuery = trpc.monitorArquivos.getAlertaTelaConfig.useQuery(undefined, { enabled: open });
  const usersQuery = trpc.monitorArquivos.getUsuariosPortal.useQuery(undefined, { enabled: open });
  const saveMutation = trpc.monitorArquivos.setAlertaTelaConfig.useMutation({
    onSuccess: () => {
      toast.success("Configuração salva com sucesso");
      configQuery.refetch();
      onClose();
    },
    onError: (err) => toast.error(`Erro ao salvar: ${err.message}`),
  });

  const [ativo, setAtivo] = useState(true);
  const [destinatarioIds, setDestinatarioIds] = useState<Set<number>>(new Set());
  const [busca, setBusca] = useState("");

  useEffect(() => {
    if (configQuery.data) {
      setAtivo(configQuery.data.ativo);
      setDestinatarioIds(new Set(configQuery.data.destinatarioIds ?? []));
    }
  }, [configQuery.data]);

  const users = usersQuery.data ?? [];
  type Usuario = (typeof users)[number];

  function toggleDestinatario(id: number) {
    setDestinatarioIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function salvar() {
    if (ativo && destinatarioIds.size === 0) return toast.error("Selecione ao menos um destinatário (ou desative o alerta)");
    saveMutation.mutate({ ativo, destinatarioIds: Array.from(destinatarioIds) });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        showCloseButton={false}
        padded={false}
        className="flex flex-col gap-0 overflow-hidden"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-card px-4 py-3 sm:px-6">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <PackageX className="h-4 w-4 text-red-500" />
            Alerta em tela — pedidos travados
          </DialogTitle>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        <DialogHeader className="sr-only">
          <DialogDescription>
            Configure quem vê o alerta em tela (overlay + aba + som) quando uma integração de pedidos trava.
          </DialogDescription>
        </DialogHeader>

        <DialogCorpo className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">Alerta em tela ativo</Label>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Dispara para TODAS as integrações de pedidos que travarem.
              </p>
            </div>
            <Switch checked={ativo} onCheckedChange={setAtivo} />
          </div>

          <div>
            <Label className="mb-1.5 block text-sm font-medium">
              Quem vê o alerta ({contar(destinatarioIds.size, "selecionado", "selecionados")})
            </Label>
            <SelectableCheckList<Usuario>
              items={users}
              getKey={(u) => u.id}
              isSelected={(u) => destinatarioIds.has(u.id)}
              onToggle={(u) => toggleDestinatario(u.id)}
              loading={usersQuery.isLoading}
              maxListHeight="max-h-56"
              emptyLabel="Nenhum usuário encontrado."
              search={{
                query: busca,
                onChange: setBusca,
                matches: (u, q) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
                placeholder: "Buscar por nome ou e-mail…",
              }}
              renderItem={(u) => (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-foreground">{u.name}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{u.email}</p>
                </div>
              )}
            />
          </div>
        </DialogCorpo>

        <DialogRodape className="flex items-center justify-between gap-2 bg-card">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-red-300 text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent("monitor-travados-test", {
                  detail: { mensagem: "[TESTE] Integração de exemplo — 2 pedidos travados no ERP" },
                }),
              );
              toast.info("Alerta de teste disparado — verifique a tela");
            }}
          >
            <Bell className="mr-1.5 h-3.5 w-3.5" />
            Testar alerta
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Cancelar
            </Button>
            <Button size="sm" onClick={salvar} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </div>
        </DialogRodape>
      </DialogContent>
    </Dialog>
  );
}
