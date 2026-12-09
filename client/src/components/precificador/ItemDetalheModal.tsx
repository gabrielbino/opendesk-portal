import { useEffect, useState } from "react";
import {
  Calculator,
  ChevronLeft,
  ChevronRight,
  Package,
  Pencil,
  RotateCcw,
  Undo2,
  type LucideIcon,
} from "lucide-react";

import { cn, formatCurrency, formatNumber } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import NumericInput from "@/components/NumericInput";
import SegmentedTabs from "@/components/SegmentedTabs";
import MemoriaCalculo from "@/components/MemoriaCalculo";
import MedicamentoTag from "./MedicamentoTag";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ITEM_COLUNAS,
  PARAMETROS_DO_ITEM,
  aceitaCustoInformado,
  colunaAplicavel,
  custoInformado,
  itemColunasTabela,
  memoriaCalculo,
  parametrosProprios,
  stDoPreco,
  vlMcDePreco,
  premissasDoItem,
  type ItemColuna,
  type ItemPrecificacao,
  type ParametrosBase,
  type ContextoEtapas,
  type TipoAplicacao,
  type Uf,
} from "@shared/precificador";

/**
 * Detalhe de UM item da precificação — e, desde set/2026, o **único lugar onde se edita**.
 *
 * A tabela virou visualização: os campos saíram das células e vieram para cá, junto dos
 * **parâmetros por item**. O motivo é de UX: com 14 colunas e rolagem horizontal, editar na grade
 * obrigava a caçar a célula certa sem ver a conta que ela produz. Aqui o operador vê o campo, o
 * efeito e a justificativa no mesmo lugar. Bulk continua no quadro "Aplicar em massa".
 *
 * ─── Três telas, um resumo que não sai da frente ───────────────────────────────────────────────
 *  1. **Editar** — custo/preço/verba + parâmetros deste item (abre nesta);
 *  2. **Memória** — a conta aberta (`memoriaCalculo`, as MESMAS funções do recálculo);
 *  3. **Produto** — a ficha do catálogo (só existe quando há campo preenchido).
 *
 * Eram duas ("Memória & produto"), e ficou apertado no mobile: a memória tem 3 blocos e a ficha até
 * 16 campos na mesma rolagem. Separadas, cada aba cabe numa tela — e o rótulo de uma palavra é o que
 * permite três colunas em 375px.
 *
 * O **resumo fica fixo entre o cabeçalho e as abas**, então o efeito de cada tecla aparece sem
 * trocar de aba — é o que impede a aba de esconder justo o número que o operador está buscando.
 *
 * ─── Layout (mobile-first) ─────────────────────────────────────────────────────────────────────
 * **Uma peça contínua**: a moldura é a da modal e as faixas se separam por linha de 1px de ponta a
 * ponta (`divide-y`, padding DENTRO de cada faixa) — sem card dentro de card. Cabeçalho, resumo,
 * abas e rodapé são fixos; só o corpo rola (`min-h-0 flex-1`), o padrão do `RulesModal`. O X de
 * fechar é o do próprio `DialogContent` — nunca adicionar um segundo.
 *
 * **Sem botão "Salvar"**: a edição já reflete na tabela na hora (mesmo comportamento de antes) e o
 * registro é gravado no Finalizar. O rodapé leva ao item anterior/próximo **na ordem exibida**, para
 * precificar uma seleção inteira sem abrir e fechar a modal a cada linha.
 */

/** A ficha do produto, como o catálogo entrega. Campos ausentes simplesmente não são exibidos. */
export interface FichaProduto {
  cdProduto: number;
  descricao: string;
  descricaoGenerica?: string;
  descricaoComercial?: string;
  principio?: string;
  fornecedor?: string;
  subLinha?: string;
  unidadeVenda?: string;
  caixaFechada?: number | null;
  codigoBarra?: string;
  dun14?: string;
  ncm?: string;
  cest?: string;
  qtEstoque?: number | null;
  prcVendaAtual?: number | null;
  /** Redução da base do ICMS (%) — descritiva; já embutida na alíquota. */
  pcRedIcms?: number | null;
  /* ─── Curva ABC de venda (consulta 1030) ────────────────────────────────────────────────── */
  curva?: string | null;
  /** Percentual acumulado do produto na curva. */
  pcCurva?: number | null;
  /** Quantidade vendida na janela da curva (60 dias). */
  qtVendida?: number | null;
}

