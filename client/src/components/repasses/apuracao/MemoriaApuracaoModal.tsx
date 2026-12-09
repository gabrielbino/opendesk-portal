import { Fragment, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  History,
  Lock,
  Package,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { DataTablePagination } from "@/components/DataTablePagination";
import SegmentedTabs from "@/components/SegmentedTabs";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogCorpo, DialogDescription, DialogRodape, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarCnpj } from "@shared/cnpj";
import { formatarDataBr, formatarDataHoraBr } from "@shared/datas";
import { ROTULO_ORIGEM_POLITICA, type DevolucaoApurada } from "@shared/repassesApuracao";
import { explicarItem, type Ambiguidade, type ItemCompra, type PassoApuracao } from "@shared/repassesRegras";
import NotaContrato, { temConteudo } from "../NotaContrato";
import { formatarBRL, formatarPercentual } from "../contratoTela";
import { SeloApuracao, lojaCurta, rotuloClasse } from "./apuracaoTela";

type Aba = "calculo" | "produtos" | "historico";
const POR_PAGINA = 50;

/**
 * **Memória de cálculo** de uma apuração gravada: o caminho até o valor, passo a passo, cada passo
 * com a conta, a regra e o trecho do contrato de onde ela saiu; as linhas; cada produto com o porquê
 * de ter caído (ou não) numa linha; e o histórico das apurações do período. Tudo sai do que foi
 * GRAVADO (inclusive a foto da regra): a explicação é a da conta que foi feita, não a de hoje.
 */
