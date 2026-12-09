import { useMemo, useState } from "react";
import { CalendarClock, CircleSlash, Download, Eraser, Loader2, PackageCheck, Target, Undo2, Upload } from "lucide-react";
import KpiGrid from "@/components/KpiGrid";
import KpiCard, { type KpiTone } from "@/components/templates/KpiCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar } from "@/lib/plural";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { toast } from "sonner";
import {
  FAIXAS_SEMAFORO,
  mesesDasVendas,
  montarMapa,
  semaforo,
  type ProdutoMapa,
  type RegiaoMapa,
  type Semaforo,
} from "@shared/mapaCompras";
import CartaoPedido, { SemFornecedor } from "./CartaoPedido";
import TabelaMapa from "./TabelaMapa";
import ImportarCustosModal from "@/components/ImportarCustosModal";
import { BuscaProduto, SoItensDoPedido, casaBusca } from "./BarraDaGrade";
import { alternar, comZeros, doRecorte, semOsCodigos, type Rascunho } from "./rascunho";
import { brl, int } from "./CelulasMapa";

export const emDias = (n: number | null) => (n == null ? "—" : `${int.format(Math.round(n))} dias`);
export const TOM: Record<Semaforo, KpiTone> = { verde: "success", amarelo: "warning", vermelho: "danger" };

