import { useState } from "react";
import { Contact, Pencil, Trash2, UserPlus, UsersRound } from "lucide-react";
import { toast } from "sonner";

import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { fmtNumero, type Contato } from "@/components/parcial/types";

export default function ContatosManagerDialog({
  open,
  onOpenChange,
  contatos,
  gruposWa,
  utils,
  loading,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  contatos: Contato[];
  gruposWa: string[];
  utils: ReturnType<typeof trpc.useUtils>;
  loading: boolean;
}) {
  const confirmacao = useConfirmacao();
  const [tipo, setTipo] = useState<"contato" | "grupo">("contato");
  const [identificador, setIdentificador] = useState("");
  const [nome, setNome] = useState("");
  const [editId, setEditId] = useState<number | null>(null);
  const [editNome, setEditNome] = useState("");
  const [editIdent, setEditIdent] = useState("");

  const invalidate = () => utils.parcial.listContatos.invalidate();

  const criar = trpc.parcial.criarContato.useMutation({
    onSuccess: (r) => {
      toast.success(r.msg);
      setIdentificador("");
      setNome("");
      invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const atualizar = trpc.parcial.atualizarContato.useMutation({ onSuccess: () => invalidate(), onError: (e) => toast.error(e.message) });
  const remover = trpc.parcial.removerContato.useMutation({
    onSuccess: (r) => {
      toast.success(r.msg);
      invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const jaCadastrados = new Set(contatos.filter((c) => c.tipo === "grupo").map((c) => c.identificador));
  const gruposDisponiveis = gruposWa.filter((g) => !jaCadastrados.has(g));
  const podeAdicionar = identificador.trim().length > 0 && nome.trim().length > 0 && !criar.isPending;

  function adicionar() {
    criar.mutate({ tipo, identificador: identificador.trim(), nome: nome.trim() });
  }
  function abrirEdicao(c: Contato) {
    setEditId(c.id);
    setEditNome(c.nome);
    setEditIdent(c.identificador);
  }
  function salvarEdicao(c: Contato) {
    if (c.tipo === "grupo") {
      const g = editIdent.trim();
      if (!g) return;
      atualizar.mutate({ id: c.id, nome: g, identificador: g });
      setEditId(null);
      return;
    }
    const novoNome = editNome.trim();
    const ident = editIdent.trim().replace(/\D/g, "");
    if (!novoNome || !ident) return;
    if (ident.length < 12) {
      toast.error("Número inválido. Use DDI (55) + DDD + número. Ex.: 5547999998888.");
      return;
    }
    atualizar.mutate({ id: c.id, nome: novoNome, identificador: ident });
    setEditId(null);
  }
  function confirmarRemover(c: Contato) {
    confirmacao.confirmar({
      title: "Remover contato",
      description: (
        <>
          Remover <b>{c.nome}</b> do cadastro? Ele será desvinculado de todos os envios. Esta ação não pode ser desfeita.
        </>
      ),
      confirmLabel: "Remover",
      destructive: true,
      onConfirm: () => remover.mutateAsync({ id: c.id }),
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Contact size={18} /> Contatos &amp; grupos
          </DialogTitle>
          <DialogDescription>Cadastro central reutilizável. Depois é só vincular cada contato/grupo a um envio.</DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-border p-3 sm:p-4 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setTipo("contato");
                setIdentificador("");
              }}
              className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${tipo === "contato" ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:bg-muted/50"}`}
            >
              <Contact size={15} className="inline mr-1.5" /> Contato
            </button>
            <button
              type="button"
              onClick={() => {
                setTipo("grupo");
                setIdentificador("");
              }}
              className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${tipo === "grupo" ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:bg-muted/50"}`}
            >
              <UsersRound size={15} className="inline mr-1.5" /> Grupo
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Nome (rótulo)</Label>
              <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder={tipo === "grupo" ? "Ex.: Diretoria Comercial" : "Ex.: Daniel — RS"} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tipo === "grupo" ? "Grupo do WhatsApp" : "Número (com DDI e DDD)"}</Label>
              {tipo === "grupo" ? (
                gruposDisponiveis.length > 0 ? (
                  <Select value={identificador || undefined} onValueChange={setIdentificador}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Selecione um grupo" />
                    </SelectTrigger>
                    <SelectContent className="max-w-[min(36rem,calc(100vw-2rem))]">
                      {gruposDisponiveis.map((g) => (
                        <SelectItem key={g} value={g}>
                          <span className="truncate">{g}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input value={identificador} onChange={(e) => setIdentificador(e.target.value)} placeholder="Nome exato do grupo" />
                )
              ) : (
                <Input value={identificador} onChange={(e) => setIdentificador(e.target.value)} placeholder="5547999998888" inputMode="numeric" />
              )}
              <p className="text-[11px] text-muted-foreground">
                {tipo === "grupo"
                  ? gruposDisponiveis.length > 0
                    ? "Lista vinda do WhatsApp do bot."
                    : "Bot offline ou sem grupos — digite o nome exato."
                  : "Só dígitos: DDI (55) + DDD + número. Ex.: 5547999998888."}
              </p>
            </div>
          </div>

          <div className="flex justify-end">
            <Button onClick={adicionar} disabled={!podeAdicionar} className="gap-1.5">
              <UserPlus size={15} /> Adicionar
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Cadastrados ({contatos.length})</p>
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : contatos.length === 0 ? (
            <div className="text-center py-6 text-sm text-muted-foreground">Nenhum contato cadastrado ainda.</div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {contatos.map((c) => (
                <div key={c.id} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 flex-wrap sm:flex-nowrap">
                  <span
                    className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${
                      c.tipo === "grupo"
                        ? "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400"
                        : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                    }`}
                  >
                    {c.tipo === "grupo" ? <UsersRound size={15} /> : <Contact size={15} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    {editId === c.id ? (
                      <div className="flex flex-col gap-1.5">
                        {c.tipo === "grupo" ? (
                          <Input
                            value={editIdent}
                            onChange={(e) => setEditIdent(e.target.value)}
                            className="h-8"
                            placeholder="Nome do grupo"
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === "Enter") salvarEdicao(c);
                              if (e.key === "Escape") setEditId(null);
                            }}
                          />
                        ) : (
                          <div className="flex flex-col gap-1.5 sm:flex-row">
                            <Input
                              value={editNome}
                              onChange={(e) => setEditNome(e.target.value)}
                              className="h-8"
                              placeholder="Nome (rótulo)"
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === "Enter") salvarEdicao(c);
                                if (e.key === "Escape") setEditId(null);
                              }}
                            />
                            <Input
                              value={editIdent}
                              onChange={(e) => setEditIdent(e.target.value)}
                              className="h-8"
                              placeholder="Número (5547999998888)"
                              inputMode="numeric"
                              onKeyDown={(e) => {
                                if (e.key === "Enter") salvarEdicao(c);
                                if (e.key === "Escape") setEditId(null);
                              }}
                            />
                          </div>
                        )}
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            className="h-8"
                            disabled={atualizar.isPending || !editIdent.trim() || (c.tipo === "contato" && !editNome.trim())}
                            onClick={() => salvarEdicao(c)}
                          >
                            Salvar
                          </Button>
                          <Button size="sm" variant="ghost" className="h-8" onClick={() => setEditId(null)}>
                            Cancelar
                          </Button>
                          {c.tipo === "contato" && <span className="text-[11px] text-muted-foreground">Só dígitos: DDI+DDD+número</span>}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="text-sm font-medium text-foreground truncate">{c.nome}</div>
                        <div className="text-[11px] text-muted-foreground break-all">
                          {c.tipo === "grupo" ? c.identificador : fmtNumero(c.identificador)}
                        </div>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <span className="text-[11px] text-muted-foreground hidden sm:inline">Ativo</span>
                    <Switch checked={c.ativo} onCheckedChange={(checked) => atualizar.mutate({ id: c.id, ativo: checked })} disabled={atualizar.isPending} />
                    <Button variant="ghost" size="icon" className="h-8 w-8" title="Editar nome e número" onClick={() => abrirEdicao(c)}>
                      <Pencil size={14} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-rose-600 hover:text-rose-700"
                      onClick={() => confirmarRemover(c)}
                      title="Remover contato"
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
      {confirmacao.dialogo}
    </Dialog>
  );
}