export interface ItemDetalheModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A linha como está na tela AGORA (com as edições do operador). */
  linha: (ItemPrecificacao & { descricao: string }) | null;
  /** Parâmetros do REGISTRO (etapa 5) — base dos placeholders e do que o item herda. */
  parametrosRegistro: ParametrosBase;
  /** Aplicação do registro — decide quais campos existem (verba só em cotação, ver `soEm`). */
  tipo: TipoAplicacao | null;
  /** Região do registro: os campos de ST só existem no RS. */
  uf: Uf;
  /** Edita um campo do item (o pai recalcula a linha e devolve a nova). */
  onEditar: (campo: string, valor: number | null) => void;
  /** Devolve o item aos valores da consulta (some quando não há o que desfazer). */
  onRestaurar?: () => void;
  podeRestaurar?: boolean;
  ficha?: FichaProduto;
  /** Navegação na ordem EXIBIDA da tabela — ausente = sem vizinho naquele lado. */
  onAnterior?: () => void;
  onProximo?: () => void;
  /** "12 de 245", para o operador saber onde está na seleção. */
  posicao?: { indice: number; total: number };
}

/** Padding horizontal das faixas — um valor só, para as linhas separadoras baterem entre si. */
const FAIXA = "px-4 sm:px-6";

/**
 * Grade das faixas de resumo. **As duas leem daqui**, e é o que faz a de baixo alinhar com a de
 * cima: com contagens diferentes de colunas (5 × 4), as células se espalhavam pela mesma largura em
 * posições distintas e "Pç. c/ ST" caía embaixo de "MC %".
 *
 * Com a grade única, cada valor fica na coluna do seu par — **Pç. venda / Pç. c/ ST** e
 * **MC % / MC R$** um sobre o outro — e a 2ª faixa, que tem 4 campos, simplesmente deixa a 5ª
 * célula vazia. Nada de `div` de enchimento: o grid já reserva o espaço.
 */
const FAIXA_RESUMO = cn(
  "grid shrink-0 grid-cols-2 gap-3 border-b bg-muted/30 py-2.5 sm:grid-cols-5",
  FAIXA,
);

/**
 * Campos de preço/verba: os editáveis que TÊM coluna na tabela (os parâmetros vêm depois).
 *
 * É função da aplicação porque a **verba só existe em cotação** — deixá-la aqui em precificação
 * daria à modal um campo que a grade não mostra e que o export não leva: o operador preencheria e o
 * número não apareceria em lugar nenhum.
 */
const camposPreco = (ctx: ContextoEtapas | null | undefined) =>
  itemColunasTabela(ctx).filter((c) => c.editavel);
/** Definição de coluna por key, para os parâmetros lerem rótulo e limites do MESMO registro. */
const COLUNA: Record<string, ItemColuna> = Object.fromEntries(ITEM_COLUNAS.map((c) => [c.key, c]));

/**
 * As três telas da modal. **Uma palavra cada**: com três colunas em 375px, "Memória & produto" não
 * cabia — e era a queixa de aperto no mobile. A aba nomeia o conteúdo, então o corpo dela não repete
 * o título numa faixa.
 */
type Aba = "editar" | "memoria" | "produto";

const ABA_ROTULO: Record<Aba, string> = {
  editar: "Editar",
  memoria: "Memória",
  produto: "Produto",
};

const ABA_ICONE: Record<Aba, LucideIcon> = {
  editar: Pencil,
  memoria: Calculator,
  produto: Package,
};

