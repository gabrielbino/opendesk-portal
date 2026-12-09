import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Contact, HelpCircle, LogOut, MoreVertical, RefreshCw, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";

import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import PanelHeader from "@/components/PanelHeader";
import SegmentedTabs from "@/components/SegmentedTabs";
import WhatsAppContasModal from "@/components/WhatsAppContasModal";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import EnvioPanel from "@/components/parcial/EnvioPanel";
import LogCard from "@/components/parcial/LogCard";
import ContatosManagerDialog from "@/components/parcial/ContatosManagerDialog";
import ParcialRulesModal from "@/components/parcial/ParcialRulesModal";

export default function EnvioParcial() {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const confirmacao = useConfirmacao();

  const enviosQuery = trpc.parcial.listEnvios.useQuery(undefined, { refetchInterval: 8000 });
  const qrQuery = trpc.parcial.getQr.useQuery(undefined, { refetchInterval: 8000 });
  const contatosQuery = trpc.parcial.listContatos.useQuery(undefined, { refetchInterval: 15000 });
  const gruposWaQuery = trpc.parcial.getGruposWa.useQuery(undefined, { refetchInterval: 15000 });

  const envios = enviosQuery.data ?? [];
  const contatos = contatosQuery.data ?? [];
  const gruposWa = gruposWaQuery.data?.grupos ?? [];

  const [activeTab, setActiveTab] = useState<string>("");
  const [qrAberto, setQrAberto] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  useEffect(() => {
    if (envios.length > 0 && !activeTab) setActiveTab(envios[0].slug);
  }, [envios, activeTab]);

  useEffect(() => {
    if (qrQuery.data?.dataUrl) setQrAberto(true);
  }, [qrQuery.data?.dataUrl]);

  const anyBotOnline = envios.some((e) => e.botConectado);
  const envioAtivo = envios.find((e) => e.slug === activeTab) ?? envios[0] ?? null;

  const reiniciarBot = trpc.parcial.reiniciarBot.useMutation({
    onSuccess: (r) => {
      toast.success(r.msg);
      utils.parcial.listEnvios.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const reiniciarProcesso = trpc.parcial.reiniciarProcesso.useMutation({
    onSuccess: (r) => {
      toast.success(r.msg);
      utils.parcial.listEnvios.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const desconectar = trpc.parcial.desconectarWhatsapp.useMutation({
    onSuccess: (r) => {
      toast.success(r.msg);
      utils.parcial.getQr.invalidate();
      utils.parcial.listEnvios.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  function confirmarReconectar() {
    confirmacao.confirmar({
      title: "Reconectar WhatsApp",
      description:
        "Reinicia só a conexão do WhatsApp (mantém a sessão, sem novo QR), no mesmo processo — não recarrega o código nem troca a versão. Volta em ~10s. Use quando o WhatsApp travar/cair mas o bot seguir online.",
      confirmLabel: "Reconectar",
      onConfirm: () => reiniciarBot.mutateAsync(),
    });
  }
  function confirmarReiniciar() {
    confirmacao.confirmar({
      title: "Reiniciar processo",
      description:
        "Encerra o processo do bot; a Tarefa Agendada sobe de novo em até ~1 minuto, recarregando o código (versão) atualizado. Use depois de publicar código novo ou para um reset completo.",
      confirmLabel: "Reiniciar processo",
      onConfirm: () => reiniciarProcesso.mutateAsync(),
    });
  }
  function confirmarDesconectar() {
    confirmacao.confirmar({
      title: "Desconectar WhatsApp",
      description:
        "Faz logout da conta conectada (o dispositivo some do celular) e o bot para de enviar até parear de novo — um novo QR aparece aqui em ~10s. Use para trocar o número/conta.",
      confirmLabel: "Desconectar",
      destructive: true,
      onConfirm: () => desconectar.mutateAsync(),
    });
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-background">
      <div className={cn(PAGE_CONTAINER, "space-y-6")}>
        <PanelHeader
          onBack={() => navigate("/comercial")}
          icon={Send}
          title="Envio de Parcial"
          subtitle="Bot de WhatsApp — Panorama de Pedidos Sem ST"
          color="emerald"
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setManagerOpen(true)}
                className="gap-1.5 text-xs"
                title="Cadastrar e gerenciar contatos e grupos reutilizáveis"
              >
                <Contact size={14} />
                <span className="hidden sm:inline">Contatos &amp; grupos</span>
                <span className="sm:hidden">Contatos</span>
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setRulesOpen(true)}
                className="gap-1.5 text-xs"
                title="Regras do painel: de onde vêm os dados, médias/RCAs e o que cada ação faz"
              >
                <HelpCircle size={14} />
                <span className="hidden sm:inline">Regras</span>
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" className="h-8 w-8 flex-shrink-0" title="Ações do bot" aria-label="Ações do bot">
                    <MoreVertical size={16} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel>Ações do bot</DropdownMenuLabel>
                  <DropdownMenuItem
                    disabled={!anyBotOnline}
                    onSelect={(e) => {
                      e.preventDefault();
                      confirmarReconectar();
                    }}
                    className="gap-2"
                  >
                    <RefreshCw size={14} /> Reconectar WhatsApp
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!anyBotOnline}
                    onSelect={(e) => {
                      e.preventDefault();
                      confirmarReiniciar();
                    }}
                    className="gap-2"
                  >
                    <RotateCcw size={14} /> Reiniciar processo
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={!anyBotOnline}
                    onSelect={(e) => {
                      e.preventDefault();
                      confirmarDesconectar();
                    }}
                    className="gap-2 text-rose-600 focus:text-rose-700"
                  >
                    <LogOut size={14} /> Desconectar WhatsApp
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          }
        />

        {envios.length > 0 && !anyBotOnline && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
            O bot não está reportando (offline). As ações abaixo são salvas e aplicadas assim que o bot no servidor local voltar
            a se conectar.
          </div>
        )}

        {enviosQuery.isLoading && (
          <div className="space-y-4">
            <Skeleton className="h-10 w-64" />
            <Skeleton className="h-64 w-full" />
          </div>
        )}

        {envios.length > 0 && (
          <div className="space-y-4">
            {envios.length > 1 && (
              <SegmentedTabs
                value={activeTab}
                onValueChange={setActiveTab}
                options={envios.map((e) => ({ value: e.slug, label: e.slug.toUpperCase() }))}
              />
            )}
            {envioAtivo && (
              <EnvioPanel
                key={envioAtivo.id}
                envio={envioAtivo}
                utils={utils}
                onOpenQr={() => setQrAberto(true)}
                contatos={contatos}
                onManageContatos={() => setManagerOpen(true)}
              />
            )}
          </div>
        )}

        <LogCard />
      </div>

      <ContatosManagerDialog
        open={managerOpen}
        onOpenChange={setManagerOpen}
        contatos={contatos}
        gruposWa={gruposWa}
        utils={utils}
        loading={contatosQuery.isLoading}
      />

      <ParcialRulesModal open={rulesOpen} onOpenChange={setRulesOpen} />

      <WhatsAppContasModal
        open={qrAberto}
        onOpenChange={setQrAberto}
        titulo="Envio de Parcial — WhatsApp"
        descricao="Conta usada pelo bot para enviar a parcial. Se estiver aguardando pareamento, escaneie o QR com o WhatsApp do número do bot."
        contas={[
          {
            id: "parcial",
            nome: "Conta do bot de Parcial",
            status: qrQuery.data?.dataUrl ? "aguardando_qr" : anyBotOnline ? "conectado" : "desconectado",
            online: anyBotOnline,
            qrDataUrl: qrQuery.data?.dataUrl ?? null,
            grupos: gruposWa,
          },
        ]}
      />

      {confirmacao.dialogo}
    </div>
  );
}
