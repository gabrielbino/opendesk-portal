import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";

import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { NoRodapeDaModal } from "@/components/ui/dialog";
import SelectableCheckList from "@/components/SelectableCheckList";
import ConfirmDialog from "@/components/ConfirmDialog";
import { AgendaConfig } from "@/components/AgendaConfig";
import SegmentedTabs from "@/components/SegmentedTabs";
import { FormCampo, FormInterruptor, FormSecao, FormSecoes } from "@/components/FormSecao";
import { formatarHoraMinuto } from "@shared/agenda";
import { EXTENSAO_LIDA_PADRAO, OBSERVACOES_MAX } from "@shared/monitorArquivos";
import type { ConfigRow } from "./types";

/**
 * Formulário de UMA integração monitorada (Monitor de Integrações). Fonte ÚNICA de cadastro/edição,
 * reutilizado pela ConfigModal (aba Caminhos) e pela CaminhoDetalheModal (no "Editar").
 *
 * Uma integração pode ter **pedidos** (máquina `.ped→._RM` numa pasta) e/ou **listas** (arquivos que
 * devem ser gerados até um horário — preço/estoque/rota). Ambos são opcionais: basta configurar um.
 * Cada lista se identifica por **extensão (contagem)** ou por **nome exato**.
 *
 * Só EDITA. A visualização é o `CaminhoResumo` (texto, não campo travado): input desabilitado
 * mostrado como leitura tem cara de tela quebrada e não deixa nem copiar o caminho direito.
 */

/** Lista em edição no formulário (extensões como texto livre; convertidas ao salvar). */
type FormLista = {
  id?: number;
  rotulo: string;
  caminho: string;
  modoIdentificacao: string; // 'extensao' | 'nome'
  nomeArquivo: string;
  extensoesText: string;
  quantidadeEsperada: number;
  horaAlvo: number;
  minutoAlvo: number;
  realertaMin: number;
  ativo: boolean;
};

const VAZIA: Omit<ConfigRow, "id"> = {
  nome: "",
  observacoes: null,
  caminho: "",
  tipoMonitoramento: "pedidos",
  extensoesPendente: [".ped"],
  extensaoLida: EXTENSAO_LIDA_PADRAO,
  intervaloVarreduraSeg: 60,
  slaLeituraMin: 30,
  gapSemPedidoMin: 60,
  realertaMin: 60,
  diasSemana: [1, 2, 3, 4, 5],
  horaInicio: 8,
  horaFim: 20,
  waContaId: "monitor",
  ativo: true,
};

const LISTA_VAZIA: FormLista = {
  rotulo: "",
  caminho: "",
  modoIdentificacao: "extensao",
  nomeArquivo: "",
  extensoesText: "",
  quantidadeEsperada: 1,
  horaAlvo: 8,
  minutoAlvo: 0,
  realertaMin: 60,
  ativo: true,
};

