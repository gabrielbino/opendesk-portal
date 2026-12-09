import { useEffect, useState } from "react";
import {
  Building2,
  CalendarRange,
  Download,
  ExternalLink,
  FileText,
  History,
  ListChecks,
  MapPin,
  Pencil,
  Percent,
  RotateCcw,
  Scale,
  Trash2,
  Undo2,
} from "lucide-react";

import SegmentedTabs from "@/components/SegmentedTabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarDataBr, formatarDataHoraBr } from "@shared/datas";
import { ROTULO_ACAO_LOG, type AcaoLog } from "@shared/repasses";
import AbaRegras from "./AbaRegras";
import { FAIXA, TituloDaSecao } from "./ContratoFormFields";
import { SeloDoContrato } from "./SituacaoBadge";
import {
  formatarBRL,
  formatarPercentual,
  ROTULO_ESTADO,
  textoDoPrazo,
  urlDoPdf,
  type Contrato,
  type LogContrato,
} from "./contratoTela";

type Aba = "resumo" | "regras" | "condicoes" | "historico" | "pdf";

const ABAS: { value: Aba; label: string; icone: typeof FileText }[] = [
  { value: "resumo", label: "Resumo", icone: ListChecks },
  { value: "regras", label: "Regras", icone: Scale },
  { value: "condicoes", label: "Condições", icone: Percent },
  { value: "historico", label: "Histórico", icone: History },
  { value: "pdf", label: "PDF", icone: FileText },
];

export interface AcoesDoContrato {
  onEditar?: (c: Contrato) => void;
  onRenovar?: (c: Contrato) => void;
  onExcluir?: (c: Contrato) => void;
  /** Só admin, em contrato com exclusão pendente. */
  onRestaurar?: (c: Contrato) => void;
  /** Rótulo do botão de excluir: "Excluir" (admin) ou "Pedir exclusão". */
  rotuloExcluir: string;
}

/**
 * Detalhe do contrato em 5 abas — Resumo · Regras · Condições · Histórico · PDF — com o cabeçalho fixo
 * (parceiro, CNPJ, situação) e as ações no rodapé, conforme a permissão de quem abre.
 */
