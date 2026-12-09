import { useMemo, useState } from "react";
import { CalendarClock, CircleSlash, Combine, Download, Eraser, Loader2, PackageCheck, Undo2 } from "lucide-react";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar } from "@/lib/plural";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { toast } from "sonner";
import {
  FAIXAS_SEMAFORO,
  REGIOES_MAPA,
  mesesDasVendas,
  montarMapaUnificado,
  necessidadeConjunta,
  semaforo,
  unirFornecedores,
  type LinhaUnificada,
  type PorRegiao,
  type RegiaoMapa,
  type VisaoMapa,
} from "@shared/mapaCompras";
import CartaoPedido, { SemFornecedor } from "./CartaoPedido";
import TabelaMapaUnificado, { SeloEstado } from "./TabelaMapaUnificado";
import { BuscaProduto, SoItensDoPedido, casaBusca } from "./BarraDaGrade";
import { alternar, comZeros, doRecorte, semOsCodigos, type Rascunho } from "./rascunho";
import { emDias, TOM } from "./PainelEstado";
import { brl, int } from "./CelulasMapa";

type Alterar = (v: VisaoMapa, parcial: Partial<Rascunho> | ((atual: Rascunho) => Partial<Rascunho>)) => void;

const outroEstado = (r: RegiaoMapa) => REGIOES_MAPA.find((x) => x !== r)!;

/**
 * Visão **Unificada** (SC + RS): cada produto em duas linhas, uma por estado, para montar o pedido e
 * enxergar a necessidade dos dois ao mesmo tempo — inclusive quando a compra sai por um estado só
 * e é transferida para o outro.
 *
 * A conta de cada estado é a da aba dele (`montarMapaUnificado`); quantidade e custo digitados
 * aqui gravam nos rascunhos de SC e RS. O rascunho "UN" guarda só fornecedores, fabricantes e
 * parâmetros — e os parâmetros valem para os dois estados (o prazo é negociado com o fornecedor).
 */
