import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { AlertTriangle, CheckCircle2, Download, Factory, FileWarning, Loader2, MessageSquare, Search, X } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/_core/hooks/useAuth";
import KpiGrid from "@/components/KpiGrid";
import PanelHeader from "@/components/PanelHeader";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import AlertaCadastroFiscalModal from "@/components/relatorios/cadastroFiscal/AlertaCadastroFiscalModal";
import ProdutoFiscalModal from "@/components/relatorios/cadastroFiscal/ProdutoFiscalModal";
import ProdutosFiscaisCartoes from "@/components/relatorios/cadastroFiscal/ProdutosFiscaisCartoes";
import ProdutosFiscaisTabela, { type OrdemFiscal } from "@/components/relatorios/cadastroFiscal/ProdutosFiscaisTabela";
import RegrasCadastroFiscalModal from "@/components/relatorios/cadastroFiscal/RegrasCadastroFiscalModal";
import KpiCard from "@/components/templates/KpiCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { descreverAgenda } from "@shared/agenda";
import { casaBusca, textoDaColuna, type ProdutoFiscal } from "@shared/cadastroFiscal";
import { ACTIONS, MODULES, hasPermission } from "@shared/permissions";
import { aplicarFiltrosColuna, type FiltroColunas } from "@shared/tabelaColunas";

/**
 * Relatórios → **Cadastro Fiscal - Produto**: produtos com classe tributária FCIA POP (SC) sem preço
 * de referência da Farmácia Popular, ao vivo da consulta 1040. A lista é pequena (só os errados),
 * então vem inteira e busca/funil/ordem rodam no cliente. Ver docs/relatorios-handoff.md.
 */
const ATUALIZAR_A_CADA_MS = 15 * 60_000;

const ERRO_DEFINITIVO =new Set(["PRECONDITION_FAILED", "FORBIDDEN", "UNAUTHORIZED", "BAD_REQUEST"]);