export default function MemoriaApuracaoModal({
  id,
  onClose,
  onTrocar,
  podeEditar,
  onReapurar,
  ocupado,
}: {
  id: number | null;
  onClose: () => void;
  onTrocar: (id: number) => void;
  podeEditar: boolean;
  onReapurar: (contratoId: number) => Promise<void>;
  ocupado: boolean;
}) {
  const [aba, setAba] = useState<Aba>("calculo");
  const consulta = trpc.repasses.getApuracao.useQuery({ id: id ?? 0 }, { enabled: id != null });
  const utils = trpc.useUtils();
  const confirmacao = useConfirmacao();
  const fechar = trpc.repasses.fecharApuracao.useMutation({
    onSuccess: () => {
      utils.repasses.getApuracao.invalidate();
      utils.repasses.apuracoesDoMes.invalidate();
      toast.success("Período fechado. Devoluções que aparecerem depois abatem no próximo período aberto.");
    },
    onError: (e) => toast.error(e.message),
  });

  useEffect(() => {
    if (id != null) setAba("calculo");
  }, [id]);

  const a = consulta.data;
  const d = a?.dados;
  const r = d?.resultado;

  return (
    <Dialog open={id != null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent padded={false} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-5xl">
        {!a || !d || !r ? (
          <div className="space-y-3 p-6" aria-busy="true">
            <DialogTitle className="sr-only">Memória de cálculo</DialogTitle>
            <DialogDescription className="sr-only">Carregando a apuração.</DialogDescription>
            {consulta.error ? (
              <p className="text-sm text-rose-700">{consulta.error.message}</p>
            ) : (
              Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)
            )}
          </div>
        ) : (
          <>
            {/* Cabeçalho: quem, que período, o resultado. */}
            <div className="shrink-0 border-b bg-card px-4 py-4 pr-10 sm:px-6 sm:pr-12">
              <div className="flex flex-wrap items-center gap-1.5">
                <SeloApuracao status={r.status} />
                {a.fechadaEm ? (
                  <Badge variant="outline" className="gap-1 border-sky-300 text-sky-800 dark:border-sky-800 dark:text-sky-300">
                    <Lock className="h-3 w-3" /> Fechado
                  </Badge>
                ) : d.parcial ? (
                  <Badge variant="outline" className="border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300">
                    Período em andamento
                  </Badge>
                ) : null}
                {!a.vigente && (
                  <Badge variant="outline" className="border-slate-300 text-slate-600">
                    Apuração anterior
                  </Badge>
                )}
              </div>
              <DialogTitle className="mt-1.5 break-words text-base leading-snug sm:text-lg">{a.parceiro}</DialogTitle>
              <DialogDescription className="mt-0.5 text-xs">
                Memória de cálculo de <strong className="text-foreground">{d.periodo.rotulo}</strong> ({formatarDataBr(d.periodo.inicio)} a{" "}
                {formatarDataBr(d.periodo.fim)}) · <span className="font-mono">{formatarCnpj(a.cnpj)}</span>
              </DialogDescription>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                <Numero rotulo="Compras" valor={formatarBRL(r.compras)} />
                <Numero rotulo="Devoluções" valor={r.devolucoes > 0 ? `− ${formatarBRL(r.devolucoes)}` : formatarBRL(0)} tom={r.devolucoes > 0 ? "rose" : undefined} />
                <Numero rotulo="Meta" valor={formatarBRL(r.meta)} />
                <Numero rotulo="Repasse" valor={formatarBRL(r.total)} destaque />
              </dl>
            </div>

            <div className="shrink-0 border-b bg-card px-4 py-2 sm:px-6">
              <SegmentedTabs
                value={aba}
                onValueChange={(v) => setAba(v as Aba)}
                className="sm:max-w-md"
                options={[
                  { value: "calculo", label: "Cálculo", icon: <Calculator className="mr-1.5 h-3.5 w-3.5" /> },
                  { value: "produtos", label: "Produtos", icon: <Package className="mr-1.5 h-3.5 w-3.5" /> },
                  { value: "historico", label: "Histórico", icon: <History className="mr-1.5 h-3.5 w-3.5" /> },
                ]}
              />
            </div>

            <DialogCorpo className="space-y-5 bg-slate-50/50 dark:bg-background">
              {aba === "calculo" && (
                <>
                  <Avisos avisos={d.avisos} />
                  <Leituras leituras={[...r.ambiguosUsados, ...d.leituras]} />
                  <Caminho passos={r.passos} />
                  <Linhas linhas={r.linhas} faixa={r.faixa} />
                </>
              )}
              {aba === "produtos" && <Produtos meses={d.meses} regra={d.regra} devolucoes={d.devolucoes} linhasResultado={r.linhas} />}
              {aba === "historico" && (
                <Historico
                  atual={{ id: a.id, total: r.total, status: r.status, apuradoPorNome: a.apuradoPorNome, apuradoEm: a.apuradoEm }}
                  outros={a.historico}
                  fechada={a.fechadaEm ? { em: a.fechadaEm, por: a.fechadaPorNome } : null}
                  onAbrir={onTrocar}
                />
              )}
            </DialogCorpo>

            <DialogRodape className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-muted-foreground">
                Apurado por {a.apuradoPorNome ?? "—"} em {formatarDataHoraBr(a.apuradoEm)}
                {a.fechadaEm && ` · fechado por ${a.fechadaPorNome ?? "—"} em ${formatarDataHoraBr(a.fechadaEm)}`}
              </p>
              {podeEditar && a.vigente && !a.fechadaEm && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" className="gap-1.5" disabled={ocupado} onClick={() => onReapurar(a.contratoId)}>
                    <RefreshCw className={cn("h-3.5 w-3.5", ocupado && "animate-spin")} /> Reapurar
                  </Button>
                  <Button
                    size="sm"
                    className="gap-1.5 bg-sky-600 text-white hover:bg-sky-700"
                    disabled={!a.encerrado || fechar.isPending}
                    title={a.encerrado ? undefined : "Só dá para fechar depois do último dia do período."}
                    onClick={() =>
                      confirmacao.confirmar({
                        title: `Fechar ${d.periodo.rotulo}?`,
                        description: `${formatarBRL(r.total)} vira a apuração definitiva de ${a.parceiro}. O período não pode mais ser reapurado; devolução que aparecer depois abate no próximo período aberto.`,
                        confirmLabel: "Fechar período",
                        onConfirm: () => fechar.mutateAsync({ id: a.id }),
                      })
                    }
                  >
                    <Lock className="h-3.5 w-3.5" /> Fechar período
                  </Button>
                </div>
              )}
            </DialogRodape>
          </>
        )}
        {confirmacao.dialogo}
      </DialogContent>
    </Dialog>
  );
}

/* ────────────────────────────── Peças ────────────────────────────── */

function Numero({ rotulo, valor, destaque, tom }: { rotulo: string; valor: string; destaque?: boolean; tom?: "rose" }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{rotulo}</dt>
      <dd
        className={cn(
          "truncate tabular-nums",
          destaque ? "text-lg font-bold text-sky-700 dark:text-sky-300" : "text-sm font-semibold text-foreground",
          tom === "rose" && "text-rose-700 dark:text-rose-400",
        )}
      >
        {valor}
      </dd>
    </div>
  );
}