export default function PainelUnificado({
  rascunhos,
  alterar,
  onAbrirProduto,
}: {
  rascunhos: Record<VisaoMapa, Rascunho>;
  alterar: Alterar;
  onAbrirProduto: (linha: LinhaUnificada, regiao: RegiaoMapa) => void;
}) {
  const un = rascunhos.UN;
  const [busca, setBusca] = useState("");
  const [soPedido, setSoPedido] = useState(false);
  const confirmacao = useConfirmacao();

  const fornSC = trpc.mapaCompras.fornecedores.useQuery({ regiao: "SC" }, { staleTime: 5 * 60_000 });
  const fornRS = trpc.mapaCompras.fornecedores.useQuery({ regiao: "RS" }, { staleTime: 5 * 60_000 });
  const fornecedores = useMemo(
    () => unirFornecedores([fornSC.data?.fornecedores ?? [], fornRS.data?.fornecedores ?? []]),
    [fornSC.data, fornRS.data],
  );
  const escolhidos = useMemo(() => fornecedores.filter((f) => un.fornecedores.includes(f.chave)), [fornecedores, un.fornecedores]);
  const chaves = escolhidos.map((f) => f.chave);
  const fabricantesDisponiveis = useMemo(
    () => Array.from(new Set(escolhidos.flatMap((f) => f.fabricantes))).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [escolhidos],
  );
  const fabricantes = un.fabricantes.filter((f) => fabricantesDisponiveis.includes(f));

  const recorte = { fornecedores: chaves, fabricantes };
  const opcoes = { enabled: chaves.length > 0, staleTime: 5 * 60_000 };
  const prodSC = trpc.mapaCompras.produtos.useQuery({ regiao: "SC", ...recorte }, opcoes);
  const prodRS = trpc.mapaCompras.produtos.useQuery({ regiao: "RS", ...recorte }, opcoes);
  const exportar = trpc.mapaCompras.exportarUnificado.useMutation({ onError: (e) => toast.error(e.message) });

  const digitadasSC = rascunhos.SC.digitadas;
  const digitadasRS = rascunhos.RS.digitadas;
  const custosSC = rascunhos.SC.custos;
  const custosRS = rascunhos.RS.custos;
  const digitadas = useMemo(() => ({ SC: digitadasSC, RS: digitadasRS }), [digitadasSC, digitadasRS]);
  const custos = useMemo(() => ({ SC: custosSC, RS: custosRS }), [custosSC, custosRS]);
  /* Os produtos já chegam recortados pelo servidor (a mesma `recortarProdutos` das abas). */
  const mapa = useMemo(
    () =>
      prodSC.data && prodRS.data
        ? montarMapaUnificado({ SC: prodSC.data.produtos, RS: prodRS.data.produtos }, un.parametros, digitadas, custos)
        : null,
    [prodSC.data, prodRS.data, un.parametros, digitadas, custos],
  );

  /* Códigos de cada estado na tela: "voltar" e a exportação agem só no que está aqui. */
  const codigosNaTela = useMemo(
    () =>
      Object.fromEntries(REGIOES_MAPA.map((r) => [r, new Set(mapa?.porRegiao[r].linhas.map((l) => l.produto.codigo) ?? [])])) as PorRegiao<Set<number>>,
    [mapa],
  );
  const qtdDigitadas = REGIOES_MAPA.reduce((s, r) => s + Object.keys(doRecorte(digitadas[r], codigosNaTela[r])).length, 0);
  const qtdCustos = REGIOES_MAPA.reduce((s, r) => s + Object.keys(doRecorte(custos[r], codigosNaTela[r])).length, 0);
  /* Por estado, os produtos da tela com quantidade — o que "Zerar sugestões" leva a 0. */
  const comQuantidade = useMemo(
    () =>
      Object.fromEntries(
        REGIOES_MAPA.map((r) => [r, (mapa?.porRegiao[r].linhas ?? []).filter((l) => l.unidades > 0).map((l) => l.produto.codigo)]),
      ) as PorRegiao<number[]>,
    [mapa],
  );
  const qtdComQuantidade = REGIOES_MAPA.reduce((s, r) => s + comQuantidade[r].length, 0);

  const linhasVisiveis = useMemo(
    () => (mapa ? mapa.linhas.filter((u) => (!soPedido || u.unidadesConjunto > 0) && casaBusca(busca, u.produto)) : []),
    [mapa, busca, soPedido],
  );

  function digitar(r: RegiaoMapa, codigo: number, valor: number | null) {
    alterar(r, (a) => {
      const d = { ...a.digitadas };
      if (valor == null) delete d[codigo];
      else d[codigo] = valor;
      return { digitadas: d };
    });
  }
  function definirCusto(r: RegiaoMapa, codigo: number, valor: number | null) {
    alterar(r, (a) => {
      const c = { ...a.custos };
      if (valor == null) delete c[codigo];
      else c[codigo] = valor;
      return { custos: c };
    });
  }
  /** Pede por `r` a necessidade dos dois estados nos produtos dados e zera o outro neles. */
  function concentrar(r: RegiaoMapa, linhas: LinhaUnificada[]) {
    const outro = outroEstado(r);
    const alvo = linhas.filter((u) => u.regioes[r] && necessidadeConjunta(u) > 0);
    alterar(r, (a) => ({ digitadas: { ...a.digitadas, ...Object.fromEntries(alvo.map((u) => [u.codigo, necessidadeConjunta(u)])) } }));
    alterar(outro, (a) => ({
      digitadas: { ...a.digitadas, ...Object.fromEntries(alvo.filter((u) => u.regioes[outro]).map((u) => [u.codigo, 0])) },
    }));
    return alvo.length;
  }
  function pedirTudoPor(r: RegiaoMapa) {
    if (!mapa) return;
    const elegiveis = mapa.linhas.filter((u) => u.regioes[r] && necessidadeConjunta(u) > 0);
    if (elegiveis.length === 0) {
      toast.info(`Nenhum produto com necessidade a pedir por ${r}.`);
      return;
    }
    confirmacao.confirmar({
      title: `Pedir tudo por ${r}?`,
      description: `Em ${contar(elegiveis.length, "produto", "produtos")}, a quantidade de ${r} passa a cobrir a necessidade de SC + RS e a de ${outroEstado(r)} fica zero. "Voltar às sugestões" desfaz.`,
      confirmLabel: `Pedir por ${r}`,
      onConfirm: () => {
        concentrar(r, elegiveis);
      },
    });
  }

  function zerarSugestoes() {
    const n = qtdComQuantidade;
    confirmacao.confirmar({
      title: "Zerar as quantidades do pedido?",
      /* Contadas por linha de estado: o mesmo produto com quantidade em SC e no RS conta 2. */
      description: `${contar(n, "linha", "linhas")} com quantidade na tela ${n === 1 ? "passa" : "passam"} a 0 — inclusive o que foi digitado à mão. Depois é só digitar o que quiser comprar na coluna "Un. ped.". "Voltar às sugestões" desfaz.`,
      confirmLabel: "Zerar",
      onConfirm: () => REGIOES_MAPA.forEach((r) => alterar(r, (a) => ({ digitadas: comZeros(a.digitadas, comQuantidade[r]) }))),
    });
  }

  async function baixar() {
    if (!chaves.length) return;
    const r = await exportar.mutateAsync({
      fornecedores: chaves,
      fabricantes,
      parametros: un.parametros,
      digitadas: { SC: doRecorte(digitadas.SC, codigosNaTela.SC), RS: doRecorte(digitadas.RS, codigosNaTela.RS) },
      custos: { SC: doRecorte(custos.SC, codigosNaTela.SC), RS: doRecorte(custos.RS, codigosNaTela.RS) },
    });
    baixarBase64(r.base64, r.filename);
    if (r.itens === 0) toast.info("O pedido está sem itens — a planilha saiu só com o mapa.");
  }

  const porRegiao = mapa?.porRegiao;
  const totais = mapa?.totais;
  const meta = totais ? FAIXAS_SEMAFORO[totais.tipoMeta] : null;
  const corPedido = totais ? semaforo(totais.diasValorComPedido, totais.tipoMeta) : null;
  const carregando = prodSC.isLoading || prodRS.isLoading;
  const erro = prodSC.error?.message ?? prodRS.error?.message;
  const titulo = escolhidos.length > 1 ? contar(escolhidos.length, "fornecedor", "fornecedores") : escolhidos[0]?.rotulo ?? "";
  const meses = useMemo(() => {
    const ref = prodSC.data?.atualizadoEm ?? prodRS.data?.atualizadoEm;
    return ref ? mesesDasVendas(ref) : null;
  }, [prodSC.data, prodRS.data]);
  const pedidoDe = (r: RegiaoMapa) => porRegiao?.[r].totais;

  return (
    <>
      {confirmacao.dialogo}
      <CartaoPedido
        fornecedores={fornecedores}
        carregando={fornSC.isLoading || fornRS.isLoading}
        erro={fornSC.error?.message ?? fornRS.error?.message}
        escolhidos={escolhidos}
        fabricantesDisponiveis={fabricantesDisponiveis}
        fabricantesMarcados={fabricantes}
        onFornecedor={(v) => alterar("UN", (a) => ({ fornecedores: alternar(a.fornecedores, v) }))}
        onLimparFornecedores={() => alterar("UN", { fornecedores: [] })}
        onFabricante={(v) => alterar("UN", (a) => ({ fabricantes: alternar(a.fabricantes, v) }))}
        onLimparFabricantes={() => alterar("UN", { fabricantes: [] })}
        parametros={un.parametros}
        /* Um prazo para os dois estados: vale também nas abas SC e RS, para elas fecharem com esta. */
        onParametros={(parametros) => {
          for (const v of ["UN", ...REGIOES_MAPA] as VisaoMapa[]) alterar(v, { parametros });
        }}
        rodape={<p className="text-[11px] text-muted-foreground">Prazo, tipo e dias valem para SC e RS — mudar aqui também muda nas abas de cada estado.</p>}
      />

      {escolhidos.length === 0 ? (
        <SemFornecedor descricao="Cada produto aparece numa linha de SC e numa do RS. A curva e a sugestão de cada estado são as mesmas das abas SC e RS." />
      ) : (
        <>
          <KpiGrid cols={4}>
            {REGIOES_MAPA.map((r) => {
              const t = pedidoDe(r);
              return (
                <KpiCard
                  key={r}
                  title={`Pedido ${r}`}
                  value={t ? brl.format(t.valor) : "—"}
                  sublabel={t ? `${int.format(t.unidades)} un · ${contar(t.skus, "SKU", "SKUs")}` : undefined}
                  loading={!mapa}
                  icon={<SeloEstado regiao={r} />}
                  valueClassName="tabular-nums"
                />
              );
            })}
            <KpiCard
              title="Total SC + RS"
              value={totais ? brl.format(totais.valor) : "—"}
              sublabel={totais ? `${int.format(totais.unidades)} un · ${contar(totais.skus, "linha", "linhas")} de pedido` : undefined}
              loading={!mapa}
              icon={<PackageCheck className="h-4 w-4" />}
              iconColor="text-emerald-600"
              valueClassName="tabular-nums"
            />
            <KpiCard
              title="SC + RS com o pedido"
              value={totais ? emDias(totais.diasValorComPedido) : "—"}
              sublabel={totais ? `hoje ${emDias(totais.diasValorAtual)} · meta ${totais.tipoMeta} ${meta?.verde}–${meta?.maximo}` : undefined}
              loading={!mapa}
              tone={corPedido ? TOM[corPedido] : "default"}
              icon={<CalendarClock className="h-4 w-4" />}
              tooltip="Estoque + pedido + trânsito dos dois estados, somando o pedido da tela, em dias de venda dos dois (a custo). Prazo até 45 dias é pedido HB; acima, FARMA."
              valueClassName="tabular-nums"
            />
          </KpiGrid>

          <Card className="shadow-sm">
            <CardHeader className="px-4 pb-2 sm:px-6">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 space-y-0.5">
                  <CardTitle className="truncate text-base" title={escolhidos.map((f) => f.rotulo).join(" · ")}>
                    {titulo} — SC + RS
                  </CardTitle>
                  <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    <span>{mapa ? `${contar(linhasVisiveis.length, "produto", "produtos")} · clique no nome para ver as entradas` : "Carregando…"}</span>
                    <span className="flex items-center gap-1">
                      <SeloEstado regiao="SC" /> <SeloEstado regiao="RS" />
                    </span>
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
                      title="Zera a quantidade de todos os produtos da tela, em SC e no RS, para montar o pedido do zero"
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
                      onClick={() => REGIOES_MAPA.forEach((r) => alterar(r, (a) => ({ digitadas: semOsCodigos(a.digitadas, codigosNaTela[r]) })))}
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
                      title="Volta o custo dos produtos da tela ao último preço de entrada, nos dois estados"
                      onClick={() => REGIOES_MAPA.forEach((r) => alterar(r, (a) => ({ custos: semOsCodigos(a.custos, codigosNaTela[r]) })))}
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      Restaurar custos ({qtdCustos})
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={!mapa}>
                        <Combine className="h-3.5 w-3.5" />
                        Pedir tudo por…
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64">
                      <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                        A quantidade do estado escolhido cobre a necessidade dos dois; o outro fica zero.
                      </DropdownMenuLabel>
                      {REGIOES_MAPA.map((r) => (
                        <DropdownMenuItem key={r} onSelect={() => pedirTudoPor(r)} className="gap-2 text-xs">
                          <SeloEstado regiao={r} /> Pedir tudo por {r}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={baixar} disabled={!mapa || exportar.isPending}>
                    {exportar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                    Exportar pedido
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="px-4 pt-0 sm:px-6">
              {carregando ? (
                <div className="space-y-2">
                  {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
                </div>
              ) : erro ? (
                <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{erro}</p>
              ) : linhasVisiveis.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {soPedido ? "Nenhum item com quantidade no pedido." : "Nenhum produto encontrado."}
                </p>
              ) : (
                <TabelaMapaUnificado
                  linhas={linhasVisiveis}
                  digitadas={digitadas}
                  custos={custos}
                  onDigitar={digitar}
                  onCusto={definirCusto}
                  onConcentrar={(r, u) => concentrar(r, [u])}
                  onAbrirProduto={onAbrirProduto}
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
