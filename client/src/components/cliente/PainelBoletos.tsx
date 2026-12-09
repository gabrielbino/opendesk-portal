import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CalendarDays, CheckCircle2, Copy, FileDown, FilterX, Receipt, Tag } from "lucide-react";

import ContatoWhatsApp from "@/components/cliente/ContatoWhatsApp";
import { DataTablePagination } from "@/components/DataTablePagination";
import MultiSelectFilter from "@/components/MultiSelectFilter";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { copiarTexto } from "@/lib/copiarTexto";
import { contar } from "@/lib/plural";
import { trpcCliente } from "@/lib/trpcCliente";
import { cn } from "@/lib/utils";
import { diasEntre, formatarDataBr, hojeSP, type DiaIso } from "@shared/datas";
import type { SituacaoAPagar } from "@shared/portalClienteFinanceiro";
import { mesDoDia, rotuloDoMes } from "./mesesFiltro";

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const POR_PAGINA = 20;

/** O portal só mostra título a pagar: as situações do filtro são estas duas. */
const ROTULO_SITUACAO: Record<SituacaoAPagar, string> = {
  vencido: "Vencido",
  aberto: "A vencer",
};
const ORDEM_SITUACAO = Object.keys(ROTULO_SITUACAO) as SituacaoAPagar[];

function alternar<T>(conjunto: Set<T>, valor: T): Set<T> {
  const novo = new Set(conjunto);
  if (novo.has(valor)) novo.delete(valor);
  else novo.add(valor);
  return novo;
}

/** O filete à esquerda da linha: vermelho no vencido, azul no a vencer. */
const FILETE: Record<SituacaoAPagar, string> = {
  vencido: "border-l-red-500",
  aberto: "border-l-sky-500",
};

/**
 * Quanto falta (ou passou) do vencimento, em palavras — é o que o cliente decide olhando a lista.
 * Vencido em vermelho, vence em até 3 dias em âmbar, o resto neutro.
 */
function prazo(vencimento: DiaIso | null, hoje: DiaIso): { texto: string; classe: string } | null {
  if (!vencimento) return null;
  const dias = diasEntre(hoje, vencimento);
  if (dias < 0) {
    return {
      texto: `Vencido há ${contar(-dias, "dia", "dias")}`,
      classe: "bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300",
    };
  }
  const urgente = "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300";
  if (dias === 0) return { texto: "Vence hoje", classe: urgente };
  if (dias === 1) return { texto: "Vence amanhã", classe: urgente };
  return {
    texto: `Vence em ${dias} dias`,
    classe: dias <= 3 ? urgente : "bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300",
  };
}

/**
 * Boletos A PAGAR da loja (vencidos inclusos), com a linha digitável e o PDF para pagar.
 *
 * A **situação** é controlada pela página (os KPIs do topo a mudam: "Vencidos" abre só os
 * vencidos); título e mês de vencimento são filtros daqui. Os três são o filtro multi-seleção do
 * projeto, e as opções saem de TODOS os títulos — lista que encolhe a cada marcação deixaria o
 * cliente sem como voltar atrás. No filtro de títulos cada opção tem duas linhas (`detalhe`): o
 * título inteiro em cima e a NF, o vencimento e o valor embaixo — numa linha só, o rótulo truncava
 * justamente o número da nota.
 */