/** A aba de UM estado: o mapa de compras de SC ou do RS, como as planilhas de origem. */
export default function PainelEstado({
  regiao,
  rascunho,
  alterar,
  onAbrirProduto,
}: {
  regiao: RegiaoMapa;
  rascunho: Rascunho;
  alterar: (parcial: Partial<Rascunho> | ((atual: Rascunho) => Partial<Rascunho>)) => void;
  onAbrirProduto: (produto: ProdutoMapa) => void;
}) {
  const [busca, setBusca] = useState("");
  const [soPedido, setSoPedido] = useState(false);
  const [importarAberto, setImportarAberto] = useState(false);
  const confirmacao = useConfirmacao();

  const fornecedoresQ = trpc.mapaCompras.fornecedores.useQuery({ regiao }, { staleTime: 5 * 60_000 });
  const fornecedores = fornecedoresQ.data?.fornecedores ?? [];
  /* Só os escolhidos que existem no catálogo da região (um fornecedor pode sumir do catálogo). */
  const escolhidos = useMemo(() => fornecedores.filter((f) => rascunho.fornecedores.includes(f.chave)), [fornecedores, rascunho.fornecedores]);
  const chavesEscolhidas = escolhidos.map((f) => f.chave);
  /* Fabricantes oferecidos = os dos fornecedores escolhidos; marcação de fabricante de fornecedor
     desmarcado deixa de valer (senão o recorte sairia vazio sem explicação). */
  const fabricantesDisponiveis = useMemo(
    () => Array.from(new Set(escolhidos.flatMap((f) => f.fabricantes))).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [escolhidos],
  );
  const fabricantesValidos = rascunho.fabricantes.filter((f) => fabricantesDisponiveis.includes(f));

  const produtosQ = trpc.mapaCompras.produtos.useQuery(
    { regiao, fornecedores: chavesEscolhidas, fabricantes: fabricantesValidos },
    { enabled: chavesEscolhidas.length > 0, staleTime: 5 * 60_000 },
  );
  const exportar = trpc.mapaCompras.exportar.useMutation({ onError: (e) => toast.error(e.message) });

  function digitar(codigo: number, valor: number | null) {
    alterar((a) => {
      const digitadas = { ...a.digitadas };
      if (valor == null) delete digitadas[codigo];
      else digitadas[codigo] = valor;
      return { digitadas };
    });
  }
  function definirCusto(codigo: number, valor: number | null) {
    alterar((a) => {
      const custos = { ...a.custos };
      if (valor == null) delete custos[codigo];
      else custos[codigo] = valor;
      return { custos };
    });
  }

  const mapa = useMemo(
    () => (produtosQ.data ? montarMapa(produtosQ.data.produtos, rascunho.parametros, rascunho.digitadas, rascunho.custos) : null),
    [produtosQ.data, rascunho.parametros, rascunho.digitadas, rascunho.custos],
  );
  /* Contagens e "voltar" só do que está NA TELA — o digitado de outro fornecedor fica guardado. */
  const codigosNaTela = useMemo(() => new Set(mapa?.linhas.map((l) => l.produto.codigo) ?? []), [mapa]);
  const digitadasNaTela = doRecorte(rascunho.digitadas, codigosNaTela);
  const custosNaTela = doRecorte(rascunho.custos, codigosNaTela);

  /* A curva é do fornecedor inteiro, então a busca e o "só pedido" filtram DEPOIS da conta. */
  const linhasVisiveis = useMemo(
    () => (mapa ? mapa.linhas.filter((l) => (!soPedido || l.unidades > 0) && casaBusca(busca, l.produto)) : []),
    [mapa, busca, soPedido],
  );

  const qtdDigitadas = Object.keys(digitadasNaTela).length;
  /* "Zerar" age, como o "Voltar", em TODO o recorte da tela (não só no que a busca mostra) — e só
     nos produtos com quantidade: o que já estava em zero não muda nem ganha marca de alterado. */
  const comQuantidade = useMemo(() => (mapa?.linhas ?? []).filter((l) => l.unidades > 0).map((l) => l.produto.codigo), [mapa]);
  const qtdComQuantidade = comQuantidade.length;

  function zerarSugestoes() {
    const n = qtdComQuantidade;
    confirmacao.confirmar({
      title: "Zerar as quantidades do pedido?",
      description: `${contar(n, "produto", "produtos")} com quantidade na tela ${n === 1 ? "passa" : "passam"} a 0 — inclusive o que foi digitado à mão. Depois é só digitar o que quiser comprar na coluna "Un. ped.". "Voltar às sugestões" desfaz.`,
      confirmLabel: "Zerar",
      onConfirm: () => alterar((a) => ({ digitadas: comZeros(a.digitadas, comQuantidade) })),
    });
  }
  const qtdCustos = Object.keys(custosNaTela).length;
  const totais = mapa?.totais;
  const meta = totais ? FAIXAS_SEMAFORO[totais.tipoMeta] : null;
  const corAtual = totais ? semaforo(totais.diasValorAtual, totais.tipoMeta) : null;
  const corPedido = totais ? semaforo(totais.diasValorComPedido, totais.tipoMeta) : null;
  const varios = escolhidos.length > 1;
  const titulo = varios ? contar(escolhidos.length, "fornecedor", "fornecedores") : escolhidos[0]?.rotulo ?? "";
  /* Meses pela data em que o catálogo foi buscado: é a referência que a consulta usou para −1…−6. */
  const meses = useMemo(() => (produtosQ.data ? mesesDasVendas(produtosQ.data.atualizadoEm) : null), [produtosQ.data]);

  async function baixar() {
    if (chavesEscolhidas.length === 0) return;
    /* Só o que é do recorte: o servidor ignoraria o resto, mas não há por que mandá-lo. */
    const r = await exportar.mutateAsync({
      regiao,
      fornecedores: chavesEscolhidas,
      fabricantes: fabricantesValidos,
      parametros: rascunho.parametros,
      digitadas: digitadasNaTela,
      custos: custosNaTela,
    });
    baixarBase64(r.base64, r.filename);
    if (r.itens === 0) toast.info("O pedido está sem itens — a planilha saiu só com o mapa.");
  }

  return (
    <>
      {confirmacao.dialogo}
      <ImportarCustosModal
        open={importarAberto}
        onOpenChange={setImportarAberto}
        descricao='Atualiza a coluna "R$ últ. ent." em lote, para os produtos que estão na tela.'
        produtos={(mapa?.linhas ?? []).map((l) => ({
          codigo: l.produto.codigo,
          ean: l.produto.ean,
          descricao: l.produto.descricao,
          custo: l.custo,
        }))}
        onAplicar={(novos) => alterar((a) => ({ custos: { ...a.custos, ...novos } }))}
      />
      <CartaoPedido
        fornecedores={fornecedores}
        carregando={fornecedoresQ.isLoading}
        erro={fornecedoresQ.error?.message}
        escolhidos={escolhidos}
        fabricantesDisponiveis={fabricantesDisponiveis}
        fabricantesMarcados={fabricantesValidos}
        onFornecedor={(v) => alterar((a) => ({ fornecedores: alternar(a.fornecedores, v) }))}
        onLimparFornecedores={() => alterar({ fornecedores: [] })}
        onFabricante={(v) => alterar((a) => ({ fabricantes: alternar(a.fabricantes, v) }))}
        onLimparFabricantes={() => alterar({ fabricantes: [] })}
        parametros={rascunho.parametros}
        onParametros={(parametros) => alterar({ parametros })}
      />

      {escolhidos.length === 0 ? (
        <SemFornecedor descricao="A curva ABCD e a sugestão são calculadas dentro dos fornecedores escolhidos, como na planilha." />
      ) : (
        <>
          <KpiGrid cols={4}>
            <KpiCard
              title="Total do pedido"
              value={totais ? brl.format(totais.valor) : "—"}
              sublabel={totais ? `${int.format(totais.unidades)} un · ${contar(totais.skus, "SKU", "SKUs")}` : undefined}
              loading={!mapa}
              icon={<PackageCheck className="h-4 w-4" />}
              iconColor="text-emerald-600"
              valueClassName="tabular-nums"
            />
            <KpiCard
              title="Estoque atual"
              value={totais ? emDias(totais.diasValorAtual) : "—"}
              sublabel={totais ? `a custo · em unidades: ${emDias(totais.diasUnidadesAtual)}` : undefined}
              loading={!mapa}
              tone={corAtual ? TOM[corAtual] : "default"}
              icon={<CalendarClock className="h-4 w-4" />}
              tooltip="Estoque + pedido + trânsito do fornecedor, em dias de venda (a custo)."
              valueClassName="tabular-nums"
            />
            <KpiCard
              title="Com o pedido"
              value={totais ? emDias(totais.diasValorComPedido) : "—"}
              sublabel={totais ? `a custo · em unidades: ${emDias(totais.diasUnidadesComPedido)}` : undefined}
              loading={!mapa}
              tone={corPedido ? TOM[corPedido] : "default"}
              icon={<CalendarClock className="h-4 w-4" />}
              tooltip="Os mesmos dias somando o pedido que está na tela."
              valueClassName="tabular-nums"
            />
            <KpiCard
              title={`Meta ${totais?.tipoMeta ?? ""}`}
              value={meta ? `${meta.verde}–${meta.maximo} dias` : "—"}
              sublabel={`prazo de ${rascunho.parametros.prazo} dias`}
              loading={!mapa}
              icon={<Target className="h-4 w-4" />}
              tooltip="Prazo até 45 dias é pedido HB; acima, FARMA. Verde dentro da faixa; amarelo um pouco abaixo; vermelho muito abaixo ou acima."
              valueClassName="tabular-nums"
            />
          </KpiGrid>

          <Card className="shadow-sm">
            <CardHeader className="px-4 pb-2 sm:px-6">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 space-y-0.5">
                  <CardTitle className="truncate text-base" title={escolhidos.map((f) => f.rotulo).join(" · ")}>
                    {titulo} — {regiao}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {mapa ? `${contar(linhasVisiveis.length, "produto", "produtos")} · clique no nome para ver as entradas` : "Carregando…"}
                  </CardDescription>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <BuscaProduto valor={busca} onChange={setBusca} />
                  <SoItensDoPedido valor={soPedido} onChange={setSoPedido} />
                  {qtdComQuantidade > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-1.5 text-xs"
                      title="Zera a quantidade de todos os produtos da tela, para montar o pedido do zero"
                      onClick={zerarSugestoes}
                    >
                      <CircleSlash className="h-3.5 w-3.5" />
                      Zerar sugestões
                    </Button>
                  )}
                  {qtdDigitadas > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-1.5 text-xs"
                      onClick={() => alterar((a) => ({ digitadas: semOsCodigos(a.digitadas, codigosNaTela) }))}
                    >
                      <Eraser className="h-3.5 w-3.5" />
                      Voltar às sugestões ({qtdDigitadas})
                    </Button>
                  )}
                  {qtdCustos > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-1.5 text-xs"
                      title="Volta o custo dos produtos da tela ao último preço de entrada"
                      onClick={() => alterar((a) => ({ custos: semOsCodigos(a.custos, codigosNaTela) }))}
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      Restaurar custos ({qtdCustos})
                    </Button>
                  )}
                  <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setImportarAberto(true)} disabled={!mapa}>
                    <Upload className="h-3.5 w-3.5" />
                    Importar custos
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={baixar} disabled={!mapa || exportar.isPending}>
                    {exportar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                    Exportar pedido
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="px-4 pt-0 sm:px-6">
              {produtosQ.isLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
                </div>
              ) : produtosQ.error ? (
                <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{produtosQ.error.message}</p>
              ) : linhasVisiveis.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {soPedido ? "Nenhum item com quantidade no pedido." : "Nenhum produto encontrado."}
                </p>
              ) : (
                <TabelaMapa
                  linhas={linhasVisiveis}
                  digitadas={rascunho.digitadas}
                  custos={rascunho.custos}
                  onDigitar={digitar}
                  onCusto={definirCusto}
                  onAbrirProduto={(l) => onAbrirProduto(l.produto)}
                  variosFornecedores={varios}
                  meses={meses}
                />
              )}
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