export default function RelatorioCadastroFiscal() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const podeEditar = hasPermission(user, MODULES.RELATORIOS_CADASTRO_FISCAL, ACTIONS.UPDATE);

  const utils = trpc.useUtils();
  const lista = trpc.cadastroFiscal.listar.useQuery(undefined, {
    staleTime: 60_000,
    /* Atualização automática a cada 15 min (decisão do negócio, out/2026), também com a aba em 2º
       plano — o painel fica aberto o dia todo, e quem volta a ele não pode ler uma lista velha. */
    refetchInterval: ATUALIZAR_A_CADA_MS,
    refetchIntervalInBackground: true,
    /* O React Query repete por padrão 3x (~7s de esqueleto) — inútil para erro que não muda ao
       tentar de novo ("API não configurada", sem permissão). Falha de rede segue com 2 tentativas. */
    retry: (tentativas, erro) => !ERRO_DEFINITIVO.has(erro.data?.code ?? "") && tentativas < 2,
  });
  const [atualizando, setAtualizando] = useState(false);
  const alerta = trpc.cadastroFiscal.alerta.useQuery(undefined, { staleTime: 60_000 });
  const exportar = trpc.cadastroFiscal.exportXlsx.useMutation();

  const [busca, setBusca] = useState("");
  const [filtros, setFiltros] = useState<FiltroColunas>({});
  const [ordem, setOrdem] = useState<OrdemFiscal>({ key: "produto", dir: "asc" });
  const [regrasAberta, setRegrasAberta] = useState(false);
  const [alertaAberto, setAlertaAberto] = useState(false);
  const [produtoAberto, setProdutoAberto] = useState<ProdutoFiscal | null>(null);

  const todas = lista.data?.produtos ?? [];

  const exibidas = useMemo(() => {
    const filtradas = aplicarFiltrosColuna(
      todas.filter((p) => casaBusca(p, busca)),
      filtros,
      textoDaColuna,
    );
    const sinal = ordem.dir === "asc" ? 1 : -1;
    return filtradas.sort((a, b) => {
      const va = ordem.key === "codigo" ? a.codigo : ordem.key === "prcRefFcia" ? (a.prcRefFcia ?? -1) : textoDaColuna(a, ordem.key);
      const vb = ordem.key === "codigo" ? b.codigo : ordem.key === "prcRefFcia" ? (b.prcRefFcia ?? -1) : textoDaColuna(b, ordem.key);
      const d = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "pt-BR", { numeric: true });
      return d * sinal || a.codigo - b.codigo;
    });
  }, [todas, busca, filtros, ordem]);

  const fabricantes = useMemo(() => new Set(todas.map((p) => p.fabricante ?? "")).size, [todas]);

  function ordenar(key: string) {
    setOrdem((o) => (o.key === key ? { key, dir: o.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  }

  /** Atualizar = ignorar o cache do servidor (60s): quem acabou de corrigir o ERP quer ver o produto sair. */
  async function atualizar() {
    setAtualizando(true);
    try {
      const dados = await utils.cadastroFiscal.listar.fetch({ forcar: true }, { staleTime: 0 });
      utils.cadastroFiscal.listar.setData(undefined, dados);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao atualizar.");
    } finally {
      setAtualizando(false);
    }
  }

  async function baixar() {
    const recortado = exibidas.length !== todas.length;
    try {
      const r = await exportar.mutateAsync({ codigos: recortado ? exibidas.map((p) => p.codigo) : undefined });
      baixarBase64(r.base64, r.filename);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao exportar.");
    }
  }

  const carregando = lista.isLoading;
  const qtd = todas.length;
  const cfg = alerta.data;

  return (
    <div className="min-h-screen bg-slate-50">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/relatorios")}
          icon={FileWarning}
          title="Cadastro Fiscal - Produto"
          subtitle="Produtos FCIA POP sem preço de referência da Farmácia Popular (SC)"
          color="amber"
          actions={
            <div className="flex items-center gap-1">
              {podeEditar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="rounded-lg text-muted-foreground hover:text-foreground"
                  onClick={() => setAlertaAberto(true)}
                  title="Configurar o alerta por WhatsApp"
                >
                  <MessageSquare className="mr-1 h-4 w-4" />
                  <span className="hidden text-xs sm:inline">Alerta</span>
                </Button>
              )}
              <PanelHeaderActions
                ultimaAtualizacaoMs={lista.data?.atualizadoEm}
                onAtualizar={atualizar}
                atualizando={atualizando || lista.isFetching}
                onRegras={() => setRegrasAberta(true)}
              />
            </div>
          }
        />

        <RegrasCadastroFiscalModal open={regrasAberta} onOpenChange={setRegrasAberta} />
        <ProdutoFiscalModal
          produto={produtoAberto}
          lista={exibidas}
          onTrocar={setProdutoAberto}
          onFechar={() => setProdutoAberto(null)}
        />
        {podeEditar && <AlertaCadastroFiscalModal open={alertaAberto} onOpenChange={setAlertaAberto} />}

        {lista.isError ? (
          <Card className="border-red-200 bg-red-50">
            <CardContent className="flex items-start gap-3 p-4 text-sm text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <p className="font-medium">Não foi possível carregar a lista.</p>
                <p className="mt-0.5 break-words text-xs">{lista.error.message}</p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <>
            <KpiGrid cols={3}>
              <KpiCard
                title="Produtos pendentes"
                value={carregando ? "—" : qtd}
                loading={carregando}
                icon={<FileWarning className="h-4 w-4" />}
                iconColor={qtd > 0 ? "text-red-500" : "text-emerald-500"}
                sublabel={qtd > 0 ? "sem preço de referência FCIA POP" : "cadastro em dia"}
                tone={carregando ? "default" : qtd > 0 ? "danger" : "success"}
                pulse={qtd > 0}
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Fabricantes envolvidos"
                value={carregando ? "—" : qtd > 0 ? fabricantes : 0}
                loading={carregando}
                icon={<Factory className="h-4 w-4" />}
                iconColor="text-slate-500"
                valueClassName="tabular-nums"
              />
              <KpiCard
                title="Alerta WhatsApp"
                value={!cfg ? "—" : !cfg.ativo ? "Desligado" : cfg.destinoIds.length > 0 ? "Ligado" : "Sem contato"}
                loading={alerta.isLoading}
                icon={<MessageSquare className="h-4 w-4" />}
                iconColor={cfg?.ativo && cfg.destinoIds.length > 0 ? "text-emerald-500" : "text-slate-400"}
                sublabel={
                  cfg
                    ? cfg.ativo && cfg.destinoIds.length > 0
                      ? `${contar(cfg.destinoIds.length, "contato", "contatos")} · ${descreverAgenda(cfg)}`
                      : cfg.ativo
                        ? "não envia até escolher para quem mandar"
                        : "desligado no painel"
                    : undefined
                }
                valueClassName="text-xl"
                onClick={podeEditar ? () => setAlertaAberto(true) : undefined}
              />
            </KpiGrid>

            {!carregando && qtd === 0 ? (
              <Card className="border-emerald-200 bg-emerald-50">
                <CardContent className="flex items-center gap-3 p-4 text-sm text-emerald-800 sm:p-5">
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-medium">Cadastro em dia</p>
                    <p className="text-xs">Nenhum produto FCIA POP sem preço de referência. O alerta não envia nada enquanto for assim.</p>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <Card className="border-slate-200 shadow-sm">
                <CardHeader className="px-4 pb-2 sm:px-6">
                  <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-0.5">
                      <CardTitle className="text-base text-slate-900">Produtos pendentes</CardTitle>
                      <CardDescription className="text-xs">
                        {carregando
                          ? "Carregando…"
                          : exibidas.length === qtd
                          ? contar(qtd, "produto", "produtos")
                          : `${contar(exibidas.length, "produto", "produtos")} de ${qtd}`}
                      </CardDescription>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <div className="relative w-full sm:w-64">
                        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          placeholder="Buscar código, EAN, produto ou fabricante…"
                          value={busca}
                          onChange={(e) => setBusca(e.target.value)}
                          className="h-8 pl-8 text-xs"
                        />
                        {busca && (
                          <button
                            type="button"
                            onClick={() => setBusca("")}
                            aria-label="Limpar busca"
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 shrink-0 gap-1.5 text-xs"
                        onClick={baixar}
                        disabled={exportar.isPending || exibidas.length === 0}
                        title="Exportar em XLSX (respeita a busca e os filtros)"
                      >
                        {exportar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                        Exportar
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="px-2 pb-3 sm:px-4">
                  {carregando ? (
                    <div className="space-y-2 p-2">
                      {Array.from({ length: 6 }, (_, i) => (
                        <Skeleton key={i} className="h-8 w-full" />
                      ))}
                    </div>
                  ) : exibidas.length === 0 ? (
                    <p className="px-2 py-8 text-center text-sm text-muted-foreground">
                      Nenhum produto para a busca e os filtros atuais.
                    </p>
                  ) : (
                    <>
                      {/* Grade só a partir do `xl`, onde as colunas principais cabem sem barra de
                          rolagem; abaixo, cartões (pedido do negócio: nada de rolar de lado). */}
                      <div className="hidden xl:block">
                        <ProdutosFiscaisTabela
                          linhas={exibidas}
                          todas={todas}
                          ordem={ordem}
                          onOrdenar={ordenar}
                          filtros={filtros}
                          onFiltros={setFiltros}
                          onAbrir={setProdutoAberto}
                        />
                      </div>
                      <div className="xl:hidden">
                        <ProdutosFiscaisCartoes linhas={exibidas} onAbrir={setProdutoAberto} />
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}

