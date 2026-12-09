import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Bell, MessageSquare, PackageCheck, Pencil, Plus, Trash2, X } from "lucide-react";

import ContatoPicker from "@/components/ContatoPicker";
import DiasSemanaChips from "@/components/DiasSemanaChips";
import { FormCampo, FormInterruptor, FormSecao, FormSecoes } from "@/components/FormSecao";
import SearchCombobox from "@/components/SearchCombobox";
import SelectableCheckList from "@/components/SelectableCheckList";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogCorpo, DialogDescription, DialogRodape, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { diasOuTodos, TODOS_OS_DIAS } from "@shared/agenda";
import { formatarDataHoraBr } from "@shared/datas";
import type { LayoutIntegracao } from "@shared/layoutsIntegracao";
import { chaveDaOrigem, nomeDoUsuario, problemaNoRecebimento, type OrigemFtp } from "@shared/layoutsRecebimento";

type Rascunho = {
  layoutChave: string | null;
  origens: OrigemFtp[];
  avisarWhatsApp: boolean;
  destinoIds: number[];
  dias: number[];
  editando: boolean;
};
type Salvo = Omit<Rascunho, "layoutChave" | "editando">;

const nomeDaChave = (chave: string) => chave.split("|")[0];

/**
 * Confirmação de recebimento pelo FTP: quais cards a têm e de qual usuário + pasta do FTP vem a
 * confirmação. Lista → editor na mesma modal (molde dos Avisos). As opções de usuário e pasta saem
 * do PRÓPRIO log (exclusões dos últimos 14 dias) — a pasta do FTP não é a da consulta 1051.
 */
