import { useState } from "react";
import { Plus, Users, User } from "lucide-react";
import { toast } from "sonner";

import { trpc } from "@/lib/trpc";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import SelectableCheckList from "@/components/SelectableCheckList";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * ContatoPicker — busca e multi-seleção da BASE DE CONTATOS WhatsApp compartilhada do portal
 * (router `contatos`, sobre monarq_destino). Localiza os contatos/grupos já salvos e permite
 * adicionar um novo inline. Reutilizável por qualquer painel que dispare WhatsApp (Monitor,
 * alerta do Pedidos por Layout, etc.) — a base é única, então a busca fica sincronizada.
 *
 * A lista usa o padrão do projeto (`SelectableCheckList`): selecionados no topo.
 */
export interface ContatoPickerProps {
  /** IDs (monarq_destino.id) selecionados. */
  selectedIds: number[];
  onChange: (ids: number[]) => void;
  /** Altura máxima da lista. */
  maxListHeight?: string;
}

export default function ContatoPicker({ selectedIds, onChange, maxListHeight = "max-h-48" }: ContatoPickerProps) {
  const utils = trpc.useUtils();
  const listaQuery = trpc.contatos.listar.useQuery();
  const criar = trpc.contatos.criar.useMutation();

  const [busca, setBusca] = useState("");
  const [adicionando, setAdicionando] = useState(false);
  const [novoTipo, setNovoTipo] = useState<"contato" | "grupo">("contato");
  const [novoNome, setNovoNome] = useState("");
  const [novoIdent, setNovoIdent] = useState("");

  const selecionados = new Set(selectedIds);
  const contatos = listaQuery.data ?? [];
  type Contato = (typeof contatos)[number];

  function toggle(id: number) {
    if (selecionados.has(id)) onChange(selectedIds.filter((x) => x !== id));
    else onChange([...selectedIds, id]);
  }

  async function adicionar() {
    if (!novoNome.trim() || !novoIdent.trim()) {
      toast.error("Informe o nome e o número/grupo.");
      return;
    }
    try {
      const { id } = await criar.mutateAsync({ tipo: novoTipo, nome: novoNome, identificador: novoIdent });
      await utils.contatos.listar.invalidate();
      if (id && !selecionados.has(id)) onChange([...selectedIds, id]);
      setNovoNome("");
      setNovoIdent("");
      setAdicionando(false);
      toast.success("Contato adicionado.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao adicionar.");
    }
  }

  return (
    <SelectableCheckList<Contato>
      items={contatos}
      getKey={(c) => c.id}
      isSelected={(c) => selecionados.has(c.id)}
      onToggle={(c) => toggle(c.id)}
      loading={listaQuery.isLoading}
      maxListHeight={maxListHeight}
      emptyLabel={
        contatos.length === 0 ? "Nenhum contato salvo. Clique em “Novo”." : `Nada encontrado para “${busca}”.`
      }
      search={{
        query: busca,
        onChange: setBusca,
        matches: (c, q) => c.nome.toLowerCase().includes(q) || c.identificador.toLowerCase().includes(q),
        placeholder: "Buscar contato salvo…",
        right: (
          <Button type="button" variant="outline" size="sm" className="h-7 shrink-0" onClick={() => setAdicionando((v) => !v)}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Novo
          </Button>
        ),
      }}
      belowSearch={
        adicionando ? (
          <div className="space-y-2 border-b bg-muted/30 px-3 py-2.5">
            <div className="grid grid-cols-[6.5rem_1fr] gap-2">
              <Select value={novoTipo} onValueChange={(v) => setNovoTipo(v as "contato" | "grupo")}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="contato">Contato</SelectItem>
                  <SelectItem value="grupo">Grupo</SelectItem>
                </SelectContent>
              </Select>
              <Input
                value={novoNome}
                onChange={(e) => setNovoNome(e.target.value)}
                placeholder="Apelido (ex.: TI Plantão)"
                className="h-8 text-xs"
              />
            </div>
            <Input
              value={novoIdent}
              onChange={(e) => setNovoIdent(e.target.value)}
              placeholder={novoTipo === "grupo" ? "Nome do grupo ou id …@g.us" : "Número E.164 (ex.: 5548999999999)"}
              className="h-8 text-xs"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" className="h-7" onClick={() => setAdicionando(false)}>
                Cancelar
              </Button>
              <Button type="button" size="sm" className="h-7" onClick={adicionar} disabled={criar.isPending}>
                Adicionar
              </Button>
            </div>
          </div>
        ) : null
      }
      renderItem={(c) => (
        <>
          {c.tipo === "grupo" ? (
            <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-foreground">{c.nome}</p>
            <p className="truncate text-[11px] text-muted-foreground">{c.identificador}</p>
          </div>
        </>
      )}
    />
  );
}
