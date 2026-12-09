import { useCallback, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { AlertTriangle, BarChart3, Download, Loader2, RefreshCw } from "lucide-react";

import BarraProgresso from "@/components/BarraProgresso";
import PanelHeader from "@/components/PanelHeader";
import SegmentedTabs from "@/components/SegmentedTabs";
import WizardEtapa from "@/components/WizardEtapa";
import EtapaFabricantes from "@/components/relatorios/EtapaFabricantes";
import EtapaPeriodo from "@/components/relatorios/EtapaPeriodo";
import PainelVendas from "@/components/relatorios/PainelVendas";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { cn } from "@/lib/utils";
import {
  blocosDoPeriodo,
  ETAPAS,
  MAX_LINHAS_EXPORT,
  periodoLivrePara,
  periodoPronto,
  REGIOES,
  type EtapaId,
  type Periodo,
  type RegiaoRelatorio,
  type RelatorioVendas,
} from "@shared/relatoriosVendas";

const CONTEUDO_MEDIO = "mx-auto max-w-3xl";

/** Bate o termo de busca contra nome OU código. Uma função, dois usos: a lista e o "Todos". */
function casaFabricante(f: { nome: string; codigo: number }, q: string): boolean {
  return f.nome.toLowerCase().includes(q) || String(f.codigo).includes(q);
}

/**
 * **Relatórios → Vendas por Fabricante.**
 *
 * Wizard de três etapas (fabricantes → período → relatório) sobre o `WizardEtapa` compartilhado.
 *
 * ⚠️ **A geração é por BLOCOS, conduzida daqui.** A consulta de venda quebra por volume (ver a
 * medição em `shared/relatoriosVendas.ts`), então o período é percorrido em pedaços de poucos dias:
 * cada chamada dura segundos e alimenta uma barra de progresso real, em vez de uma única requisição
 * de um minuto que morreria no timeout do proxy sem nada para mostrar. O servidor guarda os blocos
 * e o `montar` funde tudo no fim.
 */
export default function RelatorioVendasFabricante() {
  const [, setLocation] = useLocation();

  const [etapa, setEtapa] = useState<EtapaId>("fabricantes");
  const [busca, setBusca] = useState("");
  const [selecionados, setSelecionados] = useState<Set<number>>(new Set());
  const [periodo, setPeriodo] = useState<Periodo>({ de: null, ate: null });
  const [regiao, setRegiao] = useState<RegiaoRelatorio>("UNIFICADO");

  const [relatorio, setRelatorio] = useState<RelatorioVendas | null>(null);
  const [progresso, setProgresso] = useState<{ feito: number; total: number } | null>(null);
  const [falhas, setFalhas] = useState<{ de: string; ate: string }[]>([]);

  /**
   * "Hoje", lido a cada render.
   *
   * ⚠️ Era congelado na montagem, quando a regra era "1 ano para trás" — ali o limite andava
   * continuamente e podia invalidar, no meio da escolha, uma data que acabara de ser aceita. Com a
   * regra do **mês corrente** a borda só se move na virada do mês, que é exatamente quando ela DEVE
   * se mover: um painel de gestão à vista fica aberto de um dia para o outro, e um limite congelado
   * em setembro faria a tela aceitar um período que o servidor — que lê o próprio relógio — recusa.
   */
  const agora = Date.now();
  /* Admin escolhe qualquer período; a mesma régua o servidor aplica pela sessão. */
  const periodoLivre = periodoLivrePara(useAuth().user);

  const fabricantesQuery = trpc.relatorios.fabricantes.useQuery(undefined, {
    staleTime: 15 * 60 * 1000,
  });
  const todos = useMemo(() => fabricantesQuery.data ?? [], [fabricantesQuery.data]);

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return todos;
    return todos.filter((f) => casaFabricante(f, termo));
  }, [todos, busca]);

  const escolhidos = useMemo(() => Array.from(selecionados), [selecionados]);

  const alternar = useCallback((codigo: number) => {
    setSelecionados((prev) => {
      const proximo = new Set(prev);
      if (proximo.has(codigo)) proximo.delete(codigo);
      else proximo.add(codigo);
      return proximo;
    });
  }, []);

  /**
   * Marcar e limpar agem sobre o que está **À VISTA** (o resultado da busca), nunca sobre o cadastro
   * inteiro. Com um termo digitado, marcar os 138 fabricantes seria o oposto do que o botão parece
   * prometer ali — e limpar apagaria escolhas que a busca está escondendo, sem o operador ver.
   * Sem busca, "à vista" é a lista toda, que é o caso comum.
   */
  const marcarTodos = useCallback(() => {
    setSelecionados((prev) => new Set([...Array.from(prev), ...filtrados.map((f) => f.codigo)]));
  }, [filtrados]);

  const limpar = useCallback(() => {
    setSelecionados((prev) => {
      const proximo = new Set(prev);
      for (const f of filtrados) proximo.delete(f.codigo);
      return proximo;
    });
  }, [filtrados]);

  const prepararBloco = trpc.relatorios.prepararBloco.useMutation();
  const montar = trpc.relatorios.montar.useMutation();
  const exportar = trpc.relatorios.exportXlsx.useMutation();

  const gerando = progresso !== null;

  /** Percorre os blocos (progresso) e funde no fim. `forcar` ignora o cache do servidor. */
  async function gerar(alvo: RegiaoRelatorio, forcar = false) {
    if (periodo.de == null || periodo.ate == null) return;
    const selecaoParams = { regiao: alvo, fabricantes: escolhidos, de: periodo.de, ate: periodo.ate };
    const blocos = blocosDoPeriodo(periodo.de, periodo.ate);

    setRelatorio(null);
    setFalhas([]);
    setProgresso({ feito: 0, total: blocos.length });

    try {
      for (let i = 0; i < blocos.length; i++) {
        await prepararBloco.mutateAsync({ ...selecaoParams, indice: i, forcar });
        setProgresso({ feito: i + 1, total: blocos.length });
      }
      const r = await montar.mutateAsync(selecaoParams);
      setRelatorio(r.relatorio);
      setFalhas(r.falhas.map((f) => ({ de: f.de, ate: f.ate })));
    } catch (e) {
      toast.error((e as { message?: string })?.message ?? "Não foi possível gerar o relatório.");
    } finally {
      setProgresso(null);
    }
  }

  function avancarParaRelatorio() {
    setEtapa("relatorio");
    void gerar(regiao);
  }

  function trocarRegiao(nova: RegiaoRelatorio) {
    setRegiao(nova);
    /* Os blocos da região já buscada seguem em cache no servidor, então trocar de aba costuma
       responder na hora — inclusive SC e RS depois de ter gerado o Unificado. */
    void gerar(nova);
  }

  async function baixar() {
    if (periodo.de == null || periodo.ate == null) return;
    try {
      const r = await exportar.mutateAsync({
        regiao,
        fabricantes: escolhidos,
        de: periodo.de,
        ate: periodo.ate,
      });
      baixarBase64(r.base64, r.filename);
      toast.success(`Planilha gerada com ${contar(r.linhas, "linha", "linhas")}.`);
    } catch (e) {
      toast.error((e as { message?: string })?.message ?? "Não foi possível gerar a planilha.");
    }
  }

  const linhasDoRelatorio = relatorio?.kpis.linhas ?? 0;
  const exportBloqueado = linhasDoRelatorio > MAX_LINHAS_EXPORT;

  return (
    <div className="min-h-screen w-full bg-[var(--background)]">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/relatorios")}
          backLabel="Relatórios"
          icon={BarChart3}
          color="teal"
          title="Vendas por Fabricante"
          subtitle="Desempenho de venda no mês corrente, por fabricante"
        />

        {/* ── Etapa 1: fabricantes ─────────────────────────────────────────────────────── */}
        {etapa === "fabricantes" && (
          <WizardEtapa
            etapa="fabricantes"
            etapas={ETAPAS}
            descricao="Os marcados sobem para o topo da lista."
            conteudoClassName={CONTEUDO_MEDIO}
            acao={
              <Button
                onClick={() => setEtapa("periodo")}
                disabled={escolhidos.length === 0}
                className="w-full sm:w-auto"
              >
                Continuar
              </Button>
            }
          >
            <EtapaFabricantes
              fabricantes={filtrados}
              carregando={fabricantesQuery.isLoading}
              selecionados={selecionados}
              onToggle={alternar}
              onMarcarTodos={marcarTodos}
              onLimpar={limpar}
              busca={busca}
              onBuscaChange={setBusca}
            />
          </WizardEtapa>
        )}

        {/* ── Etapa 2: período ─────────────────────────────────────────────────────────── */}
        {etapa === "periodo" && (
          <WizardEtapa
            etapa="periodo"
            etapas={ETAPAS}
            descricao={contar(escolhidos.length, "fabricante escolhido", "fabricantes escolhidos")}
            conteudoClassName={CONTEUDO_MEDIO}
            onVoltar={() => setEtapa("fabricantes")}
            acao={
              <Button
                onClick={avancarParaRelatorio}
                disabled={!periodoPronto(periodo, agora, { livre: periodoLivre })}
                className="w-full sm:w-auto"
              >
                Gerar relatório
              </Button>
            }
          >
            <EtapaPeriodo periodo={periodo} onChange={setPeriodo} agora={agora} livre={periodoLivre} />
          </WizardEtapa>
        )}

        {/* ── Etapa 3: o relatório ─────────────────────────────────────────────────────── */}
        {etapa === "relatorio" && (
          <WizardEtapa
            etapa="relatorio"
            etapas={ETAPAS}
            pergunta="Vendas por fabricante"
            descricao={
              <span className="tabular-nums">
                {contar(escolhidos.length, "fabricante", "fabricantes")}
                {relatorio ? ` · ${contar(linhasDoRelatorio, "lançamento", "lançamentos")}` : ""}
              </span>
            }
            onVoltar={() => setEtapa("periodo")}
            voltarLabel="Trocar período"
            acao={
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  variant="outline"
                  onClick={() => void gerar(regiao, true)}
                  disabled={gerando}
                  className="w-full sm:w-auto"
                >
                  <RefreshCw className={cn("mr-1.5 h-4 w-4", gerando && "animate-spin")} />
                  Atualizar
                </Button>
                <Button
                  onClick={() => void baixar()}
                  disabled={!relatorio || gerando || exportar.isPending || exportBloqueado}
                  title={
                    exportBloqueado
                      ? `O detalhe tem ${linhasDoRelatorio.toLocaleString("pt-BR")} linhas e o limite da planilha é ${MAX_LINHAS_EXPORT.toLocaleString("pt-BR")}. Reduza o período ou a lista de fabricantes.`
                      : undefined
                  }
                  className="w-full sm:w-auto"
                >
                  {exportar.isPending ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-1.5 h-4 w-4" />
                  )}
                  Exportar
                </Button>
              </div>
            }
          >
            <div className="space-y-4">
              <SegmentedTabs
                value={regiao}
                onValueChange={(v) => trocarRegiao(v as RegiaoRelatorio)}
                options={REGIOES.map((r) => ({ value: r.valor, label: r.rotulo }))}
              />

              {gerando && (
                <BarraProgresso
                  feito={progresso.feito}
                  total={progresso.total}
                  titulo="Buscando as vendas do período"
                />
              )}

              {!gerando && falhas.length > 0 && (
                <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
                  <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                  <span>
                    A consulta recusou {contar(falhas.length, "dia", "dias")} do período (
                    {falhas.map((f) => f.de).join(", ")}) — os números abaixo não os incluem.
                  </span>
                </p>
              )}

              {!gerando && exportBloqueado && (
                <p className="flex items-start gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                  <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                  <span>
                    O detalhe deste relatório tem{" "}
                    <strong className="tabular-nums">
                      {linhasDoRelatorio.toLocaleString("pt-BR")}
                    </strong>{" "}
                    linhas, acima do limite de{" "}
                    <span className="tabular-nums">
                      {MAX_LINHAS_EXPORT.toLocaleString("pt-BR")}
                    </span>{" "}
                    da planilha. Os números da tela seguem valendo — para exportar, reduza o período
                    ou a lista de fabricantes.
                  </span>
                </p>
              )}

              {relatorio && !gerando && periodo.de != null && periodo.ate != null && (
                <PainelVendas relatorio={relatorio} periodo={{ de: periodo.de, ate: periodo.ate }} />
              )}
              {!relatorio && gerando && <EsqueletoPainel />}
            </div>
          </WizardEtapa>
        )}
      </div>
    </div>
  );
}

function EsqueletoPainel() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-[280px] w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}
