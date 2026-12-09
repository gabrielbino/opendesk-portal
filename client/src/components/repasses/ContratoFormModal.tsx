import { useEffect, useRef, useState, type DragEvent } from "react";
import { CheckCircle2, FilePlus2, FileText, History, Loader2, Pencil, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { contratoRepasseSchema, motivoSchema } from "@shared/repasses";
import { AvisoDaLeitura, ContratoFormFields, FAIXA, TituloDaSecao } from "./ContratoFormFields";
import {
  aplicarLeitura,
  camposDoFormulario,
  camposEditaveisValidos,
  contratoDoFormulario,
  enviarPdfDoContrato,
  rascunhoVazio,
  validar,
  type Contrato,
  type Escopo,
  type PdfEnviado,
} from "./contratoTela";

export type ModoFormulario =
  | { tipo: "novo"; escopo: Escopo }
  | { tipo: "editar"; contrato: Contrato }
  | { tipo: "renovar"; contrato: Contrato };

const TEXTOS = {
  novo: {
    icone: FilePlus2,
    titulo: "Novo contrato",
    descricao: "Envie o PDF: o portal lê o contrato e pré-preenche os campos para você conferir.",
    confirmar: "Cadastrar contrato",
  },
  editar: {
    icone: Pencil,
    titulo: "Editar contrato",
    descricao: "Ajuste vigência, gatilho, taxas, filiais e observações. A alteração entra no histórico.",
    confirmar: "Salvar",
  },
  renovar: {
    icone: RotateCcw,
    titulo: "Atualizar com novo PDF",
    descricao: "Renovação ou aditivo: o PDF novo substitui o atual e os dados anteriores ficam no histórico.",
    confirmar: "Confirmar atualização",
  },
} as const;

/**
 * Cadastro, edição e renovação do contrato — uma modal só, com o passo do PDF quando cabe:
 *
 * | modo    | passo 1                                   | passo 2                      |
 * |---------|-------------------------------------------|------------------------------|
 * | novo    | PDF (ou "cadastrar sem PDF")              | dados pré-preenchidos        |
 * | renovar | PDF novo (obrigatório)                    | dados atuais + o que o PDF trouxe + motivo |
 * | editar  | —                                         | dados                        |
 *
 * As mutations moram aqui: quem abre a modal só diz o modo e é avisado quando salvou.
 */
export default function ContratoFormModal({
  modo,
  onClose,
  onSalvo,
}: {
  modo: ModoFormulario | null;
  onClose: () => void;
  onSalvo?: (escopo: Escopo) => void;
}) {
  const [rascunho, setRascunho] = useState<Contrato | null>(null);
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);

  /* Reabrir a modal recomeça do zero: rascunho de uma abertura não vaza para a próxima. */
  useEffect(() => {
    setMotivo("");
    setEnviando(false);
    setRascunho(modo?.tipo === "editar" ? modo.contrato : null);
  }, [modo]);

  const utils = trpc.useUtils();
  const aoSalvar = (mensagem: string, c: Contrato) => {
    utils.repasses.list.invalidate();
    if (c.id != null) utils.repasses.getLogs.invalidate({ contratoId: c.id });
    toast.success(mensagem);
    onSalvo?.({ estado: c.estado, grupo: c.grupo });
    onClose();
  };
  const create = trpc.repasses.create.useMutation({ onError: (e) => toast.error(e.message) });
  const update = trpc.repasses.update.useMutation({ onError: (e) => toast.error(e.message) });
  const renew = trpc.repasses.renewContract.useMutation({ onError: (e) => toast.error(e.message) });
  const salvando = create.isPending || update.isPending || renew.isPending;

  if (!modo) return null;
  const textos = TEXTOS[modo.tipo];
  const Icone = textos.icone;
  const noPassoDoPdf = rascunho === null;

  const receberPdf = async (arquivo: File) => {
    setEnviando(true);
    try {
      const pdf: PdfEnviado = await enviarPdfDoContrato(arquivo);
      setRascunho(aplicarLeitura(modo.tipo === "novo" ? rascunhoVazio(modo.escopo) : modo.contrato, pdf));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar o arquivo.");
    } finally {
      setEnviando(false);
    }
  };

  const mudar = <K extends keyof Contrato>(chave: K, valor: Contrato[K]) =>
    setRascunho((r) => (r ? { ...r, [chave]: valor } : r));

  const confirmar = async () => {
    if (!rascunho) return;
    try {
      if (modo.tipo === "novo") {
        const dados = contratoDoFormulario(rascunho);
        if (!validar(contratoRepasseSchema, dados)) return;
        await create.mutateAsync(dados);
        aoSalvar("Contrato cadastrado.", rascunho);
      } else if (modo.tipo === "editar" && rascunho.id != null) {
        const dados = camposDoFormulario(rascunho);
        if (!validar(camposEditaveisValidos, dados)) return;
        await update.mutateAsync({ id: rascunho.id, data: dados });
        aoSalvar("Contrato atualizado.", rascunho);
      } else if (modo.tipo === "renovar" && rascunho.id != null) {
        const dados = contratoDoFormulario(rascunho);
        if (!validar(motivoSchema, motivo) || !validar(contratoRepasseSchema, dados)) return;
        await renew.mutateAsync({ id: rascunho.id, motivo: motivo.trim(), data: dados });
        aoSalvar("Contrato atualizado com o novo PDF.", rascunho);
      }
    } catch {
      /* o toast já saiu no onError; a modal fica aberta para corrigir */
    }
  };

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && !salvando && onClose()}>
      <DialogContent
        padded={false}
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-2xl"
      >
        <div className={cn("shrink-0 border-b bg-card py-4 pr-10 sm:pr-12", FAIXA)}>
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-100 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900">
              <Icone className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <DialogTitle className="text-base sm:text-lg">{textos.titulo}</DialogTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {modo.tipo === "novo" ? textos.descricao : `${modo.contrato.parceiro} · ${modo.contrato.cnpj}`}
              </p>
            </div>
          </div>
        </div>
        <DialogHeader className="sr-only">
          <DialogDescription>{textos.descricao}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {noPassoDoPdf ? (
            <div className={cn("space-y-3 py-4", FAIXA)}>
              <EnvioDePdf enviando={enviando} onArquivo={receberPdf} renovacao={modo.tipo === "renovar"} />
              {modo.tipo === "novo" && !enviando && (
                <p className="text-center text-xs text-muted-foreground">
                  Sem o PDF em mãos?{" "}
                  <button
                    type="button"
                    className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                    onClick={() => setRascunho(rascunhoVazio(modo.escopo))}
                  >
                    Cadastrar sem PDF
                  </button>{" "}
                  — dá para anexá-lo depois, em Atualizar.
                </p>
              )}
            </div>
          ) : (
            <>
              {modo.tipo !== "editar" && (
                <div className={cn("space-y-2 py-3", FAIXA)}>
                  {rascunho.pdfFileName && (
                    <p className="flex min-w-0 items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate font-medium">{rascunho.pdfFileName}</span>
                      <span className="shrink-0">— guardado</span>
                    </p>
                  )}
                  <AvisoDaLeitura leitura={rascunho.leitura ?? null} />
                </div>
              )}
              <div className="border-t">
                <ContratoFormFields
                  contrato={rascunho}
                  onChange={mudar}
                  identidadeTravada={modo.tipo === "editar"}
                />
              </div>
              {modo.tipo === "renovar" && (
                <section className="border-t">
                  <TituloDaSecao icon={History}>Motivo da atualização</TituloDaSecao>
                  <div className={cn("space-y-1.5 py-3", FAIXA)}>
                    <Label htmlFor="rep-motivo" className="text-xs">
                      Motivo <span className="text-rose-600">*</span>
                    </Label>
                    <Textarea
                      id="rep-motivo"
                      value={motivo}
                      onChange={(e) => setMotivo(e.target.value)}
                      placeholder="Ex.: renovação 2026-2027, aditivo de taxas, correção de vigência…"
                      rows={2}
                      className="resize-none"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Fica no histórico do contrato junto com a foto dos dados anteriores.
                    </p>
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        <div className={cn("flex shrink-0 flex-col-reverse gap-2 border-t bg-muted/30 py-3 sm:flex-row sm:justify-end", FAIXA)}>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Cancelar
          </Button>
          {!noPassoDoPdf && (
            <Button onClick={confirmar} disabled={salvando} className="bg-sky-600 text-white hover:bg-sky-700">
              {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              <span className="ml-2">{textos.confirmar}</span>
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Área de envio do PDF: arrastar, clicar ou teclado (Enter/Espaço). */
function EnvioDePdf({
  enviando,
  onArquivo,
  renovacao,
}: {
  enviando: boolean;
  onArquivo: (arquivo: File) => void;
  renovacao: boolean;
}) {
  const [arrastando, setArrastando] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);

  if (enviando) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border px-6 py-12 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-sky-600" />
        <div>
          <p className="text-sm font-semibold text-foreground">Enviando e lendo o PDF…</p>
          <p className="mt-1 text-xs text-muted-foreground">
            A leitura acontece aqui no portal — o contrato não sai da empresa.
          </p>
        </div>
      </div>
    );
  }

  const soltar = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setArrastando(false);
    const arquivo = e.dataTransfer.files?.[0];
    if (arquivo) onArquivo(arquivo);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          input.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setArrastando(true);
      }}
      onDragLeave={() => setArrastando(false)}
      onDrop={soltar}
      className={cn(
        "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400",
        arrastando
          ? "border-sky-500 bg-sky-50/60 dark:bg-sky-950/30"
          : "border-border hover:border-sky-300 hover:bg-sky-50/40 dark:hover:bg-sky-950/20",
      )}
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-100 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900">
        <Upload className="h-6 w-6" />
      </span>
      <div>
        <p className="text-sm font-semibold text-foreground">
          {renovacao ? "Arraste o PDF novo aqui ou toque para escolher" : "Arraste o PDF aqui ou toque para escolher"}
        </p>
        <p className="mt-1 flex items-center justify-center gap-1 text-xs text-muted-foreground">
          <FileText className="h-3.5 w-3.5" />
          PDF de até 10 MB
        </p>
      </div>
      <input
        ref={input}
        type="file"
        accept="application/pdf"
        className="hidden"
        /* O clique programático no input sobe até a área, que clicaria no input de novo. */
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          const arquivo = e.target.files?.[0];
          if (arquivo) onArquivo(arquivo);
          e.target.value = "";
        }}
      />
    </div>
  );
}
