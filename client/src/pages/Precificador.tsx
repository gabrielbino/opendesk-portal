import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import {
  AlertTriangle,
  Building2,
  Calculator,
  ClipboardList,
  MapPinned,
  Plus,
  Sparkles,
  Trash2,
  UserSearch,
} from "lucide-react";

import { ACTIONS, MODULES, hasPermission } from "@shared/permissions";
import { useAuth } from "@/_core/hooks/useAuth";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { baixarBase64 } from "@/lib/baixarArquivo";
import { cn, formatCurrency } from "@/lib/utils";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import PanelHeader from "@/components/PanelHeader";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import SegmentedTabs from "@/components/SegmentedTabs";
import ConfirmDialog from "@/components/ConfirmDialog";
import SearchCombobox, { type SearchComboboxOption } from "@/components/SearchCombobox";
import WizardEtapa from "@/components/WizardEtapa";
import EtapaTipo from "@/components/precificador/EtapaTipo";
import EtapaContas, { type ContaEscolhida } from "@/components/precificador/EtapaContas";
import EtapaParametros, { type ParametrosForm } from "@/components/precificador/EtapaParametros";
import EtapaItens, { type ItemLinha } from "@/components/precificador/EtapaItens";
import SelecaoProdutos from "@/components/precificador/SelecaoProdutos";
import ResumoImportacao, {
  type ResumoImportacaoDados,
} from "@/components/precificador/ResumoImportacao";
import PrecificadorRulesModal from "./PrecificadorRulesModal";
import {
  ALVO_ROTULO,
  AVISO_EM_DESENVOLVIMENTO,
  etapasVisiveis,
  PC_FRETE_PADRAO,
  PC_TXST_EXTRA_PADRAO,
  RETENCAO_DIAS,
  TIPO_ROTULO,
  UFS,
  alvosPermitidos,
  arredondar,
  categoriaProduto,
  categoriasDe,
  descontoDePreco,
  destinoRotulo,
  etapaAnterior,
  etapaAplicavel,
  etapaAtual,
  premissasDoItem,
  proximaEtapa,
  recalcularLinha,
  ufEmDesenvolvimento,
  ufSoParaAdmin,
  parametroAplicavel,
  type AlvoTipo,
  type CategoriaProdutoId,
  type EtapaId,
  type ProdutoCatalogo,
  type TipoAplicacao,
  type Uf,
} from "@shared/precificador";

/**
 * Produto do catálogo → linha da tabela.
 *
 * Ponto ÚNICO da montagem: os **dois** caminhos de escolha (categoria e planilha de EANs) passam por
 * aqui. São ~18 campos, e uma segunda cópia divergiria no primeiro campo novo de `ITEM_COLUNAS`.
 */
function linhaDoProduto(p: ProdutoCatalogo): ItemLinha {
  const descontoSugerido = arredondar(descontoDePreco(p.prcSugerido, p.prcVendaAtual));
  return {
    cdProduto: p.cdProduto,
    descricao: p.descricao,
    /* Guardado junto com a linha: é o que o botão "restaurar" devolve depois de o operador mexer
       nos campos. Fica só em memória — o salvar descarta antes de enviar. */
    sugerido: {
      vlVenda: p.prcSugerido,
      mcProduto: p.mcSugerida,
      mkProduto: p.mkSugerido,
      vlIcms: p.vlIcms,
      /* Derivado do preço, entra no snapshot junto: sem isto, restaurar devolveria o preço da
         consulta deixando na linha o desconto do preço que o operador tinha digitado. */
      pcDesconto: descontoSugerido,
    },
    /* Classificação do catálogo — vira símbolo na tabela e texto na planilha. */
    tipoProduto: p.tipoProduto || null,
    /* Identificação (fim da grade + planilha): já vinham na consulta e eram descartados. */
    codigoBarra: p.codigoBarra || null,
    fornecedor: p.fornecedor || null,
    /* Classificação tributária: não entra em conta nenhuma — é o que o alerta fiscal usa para dizer
       POR QUE a linha está sem custo, e o que o setor fiscal precisa para corrigir. */
    codClaTri: p.codClaTri || null,
    /* Códigos fiscais: só identificação — vão à planilha e à ficha, fora da grade. */
    ncm: p.ncm || null,
    cest: p.cest || null,
    /* Base do desconto (preço de hoje no ERP) e o desconto do preço sugerido — que nasce 0,00%
       quando a consulta sugere o próprio preço atual. */
    prcVendaAtual: p.prcVendaAtual,
    pcDesconto: descontoSugerido,
    /* Editáveis nascem com a SUGESTÃO da consulta de cálculo (preço de tabela, MC% e markup
       correspondentes); o operador ajusta em cima disso. Verba continua vazia. */
    vlVenda: p.prcSugerido,
    mcProduto: p.mcSugerida,
    mkProduto: p.mkSugerido,
    vlVerba: null,
    pcVerba: null,
    /* Parâmetros do item nascem NULOS = herdam os do registro (etapa 5). */
    pcComissao: null,
    pcExtra: null,
    pcFrete: null,
    // Vindos da consulta.
    curva: p.curva,
    qtEstoque: p.qtEstoque,
    vlCusto: p.vlCusto,
    /* O da consulta, guardado ao lado: `vlCusto` vira o EFETIVO quando o operador informa outro. */
    vlCustoConsulta: p.vlCusto,
    pcIcms: p.pcIcms,
    pcPisCofins: p.pcPisCofins,
    pcRedIcms: p.pcRedIcms,
    vlIcms: p.vlIcms,
    vlSt: p.vlSt,
    vlComSt: p.vlComSt,
    /* Parâmetro por item e insumos do ST (RS): o ST é refeito a cada edição de preço, então os
       insumos acompanham a linha em vez de ficarem só na resposta da consulta. */
    pcTxStExtra: null,
    pcIcmsNominal: p.pcIcmsNominal,
    pcDiferimento: p.pcDiferimento,
    vlPmpf: p.vlPmpf,
    pcMva: p.pcMva,
    pcRecBaseIcmsSt: p.pcRecBaseIcmsSt,
    pcDebIcms: p.pcDebIcms,
  };
}

