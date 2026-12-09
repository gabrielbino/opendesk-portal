import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { formatarDataHoraBr } from "@shared/datas";
import { motivoSchema, soDigitos } from "@shared/repasses";
import type { Contrato } from "./contratoTela";

/**
 * Exclusão em dois tempos (ver docs/repasses-handoff.md):
 * - **admin** (`definitivo`) exclui de vez, digitando o CNPJ para confirmar — PDF, taxas e filiais
 *   saem, fica o registro com o histórico;
 * - **demais** PEDEM, com motivo obrigatório: o contrato sai do painel e os admins são avisados.
 */
export default function ExcluirContratoDialog({
  contrato,
  definitivo,
  onClose,
}: {
  contrato: Contrato | null;
  definitivo: boolean;
  onClose: () => void;
}) {
  const [digitado, setDigitado] = useState("");
  const [motivo, setMotivo] = useState("");
  useEffect(() => {
    setDigitado("");
    setMotivo("");
  }, [contrato]);

  const utils = trpc.useUtils();
  const concluir = (mensagem: string) => {
    utils.repasses.list.invalidate();
    toast.success(mensagem);
    onClose();
  };
  const solicitar = trpc.repasses.solicitarExclusao.useMutation({
    onSuccess: () => concluir("Exclusão pedida — os administradores foram avisados."),
    onError: (e) => toast.error(e.message),
  });
  const excluir = trpc.repasses.excluir.useMutation({
    onSuccess: () => concluir("Contrato excluído. O histórico foi mantido."),
    onError: (e) => toast.error(e.message),
  });
  const ocupado = solicitar.isPending || excluir.isPending;

  if (!contrato || contrato.id == null) return null;
  const id = contrato.id;

  /* A trava de digitação usa o CNPJ; cadastro antigo com CNPJ sem dígitos (há um, "XX.XXX…")
     travaria a exclusão para sempre — aí a palavra a digitar é EXCLUIR. */
  const cnpjAlvo = soDigitos(contrato.cnpj);
  const porCnpj = cnpjAlvo.length === 14;
  const podeConfirmar = definitivo
    ? porCnpj
      ? soDigitos(digitado) === cnpjAlvo
      : digitado.trim().toUpperCase() === "EXCLUIR"
    : motivoSchema.safeParse(motivo).success;
  const pedido = contrato.exclusaoPendente;

  const confirmar = () => {
    if (!podeConfirmar) return;
    if (definitivo) excluir.mutate({ id, motivo: motivo.trim() || undefined });
    else solicitar.mutate({ id, motivo: motivo.trim() });
  };

  return (
    <AlertDialog open onOpenChange={(aberto) => !aberto && !ocupado && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="mb-2 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0 text-left">
              <AlertDialogTitle>
                {definitivo ? "Excluir contrato de repasse?" : "Pedir a exclusão deste contrato?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {definitivo ? (
                  <>
                    Sem volta: o <strong>PDF, as taxas e as filiais são apagados</strong>. Fica só o registro
                    no histórico, com a foto dos dados.
                  </>
                ) : (
                  <>
                    O contrato sai do painel e os administradores são avisados para confirmar. Até lá nada é
                    apagado — e ele volta se o pedido for recusado.
                  </>
                )}
              </AlertDialogDescription>
            </div>
          </div>
        </AlertDialogHeader>

        <div className="rounded-lg border border-rose-200 bg-rose-50/50 px-4 py-3 dark:border-rose-900 dark:bg-rose-950/20">
          <p className="text-xs font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-300">Contrato</p>
          <p className="mt-1 break-words text-sm font-bold text-foreground">{contrato.parceiro}</p>
          <p className="font-mono text-xs text-muted-foreground">{contrato.cnpj}</p>
          {pedido && (
            <p className="mt-2 text-xs text-muted-foreground">
              Pedido por <span className="font-medium text-foreground">{pedido.solicitadaPorNome ?? "—"}</span> em{" "}
              {formatarDataHoraBr(pedido.solicitadaEm)}
              {pedido.motivo ? <> — “{pedido.motivo}”</> : null}
            </p>
          )}
        </div>

        {definitivo ? (
          <div className="space-y-1.5">
            <Label htmlFor="rep-confirmar" className="text-xs">
              Para confirmar, digite{" "}
              {porCnpj ? (
                <>
                  o CNPJ: <span className="font-mono text-foreground">{contrato.cnpj}</span>
                </>
              ) : (
                <span className="font-mono text-foreground">EXCLUIR</span>
              )}
            </Label>
            <Input
              id="rep-confirmar"
              value={digitado}
              onChange={(e) => setDigitado(e.target.value)}
              placeholder={porCnpj ? "Digite o CNPJ para liberar a exclusão" : "EXCLUIR"}
              autoComplete="off"
              inputMode={porCnpj ? "numeric" : "text"}
            />
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="rep-motivo-exclusao" className="text-xs">
              Motivo <span className="text-rose-600">*</span>
            </Label>
            <Textarea
              id="rep-motivo-exclusao"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ex.: contrato cadastrado em duplicidade, parceiro errado…"
              rows={2}
              className="resize-none"
            />
            <p className="text-[11px] text-muted-foreground">É o que o administrador lê para decidir sem precisar perguntar.</p>
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={ocupado}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={!podeConfirmar || ocupado}
            onClick={(e) => {
              e.preventDefault();
              confirmar();
            }}
            className="bg-rose-600 hover:bg-rose-700 focus:ring-rose-300"
          >
            {ocupado ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
            {definitivo ? "Excluir definitivamente" : "Pedir exclusão"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
