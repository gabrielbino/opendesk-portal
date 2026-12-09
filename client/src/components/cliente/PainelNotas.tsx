import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarDays, Download, FileCode2, FileText, FilterX, Tag } from "lucide-react";

import ConferirNaSefaz from "@/components/cliente/ConferirNaSefaz";
import ContatoWhatsApp from "@/components/cliente/ContatoWhatsApp";
import { DataTablePagination } from "@/components/DataTablePagination";
import IntervaloDataFilter from "@/components/IntervaloDataFilter";
import MultiSelectFilter from "@/components/MultiSelectFilter";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { baixarBase64, baixarTexto } from "@/lib/baixarArquivo";
import { contar } from "@/lib/plural";
import { trpcCliente } from "@/lib/trpcCliente";
import { cn } from "@/lib/utils";
import { formatarDataBr, hojeSP, inicioDoDia, somarDias } from "@shared/datas";
import {
  JANELA_NOTAS_DIAS,
  PRESETS_PERIODO_NOTAS,
  ROTULO_SITUACAO_NOTA,
  periodoDasNotas,
  type SituacaoNota,
} from "@shared/portalClienteFinanceiro";
import { INTERVALO_VAZIO, temIntervalo, type IntervaloData } from "@shared/suporteFiltros";
import { mesDoDia, rotuloDoMes } from "./mesesFiltro";

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const POR_PAGINA = 20;

const ESTILO_SITUACAO: Record<SituacaoNota, { filete: string; selo: string }> = {
  emitida: {
    filete: "border-l-emerald-500",
    selo: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
  },
  cancelada: { filete: "border-l-slate-400", selo: "bg-muted text-muted-foreground" },
};

/** Download em andamento: qual nota e qual documento, para só aquele botão mostrar "Baixando…". */
type Baixando = { chave: string; documento: "xml" | "danfe" } | null;
const ORDEM_SITUACAO = Object.keys(ESTILO_SITUACAO) as SituacaoNota[];

function alternar(conjunto: Set<string>, valor: string): Set<string> {
  const novo = new Set(conjunto);
  if (novo.has(valor)) novo.delete(valor);
  else novo.add(valor);
  return novo;
}

/**
 * Notas fiscais da loja no período, com o download da DANFE (PDF) e do XML autorizado. Período no componente de
 * intervalo do projeto (atalhos 7/30/60 dias + calendário travado na janela); filtro vazio = a janela
 * inteira. Situação, mês e número no filtro multi-seleção.
 */