function extsParaTexto(exts: string[]): string {
  return exts.join(", ");
}
function textoParaExts(texto: string): string[] {
  return texto
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
/** Hora/minuto a partir do "HH:MM" do <input type="time"> (o inverso é `formatarHoraMinuto`). */
function deTime(v: string): { horaAlvo: number; minutoAlvo: number } {
  const [h, m] = v.split(":");
  return {
    horaAlvo: Math.min(23, Math.max(0, Number(h) || 0)),
    minutoAlvo: Math.min(59, Math.max(0, Number(m) || 0)),
  };
}

/** Número curto com unidade ao lado ("30 min"): o campo tem a largura do número, não da linha. */
function CampoNum({
  label,
  dica,
  value,
  onChange,
  sufixo,
  min = 1,
}: {
  label: string;
  dica?: string;
  value: number;
  onChange: (n: number) => void;
  sufixo: string;
  min?: number;
}) {
  const id = useId();
  return (
    <FormCampo label={label} htmlFor={id} dica={dica}>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          value={value}
          onChange={(e) => onChange(Math.max(min, Number(e.target.value) || min))}
          className="w-24 tabular-nums"
        />
        <span className="text-sm text-muted-foreground">{sufixo}</span>
      </div>
    </FormCampo>
  );
}

export interface CaminhoFormProps {
  inicial: ConfigRow | null;
  onCancel: () => void;
  onSaved: () => void;
  /** Chamado após excluir (default: cai no onSaved). */
  onDeleted?: () => void;
}

/**
 * Os botões Salvar/Cancelar/Excluir vão para o rodapé FIXO da modal que hospedar o formulário
 * (`NoRodapeDaModal` + `DialogComRodape`/`DialogRodapeAlvo` em `ui/dialog`) — o formulário não
 * precisa saber em que modal está nem compensar o padding dela.
 *
 * ⚠️ O que está digitado vive até a modal fechar, cancelar, salvar ou excluir — e só isso o
 * descarta. A modal de detalhe recebe a integração DOS DADOS DO PAINEL, que recarregam no foco da
 * aba e no polling; cada recarga entrega um OBJETO novo para o mesmo registro. O formulário se
 * reidratava a cada objeto novo (`useEffect([inicial])`) e apagava a digitação de quem só tinha
 * ido a outra aba (out/2026). Duas regras fecham isso:
 *  1. o estado nasce UMA vez por registro — a `key` pelo id remonta só quando o registro muda;
 *  2. listas e destinos vindos do servidor SEMEIAM o formulário uma vez; recarga não sobrescreve.
 */
export default function CaminhoForm(props: CaminhoFormProps) {
  return <CaminhoFormDoRegistro key={props.inicial?.id ?? "novo"} {...props} />;
}

function CaminhoFormDoRegistro({ inicial, onCancel, onSaved, onDeleted }: CaminhoFormProps) {
  const utils = trpc.useUtils();
  const ids = useId();
  const [form, setForm] = useState<Omit<ConfigRow, "id">>(() => (inicial ? { ...inicial } : { ...VAZIA }));
  const [extText, setExtText] = useState(() => extsParaTexto(inicial?.extensoesPendente ?? VAZIA.extensoesPendente));
  const [listas, setListas] = useState<FormLista[]>([]);
  const [destinoIds, setDestinoIds] = useState<number[]>([]);
  const [buscaDestino, setBuscaDestino] = useState("");
  const [confirmarExcluir, setConfirmarExcluir] = useState(false);
  /* Já semeado a partir do servidor? Ref, não estado: marcar não deve renderizar de novo. */
  const semeouListas = useRef(false);
  const semeouDestinos = useRef(false);

  const destinosQuery = trpc.monitorArquivos.listDestinos.useQuery();
  const vinculosQuery = trpc.monitorArquivos.getVinculos.useQuery(
    { configId: inicial?.id ?? 0 },
    { enabled: Boolean(inicial) },
  );
  // Listas existentes (qualquer integração pode ter) — semeiam o editor.
  const listasQuery = trpc.monitorArquivos.getListas.useQuery(
    { configId: inicial?.id ?? 0 },
    { enabled: Boolean(inicial) },
  );

  useEffect(() => {
    if (!vinculosQuery.data || semeouDestinos.current) return;
    semeouDestinos.current = true;
    setDestinoIds(vinculosQuery.data.map((v) => v.destinoId));
  }, [vinculosQuery.data]);

  /* As listas trazem status vivo (gerada hoje, último arquivo): mudam a cada recarga do servidor
     mesmo sem ninguém editar — justamente o caso em que sobrescrever apagaria a edição. */
  useEffect(() => {
    if (!listasQuery.data || semeouListas.current) return;
    semeouListas.current = true;
    setListas(
      listasQuery.data.map((l) => ({
        id: l.id,
        rotulo: l.rotulo,
        caminho: l.caminho,
        modoIdentificacao: l.modoIdentificacao,
        nomeArquivo: l.nomeArquivo ?? "",
        extensoesText: extsParaTexto(l.extensoes),
        quantidadeEsperada: l.quantidadeEsperada,
        horaAlvo: l.horaAlvo,
        minutoAlvo: l.minutoAlvo,
        realertaMin: l.realertaMin,
        ativo: l.ativo,
      })),
    );
  }, [listasQuery.data]);

  const set = <K extends keyof Omit<ConfigRow, "id">>(k: K, v: Omit<ConfigRow, "id">[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const setLista = (idx: number, patch: Partial<FormLista>) =>
    setListas((arr) => arr.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  const addLista = () => setListas((arr) => [...arr, { ...LISTA_VAZIA }]);
  const removerLista = (idx: number) => setListas((arr) => arr.filter((_, i) => i !== idx));

  const createM = trpc.monitorArquivos.createConfig.useMutation();
  const updateM = trpc.monitorArquivos.updateConfig.useMutation();
  const deleteM = trpc.monitorArquivos.deleteConfig.useMutation();
  const setVinculosM = trpc.monitorArquivos.setVinculos.useMutation();

  const salvando = createM.isPending || updateM.isPending || setVinculosM.isPending;

  async function salvar() {
    if (!form.nome.trim()) {
      toast.error("Informe o nome da integração.");
      return;
    }

    const temPedidos = form.caminho.trim() !== "";
    const exts = textoParaExts(extText);
    const listasLimpas = listas.map((l) => ({
      id: l.id,
      rotulo: l.rotulo.trim(),
      caminho: l.caminho.trim(),
      modoIdentificacao: l.modoIdentificacao === "nome" ? ("nome" as const) : ("extensao" as const),
      nomeArquivo: l.modoIdentificacao === "nome" ? l.nomeArquivo.trim() : null,
      extensoes: textoParaExts(l.extensoesText),
      quantidadeEsperada: Math.max(1, l.quantidadeEsperada),
      horaAlvo: l.horaAlvo,
      minutoAlvo: l.minutoAlvo,
      realertaMin: l.realertaMin,
      ativo: l.ativo,
    }));

    if (!temPedidos && listasLimpas.length === 0) {
      toast.error("Configure a pasta de pedidos ou adicione ao menos uma lista.");
      return;
    }
    if (temPedidos && exts.length === 0) {
      toast.error("Informe ao menos uma extensão pendente dos pedidos.");
      return;
    }
    const listaInvalida = listasLimpas.find(
      (l) => !l.rotulo || !l.caminho || (l.modoIdentificacao === "nome" ? !l.nomeArquivo : l.extensoes.length === 0),
    );
    if (listaInvalida) {
      toast.error("Cada lista precisa de rótulo, caminho e (nome exato ou ao menos uma extensão).");
      return;
    }

    const dados = {
      nome: form.nome.trim(),
      observacoes: form.observacoes?.trim() || null,
      caminho: form.caminho.trim(),
      extensoesPendente: exts.length ? exts : [".ped"],
      extensaoLida: form.extensaoLida || EXTENSAO_LIDA_PADRAO,
      intervaloVarreduraSeg: form.intervaloVarreduraSeg,
      slaLeituraMin: form.slaLeituraMin,
      gapSemPedidoMin: form.gapSemPedidoMin,
      realertaMin: form.realertaMin,
      diasSemana: form.diasSemana ?? [],
      horaInicio: form.horaInicio,
      horaFim: form.horaFim,
      waContaId: form.waContaId,
      ativo: form.ativo,
      listas: listasLimpas,
    };

    try {
      const id = inicial
        ? (await updateM.mutateAsync({ id: inicial.id, dados }), inicial.id)
        : await createM.mutateAsync(dados);
      await setVinculosM.mutateAsync({ configId: id, destinoIds });
      await utils.monitorArquivos.listDestinos.invalidate();
      if (inicial) await utils.monitorArquivos.getListas.invalidate({ configId: inicial.id });
      toast.success(inicial ? "Integração atualizada." : "Integração cadastrada.");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao salvar.");
    }
  }

  async function excluir() {
    if (!inicial) return;
    await deleteM.mutateAsync({ id: inicial.id });
    toast.success("Integração removida.");
    (onDeleted ?? onSaved)();
  }

  const destinos = destinosQuery.data ?? [];

  return (
    <>
      <FormSecoes>
        {/* ─── Geral ─── */}
        <FormSecao titulo="Geral">
          <FormCampo label="Nome da integração" htmlFor={`${ids}-nome`}>
            <Input
              id={`${ids}-nome`}
              value={form.nome}
              onChange={(e) => set("nome", e.target.value)}
              placeholder="Ex.: Rede X — SC"
            />
          </FormCampo>
          {/* Observações: texto livre de quem cadastra (ex.: a que layout pertence). */}
          <FormCampo
            label="Observações"
            htmlFor={`${ids}-obs`}
            dica={
              <span className="flex justify-between gap-2">
                <span>Opcional. Aparece no detalhe da integração.</span>
                <span className="tabular-nums">
                  {(form.observacoes ?? "").length}/{OBSERVACOES_MAX}
                </span>
              </span>
            }
          >
            <Textarea
              id={`${ids}-obs`}
              value={form.observacoes ?? ""}
              maxLength={OBSERVACOES_MAX}
              rows={2}
              onChange={(e) => set("observacoes", e.target.value)}
              placeholder="Ex.: layout 22 (ALFA)"
              className="resize-y"
            />
          </FormCampo>
          <FormInterruptor
            titulo="Integração ativa"
            descricao="Desligada, não é monitorada nem dispara alertas."
            controle={<Switch checked={form.ativo} onCheckedChange={(v) => set("ativo", v)} />}
          />
        </FormSecao>

        {/* ─── Agenda (vale para pedidos E listas) ─── */}
        <FormSecao titulo="Quando monitorar" descricao="Vale para os pedidos e para as listas.">
          <AgendaConfig
            value={{ diasSemana: form.diasSemana ?? [], horaInicio: form.horaInicio, horaFim: form.horaFim }}
            onChange={(a) =>
              setForm((f) => ({ ...f, diasSemana: a.diasSemana, horaInicio: a.horaInicio, horaFim: a.horaFim }))
            }
          />
          <CampoNum
            label="Varredura a cada"
            dica="De quanto em quanto tempo o coletor olha as pastas."
            sufixo="segundos"
            min={5}
            value={form.intervaloVarreduraSeg}
            onChange={(n) => set("intervaloVarreduraSeg", n)}
          />
        </FormSecao>

        {/* ─── Pedidos (opcional) ─── */}
        <FormSecao
          titulo="Pedidos"
          descricao={
            <>
              Arquivo que cai na pasta e é lido pelo ERP (
              <code className="rounded bg-muted px-1 font-mono">.ped → ._RM</code>). Deixe a pasta em
              branco se a integração só tem listas.
            </>
          }
        >
          <FormCampo label="Pasta" htmlFor={`${ids}-caminho`} dica="Como o coletor enxerga a pasta.">
            <Input
              id={`${ids}-caminho`}
              value={form.caminho}
              onChange={(e) => set("caminho", e.target.value)}
              placeholder="/mnt/erp/pedidos"
              className="font-mono text-sm"
            />
          </FormCampo>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormCampo label="Extensões pendentes" htmlFor={`${ids}-pend`} dica="Caiu, ainda não lido.">
              <Input
                id={`${ids}-pend`}
                value={extText}
                onChange={(e) => setExtText(e.target.value)}
                placeholder=".ped, .txt"
                className="font-mono text-sm"
              />
            </FormCampo>
            <FormCampo label="Extensão lida" htmlFor={`${ids}-lida`} dica="Depois que o ERP leu.">
              <Input
                id={`${ids}-lida`}
                value={form.extensaoLida}
                onChange={(e) => set("extensaoLida", e.target.value)}
                placeholder="._RM"
                className="font-mono text-sm"
              />
            </FormCampo>
            <CampoNum
              label="Prazo de leitura"
              dica="Passou disso sem ler: travado (vermelho, alerta)."
              sufixo="min"
              value={form.slaLeituraMin}
              onChange={(n) => set("slaLeituraMin", n)}
            />
            <CampoNum
              label="Sem pedido há"
              dica="Nenhum pedido novo nesse tempo: amarelo."
              sufixo="min"
              value={form.gapSemPedidoMin}
              onChange={(n) => set("gapSemPedidoMin", n)}
            />
          </div>
        </FormSecao>

        {/* ─── Listas (opcional) ─── */}
        <FormSecao
          titulo={listas.length > 0 ? `Listas (${listas.length})` : "Listas"}
          descricao="Arquivos que devem ser gerados até um horário limite."
          acoes={
            <Button type="button" variant="outline" size="sm" onClick={addLista}>
              <Plus className="mr-1 h-4 w-4" /> Adicionar lista
            </Button>
          }
        >
          {listas.length === 0 ? (
            <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
              Nenhuma lista nesta integração.
            </p>
          ) : (
            <ul className="space-y-3">
              {listas.map((l, idx) => (
                <ListaEditor
                  key={l.id ?? `nova-${idx}`}
                  lista={l}
                  numero={idx + 1}
                  onChange={(p) => setLista(idx, p)}
                  onRemove={() => removerLista(idx)}
                />
              ))}
            </ul>
          )}
        </FormSecao>

        {/* ─── Alertas no WhatsApp ─── */}
        <FormSecao
          titulo="Alertas no WhatsApp"
          descricao={`${contar(destinoIds.length, "destino marcado", "destinos marcados")}. Os universais recebem de todas as integrações, mesmo sem marcar.`}
        >
          {destinos.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum destino cadastrado — cadastre em Configurar → "Destinos WhatsApp".
            </p>
          ) : (
            <SelectableCheckList<(typeof destinos)[number]>
              items={destinos}
              getKey={(d) => d.id}
              isSelected={(d) => destinoIds.includes(d.id)}
              onToggle={(d) =>
                setDestinoIds((atual) => (atual.includes(d.id) ? atual.filter((x) => x !== d.id) : [...atual, d.id]))
              }
              maxListHeight="max-h-60"
              search={{
                query: buscaDestino,
                onChange: setBuscaDestino,
                matches: (d, q) => d.nome.toLowerCase().includes(q) || d.identificador.toLowerCase().includes(q),
                placeholder: "Buscar destino…",
              }}
              renderItem={(d) => (
                <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                  <span className="min-w-0 truncate">{d.nome}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{d.tipo}</span>
                  {d.universal && (
                    <span className="ml-auto shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      universal
                    </span>
                  )}
                </span>
              )}
            />
          )}
          <CampoNum
            label="Repetir o alerta a cada"
            dica="Enquanto o problema continuar. Ao resolver, para sozinho."
            sufixo="min"
            value={form.realertaMin}
            onChange={(n) => set("realertaMin", n)}
          />
        </FormSecao>
      </FormSecoes>

      {/* Ações vão para o RODAPÉ FIXO da modal em volta (`NoRodapeDaModal`): Salvar fica à mão sem
          rolar o formulário. Uma linha só também no celular: lá o Excluir vira só ícone e
          Cancelar/Salvar dividem a largura. */}
      <NoRodapeDaModal>
        <div className="flex items-center gap-2">
          {inicial && (
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0 px-2 text-red-600 hover:bg-red-50 hover:text-red-700 sm:px-3 dark:hover:bg-red-950/40"
              onClick={() => setConfirmarExcluir(true)}
              disabled={deleteM.isPending}
              aria-label="Excluir integração"
            >
              <Trash2 className="h-4 w-4 sm:mr-1" />
              <span className="hidden sm:inline">Excluir</span>
            </Button>
          )}
          <div className="ml-auto flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={onCancel}>
              Cancelar
            </Button>
            <Button className="flex-1 sm:flex-none" onClick={salvar} disabled={salvando}>
              {salvando ? "Salvando…" : inicial ? "Salvar" : "Cadastrar"}
            </Button>
          </div>
        </div>
      </NoRodapeDaModal>

      <ConfirmDialog
        open={confirmarExcluir}
        onOpenChange={setConfirmarExcluir}
        title={inicial ? `Excluir "${inicial.nome}"?` : "Excluir integração?"}
        description="Os eventos, listas e vínculos serão removidos. Esta ação não pode ser desfeita."
        confirmLabel="Excluir"
        destructive
        onConfirm={excluir}
      />
    </>
  );
}

/* ─── Editor de UMA lista ─────────────────────────────────────────────────────
   Item repetível: é o único lugar do formulário com borda própria (a seção não tem). */

function ListaEditor({
  lista,
  numero,
  onChange,
  onRemove,
}: {
  lista: FormLista;
  numero: number;
  onChange: (patch: Partial<FormLista>) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const porNome = lista.modoIdentificacao === "nome";
  return (
    <li className="space-y-4 rounded-lg border p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Lista {numero}
        </span>
        <div className="flex items-center gap-1">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
            Ativa
            <Switch checked={lista.ativo} onCheckedChange={(v) => onChange({ ativo: v })} />
          </label>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-muted-foreground hover:text-red-600"
            onClick={onRemove}
            aria-label={`Remover a lista ${numero}`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_8rem]">
        <FormCampo label="Rótulo" htmlFor={`${id}-rotulo`}>
          <Input
            id={`${id}-rotulo`}
            value={lista.rotulo}
            onChange={(e) => onChange({ rotulo: e.target.value })}
            placeholder="Ex.: Preços"
          />
        </FormCampo>
        <FormCampo label="Horário limite" htmlFor={`${id}-hora`}>
          <Input
            id={`${id}-hora`}
            type="time"
            value={formatarHoraMinuto(lista.horaAlvo, lista.minutoAlvo)}
            onChange={(e) => onChange(deTime(e.target.value))}
            className="w-32 tabular-nums sm:w-full"
          />
        </FormCampo>
      </div>

      <FormCampo label="Pasta" htmlFor={`${id}-caminho`}>
        <Input
          id={`${id}-caminho`}
          value={lista.caminho}
          onChange={(e) => onChange({ caminho: e.target.value })}
          placeholder="/mnt/erp/redeX/precos"
          className="font-mono text-sm"
        />
      </FormCampo>

      <FormCampo label="Como identificar o arquivo">
        <SegmentedTabs
          className="sm:max-w-xs"
          value={porNome ? "nome" : "extensao"}
          onValueChange={(v) => onChange({ modoIdentificacao: v })}
          options={[
            { value: "extensao", label: "Por extensão" },
            { value: "nome", label: "Por nome" },
          ]}
        />
      </FormCampo>

      {porNome ? (
        <FormCampo label="Nome exato do arquivo" htmlFor={`${id}-nome`}>
          <Input
            id={`${id}-nome`}
            value={lista.nomeArquivo}
            onChange={(e) => onChange({ nomeArquivo: e.target.value })}
            placeholder="precos.csv"
            className="font-mono text-sm"
          />
        </FormCampo>
      ) : (
        <div className="grid grid-cols-[1fr_6rem] gap-4">
          <FormCampo label="Extensões" htmlFor={`${id}-ext`}>
            <Input
              id={`${id}-ext`}
              value={lista.extensoesText}
              onChange={(e) => onChange({ extensoesText: e.target.value })}
              placeholder=".csv, .zip"
              className="font-mono text-sm"
            />
          </FormCampo>
          <FormCampo label="Qtd." htmlFor={`${id}-qtd`}>
            <Input
              id={`${id}-qtd`}
              type="number"
              inputMode="numeric"
              min={1}
              value={lista.quantidadeEsperada}
              onChange={(e) => onChange({ quantidadeEsperada: Math.max(1, Number(e.target.value) || 1) })}
              className="tabular-nums"
            />
          </FormCampo>
        </div>
      )}
    </li>
  );
}
