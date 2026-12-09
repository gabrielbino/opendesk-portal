import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Bell, BellRing, MessageSquare, Monitor as MonitorIcon, Pencil, Plus, Trash2 } from "lucide-react";
import { AgendaConfig } from "@/components/AgendaConfig";
import ContatoPicker from "@/components/ContatoPicker";
import { FormCampo, FormSecao, FormSecoes } from "@/components/FormSecao";
import SelectableCheckList from "@/components/SelectableCheckList";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogCorpo, DialogDescription, DialogRodape, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { descreverAgenda } from "@shared/agenda";
import { ROTULO_STATUS } from "@shared/pedidosCortados";
import {
  NOME_MAX,
  TIPOS_CORTE,
  problemaNoMonitor,
  type ConfigMonitor,
  type TipoCorte,
} from "@shared/pedidosCortadosMonitor";

type Rascunho = ConfigMonitor & { id?: number };

const NOVO: Rascunho = {
  nome: "",
  politicaIds: [],
  tipos: [...TIPOS_CORTE],
  diasSemana: [1, 2, 3, 4, 5],
  horaInicio: 8,
  horaFim: 18,
  destinatarioIds: [],
  destinoIds: [],
};

const alternar = <T,>(lista: T[], v: T) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);

const rotuloTipos = (tipos: TipoCorte[]) =>
  tipos.length === TIPOS_CORTE.length ? "total e parcial" : tipos.map((t) => ROTULO_STATUS[t].toLowerCase()).join(", ");

/**
 * Monitoramento por política dos Pedidos Cortados: lista dos monitoramentos → editor de um. As duas
 * vistas moram na MESMA modal (o editor tem "Voltar"), como os Modelos de E-mail. Quem chega aqui
 * tem Editar no painel; o servidor confere de novo em cada endpoint.
 */
