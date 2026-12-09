import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Download,
  Check,
  ChevronDown,
  FileSpreadsheet,
  Layers,
  PackageSearch,
  PenLine,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import { cn, formatCurrency, formatNumber } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import NumericInput from "@/components/NumericInput";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import ConfirmDialog from "@/components/ConfirmDialog";
import { DataTablePagination } from "@/components/DataTablePagination";
import CurvaTag from "./CurvaTag";
import AlertaFiscal from "./AlertaFiscal";
import MedicamentoTag from "./MedicamentoTag";
import { contar, plural } from "@/lib/plural";
import { semSelecaoDeTexto, useRangeSelection } from "@/hooks/useRangeSelection";
import { useLarguraColunas } from "@/hooks/useLarguraColunas";
import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import {
  aplicarFiltrosColuna,
  contarColunasFiltradas,
  type FiltroColunas,
  type LarguraColunas,
} from "@shared/tabelaColunas";
import {
  DATA_TABLE_EL,
  DATA_TABLE_HEAD_ROW,
  DATA_TABLE_SHELL,
  LINHA_MARCADA_FILETE,
  LINHA_MARCADA_FUNDO,
  LINHA_ZEBRA,
} from "@/components/dataTable";
import ItemDetalheModal, { type FichaProduto } from "./ItemDetalheModal";
import ImportarCustosModal from "@/components/ImportarCustosModal";
import type { CustosPorCodigo } from "@shared/importacaoCustos";
import {
  CURVAS_ABC,
  ITEM_COLUNAS,
  aceitaCustoInformado,
  custoInformado,
  editarCusto,
  itemColunasEmMassa,
  itemColunasTabela,
  PARAMETROS_DO_ITEM,
  aplicarEmMassa,
  contarPorCurva,
  curvaDoItem,
  mcMaxima,
  parametrosProprios,
  premissasDoItem,
  recalcularLinha,
  type CampoEmMassa,
  type CampoRecalculo,
  type CurvaAbc,
  type FormatoColuna,
  type ItemPrecificacao,
  type ParametrosBase,
  type TipoAplicacao,
  type Uf,
} from "@shared/precificador";

/**
 * Etapa 6 — **produtos** (itens precificados).
 *
 * A lista vem do sub-fluxo de escolha (`SelecaoProdutos`: categoria → valores), já com os campos
 * que vêm da consulta (estoque, custo, ICMS, ST).
 *
 * ─── A TABELA É DE LEITURA (set/2026) ──────────────────────────────────────────────────────────
 * Há **dois** caminhos para alterar valores, e nenhum deles é a célula:
 *  • **em massa**, no quadro "Aplicar em massa" (MC%, Markup, Verba R$, Verba %) — e a
 *    **MC% por curva** (A/B/C), que atinge só os itens daquela curva, aplicada DEPOIS dos gerais;
 *  • **item a item**, na modal (`ItemDetalheModal`), aberta pelo **nome do produto** — que por
 *    isso é estilizado como link (o lápis saiu em set/2026: abria a mesma modal).
 *
 * O motivo: com 14 colunas e rolagem horizontal, editar na grade obrigava a caçar a célula certa
 * sem ver a conta que ela produz. Na modal o campo, o efeito e a memória do cálculo ficam juntos —
 * e é lá que moram os **parâmetros por item** (comissão/outras despesas/frete), que não caberiam
 * como mais três colunas. A modal navega entre itens na ordem exibida, então precificar a seleção
 * inteira não virou abrir-e-fechar.
 *
 * As colunas saem de `ITEM_COLUNAS` (shared/precificador.ts): incluir/remover campo é editar aquela
 * lista — a tabela (`itemColunasTabela`), os formatos, o formulário da modal, a barra de aplicação
 * em massa e o export acompanham sozinhos. Coluna que só vale em UMA aplicação declara `soEm` lá e
 * some das quatro de uma vez (é o caso da **verba**, só de cotação).
 *
 * **Pç. venda ↔ MC% ↔ Markup se recalculam entre si** (set/2026): os três são amarrados pelo preço,
 * então editar um redefine os outros dois — e o ICMS R$, que sai do preço. A conta é a mesma da
 * consulta de cálculo da região (1026/1032), implementada como função pura em `recalcularLinha` (shared): aqui
 * só chamamos, sem duplicar fórmula. Roda no navegador, instantâneo, sem ida ao servidor.
 *
 * O campo digitado **nunca é reescrito** — quem digita MC% 55,32 continua vendo 55,32, mesmo que o
 * preço encontrado tenha mais casas (a exibição arredonda; a conta usa o valor cheio).
 */

/**
 * Linhas por página da grade.
 *
 * 100 é o maior número que ainda rola liso com as ~20 colunas, as congeladas e os funis — e é
 * bastante para o operador varrer um fornecedor inteiro sem paginar. Ver o bloco de paginação
 * abaixo para o porquê de existir.
 */
const LINHAS_POR_PAGINA = 100;

/** Linha da tabela: o item persistido + a descrição do produto (que vem da consulta, não do banco). */
export interface ItemLinha extends ItemPrecificacao {
  descricao: string;
  /**
   * O que a consulta de cálculo sugeriu para este produto — guardado para o botão **restaurar**
   * devolver a linha ao estado original depois de o operador mexer. Só existe em memória: não é
   * enviado ao salvar (a página descarta antes da mutation).
   */
  sugerido?: {
    vlVenda: number | null;
    mcProduto: number | null;
    mkProduto: number | null;
    vlIcms: number | null;
    pcDesconto: number | null;
  };
}

export interface EtapaItensProps {
  itens: ItemLinha[];
  onChange: (itens: ItemLinha[]) => void;
  /**
   * Comissão, outras despesas e frete do REGISTRO (etapa 5) — a base que cada item herda quando não
   * tem parâmetro próprio. A resolução mora em `premissasDoItem`, no shared.
   */
  parametros: ParametrosBase;
  /**
   * Aplicação do registro — decide quais colunas EXISTEM (ver `soEm` no `ITEM_COLUNAS`). Hoje isso
   * é a verba, que só vale em cotação. `null` = ainda não escolhida: nada some.
   */
  tipo: TipoAplicacao | null;
  /** Região do registro: recorta as colunas de ST, que só existem no RS (`soEmUf`). */
  uf: Uf;
  /** Caminho que originou a lista, ex.: "Fornecedor", "Nome do produto", "Planilha". */
  origemSelecao?: string;
  /** Volta ao sub-fluxo de escolha (categoria → valores). */
  onTrocarSelecao: () => void;
  /**
   * Exportar .xlsx. Recebe os códigos MARCADOS (vazio = todos, a regra dos painéis de estoque, que
   * o servidor aplica) e as linhas **na ordem exibida** — quem ordenou por MC% espera a planilha
   * na mesma ordem que está vendo, não na ordem em que a consulta devolveu.
   */
  onExportar: (codigos: number[], itensNaOrdem: ItemLinha[]) => void;
  exportando?: boolean;
  /**
   * Ficha dos produtos por código, para o detalhe do item. Vem da consulta da seleção; ao **retomar
   * um rascunho** ainda não há (nada foi consultado), e o modal mostra só a memória do cálculo.
   */
  fichas?: Map<number, FichaProduto>;
}

