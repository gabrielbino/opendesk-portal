import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Bell, BellRing, MessageSquare, Pencil, Plus, Trash2 } from "lucide-react";

import ContatoPicker from "@/components/ContatoPicker";
import DiasSemanaChips from "@/components/DiasSemanaChips";
import { FormCampo, FormInterruptor, FormSecao, FormSecoes } from "@/components/FormSecao";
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
import {
  LIMITE_MIN,
  NOME_AVISO_MAX,
  REPETIR_MIN,
  descreverAviso,
  problemaNoAviso,
  type ConfigAvisoLayout,
} from "@shared/layoutsIntegracaoAviso";
import type { LayoutIntegracao } from "@shared/layoutsIntegracao";
import { diasOuTodos, TODOS_OS_DIAS } from "@shared/agenda";

type Rascunho = ConfigAvisoLayout & { id?: number };

const NOVO: Rascunho = {
  nome: "",
  layoutChaves: [],
  limiteMin: 30,
  recorrente: false,
  repetirMin: 60,
  destinoIds: [],
  dias: TODOS_OS_DIAS,
};

const alternar = <T,>(lista: T[], v: T) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);

/** Nome do layout a partir da chave `nome|pasta` — para a lista quando o layout saiu da consulta. */
const nomeDaChave = (chave: string) => chave.split("|")[0];

/**
 * Avisos por WhatsApp dos Layouts Integração: lista dos avisos → editor de um, na MESMA modal (o
 * editor tem "Voltar"), como o monitoramento dos Pedidos Cortados. Quem chega aqui tem Editar no
 * painel; o servidor confere de novo em cada endpoint.
 */