export default function MonitoramentoModal({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);

  const fechar = (v: boolean) => {
    onOpenChange(v);
    if (!v) setRascunho(null);
  };

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-2xl">
        {rascunho ? (
          <Editor inicial={rascunho} onVoltar={() => setRascunho(null)} />
        ) : (
          <Lista onNovo={() => setRascunho(NOVO)} onEditar={setRascunho} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Cabecalho({ titulo, descricao, onVoltar }: { titulo: string; descricao: string; onVoltar?: () => void }) {
  return (
    <div className="flex shrink-0 items-start gap-2 border-b px-4 py-3 pr-12 sm:px-6 sm:pr-14">
      {onVoltar && (
        <Button type="button" variant="ghost" size="icon" className="-ml-2 h-8 w-8 shrink-0" onClick={onVoltar} aria-label="Voltar à lista">
          <ArrowLeft className="h-4 w-4" />
        </Button>
      )}
      <div className="min-w-0">
        <DialogTitle className="flex items-center gap-2 text-base font-semibold">
          <BellRing className="h-4 w-4 text-rose-600" />
          {titulo}
        </DialogTitle>
        <DialogDescription className="mt-0.5 text-xs">{descricao}</DialogDescription>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────── Lista ─────────────────────────────────────── */

function Lista({ onNovo, onEditar }: { onNovo: () => void; onEditar: (r: Rascunho) => void }) {
  const utils = trpc.useUtils();
  const confirmacao = useConfirmacao();
  const consulta = trpc.pedidosCortados.monitores.useQuery();
  const definirAtivo = trpc.pedidosCortados.definirAtivo.useMutation({
    onSuccess: (r, v) => {
      utils.pedidosCortados.monitores.invalidate();
      if (v.ativo) toast.success(r.linhaDeBaseFeita ? "Ligado. Avisa os cortes a partir de agora." : "Ligado. A partir da próxima verificação, avisa os cortes novos.");
    },
    onError: (e) => toast.error(e.message),
  });
  const excluir = trpc.pedidosCortados.excluirMonitor.useMutation({
    onSuccess: () => utils.pedidosCortados.monitores.invalidate(),
    onError: (e) => toast.error(e.message),
  });
  const monitores = consulta.data ?? [];
  /* A regra guarda ids; o que se lê é o código. Sem a lista (API fora), mostra o id. */
  const politicasQuery = trpc.pedidosCortados.politicas.useQuery(undefined, { staleTime: 30 * 60_000 });
  const codigos = useMemo(() => new Map((politicasQuery.data ?? []).map((p) => [p.id, p.codigo])), [politicasQuery.data]);
  const rotulos = (ids: number[]) => ids.map((id) => codigos.get(id) ?? `id ${id}`).join(", ");

  return (
    <>
      <Cabecalho titulo="Monitoramento de cortes" descricao="Avisa em tela e no WhatsApp quando um pedido das políticas escolhidas é cortado." />
      <DialogCorpo>
        {consulta.isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-16 w-full" />)}
          </div>
        ) : consulta.error ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{consulta.error.message}</p>
        ) : monitores.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Bell className="h-8 w-8 text-slate-400" />
            <p className="text-sm font-medium">Nenhum monitoramento ainda</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Escolha as políticas, o tipo de corte, o horário e quem deve ser avisado.
            </p>
          </div>
        ) : (
          <ul className="divide-y">
            {monitores.map((m) => (
              <li key={m.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className={cn("flex items-center gap-2 truncate text-sm font-medium", !m.ativo && "text-muted-foreground")}>
                    <span className="truncate">{m.nome}</span>
                    {!m.ativo && <span className="shrink-0 rounded bg-muted px-1.5 text-[10px] font-semibold uppercase">desligado</span>}
                    {m.avisosHoje > 0 && (
                      <span className="shrink-0 rounded-full bg-rose-100 px-2 text-[11px] font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                        {contar(m.avisosHoje, "aviso", "avisos")} hoje
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-muted-foreground" title={rotulos(m.politicaIds)}>
                    {contar(m.politicaIds.length, "política", "políticas")}: {rotulos(m.politicaIds)} · corte {rotuloTipos(m.tipos)}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {descreverAgenda(m)} · {contar(m.destinatarioIds.length, "pessoa", "pessoas")} em tela ·{" "}
                    {contar(m.destinoIds.length, "contato", "contatos")} no WhatsApp
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Switch
                    checked={m.ativo}
                    disabled={definirAtivo.isPending}
                    onCheckedChange={(ativo) => definirAtivo.mutate({ id: m.id, ativo })}
                    aria-label={m.ativo ? "Desligar" : "Ligar"}
                    className="mr-2"
                  />
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Editar"
                    onClick={() =>
                      onEditar({
                        id: m.id, nome: m.nome, politicaIds: m.politicaIds, tipos: m.tipos, diasSemana: m.diasSemana, horaInicio: m.horaInicio,
                        horaFim: m.horaFim, destinatarioIds: m.destinatarioIds, destinoIds: m.destinoIds,
                      })
                    }
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-rose-600"
                    aria-label="Excluir"
                    onClick={() =>
                      confirmacao.confirmar({
                        title: `Excluir "${m.nome}"?`,
                        description: "O monitoramento para de avisar e o registro dos avisos dele é apagado. Não dá para desfazer.",
                        confirmLabel: "Excluir",
                        destructive: true,
                        onConfirm: () => excluir.mutateAsync({ id: m.id }),
                      })
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </DialogCorpo>
      <DialogRodape className="flex justify-end">
        <Button type="button" size="sm" className="gap-1.5" onClick={onNovo}>
          <Plus className="h-4 w-4" /> Novo monitoramento
        </Button>
      </DialogRodape>
      {confirmacao.dialogo}
    </>
  );
}

/* ─────────────────────────────────────── Editor ─────────────────────────────────────── */

function Editor({ inicial, onVoltar }: { inicial: Rascunho; onVoltar: () => void }) {
  const utils = trpc.useUtils();
  const [r, setR] = useState<Rascunho>(inicial);
  const [buscaPolitica, setBuscaPolitica] = useState("");
  const [buscaUsuario, setBuscaUsuario] = useState("");

  const politicasQuery = trpc.pedidosCortados.politicas.useQuery(undefined, { staleTime: 30 * 60_000 });
  const usuariosQuery = trpc.users.list.useQuery();
  const salvar = trpc.pedidosCortados.salvarMonitor.useMutation({
    onSuccess: (res) => {
      utils.pedidosCortados.monitores.invalidate();
      toast.success(
        res.linhaDeBaseFeita
          ? "Monitoramento salvo. Os cortes de hoje que já existiam não serão avisados; os novos, sim."
          : "Monitoramento salvo. Começa a avisar na próxima verificação.",
      );
      onVoltar();
    },
    onError: (e) => toast.error(e.message),
  });
  const testarWa = trpc.pedidosCortados.testarWhatsApp.useMutation();

  /* Política já escolhida que sumiu do cadastro continua na lista, para poder ser desmarcada. */
  const politicas = useMemo(() => {
    const lista = politicasQuery.data ?? [];
    const conhecidas = new Set(lista.map((p) => p.id));
    const orfas = r.politicaIds.filter((id) => !conhecidas.has(id)).map((id) => ({ id, codigo: `id ${id}`, descricao: null }));
    return [...orfas, ...lista];
  }, [politicasQuery.data, r.politicaIds]);
  const marcadas = useMemo(() => new Set(r.politicaIds), [r.politicaIds]);

  const usuarios = usuariosQuery.data ?? [];
  const problema = problemaNoMonitor(r);

  async function testar() {
    window.dispatchEvent(
      new CustomEvent("pedidos-cortados-alert-test", {
        detail: { mensagem: `[TESTE] ${r.nome.trim() || "Monitoramento"} — é assim que o corte aparece na tela de quem for escolhido.` },
      }),
    );
    if (r.destinoIds.length === 0) return;
    try {
      const { enviados } = await testarWa.mutateAsync({ nome: r.nome, destinoIds: r.destinoIds });
      toast.success(`Teste de WhatsApp enviado para ${contar(enviados, "contato", "contatos")}.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao enviar o teste no WhatsApp.");
    }
  }

  return (
    <>
      <Cabecalho
        titulo={r.id ? "Editar monitoramento" : "Novo monitoramento"}
        descricao="Avisa uma vez cada pedido cortado, a partir de quando o monitoramento é salvo."
        onVoltar={onVoltar}
      />
      <DialogCorpo>
        <FormSecoes>
          <FormSecao titulo="Identificação">
            <FormCampo label="Nome" htmlFor="monitor-nome" dica="Aparece no aviso: diga de quem ou de quê é (ex.: Redes SC).">
              <Input
                id="monitor-nome"
                value={r.nome}
                maxLength={NOME_MAX}
                onChange={(e) => setR({ ...r, nome: e.target.value })}
                placeholder="Ex.: Redes SC"
              />
            </FormCampo>
          </FormSecao>

          <FormSecao titulo="O que monitorar" descricao="Pedidos destas políticas que tiverem o corte marcado. Pedido com mais de uma política entra se qualquer uma estiver aqui.">
            <FormCampo label={`Políticas (${contar(r.politicaIds.length, "selecionada", "selecionadas")})`}>
              {politicasQuery.error ? (
                <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  A lista de políticas não carregou: {politicasQuery.error.message}
                </p>
              ) : (
                <SelectableCheckList
                  items={politicas}
                  getKey={(p) => p.id}
                  isSelected={(p) => marcadas.has(p.id)}
                  onToggle={(p) => setR({ ...r, politicaIds: alternar(r.politicaIds, p.id) })}
                  loading={politicasQuery.isLoading}
                  loadingLabel="Carregando políticas…"
                  emptyLabel="Nenhuma política encontrada."
                  search={{
                    query: buscaPolitica,
                    onChange: setBuscaPolitica,
                    matches: (p, q) =>
                      String(p.id).includes(q) || p.codigo.toLowerCase().includes(q) || (p.descricao ?? "").toLowerCase().includes(q),
                    placeholder: "Buscar por id, código ou nome…",
                  }}
                  renderItem={(p) => (
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium tabular-nums">
                        {p.codigo}
                        <span className="ml-1.5 font-normal text-muted-foreground">id {p.id}</span>
                      </p>
                      {p.descricao && <p className="truncate text-[11px] text-muted-foreground">{p.descricao}</p>}
                    </div>
                  )}
                />
              )}
            </FormCampo>
            <FormCampo label="Tipo de corte">
              <div className="flex flex-wrap gap-2">
                {TIPOS_CORTE.map((t) => {
                  const ativo = r.tipos.includes(t);
                  return (
                    <Button
                      key={t}
                      type="button"
                      size="sm"
                      variant={ativo ? "default" : "outline"}
                      aria-pressed={ativo}
                      onClick={() => setR({ ...r, tipos: alternar(r.tipos, t) })}
                    >
                      {ROTULO_STATUS[t]}
                    </Button>
                  );
                })}
              </div>
            </FormCampo>
          </FormSecao>

          <FormSecao titulo="Quando" descricao="Fora da janela o portal não olha. Ao abrir a janela, avisa o que foi cortado no dia e ainda não tinha sido avisado.">
            <AgendaConfig
              value={r}
              onChange={(a) => setR({ ...r, ...a })}
              diasLabel="Dias"
              horarioLabel="Horário (Brasília)"
            />
          </FormSecao>

          <FormSecao titulo="Quem é avisado" descricao="Um canal basta. A verificação roda no servidor a cada 5 minutos, mesmo sem ninguém com o painel aberto.">
            <FormCampo
              label={
                <span className="inline-flex items-center gap-1.5">
                  <MonitorIcon className="h-3.5 w-3.5 text-rose-600" /> Em tela ({contar(r.destinatarioIds.length, "pessoa", "pessoas")})
                </span>
              }
              dica="O alerta aparece em qualquer tela do portal e fica até a pessoa fechar."
            >
              <SelectableCheckList
                items={usuarios}
                getKey={(u) => u.id}
                isSelected={(u) => r.destinatarioIds.includes(u.id)}
                onToggle={(u) => setR({ ...r, destinatarioIds: alternar(r.destinatarioIds, u.id) })}
                loading={usuariosQuery.isLoading}
                emptyLabel="Nenhum usuário encontrado."
                search={{
                  query: buscaUsuario,
                  onChange: setBuscaUsuario,
                  matches: (u, q) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
                  placeholder: "Buscar por nome ou e-mail…",
                }}
                renderItem={(u) => (
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{u.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{u.email}</p>
                  </div>
                )}
              />
            </FormCampo>
            <FormCampo
              label={
                <span className="inline-flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5 text-emerald-600" /> WhatsApp ({contar(r.destinoIds.length, "contato", "contatos")})
                </span>
              }
              dica="Uma mensagem por verificação, listando os pedidos novos — não uma por pedido."
            >
              <ContatoPicker selectedIds={r.destinoIds} onChange={(destinoIds) => setR({ ...r, destinoIds })} />
            </FormCampo>
          </FormSecao>
        </FormSecoes>
      </DialogCorpo>
      <DialogRodape className="space-y-2">
        {problema && <p className="text-xs text-amber-700 dark:text-amber-400">{problema}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={testar} disabled={testarWa.isPending}>
            <Bell className="h-3.5 w-3.5" /> Testar aviso
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onVoltar}>
              Cancelar
            </Button>
            <Button type="button" size="sm" disabled={!!problema || salvar.isPending} onClick={() => salvar.mutate(r)}>
              {salvar.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </div>
        </div>
      </DialogRodape>
    </>
  );
}
