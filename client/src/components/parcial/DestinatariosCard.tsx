import { useEffect, useState } from "react";
import { ChevronDown, Contact, Filter, Pencil, Plus, Search, Send, Trash2, UsersRound } from "lucide-react";
import { toast } from "sonner";

import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import ToggleChip from "@/components/ToggleChip";
import { fmtNumero, resumoFiltro, type Contato, type EnvioData, type Vinculo } from "@/components/parcial/types";

export default function DestinatariosCard({
  envio,
  contatos,
  utils,
  onManageContatos,
}: {
  envio: EnvioData;
  contatos: Contato[];
  utils: ReturnType<typeof trpc.useUtils>;
  onManageContatos: () => void;
}) {
  const envioId = envio.id;
  const confirmacao = useConfirmacao();
  const vinculosQuery = trpc.parcial.listVinculos.useQuery({ envioId }, { refetchInterval: 10000 });
  const vinculos = (vinculosQuery.data ?? []) as Vinculo[];

  const [vincularOpen, setVincularOpen] = useState(false);
  const [editing, setEditing] = useState<Vinculo | null>(null);
  const [busca, setBusca] = useState("");
  const [expGrupos, setExpGrupos] = useState(false);
  const [expPessoais, setExpPessoais] = useState(false);

  const invalidate = () => utils.parcial.listVinculos.invalidate({ envioId });

  const toggle = trpc.parcial.toggleVinculo.useMutation({ onSuccess: () => invalidate(), onError: (e) => toast.error(e.message) });
  const remover = trpc.parcial.removerVinculo.useMutation({
    onSuccess: (r) => {
      toast.success(r.msg);
      invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const testar = trpc.parcial.testarVinculo.useMutation({
    onSuccess: (r) => toast.success(r.msg),
    onError: (e) => toast.error(e.message),
  });

  // Busca (aparece quando a lista cresce) + "Ver mais" por grupo a partir de LIMITE_VISIVEL.
  const LIMITE_VISIVEL = 5;
  const q = busca.trim().toLowerCase();
  const casa = (v: Vinculo) =>
    !q ||
    v.nome.toLowerCase().includes(q) ||
    v.identificador.toLowerCase().includes(q) ||
    resumoFiltro(v).toLowerCase().includes(q);
  const grupos = vinculos.filter((v) => v.tipo === "grupo" && casa(v));
  const pessoais = vinculos.filter((v) => v.tipo === "contato" && casa(v));
  const mostrarBusca = vinculos.length > 8;

  function abrirNovo() {
    setEditing(null);
    setVincularOpen(true);
  }
  function abrirEdicao(v: Vinculo) {
    setEditing(v);
    setVincularOpen(true);
  }
  function confirmarRemover(v: Vinculo) {
    confirmacao.confirmar({
      title: "Desvincular destinatário",
      description: (
        <>
          Remover <b>{v.nome}</b> deste envio? O contato continua no cadastro e pode ser vinculado de novo depois.
        </>
      ),
      confirmLabel: "Desvincular",
      destructive: true,
      onConfirm: () => remover.mutateAsync({ id: v.id }),
    });
  }

  const renderRow = (v: Vinculo) => {
    const inativo = !v.contatoAtivo;
    return (
      <div key={v.id} className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 flex-wrap sm:flex-nowrap">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span
            className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full ${
              v.tipo === "grupo"
                ? "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400"
                : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
            }`}
          >
            {v.tipo === "grupo" ? <UsersRound size={16} /> : <Contact size={16} />}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-foreground truncate">{v.nome}</span>
              {inativo && (
                <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-300">
                  contato inativo
                </Badge>
              )}
            </div>
            <span className="text-[11px] text-muted-foreground break-all">
              {v.tipo === "grupo" ? v.identificador : fmtNumero(v.identificador)}
            </span>
          </div>
        </div>

        <Badge variant="secondary" className="gap-1 text-[11px] font-normal max-w-[260px] truncate" title={resumoFiltro(v)}>
          <Filter size={11} className="flex-shrink-0" />
          <span className="truncate">{resumoFiltro(v)}</span>
        </Badge>

        <div className="flex items-center gap-1 flex-shrink-0">
          <Switch
            checked={v.habilitado}
            onCheckedChange={(checked) => toggle.mutate({ id: v.id, habilitado: checked })}
            disabled={toggle.isPending}
            title={v.habilitado ? "Pausar este destino" : "Ativar este destino"}
          />
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-blue-600 hover:text-blue-700"
            onClick={() => testar.mutate({ id: v.id })}
            disabled={testar.isPending || !v.habilitado || inativo}
            title={!v.habilitado || inativo ? "Ative o destino para enviar" : "Enviar agora só para este destinatário"}
          >
            <Send size={14} />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => abrirEdicao(v)} title="Editar filtro">
            <Pencil size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-rose-600 hover:text-rose-700"
            title="Desvincular"
            onClick={() => confirmarRemover(v)}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      </div>
    );
  };

  const renderGrupo = (titulo: string, lista: Vinculo[], exp: boolean, setExp: (v: boolean) => void) => {
    if (lista.length === 0) return null;
    const limitar = !q && !exp && lista.length > LIMITE_VISIVEL;
    const mostradas = limitar ? lista.slice(0, LIMITE_VISIVEL) : lista;
    return (
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {titulo} ({lista.length})
        </p>
        {mostradas.map(renderRow)}
        {!q && lista.length > LIMITE_VISIVEL && (
          <button
            type="button"
            onClick={() => setExp(!exp)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
          >
            {exp ? "Ver menos" : `Ver mais (${lista.length - LIMITE_VISIVEL})`}
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", exp && "rotate-180")} />
          </button>
        )}
      </div>
    );
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="flex items-center gap-2 text-base">
            <UsersRound size={18} /> Destinatários
          </CardTitle>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onManageContatos} className="gap-1.5 text-xs">
              <Contact size={14} /> Cadastro
            </Button>
            <Button size="sm" onClick={abrirNovo} className="gap-1.5">
              <Plus size={15} /> Vincular destinatário
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {vinculosQuery.isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : vinculos.length === 0 ? (
          <div className="text-center py-8 text-sm text-muted-foreground">
            Nenhum destinatário vinculado a {envio.nome}.{" "}
            <button onClick={abrirNovo} className="text-primary underline underline-offset-2">
              Vincular um grupo ou contato
            </button>
            .
          </div>
        ) : (
          <>
            {mostrarBusca && (
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar destinatário, número ou área…"
                  className="h-9 pl-8 text-sm"
                />
              </div>
            )}
            {grupos.length === 0 && pessoais.length === 0 ? (
              <div className="text-center py-6 text-sm text-muted-foreground">
                Nenhum destinatário encontrado para “{busca}”.
              </div>
            ) : (
              <>
                {renderGrupo("Grupos", grupos, expGrupos, setExpGrupos)}
                {renderGrupo("Contatos particulares", pessoais, expPessoais, setExpPessoais)}
              </>
            )}
          </>
        )}
      </CardContent>

      <VincularDialog
        open={vincularOpen}
        onOpenChange={setVincularOpen}
        envio={envio}
        contatos={contatos}
        vinculos={vinculos}
        editing={editing}
        utils={utils}
        onManageContatos={onManageContatos}
      />
      {confirmacao.dialogo}
    </Card>
  );
}

function VincularDialog({
  open,
  onOpenChange,
  envio,
  contatos,
  vinculos,
  editing,
  utils,
  onManageContatos,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  envio: EnvioData;
  contatos: Contato[];
  vinculos: Vinculo[];
  editing: Vinculo | null;
  utils: ReturnType<typeof trpc.useUtils>;
  onManageContatos: () => void;
}) {
  // Áreas ofertadas = gerências VISÍVEIS (allowlist); legado null = todas das médias.
  const visiveisSet =
    (envio.gerentesVisiveis as string[] | null) != null ? new Set(envio.gerentesVisiveis as string[]) : null;
  const gerentesBase = Object.keys((envio.medias as Record<string, number>) ?? {}).filter((g) =>
    visiveisSet ? visiveisSet.has(g) : true,
  );

  const [contatoId, setContatoId] = useState<number | null>(null);
  const [filtroTipo, setFiltroTipo] = useState<"todos" | "gerencia">("todos");
  const [areas, setAreas] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setContatoId(editing.contatoId);
      setFiltroTipo(editing.filtroTipo === "todos" ? "todos" : "gerencia");
      setAreas(editing.filtroValores ?? []);
    } else {
      setContatoId(null);
      setFiltroTipo("todos");
      setAreas([]);
    }
  }, [open, editing]);

  const salvar = trpc.parcial.salvarVinculo.useMutation({
    onSuccess: (r) => {
      toast.success(r.msg);
      utils.parcial.listVinculos.invalidate({ envioId: envio.id });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });

  const contatoSel = contatos.find((c) => c.id === contatoId) ?? null;
  const idsVinculados = new Set(vinculos.map((v) => v.contatoId));
  const opcoes = editing ? contatos : contatos.filter((c) => c.ativo && !idsVinculados.has(c.id));

  // Áreas com as SELECIONADAS no topo (padrão do projeto).
  const gerentes = [...gerentesBase].sort((a, b) => {
    const sa = areas.includes(a);
    const sb = areas.includes(b);
    if (sa !== sb) return sa ? -1 : 1;
    return a.localeCompare(b, "pt-BR");
  });

  function toggleArea(g: string) {
    setAreas((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  }

  const podeSalvar = contatoId != null && (filtroTipo === "todos" || areas.length > 0) && !salvar.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Editar destinatário" : "Vincular destinatário"}</DialogTitle>
          <DialogDescription>
            Defina quem recebe a parcial de <b>{envio.nome}</b> e qual recorte.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <div className="space-y-1.5">
            <Label className="text-xs">Contato ou grupo</Label>
            {editing ? (
              <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
                {editing.tipo === "grupo" ? <UsersRound size={15} /> : <Contact size={15} />}
                <span className="font-medium">{editing.nome}</span>
                <span className="text-muted-foreground text-xs break-all">
                  {editing.tipo === "grupo" ? editing.identificador : fmtNumero(editing.identificador)}
                </span>
              </div>
            ) : opcoes.length === 0 ? (
              <div className="rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
                Nenhum contato disponível.{" "}
                <button
                  onClick={() => {
                    onOpenChange(false);
                    onManageContatos();
                  }}
                  className="text-primary underline underline-offset-2"
                >
                  Cadastre um contato ou grupo
                </button>{" "}
                primeiro.
              </div>
            ) : (
              <Select value={contatoId != null ? String(contatoId) : undefined} onValueChange={(v) => setContatoId(Number(v))}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Selecione um contato ou grupo" />
                </SelectTrigger>
                <SelectContent className="max-w-[min(28rem,calc(100vw-2rem))]">
                  {opcoes.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      <span className="flex items-center gap-2 min-w-0">
                        {c.tipo === "grupo" ? (
                          <UsersRound size={14} className="flex-shrink-0 text-blue-600" />
                        ) : (
                          <Contact size={14} className="flex-shrink-0 text-emerald-600" />
                        )}
                        <span className="truncate font-medium">{c.nome}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {c.tipo === "grupo" ? c.identificador : fmtNumero(c.identificador)}
                        </span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="space-y-2">
            <Label className="text-xs">Conteúdo enviado</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFiltroTipo("todos")}
                className={`rounded-lg border px-3 py-2.5 text-left text-sm transition-colors ${
                  filtroTipo === "todos" ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:bg-muted/50"
                }`}
              >
                <div className="font-medium">Painel completo</div>
                <div className="text-[11px] text-muted-foreground">Todas as áreas (igual ao grupo)</div>
              </button>
              <button
                type="button"
                onClick={() => setFiltroTipo("gerencia")}
                className={`rounded-lg border px-3 py-2.5 text-left text-sm transition-colors ${
                  filtroTipo === "gerencia" ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:bg-muted/50"
                }`}
              >
                <div className="font-medium">Por área</div>
                <div className="text-[11px] text-muted-foreground">Recorte das gerências escolhidas</div>
              </button>
            </div>
          </div>

          {filtroTipo === "gerencia" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Áreas (gerências)</Label>
              {gerentes.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  Ainda não há gerências conhecidas para {envio.nome}. Elas aparecem após o primeiro envio do bot.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {gerentes.map((g) => (
                    <ToggleChip key={g} active={areas.includes(g)} onClick={() => toggleArea(g)}>
                      {g}
                    </ToggleChip>
                  ))}
                </div>
              )}
              {areas.length > 1 && (
                <p className="text-[11px] text-muted-foreground">As {areas.length} áreas vão num único print, empilhadas.</p>
              )}
            </div>
          )}

          {contatoSel?.tipo === "grupo" && filtroTipo === "gerencia" && (
            <p className="text-[11px] text-amber-600">
              Atenção: grupos normalmente recebem o painel completo. Recorte por área costuma ser para contatos particulares.
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            disabled={!podeSalvar}
            onClick={() =>
              salvar.mutate({
                contatoId: contatoId!,
                envioId: envio.id,
                filtroTipo,
                filtroValores: filtroTipo === "todos" ? [] : areas,
              })
            }
          >
            <Send size={15} className="mr-1.5" />
            {salvar.isPending ? "Salvando..." : editing ? "Salvar" : "Vincular"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