function Secao({ titulo, descricao, children }: { titulo: string; descricao?: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="text-sm font-semibold text-foreground">{titulo}</h3>
      {descricao && <p className="mt-0.5 text-xs text-muted-foreground">{descricao}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Avisos({ avisos }: { avisos: string[] }) {
  if (avisos.length === 0) return null;
  return (
    <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
      {avisos.map((t) => (
        <p key={t} className="flex gap-1.5">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span>{t}</span>
        </p>
      ))}
    </div>
  );
}

/** As leituras ambíguas de que o número depende — fechadas por padrão, com a contagem à vista. */
function Leituras({ leituras }: { leituras: Ambiguidade[] }) {
  const [aberto, setAberto] = useState(false);
  if (leituras.length === 0) return null;
  return (
    <div className="rounded-lg border border-amber-200 bg-card dark:border-amber-900">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs text-amber-900 dark:text-amber-200"
      >
        {aberto ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
        <span>
          Este valor depende de <strong>{contar(leituras.length, "leitura ainda não confirmada", "leituras ainda não confirmadas")}</strong>
          : se a resposta for outra, o número muda.
        </span>
        <span className="ml-auto hidden shrink-0 gap-1 sm:flex">
          {leituras.map((l) => (
            <span key={l.codigo} className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold dark:bg-amber-900/50">
              {l.codigo}
            </span>
          ))}
        </span>
      </button>
      {aberto && (
        <ul className="space-y-2 border-t border-amber-100 px-3 py-2.5 text-xs dark:border-amber-900">
          {leituras.map((l) => (
            <li key={l.codigo}>
              <p className="text-foreground">
                <span className="font-semibold">{l.codigo}:</span> {l.pergunta}
              </p>
              <p className="text-amber-800 dark:text-amber-300">Leitura usada: {l.leitura}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const ICONE_PASSO = {
  ok: { Icone: CheckCircle2, cor: "text-emerald-600 dark:text-emerald-400" },
  barrou: { Icone: XCircle, cor: "text-rose-600 dark:text-rose-400" },
  info: { Icone: Circle, cor: "text-slate-400" },
} as const;

/** Etapas em que o número do passo é o RESULTADO dele (nas outras ele já está na conta). */
const MOSTRA_VALOR = new Set<PassoApuracao["etapa"]>(["meta", "linha", "sem_linha", "resultado"]);

function Caminho({ passos }: { passos: PassoApuracao[] }) {
  return (
    <Secao titulo="Como chegamos ao valor" descricao="Cada passo na ordem da conta, com a regra aplicada. Abra a origem para ver o trecho do contrato.">
      <ol className="relative space-y-0">
        {passos.map((p, i) => (
          <PassoView key={i} passo={p} ultimo={i === passos.length - 1} />
        ))}
      </ol>
    </Secao>
  );
}

function PassoView({ passo: p, ultimo }: { passo: PassoApuracao; ultimo: boolean }) {
  const [origem, setOrigem] = useState(false);
  const { Icone, cor } = ICONE_PASSO[p.situacao];
  const temOrigem = p.nota != null && temConteudo(p.nota);
  const resultado = p.etapa === "resultado";
  return (
    <li className="relative flex gap-3 pb-3">
      {!ultimo && <span className="absolute left-[9px] top-6 h-[calc(100%-1rem)] w-px bg-border" aria-hidden />}
      <Icone className={cn("relative mt-0.5 h-[19px] w-[19px] shrink-0 bg-slate-50 dark:bg-background", cor)} aria-label={p.situacao} />
      <div
        className={cn(
          "min-w-0 flex-1 rounded-lg border bg-card px-3 py-2.5",
          resultado ? "border-sky-300 dark:border-sky-800" : "border-border",
          p.situacao === "barrou" && "border-rose-200 bg-rose-50/40 dark:border-rose-900 dark:bg-rose-950/20",
        )}
      >
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
          <p className={cn("min-w-0 break-words text-sm font-semibold text-foreground", resultado && "text-sky-800 dark:text-sky-300")}>
            {p.titulo}
          </p>
          {p.valor != null && MOSTRA_VALOR.has(p.etapa) && (
            <p className={cn("shrink-0 tabular-nums", resultado ? "text-base font-bold text-sky-700 dark:text-sky-300" : "text-sm font-semibold")}>
              {formatarBRL(p.valor)}
            </p>
          )}
        </div>
        {p.conta && <p className="mt-0.5 break-words text-sm text-foreground/80 tabular-nums">{p.conta}</p>}
        <p className="mt-1 break-words text-xs text-muted-foreground">{p.regra}</p>
        {temOrigem && (
          <div className="mt-1.5">
            <button
              type="button"
              onClick={() => setOrigem((v) => !v)}
              aria-expanded={origem}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
            >
              {origem ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              Origem no contrato
              {p.nota!.ambiguos.map((x) => (
                <span key={x.codigo} className="rounded bg-amber-100 px-1 font-mono text-[10px] text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
                  {x.codigo}
                </span>
              ))}
              {p.nota!.naoConforme && (
                <span className="rounded bg-rose-100 px-1 text-[10px] text-rose-900 dark:bg-rose-900/50 dark:text-rose-200">não conforme</span>
              )}
            </button>
            {origem && (
              <div className="mt-1.5">
                <NotaContrato nota={p.nota!} />
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function Linhas({ linhas, faixa }: { linhas: { rotulo: string; compras: number; devolucoes: number; itens: number; baseSemTeto: number; base: number; percentual: number | null; valor: number; pagoPor: string }[]; faixa: number | null }) {
  if (linhas.length === 0) return null;
  return (
    <Secao titulo="Linhas de repasse" descricao={faixa == null ? "Nenhuma faixa atingida: as linhas mostram a base, sem repasse." : `Percentuais da faixa ${faixa + 1}.`}>
      <div className={cn(DATA_TABLE_SHELL, "max-h-none")}>
        <table className={DATA_TABLE_EL}>
          <thead>
            <tr className={DATA_TABLE_HEAD_ROW}>
              {["Linha", "Itens", "Compras", "Devoluções", "Base", "%", "Repasse"].map((h) => (
                <th key={h} className={cn("whitespace-nowrap px-3 py-2 text-[11px] font-semibold uppercase", h === "Linha" ? "text-left" : "text-right")}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={i} className={cn("border-b border-border text-sm", i % 2 ? "bg-slate-50/70 dark:bg-muted/20" : "bg-card")}>
                <td className="max-w-[16rem] px-3 py-2">
                  <span className="mr-1.5 text-xs text-muted-foreground">{i + 1}.</span>
                  {l.rotulo}
                  {l.pagoPor === "industria" && <span className="ml-1.5 text-[11px] text-muted-foreground">(pago pela indústria)</span>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{l.itens}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatarBRL(l.compras)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-rose-700 dark:text-rose-400">{l.devolucoes ? `− ${formatarBRL(l.devolucoes)}` : "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums" title={l.base !== l.baseSemTeto ? `Limitada pelo teto (sem ele: ${formatarBRL(l.baseSemTeto)})` : undefined}>
                  {formatarBRL(l.base)}
                  {l.base !== l.baseSemTeto && <span className="ml-1 text-[10px] text-amber-700">teto</span>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{l.percentual == null ? "—" : formatarPercentual(l.percentual)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatarBRL(l.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Secao>
  );
}

type FiltroProduto = "todos" | "sem" | "devolucoes" | number;

/** Cada produto, em que linha caiu e por quê. Abrir a linha mostra o caminho pelas linhas do contrato. */
function Produtos({
  meses,
  regra,
  devolucoes,
  linhasResultado,
}: {
  meses: ItemCompra[][];
  regra: { linhas: Parameters<typeof explicarItem>[0] };
  devolucoes: DevolucaoApurada[];
  linhasResultado: { rotulo: string }[];
}) {
  const [filtro, setFiltro] = useState<FiltroProduto>("todos");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [aberto, setAberto] = useState<number | null>(null);

  const itens = useMemo(
    () =>
      meses.flat().map((item, i) => ({ i, item, explicacao: explicarItem(regra.linhas, item) })),
    [meses, regra],
  );
  const devPorProtocolo = useMemo(() => {
    const m = new Map<string, DevolucaoApurada>();
    for (const d of devolucoes) m.set(`${d.protocolo}|${d.codProduto}|${d.valor}`, d);
    return m;
  }, [devolucoes]);

  const contagem = (f: FiltroProduto) =>
    itens.filter(({ item, explicacao }) =>
      f === "todos" ? true : f === "devolucoes" ? item.devolucao > 0 : f === "sem" ? explicacao.linha == null && item.valor > 0 : explicacao.linha === f && item.valor > 0,
    ).length;

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return itens.filter(({ item, explicacao }) => {
      const passa =
        filtro === "todos"
          ? true
          : filtro === "devolucoes"
            ? item.devolucao > 0
            : filtro === "sem"
              ? explicacao.linha == null && item.valor > 0
              : explicacao.linha === filtro && item.valor > 0;
      if (!passa) return false;
      if (!termo) return true;
      return (item.produto?.descricao ?? "").toLowerCase().includes(termo) || String(item.produto?.codigo ?? "").includes(termo);
    });
  }, [itens, filtro, busca]);

  useEffect(() => setPagina(1), [filtro, busca]);
  const pagina0 = filtrados.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  const chips: { valor: FiltroProduto; rotulo: string }[] = [
    { valor: "todos", rotulo: "Todos" },
    ...linhasResultado.map((l, i) => ({ valor: i as FiltroProduto, rotulo: `${i + 1}. ${l.rotulo}` })),
    { valor: "sem", rotulo: "Sem repasse" },
    { valor: "devolucoes", rotulo: "Devoluções" },
  ];

  return (
    <Secao titulo="Produtos" descricao="Compras somadas por loja, produto e política; cada devolução numa linha própria. Clique para ver o caminho pelas linhas do contrato.">
      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar produtos">
          {chips.map((c) => {
            const n = contagem(c.valor);
            const ativo = filtro === c.valor;
            return (
              <button
                key={String(c.valor)}
                type="button"
                aria-pressed={ativo}
                disabled={n === 0 && !ativo}
                onClick={() => setFiltro(c.valor)}
                className={cn(
                  "max-w-full truncate rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:opacity-40",
                  ativo ? "border-sky-700 bg-sky-700 text-white" : "border-border bg-card text-muted-foreground hover:bg-muted",
                )}
              >
                {c.rotulo} <span className="tabular-nums opacity-80">{n}</span>
              </button>
            );
          })}
        </div>
        <div className="relative sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Produto ou código" className="h-8 pl-8 text-sm" />
        </div>

        <div className={cn(DATA_TABLE_SHELL, "max-h-[55vh]")}>
          <table className={DATA_TABLE_EL}>
            <thead className="sticky top-0 z-30">
              <tr className={DATA_TABLE_HEAD_ROW}>
                {["", "Produto", "Loja", "Política", "Categoria", "Compra", "Devolução", "Linha"].map((h, i) => (
                  <th key={i} className={cn("whitespace-nowrap px-2.5 py-2 text-[11px] font-semibold uppercase", h === "Compra" || h === "Devolução" ? "text-right" : "text-left")}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pagina0.map(({ i, item, explicacao }, n) => {
                const ehAberto = aberto === i;
                const dev = item.devolucao > 0 ? devPorProtocolo.get(`${item.protocolo}|${item.produto?.codigo}|${item.devolucao}`) : undefined;
                const linha = explicacao.linha == null ? null : linhasResultado[explicacao.linha]?.rotulo;
                return (
                  <Fragment key={i}>
                    <tr
                      className={cn("cursor-pointer border-b border-border text-xs hover:bg-sky-50 dark:hover:bg-sky-950/30", n % 2 ? "bg-slate-50/70 dark:bg-muted/20" : "bg-card")}
                      onClick={() => setAberto(ehAberto ? null : i)}
                      aria-expanded={ehAberto}
                    >
                      <td className="px-2 py-2 text-muted-foreground">{ehAberto ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}</td>
                      <td className="max-w-[18rem] px-2.5 py-2">
                        <p className="truncate font-medium text-foreground" title={item.produto?.descricao}>
                          {item.produto?.descricao ?? "—"}
                        </p>
                        <p className="font-mono text-[10px] text-muted-foreground">{item.produto?.codigo}</p>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 font-mono text-[11px]" title={formatarCnpj(item.cnpj)}>
                        {lojaCurta(item.cnpj)}
                      </td>
                      <td className="max-w-[12rem] truncate px-2.5 py-2" title={item.politica ?? undefined}>
                        {item.politica ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2">{rotuloClasse(item.classe)}</td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">{item.valor ? formatarBRL(item.valor) : "—"}</td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-rose-700 dark:text-rose-400">
                        {item.devolucao ? `− ${formatarBRL(item.devolucao)}` : "—"}
                      </td>
                      <td className="max-w-[14rem] truncate px-2.5 py-2" title={linha ?? undefined}>
                        {linha ? `${explicacao.linha! + 1}. ${linha}` : <span className="text-muted-foreground">Sem repasse</span>}
                      </td>
                    </tr>
                    {ehAberto && (
                      <tr className="bg-sky-50/50 dark:bg-sky-950/20">
                        <td />
                        <td colSpan={7} className="px-2.5 py-2.5">
                          {dev && (
                            <p className="mb-2 text-xs text-foreground">
                              Devolução protocolo <span className="font-mono">{dev.protocolo}</span>, entrada em {formatarDataBr(dev.entrada)}
                              {dev.motivo && <> · motivo {dev.motivo}</>}. Política {ROTULO_ORIGEM_POLITICA[dev.origemPolitica]}
                              {dev.acertoDe && <> · lançada depois do fechamento de {dev.acertoDe}</>}.
                            </p>
                          )}
                          {explicacao.avaliacoes.length === 0 ? (
                            <p className="text-xs text-muted-foreground">O contrato não tem linhas de repasse.</p>
                          ) : (
                            <ol className="space-y-1">
                              {explicacao.avaliacoes.map((av) => (
                                <li key={av.linha} className="flex gap-1.5 text-xs">
                                  {av.aceita ? (
                                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                  ) : (
                                    <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  )}
                                  <span>
                                    <span className="font-medium">
                                      Linha {av.linha + 1} · {av.rotulo}
                                    </span>
                                    : {av.aceita ? `aceitou (${av.motivo})` : `recusou — ${av.motivo}`}
                                  </span>
                                </li>
                              ))}
                              {explicacao.linha == null && (
                                <li className="pl-5 text-xs text-muted-foreground">Nenhuma linha aceitou: conta para a meta e não gera repasse.</li>
                              )}
                            </ol>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {pagina0.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center text-xs text-muted-foreground">
                    Nenhum item neste filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <DataTablePagination page={pagina} pageSize={POR_PAGINA} total={filtrados.length} onPageChange={setPagina} itemLabel="itens" />
      </div>
    </Secao>
  );
}

function Historico({
  atual,
  outros,
  fechada,
  onAbrir,
}: {
  atual: { id: number; total: number; status: "devido" | "zero" | "suspenso"; apuradoPorNome: string | null; apuradoEm: number };
  outros: { id: number; total: number; status: string; apuradoPorNome: string | null; apuradoEm: number }[];
  fechada: { em: number; por: string | null } | null;
  onAbrir: (id: number) => void;
}) {
  const todas = [atual, ...outros].sort((x, y) => y.apuradoEm - x.apuradoEm);
  return (
    <Secao titulo="Apurações deste período" descricao="Cada apuração fica gravada com a memória e a regra usada. A mais recente é a que vale.">
      {fechada && (
        <p className="mb-2 flex items-center gap-1.5 text-xs text-sky-800 dark:text-sky-300">
          <Lock className="h-3.5 w-3.5" /> Fechado por {fechada.por ?? "—"} em {formatarDataHoraBr(fechada.em)}.
        </p>
      )}
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {todas.map((h, i) => (
          <li key={h.id}>
            <button
              type="button"
              onClick={() => onAbrir(h.id)}
              disabled={h.id === atual.id}
              className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left text-sm hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent"
            >
              <span className="tabular-nums text-foreground">{formatarDataHoraBr(h.apuradoEm)}</span>
              <span className="text-xs text-muted-foreground">{h.apuradoPorNome ?? "—"}</span>
              <span className="ml-auto font-semibold tabular-nums">{formatarBRL(h.total)}</span>
              <SeloApuracao status={h.status as "devido" | "zero" | "suspenso"} />
              {i === 0 && <Badge variant="outline" className="text-[10px]">Vale</Badge>}
              {h.id === atual.id && <Badge className="bg-sky-100 text-[10px] text-sky-800 hover:bg-sky-100">Aberta</Badge>}
            </button>
          </li>
        ))}
      </ul>
    </Secao>
  );
}