export default function RecebimentoLayoutsModal({
  open,
  onOpenChange,
  layouts,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  layouts: LayoutIntegracao[];
}) {
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const fechar = (v: boolean) => {
    onOpenChange(v);
    if (!v) setRascunho(null);
  };
  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-2xl">
        {rascunho ? (
          <Editor inicial={rascunho} layouts={layouts} onVoltar={() => setRascunho(null)} />
        ) : (
          <Lista
            onNovo={() => setRascunho({ layoutChave: null, origens: [], avisarWhatsApp: false, destinoIds: [], dias: TODOS_OS_DIAS, editando: false })}
            onEditar={(layoutChave, salvo) => setRascunho({ layoutChave, ...salvo, editando: true })}
          />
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
          <PackageCheck className="h-4 w-4 text-emerald-600" />
          {titulo}
        </DialogTitle>
        <DialogDescription className="mt-0.5 text-xs">{descricao}</DialogDescription>
      </div>
    </div>
  );
}

function Lista({ onNovo, onEditar }: { onNovo: () => void; onEditar: (chave: string, salvo: Salvo) => void }) {
  const utils = trpc.useUtils();
  const confirmacao = useConfirmacao();
  const consulta = trpc.indicadores.layoutsRecebimentoConfig.useQuery();
  const excluir = trpc.indicadores.excluirLayoutsRecebimento.useMutation({
    onSuccess: () => {
      utils.indicadores.layoutsRecebimentoConfig.invalidate();
      utils.indicadores.getLayoutsRecebimento.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const configs = consulta.data?.configs ?? [];

  return (
    <>
      <Cabecalho
        titulo="Confirmação de recebimento"
        descricao="Mostra no card quando o cliente baixou e apagou o arquivo pelo FTP, depois da última exportação."
      />
      <DialogCorpo>
        {consulta.isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        ) : consulta.error ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{consulta.error.message}</p>
        ) : configs.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <PackageCheck className="h-8 w-8 text-slate-400" />
            <p className="text-sm font-medium">Nenhum card com confirmação ainda</p>
            <p className="max-w-sm text-xs text-muted-foreground">Escolha o card e o usuário e a pasta do FTP do cliente.</p>
          </div>
        ) : (
          <ul className="divide-y">
            {configs.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="truncate text-sm font-medium">{nomeDaChave(c.layoutChave)}</p>
                  <p className="truncate font-mono text-xs text-muted-foreground" title={c.origens.map((o) => `${o.usuario} ${o.pasta}`).join("\n")}>
                    {c.origens.map((o) => `${nomeDoUsuario(o.usuario)} · ${o.pasta}`).join("  |  ")}
                  </p>
                </div>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Editar" onClick={() => onEditar(c.layoutChave, { origens: c.origens, avisarWhatsApp: c.avisarWhatsApp, destinoIds: c.destinoIds ?? [], dias: diasOuTodos(c.dias) })}>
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
                      title: `Desligar a confirmação de "${nomeDaChave(c.layoutChave)}"?`,
                      description: "O card deixa de mostrar o recebimento. O histórico de exclusões do FTP continua guardado.",
                      confirmLabel: "Desligar",
                      destructive: true,
                      onConfirm: () => excluir.mutateAsync({ layoutChave: c.layoutChave }),
                    })
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogCorpo>
      <DialogRodape className="flex justify-end">
        <Button type="button" size="sm" className="gap-1.5" onClick={onNovo}>
          <Plus className="h-4 w-4" /> Ligar em um card
        </Button>
      </DialogRodape>
      {confirmacao.dialogo}
    </>
  );
}

function Editor({ inicial, layouts, onVoltar }: { inicial: Rascunho; layouts: LayoutIntegracao[]; onVoltar: () => void }) {
  const utils = trpc.useUtils();
  const [r, setR] = useState<Rascunho>(inicial);
  const [busca, setBusca] = useState("");
  const [manual, setManual] = useState<OrigemFtp>({ usuario: "", pasta: "" });
  const consulta = trpc.indicadores.layoutsRecebimentoConfig.useQuery();
  const testar = trpc.indicadores.testarLayoutsRecebimentoAviso.useMutation({
    onSuccess: ({ enviados }) => toast.success(`Imagem de teste enviada para ${contar(enviados, "contato", "contatos")}.`),
    onError: (e) => toast.error(e.message),
  });
  const salvar = trpc.indicadores.salvarLayoutsRecebimento.useMutation({
    onSuccess: () => {
      utils.indicadores.layoutsRecebimentoConfig.invalidate();
      utils.indicadores.getLayoutsRecebimento.invalidate();
      toast.success("Confirmação de recebimento salva.");
      onVoltar();
    },
    onError: (e) => toast.error(e.message),
  });

  const jaConfigurados = useMemo(() => new Set((consulta.data?.configs ?? []).map((c) => c.layoutChave)), [consulta.data]);
  const opcoesLayout = useMemo(
    () =>
      [...layouts]
        .filter((l) => r.editando || !jaConfigurados.has(l.chave))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
        .map((l) => ({ value: l.chave, label: l.nome, detalhe: l.pasta })),
    [layouts, jaConfigurados, r.editando],
  );

  /* Origens = sugestões do log + as já escolhidas que não estão nas sugestões (sem exclusão recente). */
  const sugestoes = consulta.data?.sugestoes ?? [];
  const opcoesOrigem = useMemo(() => {
    const conhecidas = new Set(sugestoes.map(chaveDaOrigem));
    const extras = r.origens.filter((o) => !conhecidas.has(chaveDaOrigem(o))).map((o) => ({ ...o, exclusoes: 0, ultimaEm: null }));
    return [...extras, ...sugestoes];
  }, [sugestoes, r.origens]);
  const marcadas = useMemo(() => new Set(r.origens.map(chaveDaOrigem)), [r.origens]);
  const alternar = (o: OrigemFtp) =>
    setR({
      ...r,
      origens: marcadas.has(chaveDaOrigem(o))
        ? r.origens.filter((x) => chaveDaOrigem(x) !== chaveDaOrigem(o))
        : [...r.origens, { usuario: o.usuario, pasta: o.pasta }],
    });

  const problema = !r.layoutChave ? "Escolha o card." : problemaNoRecebimento(r.origens, r);

  return (
    <>
      <Cabecalho
        titulo={r.editando ? "Editar confirmação" : "Ligar a confirmação num card"}
        descricao="Recebido = o usuário escolhido apagou um arquivo da pasta escolhida depois da última exportação."
        onVoltar={onVoltar}
      />
      <DialogCorpo>
        <FormSecoes>
          <FormSecao titulo="Card">
            <FormCampo label="Layout">
              {r.editando && r.layoutChave ? (
                <p className="text-sm font-medium">{nomeDaChave(r.layoutChave)}</p>
              ) : (
                <SearchCombobox<string>
                  options={opcoesLayout}
                  value={r.layoutChave}
                  onChange={(layoutChave) => setR({ ...r, layoutChave })}
                  placeholder="Escolha o card…"
                  searchPlaceholder="Buscar layout…"
                  emptyLabel="Nenhum layout (os que já têm confirmação ficam de fora)."
                />
              )}
            </FormCampo>
          </FormSecao>

          <FormSecao
            titulo="De onde vem a confirmação"
            descricao="Usuário e pasta do FTP do cliente, como aparecem no log. As opções são as exclusões dos últimos 14 dias, das mais frequentes para as menos."
          >
            <FormCampo label={`Usuário e pasta (${contar(r.origens.length, "selecionado", "selecionados")})`}>
              <SelectableCheckList
                items={opcoesOrigem}
                getKey={chaveDaOrigem}
                isSelected={(o) => marcadas.has(chaveDaOrigem(o))}
                onToggle={alternar}
                loading={consulta.isLoading}
                loadingLabel="Lendo o log do FTP…"
                emptyLabel="Nenhuma exclusão no log ainda — o coletor do FTP está ligado? Dá para informar abaixo."
                search={{
                  query: busca,
                  onChange: setBusca,
                  matches: (o, q) => o.usuario.toLowerCase().includes(q) || o.pasta.toLowerCase().includes(q),
                  placeholder: "Buscar usuário ou pasta…",
                }}
                renderItem={(o) => (
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-xs font-medium">{o.pasta}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {o.usuario}
                      {o.exclusoes ? ` · ${contar(o.exclusoes, "exclusão", "exclusões")}` : ""}
                      {o.ultimaEm ? ` · última ${formatarDataHoraBr(o.ultimaEm)}` : ""}
                    </p>
                  </div>
                )}
              />
            </FormCampo>
            <FormCampo label="Ou informe à mão" dica="Usuário com domínio (ex.: erpDIST\cliente) e a pasta como o FTP mostra (ex.: /cliente/pasta).">
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input placeholder="Usuário" value={manual.usuario} onChange={(e) => setManual({ ...manual, usuario: e.target.value })} />
                <Input placeholder="/pasta" value={manual.pasta} onChange={(e) => setManual({ ...manual, pasta: e.target.value })} />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  disabled={!manual.usuario.trim() || !manual.pasta.trim()}
                  onClick={() => {
                    if (!marcadas.has(chaveDaOrigem(manual))) setR({ ...r, origens: [...r.origens, manual] });
                    setManual({ usuario: "", pasta: "" });
                  }}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Incluir
                </Button>
              </div>
              {r.origens.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {r.origens.map((o) => (
                    <li key={chaveDaOrigem(o)} className="flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px]">
                      {nomeDoUsuario(o.usuario)} · {o.pasta}
                      <button type="button" aria-label="Remover" onClick={() => alternar(o)} className="text-muted-foreground hover:text-foreground">
                        <X className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </FormCampo>
          </FormSecao>

          <FormSecao titulo="Avisar no WhatsApp" descricao="Manda a imagem do card uma única vez por dia, assim que o cliente buscar o arquivo.">
            <FormInterruptor
              titulo="Avisar quando receber"
              descricao={r.avisarWhatsApp ? "Ligado: chega cerca de 1 minuto depois de o cliente apagar o arquivo no FTP." : "Desligado: o card mostra o recebimento, sem mandar mensagem."}
              controle={<Switch checked={r.avisarWhatsApp} onCheckedChange={(avisarWhatsApp) => setR({ ...r, avisarWhatsApp })} />}
            />
            {r.avisarWhatsApp && (
              <FormCampo
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <MessageSquare className="h-3.5 w-3.5 text-emerald-600" /> Contatos ({contar(r.destinoIds.length, "contato", "contatos")})
                  </span>
                }
              >
                <ContatoPicker selectedIds={r.destinoIds} onChange={(destinoIds) => setR({ ...r, destinoIds })} />
              </FormCampo>
            )}
            {r.avisarWhatsApp && (
              <FormCampo
                label="Dias da semana"
                dica="Só manda a imagem nos dias marcados (horário de Brasília). Num dia desmarcado o card mostra o recebimento normalmente, sem mensagem."
              >
                <DiasSemanaChips value={r.dias} onChange={(dias) => setR({ ...r, dias })} />
              </FormCampo>
            )}
          </FormSecao>
        </FormSecoes>
      </DialogCorpo>
      <DialogRodape className="space-y-2">
        {problema && <p className="text-xs text-amber-700 dark:text-amber-400">{problema}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {r.avisarWhatsApp ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={!r.layoutChave || r.destinoIds.length === 0 || testar.isPending}
              onClick={() => r.layoutChave && testar.mutate({ layoutChave: r.layoutChave, destinoIds: r.destinoIds })}
            >
              <Bell className="h-3.5 w-3.5" /> Testar imagem
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onVoltar}>
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!!problema || salvar.isPending}
              onClick={() =>
                r.layoutChave &&
                salvar.mutate({ layoutChave: r.layoutChave, origens: r.origens, avisarWhatsApp: r.avisarWhatsApp, destinoIds: r.destinoIds, dias: r.dias })
              }
            >
              {salvar.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </div>
        </div>
      </DialogRodape>
    </>
  );
}