export default function ContratoDetalheModal({
  contrato,
  onClose,
  acoes,
}: {
  contrato: Contrato | null;
  onClose: () => void;
  acoes: AcoesDoContrato;
}) {
  const [aba, setAba] = useState<Aba>("resumo");
  useEffect(() => setAba("resumo"), [contrato?.id]);

  if (!contrato || contrato.id == null) return null;
  const pendente = Boolean(contrato.exclusaoPendente);
  /* Aba PDF só existe com arquivo guardado — aba vazia é pior que aba ausente. */
  const abas = ABAS.filter((a) => a.value !== "pdf" || contrato.temPdf);
  const abaAtiva = abas.some((a) => a.value === aba) ? aba : "resumo";

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onClose()}>
      <DialogContent
        padded={false}
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-3xl"
      >
        <div className={cn("shrink-0 border-b bg-card py-4 pr-10 sm:pr-12", FAIXA)}>
          <div className="flex flex-wrap items-center gap-2">
            <SeloDoContrato contrato={contrato} />
            {contrato.apelidoInterno && (
              <Badge variant="outline" className="font-mono text-[10px]">
                {contrato.apelidoInterno}
              </Badge>
            )}
          </div>
          <DialogTitle className="mt-1.5 break-words text-base leading-snug sm:text-lg">
            {contrato.parceiro}
          </DialogTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <span className="font-mono">{contrato.cnpj}</span> · {contrato.estado} · {contrato.grupo}
          </p>
        </div>
        <DialogHeader className="sr-only">
          <DialogDescription>Resumo, regras, condições, histórico e PDF do contrato de repasse</DialogDescription>
        </DialogHeader>

        <div className={cn("shrink-0 border-b bg-card py-2", FAIXA)}>
          <SegmentedTabs
            value={abaAtiva}
            onValueChange={(v) => setAba(v as Aba)}
            className="sm:max-w-lg"
            options={abas.map(({ value, label, icone: Icone }) => ({
              value,
              label,
              icon: <Icone className="mr-1.5 hidden h-3.5 w-3.5 sm:inline" />,
            }))}
          />
        </div>

        <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain">
          {abaAtiva === "resumo" && <AbaResumo contrato={contrato} />}
          {abaAtiva === "regras" && <AbaRegras contratoId={contrato.id} />}
          {abaAtiva === "condicoes" && <AbaCondicoes contrato={contrato} />}
          {abaAtiva === "historico" && <AbaHistorico contratoId={contrato.id} />}
          {abaAtiva === "pdf" && <AbaPdf contrato={contrato} />}
        </div>

        <div className={cn("flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-muted/30 py-3", FAIXA)}>
          {pendente ? (
            <>
              {acoes.onRestaurar && (
                <Button variant="outline" onClick={() => acoes.onRestaurar!(contrato)}>
                  <Undo2 className="mr-2 h-4 w-4" />
                  Restaurar
                </Button>
              )}
              {acoes.onExcluir && (
                <Button className="bg-rose-600 text-white hover:bg-rose-700" onClick={() => acoes.onExcluir!(contrato)}>
                  <Trash2 className="mr-2 h-4 w-4" />
                  Confirmar exclusão
                </Button>
              )}
            </>
          ) : (
            <>
              {acoes.onExcluir && (
                <Button
                  variant="ghost"
                  className="mr-auto text-rose-700 hover:bg-rose-50 hover:text-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
                  onClick={() => acoes.onExcluir!(contrato)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {acoes.rotuloExcluir}
                </Button>
              )}
              {acoes.onRenovar && (
                <Button variant="outline" onClick={() => acoes.onRenovar!(contrato)}>
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Atualizar
                </Button>
              )}
              {acoes.onEditar && (
                <Button className="bg-sky-600 text-white hover:bg-sky-700" onClick={() => acoes.onEditar!(contrato)}>
                  <Pencil className="mr-2 h-4 w-4" />
                  Editar
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Indicador({ rotulo, valor, detalhe, tom }: { rotulo: string; valor: string; detalhe?: string; tom?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{rotulo}</p>
      <p className="mt-0.5 truncate text-sm font-bold tabular-nums text-foreground" title={valor}>
        {valor}
      </p>
      {detalhe && <p className={cn("text-[11px] font-medium", tom ?? "text-muted-foreground")}>{detalhe}</p>}
    </div>
  );
}

const TOM_DO_PRAZO = {
  Vigente: "text-emerald-700 dark:text-emerald-400",
  "A vencer": "text-amber-700 dark:text-amber-400",
  Vencido: "text-rose-700 dark:text-rose-400",
} as const;

function AbaResumo({ contrato }: { contrato: Contrato }) {
  return (
    <>
      <div className={cn("grid grid-cols-2 gap-4 py-4 sm:grid-cols-4", FAIXA)}>
        <Indicador
          rotulo="Vigência"
          valor={`${formatarDataBr(contrato.vigenciaInicio)} → ${formatarDataBr(contrato.vigenciaFim)}`}
          detalhe={contrato.diasParaVencer != null ? textoDoPrazo(contrato.diasParaVencer) : undefined}
          tom={contrato.situacao ? TOM_DO_PRAZO[contrato.situacao] : undefined}
        />
        <Indicador
          rotulo="Gatilho mensal"
          valor={formatarBRL(contrato.gatilhoMensal)}
          detalhe={`≈ ${formatarBRL(contrato.gatilhoMensal * 12)}/ano`}
        />
        <Indicador rotulo="Taxas" valor={contar(contrato.taxasRepasse.length, "faixa", "faixas")} />
        <Indicador rotulo="Filiais" valor={contar(contrato.filiais.length, "filial", "filiais")} />
      </div>
      <section>
        <TituloDaSecao icon={Building2}>Escopo e registro</TituloDaSecao>
        <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-2 py-3 text-xs sm:grid-cols-2", FAIXA)}>
          <Par rotulo="Estado" valor={`${ROTULO_ESTADO[contrato.estado]} (${contrato.estado})`} />
          <Par rotulo="Grupo" valor={contrato.grupo} />
          <Par
            rotulo="Cadastrado"
            valor={`${contrato.createdByName ?? "—"} · ${formatarDataHoraBr(contrato.createdAt)}`}
          />
          {contrato.updatedAt && contrato.updatedAt !== contrato.createdAt && (
            <Par
              rotulo="Última alteração"
              valor={`${contrato.updatedByName ?? "—"} · ${formatarDataHoraBr(contrato.updatedAt)}`}
            />
          )}
          <Par
            rotulo="PDF"
            valor={
              contrato.temPdf
                ? contrato.pdfFileName ?? "guardado"
                : contrato.pdfFileName
                  ? `${contrato.pdfFileName} — arquivo não guardado (use Atualizar para anexar)`
                  : "sem PDF (use Atualizar para anexar)"
            }
          />
        </dl>
      </section>
      {contrato.exclusaoPendente && (
        <div className={cn("bg-rose-50/60 py-3 text-xs text-rose-800 dark:bg-rose-950/30 dark:text-rose-200", FAIXA)}>
          <p className="font-semibold">Exclusão pedida</p>
          <p className="mt-0.5">
            Por {contrato.exclusaoPendente.solicitadaPorNome ?? "—"} em{" "}
            {formatarDataHoraBr(contrato.exclusaoPendente.solicitadaEm)}
            {contrato.exclusaoPendente.motivo ? ` — “${contrato.exclusaoPendente.motivo}”` : ""}
          </p>
        </div>
      )}
    </>
  );
}

function Par({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{rotulo}</dt>
      <dd className="break-words font-medium text-foreground">{valor}</dd>
    </div>
  );
}

function AbaCondicoes({ contrato }: { contrato: Contrato }) {
  return (
    <>
      <section>
        <TituloDaSecao icon={Percent}>Taxas de repasse</TituloDaSecao>
        <div className={cn("py-3", FAIXA)}>
          {contrato.taxasRepasse.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhuma taxa cadastrada.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {contrato.taxasRepasse.map((t, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 break-words text-sm text-foreground">{t.categoria}</span>
                  <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-foreground">
                    {formatarPercentual(t.percentual)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      <section>
        <TituloDaSecao icon={MapPin}>Filiais beneficiadas</TituloDaSecao>
        <div className={cn("py-3", FAIXA)}>
          {contrato.filiais.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhuma filial cadastrada.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {contrato.filiais.map((f, i) => (
                <li key={i} className="flex min-w-0 items-center gap-2 rounded-md bg-muted/40 px-3 py-2 text-sm">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate" title={f}>
                    {f}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      <section>
        <TituloDaSecao icon={FileText}>Observações internas</TituloDaSecao>
        <p className={cn("whitespace-pre-wrap py-3 text-sm text-muted-foreground", FAIXA)}>
          {contrato.observacoes || "—"}
        </p>
      </section>
    </>
  );
}

/** Foto dos dados anteriores gravada no histórico (formato do DTO do servidor, lido com cuidado). */
interface FotoAnterior {
  vigenciaInicio?: string;
  vigenciaFim?: string;
  gatilhoMensal?: number;
  taxas?: { categoria: string; percentual: number }[];
}

function AbaHistorico({ contratoId }: { contratoId: number }) {
  const logs = trpc.repasses.getLogs.useQuery({ contratoId });

  if (logs.isLoading) {
    return (
      <div className={cn("space-y-2 py-4", FAIXA)}>
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    );
  }
  if (logs.error) {
    return <p className={cn("py-4 text-xs text-rose-700", FAIXA)}>Não foi possível carregar o histórico: {logs.error.message}</p>;
  }
  if (!logs.data?.length) {
    return (
      <p className={cn("py-6 text-center text-xs text-muted-foreground", FAIXA)}>
        Sem registros ainda — o histórico começou a ser gravado em set/2026; alterações anteriores não ficaram registradas.
      </p>
    );
  }
  return (
    <ol className={cn("space-y-3 py-4", FAIXA)}>
      {logs.data.map((log) => (
        <ItemDoHistorico key={log.id} log={log} />
      ))}
    </ol>
  );
}

function ItemDoHistorico({ log }: { log: LogContrato }) {
  const foto = (log.dadosAnteriores ?? null) as FotoAnterior | null;
  const destrutiva = log.acao === "exclusao" || log.acao === "exclusao_solicitada";
  return (
    <li className="relative border-l-2 border-border pl-4">
      <span
        className={cn(
          "absolute -left-[5px] top-1.5 h-2 w-2 rounded-full",
          destrutiva ? "bg-rose-500" : log.acao === "criacao" ? "bg-emerald-500" : "bg-sky-500",
        )}
      />
      <p className="text-sm font-semibold text-foreground">{ROTULO_ACAO_LOG[log.acao as AcaoLog] ?? log.acao}</p>
      <p className="text-xs text-muted-foreground">
        {log.userName ?? "—"} · {formatarDataHoraBr(log.createdAt)}
      </p>
      {log.motivo && <p className="mt-1 break-words text-xs text-foreground">“{log.motivo}”</p>}
      {foto && (log.acao === "edicao" || log.acao === "atualizacao") && (
        <details className="mt-1.5 text-xs">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Como estava antes</summary>
          <dl className="mt-1.5 space-y-0.5 rounded-md bg-muted/40 px-3 py-2 text-muted-foreground">
            {foto.vigenciaInicio && foto.vigenciaFim && (
              <div className="flex gap-1">
                <CalendarRange className="mt-0.5 h-3 w-3 shrink-0" />
                Vigência {formatarDataBr(foto.vigenciaInicio)} → {formatarDataBr(foto.vigenciaFim)}
              </div>
            )}
            {foto.gatilhoMensal != null && <div>Gatilho {formatarBRL(foto.gatilhoMensal)}</div>}
            {foto.taxas?.length ? (
              <div className="break-words">
                Taxas: {foto.taxas.map((t) => `${t.categoria} ${formatarPercentual(t.percentual)}`).join(" · ")}
              </div>
            ) : null}
          </dl>
        </details>
      )}
    </li>
  );
}

function AbaPdf({ contrato }: { contrato: Contrato }) {
  const id = contrato.id!;
  return (
    <div className={cn("space-y-3 py-4", FAIXA)}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={contrato.pdfFileName ?? undefined}>
          {contrato.pdfFileName}
        </p>
        <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
          <a href={urlDoPdf(id)} target="_blank" rel="noopener">
            <ExternalLink className="h-3.5 w-3.5" />
            Abrir
          </a>
        </Button>
        <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
          <a href={urlDoPdf(id, true)}>
            <Download className="h-3.5 w-3.5" />
            Baixar
          </a>
        </Button>
      </div>
      {/* No celular o visualizador embutido costuma mostrar só a 1ª página — por isso o "Abrir". */}
      <iframe
        title={`PDF do contrato de ${contrato.parceiro}`}
        src={urlDoPdf(id)}
        className="h-[60dvh] w-full rounded-lg border border-border bg-muted"
      />
    </div>
  );
}