/** Um número do resumo fixo. */
function Resumo({
  label,
  valor,
  destaque,
}: {
  label: string;
  valor: string;
  /** Valor que não veio da consulta (custo informado) — âmbar, como na tabela. */
  destaque?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p
        className={cn(
          "truncate text-sm font-semibold tabular-nums sm:text-base",
          destaque ? "text-amber-700 dark:text-amber-500" : "text-foreground",
        )}
      >
        {valor}
      </p>
    </div>
  );
}

export default function ItemDetalheModal({
  open,
  onOpenChange,
  linha,
  parametrosRegistro,
  tipo,
  uf,
  onEditar,
  onRestaurar,
  podeRestaurar,
  ficha,
  onAnterior,
  onProximo,
  posicao,
}: ItemDetalheModalProps) {
  const [aba, setAba] = useState<Aba>("editar");

  /* Abre sempre em "Editar": é o motivo de a modal existir agora. Trocar de item pelo rodapé NÃO
     reseta a aba — quem está comparando memórias entre produtos quer seguir na memória. */
  useEffect(() => {
    if (open) setAba("editar");
  }, [open]);

  if (!linha) return null;

  const premissas = premissasDoItem(linha, parametrosRegistro);
  const proprios = parametrosProprios(linha);
  const custoSimulado = custoInformado(linha);
  const blocos = memoriaCalculo(linha, premissas);

  /**
   * ST do preço ATUAL da linha, e não o `linha.vlSt` gravado: o ST depende do preço, então durante a
   * edição os dois divergem até o recálculo propagar. O resumo existe para mostrar o efeito da tecla
   * que acabou de ser digitada — ler do campo gravado o faria mostrar o ST do preço anterior.
   *
   * `null` aqui significa **região sem ST** (nenhum insumo informado), que é o sinal que decide se a
   * 2ª faixa existe. Zero é diferente: é "tem ST e deu zero", e aparece como 0,00.
   */
  const st = stDoPreco(linha.vlVenda, premissas);
  /* Mesma função que a memória usa na linha "Sobra" — impossível a faixa e a aba discordarem. */
  const vlMc = vlMcDePreco(linha.vlVenda, linha.vlCusto, premissas);

  /**
   * Campos da ficha já FILTRADOS: só o que tem valor. Montar como dados (e não como JSX condicional)
   * é o que permite saber se a seção tem conteúdo — antes ela renderizava título e grade vazia,
   * deixando uma faixa em branco no fim da modal.
   */
  const campos: { label: string; valor: string }[] = !ficha
    ? []
    : (
        [
          ["Nome comercial", ficha.descricaoComercial],
          ["Nome genérico", ficha.descricaoGenerica],
          ["Princípio ativo", ficha.principio],
          ["Fornecedor", ficha.fornecedor],
          ["Sub-linha", ficha.subLinha],
          /* Vem do ITEM (não da ficha): é o mesmo dado que decide o símbolo na tabela, e assim
             continua aparecendo em rascunho reaberto, quando não há consulta por trás. */
          ["Tipo", linha.tipoProduto ?? ""],
          ["Unidade de venda", ficha.unidadeVenda],
          ["Caixa fechada", ficha.caixaFechada == null ? "" : formatNumber(ficha.caixaFechada)],
          ["EAN", ficha.codigoBarra],
          ["DUN-14", ficha.dun14],
          ["NCM", ficha.ncm],
          ["CEST", ficha.cest],
          ["Estoque", ficha.qtEstoque == null ? "" : formatNumber(ficha.qtEstoque)],
          [
            "Preço de venda atual",
            ficha.prcVendaAtual == null ? "" : formatCurrency(ficha.prcVendaAtual),
          ],
          /* Só aparece quando HÁ redução: "0%" seria ruído em 99% dos produtos. */
          [
            "Redução da base do ICMS",
            ficha.pcRedIcms == null || ficha.pcRedIcms <= 0
              ? ""
              : `${formatNumber(ficha.pcRedIcms)}%`,
          ],
          /* Curva: o "por quê" do selo da tabela — a posição do produto na venda de 60 dias. */
          ["Curva ABC (60 dias)", ficha.curva ?? ""],
          [
            "Qtd. vendida (60 dias)",
            ficha.qtVendida == null ? "" : formatNumber(ficha.qtVendida),
          ],
          [
            "Percentual acumulado na curva",
            ficha.pcCurva == null ? "" : `${formatNumber(ficha.pcCurva)}%`,
          ],
        ] as [string, string | undefined][]
      )
        .filter(([, v]) => v != null && v !== "")
        .map(([label, valor]) => ({ label, valor: String(valor) }));

  /* A aba Produto só existe quando a ficha tem conteúdo (rascunho reaberto não consultou nada) —
     aba vazia é pior do que aba ausente. `abaAtiva` cobre o caso de a aba escolhida desaparecer ao
     navegar para um item sem ficha. */
  const abas: Aba[] =
    campos.length > 0 ? ["editar", "memoria", "produto"] : ["editar", "memoria"];
  const abaAtiva: Aba = abas.includes(aba) ? aba : "editar";

  const valorDoCampo = (key: string) => (linha as unknown as Record<string, number | null>)[key];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        padded={false}
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-3xl"
      >
        {/* Cabeçalho FIXO: produto e código continuam à vista enquanto o corpo rola. O `pr-10`
            reserva o espaço do X que o próprio DialogContent renderiza. */}
        <div className={cn("shrink-0 border-b bg-card py-4 pr-10 sm:pr-12", FAIXA)}>
          <DialogTitle className="flex items-center gap-1.5 text-base font-semibold leading-snug sm:text-lg">
            <span className="min-w-0">{linha.descricao}</span>
            {/* Mesmo símbolo da tabela, aqui em cima: vale nas três abas, inclusive quando não há
                ficha (rascunho reaberto), porque o tipo é campo do ITEM e não da consulta. */}
            <MedicamentoTag tipo={linha.tipoProduto} className="mt-1 self-start" />
          </DialogTitle>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            Código {linha.cdProduto}
            {ficha?.fornecedor ? ` · ${ficha.fornecedor}` : ""}
            {posicao ? ` · item ${posicao.indice} de ${posicao.total}` : ""}
          </p>
        </div>

        {/* Descrição acessível (o texto visível já está no cabeçalho). */}
        <DialogHeader className="sr-only">
          <DialogDescription>
            Edição, memória do cálculo e dados do produto {linha.cdProduto}
          </DialogDescription>
        </DialogHeader>

        {/* Resumo FIXO: o efeito da edição sem depender da aba ativa. */}
        <div className={FAIXA_RESUMO}>
          <Resumo
            label={custoSimulado ? "Custo informado" : "Custo"}
            valor={linha.vlCusto == null ? "—" : formatCurrency(linha.vlCusto)}
            destaque={custoSimulado}
          />
          {/* Desconto entre custo e preço, na mesma ordem da tabela — o resumo é a linha da tabela
              vista de perto, e trocar a ordem entre as duas faria o olho procurar. */}
          <Resumo
            label="Desconto"
            valor={linha.pcDesconto == null ? "—" : `${formatNumber(linha.pcDesconto)}%`}
          />
          <Resumo
            label="Pç. venda"
            valor={linha.vlVenda == null ? "—" : formatCurrency(linha.vlVenda)}
          />
          <Resumo
            label="MC %"
            valor={linha.mcProduto == null ? "—" : `${formatNumber(linha.mcProduto)}%`}
          />
          <Resumo
            label="Markup"
            valor={linha.mkProduto == null ? "—" : `${formatNumber(linha.mkProduto)}%`}
          />
        </div>

        {/*
          2ª faixa: o efeito da SUBSTITUIÇÃO TRIBUTÁRIA no item. Aparece só onde há ST (RS e PR) —
          em SC os três primeiros não existem e a faixa inteira sumiria em valores "—", que é o tipo
          de linha que faz o operador procurar o dado que faltou buscar.

          Fica numa faixa PRÓPRIA em vez de esticar a de cima: a primeira é a linha da tabela vista
          de perto (custo → desconto → preço → MC% → markup, na mesma ordem das colunas), e enfiar o
          ST no meio dela quebraria essa correspondência. Separadas, cada uma tem uma leitura.
        */}
        {st != null && (
          <div className={FAIXA_RESUMO}>
            <Resumo label="PMPF" valor={linha.vlPmpf == null ? "—" : formatCurrency(linha.vlPmpf)} />
            <Resumo label="ST" valor={formatCurrency(st)} />
            <Resumo
              label="Pç. c/ ST"
              valor={linha.vlComSt == null ? "—" : formatCurrency(linha.vlComSt)}
            />
            {/* MC em reais: a mesma "Sobra" que a aba Memória abre passo a passo. */}
            <Resumo label="MC R$" valor={vlMc == null ? "—" : formatCurrency(vlMc)} />
          </div>
        )}

        <div className={cn("shrink-0 border-b bg-card py-2", FAIXA)}>
          {/* TRÊS abas com rótulo de uma palavra: cabem em 3 colunas até em 375px. Os ícones somem
              no mobile (`hidden sm:inline`) — ali o espaço é do texto. */}
          <SegmentedTabs
            value={abaAtiva}
            onValueChange={(v) => setAba(v as Aba)}
            className="sm:max-w-sm"
            options={abas.map((a) => ({
              value: a,
              label: ABA_ROTULO[a],
              icon: (() => {
                const Icone = ABA_ICONE[a];
                return <Icone className="mr-1.5 hidden h-3.5 w-3.5 sm:inline" />;
              })(),
            }))}
          />
        </div>

        {/* Corpo rolável: faixas contínuas, separadas por 1px de ponta a ponta. */}
        <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
          {abaAtiva === "editar" ? (
            <>
              <div className={cn("flex items-center gap-2 bg-muted/40 py-2", FAIXA)}>
                <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Custo e preço
                </h3>
              </div>
              {/* 4 colunas, na ordem do `ITEM_COLUNAS`: Custo · Pç. venda · MC % · Markup na 1ª
                  linha (a ordem da tabela e do resumo), e as duas verbas na 2ª quando é cotação.
                  No mobile, 2 por linha — um campo de moeda por linha inteira desperdiçava a tela. */}
              <div className={cn("grid grid-cols-2 gap-3 py-3 sm:grid-cols-4", FAIXA)}>
                {camposPreco({ tipo, uf }).map((c) => {
                  /* O custo tem regra própria: só existe onde há conta (produto com regra
                     tributária) e, informado, mostra o caminho de volta ao da consulta — o mesmo
                     desenho dos parâmetros por item, logo abaixo. */
                  const ehCusto = c.key === "vlCusto";
                  const bloqueado = ehCusto && !aceitaCustoInformado(linha);
                  const simulado = ehCusto && custoSimulado;
                  return (
                    <div key={c.key} className="min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={`item-${c.key}`} className="text-xs text-muted-foreground">
                          {c.label}
                        </Label>
                        {simulado && (
                          <button
                            type="button"
                            onClick={() => onEditar(c.key, null)}
                            title={`Voltar ao custo da consulta (${formatCurrency(linha.vlCustoConsulta ?? 0)})`}
                            className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                          >
                            <Undo2 className="h-3 w-3" />
                            da consulta
                          </button>
                        )}
                      </div>
                      <NumericInput
                        id={`item-${c.key}`}
                        value={valorDoCampo(c.key)}
                        onChange={(v) => onEditar(c.key, v)}
                        min={c.min}
                        max={c.max}
                        disabled={bloqueado}
                        /* Custo apagado volta ao da consulta: o placeholder diz qual é. */
                        placeholder={
                          ehCusto && linha.vlCustoConsulta != null
                            ? formatNumber(linha.vlCustoConsulta)
                            : "—"
                        }
                        sufixo={c.formato === "percentual" ? "%" : undefined}
                        className={cn(
                          "mt-1 h-10",
                          simulado && "border-amber-400 dark:border-amber-700",
                        )}
                      />
                      {bloqueado && (
                        <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                          Sem regra tributária no estado — não há conta para simular.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className={cn("flex items-center gap-2 bg-muted/40 py-2", FAIXA)}>
                <Calculator className="h-3.5 w-3.5 text-muted-foreground" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Parâmetros deste item
                </h3>
                {proprios.length > 0 && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    {proprios.length === 1 ? "1 ajuste" : `${proprios.length} ajustes`}
                  </span>
                )}
              </div>
              <div className={cn("grid grid-cols-1 gap-3 py-3 sm:grid-cols-3", FAIXA)}>
                {/* ⚠️ Recortado como as colunas: a taxa extra sobre o ST só existe no RS. Sem este
                    filtro a modal ofereceria em SC um campo que a grade não mostra, o export não
                    leva e a consulta 1026 nem recebe — o operador preencheria e nada aconteceria. */}
                {PARAMETROS_DO_ITEM.filter((key) => colunaAplicavel({ tipo, uf }, COLUNA[key]!)).map((key) => {
                  const c = COLUNA[key]!;
                  const proprio = valorDoCampo(key);
                  const herdado = parametrosRegistro[key];
                  return (
                    <div key={key} className="min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={`item-${key}`} className="text-xs text-muted-foreground">
                          {c.label}
                        </Label>
                        {/* Só aparece quando há override — é o caminho de volta ao registro, e
                            deixar sempre visível sugeriria que há algo a desfazer quando não há. */}
                        {proprio != null && (
                          <button
                            type="button"
                            onClick={() => onEditar(key, null)}
                            title="Voltar ao parâmetro do registro"
                            className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                          >
                            <Undo2 className="h-3 w-3" />
                            do registro
                          </button>
                        )}
                      </div>
                      <NumericInput
                        id={`item-${key}`}
                        value={proprio}
                        onChange={(v) => onEditar(key, v)}
                        min={c.min}
                        max={c.max}
                        /* Vazio = herda. O placeholder mostra QUAL valor está valendo, então o
                           campo em branco não parece "sem parâmetro". */
                        placeholder={herdado == null ? "—" : formatNumber(herdado)}
                        sufixo="%"
                        className={cn(
                          "mt-1 h-10",
                          proprio != null && "border-amber-400 dark:border-amber-700",
                        )}
                      />
                    </div>
                  );
                })}
              </div>
            </>
          ) : abaAtiva === "memoria" ? (
            <>
              {/* Sem faixa de título: a aba já se chama "Memória", e repetir custaria a altura que
                  falta no mobile. Mesmo motivo na aba Produto. */}
              <MemoriaCalculo blocos={blocos} faixaClassName={FAIXA} />
            </>
          ) : (
            /* Aba Produto: a ficha do catálogo. 2 colunas no mobile, 3 no desktop. */
            <dl className={cn("grid grid-cols-2 gap-x-4 gap-y-3 py-3 sm:grid-cols-3", FAIXA)}>
              {campos.map((c) => (
                <div key={c.label} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{c.label}</dt>
                  <dd className="truncate text-sm text-foreground" title={c.valor}>
                    {c.valor}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        {/* Rodapé FIXO: andar pela seleção sem fechar a modal + desfazer o item. */}
        {/* `flex-wrap` + `justify-between`: em tela estreita o Restaurar cai para a linha de baixo
            em vez de espremer a navegação (três botões não cabem em 375px). */}
        <div
          className={cn(
            "flex shrink-0 flex-wrap items-center justify-between gap-2 border-t bg-card py-3",
            FAIXA,
          )}
        >
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={onAnterior}
              disabled={!onAnterior}
              className="min-w-0"
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onProximo}
              disabled={!onProximo}
              className="min-w-0"
            >
              Próximo
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
          {podeRestaurar && onRestaurar && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onRestaurar}
              title="Voltar aos valores da consulta (custo, preço, MC%, markup e parâmetros)"
              className="text-muted-foreground hover:text-teal-700"
            >
              <RotateCcw className="mr-1.5 h-4 w-4" />
              Restaurar
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