/**
 * Submódulo Gestão de Negócios → **Formação de Preço** (chave técnica: `precificador`).
 *
 * Duas aplicações no mesmo painel, escolhidas na 1ª etapa: **Precificação** (formar o preço de
 * venda) e **Cotação** (proposta para um cliente). O fluxo é o mesmo; muda a obrigatoriedade — em
 * cotação o destino é sempre um cliente.
 *
 * Painel clean por construção: a tela mostra só o essencial (começar e as recentes); todo detalhe
 * abre em **modal** por clique de botão. A montagem é um wizard de **uma pergunta por etapa**
 * (mobile-first), com Voltar em todas e "Pular" nas opcionais. Em **precificação** as contas
 * correntes são dispensadas (só cotação as pede) — ver `ETAPAS_DISPENSADAS` no shared.
 *
 * O registro nasce no clique em "Começar" (usuário + data/hora + id) e a região (SC/RS) fica travada
 * a partir daí — trocar de aba com rascunho aberto pede confirmação para descartar.
 *
 * ⚠️ A etapa de produtos ainda **não recalcula** venda ↔ MC% ↔ markup: as fórmulas estão em
 * definição com o negócio. Ver docs/precificador-handoff.md.
 */

const dtf = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

/**
 * Aviso para a etapa cuja consulta oficial ainda não existe. Sem ele, o operador via um dropdown
 * vazio ("Nenhum cliente encontrado") ou um erro cru do servidor, sem entender que é dependência
 * externa e não falha do painel.
 */
function FonteEmConstrucao({ rotulo }: { rotulo: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-dashed border-amber-300 bg-amber-50/60 px-3 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
      <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="min-w-0">
        A consulta de <strong>{rotulo}</strong> ainda não foi publicada na API — esta etapa fica
        indisponível até lá.
      </p>
    </div>
  );
}

/**
 * Larguras do CONTEÚDO das etapas. O card e a trilha são sempre do tamanho do painel (WizardEtapa),
 * para a moldura não pular ao avançar de etapa; a proporção de dentro é que muda:
 *  - `ESTREITO` → uma pergunta de campo único (busca de solicitante, de destino);
 *  - `MEDIO`    → uma grade de dois ou três blocos (aplicação, contas correntes, parâmetros).
 * A etapa de produtos não passa nenhuma: a tabela aproveita a largura toda.
 */
const CONTEUDO_ESTREITO = "mx-auto max-w-2xl";
const CONTEUDO_MEDIO = "mx-auto max-w-3xl";

