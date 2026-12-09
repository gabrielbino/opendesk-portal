import { useEffect, useRef, useState } from "react";
import { Cpu, HardDriveDownload, Monitor, Plus, Trash2, User } from "lucide-react";
import { useForm, Controller, useFieldArray } from "react-hook-form";
import { toast } from "sonner";
import { coletaCombina, mesclarColeta } from "@shared/inventarioColeta";
import { parseColetas } from "../lib/coletaImport";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import {
  EQUIPMENT_STATUSES,
  FICHA_VAZIA,
  PERIFERICO_TIPOS,
} from "@shared/inventarioMapa";
import type { Equipment, EquipmentFicha, Periferico, Setor } from "@shared/inventarioMapa";
import SegmentedTabs from "@/components/SegmentedTabs";
import { cn } from "@/lib/utils";
import { generateId } from "../lib/ids";
import { statusLabels } from "../constants";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const SEM_SETOR = "__sem_setor__";

interface FormValues {
  setorId: string;
  geral: Equipment["geral"];
  ficha: EquipmentFicha;
  perifericos: Periferico[];
}

type Aba = "geral" | "ficha" | "perifericos";

interface EquipmentFormDialogProps {
  open: boolean;
  equipment: Equipment | null;
  setores: Setor[];
  onClose: () => void;
  onSubmit: (data: Partial<Equipment> & { tipo: Equipment["tipo"]; setorId: string | null }) => void;
}

function toFormValues(equipment: Equipment): FormValues {
  return {
    setorId: equipment.setorId ?? SEM_SETOR,
    geral: equipment.geral,
    /* Equipamento cadastrado antes da ficha técnica chega sem o bloco — cai no vazio. */
    ficha: { ...FICHA_VAZIA, ...(equipment.ficha ?? {}) },
    perifericos: equipment.perifericos,
  };
}

