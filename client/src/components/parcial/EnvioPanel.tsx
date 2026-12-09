import { useEffect, useState } from "react";
import { Activity, Clock, Pause, Play, QrCode, Send, Wifi, WifiOff } from "lucide-react";
import { toast } from "sonner";

import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import FreshnessStamp from "@/components/FreshnessStamp";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import ConfiguracoesCard from "@/components/parcial/ConfiguracoesCard";
import DestinatariosCard from "@/components/parcial/DestinatariosCard";
import PreviewCard, { type PreviewItem } from "@/components/parcial/PreviewCard";
import { STATUS_META, fmtDataHora, fmtHora, fmtHoraMin, type Contato, type EnvioData, type StatusBot } from "@/components/parcial/types";

export default function EnvioPanel({
  envio,
  utils,
  onOpenQr,
  contatos,
  onManageContatos,
}: {
  envio: EnvioData;
  utils: ReturnType<typeof trpc.useUtils>;
  onOpenQr: () => void;
  contatos: Contato[];
  onManageContatos: () => void;
}) {
  const envioId = envio.id;

  // Enquanto o "Atualizar" roda: mostra "Atualizando..." até o bot REPUBLICAR (o geradoEm das
  // previews mudar) ou até um timeout de segurança (bot offline / sem dados novos). Comparamos o
  // VALOR do geradoEm (não o relógio) p/ não depender de sincronia entre a VM do bot e o navegador.
  const [aguardandoDesde, setAguardandoDesde] = useState<number | null>(null);
  const [geradoNoClique, setGeradoNoClique] = useState<string | null>(null);

  const previewsQuery = trpc.parcial.listPreviews.useQuery(
    { envioId },
    { refetchInterval: aguardandoDesde !== null ? 3000 : 15000 },
  );
  const previews = (previewsQuery.data ?? []) as PreviewItem[];
  // Frescor: hora em que o bot gerou o conjunto (imagens + médias/RCAs saem no mesmo ciclo).
  const geradoMaisRecente =
    previews
      .map((p) => p.geradoEm)
      .filter((v): v is string => Boolean(v))
      .sort()
      .pop() ?? null;

  // Conclui o "Atualizando" quando o geradoEm mudar (bot republicou) ou após 30s (fallback).
  useEffect(() => {
    if (aguardandoDesde === null) return;
    if (geradoMaisRecente !== geradoNoClique) {
      setAguardandoDesde(null);
      return;
    }
    const restante = Math.max(0, 30_000 - (Date.now() - aguardandoDesde));
    const t = setTimeout(() => setAguardandoDesde(null), restante);
    return () => clearTimeout(t);
  }, [aguardandoDesde, geradoMaisRecente, geradoNoClique]);

  const comando = trpc.parcial.comando.useMutation({
    onSuccess: (r) => {
      toast.success(r.msg);
      utils.parcial.listEnvios.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const toggleHabilitado = trpc.parcial.toggleHabilitado.useMutation({
    onSuccess: (r) => {
      toast.success(r.msg);
      utils.parcial.listEnvios.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  // Atualizar: pede ao bot p/ recalcular da base e republicar (sem enviar). Toast próprio abaixo.
  const atualizar = trpc.parcial.atualizarDados.useMutation({
    onError: (e) => {
      toast.error(e.message);
      setAguardandoDesde(null);
    },
  });
  // "Atualizando" dura da chamada até o bot republicar (ou o timeout do efeito acima).
  const atualizando = aguardandoDesde !== null || atualizar.isPending;

  function onAtualizar() {
    // 1) Refaz as leituras do portal na hora (estado/preview/vínculos).
    utils.parcial.listEnvios.invalidate();
    utils.parcial.listPreviews.invalidate({ envioId });
    utils.parcial.listVinculos.invalidate({ envioId });
    // 2) Marca o início do "Atualizando" (dura até o geradoEm mudar — bot republicou — ou timeout).
    setGeradoNoClique(geradoMaisRecente);
    setAguardandoDesde(Date.now());
    // 3) Pede ao bot o recálculo da BASE (SQL Server) — é o que destrava RCAs/médias defasados.
    atualizar.mutate({ envioId });
    if (envio.botConectado) {
      toast.success("Recalculando da base — RCAs, médias e imagens são atualizados em ~10s.");
    } else {
      toast.info("Portal atualizado. O bot está offline — o recálculo da base roda assim que ele voltar.");
    }
  }

  const status = (envio.status ?? "iniciando") as StatusBot;
  const statusMeta = STATUS_META[status] ?? STATUS_META.iniciando;

  return (
    <div className="space-y-6">
      {/* Barra: frescor + Atualizar + Habilitado */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <FreshnessStamp
          primary={fmtHoraMin(geradoMaisRecente)}
          primaryTitle="Hora em que o bot gerou os dados deste envio (imagens, médias e RCAs)"
          secondary={fmtHoraMin(envio.ultimoEnvio)}
          secondaryLabel="último envio"
          secondaryTitle="Último envio concluído ao WhatsApp"
          live={envio.botConectado}
        />
        <div className="flex items-center gap-3 ml-auto">
          <PanelHeaderActions onAtualizar={onAtualizar} atualizando={atualizando} />
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            Habilitado
            <Switch
              checked={envio.habilitado}
              onCheckedChange={(checked) => toggleHabilitado.mutate({ envioId, habilitado: checked })}
              disabled={toggleHabilitado.isPending}
            />
          </span>
        </div>
      </div>

      {/* KPIs "bate o olho" */}
      <KpiGrid cols={4}>
        <KpiCard
          title="Conexão"
          value={envio.botConectado ? "Online" : "Offline"}
          icon={envio.botConectado ? <Wifi /> : <WifiOff />}
          iconColor={envio.botConectado ? "text-emerald-600" : "text-red-600"}
          valueClassName="text-xl sm:text-2xl"
          tone={envio.botConectado ? "success" : "danger"}
          pulse={!envio.botConectado}
          sublabel={envio.botConectado ? "bot reportando" : "bot não está reportando"}
        />
        <KpiCard
          title="Situação"
          value={statusMeta.label}
          icon={<Activity />}
          valueClassName="text-xl sm:text-2xl"
          tone={statusMeta.tone}
          sublabel={envio.pausado ? "envios pausados" : "em operação"}
        />
        <KpiCard
          title="Último envio"
          value={fmtDataHora(envio.ultimoEnvio)}
          icon={<Clock />}
          iconColor="text-blue-600"
          valueClassName="text-base sm:text-lg font-semibold"
          valueTitle={fmtDataHora(envio.ultimoEnvio)}
        />
        <KpiCard
          title="Próximo envio"
          value={fmtDataHora(envio.proximoEnvio)}
          icon={<Clock />}
          iconColor="text-indigo-600"
          valueClassName="text-base sm:text-lg font-semibold"
          valueTitle={fmtDataHora(envio.proximoEnvio)}
          sublabel={
            (envio.horariosPadrao as number[] | null)?.length
              ? `às ${[...((envio.horariosPadrao as number[]) ?? [])].sort((a, b) => a - b).map(fmtHora).join(", ")}`
              : undefined
          }
        />
      </KpiGrid>

      {/* Operação */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Play size={18} /> Operação
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {envio.pausado ? (
              <Button onClick={() => comando.mutate({ envioId, cmd: "start" })} disabled={comando.isPending} className="bg-emerald-600 hover:bg-emerald-700">
                <Play size={16} className="mr-2" /> Iniciar
              </Button>
            ) : (
              <Button onClick={() => comando.mutate({ envioId, cmd: "pause" })} disabled={comando.isPending} variant="outline">
                <Pause size={16} className="mr-2" /> Pausar
              </Button>
            )}
            <Button onClick={() => comando.mutate({ envioId, cmd: "enviar" })} disabled={comando.isPending}>
              <Send size={16} className="mr-2" /> Enviar agora
            </Button>
            <Button variant="ghost" onClick={onOpenQr}>
              <QrCode size={16} className="mr-2" /> Conectar WhatsApp
            </Button>
          </div>
        </CardContent>
      </Card>

      <ConfiguracoesCard envio={envio} utils={utils} />

      <DestinatariosCard envio={envio} contatos={contatos} utils={utils} onManageContatos={onManageContatos} />

      <PreviewCard envio={envio} previews={previews} loading={previewsQuery.isLoading} />
    </div>
  );
}