export default function PainelNotas({
  cnpj,
  loja,
}: {
  cnpj: string;
  /** Nome da loja, para a mensagem pronta do contato pelo WhatsApp. */
  loja: string;
}) {
  const [intervalo, setIntervalo] = useState<IntervaloData>(INTERVALO_VAZIO);
  const [situacoes, setSituacoes] = useState<Set<string>>(new Set());
  const [meses, setMeses] = useState<Set<string>>(new Set());
  const [notasMarcadas, setNotasMarcadas] = useState<Set<string>>(new Set());
  const [pagina, setPagina] = useState(1);
  const [baixando, setBaixando] = useState<Baixando>(null);

  const hoje = hojeSP();
  const periodo = useMemo(() => periodoDasNotas(intervalo, hoje), [intervalo, hoje]);
  const notas = trpcCliente.financeiro.notas.useQuery({ cnpj, ...periodo }, { staleTime: 60_000 });
  const xml = trpcCliente.financeiro.xml.useMutation({
    onSuccess: (r) => baixarTexto(r.conteudo, r.nome, "application/xml"),
    onError: (e) => toast.error(e.message),
    onSettled: () => setBaixando(null),
  });
  const danfe = trpcCliente.financeiro.danfePdf.useMutation({
    onSuccess: (r) => baixarBase64(r.base64, r.nome, "application/pdf"),
    onError: (e) => toast.error(e.message),
    onSettled: () => setBaixando(null),
  });
  const baixar = (chave: string, documento: "xml" | "danfe") => {
    setBaixando({ chave, documento });
    if (documento === "xml") xml.mutate({ cnpj, chave });
    else danfe.mutate({ cnpj, chave });
  };
  const estaBaixando = (chave: string, documento: "xml" | "danfe") =>
    baixando?.chave === chave && baixando.documento === documento;

  const lista = notas.data ?? [];
  const chave = (n: { serie: string; numero: number }) => `${n.serie}-${n.numero}`;

  const opcoes = useMemo(() => {
    const porSituacao = new Map<SituacaoNota, number>();
    const porMes = new Map<string, number>();
    for (const n of lista) {
      porSituacao.set(n.situacao, (porSituacao.get(n.situacao) ?? 0) + 1);
      const mes = mesDoDia(n.emissao);
      if (mes) porMes.set(mes, (porMes.get(mes) ?? 0) + 1);
    }
    return {
      situacoes: ORDEM_SITUACAO.filter((s) => porSituacao.has(s)).map((s) => ({
        value: s,
        label: ROTULO_SITUACAO_NOTA[s],
        hint: String(porSituacao.get(s)),
      })),
      meses: Array.from(porMes.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([mes, n]) => ({ value: mes, label: rotuloDoMes(mes), hint: String(n) })),
      /* Duas linhas: o número inteiro em cima, série/emissão/valor embaixo — numa linha só, truncava. */
      notas: lista.map((n) => ({
        value: chave(n),
        label: `NF ${n.numero}`,
        detalhe: `Série ${n.serie} · emitida ${formatarDataBr(n.emissao)} · ${BRL.format(n.valor)}`,
      })),
    };
  }, [lista]);

  const visiveis = useMemo(
    () =>
      lista.filter(
        (n) =>
          (situacoes.size === 0 || situacoes.has(n.situacao)) &&
          (meses.size === 0 || meses.has(mesDoDia(n.emissao) ?? "")) &&
          (notasMarcadas.size === 0 || notasMarcadas.has(chave(n))),
      ),
    [lista, situacoes, meses, notasMarcadas],
  );

  const totalVisivel = visiveis.reduce((s, n) => s + n.valor, 0);
  const temFiltro = temIntervalo(intervalo) || situacoes.size > 0 || meses.size > 0 || notasMarcadas.size > 0;
  const pagina0 = visiveis.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const mudar = (fn: (s: Set<string>) => void) => (s: Set<string>) => {
    fn(s);
    setPagina(1);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <IntervaloDataFilter
            valor={intervalo}
            onChange={(v) => {
              /* Outro período, outras notas: mês e nota marcados podem nem existir nele. */
              setIntervalo(v);
              setMeses(new Set());
              setNotasMarcadas(new Set());
              setPagina(1);
            }}
            label={`Últimos ${JANELA_NOTAS_DIAS} dias`}
            presets={PRESETS_PERIODO_NOTAS}
            minDate={new Date(inicioDoDia(somarDias(hoje, -JANELA_NOTAS_DIAS)))}
            maxDate={new Date()}
            triggerClassName="w-full sm:w-[180px]"
          />
          <MultiSelectFilter
            icon={<Tag className="h-3.5 w-3.5" />}
            label="Situação"
            pluralize={(n) => contar(n, "situação", "situações")}
            options={opcoes.situacoes}
            selected={situacoes}
            onToggle={(v) => mudar(setSituacoes)(alternar(situacoes, v))}
            onClear={() => mudar(setSituacoes)(new Set())}
            align="start"
            triggerClassName="w-full sm:w-[150px]"
          />
          <MultiSelectFilter
            icon={<CalendarDays className="h-3.5 w-3.5" />}
            label="Mês"
            pluralize={(n) => contar(n, "mês", "meses")}
            options={opcoes.meses}
            selected={meses}
            onToggle={(v) => mudar(setMeses)(alternar(meses, v))}
            onClear={() => mudar(setMeses)(new Set())}
            align="start"
            triggerClassName="w-full sm:w-[140px]"
            emptyLabel="Nenhum mês."
          />
          <MultiSelectFilter
            icon={<FileCode2 className="h-3.5 w-3.5" />}
            label="Nota fiscal"
            pluralize={(n) => contar(n, "nota", "notas")}
            options={opcoes.notas}
            selected={notasMarcadas}
            onToggle={(v) => mudar(setNotasMarcadas)(alternar(notasMarcadas, v))}
            onClear={() => mudar(setNotasMarcadas)(new Set())}
            align="start"
            triggerClassName="w-full sm:w-[160px]"
            contentClassName="w-[min(22rem,calc(100vw-2rem))]"
            searchPlaceholder="Número da nota…"
            emptyLabel="Nenhuma nota."
          />
          {temFiltro && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs text-muted-foreground"
              onClick={() => {
                setIntervalo(INTERVALO_VAZIO);
                setSituacoes(new Set());
                setMeses(new Set());
                setNotasMarcadas(new Set());
                setPagina(1);
              }}
            >
              <FilterX className="h-3.5 w-3.5" />
              Limpar filtros
            </Button>
          )}
        </div>
        {notas.data && (
          <p className="text-xs text-muted-foreground tabular-nums lg:ml-auto">
            {contar(visiveis.length, "nota", "notas")} · {BRL.format(totalVisivel)}
          </p>
        )}
      </div>

      {notas.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : notas.error ? (
        <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">{notas.error.message}</p>
      ) : visiveis.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          <FileCode2 className="mx-auto mb-2 h-6 w-6" />
          {lista.length === 0 ? "Nenhuma nota fiscal neste período." : "Nenhuma nota com estes filtros."}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <ul className="divide-y divide-border">
            {pagina0.map((n) => {
              const estilo = ESTILO_SITUACAO[n.situacao];
              return (
                <li
                  key={chave(n)}
                  className={cn(
                    "grid grid-cols-2 items-center gap-x-3 gap-y-2 border-l-4 p-4 sm:grid-cols-[8rem_1fr_9rem_auto_auto]",
                    estilo.filete,
                  )}
                >
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Emissão</p>
                    <p className="font-semibold tabular-nums">{formatarDataBr(n.emissao)}</p>
                  </div>
                  <div className="text-right sm:order-3 sm:text-left">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Valor</p>
                    <p className="text-lg font-bold tabular-nums leading-tight">{BRL.format(n.valor)}</p>
                  </div>
                  <div className="min-w-0 sm:order-2">
                    <p className="truncate text-sm font-medium">Nota fiscal {n.numero}</p>
                    <p className="truncate text-xs text-muted-foreground">Série {n.serie}</p>
                  </div>
                  <div className="sm:order-4 sm:text-right">
                    <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-medium", estilo.selo)}>
                      {n.rotuloSituacao}
                    </span>
                  </div>
                  <div className="col-span-2 flex flex-wrap items-center justify-end gap-2 sm:order-5 sm:col-span-1">
                    {n.chave && <ConferirNaSefaz chave={n.chave} numero={n.numero} />}
                    {n.documentosDisponiveis && n.chave ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={baixando?.chave === n.chave}
                          onClick={() => baixar(n.chave!, "danfe")}
                        >
                          <FileText className="h-4 w-4" />
                          {estaBaixando(n.chave, "danfe") ? "Gerando..." : "DANFE"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={baixando?.chave === n.chave}
                          onClick={() => baixar(n.chave!, "xml")}
                        >
                          <Download className="h-4 w-4" />
                          {estaBaixando(n.chave, "xml") ? "Baixando..." : "XML"}
                        </Button>
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {n.situacao === "cancelada" ? "Nota cancelada" : "Documentos indisponíveis"}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <DataTablePagination
            page={pagina}
            pageSize={POR_PAGINA}
            total={visiveis.length}
            onPageChange={setPagina}
            itemLabel="notas"
          />
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        O portal mostra as notas dos últimos {JANELA_NOTAS_DIAS} dias. Precisa de uma mais antiga?{" "}
        <ContatoWhatsApp motivo="nota-antiga" contexto={{ cnpj, loja }} />
      </p>
    </div>
  );
}