/**
 * Fundo das linhas. A zebra é inline (e repetida nas células congeladas) porque elas precisam
 * COBRIR o conteúdo que rola por baixo — classe no `<tr>` não alcança célula sticky.
 *
 * `MARCADA` é o realce padrão de seleção do projeto (`dataTable.ts`). Era teal-50, claro demais:
 * ao lado da zebra a linha marcada quase não se distinguia (nov/2026).
 */
const FUNDO = { ...LINHA_ZEBRA, marcada: LINHA_MARCADA_FUNDO } as const;

/** Filete teal na borda esquerda da linha marcada (inset: não desloca o layout, como faria border). */
const FILETE_MARCADA = LINHA_MARCADA_FILETE;

/** O que o ConfirmDialog de exclusão está prestes a apagar. */
type AlvoExclusao =
  | { tipo: "lote" }
  | { tipo: "item"; cdProduto: number; descricao: string };

/**
 * A coluna é de TEXTO? Decide alinhamento (texto à esquerda, número à direita, como em planilha),
 * truncagem e `tabular-nums`. Derivado do formato declarado no registro — nenhuma lista de exceções
 * por chave, então coluna de texto nova já nasce alinhada certo.
 */
function ehTexto(formato: FormatoColuna): boolean {
  return formato === "texto" || formato === "codigo";
}

/** Exibição de leitura conforme o formato declarado na coluna. */
function formatar(valor: number | null, formato: FormatoColuna): string {
  if (valor == null) return "—";
  switch (formato) {
    case "moeda":
      return formatCurrency(valor);
    case "percentual":
      return `${formatNumber(valor)}%`;
    case "quantidade":
      return formatNumber(valor);
    default:
      return String(valor);
  }
}