/** "8" → 8; "" e lixo → null (desconhecida, ≠ 0 GB). */
function memoriaDigitada(valor: string): number | null {
  const n = Number(valor);
  return valor.trim() !== "" && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/**
 * Registro dos campos da **ficha técnica** — fonte única do formulário.
 *
 * Campo novo na ficha = uma linha aqui (mais a coluna no banco e o campo no tipo compartilhado),
 * em vez de mais um bloco de oito linhas de JSX copiado do vizinho. É o mesmo princípio dos
 * registros de coluna das tabelas do projeto: o que a tela mostra sai de uma lista, não de markup
 * repetido que vai divergindo.
 *
 * `larguraTotal` = ocupa as duas colunas no desktop (para valor longo, como o nome do processador).
 */
const CAMPOS_FICHA: {
  campo: keyof EquipmentFicha;
  rotulo: string;
  placeholder?: string;
  larguraTotal?: boolean;
  /** `numero` usa `Controller`: o valor é número ou NULO, e o `register` devolveria string. */
  tipo?: "texto" | "numero";
}[] = [
  { campo: "processador", rotulo: "Processador", placeholder: "Intel Core i5-8400 @ 2.80GHz", larguraTotal: true },
  { campo: "memoriaGB", rotulo: "Memória (GB)", placeholder: "8", tipo: "numero" },
  { campo: "disco", rotulo: "Armazenamento", placeholder: "SSD 480 GB" },
  { campo: "fabricante", rotulo: "Fabricante", placeholder: "Dell" },
  { campo: "modelo", rotulo: "Modelo", placeholder: "OptiPlex 3060" },
  { campo: "serial", rotulo: "Número de série" },
  { campo: "ipv4", rotulo: "Endereço IP", placeholder: "10.0.25.143" },
];

export function EquipmentFormDialog({ open, equipment, setores, onClose, onSubmit }: EquipmentFormDialogProps) {
  const { control, handleSubmit, reset, register, getValues } = useForm<FormValues>({
    defaultValues: equipment ? toFormValues(equipment) : undefined,
  });
  const coletaInputRef = useRef<HTMLInputElement | null>(null);
  const confirmacao = useConfirmacao();
  const { fields, append, remove } = useFieldArray({ control, name: "perifericos" });
  const [aba, setAba] = useState<Aba>("geral");

  useEffect(() => {
    if (equipment) reset(toFormValues(equipment));
  }, [equipment, reset]);

  /* Reabrir a modal volta para "Geral": a aba onde alguém parou da última vez não diz nada sobre
     o que ele quer agora, e abrir no meio do formulário desorienta. */
  useEffect(() => {
    if (open) setAba("geral");
  }, [open]);

  if (!equipment) return null;

  const submit = (values: FormValues) => {
    onSubmit({
      tipo: "Computador",
      setorId: values.setorId === SEM_SETOR ? null : values.setorId,
      geral: values.geral,
      ficha: values.ficha,
      perifericos: values.perifericos.map((p) => ({ ...p, id: p.id || generateId("per") })),
    });
  };

  /**
   * Aplica a coleta nos campos do formulário — **sem salvar**.
   *
   * De propósito: o operador vê o que mudou, ajusta o que quiser e só então clica em Salvar (ou
   * Cancelar e nada aconteceu). Gravar direto do arquivo seria rápido e cego — e o estrago de
   * escolher o JSON errado só apareceria semanas depois, num inventário que não fecha.
   */
  const aplicarColeta = (coleta: Parameters<typeof mesclarColeta>[1]) => {
    const atuais = getValues();
    const mesclado = mesclarColeta({ geral: atuais.geral, ficha: atuais.ficha }, coleta);
    reset({ ...atuais, geral: mesclado.geral, ficha: mesclado.ficha });
    setAba("ficha");
    toast.success("Coleta aplicada nos campos. Confira e clique em Salvar.");
  };

  const handleColetaEscolhida = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const arquivo = event.target.files?.[0];
    event.target.value = ""; // permite reescolher o mesmo arquivo depois
    if (!arquivo) return;

    let coletas: ReturnType<typeof parseColetas>;
    try {
      coletas = parseColetas(await arquivo.text());
    } catch {
      toast.error("Arquivo inválido. Use um .json gerado pelo coletor do pendrive.");
      return;
    }
    if (!coletas.length) {
      toast.error("O arquivo não tem nenhuma coleta.");
      return;
    }

    const atuais = getValues();
    const alvo = { geral: atuais.geral, ficha: atuais.ficha };
    /* Arquivo com várias coletas: usa a que é desta máquina. Sem nenhuma, cai na primeira e a
       confirmação abaixo assume o papel de avisar. */
    const escolhida = coletas.find((c) => coletaCombina(alvo, c)) ?? coletas[0]!;

    if (coletaCombina(alvo, escolhida)) {
      aplicarColeta(escolhida);
      return;
    }

    confirmacao.confirmar({
      title: "Esta coleta parece ser de outro computador",
      description: `Nem a série, nem o MAC, nem o nome batem com "${atuais.geral.nome}" — a coleta é de "${(escolhida.nome ?? "sem nome").trim()}". Pode ser máquina renomeada ou placa de rede trocada; pode ser o arquivo errado. Aplicar mesmo assim?`,
      confirmLabel: "Aplicar",
      onConfirm: () => aplicarColeta(escolhida),
    });
  };

  /*
    Rótulos ENCURTAM no celular (`sm:hidden` × `hidden sm:inline`): três abas dividem a largura da
    modal, e em 375px "Ficha técnica" + "Periféricos" não cabem por inteiro — truncar daria
    "Ficha téc…", que é pior que a palavra curta. A contagem vai no slot `badge`, que já existe.
  */
  const abas = [
    { value: "geral", label: "Geral", icon: <User size={14} className="shrink-0" /> },
    {
      value: "ficha",
      label: (
        <>
          <span className="sm:hidden">Ficha</span>
          <span className="hidden sm:inline">Ficha técnica</span>
        </>
      ),
      icon: <Cpu size={14} className="shrink-0" />,
    },
    {
      value: "perifericos",
      label: (
        <>
          <span className="sm:hidden">Perif.</span>
          <span className="hidden sm:inline">Periféricos</span>
        </>
      ),
      icon: <Monitor size={14} className="shrink-0" />,
      badge:
        fields.length > 0 ? (
          <span className="shrink-0 rounded bg-muted px-1 text-[10px] font-semibold tabular-nums">
            {fields.length}
          </span>
        ) : undefined,
    },
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      {/*
        Sem `max-h-[90vh]`: a base do projeto já é mobile-first com `max-h-[calc(100dvh-2rem)]`, e
        `dvh` — ao contrário de `vh` — desconta a barra do navegador no celular. Com o `90vh` que
        estava aqui, o rodapé com Cancelar/Salvar ficava POR BAIXO da barra e a modal parecia não
        ter botão de fechar.
      */}
      <DialogContent className="gap-0 overflow-hidden sm:max-w-lg">
        <DialogHeader>
          {/* `pr-10` reserva o espaço do X que a base já desenha — sem isso, um nome comprido
              passa por baixo dele (ver CLAUDE.md › Modais). */}
          <DialogTitle className="truncate pr-10 sm:pr-12">
            {equipment.geral.nome ? `Editar ${equipment.geral.nome}` : "Novo computador"}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit(submit)} className="flex min-h-0 flex-col">
          <SegmentedTabs
            value={aba}
            onValueChange={(v) => setAba(v as Aba)}
            options={abas}
            className="mt-1"
          />

          {/*
            As três abas ficam MONTADAS e escondidas por CSS, em vez de renderizadas sob condição.
            É um formulário só, com um Salvar só: desmontar o painel inativo tiraria os campos do
            react-hook-form (e a lista de periféricos do `useFieldArray`) no meio da edição, e
            trocar de aba é exatamente o que se faz antes de salvar.
          */}
          <div className="min-h-0 flex-1 overflow-y-auto py-4">
            <div
              className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2", aba !== "geral" && "hidden")}
            >
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="nome">Nome</Label>
                <Input id="nome" {...register("geral.nome")} />
              </div>

              <div className="space-y-1.5">
                <Label>Status</Label>
                <Controller
                  name="geral.status"
                  control={control}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {EQUIPMENT_STATUSES.map((s) => (
                          <SelectItem key={s} value={s}>{statusLabels[s]}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="patrimonio">Patrimônio</Label>
                <Input id="patrimonio" {...register("geral.patrimonio")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mac">Endereço MAC</Label>
                <Input id="mac" {...register("geral.mac")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="so">Sistema Operacional</Label>
                <Input id="so" {...register("geral.sistemaOperacional")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="resp">Responsável</Label>
                <Input id="resp" {...register("geral.responsavel")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dep">Departamento</Label>
                <Input id="dep" {...register("geral.departamento")} />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label>Setor</Label>
                <Controller
                  name="setorId"
                  control={control}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={SEM_SETOR}>Sem setor</SelectItem>
                        {setores.map((s) => (
                          <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
            </div>

            {/* ─── Ficha técnica ─────────────────────────────────────────────────────────── */}
            <div
              className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2", aba !== "ficha" && "hidden")}
            >
              <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-muted-foreground">
                  Preencha à mão ou traga do pendrive.
                </p>
                {/* Largura cheia no toque (alvo confortável), tamanho natural no desktop. */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full shrink-0 sm:w-auto"
                  onClick={() => coletaInputRef.current?.click()}
                >
                  <HardDriveDownload size={15} className="mr-1.5 text-cyan-500" />
                  Atualizar pela coleta
                </Button>
                <input
                  ref={coletaInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={handleColetaEscolhida}
                />
              </div>

              {CAMPOS_FICHA.map(({ campo, rotulo, placeholder, larguraTotal, tipo }) => (
                <div
                  key={campo}
                  className={cn("space-y-1.5", larguraTotal && "sm:col-span-2")}
                >
                  <Label htmlFor={`ficha-${campo}`}>{rotulo}</Label>
                  {tipo === "numero" ? (
                    <Controller
                      name={`ficha.${campo}`}
                      control={control}
                      render={({ field }) => (
                        <Input
                          id={`ficha-${campo}`}
                          type="number"
                          min={1}
                          inputMode="numeric"
                          placeholder={placeholder}
                          value={field.value ?? ""}
                          onChange={(e) => field.onChange(memoriaDigitada(e.target.value))}
                        />
                      )}
                    />
                  ) : (
                    <Input
                      id={`ficha-${campo}`}
                      placeholder={placeholder}
                      {...register(`ficha.${campo}`)}
                    />
                  )}
                </div>
              ))}

              <Controller
                name="ficha.coletadoEm"
                control={control}
                render={({ field }) => (
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    {field.value
                      ? `Coletado do pendrive em ${new Date(field.value).toLocaleString("pt-BR")}. Rodar o coletor de novo sobrescreve estes campos.`
                      : "Preenchido à mão. O coletor do pendrive (connector/inventario-coletor) preenche tudo isto sozinho na importação."}
                  </p>
                )}
              />
            </div>

            {/* ─── Periféricos ───────────────────────────────────────────────────────────── */}
            <div className={cn(aba !== "perifericos" && "hidden")}>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-bold text-foreground">Periféricos</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => append({ id: generateId("per"), tipo: "Monitor", descricao: "", patrimonio: "" })}
              >
                <Plus size={15} className="mr-1" /> Adicionar
              </Button>
            </div>

            {fields.length === 0 && (
              <p className="mb-1 text-sm text-muted-foreground">
                Nenhum periférico. Use "Adicionar" para incluir monitor, nobreak, estabilizador,
                leitor de código de barras, etc.
              </p>
            )}

            <div className="flex flex-col gap-2">
              {fields.map((f, index) => (
                /*
                  Mobile-first: no celular cada periférico é um CARTÃO com os campos empilhados; a
                  partir do `sm` vira a linha de quatro colunas.
                  ⚠️ A versão anterior era `grid-cols-[1fr_1fr_auto]` no mobile para QUATRO filhos:
                  o "Patrimônio" caía na coluna `auto` (larga o bastante só para o ícone) e o botão
                  de remover quebrava sozinho para a linha de baixo.
                */
                <div
                  key={f.id}
                  className="grid gap-2 rounded-lg border border-border p-2.5 sm:grid-cols-[8rem_1fr_8rem_auto] sm:items-end sm:rounded-none sm:border-0 sm:p-0"
                >
                  <div className="space-y-1">
                    <Label className="text-[11px]">Tipo</Label>
                    <Controller
                      name={`perifericos.${index}.tipo`}
                      control={control}
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {PERIFERICO_TIPOS.map((t) => (
                              <SelectItem key={t} value={t}>{t}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Descrição / modelo</Label>
                    <Input className="h-9" {...register(`perifericos.${index}.descricao`)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Patrimônio</Label>
                    <Input className="h-9" {...register(`perifericos.${index}.patrimonio`)} />
                  </div>
                  {/* No celular vira um botão com rótulo (alvo confortável e sem adivinhação);
                      no desktop volta a ser o ícone de 36px da linha. */}
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-9 w-full justify-center gap-1.5 text-red-500 hover:text-red-600 sm:w-9 sm:px-0"
                    onClick={() => remove(index)}
                    aria-label="Remover periférico"
                  >
                    <Trash2 size={16} />
                    <span className="sm:hidden">Remover</span>
                  </Button>
                </div>
              ))}
            </div>
            </div>
          </div>

          <DialogFooter className="border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit">Salvar</Button>
          </DialogFooter>
        </form>

        {confirmacao.dialogo}
      </DialogContent>
    </Dialog>
  );
}
