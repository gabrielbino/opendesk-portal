import { useMemo, useState } from "react";
import { AlertTriangle, Banknote, Calculator, CircleDashed, Lock, PlayCircle, RefreshCw, Target } from "lucide-react";
import { toast } from "sonner";

import KpiGrid from "@/components/KpiGrid";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";
import KpiCard from "@/components/templates/KpiCard";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarCnpj } from "@shared/cnpj";
import { formatarDataHoraBr, hojeSP } from "@shared/datas";
import { mesAnterior, rotuloDoMes, ultimosMeses } from "@shared/repassesApuracao";
import { formatarBRL } from "../contratoTela";
import MemoriaApuracaoModal from "./MemoriaApuracaoModal";
import { SeloApuracao } from "./apuracaoTela";

type Estado = "SC" | "RS" | "Todos";

/**
 * Aba "Apuração" do painel de Repasses: os contratos com vigência no mês escolhido, cada um com o
 * resultado da apuração em vigor. Apurar grava o resultado com a memória inteira; a memória abre ao
 * clicar na linha. Ver docs/repasses-handoff.md.
 */
export default function ApuracaoPainel({ estado, podeEditar }: { estado: Estado; podeEditar: boolean }) {
  const hoje = hojeSP();
  const meses = useMemo(() => ultimosMeses(hoje, 18), [hoje]);
  const [mes, setMes] = useState(() => mesAnterior(hoje));
  const [aberta, setAberta] = useState<number | null>(null);
  const [emLote, setEmLote] = useState<{ feitos: number; total: number } | null>(null);

  const utils = trpc.useUtils();
  const lista = trpc.repasses.apuracoesDoMes.useQuery({ mes }, { refetchOnWindowFocus: false });
  const apurar = trpc.repasses.apurar.useMutation();

  const linhas = useMemo(
    () => (lista.data ?? []).filter((l) => estado === "Todos" || l.estado === estado),
    [lista.data, estado],
  );

  const kpis = useMemo(() => {
    const apuradas = linhas.filter((l) => l.apuracao);
    const devidas = apuradas.filter((l) => l.apuracao!.status === "devido");
    return {
      total: devidas.reduce((s, l) => s + l.apuracao!.total, 0),
      devidos: devidas.length,
      semRepasse: apuradas.filter((l) => l.apuracao!.status === "zero").length,
      aApurar: linhas.length - apuradas.length,
      fechadas: apuradas.filter((l) => l.apuracao!.fechadaEm).length,
    };
  }, [linhas]);

  const apurarUm = async (contratoId: number) => {
    try {
      const r = await apurar.mutateAsync({ contratoId, mes });
      await utils.repasses.apuracoesDoMes.invalidate({ mes });
      return r.id;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível apurar.");
      return null;
    }
  };

  /* Um contrato por vez, com progresso: cada um faz ~10 chamadas ao ERP. */
  const apurarTodos = async () => {
    const alvo = linhas.filter((l) => !l.apuracao?.fechadaEm);
    setEmLote({ feitos: 0, total: alvo.length });
    let falhas = 0;
    for (let i = 0; i < alvo.length; i++) {
      if ((await apurarUm(alvo[i].contratoId)) == null) falhas++;
      setEmLote({ feitos: i + 1, total: alvo.length });
    }
    setEmLote(null);
    if (falhas === 0) toast.success(`${contar(alvo.length, "contrato apurado", "contratos apurados")}.`);
  };

  const ocupado = emLote != null || apurar.isPending;
  const carregando = lista.isLoading;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Mês</span>
          <Select value={mes} onValueChange={setMes}>
            <SelectTrigger className="h-9 w-40" aria-label="Mês da apuração">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {meses.map((m) => (
                <SelectItem key={m} value={m}>
                  {rotuloDoMes(m)}
                  {m === meses[0] ? " (em andamento)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {podeEditar && linhas.length > 0 && (
          <Button size="sm" className="gap-1.5 bg-sky-600 text-white hover:bg-sky-700" disabled={ocupado} onClick={apurarTodos}>
            <PlayCircle className="h-4 w-4" />
            {emLote ? `Apurando ${emLote.feitos + 1} de ${emLote.total}…` : "Apurar todos"}
          </Button>
        )}
      </div>

      <KpiGrid cols={4}>
        <KpiCard
          title="A repassar"
          value={carregando ? "—" : formatarBRL(kpis.total)}
          loading={carregando}
          icon={<Banknote className="h-4 w-4" />}
          iconColor="text-emerald-500"
          sublabel={contar(kpis.devidos, "contrato com repasse", "contratos com repasse")}
          valueClassName="tabular-nums text-emerald-700 dark:text-emerald-400"
          tooltip="Soma das apurações devidas no mês (o que a indústria paga fica fora)."
        />
        <KpiCard
          title="Objetivo não atingido"
          value={carregando ? "—" : kpis.semRepasse}
          loading={carregando}
          icon={<Target className="h-4 w-4" />}
          iconColor="text-slate-500"
          sublabel="apurados sem repasse"
          valueClassName="tabular-nums"
        />
        <KpiCard
          title="A apurar"
          value={carregando ? "—" : kpis.aApurar}
          loading={carregando}
          icon={<CircleDashed className="h-4 w-4" />}
          iconColor="text-amber-500"
          tone={kpis.aApurar > 0 ? "warning" : "default"}
          sublabel="contratos sem apuração no mês"
          valueClassName="tabular-nums"
        />
        <KpiCard
          title="Fechados"
          value={carregando ? "—" : `${kpis.fechadas} de ${linhas.length}`}
          loading={carregando}
          icon={<Lock className="h-4 w-4" />}
          iconColor="text-sky-500"
          sublabel="períodos com apuração definitiva"
          valueClassName="tabular-nums"
        />
      </KpiGrid>

      {carregando ? (
        <div className="space-y-2 rounded-xl border border-border bg-card p-4" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : lista.error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          <p className="font-semibold">Não foi possível carregar as apurações.</p>
          <p className="mt-1 text-xs">{lista.error.message}</p>
        </div>
      ) : linhas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Nenhum contrato com regras estruturadas tem vigência em {rotuloDoMes(mes)}.
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card">
          <div className="flex items-baseline justify-between gap-2 px-4 py-3">
            <p className="text-sm font-semibold text-foreground">
              Apuração de {rotuloDoMes(mes)} · {contar(linhas.length, "contrato", "contratos")}
            </p>
            <p className="hidden text-xs text-muted-foreground sm:block">Clique na linha para abrir a memória de cálculo.</p>
          </div>
          <div className={cn(DATA_TABLE_SHELL, "max-h-[65vh] rounded-none border-x-0 border-b-0")}>
            <table className={DATA_TABLE_EL}>
              <thead className="sticky top-0 z-30">
                <tr className={DATA_TABLE_HEAD_ROW}>
                  {["Contrato", "Período", "Meta", "Repasse", "Situação", "Atenção", "Apurado", ""].map((h, i) => (
                    <th
                      key={i}
                      className={cn(
                        "whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide",
                        (h === "Meta" || h === "Repasse") && "text-right",
                      )}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhas.map((l, i) => {
                  const a = l.apuracao;
                  const atencao = (a?.ambiguos ?? 0) + (a?.avisos ?? 0);
                  return (
                    <tr
                      key={l.contratoId}
                      className={cn(
                        "border-b border-border text-sm transition-colors",
                        i % 2 ? "bg-slate-50/70 dark:bg-muted/20" : "bg-card",
                        a && "cursor-pointer hover:bg-sky-50 dark:hover:bg-sky-950/30",
                      )}
                      onClick={a ? () => setAberta(a.id) : undefined}
                    >
                      <td className="max-w-[18rem] px-3 py-2.5">
                        <p className="truncate font-medium text-foreground" title={l.parceiro}>
                          {l.parceiro}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {formatarCnpj(l.cnpj)} · {l.estado}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-foreground">
                        {l.periodo.rotulo}
                        {!l.encerrado && <span className="ml-1.5 text-[11px] text-amber-700 dark:text-amber-400">em andamento</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{a ? formatarBRL(a.meta) : "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">
                        {a ? formatarBRL(a.total) : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <SeloApuracao status={a?.status ?? null} />
                          {a?.fechadaEm && <Lock className="h-3.5 w-3.5 text-sky-600" aria-label="Período fechado" />}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {a && atencao > 0 ? (
                          <span
                            className="inline-flex items-center gap-1 text-xs text-amber-800 dark:text-amber-300"
                            title={`${contar(a.ambiguos, "leitura ambígua", "leituras ambíguas")} · ${contar(a.avisos, "aviso", "avisos")}`}
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {atencao}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground">
                        {a ? `${a.apuradoPorNome ?? "—"} · ${formatarDataHoraBr(a.apuradoEm)}` : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-1">
                          {a && (
                            <Button size="sm" variant="ghost" className="h-8 gap-1.5" onClick={() => setAberta(a.id)}>
                              <Calculator className="h-3.5 w-3.5" />
                              Memória
                            </Button>
                          )}
                          {podeEditar && !a?.fechadaEm && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 gap-1.5"
                              disabled={ocupado}
                              onClick={async () => {
                                const id = await apurarUm(l.contratoId);
                                if (id != null) setAberta(id);
                              }}
                            >
                              <RefreshCw className={cn("h-3.5 w-3.5", apurar.isPending && apurar.variables?.contratoId === l.contratoId && "animate-spin")} />
                              {a ? "Reapurar" : "Apurar"}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <MemoriaApuracaoModal
        id={aberta}
        onClose={() => setAberta(null)}
        onTrocar={setAberta}
        podeEditar={podeEditar}
        onReapurar={async (contratoId) => {
          const id = await apurarUm(contratoId);
          if (id != null) setAberta(id);
        }}
        ocupado={ocupado}
      />
    </div>
  );
}