export default function EtapaItens({
  itens,
  onChange,
  parametros,
  tipo,
  uf,
  origemSelecao,
  onTrocarSelecao,
  onExportar,
  exportando,
  fichas,
}: EtapaItensProps) {
  /** Item aberto no detalhe (memória do cálculo + ficha). */
  const [detalhe, setDetalhe] = useState<number | null>(null);
  /** Coluna ordenada (`descricao` = a coluna Produto). Nada escolhido = ordem que veio da consulta. */
  const [ordem, setOrdem] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  /**
   * O que está para ser excluído — `null` = nada. Um estado só para os DOIS caminhos (lixeira da
   * linha e botão do lote): antes a lixeira apagava direto, sem confirmar, e só o lote perguntava.
   * Exclusão aqui é irreversível de fato (para trazer o item de volta é preciso refazer a seleção),
   * então os dois passam pela mesma porta.
   */
  const [aExcluir, setAExcluir] = useState<AlvoExclusao | null>(null);
  /** Modal "Importar custos" (planilha com código ou EAN + custo). */
  const [importarCustos, setImportarCustos] = useState(false);

  /** Filtro por coluna (o funil do cabeçalho): `{ curva: ["A"], fornecedor: ["EMS S/A"] }`. */
  const [filtrosColuna, setFiltrosColuna] = useState<FiltroColunas>({});

  /**
   * Larguras PADRÃO da grade: as do registro, mais a coluna Produto (que não vem de `ITEM_COLUNAS`,
   * é montada à mão com nome + código). Checkbox e ações ficam de fora de propósito — são as duas
   * primeiras colunas congeladas, e o `left` das seguintes é a soma das larguras delas; deixar o
   * operador encolher uma delas descolaria o congelamento.
   */
  /* As colunas que ESTA aplicação tem — verba só existe em cotação (ver `soEm` no registro). */
  const ctxColunas = useMemo(() => ({ tipo, uf }), [tipo, uf]);
  const colunasTabela = useMemo(() => itemColunasTabela(ctxColunas), [ctxColunas]);
  const colunasEmMassa = useMemo(() => itemColunasEmMassa(ctxColunas), [ctxColunas]);

  /* ⚠️ As larguras padrão saem do registro INTEIRO, não do recorte: a chave é do operador, guardada
     por tabela no `localStorage`, e encolhê-la conforme a aplicação faria a mesma grade nascer com
     larguras diferentes em cotação e em precificação. Chave a mais no mapa não custa nada. */
  const larguraPadrao = useMemo<LarguraColunas>(() => {
    const p: LarguraColunas = { descricao: 280 };
    for (const c of ITEM_COLUNAS) if (c.key !== "cdProduto") p[c.key] = c.largura;
    return p;
  }, []);
  /* Produto é a última coluna congelada (o `left` das seguintes sai dela): fica FIXA. As colunas de
     dado se movem, ocultam e destacam (`grade`). */
  const rotulosColunas = useMemo(
    () => ({ descricao: "Produto", ...Object.fromEntries(ITEM_COLUNAS.map((c) => [c.key, c.label])) }),
    [],
  );
  const col = useLarguraColunas("precificador-itens", larguraPadrao, { fixas: ["descricao"], rotulos: rotulosColunas });
  const exibidasTabela = col.grade.ordenar(colunasTabela.filter((c) => c.key !== "cdProduto"));

  /**
   * Texto EXIBIDO de uma célula — é por ele que o filtro de coluna trabalha.
   *
   * Quem vê "12%" na tela marca "12%": filtrar pelo dado cru faria 12 e 12.00 virarem duas opções
   * para o mesmo número. Mesma função que a célula usa para desenhar, então a lista do funil nunca
   * diverge do que está na grade.
   */
  const textoDaColuna = useCallback((item: ItemLinha, key: string): string => {
    if (key === "descricao") return item.descricao;
    const c = ITEM_COLUNAS.find((x) => x.key === key);
    if (!c) return "";
    const valor = item[key as keyof ItemPrecificacao];
    if (c.formato === "texto" || c.formato === "codigo") {
      return valor == null || valor === "" ? "" : String(valor);
    }
    return formatar(valor as number | null, c.formato);
  }, []);

  /** Primeiro clique ordena crescente; nos seguintes, alterna — convenção dos outros painéis. */
  function ordenarPor(key: string) {
    setOrdem((o) => (o?.key === key ? { key, dir: o.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  }

  /**
   * Linhas na ordem EXIBIDA. Duas decisões:
   *  • **nulo vai sempre para o fim**, nos dois sentidos — um preço em branco não deve disputar o
   *    primeiro lugar por ser "menor";
   *  • ordenação **estável** (o array é copiado e o critério é único), então itens empatados mantêm
   *    a ordem anterior em vez de dançar a cada clique.
   */
  const filtradas = useMemo(
    () => aplicarFiltrosColuna(itens, filtrosColuna, textoDaColuna),
    [itens, filtrosColuna, textoDaColuna],
  );
  const colunasFiltradas = contarColunasFiltradas(filtrosColuna);

  const linhas = useMemo(() => {
    if (!ordem) return filtradas;
    const { key, dir } = ordem;
    const sinal = dir === "asc" ? 1 : -1;
    return [...filtradas].sort((a, b) => {
      if (key === "descricao") return a.descricao.localeCompare(b.descricao, "pt-BR") * sinal;
      const va = a[key as keyof ItemPrecificacao] as number | string | null;
      const vb = b[key as keyof ItemPrecificacao] as number | string | null;
      if (va == null && vb == null) return 0;
      if (va == null) return 1; // nulo no fim, independente da direção
      if (vb == null) return -1;
      /* Coluna de TEXTO (a curva: "A" < "B" < "C") — subtrair daria NaN e a ordem não mudaria. */
      if (typeof va === "string" || typeof vb === "string") {
        return String(va).localeCompare(String(vb), "pt-BR") * sinal;
      }
      return (va - vb) * sinal;
    });
  }, [filtradas, ordem]);

  /**
   * **Paginação da grade** (set/2026) — não é preferência de layout, é o que torna a importação por
   * planilha utilizável: o arquivo real tem ~4 mil linhas, e renderizar tudo de uma vez põe ~80 mil
   * células no DOM (20 colunas), com colunas congeladas, medição de largura e os funis por cima.
   * Não dá erro: dá rolagem picotada e filtro lento. Fatiar é a resposta mais barata e usa o
   * `DataTablePagination` que o projeto já tem — virtualizar exigiria dependência nova e brigaria
   * com o `position: sticky` das congeladas.
   *
   * ⚠️ Escopo do que é "visível": a **seleção e o Shift+clique** valem na PÁGINA (é o contrato do
   * `useRangeSelection`, que recebe os ids visíveis), e por tabela grande é o que se espera — marcar
   * quatro mil linhas sem ver é o acidente que a paginação evita. Já o **export**, a **aplicação em
   * massa** e o **‹ Anterior / Próximo › da modal** seguem alcançando a lista inteira: são ações
   * sobre o conjunto, e limitá-las à página seria uma armadilha silenciosa.
   */
  const [pagina, setPagina] = useState(1);
  const linhasPagina = useMemo(
    () => linhas.slice((pagina - 1) * LINHAS_POR_PAGINA, pagina * LINHAS_POR_PAGINA),
    [linhas, pagina],
  );
  /* Filtrar ou reordenar refaz o conjunto sob os pés: voltar à primeira página é o que o operador
     espera. ⚠️ Excluir uma linha NÃO reseta — quem apagou o item da página 5 continua na página 5;
     o que existe é um limite, para a página não sobreviver ao desaparecimento dela. */
  useEffect(() => setPagina(1), [filtrosColuna, ordem]);
  const totalPaginas = Math.max(1, Math.ceil(linhas.length / LINHAS_POR_PAGINA));
  useEffect(() => {
    if (pagina > totalPaginas) setPagina(totalPaginas);
  }, [pagina, totalPaginas]);

  /* Seleção padrão do projeto: ids na ORDEM EXIBIDA (já paginada) — é o que o Shift usa de
     intervalo. O Set de marcados sobrevive à troca de página; o "marcar todos" do cabeçalho vale
     para a página, como em qualquer grade paginada. */
  const sel = useRangeSelection(linhasPagina.map((i) => i.cdProduto));
  const [massa, setMassa] = useState<Record<CampoEmMassa, number | null>>({
    mcProduto: null,
    mkProduto: null,
    vlVerba: null,
    pcVerba: null,
  });
  /** MC% a aplicar **por curva** — trata a cauda (C) diferente do topo (A) num passe só. */
  const [massaCurva, setMassaCurva] = useState<Record<CurvaAbc, number | null>>({
    A: null,
    B: null,
    C: null,
  });
  const porCurva = useMemo(() => contarPorCurva(itens), [itens]);
  /* Quem pode receber custo informado (a importação pergunta linha a linha — Set, não `find`, porque
     a planilha real tem ~4 mil linhas contra uma seleção do mesmo tamanho). */
  const aceitamCusto = useMemo(
    () => new Set(itens.filter(aceitaCustoInformado).map((i) => i.cdProduto)),
    [itens],
  );

  /** Premissas EFETIVAS da linha: impostos do produto + parâmetros (do item, ou do registro). */
  const premissasDe = (item: ItemLinha) => premissasDoItem(item, parametros);

  function editarCelula(cdProduto: number, key: string, valor: number | null) {
    onChange(
      itens.map((i) => {
        if (i.cdProduto !== cdProduto) return i;

        /* Custo: mantém o markup e refaz preço e MC% (`editarCusto`, shared). Vazio volta ao custo
           da consulta. É o único campo que mexe no custo — os outros nunca o tocam. */
        if (key === "vlCusto") return editarCusto(i, valor, premissasDe(i));

        /* Parâmetro do item (comissão/outras despesas/frete): muda a DEDUÇÃO, então a linha inteira
           tem de ser refeita. Mantemos o **preço** e recalculamos MC%/markup/ICMS a partir dele — o
           preço é o número que o operador acabou de decidir; se a intenção fosse preservar a MC,
           bastaria trocar o campo do `recalcularLinha` abaixo para "mcProduto". */
        if ((PARAMETROS_DO_ITEM as readonly string[]).includes(key)) {
          const comParametro = { ...i, [key]: valor } as ItemLinha;
          return {
            ...comParametro,
            ...recalcularLinha(comParametro, "vlVenda", comParametro.vlVenda, premissasDe(comParametro)),
          };
        }

        if (key !== "vlVenda" && key !== "mcProduto" && key !== "mkProduto") {
          return { ...i, [key]: valor };
        }
        /* Os três campos do preço são amarrados: o editado fica como digitado e os outros dois
           (mais o ICMS R$) saem da regra pura. */
        const calculada = recalcularLinha(i, key as CampoRecalculo, valor, premissasDe(i));
        if (calculada.vlVenda == null && valor != null && key === "mcProduto") {
          const teto = mcMaxima(premissasDe(i));
          toast.error(
            `MC% de ${valor}% é inalcançável neste produto — o máximo é ${teto.toFixed(2)}% (deduções + custo).`,
          );
        }
        return { ...i, ...calculada };
      }),
    );
  }

  /**
   * A linha difere da sugestão da consulta? É o que decide mostrar o botão restaurar — só aparece
   * quando há o que desfazer, como no Pescador.
   */
  function foiEditada(i: ItemLinha): boolean {
    /* Parâmetro próprio conta como edição mesmo sem `sugerido` (rascunho reaberto): é a única pista
       de que aquela linha não segue o registro. */
    if (parametrosProprios(i).length > 0 || custoInformado(i)) return true;
    const s = i.sugerido;
    if (!s) return false;
    return (
      i.vlVenda !== s.vlVenda ||
      i.mcProduto !== s.mcProduto ||
      i.mkProduto !== s.mkProduto ||
      i.vlIcms !== s.vlIcms
    );
  }

  /**
   * Volta a linha aos valores que vieram da consulta: **limpa os parâmetros próprios** (o item volta
   * a herdar os do registro) e o **custo informado** (volta ao da consulta). Verba e demais campos
   * ficam como estão.
   *
   * Sem a sugestão da consulta (rascunho reaberto) a linha é refeita a partir do PREÇO atual —
   * devolver o custo e os parâmetros sem refazer a conta deixaria na tela uma MC% calculada com o
   * custo e a comissão que acabaram de sair.
   */
  function restaurar(cdProduto: number) {
    onChange(
      itens.map((i) => {
        if (i.cdProduto !== cdProduto) return i;
        const base: ItemLinha = {
          ...i,
          pcComissao: null,
          pcExtra: null,
          pcFrete: null,
          vlCusto: i.vlCustoConsulta ?? i.vlCusto,
        };
        if (i.sugerido) return { ...base, ...i.sugerido };
        return { ...base, ...recalcularLinha(base, "vlVenda", base.vlVenda, premissasDe(base)) };
      }),
    );
  }

  /**
   * Aplica os custos de uma planilha (`ImportarCustosModal`) — cada item casado passa pela MESMA
   * `editarCusto` da modal, então importar e digitar produzem a mesma linha. Itens fora da planilha
   * ficam como estão.
   */
  function aplicarCustos(custos: CustosPorCodigo) {
    onChange(
      itens.map((i) => {
        const custo = custos[i.cdProduto];
        return custo == null ? i : editarCusto(i, custo, premissasDe(i));
      }),
    );
  }

  function remover(cdProduto: number) {
    onChange(itens.filter((i) => i.cdProduto !== cdProduto));
    /* Sai da seleção junto: senão o contador seguiria contando um item que não está mais na tabela
       (e o "Exportar N" mandaria um código inexistente). */
    if (sel.isSelected(cdProduto)) sel.toggle(cdProduto);
  }

  /** Exclui de uma vez os itens marcados — o atalho para descartar um lote da seleção. */
  function removerSelecionados() {
    const marcados = sel.selecionados;
    if (marcados.size === 0) return;
    onChange(itens.filter((i) => !marcados.has(i.cdProduto)));
    sel.clear();
    toast.success(
      `${contar(marcados.size, "item", "itens")} ` +
        `${plural(marcados.size, "removido", "removidos")} da precificação.`,
    );
  }

  /**
   * Aplica MC% (com o recálculo do preço) a um subconjunto — `curva` ausente = todos.
   *
   * `recalcularLinha` já devolve o campo editado junto dos derivados, então uma passada resolve
   * valor + preço + markup + ICMS. Filtrar aqui é o que permite mexer só na cauda **sem** refazer a
   * conta das outras linhas: recalcular uma linha intocada reescreveria um preço que o operador
   * ajustou a dedo na modal.
   */
  function aplicarMc(
    lista: ItemLinha[],
    valor: number | null,
    curva?: CurvaAbc,
  ): ItemLinha[] {
    return lista.map((i) =>
      curva && curvaDoItem(i) !== curva
        ? i
        : { ...i, ...recalcularLinha(i, "mcProduto", valor, premissasDe(i)) },
    );
  }

  /* O que está preenchido na barra — e só entre os campos que EXISTEM nesta aplicação (verba só em
     cotação) e as curvas que têm item: é o mesmo conjunto que decide o botão e o que é aplicado,
     então o botão nunca fica ativo para um gesto que não faria nada. */
  const preenchidos = colunasEmMassa
    .map((c) => c.key as CampoEmMassa)
    .filter((k) => massa[k] != null);
  const curvasPreenchidas = CURVAS_ABC.filter((c) => massaCurva[c] != null && porCurva[c] > 0);
  const totalPreenchido = preenchidos.length + curvasPreenchidas.length;

  function limparMassa() {
    setMassa({ mcProduto: null, mkProduto: null, vlVerba: null, pcVerba: null });
    setMassaCurva({ A: null, B: null, C: null });
  }

  /**
   * Aplica os campos preenchidos e **esvazia a barra**: o valor passa a morar nas linhas, e deixá-lo
   * no campo convidaria a um segundo clique que reaplicaria por cima de ajustes feitos depois, item a
   * item, na modal.
   */
  function aplicarTodos() {
    if (itens.length === 0 || totalPreenchido === 0) return;
    const curvas = curvasPreenchidas;
    let resultado = itens;
    for (const campo of preenchidos) {
      if (campo === "mcProduto") {
        resultado = aplicarMc(resultado, massa[campo]);
        continue;
      }
      resultado = aplicarEmMassa(resultado, campo, massa[campo]) as ItemLinha[];
      /* Markup em massa também precisa refletir no preço — senão a tabela mostraria um markup que
         não corresponde ao valor da coluna Pç. venda. */
      if (campo === "mkProduto") {
        resultado = resultado.map((i) => ({
          ...i,
          ...recalcularLinha(i, campo, massa[campo], premissasDe(i)),
        }));
      }
    }
    /* Curva DEPOIS dos gerais, de propósito: o mais específico vence. Assim "MC 25 em todos + MC 18
       na C" faz o que se lê, em vez de o geral apagar o ajuste da cauda. */
    for (const curva of curvas) resultado = aplicarMc(resultado, massaCurva[curva], curva);

    onChange(resultado);
    const partes: string[] = [];
    if (preenchidos.length > 0) {
      const rotulos = preenchidos.map((c) => ITEM_COLUNAS.find((col) => col.key === c)?.label ?? c);
      partes.push(`${rotulos.join(", ")} em ${contar(itens.length, "item", "itens")}`);
    }
    for (const c of curvas) {
      partes.push(`MC da curva ${c} em ${contar(porCurva[c], "item", "itens")}`);
    }
    toast.success(`Aplicado: ${partes.join(" · ")}.`);
    limparMassa();
  }

  /* Item aberto na modal + a posição dele na ordem exibida (para o ‹ anterior / próximo ›). */
  const indiceAberto = detalhe == null ? -1 : linhas.findIndex((i) => i.cdProduto === detalhe);
  const itemAberto = detalhe == null ? undefined : itens.find((i) => i.cdProduto === detalhe);

  return (
    <div className="space-y-4">
      {/* Pendências fiscais ANTES da tabela: é o que explica as linhas com "—" logo abaixo. Vale nos
          três caminhos de escolha, porque a pendência é do PRODUTO, não do caminho. */}
      <AlertaFiscal itens={itens} uf={uf} />

      {/* Cabeçalho em DUAS faixas, não uma linha dividida: a barra de ações cresce com o módulo, e
          na mesma linha do resumo ela acabava empurrada para fora do cartão. Separada, ela QUEBRA
          LINHA em vez de estourar. */}
      <div className="space-y-2">
        <p className="min-w-0 truncate text-sm text-muted-foreground">
          {/* Com filtro de coluna ativo a contagem vira "X de Y": esconder o total faria a tabela
              parecer ter perdido itens. */}
          {colunasFiltradas > 0 ? (
            <>
              <strong className="text-foreground">{filtradas.length}</strong> de {itens.length}{" "}
              {plural(itens.length, "produto", "produtos")}
            </>
          ) : (
            <>
              <strong className="text-foreground">{itens.length}</strong>{" "}
              {plural(itens.length, "produto", "produtos")} da seleção
            </>
          )}
          {origemSelecao && <> · {origemSelecao}</>}
        </p>

        {/* Barra de ações. À esquerda o que age sobre a SELEÇÃO (só existe com algo marcado); à
            direita o que age sobre a lista. Arquivo de entrada e de saída ficam num menu só,
            "Planilha": é o lugar onde a próxima importação entra sem empurrar mais um botão para a
            linha. No mobile os botões dividem a largura (`flex-1`) e quebram linha. */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Excluir em lote aparece SÓ com seleção: ao contrário do exportar, "nada marcado" aqui
              não pode significar "todos" — apagaria a precificação inteira num clique. */}
          {sel.selectedCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAExcluir({ tipo: "lote" })}
              className="flex-1 text-red-600 hover:bg-red-50 hover:text-red-700 sm:flex-none dark:hover:bg-red-950"
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Excluir {sel.selectedCount}
            </Button>
          )}
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={itens.length === 0}
                  className="flex-1 sm:flex-none"
                >
                  <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
                  {exportando ? "Exportando…" : "Planilha"}
                  <ChevronDown className="ml-1.5 h-3.5 w-3.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                {/* Mesma regra dos painéis de estoque: exporta os marcados ou todos. O rótulo diz
                    qual dos dois vai acontecer — "Exportar" seco esconderia que a seleção manda. */}
                <DropdownMenuItem
                  className="gap-2"
                  disabled={exportando}
                  onSelect={() => onExportar(Array.from(sel.selecionados), linhas)}
                >
                  <Download className="h-4 w-4 text-muted-foreground" />
                  {sel.selectedCount > 0
                    ? `Exportar ${contar(sel.selectedCount, "marcado", "marcados")}`
                    : "Exportar todos"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="gap-2" onSelect={() => setImportarCustos(true)}>
                  <Upload className="h-4 w-4 text-muted-foreground" />
                  Importar custos
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="outline"
              size="sm"
              onClick={onTrocarSelecao}
              className="flex-1 sm:flex-none"
            >
              Trocar seleção
            </Button>
          </div>
        </div>
      </div>

      {/* Aplicação em massa — UM quadro com três faixas (cabeçalho · campos · rodapé), como as
          modais do projeto: o rodapé é onde a ação mora, e o botão fica sempre no mesmo lugar.
          Os campos se dividem em dois GRUPOS com regra própria ("todos" × "por curva"), lado a lado
          a partir do `lg` e empilhados abaixo disso. Campo novo de aplicação em massa entra pelo
          registro (`emMassa` no `ITEM_COLUNAS`) e cai no primeiro grupo sozinho. */}
      {itens.length > 0 && (
        <section
          aria-labelledby="massa-titulo"
          className="divide-y divide-border rounded-lg border border-border bg-muted/30"
        >
          <header className="flex items-start gap-2 px-3 py-2.5 sm:px-4">
            <Layers className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <h3 id="massa-titulo" className="text-sm font-medium text-foreground">
                Aplicar em massa
              </h3>
              <p className="text-xs text-muted-foreground">
                Preencha só o que quer mudar
              </p>
            </div>
          </header>

          {/* Grade de 5 colunas IGUAIS no `lg`, com o MESMO vão (`gap-3`) fora e dentro dos grupos:
              assim todo campo tem exatamente a mesma largura (2 colunas + 1 vão, divididos em 2 =
              3 colunas + 2 vãos, divididos em 3 = 1 coluna). Proporção por `fr` dava campos de
              larguras diferentes entre os grupos. Abaixo do `lg` os grupos empilham. */}
          <div className="grid grid-cols-1 gap-x-3 gap-y-4 px-3 py-3 sm:px-4 lg:grid-cols-5">
            <GrupoMassa titulo="Todos os itens" className="lg:col-span-2">
              <div className="grid grid-cols-2 gap-3">
                {colunasEmMassa.map((c) => (
                  <CampoMassa
                    key={c.key}
                    id={`massa-${c.key}`}
                    rotulo={c.label}
                    valor={massa[c.key as CampoEmMassa]}
                    onChange={(v) => setMassa((m) => ({ ...m, [c.key as CampoEmMassa]: v }))}
                    min={c.min}
                    max={c.max}
                    percentual={c.formato === "percentual"}
                  />
                ))}
              </div>
            </GrupoMassa>

            <GrupoMassa titulo="MC % por curva" className="lg:col-span-3">
              <div className="grid grid-cols-3 gap-3">
                {CURVAS_ABC.map((c) => (
                  <CampoMassa
                    key={c}
                    id={`massa-curva-${c}`}
                    /* O mesmo selo da coluna Curva: o operador liga o campo à linha na tabela. */
                    rotulo={
                      <>
                        <CurvaTag valor={c} />
                        <span className="tabular-nums">{porCurva[c]}</span>
                      </>
                    }
                    rotuloTitle={contar(porCurva[c], "item", "itens") + ` na curva ${c}`}
                    valor={massaCurva[c]}
                    onChange={(v) => setMassaCurva((m) => ({ ...m, [c]: v }))}
                    min={ITEM_COLUNAS.find((col) => col.key === "mcProduto")?.min}
                    max={100}
                    percentual
                    /* Sem item naquela curva, preencher não faria nada e pareceria bug. */
                    disabled={porCurva[c] === 0}
                  />
                ))}
              </div>
            </GrupoMassa>
          </div>

          <footer className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-4">
            <div className="min-w-0 space-y-0.5 text-xs text-muted-foreground">
              {porCurva.semCurva > 0 && (
                <p>
                  {contar(porCurva.semCurva, "item", "itens")} sem curva só{" "}
                  {plural(porCurva.semCurva, "é alcançado", "são alcançados")} por "Todos os itens".
                </p>
              )}
              {/* O filtro de coluna muda o que se VÊ, não o que a barra alcança. Dizer isso é o que
                  evita o operador filtrar a curva C, aplicar 18% e só descobrir depois que os
                  outros itens foram junto. */}
              {colunasFiltradas > 0 && (
                <p className="font-medium text-amber-700 dark:text-amber-500">
                  Com filtro de coluna ativo, a aplicação alcança os {itens.length} itens da seleção
                  — inclusive os que não estão à vista.
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {totalPreenchido > 0 && (
                <Button variant="ghost" size="sm" onClick={limparMassa} className="flex-1 sm:flex-none">
                  Limpar
                </Button>
              )}
              {/* Ação primária do quadro: o botão padrão do projeto (cor da marca, hover pelo
                  próprio `Button`). Desabilitado até haver o que aplicar, e o rótulo conta os
                  campos — "Aplicar" seco num quadro com cinco campos não diz o que vai acontecer. */}
              <Button
                size="sm"
                onClick={aplicarTodos}
                disabled={totalPreenchido === 0}
                className="flex-1 sm:flex-none"
              >
                <Check className="h-3.5 w-3.5" />
                {totalPreenchido === 0
                  ? "Aplicar"
                  : `Aplicar ${contar(totalPreenchido, "campo", "campos")}`}
              </Button>
            </div>
          </footer>
        </section>
      )}

      {/* Estado da GRADE (filtro de coluna / larguras ajustadas). Só existe quando há o que
          desfazer — em repouso não ocupa uma linha da tela para dizer que está tudo normal. */}
      <EstadoDaGrade
        colunasFiltradas={colunasFiltradas}
        onLimparFiltros={() => setFiltrosColuna({})}
        larguraAjustada={col.ajustada}
        onRestaurarLarguras={col.restaurarTudo}
        grade={col.grade}
        filtros={filtrosColuna}
      />

      {/* Tabela */}
      {itens.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center">
          <PackageSearch className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            A seleção não trouxe produtos — use "Trocar seleção" para escolher outros.
          </p>
        </div>
      ) : (
        <div className={cn(DATA_TABLE_SHELL, "max-h-[60vh]")}>
          <table className={DATA_TABLE_EL}>
            <thead>
              <tr className={DATA_TABLE_HEAD_ROW}>
                {/* Seleção, ações e produto CONGELADOS à esquerda (padrão das tabelas do projeto):
                    a tabela rola bastante na horizontal, e sem isso some justamente o que identifica
                    a linha e o que age sobre ela. Os `left-*` são a soma das larguras anteriores
                    (40px do checkbox, +80px das ações) — em px para não depender da escala.

                    ⚠️ **Só a partir do `sm`** (640px): o bloco fixo soma 400px (40 + 80 + 280 do
                    Produto) e, num celular de 375px, ele é mais largo que a tela inteira — as
                    colunas de dados ficariam permanentemente embaixo dele, e rolar para o lado não
                    revelaria nada. No mobile a grade rola inteira; o cabeçalho segue fixo no topo
                    (`sticky top-0` sem `left`), que é o que ainda ajuda naquele tamanho. */}
                <th className="sticky top-0 z-[60] w-10 bg-slate-900 px-3 py-2 sm:left-0">
                  {/* Checkbox com `pointer-events-none`: o clique é do wrapper, que é quem consegue
                      ler o Shift (o `onCheckedChange` não expõe o evento). */}
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label="Selecionar todos"
                    onClick={sel.toggleAll}
                    onKeyDown={(e) => e.key === "Enter" && sel.toggleAll()}
                    className="flex cursor-pointer items-center"
                  >
                    <Checkbox
                      checked={sel.todasSelecionadas}
                      data-state={sel.algumaSelecionada ? "indeterminate" : undefined}
                      className="pointer-events-none border-slate-400 data-[state=checked]:border-teal-500 data-[state=checked]:bg-teal-500"
                    />
                  </span>
                </th>
                <th className="sticky top-0 z-[60] w-20 bg-slate-900 px-2 py-2 text-center text-xs font-semibold uppercase tracking-wide text-white sm:left-[40px]">
                  —
                </th>
                <th
                  {...col.propsDaColuna("descricao")}
                  className="sticky top-0 z-[60] bg-slate-900 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-white sm:left-[120px]"
                >
                  <ColunaCabecalho
                    coluna="descricao"
                    rotulo="Produto"
                    arraste={col.arraste}
                    grade={col.grade}
                    ordem={{
                      ativa: ordem?.key === "descricao",
                      direcao: ordem?.dir ?? "asc",
                      onOrdenar: () => ordenarPor("descricao"),
                    }}
                    filtro={{
                      linhas: itens,
                      valorDe: (i) => i.descricao,
                      valorDaColuna: textoDaColuna,
                      filtros: filtrosColuna,
                      onChange: setFiltrosColuna,
                    }}
                  />
                </th>
                {/* `itemColunasTabela(tipo)`: os parâmetros por item existem no registro mas não
                    viram coluna (moram na modal e no export), e a verba só existe em cotação. */}
                {exibidasTabela.map((c) => {
                  const aEsquerda = ehTexto(c.formato);
                  return (
                    <th
                      key={c.key}
                      {...col.propsDaColuna(c.key)}
                      className={cn(
                        "sticky top-0 z-30 bg-slate-900 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-white",
                        aEsquerda ? "text-left" : "text-right",
                      )}
                    >
                      <ColunaCabecalho
                        coluna={c.key}
                        rotulo={c.label}
                        align={aEsquerda ? "left" : "right"}
                        arraste={col.arraste}
                        grade={col.grade}
                        ordem={{
                          ativa: ordem?.key === c.key,
                          direcao: ordem?.dir ?? "asc",
                          onOrdenar: () => ordenarPor(c.key),
                        }}
                        filtro={{
                          linhas: itens,
                          valorDe: (i) => textoDaColuna(i, c.key),
                          valorDaColuna: textoDaColuna,
                          filtros: filtrosColuna,
                          onChange: setFiltrosColuna,
                        }}
                      />
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {linhasPagina.map((item, idx) => {
                const marcada = sel.isSelected(item.cdProduto);
                /* Um fundo só, calculado uma vez e repetido nas células congeladas — elas precisam
                   cobrir o que rola por baixo, então não basta pintar o `<tr>`. */
                const fundo = marcada ? FUNDO.marcada : idx % 2 ? FUNDO.impar : FUNDO.par;
                return (
                  <tr key={item.cdProduto} style={{ background: fundo }}>
                  <td
                    className="z-[25] w-10 cursor-pointer px-3 py-1.5 align-middle sm:sticky sm:left-0"
                    /* O filete teal é o que faz a linha marcada se ler como uma FAIXA, e não como
                       uma célula de cor diferente — a primeira coluna é congelada, então ele
                       acompanha a rolagem horizontal. */
                    style={{ background: fundo, boxShadow: marcada ? FILETE_MARCADA : undefined }}
                    onMouseDown={semSelecaoDeTexto}
                    onClick={(e) => sel.toggle(item.cdProduto, e.shiftKey)}
                  >
                    <Checkbox
                      checked={marcada}
                      aria-label={`Selecionar ${item.descricao}`}
                      className="pointer-events-none data-[state=checked]:border-teal-500 data-[state=checked]:bg-teal-500"
                    />
                  </td>
                  <td
                    className="z-[20] w-20 px-2 py-1.5 align-middle sm:sticky sm:left-[40px]"
                    style={{ background: fundo }}
                  >
                    {/* DUAS ações, sempre as mesmas duas: excluir e restaurar.
                        O lápis saiu (set/2026) — abria a MESMA modal que o nome do produto, e dois
                        caminhos para a mesma coisa numa grade só custam largura e atenção. Quem
                        orienta o clique agora é o nome, estilizado como link.
                        O restaurar não entra e sai mais: fica **desabilitado** enquanto não há o que
                        desfazer. Ícone que aparece do nada desloca o vizinho e faz o operador mirar
                        no lugar errado — pior que um ícone apagado, que ainda ensina que a ação
                        existe. */}
                    <div className="flex items-center justify-start gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remover ${item.descricao}`}
                        onClick={() =>
                          setAExcluir({
                            tipo: "item",
                            cdProduto: item.cdProduto,
                            descricao: item.descricao,
                          })
                        }
                        className="h-8 w-8 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                      {/* `title` no SPAN, não no botão: navegador não dispara evento de mouse em
                          elemento desabilitado, então a dica do estado "nada a restaurar" — que é
                          justamente quando ele está desabilitado — não apareceria. */}
                      <span
                        title={
                          foiEditada(item)
                            ? "Restaurar os valores da consulta"
                            : "Nada a restaurar: o item está como veio da consulta"
                        }
                      >
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={!foiEditada(item)}
                          aria-label={`Restaurar valores originais de ${item.descricao}`}
                          onClick={() => restaurar(item.cdProduto)}
                          className="h-8 w-8 text-slate-400 hover:text-teal-600 disabled:opacity-30"
                        >
                          <RotateCcw className="h-4 w-4" />
                        </Button>
                      </span>
                    </div>
                  </td>
                  <td
                    {...col.propsDaColuna("descricao")}
                    className="z-[20] px-3 py-2 align-middle sm:sticky sm:left-[120px]"
                    style={{ ...col.estiloDe("descricao"), background: fundo }}
                  >
                    {/* `min-w-0` deixa o nome truncar dentro da largura escolhida pelo operador —
                        sem ele o conteúdo empurraria a coluna de volta ao tamanho do texto. */}
                    <div className="min-w-0">
                      {/* O nome é o ÚNICO caminho para o detalhe desde que o lápis saiu, então ele
                          tem de se anunciar como clicável PARADO, não só no hover: texto teal
                          sublinhado, a convenção de link que o operador já lê sem pensar. O hover
                          escurece (teal-900) para continuar havendo resposta ao passar o mouse — um
                          alvo sem estado de hover parece congelado. */}
                      <button
                        type="button"
                        onClick={() => setDetalhe(item.cdProduto)}
                        title="Editar este item, ver a memória do cálculo e os dados do produto"
                        className="group/nome flex max-w-full items-center gap-1 text-left"
                      >
                        <span className="truncate text-sm text-teal-700 underline decoration-teal-700/30 underline-offset-2 group-hover/nome:text-teal-900 group-hover/nome:decoration-teal-900/60 dark:text-teal-400 dark:group-hover/nome:text-teal-300">
                          {item.descricao}
                        </span>
                        {/* Símbolo só quando É medicamento — a ausência informa o resto. */}
                        <MedicamentoTag tipo={item.tipoProduto} />
                        {/* Sem este aviso, uma MC diferente das linhas vizinhas não tem explicação
                            visível e parece defeito do cálculo. */}
                        {parametrosProprios(item).length > 0 && (
                          /* `title` num <span>: o ícone lucide é um SVG e não aceita a prop. */
                          <span
                            title={`Parâmetro próprio: ${parametrosProprios(item)
                              .map((k) => ITEM_COLUNAS.find((c) => c.key === k)?.label ?? k)
                              .join(", ")}`}
                            className="shrink-0"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5 text-amber-600" />
                          </span>
                        )}
                      </button>
                      <p className="text-xs tabular-nums text-slate-500">{item.cdProduto}</p>
                    </div>
                  </td>
                  {/* Tabela de LEITURA (set/2026): a edição toda acontece na modal do item, então
                      não há mais input em célula — o que sobrou é formatação. */}
                  {exibidasTabela.map((c) => {
                    const aEsquerda = ehTexto(c.formato);
                    const texto = textoDaColuna(item, c.key);
                    return (
                      <td
                        key={c.key}
                        {...col.propsDaColuna(c.key)}
                        className={cn(
                          "overflow-hidden px-3 py-1.5 align-middle",
                          aEsquerda ? "text-left" : "text-right",
                        )}
                      >
                        {c.key === "curva" ? (
                          /* Selo colorido em vez de número — a curva é a coluna de classificação. */
                          <CurvaTag valor={item.curva} />
                        ) : c.key === "vlCusto" && custoInformado(item) ? (
                          /* Custo SIMULADO: âmbar + símbolo, a mesma cor do parâmetro próprio. Sem
                             isto, uma MC diferente do esperado não teria explicação na linha — e a
                             planilha de quem recebe também diz ("Custo da consulta"). */
                          <span
                            title={`Custo informado — o da consulta é ${formatar(item.vlCustoConsulta ?? null, "moeda")}`}
                            className="flex items-center justify-end gap-1 text-sm font-medium tabular-nums text-amber-700 dark:text-amber-500"
                          >
                            <PenLine className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{texto}</span>
                          </span>
                        ) : (
                          <span
                            /* `title` só onde o texto pode não caber: número curto com tooltip é
                               ruído, nome de fornecedor truncado sem tooltip é informação perdida. */
                            title={aEsquerda ? texto || undefined : undefined}
                            className={cn(
                              "block truncate text-sm",
                              aEsquerda ? "text-slate-700" : "tabular-nums",
                              /* Campo de formulário destacado: é o que a modal muda, e o operador
                                 precisa achar o resultado da edição na linha. */
                              !aEsquerda && (c.editavel ? "font-medium text-slate-900" : "text-slate-700"),
                            )}
                          >
                            {texto === "" ? "—" : texto}
                          </span>
                        )}
                      </td>
                    );
                  })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {linhas.length > LINHAS_POR_PAGINA && (
        <DataTablePagination
          page={pagina}
          pageSize={LINHAS_POR_PAGINA}
          total={linhas.length}
          onPageChange={setPagina}
          itemLabel="produtos"
        />
      )}

      <ImportarCustosModal
        open={importarCustos}
        onOpenChange={setImportarCustos}
        descricao="Troca o custo dos itens da seleção em lote, mantendo o markup: preço e MC% são refeitos."
        produtos={itens.map((i) => ({
          codigo: i.cdProduto,
          ean: i.codigoBarra,
          descricao: i.descricao,
          custo: i.vlCusto,
        }))}
        aceita={(codigo) => aceitamCusto.has(codigo)}
        motivoRecusa="produto sem regra tributária no estado (ver o alerta fiscal); sem impostos não há conta a refazer"
        onAplicar={aplicarCustos}
      />

      <ItemDetalheModal
        open={detalhe != null}
        onOpenChange={(aberto) => !aberto && setDetalhe(null)}
        linha={itens.find((i) => i.cdProduto === detalhe) ?? null}
        parametrosRegistro={parametros}
        tipo={tipo}
        uf={uf}
        onEditar={(campo, valor) => detalhe != null && editarCelula(detalhe, campo, valor)}
        onRestaurar={() => detalhe != null && restaurar(detalhe)}
        podeRestaurar={itemAberto ? foiEditada(itemAberto) : false}
        ficha={detalhe == null ? undefined : fichas?.get(detalhe)}
        /* Navegação na ordem EXIBIDA: quem ordenou por MC% quer percorrer nessa ordem, não na que a
           consulta devolveu. Sem vizinho, a prop não vai e o botão fica desabilitado. */
        onAnterior={
          indiceAberto > 0 ? () => setDetalhe(linhas[indiceAberto - 1]!.cdProduto) : undefined
        }
        onProximo={
          indiceAberto >= 0 && indiceAberto < linhas.length - 1
            ? () => setDetalhe(linhas[indiceAberto + 1]!.cdProduto)
            : undefined
        }
        posicao={
          indiceAberto >= 0 ? { indice: indiceAberto + 1, total: linhas.length } : undefined
        }
      />

      {/* Exclusão em lote: confirma porque leva embora as edições feitas nas linhas marcadas */}
      {/* UMA confirmação para os dois caminhos de exclusão (a lixeira da linha e o lote). O texto
          muda de alvo; a garantia é a mesma — nada sai da lista sem o operador confirmar. */}
      <ConfirmDialog
        open={aExcluir != null}
        onOpenChange={(aberto) => !aberto && setAExcluir(null)}
        title={
          aExcluir?.tipo === "item"
            ? `Excluir "${aExcluir.descricao}" da precificação?`
            : `Excluir ${contar(sel.selectedCount, "item", "itens")} da precificação?`
        }
        description={
          aExcluir?.tipo === "item"
            ? "Ele sai da lista com os valores que você já ajustou. Para trazê-lo de volta é preciso refazer a seleção de produtos."
            : "Eles saem da lista com os valores que você já ajustou. Para trazê-los de volta é preciso refazer a seleção de produtos."
        }
        confirmLabel="Excluir"
        destructive
        onConfirm={() => {
          if (aExcluir?.tipo === "item") remover(aExcluir.cdProduto);
          else if (aExcluir?.tipo === "lote") removerSelecionados();
          setAExcluir(null);
        }}
      />

      {itens.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {contar(itens.length, "produto", "produtos")} na precificação · clique no produto para editar · Shift+clique seleciona um intervalo
          {sel.selectedCount > 0 &&
            ` · ${contar(sel.selectedCount, "marcado", "marcados")}`}
        </p>
      )}
    </div>
  );
}

/** Um grupo de campos do quadro de aplicação em massa, com título curto. */
function GrupoMassa({
  titulo,
  className,
  children,
}: {
  titulo: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className={cn("min-w-0 space-y-2", className)}>
      <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {titulo}
      </legend>
      {children}
    </fieldset>
  );
}

/** Rótulo + campo numérico do quadro — um só desenho para os campos gerais e os por curva. */
function CampoMassa({
  id,
  rotulo,
  rotuloTitle,
  valor,
  onChange,
  min,
  max,
  percentual,
  disabled,
}: {
  id: string;
  rotulo: ReactNode;
  rotuloTitle?: string;
  valor: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  percentual?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1">
      {/* Altura FIXA do rótulo (`h-6`, a do selo de curva): rótulo de texto e rótulo com selo
          ocupam a mesma faixa, e os campos dos dois grupos ficam na mesma linha. */}
      <label
        htmlFor={id}
        title={rotuloTitle}
        className="flex h-6 items-center gap-1.5 text-xs font-medium text-muted-foreground"
      >
        {rotulo}
      </label>
      <NumericInput
        id={id}
        placeholder="—"
        value={valor}
        onChange={onChange}
        min={min}
        max={max}
        sufixo={percentual ? "%" : undefined}
        disabled={disabled}
        className={cn("h-9 bg-background", valor != null && "border-teal-500 dark:border-teal-600")}
      />
    </div>
  );
}