export default function PainelBoletos({
  cnpj,
  loja,
  situacoes,
  onSituacoesChange,
}: {
  cnpj: string;
  /** Nome da loja, para a mensagem pronta do contato pelo WhatsApp. */
  loja: string;
  /** Vazio = todas. */
  situacoes: Set<SituacaoAPagar>;
  onSituacoesChange: (s: Set<SituacaoAPagar>) => void;
}) {
  const [titulosMarcados, setTitulosMarcados] = useState<Set<string>>(new Set());
  const [meses, setMeses] = useState<Set<string>>(new Set());
  const [pagina, setPagina] = useState(1);
  const [baixando, setBaixando] = useState<number | null>(null);
  const hoje = hojeSP();

  const titulos = trpcCliente.financeiro.titulos.useQuery({ cnpj }, { staleTime: 60_000 });
  const pdf = trpcCliente.financeiro.boletoPdf.useMutation({
    onSuccess: (r) => baixarBase64(r.base64, r.nome, "application/pdf"),
    onError: (e) => toast.error(e.message),
    onSettled: () => setBaixando(null),
  });

  /* O que vence primeiro no topo: vencidos (mais antigos) e depois os a vencer — na lista e no filtro. */
  const lista = useMemo(
    () => [...(titulos.data ?? [])].sort((a, b) => (a.vencimento ?? "").localeCompare(b.vencimento ?? "")),
    [titulos.data],
  );

  const opcoes = useMemo(() => {
    const porSituacao = new Map<SituacaoAPagar, number>();
    const porMes = new Map<string, number>();
    for (const t of lista) {
      porSituacao.set(t.situacao, (porSituacao.get(t.situacao) ?? 0) + 1);
      const mes = mesDoDia(t.vencimento);
      if (mes) porMes.set(mes, (porMes.get(mes) ?? 0) + 1);
    }
    return {
      situacoes: ORDEM_SITUACAO.filter((s) => porSituacao.has(s)).map((s) => ({
        value: s,
        label: ROTULO_SITUACAO[s],
        hint: String(porSituacao.get(s)),
      })),
      meses: Array.from(porMes.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([mes, n]) => ({ value: mes, label: rotuloDoMes(mes), hint: String(n) })),
      titulos: lista.map((t) => ({
        value: String(t.id),
        label: `Título ${t.documento}`,
        detalhe: [
          t.nota ? `NF ${t.nota.numero}` : "Sem NF",
          `vence ${formatarDataBr(t.vencimento)}`,
          BRL.format(t.saldo),
        ].join(" · "),
      })),
    };
  }, [lista]);

  const visiveis = useMemo(
    () =>
      lista.filter(
        (t) =>
          (situacoes.size === 0 || situacoes.has(t.situacao)) &&
          (titulosMarcados.size === 0 || titulosMarcados.has(String(t.id))) &&
          (meses.size === 0 || meses.has(mesDoDia(t.vencimento) ?? "")),
      ),
    [lista, situacoes, titulosMarcados, meses],
  );

  const totalVisivel = visiveis.reduce((s, t) => s + t.saldo, 0);
  const temFiltro = situacoes.size > 0 || titulosMarcados.size > 0 || meses.size > 0;
  const pagina0 = visiveis.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const irParaPrimeira = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPagina(1);
  };
  const limpar = () => {
    onSituacoesChange(new Set());
    setTitulosMarcados(new Set());
    setMeses(new Set());
    setPagina(1);
  };

  const copiar = async (linha: string) => {
    const ok = await copiarTexto(linha.replace(/\D/g, ""));
    if (ok) toast.success("Código copiado. Cole no app do seu banco para pagar.");
    else toast.error("Não foi possível copiar. Selecione o código e copie manualmente.");
  };

  if (titulos.isLoading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-10 w-full rounded-lg" />
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (titulos.error) {
    return <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">{titulos.error.message}</p>;
  }
  if (lista.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-emerald-300 bg-emerald-50/50 p-8 text-center dark:border-emerald-900 dark:bg-emerald-950/20">
        <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600 dark:text-emerald-400" />
        <p className="mt-2 font-medium">Nenhum boleto em aberto</p>
        <p className="mt-1 text-sm text-muted-foreground">Esta loja não tem títulos a pagar no momento.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <MultiSelectFilter
          icon={<Tag className="h-3.5 w-3.5" />}
          label="Situação"
          pluralize={(n) => contar(n, "situação", "situações")}
          options={opcoes.situacoes}
          selected={situacoes}
          onToggle={(v) => irParaPrimeira(onSituacoesChange)(alternar(situacoes, v as SituacaoAPagar))}
          onClear={() => irParaPrimeira(onSituacoesChange)(new Set())}
          align="start"
          triggerClassName="w-full sm:w-[160px]"
        />
        <MultiSelectFilter
          icon={<CalendarDays className="h-3.5 w-3.5" />}
          label="Vencimento"
          pluralize={(n) => contar(n, "mês", "meses")}
          options={opcoes.meses}
          selected={meses}
          onToggle={(v) => irParaPrimeira(setMeses)(alternar(meses, v))}
          onClear={() => irParaPrimeira(setMeses)(new Set())}
          align="start"
          triggerClassName="w-full sm:w-[160px]"
          emptyLabel="Nenhum mês."
        />
        <MultiSelectFilter
          icon={<Receipt className="h-3.5 w-3.5" />}
          label="Título ou NF"
          pluralize={(n) => contar(n, "título", "títulos")}
          options={opcoes.titulos}
          selected={titulosMarcados}
          onToggle={(v) => irParaPrimeira(setTitulosMarcados)(alternar(titulosMarcados, v))}
          onClear={() => irParaPrimeira(setTitulosMarcados)(new Set())}
          align="start"
          triggerClassName="w-full sm:w-[180px]"
          contentClassName="w-[min(22rem,calc(100vw-2rem))]"
          searchPlaceholder="Número do título ou da nota…"
          emptyLabel="Nenhum título."
        />
        {temFiltro && (
          <Button variant="ghost" size="sm" className="h-8 text-xs text-muted-foreground" onClick={limpar}>
            <FilterX className="h-3.5 w-3.5" />
            Limpar filtros
          </Button>
        )}
        <p className="w-full text-xs text-muted-foreground tabular-nums sm:ml-auto sm:w-auto">
          {contar(visiveis.length, "título", "títulos")} · {BRL.format(totalVisivel)}
        </p>
      </div>

      {visiveis.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          <Receipt className="mx-auto mb-2 h-6 w-6" />
          Nenhum título com estes filtros.
          <div className="mt-3">
            <Button variant="outline" size="sm" onClick={limpar}>
              Limpar filtros
            </Button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <ul className="divide-y divide-border">
            {pagina0.map((t) => {
              const quando = prazo(t.vencimento, hoje);
              return (
                <li key={t.id} className={cn("space-y-3 border-l-4 p-4", FILETE[t.situacao])}>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-[9rem_1fr_9rem_auto] sm:items-center">
                    <div>
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Vencimento</p>
                      <p className="font-semibold tabular-nums">{formatarDataBr(t.vencimento)}</p>
                    </div>
                    <div className="text-right sm:order-3 sm:text-left">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Valor a pagar</p>
                      <p className="text-lg font-bold tabular-nums leading-tight">{BRL.format(t.saldo)}</p>
                    </div>
                    <div className="min-w-0 sm:order-2">
                      <p className="truncate text-sm font-medium">Título {t.documento}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {t.nota ? `Nota fiscal ${t.nota.numero}` : "Sem nota vinculada"}
                        {t.banco && ` · ${t.banco}`}
                      </p>
                    </div>
                    {quando && (
                      <div className="sm:order-4 sm:text-right">
                        <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-medium", quando.classe)}>
                          {quando.texto}
                        </span>
                      </div>
                    )}
                  </div>

                  {t.linhaDigitavel ? (
                    <div className="flex flex-col gap-2 rounded-lg bg-muted/50 p-2.5 lg:flex-row lg:items-center">
                      <code className="min-w-0 flex-1 break-all text-xs tabular-nums sm:text-sm">{t.linhaDigitavel}</code>
                      <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                        <Button size="sm" variant="outline" onClick={() => copiar(t.linhaDigitavel!)}>
                          <Copy className="h-4 w-4" />
                          Copiar código
                        </Button>
                        {t.pdfDisponivel && (
                          <Button
                            size="sm"
                            disabled={baixando === t.id}
                            onClick={() => {
                              setBaixando(t.id);
                              pdf.mutate({ cnpj, codDocumento: t.id });
                            }}
                          >
                            <FileDown className="h-4 w-4" />
                            {baixando === t.id ? "Gerando..." : "Baixar boleto"}
                          </Button>
                        )}
                      </div>
                    </div>
                  ) : t.semBoleto ? (
                    <p className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        Boleto ainda não disponível.{" "}
                        <ContatoWhatsApp
                          motivo="boleto-indisponivel"
                          contexto={{
                            cnpj,
                            loja,
                            titulo: t.documento,
                            notaFiscal: t.nota?.numero != null ? String(t.nota.numero) : null,
                            vencimento: t.vencimento,
                          }}
                        />
                      </span>
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <DataTablePagination
            page={pagina}
            pageSize={POR_PAGINA}
            total={visiveis.length}
            onPageChange={setPagina}
            itemLabel="títulos"
          />
        </div>
      )}
    </div>
  );
}