export default function Precificador() {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();

  const [uf, setUf] = useState<Uf>("SC");
  /** Rascunho em edição (null = tela inicial). */
  const [idAtual, setIdAtual] = useState<number | null>(null);
  const [etapa, setEtapa] = useState<EtapaId>("tipo");

  // Rascunhos das etapas (o servidor guarda o confirmado; aqui é o que está na tela)
  const [tipo, setTipo] = useState<TipoAplicacao | null>(null);
  const [cdSolicitante, setCdSolicitante] = useState<number | null>(null);
  const [alvo, setAlvo] = useState<AlvoTipo | null>(null);
  const [alvoCodigo, setAlvoCodigo] = useState<number | null>(null);
  const [contas, setContas] = useState<ContaEscolhida[]>([]);
  const [parametros, setParametros] = useState<ParametrosForm>({
    pcComissao: null,
    pcExtra: null,
    pcFrete: PC_FRETE_PADRAO,
    pcTxStExtra: PC_TXST_EXTRA_PADRAO,
    investimento: null,
  });
  const [itens, setItens] = useState<ItemLinha[]>([]);
  /* Sub-fluxo da etapa de produtos: categoria → valores marcados → tabela. A sub-etapa é DERIVADA
     desses dois estados (sem terceira variável para sair de sincronia):
       categoria nula        → escolher por onde;
       categoria sem valores → marcar os valores;
       valores confirmados   → tabela. */
  const [catProduto, setCatProduto] = useState<CategoriaProdutoId | null>(null);
  const [valoresProduto, setValoresProduto] = useState<string[]>([]);
  /* Terceiro caminho de escolha: a planilha. Quando preenchido, a tabela veio do arquivo — é o que
     tira a tela da sub-etapa de seleção, no lugar de `valoresProduto`.
     ⚠️ Fechar o AVISO não pode desfazer a origem (a tabela continua sendo a da planilha), por isso a
     visibilidade do resumo é um estado à parte — juntos, o X mandaria o operador de volta à
     seleção e a lista importada sumiria da tela. */
  const [importacao, setImportacao] = useState<ResumoImportacaoDados | null>(null);
  const [resumoAberto, setResumoAberto] = useState(false);
  /* O texto digitado é imediato na tela; o que vai à rede é o valor estabilizado (250ms) — a base
     de clientes tem +10 mil linhas e não faz sentido consultar a cada tecla. */
  const [buscaCliente, setBuscaCliente] = useState("");
  const buscaClienteEstavel = useDebouncedValue(buscaCliente, 250);
  const [buscaProduto, setBuscaProduto] = useState("");
  const buscaProdutoEstavel = useDebouncedValue(buscaProduto, 250);

  /**
   * Contexto que decide quais etapas o operador percorre. Hoje duas dispensas (ver
   * `ETAPAS_DISPENSADAS`): **Destino** em SC/precificação e **Contas correntes** em toda
   * precificação. TODA a navegação passa por aqui — nunca `setEtapa("x")` com etapa fixa, senão o
   * wizard cai numa tela que aquela combinação não tem.
   */
  const ctxEtapas = { tipo, uf };
  /** Avança/volta pela regra: se a etapa vizinha for dispensada, o wizard passa por cima dela. */
  const avancarDe = (de: EtapaId) => setEtapa(proximaEtapa(de, ctxEtapas) ?? "itens");
  const voltarDe = (de: EtapaId) => voltarPara(etapaAnterior(de, ctxEtapas) ?? "tipo");

  const [ufPendente, setUfPendente] = useState<Uf | null>(null);
  const [detalheId, setDetalheId] = useState<number | null>(null);
  const [regrasAberto, setRegrasAberto] = useState(false);
  /** Registro dos Recentes aguardando confirmação de exclusão. */
  const [excluirId, setExcluirId] = useState<number | null>(null);

  /* Excluir registro da lista é gated pela flag **Excluir** do módulo (Gerenciamento de
     permissões). Sem ela o botão não existe — e o servidor recusa de todo jeito. */
  const { user } = useAuth();
  const podeExcluir = hasPermission(user, MODULES.PRECIFICADOR, ACTIONS.DELETE);
  /** Região em desenvolvimento abre para admin (`LIBERADO_PARA_ADMIN`); o servidor confere de novo. */
  const ehAdmin = user?.role === "admin";

  /* ─── Dados ──────────────────────────────────────────────────────────────────────────────── */

  /* O catálogo de produtos tem uma consulta por aplicação e região — por isso o contexto vai no
     input: sem ele o painel não saberia dizer se ESTA combinação está disponível. */
  const fontesQuery = trpc.precificador.fontes.useQuery(
    { ufOrigem: uf, tipo },
    { staleTime: 5 * 60_000 },
  );
  const listaQuery = trpc.precificador.listar.useQuery({ ufOrigem: uf, limite: 20 });

  const noWizard = idAtual != null;
  /**
   * A etapa desta fonte **funciona agora**? É `utilizavel`, não `configurada`: em dev, uma fonte sem
   * consulta oficial ainda navega com os dados de exemplo (é para isso que eles existem). Só em
   * produção, sem consulta, a etapa se declara indisponível — aí nem disparamos a busca, porque o
   * servidor recusaria (PRECONDITION_FAILED) e o operador veria um erro em vez de um aviso claro.
   * Antes do `fontes` responder, assume que sim (evita piscar "em construção" no carregamento).
   */
  const fonteOk = (id: string) =>
    (fontesQuery.data ?? []).find((x) => x.id === id)?.utilizavel ?? true;
  /* Sempre habilitada (e não só na etapa): a lista de recentes usa este mapa para mostrar o NOME do
     solicitante em vez do código. É barata — poucas dezenas de linhas, com cache no servidor. */
  const solicitantesQuery = trpc.precificador.solicitantes.useQuery(
    { ufOrigem: uf },
    { staleTime: 60_000 },
  );
  const regrasQuery = trpc.precificador.regioesTributarias.useQuery(
    { ufOrigem: uf },
    { staleTime: 60_000, enabled: noWizard && etapa === "alvo" && alvo === "regra" && fonteOk("regioesTributarias") },
  );
  const clientesQuery = trpc.precificador.clientes.useQuery(
    { ufOrigem: uf, busca: buscaClienteEstavel, limite: 50 },
    { staleTime: 30_000, enabled: noWizard && etapa === "alvo" && alvo === "cliente" && fonteOk("clientes") },
  );
  const contasQuery = trpc.precificador.contasCorrentes.useQuery(
    { ufOrigem: uf },
    { staleTime: 60_000, enabled: noWizard && etapa === "contas" && fonteOk("contasCorrentes") },
  );
  const naEscolha = noWizard && etapa === "itens" && tipo != null && fonteOk("produtos");
  /** 1ª sub-etapa: valores distintos da categoria (fornecedores, produtos, sub-linhas). */
  const valoresQuery = trpc.precificador.produtoValores.useQuery(
    { ufOrigem: uf, tipo: tipo!, categoria: catProduto!, busca: buscaProdutoEstavel, limite: 200 },
    { staleTime: 5 * 60_000, enabled: naEscolha && catProduto != null },
  );
  /**
   * 2ª sub-etapa: os itens dos valores confirmados.
   *
   * `refetchOnWindowFocus: false` de propósito: um refetch remontaria a lista e ressuscitaria linha
   * que o operador apagou na tabela. A forma de mudar o escopo é "Trocar seleção", não o foco da aba.
   */
  const itensQuery = trpc.precificador.produtoItens.useQuery(
    {
      idPrecificacao: idAtual!,
      ufOrigem: uf,
      tipo: tipo!,
      categoria: catProduto!,
      valores: valoresProduto,
    },
    {
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      enabled: naEscolha && catProduto != null && valoresProduto.length > 0,
    },
  );

  /**
   * Catálogo → linhas da tabela. Preserva o que o operador já editou nos produtos que continuam na
   * seleção (trocar de seleção não pode apagar preço digitado do item que permaneceu).
   */
  useEffect(() => {
    const dados = itensQuery.data;
    if (!dados) return;
    setItens((atuais) => {
      const porCodigo = new Map(atuais.map((i) => [i.cdProduto, i]));
      return dados.map((p) => porCodigo.get(p.cdProduto) ?? linhaDoProduto(p));
    });
    setFichasProduto(new Map(dados.map((p) => [p.cdProduto, p])));
  }, [itensQuery.data]);

  /**
   * De onde a lista de produtos veio — só o CAMINHO ("Fornecedor", "Nome do produto", "Planilha"),
   * nunca os valores escolhidos: a tabela logo abaixo já mostra os produtos, e enumerar a escolha
   * (out/2026, removido a pedido) virava uma linha de nomes que repetia a grade.
   */
  const origemSelecao = importacao
    ? "Planilha"
    : catProduto != null && valoresProduto.length > 0
      ? categoriaProduto(catProduto).rotulo
      : undefined;

  /**
   * Ficha dos produtos por código, para o detalhe do item (memória do cálculo + **aba Produto**).
   * Sai da MESMA consulta que montou a tabela — sem ida extra ao servidor. Ao retomar um rascunho
   * o mapa fica vazio (nada foi consultado ainda) e o modal mostra só a memória.
   *
   * ⚠️ É **estado**, não `useMemo` sobre `itensQuery`: os DOIS caminhos de escolha alimentam a ficha,
   * e a importação por planilha não passa por aquela query. Derivando só dela, a aba "Produto"
   * desaparecia justamente na lista importada — embora o catálogo (1027) já viesse na resposta.
   */
  const [fichasProduto, setFichasProduto] = useState<Map<number, ProdutoCatalogo>>(new Map());

  /* ─── Mutations ──────────────────────────────────────────────────────────────────────────── */

  const invalidarLista = () => utils.precificador.listar.invalidate();
  const erro = (e: { message: string }) => toast.error(e.message);

  const iniciar = trpc.precificador.iniciar.useMutation({
    onSuccess: (p) => {
      limparRascunho();
      setIdAtual(p.idPrecificacao);
      setEtapa("tipo");
      invalidarLista();
    },
    onError: erro,
  });

  const mTipo = trpc.precificador.definirTipo.useMutation({
    onSuccess: () => setEtapa("solicitante"),
    onError: erro,
  });
  const mSolicitante = trpc.precificador.definirSolicitante.useMutation({
    /* Em SC/precificação a etapa de Destino é dispensada (a consulta de cálculo já resolve a regra
       tributária), então quem decide o próximo passo é a regra, não um id fixo. */
    onSuccess: () => avancarDe("solicitante"),
    onError: erro,
  });
  const mAlvo = trpc.precificador.definirAlvo.useMutation({
    /* Nunca `setEtapa("contas")` fixo: em precificação as contas são dispensadas, e o RS pergunta o
       destino mas não as contas — o próximo passo sai da regra. */
    onSuccess: () => avancarDe("alvo"),
    onError: erro,
  });
  const mContas = trpc.precificador.salvarContas.useMutation({
    onSuccess: () => setEtapa("parametros"),
    onError: erro,
  });
  const mParametros = trpc.precificador.salvarParametros.useMutation({
    onSuccess: () => {
      setEtapa("itens");
      invalidarLista();
      /* Custo e ICMS vêm da consulta de cálculo, que recebe comissão e frete: mudar os parâmetros
         torna obsoleto o que a tabela já mostrava. Invalidar aqui é o que garante que voltar à
         etapa 5, alterar a comissão e seguir recarregue a conta em vez de exibir a antiga. */
      utils.precificador.produtoItens.invalidate();
    },
    onError: erro,
  });
  const mItens = trpc.precificador.salvarItens.useMutation({ onError: erro });
  /**
   * **Importação por planilha de EANs.** O navegador já leu o arquivo (`lerPlanilhaEans`); aqui sobem
   * as linhas e voltam os produtos casados, com custo, impostos e curva — o mesmo enriquecimento da
   * escolha por categoria.
   *
   * O preço da planilha entra pelo MESMO caminho da edição manual (`recalcularLinha` com o campo
   * `vlVenda`), então MC%, markup, ICMS R$ e desconto saem coerentes e o ↺ da linha continua
   * devolvendo o que a consulta sugeriu — o operador desfaz o preço importado item a item.
   */
  const mImportar = trpc.precificador.importarEans.useMutation({
    onSuccess: (r, variaveis) => {
      const preco = new Map(r.precos.map((p) => [p.cdProduto, p.preco]));
      const base = {
        pcComissao: parametros.pcComissao,
        pcExtra: parametros.pcExtra,
        pcFrete: parametros.pcFrete,
        pcTxStExtra: parametros.pcTxStExtra,
      };
      setItens(
        r.produtos.map((p) => {
          const linha = linhaDoProduto(p);
          const novo = preco.get(p.cdProduto);
          if (novo == null) return linha;
          return {
            ...linha,
            ...recalcularLinha(linha, "vlVenda", novo, premissasDoItem(linha, base)),
          };
        }),
      );
      /* A ficha vem do MESMO retorno (a 1027 é a base sobre a qual o EAN casou): sem isto a aba
         "Produto" da modal não existiria na lista importada, com o dado já em mãos. */
      setFichasProduto(new Map(r.produtos.map((p) => [p.cdProduto, p])));
      setImportacao({
        arquivo: nomeArquivoImportado.current,
        importados: r.produtos.length,
        naoEncontrados: r.naoEncontrados,
        semPreco: r.semPreco,
        semCusto: r.semCusto,
      });
      setResumoAberto(true);
      if (r.produtos.length === 0) {
        toast.error("Nenhum EAN da planilha existe na base desta região.");
      } else {
        toast.success(
          `${contar(r.produtos.length, "produto importado", "produtos importados")} de ${contar(
            variaveis.linhas.length,
            "linha",
            "linhas",
          )}.`,
        );
      }
    },
    onError: erro,
  });
  /* O nome do arquivo não vai ao servidor (ele não precisa), mas o resumo o exibe e a planilha de
     não encontrados o usa no nome — guardado numa ref para não virar mais um estado a sincronizar. */
  const nomeArquivoImportado = useRef("");
  const mPular = trpc.precificador.pularEtapa.useMutation({ onError: erro });
  const mVoltar = trpc.precificador.voltarEtapa.useMutation({ onError: erro });
  const mFinalizar = trpc.precificador.finalizar.useMutation({ onError: erro });
  /**
   * Export .xlsx dos itens. Os itens ainda NÃO estão salvos (o operador está editando), então vão
   * no input — mas a regra "selecionados ou todos" e o formato `{base64, filename}` são os mesmos
   * dos painéis de estoque, e o download usa o helper compartilhado.
   */
  const mExportar = trpc.precificador.exportXlsx.useMutation({
    onSuccess: (r) => baixarBase64(r.base64, r.filename),
    onError: erro,
  });
  /** Botão Atualizar do header: descarta o cache das listas e recarrega o painel. */
  const atualizarFontes = trpc.precificador.atualizarFontes.useMutation({
    onSuccess: () => {
      utils.precificador.invalidate();
      toast.success("Listas atualizadas.");
    },
    onError: erro,
  });
  const mExcluir = trpc.precificador.excluir.useMutation({
    onSuccess: () => invalidarLista(),
    onError: erro,
  });

  function limparRascunho() {
    setTipo(null);
    setCdSolicitante(null);
    setAlvo(null);
    setAlvoCodigo(null);
    setContas([]);
    setParametros({
      pcComissao: null,
      pcExtra: null,
      pcFrete: PC_FRETE_PADRAO,
      pcTxStExtra: PC_TXST_EXTRA_PADRAO,
      investimento: null,
    });
    setCatProduto(null);
    setValoresProduto([]);
    setImportacao(null);
    setFichasProduto(new Map());
    setBuscaProduto("");
    setItens([]);
    setBuscaCliente("");
    setBuscaProduto("");
  }

  /** Voltar: navega na hora e sincroniza o progresso no servidor em segundo plano. */
  function voltarPara(destino: EtapaId) {
    setEtapa(destino);
    if (idAtual != null) mVoltar.mutate({ idPrecificacao: idAtual, etapa: destino });
  }

  /** Pular etapa opcional (contas correntes / parâmetros). */
  function pular(deEtapa: EtapaId, proxima: EtapaId) {
    if (idAtual == null) return;
    mPular.mutate(
      { idPrecificacao: idAtual, etapa: deEtapa },
      { onSuccess: () => setEtapa(proxima) },
    );
  }

  /**
   * Sai do rascunho em andamento (botão Descartar e troca de região).
   *
   * Excluir o registro exige a flag **Excluir**; sem ela o rascunho é apenas **abandonado** — o
   * local limpa, o registro fica na lista e a retenção de 60 dias o remove. Sem essa distinção a
   * troca de região quebrava com FORBIDDEN para quem não tem a flag, porque este é o mesmo caminho
   * do botão Descartar (que fica escondido para essas pessoas).
   */
  async function descartar() {
    if (idAtual != null) {
      if (podeExcluir) await mExcluir.mutateAsync({ idPrecificacao: idAtual });
      else invalidarLista();
    }
    setIdAtual(null);
    limparRascunho();
  }

  /** Troca de aba: com rascunho aberto, confirma o descarte (a região é travada por registro). */
  function pedirTrocaUf(nova: string) {
    const destino = nova as Uf;
    if (destino === uf) return;
    if (idAtual != null) return setUfPendente(destino);
    setUf(destino);
  }

  /** Conclui: salva os itens e marca como finalizada. */
  async function finalizar() {
    if (idAtual == null) return;
    await mItens.mutateAsync({
      idPrecificacao: idAtual,
      /* `descricao` e `sugerido` existem só na tela (a primeira vem da consulta, a segunda
         alimenta o botão restaurar) — o contrato do banco não os tem. */
      itens: itens.map(({ descricao: _d, sugerido: _s, ...item }) => item),
    });
    await mFinalizar.mutateAsync({ idPrecificacao: idAtual });
    toast.success(`${TIPO_ROTULO[tipo ?? "precificacao"]} #${idAtual} finalizada.`);
    setIdAtual(null);
    limparRascunho();
    invalidarLista();
  }

  /* ─── Detalhe (modal) ────────────────────────────────────────────────────────────────────── */

  const detalheQuery = trpc.precificador.obter.useQuery(
    { idPrecificacao: detalheId ?? 0 },
    { enabled: detalheId != null },
  );

  /* ─── Rótulos ────────────────────────────────────────────────────────────────────────────── */

  const solicitantePorCodigo = useMemo(() => {
    const m = new Map<number, string>();
    for (const s of solicitantesQuery.data ?? []) m.set(s.codigo, s.descricao);
    return m;
  }, [solicitantesQuery.data]);

  const paraOpcoes = (
    lista: { codigo: number; descricao: string; detalhe?: string }[] | undefined,
  ): SearchComboboxOption[] =>
    (lista ?? []).map((o) => ({ value: o.codigo, label: o.descricao, detalhe: o.detalhe }));

  const alvosDisponiveis = alvosPermitidos(tipo);

  /* ═══════════════════════════════════════════════════════════════════════════════════════════
     Render
     ═══════════════════════════════════════════════════════════════════════════════════════════ */

  const lista = listaQuery.data ?? [];
  /** Registro que a confirmação de exclusão está mirando (para descrever o que será perdido). */
  const registroExcluir = lista.find((l) => l.idPrecificacao === excluirId);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-background">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/negocios")}
          icon={Calculator}
          title="Formação de Preço"
          subtitle="Precificação e cotação de produtos"
          color="emerald"
          actions={
            <>
              <PanelHeaderActions
                onRegras={() => setRegrasAberto(true)}
              />
              {idAtual == null && lista.length > 0 && (
                <Button size="sm" onClick={() => iniciar.mutate({ ufOrigem: uf })} disabled={iniciar.isPending}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  Nova
                </Button>
              )}
            </>
          }
        />

        <SegmentedTabs
          value={uf}
          onValueChange={pedirTrocaUf}
          /* Região em desenvolvimento vira aba desabilitada com o motivo no hover — melhor que
             deixar entrar num fluxo que não fecha. Liberar = tirar do EM_DESENVOLVIMENTO. Para o
             admin ela abre (LIBERADO_PARA_ADMIN), com um selo dizendo que só ele a vê — sem o
             selo, o admin validaria o PR achando que o operador também já tem acesso. */
          options={UFS.map((u) => ({
            value: u,
            label: u,
            desabilitadaPorque: ufEmDesenvolvimento(u, ehAdmin) ? AVISO_EM_DESENVOLVIMENTO : undefined,
            badge:
              ehAdmin && ufSoParaAdmin(u) ? (
                <span
                  className="rounded bg-amber-100 px-1 text-[10px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
                  title="Em desenvolvimento: visível só para administradores"
                >
                  admin
                </span>
              ) : undefined,
          }))}
        />

        {idAtual == null ? (
          /* ─── Tela inicial: começar + recentes ─────────────────────────────────────────── */
          listaQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-40 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
            </div>
          ) : listaQuery.isError ? (
            /* Sem isto, uma falha na leitura caía no hero "Comece uma precificação" — o operador
               clicava e tomava um segundo erro, sem entender o que estava acontecendo. */
            <div className="rounded-xl border border-red-200 bg-red-50 px-6 py-10 text-center dark:border-red-900/50 dark:bg-red-950/30">
              <AlertTriangle className="mx-auto mb-3 h-7 w-7 text-red-600" />
              <h2 className="text-base font-semibold text-red-900 dark:text-red-200">
                Não foi possível carregar as precificações
              </h2>
              <p className="mx-auto mt-1 max-w-lg text-sm text-red-800/80 dark:text-red-300/80">
                {listaQuery.error.message}
              </p>
              <Button variant="outline" className="mt-4" onClick={() => listaQuery.refetch()}>
                Tentar de novo
              </Button>
            </div>
          ) : (
            <>
              {lista.length === 0 && (
                <div className="rounded-xl border border-border bg-card px-6 py-12 text-center">
                  <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-600 text-white">
                    <Calculator className="h-7 w-7" />
                  </div>
                  <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                    Comece uma precificação ou cotação para {uf}
                  </h2>
                  <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                    Passo a passo: aplicação, solicitante, parâmetros e produtos — com destino e
                    contas correntes quando a aplicação pedir.
                  </p>
                  <Button
                    size="lg"
                    className="mt-5"
                    onClick={() => iniciar.mutate({ ufOrigem: uf })}
                    disabled={iniciar.isPending}
                  >
                    {iniciar.isPending ? "Criando…" : "Começar"}
                  </Button>
                </div>
              )}

              {lista.length > 0 && (
                <div className="rounded-xl border border-border bg-card">
                  <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <ClipboardList className="h-4 w-4 text-muted-foreground" />
                      Recentes
                    </h2>
                    <span className="text-xs text-muted-foreground">últimos {RETENCAO_DIAS} dias</span>
                  </div>
                  <ul className="divide-y divide-border">
                    {lista.map((l) => (
                      <li
                        key={l.idPrecificacao}
                        className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 sm:flex-nowrap"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">
                            #{l.idPrecificacao} · {destinoRotulo(l)}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {dtf.format(new Date(l.dtPrecificacao))}
                            {l.cdSolicitante != null &&
                              ` · Solicitante ${solicitantePorCodigo.get(l.cdSolicitante) ?? l.cdSolicitante}`}
                          </p>
                        </div>
                        {l.tipo && (
                          <Badge variant="secondary" className="shrink-0">
                            {TIPO_ROTULO[l.tipo]}
                          </Badge>
                        )}
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {contar(l.qtdItens, "item", "itens")}
                        </span>
                        <Badge
                          variant="outline"
                          className={cn(
                            "shrink-0",
                            l.status === "finalizada"
                              ? "border-emerald-300 text-emerald-700 dark:text-emerald-300"
                              : "border-amber-300 text-amber-700 dark:text-amber-300",
                          )}
                        >
                          {l.status === "finalizada" ? "Finalizada" : "Rascunho"}
                        </Badge>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="shrink-0"
                          onClick={() => setDetalheId(l.idPrecificacao)}
                        >
                          Detalhes
                        </Button>
                        {podeExcluir && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 shrink-0 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
                            title={`Excluir o registro #${l.idPrecificacao}`}
                            aria-label={`Excluir o registro #${l.idPrecificacao}`}
                            onClick={() => setExcluirId(l.idPrecificacao)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )
        ) : (
          /* ─── Wizard ───────────────────────────────────────────────────────────────────── */
          <>
            {etapa === "tipo" && (
              <WizardEtapa
                etapa="tipo"
                etapas={etapasVisiveis(ctxEtapas)}
                conteudoClassName={CONTEUDO_MEDIO}
                /* Descartar exclui o registro: fica escondido para quem não tem a flag Excluir
                   (o `onVoltar` ausente vira espaçador no WizardEtapa, sem furo no layout). */
                onVoltar={podeExcluir ? descartar : undefined}
                voltarLabel="Descartar"
                acao={
                  <Button
                    className="w-full sm:w-auto"
                    disabled={tipo == null || mTipo.isPending}
                    onClick={() => tipo && mTipo.mutate({ idPrecificacao: idAtual, tipo })}
                  >
                    Continuar
                  </Button>
                }
              >
                <EtapaTipo
                  value={tipo}
                  onChange={(t) => {
                    setTipo(t);
                    // Cotação só aceita cliente: limpa uma escolha de regra feita antes.
                    if (t === "cotacao" && alvo === "regra") {
                      setAlvo("cliente");
                      setAlvoCodigo(null);
                    }
                    /* Investimento não existe em precificação: descarta o que foi digitado antes
                       da troca (o servidor também zera, mas o rascunho na tela ficaria mentindo). */
                    if (!parametroAplicavel({ tipo: t, uf }, "investimento")) {
                      setParametros((p) => ({ ...p, investimento: null }));
                    }
                  }}
                />
              </WizardEtapa>
            )}

            {etapa === "solicitante" && (
              <WizardEtapa
                etapa="solicitante"
                etapas={etapasVisiveis(ctxEtapas)}
                descricao={tipo ? `${TIPO_ROTULO[tipo]} #${idAtual} · ${uf}` : undefined}
                onVoltar={() => voltarPara("tipo")}
                conteudoClassName={CONTEUDO_ESTREITO}
                acao={
                  <Button
                    className="w-full sm:w-auto"
                    disabled={cdSolicitante == null || mSolicitante.isPending}
                    onClick={() =>
                      cdSolicitante != null &&
                      mSolicitante.mutate({ idPrecificacao: idAtual, cdSolicitante })
                    }
                  >
                    Continuar
                  </Button>
                }
              >
                <SearchCombobox
                  options={paraOpcoes(solicitantesQuery.data)}
                  value={cdSolicitante}
                  onChange={setCdSolicitante}
                  loading={solicitantesQuery.isLoading}
                  icon={<UserSearch className="h-4 w-4 shrink-0 text-muted-foreground" />}
                  placeholder="Buscar solicitante por código ou nome…"
                  searchPlaceholder="Buscar solicitante…"
                  emptyLabel="Nenhum solicitante encontrado."
                />
              </WizardEtapa>
            )}

            {etapa === "alvo" && (
              <WizardEtapa
                etapa="alvo"
                etapas={etapasVisiveis(ctxEtapas)}
                pergunta={
                  tipo === "cotacao"
                    ? "Para qual cliente é a cotação?"
                    : "Precificar para uma regra tributária ou um cliente?"
                }
                descricao={
                  tipo === "cotacao"
                    ? "Em cotação o destino é sempre um cliente."
                    : undefined
                }
                onVoltar={() => voltarPara("solicitante")}
                conteudoClassName={CONTEUDO_ESTREITO}
                acao={
                  <Button
                    className="w-full sm:w-auto"
                    disabled={alvo == null || alvoCodigo == null || mAlvo.isPending}
                    onClick={() =>
                      alvo != null &&
                      alvoCodigo != null &&
                      mAlvo.mutate({ idPrecificacao: idAtual, alvo, codigo: alvoCodigo })
                    }
                  >
                    Continuar
                  </Button>
                }
              >
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {(
                      [
                        { id: "regra" as AlvoTipo, icon: MapPinned },
                        { id: "cliente" as AlvoTipo, icon: Building2 },
                      ]
                    ).map(({ id, icon: Icone }) => {
                      const permitido = alvosDisponiveis.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          disabled={!permitido}
                          title={permitido ? undefined : "Indisponível em cotação"}
                          onClick={() => {
                            setAlvo(id);
                            setAlvoCodigo(null);
                          }}
                          className={cn(
                            "flex items-center justify-center gap-2 rounded-lg border px-4 py-3 text-sm font-medium transition-colors",
                            alvo === id
                              ? "border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200"
                              : "border-border bg-background text-foreground hover:bg-muted",
                            !permitido && "cursor-not-allowed opacity-50 hover:bg-background",
                          )}
                        >
                          <Icone className="h-4 w-4 shrink-0" />
                          {ALVO_ROTULO[id]}
                        </button>
                      );
                    })}
                  </div>

                  {alvo === "regra" && !fonteOk("regioesTributarias") && (
                    <FonteEmConstrucao rotulo="regras tributárias" />
                  )}
                  {alvo === "regra" && fonteOk("regioesTributarias") && (
                    <SearchCombobox
                      options={paraOpcoes(regrasQuery.data)}
                      value={alvoCodigo}
                      onChange={setAlvoCodigo}
                      loading={regrasQuery.isLoading}
                      icon={<MapPinned className="h-4 w-4 shrink-0 text-muted-foreground" />}
                      placeholder="Buscar regra tributária…"
                      searchPlaceholder="Buscar regra…"
                      emptyLabel="Nenhuma regra encontrada."
                    />
                  )}

                  {alvo === "cliente" && !fonteOk("clientes") && <FonteEmConstrucao rotulo="clientes" />}
                  {alvo === "cliente" && fonteOk("clientes") && (
                    <SearchCombobox
                      options={paraOpcoes(clientesQuery.data)}
                      value={alvoCodigo}
                      onChange={setAlvoCodigo}
                      loading={clientesQuery.isLoading}
                      onSearchChange={setBuscaCliente}
                      icon={<Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />}
                      placeholder="Buscar cliente por código, nome ou cnpj…"
                      searchPlaceholder="Digite código, nome ou cnpj…"
                      emptyLabel="Nenhum cliente encontrado."
                    />
                  )}
                </div>
              </WizardEtapa>
            )}

            {etapa === "contas" && (
              <WizardEtapa
                etapa="contas"
                etapas={etapasVisiveis(ctxEtapas)}
                conteudoClassName={CONTEUDO_MEDIO}
                descricao="Etapa opcional — você pode seguir sem escolher nenhuma."
                onVoltar={() => voltarDe("contas")}
                onPular={() => pular("contas", "parametros")}
                acao={
                  <Button
                    className="w-full sm:w-auto"
                    disabled={contas.length === 0 || mContas.isPending}
                    onClick={() =>
                      mContas.mutate({
                        idPrecificacao: idAtual,
                        contas: contas.map((c) => ({
                          cdContaCorrente: c.cdContaCorrente,
                          verba: c.verba ?? { modo: "valor", valor: 0 },
                        })),
                      })
                    }
                  >
                    Continuar
                  </Button>
                }
              >
                <EtapaContas
                  opcoes={paraOpcoes(contasQuery.data)}
                  loading={contasQuery.isLoading}
                  contas={contas}
                  onChange={setContas}
                />
              </WizardEtapa>
            )}

            {etapa === "parametros" && (
              <WizardEtapa
                etapa="parametros"
                etapas={etapasVisiveis(ctxEtapas)}
                conteudoClassName={CONTEUDO_MEDIO}
                /* A pergunta padrão de ETAPAS cita investimento; em precificação o campo não
                   existe, então o título não pode prometê-lo. */
                pergunta={
                  parametroAplicavel(ctxEtapas, "investimento")
                    ? undefined
                    : "Parâmetros"
                }
                descricao="Etapa opcional — frete e a taxa já vem sugerido, mas nada é obrigatório."
                /* Idem: a etapa anterior é contas, alvo ou solicitante, conforme a combinação. */
                onVoltar={() => voltarDe("parametros")}
                onPular={() => pular("parametros", "itens")}
                acao={
                  <Button
                    className="w-full sm:w-auto"
                    disabled={mParametros.isPending}
                    onClick={() => mParametros.mutate({ idPrecificacao: idAtual, ...parametros })}
                  >
                    Continuar
                  </Button>
                }
              >
                <EtapaParametros value={parametros} onChange={setParametros} tipo={tipo} uf={uf} />
              </WizardEtapa>
            )}

            {etapa === "itens" && (
              <WizardEtapa
                etapa="itens"
                etapas={etapasVisiveis(ctxEtapas)}
                descricao={
                  tipo
                    ? `${TIPO_ROTULO[tipo]} #${idAtual} · ${uf}${
                        contas.length
                          ? ` · ${contar(contas.length, "conta corrente", "contas correntes")}`
                          : ""
                      }`
                    : undefined
                }
                onVoltar={() => voltarPara("parametros")}
                acao={
                  <Button
                    className="w-full sm:w-auto"
                    disabled={itens.length === 0 || mItens.isPending || mFinalizar.isPending}
                    onClick={finalizar}
                  >
                    {mItens.isPending || mFinalizar.isPending ? "Salvando…" : "Finalizar"}
                  </Button>
                }
              >
                {!fonteOk("produtos") ? (
                  <FonteEmConstrucao rotulo="produtos" />
                ) : valoresProduto.length === 0 && importacao == null ? (
                  <SelecaoProdutos
                    categorias={categoriasDe(tipo)}
                    categoria={catProduto}
                    onCategoria={(id) => {
                      setCatProduto(id);
                      setBuscaProduto("");
                    }}
                    valores={valoresQuery.data?.valores ?? []}
                    total={valoresQuery.data?.total ?? 0}
                    loading={valoresQuery.isLoading}
                    busca={buscaProduto}
                    onBusca={setBuscaProduto}
                    onConfirmar={setValoresProduto}
                    confirmando={itensQuery.isFetching}
                    importando={mImportar.isPending}
                    onImportar={(linhas, nome) => {
                      nomeArquivoImportado.current = nome;
                      mImportar.mutate({
                        idPrecificacao: idAtual,
                        ufOrigem: uf,
                        tipo: tipo!,
                        linhas,
                      });
                    }}
                  />
                ) : (
                  /* `space-y-4` porque a crítica da importação e a barra de ações da tabela são
                     blocos irmãos: colados, o aviso amarelo parecia parte do cabeçalho da grade. */
                  <div className="space-y-4">
                  {importacao && resumoAberto && (
                    <ResumoImportacao dados={importacao} onFechar={() => setResumoAberto(false)} />
                  )}
                  <EtapaItens
                    itens={itens}
                    onChange={setItens}
                    /* Os mesmos parâmetros que o servidor mandou à consulta de cálculo — é o que
                       mantém o recálculo da tela coerente com o número que veio dela. */
                    parametros={{
                      pcComissao: parametros.pcComissao,
                      pcExtra: parametros.pcExtra,
                      pcFrete: parametros.pcFrete,
                      pcTxStExtra: parametros.pcTxStExtra,
                    }}
                    /* Decide quais colunas existem: verba só em cotação (ver `soEm`). */
                    tipo={tipo}
                    uf={uf}
                    fichas={fichasProduto}
                    exportando={mExportar.isPending}
                    onExportar={(codigos, itensNaOrdem) =>
                      mExportar.mutate({
                        idPrecificacao: idAtual,
                        /* `itensNaOrdem` (e não o estado) para a planilha sair na ordem da tela;
                           `sugerido` é campo só de UI e não faz parte do contrato. */
                        itens: itensNaOrdem.map(({ sugerido: _s, ...item }) => item),
                        codigos,
                      })
                    }
                    origemSelecao={origemSelecao}
                    onTrocarSelecao={() => {
                      /* Volta para a marcação de valores mantendo a categoria — trocar o escopo é
                         mais comum do que trocar o eixo da escolha. Vindo de planilha não há
                         categoria a preservar: a tela volta à escolha do caminho. */
                      setValoresProduto([]);
                      setImportacao(null);
                      setBuscaProduto("");
                    }}
                  />
                  </div>
                )}
              </WizardEtapa>
            )}
          </>
        )}
      </div>

      {/* Modal de detalhe */}
      <Dialog open={detalheId != null} onOpenChange={(o) => !o && setDetalheId(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {detalheQuery.data?.tipo ? TIPO_ROTULO[detalheQuery.data.tipo] : "Registro"} #{detalheId}
              {detalheQuery.data && ` · ${detalheQuery.data.ufOrigem}`}
            </DialogTitle>
            <DialogDescription>
              {detalheQuery.data
                ? dtf.format(new Date(detalheQuery.data.dtPrecificacao))
                : "Carregando…"}
            </DialogDescription>
          </DialogHeader>

          {detalheQuery.isLoading || !detalheQuery.data ? (
            <div className="space-y-2">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : (
            <div className="space-y-4 text-sm">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                <div>
                  <dt className="text-xs text-muted-foreground">Solicitante</dt>
                  <dd className="tabular-nums">{detalheQuery.data.cdSolicitante ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Destino</dt>
                  <dd>{destinoRotulo(detalheQuery.data)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Situação</dt>
                  <dd>{detalheQuery.data.status === "finalizada" ? "Finalizada" : "Rascunho"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Etapa atual</dt>
                  <dd>{etapaAtual(detalheQuery.data)}</dd>
                </div>
              </dl>

              {/* Em precificação a etapa é dispensada: mostrar "Contas correntes (0) — nenhuma
                  (etapa opcional)" faria parecer que o operador deixou de preencher algo. */}
              {etapaAplicavel("contas", {
                tipo: detalheQuery.data.tipo,
                uf: detalheQuery.data.ufOrigem,
              }) && (
              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Contas correntes ({detalheQuery.data.contas.length})
                </h3>
                {detalheQuery.data.contas.length === 0 ? (
                  <p className="text-muted-foreground">Nenhuma (etapa opcional).</p>
                ) : (
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {detalheQuery.data.contas.map((c) => (
                      <li
                        key={c.cdContaCorrente}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <span className="tabular-nums">Conta {c.cdContaCorrente}</span>
                        <span className="tabular-nums text-muted-foreground">
                          {c.verba == null
                            ? "—"
                            : c.verba.modo === "percentual"
                              ? `${c.verba.valor}%`
                              : formatCurrency(c.verba.valor)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              )}

              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Parâmetros
                </h3>
                {detalheQuery.data.parametros == null ? (
                  <p className="text-muted-foreground">Não informados (etapa opcional).</p>
                ) : (
                  <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-muted-foreground">Comissão</dt>
                      <dd className="tabular-nums">
                        {detalheQuery.data.parametros.pcComissao ?? "—"}%
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Frete</dt>
                      <dd className="tabular-nums">{detalheQuery.data.parametros.pcFrete ?? "—"}%</dd>
                    </div>
                    {/* Não mostra um campo que não existe naquela aplicação (só cotação tem). */}
                    {parametroAplicavel(
                      { tipo: detalheQuery.data.tipo, uf: detalheQuery.data.ufOrigem },
                      "investimento",
                    ) && (
                      <div>
                        <dt className="text-xs text-muted-foreground">Investimento</dt>
                        <dd className="tabular-nums">
                          {detalheQuery.data.parametros.investimento == null
                            ? "—"
                            : detalheQuery.data.parametros.investimento.modo === "percentual"
                              ? `${detalheQuery.data.parametros.investimento.valor}%`
                              : formatCurrency(detalheQuery.data.parametros.investimento.valor)}
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
              </div>

              <p className="text-xs text-muted-foreground">
                {contar(detalheQuery.data.qtdItens, "produto", "produtos")} no registro.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal de regras — casca padrão do projeto (RulesModal), aberta pelo PanelHeaderActions */}
      <PrecificadorRulesModal open={regrasAberto} onOpenChange={setRegrasAberto} />

      {/* Confirmação de troca de região com rascunho aberto */}
      <ConfirmDialog
        open={ufPendente != null}
        onOpenChange={(o) => !o && setUfPendente(null)}
        /* Sem a flag Excluir o rascunho não é apagado, só deixado para trás — o texto e o botão
           dizem o que realmente acontece, em vez de prometer um descarte que não ocorre. */
        title={podeExcluir ? "Descartar o rascunho em andamento?" : "Sair do rascunho em andamento?"}
        description={
          `A região fica travada por registro. Para trabalhar em ${ufPendente ?? ""}, o registro #${idAtual ?? ""} (rascunho) ` +
          (podeExcluir
            ? "será descartado."
            : "fica na lista de Recentes sem ser concluído — a retenção de 60 dias o remove.")
        }
        confirmLabel={podeExcluir ? "Descartar e trocar" : "Sair e trocar"}
        destructive={podeExcluir}
        onConfirm={async () => {
          const nova = ufPendente;
          await descartar();
          if (nova) setUf(nova);
          setUfPendente(null);
        }}
      />

      {/* Exclusão de registro dos Recentes — o botão só existe para quem tem a flag Excluir */}
      <ConfirmDialog
        open={excluirId != null}
        onOpenChange={(o) => !o && setExcluirId(null)}
        title={`Excluir o registro #${excluirId ?? ""}?`}
        description={
          registroExcluir
            ? `${TIPO_ROTULO[registroExcluir.tipo ?? "precificacao"]} de ${registroExcluir.ufOrigem}, ` +
              `${registroExcluir.status === "finalizada" ? "finalizada" : "em rascunho"}, com ` +
              `${contar(registroExcluir.qtdItens, "item", "itens")}. ` +
              "Contas correntes, parâmetros e itens vão junto. Não há como desfazer."
            : "Contas correntes, parâmetros e itens vão junto. Não há como desfazer."
        }
        confirmLabel="Excluir"
        destructive
        onConfirm={async () => {
          const id = excluirId;
          if (id == null) return;
          await mExcluir.mutateAsync({ idPrecificacao: id });
          toast.success(`Registro #${id} excluído.`);
          setExcluirId(null);
        }}
      />
    </div>
  );
}