export default function AvisosLayoutsModal({
  open,
  onOpenChange,
  layouts,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Os layouts da tela (consulta 1051) — são as opções de "quais cards". */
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
          <BellRing className="h-4 w-4 text-emerald-600" />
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
  const consulta = trpc.indicadores.layoutsAvisos.useQuery();
  const definirAtivo = trpc.indicadores.definirLayoutsAvisoAtivo.useMutation({
    onSuccess: () => utils.indicadores.layoutsAvisos.invalidate(),
    onError: (e) => toast.error(e.message),
  });
  const excluir = trpc.indicadores.excluirLayoutsAviso.useMutation({
    onSuccess: () => utils.indicadores.layoutsAvisos.invalidate(),
    onError: (e) => toast.error(e.message),
  });
  const avisos = consulta.data ?? [];

  return (
    <>
      <Cabecalho titulo="Avisos por WhatsApp" descricao="Manda mensagem quando um layout escolhido passa do horário da próxima execução." />
      <DialogCorpo>
        {consulta.isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-16 w-full" />)}
          </div>
        ) : consulta.error ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{consulta.error.message}</p>
        ) : avisos.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Bell className="h-8 w-8 text-slate-400" />
            <p className="text-sm font-medium">Nenhum aviso ainda</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Escolha os layouts, a partir de quanto tempo de atraso avisar, se repete e quem recebe.
            </p>
          </div>
        ) : (
          <ul className="divide-y">
            {avisos.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className={cn("flex items-center gap-2 truncate text-sm font-medium", !a.ativo && "text-muted-foreground")}>
                    <span className="truncate">{a.nome}</span>
                    {!a.ativo && <span className="shrink-0 rounded bg-muted px-1.5 text-[10px] font-semibold uppercase">desligado</span>}
                    {a.avisados24h > 0 && (
                      <span className="shrink-0 rounded-full bg-red-100 px-2 text-[11px] font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">
                        {contar(a.avisados24h, "atraso avisado", "atrasos avisados")} em 24h
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-muted-foreground" title={a.layoutChaves.map(nomeDaChave).join(", ")}>
                    {contar(a.layoutChaves.length, "layout", "layouts")}: {a.layoutChaves.map(nomeDaChave).join(", ")}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {descreverAviso(a)} · {contar(a.destinoIds.length, "contato", "contatos")} no WhatsApp
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Switch
                    checked={a.ativo}
                    disabled={definirAtivo.isPending}
                    onCheckedChange={(ativo) => definirAtivo.mutate({ id: a.id, ativo })}
                    aria-label={a.ativo ? "Desligar" : "Ligar"}
                    className="mr-2"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label="Editar"
                    onClick={() =>
                      onEditar({
                        id: a.id, nome: a.nome, layoutChaves: a.layoutChaves, limiteMin: a.limiteMin,
                        recorrente: a.recorrente, repetirMin: a.repetirMin, destinoIds: a.destinoIds,
                        dias: diasOuTodos(a.dias),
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
                        title: `Excluir "${a.nome}"?`,
                        description: "O aviso para de mandar mensagens e o registro dos atrasos dele é apagado. Não dá para desfazer.",
                        confirmLabel: "Excluir",
                        destructive: true,
                        onConfirm: () => excluir.mutateAsync({ id: a.id }),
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
          <Plus className="h-4 w-4" /> Novo aviso
        </Button>
      </DialogRodape>
      {confirmacao.dialogo}
    </>
  );
}

/* ─────────────────────────────────────── Editor ─────────────────────────────────────── */

function Editor({ inicial, layouts, onVoltar }: { inicial: Rascunho; layouts: LayoutIntegracao[]; onVoltar: () => void }) {
  const utils = trpc.useUtils();
  const [r, setR] = useState<Rascunho>(inicial);
  const [busca, setBusca] = useState("");

  const salvar = trpc.indicadores.salvarLayoutsAviso.useMutation({
    onSuccess: () => {
      utils.indicadores.layoutsAvisos.invalidate();
      toast.success("Aviso salvo. Entra na próxima verificação (a cada 5 minutos).");
      onVoltar();
    },
    onError: (e) => toast.error(e.message),
  });
  const testar = trpc.indicadores.testarLayoutsAviso.useMutation({
    onSuccess: ({ enviados }) => toast.success(`Teste enviado para ${contar(enviados, "contato", "contatos")}.`),
    onError: (e) => toast.error(e.message),
  });

  /* Layout já escolhido que saiu da consulta continua na lista, para poder ser desmarcado. */
  const opcoes = useMemo(() => {
    const conhecidas = new Set(layouts.map((l) => l.chave));
    const orfas = r.layoutChaves
      .filter((c) => !conhecidas.has(c))
      .map((chave) => ({ chave, nome: nomeDaChave(chave), pasta: "(não aparece mais na consulta)", critica: false }));
    const atuais = [...layouts]
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
      .map((l) => ({ chave: l.chave, nome: l.nome, pasta: l.pasta, critica: l.prioridade.nivel >= 5 }));
    return [...orfas, ...atuais];
  }, [layouts, r.layoutChaves]);
  const marcadas = useMemo(() => new Set(r.layoutChaves), [r.layoutChaves]);

  const termo = busca.trim().toLowerCase();
  const visiveis = termo ? opcoes.filter((o) => o.nome.toLowerCase().includes(termo) || o.pasta.toLowerCase().includes(termo)) : opcoes;
  const todasVisiveisMarcadas = visiveis.length > 0 && visiveis.every((o) => marcadas.has(o.chave));
  /* Marcar/limpar agem sobre o que está À VISTA (o resultado da busca), como no Vendas por Fabricante. */
  const marcarVisiveis = () =>
    setR({
      ...r,
      layoutChaves: todasVisiveisMarcadas
        ? r.layoutChaves.filter((c) => !visiveis.some((o) => o.chave === c))
        : Array.from(new Set([...r.layoutChaves, ...visiveis.map((o) => o.chave)])),
    });

  const problema = problemaNoAviso(r);
  const numero = (v: string) => (v === "" ? 0 : Math.trunc(Number(v)));

  return (
    <>
      <Cabecalho
        titulo={r.id ? "Editar aviso" : "Novo aviso"}
        descricao="Avisa quando um layout escolhido passa do horário da próxima execução além do tempo definido."
        onVoltar={onVoltar}
      />
      <DialogCorpo>
        <FormSecoes>
          <FormSecao titulo="Identificação">
            <FormCampo label="Nome" htmlFor="aviso-nome" dica="Vai no título da mensagem: diga de quem ou de quê é (ex.: Críticas SC).">
              <Input
                id="aviso-nome"
                value={r.nome}
                maxLength={NOME_AVISO_MAX}
                onChange={(e) => setR({ ...r, nome: e.target.value })}
                placeholder="Ex.: Críticas SC"
              />
            </FormCampo>
          </FormSecao>

          <FormSecao titulo="Quais cards" descricao="Os layouts vigiados por este aviso. Os críticos aparecem marcados com o selo.">
            <FormCampo label={`Layouts (${contar(r.layoutChaves.length, "selecionado", "selecionados")})`}>
              <SelectableCheckList
                items={visiveis}
                getKey={(o) => o.chave}
                isSelected={(o) => marcadas.has(o.chave)}
                onToggle={(o) => setR({ ...r, layoutChaves: alternar(r.layoutChaves, o.chave) })}
                emptyLabel="Nenhum layout encontrado."
                search={{
                  query: busca,
                  onChange: setBusca,
                  matches: () => true,
                  placeholder: "Buscar layout ou pasta…",
                  right: (
                    <Button type="button" variant="ghost" size="sm" className="h-8 shrink-0 text-xs" onClick={marcarVisiveis}>
                      {todasVisiveisMarcadas ? "Limpar" : "Todos"}
                    </Button>
                  ),
                }}
                renderItem={(o) => (
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-xs font-medium">
                      <span className="truncate">{o.nome}</span>
                      {o.critica && (
                        <span className="shrink-0 rounded bg-red-600 px-1 text-[9px] font-semibold uppercase text-white">Crítica</span>
                      )}
                    </p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">{o.pasta}</p>
                  </div>
                )}
              />
            </FormCampo>
          </FormSecao>

          <FormSecao titulo="Quando avisar" descricao="Atraso = passou do horário da próxima execução e ela não aconteceu. A verificação roda no servidor a cada 5 minutos, mesmo sem ninguém com o painel aberto.">
            <FormCampo
              label="Avisar depois de quantos minutos de atraso"
              htmlFor="aviso-limite"
              dica={r.limiteMin === 0 ? "0 = assim que passar do horário (na verificação seguinte)." : `Avisa quando o layout estiver atrasado há mais de ${r.limiteMin} min.`}
            >
              <Input
                id="aviso-limite"
                type="number"
                inputMode="numeric"
                min={LIMITE_MIN.min}
                max={LIMITE_MIN.max}
                value={r.limiteMin}
                onChange={(e) => setR({ ...r, limiteMin: numero(e.target.value) })}
                className="w-32"
              />
            </FormCampo>
            <FormInterruptor
              titulo="Recorrente"
              descricao={r.recorrente ? "Repete a mensagem enquanto o layout continuar atrasado." : "Uma mensagem por atraso. Se o layout executar e atrasar de novo, avisa de novo."}
              controle={<Switch checked={r.recorrente} onCheckedChange={(recorrente) => setR({ ...r, recorrente })} />}
            />
            {r.recorrente && (
              <FormCampo label="Repetir a cada quantos minutos" htmlFor="aviso-repetir" dica={`De ${REPETIR_MIN.min} a ${REPETIR_MIN.max} minutos.`}>
                <Input
                  id="aviso-repetir"
                  type="number"
                  inputMode="numeric"
                  min={REPETIR_MIN.min}
                  max={REPETIR_MIN.max}
                  value={r.repetirMin}
                  onChange={(e) => setR({ ...r, repetirMin: numero(e.target.value) })}
                  className="w-32"
                />
              </FormCampo>
            )}
            <FormCampo
              label="Dias da semana"
              dica="Só avisa nos dias marcados (horário de Brasília). Atraso que seguir até um dia marcado é avisado nele."
            >
              <DiasSemanaChips value={r.dias} onChange={(dias) => setR({ ...r, dias })} />
            </FormCampo>
          </FormSecao>

          <FormSecao titulo="Quem recebe">
            <FormCampo
              label={
                <span className="inline-flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5 text-emerald-600" /> WhatsApp ({contar(r.destinoIds.length, "contato", "contatos")})
                </span>
              }
              dica="Uma mensagem por verificação, listando os layouts atrasados — não uma por layout."
            >
              <ContatoPicker selectedIds={r.destinoIds} onChange={(destinoIds) => setR({ ...r, destinoIds })} />
            </FormCampo>
          </FormSecao>
        </FormSecoes>
      </DialogCorpo>
      <DialogRodape className="space-y-2">
        {problema && <p className="text-xs text-amber-700 dark:text-amber-400">{problema}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={r.destinoIds.length === 0 || testar.isPending}
            onClick={() => testar.mutate({ nome: r.nome, destinoIds: r.destinoIds })}
          >
            <Bell className="h-3.5 w-3.5" /> Testar WhatsApp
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
