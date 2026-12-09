/**
 * Precificador — **fontes de dados** (camada de adaptação).
 *
 * Tudo que o wizard oferece em dropdown vem daqui: solicitantes, clientes, regras tributárias,
 * contas correntes e produtos. É o **único** ponto do módulo que sabe de onde o dado vem.
 *
 * ─── Estado atual ──────────────────────────────────────────────────────────────────────────────
 * ✅ **solicitantes · clientes · contas correntes · produtos** — consultas oficiais ligadas.
 * ⏳ **regras tributárias** — única pendente, e hoje **inalcançável**: o Destino saiu da
 *    precificação (`ETAPAS_DISPENSADAS`) e a cotação só aceita cliente (`alvosPermitidos`), então
 *    nenhum fluxo chega nela. Fica de pé porque é por aqui que ela volta quando a cotação for
 *    definida. Enquanto `configurada: false`:
 *      • fora de produção → devolve DADOS DE EXEMPLO, para o fluxo ser construído e validado;
 *      • em produção      → lança erro explícito (nunca dado falso em prod).
 *
 * ─── Como plugar a query real (a troca é SÓ aqui) ──────────────────────────────────────────────
 * • Query genérica (uma chave, parâmetros simples): `configurada: true` + `chave: "minha_query"`
 *   na fonte, e ajuste o `mapearOpcao` para os campos que ela devolve.
 * • Query com forma própria (ex.: uma por região, `codigoQuery` específico): implemente em
 *   `server/erpQueries.ts` e chame-a no `listarX` — como em `fetchSolicitantes`.
 * Nos dois casos: router, wizard e UI não mudam. Ao ligar uma fonte, **apague o exemplo dela**.
 *
 * Segue o padrão de 3 camadas do CLAUDE.md: transporte (`server/erpApi.ts`) → queries tipadas
 * (`server/erpQueries.ts`) → domínio (aqui).
 */

import { TRPCError } from "@trpc/server";

import { ENV } from "./_core/env";
import { executarQuery } from "./erpApi";
import {
  fetchClientes,
  fetchContasCorrentes,
  fetchCalculoProdutos,
  fetchCurvaProdutos,
  fetchProdutosCatalogo,
  fetchSolicitantes,
  parseNumeroBr,
  temAlgumaQueryProduto,
  temQueryCalculo,
  temQueryProduto,
} from "./erpQueries";
import { casarPorEan, type LinhaPlanilha } from "@shared/precificadorImportacao";
import {
  aplicarCalculo,
  aplicarCurva,
  filtrarPorCategoria,
  mcDePreco,
  mkDePreco,
  UFS_COM_ST,
  valoresDaCategoria,
  type CalculoProduto,
  type CurvaProduto,
  type CategoriaProdutoId,
  type PremissasPreco,
  type ProdutoCatalogo,
  type TipoAplicacao,
  type Uf,
  type ValorCategoria,
} from "@shared/precificador";

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Tipos do domínio
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/** Opção de escolha única/múltipla nos dropdowns (solicitante, cliente, região, conta corrente). */
export interface OpcaoPrecificador {
  codigo: number;
  descricao: string;
  /** Linha secundária opcional no dropdown (CNPJ, cidade, tipo da conta…). */
  detalhe?: string;
}

/** Identificadores das fontes (usados no cache e nas mensagens de erro). */
export type FonteId = "solicitantes" | "clientes" | "regioesTributarias" | "contasCorrentes" | "produtos";

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Declaração das fontes — a chave da query entra aqui quando existir
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

interface DefinicaoFonte {
  /** Rótulo em pt-BR para a mensagem de erro de fonte não publicada (ver `carregar`). */
  rotulo: string;
  /** A consulta oficial já existe? Enquanto `false`, usa exemplo (fora de produção). */
  configurada: boolean;
  /**
   * Chave da query nomeada, para as fontes carregadas pelo `executarQuery` genérico.
   * Fontes com consulta própria em `erpQueries.ts` (ex.: solicitantes, que tem uma query por
   * região) não usam este campo.
   */
  chave?: string;
}

const FONTES: Record<FonteId, DefinicaoFonte> = {
  // Query por região em erpQueries.fetchSolicitantes: SC=1021/solicitante_sc, RS=1020/solicitante_rs.
  solicitantes: { rotulo: "solicitantes", configurada: true },
  // Query por região em erpQueries.fetchClientes: SC=1025/cliente_sc, RS=1024/cliente_rs.
  clientes: { rotulo: "clientes", configurada: true },
  regioesTributarias: { rotulo: "regras tributárias", configurada: false },
  // Consulta única com a região no parâmetro `estado`: erpQueries.fetchContasCorrentes (1022).
  contasCorrentes: { rotulo: "contas correntes", configurada: true },
  produtos: { rotulo: "produtos", configurada: false },
};

/** A fonte já tem consulta oficial? Interna: quem decide fora daqui é o `utilizavel`. */
function fonteConfigurada(id: FonteId): boolean {
  return FONTES[id].configurada;
}

/**
 * Situação das fontes para o painel: **a etapa daquela fonte funciona agora?**
 *
 * `utilizavel` é "tem consulta real **ou** exemplo liberado (fora de produção)". Em produção sem
 * consulta ele é falso, e a etapa se declara indisponível em vez de chamar o servidor e receber um
 * `PRECONDITION_FAILED` cru; em dev, a etapa segue navegável com os dados de exemplo.
 *
 * ⚠️ Havia um segundo campo, `configurada`, que distinguia "sem consulta, usando exemplo" de "sem
 * consulta, indisponível" — ele alimentava um banner no topo do painel, removido em set/2026. A
 * distinção não tinha outro consumidor, e um campo que ninguém lê é campo que um dia é lido errado.
 * Se um aviso de "dados de exemplo" voltar a ser necessário, é `configurada || podeUsarExemplo`
 * separados de novo aqui.
 */
export function statusFontes(ctx?: { tipo?: TipoAplicacao | null; uf?: Uf }): {
  id: FonteId;
  utilizavel: boolean;
}[] {
  return (Object.keys(FONTES) as FonteId[]).map((id) => {
    const configurada = id === "produtos" ? produtoConfigurado(ctx) : fonteConfigurada(id);
    return { id, utilizavel: configurada || podeUsarExemplo };
  });
}

/**
 * `produtos` é a única fonte cuja consulta existe só em **algumas** combinações de aplicação e
 * região (hoje: precificação em SC e RS; a cotação não tem catálogo). Sem a aplicação escolhida
 * ainda — o operador está na 1ª etapa — responde pela região: se nenhuma aplicação tem catálogo
 * ali, já dá para avisar.
 */
function produtoConfigurado(ctx?: { tipo?: TipoAplicacao | null; uf?: Uf }): boolean {
  const uf = ctx?.uf;
  if (!uf) return false;
  return ctx?.tipo ? temQueryProduto(ctx.tipo, uf) : temAlgumaQueryProduto(uf);
}

/** Em dev/homolog usamos exemplos; em produção, jamais. */
const podeUsarExemplo = !ENV.isProduction;

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Cache curto (as bases mudam pouco no dia; a precificação é ação pontual)
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * TTL do cache **por fonte**. Listas pequenas podem revalidar de minuto em minuto; a de clientes
 * tem **mais de 10 mil linhas** — puxar tudo a cada 60s desperdiçaria a API e faria a primeira
 * busca de cada minuto travar. Cadastro de cliente muda pouco, e o botão **Atualizar** do painel
 * invalida na hora quando alguém precisa do dado fresco.
 */
const CACHE_TTL_MS: Record<FonteId, number> = {
  solicitantes: 60_000,
  clientes: 15 * 60_000,
  regioesTributarias: 60_000,
  contasCorrentes: 60_000,
  produtos: 15 * 60_000,
};

const cache = new Map<string, { at: number; data: unknown[] }>();

interface OpcoesCarga {
  /** Sufixo da chave de cache, para fonte que varia por mais que a região (ex.: a aplicação). */
  escopo?: string;
  /** Sobrescreve `FONTES[id].configurada` quando a consulta existe só em alguns contextos. */
  configurada?: boolean;
}

async function carregar<T>(
  id: FonteId,
  uf: Uf,
  carregarReal: () => Promise<T[]>,
  exemplo?: () => T[],
  opcoes: OpcoesCarga = {},
): Promise<T[]> {
  const ck = `${id}:${uf}${opcoes.escopo ? `:${opcoes.escopo}` : ""}`;
  const agora = Date.now();
  const hit = cache.get(ck);
  if (hit && agora - hit.at < CACHE_TTL_MS[id]) return hit.data as T[];

  const { rotulo } = FONTES[id];
  const configurada = opcoes.configurada ?? FONTES[id].configurada;
  let data: T[];
  if (configurada) {
    data = await carregarReal();
  } else if (podeUsarExemplo && exemplo) {
    data = exemplo();
  } else {
    /* PRECONDITION_FAILED (e não INTERNAL_SERVER_ERROR) porque é **determinístico**: tentar de novo
       nunca configura a consulta. O `retryLink` do client não repete este código — sem isso, o
       operador esperava o backoff inteiro (~31s) para ver o mesmo aviso. */
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `A consulta de ${rotulo} ainda não foi publicada na API — esta etapa fica indisponível até lá.`,
    });
  }

  cache.set(ck, { at: agora, data: data as unknown[] });
  return data;
}

/** Limpa o cache de uma fonte (ou de todas) — usado pelo botão "Atualizar" do painel. */
export function invalidarCacheFontes(id?: FonteId) {
  if (!id) {
    cacheCalculo.clear();
    cacheCurva = null;
    return cache.clear();
  }
  if (id === "produtos") {
    cacheCalculo.clear();
    cacheCurva = null;
  }
  for (const k of Array.from(cache.keys())) if (k.startsWith(`${id}:`)) cache.delete(k);
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Helpers de mapeamento (linha crua da API → domínio)
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

const texto = (v: unknown): string => (v == null ? "" : String(v).trim());
const inteiro = (v: unknown): number => Math.trunc(parseNumeroBr(v) ?? 0);

/**
 * Mapeia uma linha genérica de opção. Os nomes de campo abaixo são os *candidatos* mais prováveis;
 * quando a query real existir, ajuste para os nomes que ela devolve.
 */
function mapearOpcao(linha: Record<string, unknown>, campos: { codigo: string[]; descricao: string[]; detalhe?: string[] }): OpcaoPrecificador {
  const pega = (chaves: string[]) => {
    for (const c of chaves) if (linha[c] != null && texto(linha[c]) !== "") return linha[c];
    return null;
  };
  return {
    codigo: inteiro(pega(campos.codigo)),
    descricao: texto(pega(campos.descricao)),
    detalhe: campos.detalhe ? texto(pega(campos.detalhe)) || undefined : undefined,
  };
}

/** Ordena por descrição em pt-BR (o dropdown sempre mostra em ordem alfabética). */
const porDescricao = (a: OpcaoPrecificador, b: OpcaoPrecificador) =>
  a.descricao.localeCompare(b.descricao, "pt-BR");

/**
 * Normaliza texto para busca: minúsculas e **sem acento**. Sem isto, "farmacia" não acharia
 * "FARMÁCIA" — e a base de clientes é cheia de acento.
 */
export function normalizarBusca(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // marcas de acento separadas pelo NFD
    .toLowerCase()
    .trim();
}

/** Só os dígitos — para casar CNPJ digitado com máscara ("09.052.033/0001-50"). */
export const apenasDigitos = (v: unknown): string => String(v ?? "").replace(/\D/g, "");

/**
 * Uma linha de cliente já **indexada** para busca. O texto normalizado é montado UMA vez, quando a
 * lista entra no cache — e não a cada tecla. Com 10 mil linhas, filtrar vira um `includes` sobre
 * string pronta, em vez de normalizar 10 mil strings a cada digitação.
 */
export interface ClienteIndexado {
  /** O que vai para a tela: **só código e razão social**. */
  opcao: OpcaoPrecificador;
  /** Razão social sem acento e em minúsculas. */
  texto: string;
  /** CNPJ só com dígitos — fica **no servidor**, serve apenas para o operador achar pelo CNPJ. */
  cnpj: string;
  codigo: string;
}

/**
 * O termo casa com o cliente? Aceita, em ordem de intenção:
 *  • **CNPJ** (com ou sem máscara — compara só os dígitos);
 *  • **código** exato/parcial;
 *  • **razão social** por palavras, sem acento ("farmacia sao jose" acha "FARMÁCIA SÃO JOSÉ").
 */
export function casaCliente(termo: string, c: ClienteIndexado): boolean {
  const t = normalizarBusca(termo);
  if (!t) return true;
  const digitos = apenasDigitos(termo);
  // 3+ dígitos evita que "10" (número de filial, parte do nome) dispare busca por CNPJ.
  if (digitos.length >= 3 && c.cnpj.includes(digitos)) return true;
  if (c.codigo.includes(t)) return true;
  return t.split(/\s+/).every((p) => c.texto.includes(p));
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Fontes
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Solicitantes da UF (escolha única no wizard). Consulta oficial: uma query por região
 * (SC=1021/`solicitante_sc`, RS=1020/`solicitante_rs`), sem parâmetros.
 *
 * ⚠️ O código **0** é válido (a própria OpenDesk) — nada de filtrar por `codigo > 0`.
 */
export async function listarSolicitantes(uf: Uf): Promise<OpcaoPrecificador[]> {
  return carregar<OpcaoPrecificador>("solicitantes", uf, async () => {
    const linhas = await fetchSolicitantes(uf);
    return linhas.map((l) => ({ codigo: l.codigo, descricao: l.nome }));
  });
}

/** Regiões tributárias da UF (alternativa ao cliente no cabeçalho). */
export async function listarRegioesTributarias(uf: Uf): Promise<OpcaoPrecificador[]> {
  const lista = await carregar<OpcaoPrecificador>(
    "regioesTributarias",
    uf,
    async () => {
      const dados = await executarQuery(FONTES["regioesTributarias"].chave!, { uf });
      return (dados as Record<string, unknown>[])
        .map((l) => mapearOpcao(l, { codigo: ["rg_tributaria", "codigo"], descricao: ["ds_regiao", "descricao"] }))
        .filter((o) => o.codigo > 0);
    },
    () => EXEMPLOS.regioes(uf),
  );
  return [...lista].sort(porDescricao);
}

/**
 * Contas correntes disponíveis (o operador escolhe quantas quiser, sem repetir).
 * Consulta oficial: `conta_corrente` (1022) com a região no parâmetro `estado`.
 */
export async function listarContasCorrentes(uf: Uf): Promise<OpcaoPrecificador[]> {
  return carregar<OpcaoPrecificador>("contasCorrentes", uf, async () => {
    const linhas = await fetchContasCorrentes(uf);
    return linhas.map((l) => ({ codigo: l.codigo, descricao: l.nome }));
  });
}

/**
 * Clientes da UF — consulta oficial por região (SC=1025/`cliente_sc`, RS=1024/`cliente_rs`).
 *
 * ⚠️ São **mais de 10 mil linhas**. O desenho que sustenta isso:
 *  1. a lista completa **nunca** vai para o navegador — o cliente manda o termo e recebe no máximo
 *     `limite` linhas (mandar 10 mil seria ~1,5 MB por digitação e travaria o combobox);
 *  2. fica **cacheada no servidor** por 15 min (ver CACHE_TTL_MS) — cadastro de cliente muda pouco;
 *  3. o texto de busca é **indexado uma vez** na carga (sem acento, CNPJ só dígitos), então filtrar
 *     por tecla é um `includes` sobre string pronta;
 *  4. a busca casa por **razão social, código ou CNPJ** (com ou sem máscara) — ver `casaCliente`.
 *     O CNPJ é usado só como CHAVE DE BUSCA no servidor; **não vai no payload** (a tela mostra
 *     apenas razão social + código, como o negócio pediu).
 *
 * Sem termo, devolve as primeiras `limite` em ordem alfabética (prévia; o operador digita para achar).
 */
export async function listarClientes(uf: Uf, busca = "", limite = 50): Promise<OpcaoPrecificador[]> {
  const indexados = await carregar<ClienteIndexado>("clientes", uf, async () => {
    const linhas = await fetchClientes(uf);
    return linhas.map((c) => ({
      // Só o que a tela precisa. O CNPJ fica de fora do payload (ver `cnpj` abaixo).
      opcao: { codigo: c.codigo, descricao: c.nome },
      texto: normalizarBusca(c.nome),
      cnpj: c.cnpj,
      codigo: String(c.codigo),
    }));
  });

  const achados: OpcaoPrecificador[] = [];
  for (const c of indexados) {
    if (!casaCliente(busca, c)) continue;
    achados.push(c.opcao);
    if (achados.length >= limite) break; // corta cedo: não varre 10 mil à toa
  }
  return achados;
}

/* ─── Catálogo de produtos (categoria → valores → itens) ───────────────────────────────────── */

/**
 * O catálogo inteiro da aplicação/região, cacheado. **Nunca vai inteiro para o navegador**: é a base
 * de onde saem os valores distintos da categoria e, depois, os itens escolhidos.
 *
 * O cache é por (aplicação, região) porque cada combinação tem a sua consulta.
 */
function catalogo(tipo: TipoAplicacao, uf: Uf): Promise<ProdutoCatalogo[]> {
  return carregar<ProdutoCatalogo>(
    "produtos",
    uf,
    () => fetchProdutosCatalogo(tipo, uf),
    () => EXEMPLOS.produtos(uf),
    { escopo: tipo, configurada: temQueryProduto(tipo, uf) },
  );
}

/**
 * 1ª sub-etapa → os valores distintos da categoria (fornecedores, sub-linhas, nomes de produto),
 * com quantos itens cada um traria. Payload enxuto de propósito: só `valor` + `qtdItens`.
 *
 * A busca é no servidor (sem acento, por pedaço do texto) porque a categoria "Nome do produto"
 * tem uma linha por SKU — pode ser milhares.
 */
export async function listarValoresCategoria(
  tipo: TipoAplicacao,
  uf: Uf,
  categoria: CategoriaProdutoId,
  busca = "",
  limite = 200,
): Promise<{ valores: ValorCategoria[]; total: number }> {
  /* PRÉ-AQUECE a curva, sem esperar: a 1030 leva ~7s e não depende da seleção. Disparando aqui —
     quando o operador ainda está marcando fornecedores — ela chega cacheada na confirmação, em vez
     de somar essa espera ao carregamento da tabela. Falha é engolida dentro de `curvaPorProduto`. */
  void curvaPorProduto();

  const todos = valoresDaCategoria(await catalogo(tipo, uf), categoria);
  const termo = normalizarBusca(busca);
  /* Nas categorias que identificam um produto (hoje "Nome do produto"), o operador também localiza
     digitando o CÓDIGO — é como ele costuma conhecer o item. Só dígitos: "820" acha o produto 820. */
  const digitos = apenasDigitos(busca);
  const filtrados =
    termo === ""
      ? todos
      : todos.filter(
          (v) =>
            normalizarBusca(v.valor).includes(termo) ||
            (digitos !== "" && (v.codigos ?? []).some((c) => String(c).includes(digitos))),
        );

  /* Código EXATO vem primeiro. Sem isto, digitar "820" devolvia 538200, 538820, 5820… em ordem
     alfabética e o produto 820 ficava perdido no meio — justo quando o operador foi mais preciso. */
  const exato = digitos === "" ? null : Number(digitos);
  const ordenados =
    exato == null
      ? filtrados
      : [...filtrados].sort((a, b) => {
          const ea = (a.codigos ?? []).includes(exato) ? 0 : 1;
          const eb = (b.codigos ?? []).includes(exato) ? 0 : 1;
          return ea - eb; // sort estável: o resto mantém a ordem alfabética
        });

  return { valores: ordenados.slice(0, limite), total: ordenados.length };
}

/**
 * 2ª sub-etapa → os itens ligados aos valores escolhidos, que montam a tabela da precificação.
 * O filtro roda no servidor: o navegador recebe só os produtos que o operador realmente escolheu.
 */
export async function listarProdutosDaSelecao(
  tipo: TipoAplicacao,
  uf: Uf,
  categoria: CategoriaProdutoId,
  valores: string[],
  params: ParametrosDoRegistro,
): Promise<ProdutoCatalogo[]> {
  const itens = filtrarPorCategoria(await catalogo(tipo, uf), categoria, valores);
  return enriquecerProdutos(tipo, uf, itens, params);
}

/** Os três percentuais do registro que a consulta de cálculo recebe (etapa 5). */
type ParametrosDoRegistro = {
  pcComissao: number | null;
  pcExtra: number | null;
  pcFrete: number | null;
  /** `txst_extra` — só o RS usa; em SC chega nulo e nem é enviado à consulta. */
  pcTxStExtra: number | null;
};

/**
 * Catálogo → linhas prontas para a tabela: junta **custo/impostos** e **curva ABC** aos produtos já
 * escolhidos, seja qual for o caminho de escolha (categoria ou planilha de EANs).
 *
 * As duas consultas vão em **paralelo** porque são independentes: a de cálculo depende dos produtos
 * e dos parâmetros; a curva é a base inteira, cacheada e sem parâmetro. Em sequência, o operador
 * esperaria a soma dos dois tempos sem motivo.
 */
async function enriquecerProdutos(
  tipo: TipoAplicacao,
  uf: Uf,
  itens: ProdutoCatalogo[],
  params: ParametrosDoRegistro,
): Promise<ProdutoCatalogo[]> {
  const [calculos, curvas] = await Promise.all([
    calculoDeProdutos(
      tipo,
      uf,
      itens.map((i) => i.cdProduto),
      params,
    ),
    curvaPorProduto(),
  ]);
  return aplicarCurva(aplicarCalculo(itens, calculos), curvas).sort((a, b) =>
    a.descricao.localeCompare(b.descricao, "pt-BR"),
  );
}

/* ─── Importação por planilha de EANs ──────────────────────────────────────────────────────── */

/** O que a importação devolve ao painel: o que entrou, e o que não entrou (com o porquê). */
export interface RetornoImportacao {
  produtos: ProdutoCatalogo[];
  /** Preço da planilha por produto (`null` = a linha não trouxe preço; vale o sugerido). */
  precos: { cdProduto: number; preco: number | null }[];
  /** Linhas cujo EAN a base não conhece — alimentam a crítica e a planilha que o operador baixa. */
  naoEncontrados: LinhaPlanilha[];
  /** Quantas linhas tinham EAN válido mas preço inutilizável (o produto entrou mesmo assim). */
  semPreco: number;
  /**
   * Quantos produtos voltaram **sem custo** da consulta de cálculo. Medido em set/2026: 187 de 4.000
   * em SC (4,7%) derrubam a 1026 sozinhos ("divisão por zero"). Numa seleção de dezenas isso passa
   * despercebido; em quatro mil é informação que o operador precisa ver antes de fechar preço, já
   * que sem custo a MC% fica indefinida.
   */
  semCusto: number;
}

/**
 * Casa as linhas da planilha com o catálogo e devolve os produtos já com custo, impostos e curva.
 *
 * O casamento roda **aqui, no servidor**, porque o catálogo nunca vai ao navegador — o mesmo motivo
 * por que a escolha por categoria filtra deste lado.
 */
export async function importarProdutosPorEan(
  tipo: TipoAplicacao,
  uf: Uf,
  linhas: LinhaPlanilha[],
  params: ParametrosDoRegistro,
): Promise<RetornoImportacao> {
  const base = await catalogo(tipo, uf);
  const { itens, naoEncontrados, semPreco } = casarPorEan(base, linhas);

  const precoPorCodigo = new Map(itens.map((i) => [i.cdProduto, i.preco]));
  const escolhidos = base.filter((p) => precoPorCodigo.has(p.cdProduto));
  const produtos = await enriquecerProdutos(tipo, uf, escolhidos, params);

  return {
    produtos,
    precos: Array.from(precoPorCodigo, ([cdProduto, preco]) => ({ cdProduto, preco })),
    naoEncontrados,
    semPreco: semPreco.length,
    semCusto: produtos.filter((p) => p.vlCusto == null).length,
  };
}

/* ─── Curva ABC de venda (consulta 1030) ───────────────────────────────────────────────────── */

/**
 * Curva ABC indexada por código, cacheada em **um** mapa.
 *
 * A 1030 não tem parâmetro nem é por estabelecimento: é sempre a mesma base para SC e RS, e por
 * isso o cache é único (sem chave por região/aplicação) — ao contrário do cálculo, que depende dos
 * parâmetros do registro. Como a resposta é grande e a curva muda no ritmo do fechamento de vendas,
 * o TTL é o mesmo das listas grandes; o botão **Atualizar** do painel zera na hora.
 */
let cacheCurva: { at: number; mapa: Map<number, CurvaProduto> } | null = null;
const CURVA_TTL_MS = 15 * 60_000;

async function curvaPorProduto(): Promise<Map<number, CurvaProduto>> {
  if (cacheCurva && Date.now() - cacheCurva.at < CURVA_TTL_MS) return cacheCurva.mapa;
  const mapa = new Map<number, CurvaProduto>();
  try {
    for (const r of await fetchCurvaProdutos()) {
      mapa.set(r.cdProduto, {
        cdProduto: r.cdProduto,
        curva: r.curva,
        pcAcumulado: r.pcAcumulado,
        qtVendida: r.qtVendida,
      });
    }
  } catch (erro) {
    /* A curva é INFORMATIVA: não entra na conta da MC nem do markup. Se a consulta falhar, a
       coluna fica "—" e o operador segue precificando — derrubar a etapa inteira por causa dela
       seria trocar um dado ausente por uma tela vazia. O cache negativo evita repetir a falha a
       cada refetch; o botão Atualizar tenta de novo. */
    console.error("[precificador] curva ABC indisponível:", erro);
  }
  cacheCurva = { at: Date.now(), mapa };
  return mapa;
}

/* ─── Cálculo (custo e impostos) ───────────────────────────────────────────────────────────── */

/**
 * Cache do cálculo **por produto e por parâmetros**: a consulta devolve linha por produto (em lotes),
 * e uma seleção de fornecedor pode ter centenas. Sem isto, cada refetch repetiria tudo.
 *
 * A chave inclui todos os parâmetros que a consulta recebe (comissão, outras despesas, frete e a taxa
 * extra do ST) porque o resultado depende deles — mudar a comissão e ver o custo antigo seria o pior
 * dos mundos. Some junto com o resto no botão "Atualizar".
 */
const cacheCalculo = new Map<string, { at: number; row: CalculoProduto | null }>();
const CALCULO_TTL_MS = 15 * 60_000;

async function calculoDeProdutos(
  tipo: TipoAplicacao,
  uf: Uf,
  codigos: number[],
  params: ParametrosDoRegistro,
): Promise<Map<number, CalculoProduto>> {
  /* A taxa extra sobre o ST entra na CHAVE porque muda o resultado: sem ela, mexer no parâmetro e
     voltar mostraria o cálculo antigo vindo do cache. */
  const prefixo = `${tipo}:${uf}:${params.pcComissao ?? 0}:${params.pcExtra ?? 0}:${params.pcFrete ?? 0}:${params.pcTxStExtra ?? 0}`;
  const agora = Date.now();
  const resultado = new Map<number, CalculoProduto>();
  const faltando: number[] = [];

  for (const cod of codigos) {
    const hit = cacheCalculo.get(`${prefixo}:${cod}`);
    if (hit && agora - hit.at < CALCULO_TTL_MS) {
      if (hit.row) resultado.set(cod, hit.row);
    } else {
      faltando.push(cod);
    }
  }

  if (faltando.length > 0 && (temQueryCalculo(tipo, uf) || !podeUsarExemplo)) {
    const novos = await fetchCalculoProdutos(tipo, uf, faltando, params);
    for (const cod of faltando) {
      const row = novos.get(cod) ?? null;
      /* Grava a AUSÊNCIA também: produto sem cálculo não deve ser reconsultado a cada refetch. */
      cacheCalculo.set(`${prefixo}:${cod}`, { at: agora, row });
      if (row) resultado.set(cod, row);
    }
  } else if (faltando.length > 0) {
    // Dev sem a consulta publicada: custo/imposto de exemplo, coerentes com o código do produto.
    for (const cod of faltando) {
      const row = EXEMPLOS.calculo(cod, uf, {
        pcIcms: null,
        pcPisCofins: null,
        pcComissao: params.pcComissao,
        pcExtra: params.pcExtra,
        pcFrete: params.pcFrete,
      });
      cacheCalculo.set(`${prefixo}:${cod}`, { at: agora, row });
      resultado.set(cod, row);
    }
  }
  return resultado;
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Dados de EXEMPLO (só fora de produção) — apagar quando todas as queries estiverem plugadas
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

const EXEMPLOS = {
  regioes: (uf: Uf): OpcaoPrecificador[] =>
    ({
      SC: [
        { codigo: 1, descricao: "SC — Capital" },
        { codigo: 2, descricao: "SC — Vale do Itajaí" },
        { codigo: 3, descricao: "SC — Oeste" },
        { codigo: 4, descricao: "SC — Sul" },
      ],
      RS: [
        { codigo: 11, descricao: "RS — Porto Alegre" },
        { codigo: 12, descricao: "RS — Serra" },
        { codigo: 13, descricao: "RS — Fronteira Oeste" },
      ],
      PR: [
        { codigo: 21, descricao: "PR — Curitiba" },
        { codigo: 22, descricao: "PR — Norte" },
      ],
    })[uf],
  /** Cálculo de exemplo — determinístico pelo código, para o valor não dançar entre refetches. */
  calculo: (cdProduto: number, uf: Uf, prem: PremissasPreco): CalculoProduto => {
    const vlCusto = +(6 + (cdProduto % 40) * 1.37).toFixed(2);
    const pcIcms = uf === "SC" ? 17 : 18;
    const pcPisCofins = cdProduto % 3 === 0 ? 0 : 9.25;
    /* Preço de exemplo com markup de 120%, e MC/markup pela MESMA fórmula da consulta — assim o
       recálculo da tela pode ser conferido em dev sem depender da API. */
    const prcSugerido = +(vlCusto * 2.2).toFixed(2);
    /* Onde há ST (RS e PR) o exemplo também exercita a substituição tributária — metade dos
       produtos com PMPF (ramo de base fixa) e metade por MVA —, senão o caminho do ST só apareceria
       em produção. */
    const temSt = UFS_COM_ST.includes(uf);
    const stExemplo = temSt
      ? {
          pcIcmsNominal: pcIcms,
          pcDiferimento: cdProduto % 4 === 0 ? 29.4118 : 0,
          vlPmpf: cdProduto % 2 === 0 ? +(prcSugerido * 1.1).toFixed(2) : 0,
          pcMva: 65.6,
          pcRecBaseIcmsSt: cdProduto % 5 === 0 ? 58.8235 : 0,
          pcDebIcms: pcIcms,
        }
      : { pcIcmsNominal: null, pcDiferimento: null, vlPmpf: null, pcMva: null, pcRecBaseIcmsSt: null, pcDebIcms: null };
    const premissas = { ...prem, pcIcms, pcPisCofins, ...stExemplo };
    return {
      cdProduto,
      vlCusto,
      pcIcms,
      pcPisCofins,
      /* Um a cada 5 com redução de base, para a memória exercitar o caso em dev. */
      pcRedIcms: cdProduto % 5 === 0 ? 29.41 : 0,
      ...stExemplo,
      prcVendaAtual: prcSugerido,
      prcSugerido,
      mcSugerida: mcDePreco(prcSugerido, vlCusto, premissas),
      mkSugerido: mkDePreco(prcSugerido, vlCusto),
    };
  },

  /* Precisa ter fornecedor e sub-linha REPETIDOS entre itens: é isso que dá o que agrupar nas duas
     sub-etapas da escolha de produtos. */
  produtos: (uf: Uf): ProdutoCatalogo[] => {
    const nomes = [
      "Dipirona 500mg 20cp", "Amoxicilina 500mg 21cp", "Losartana 50mg 30cp",
      "Omeprazol 20mg 28cp", "Paracetamol 750mg 20cp", "Ibuprofeno 400mg 20cp",
      "Metformina 850mg 30cp", "Sinvastatina 20mg 30cp", "Dorflex 36cp",
      "Vitamina D 2000UI 60cp", "Soro Fisiológico 500ml", "Protetor Solar FPS50",
    ];
    const fornecedores = ["MULTILAB - JAGUARIUNA", "PRATI DONADUZZI", "EMS S/A", "HYPERA PHARMA"];
    const subLinhas = ["SIMILAR", "GENERICO", "REFERENCIA"];
    /* Só o que o CATÁLOGO conhece: custo, impostos e preço sugerido entram depois, pelo cálculo
       (EXEMPLOS.calculo), exatamente como acontece com as consultas reais. */
    return nomes.map((nome, i) => ({
      cdProduto: 5000 + i,
      descricao: nome,
      /* Os 3 últimos da lista não são remédio — é o que exercita em dev o símbolo aparecendo em
         umas linhas e não em outras, com os DOIS textos que a consulta usa. */
      tipoProduto: i < nomes.length - 3 ? "MEDICAMENTOS" : "NÃO MEDICAMENTO",
      fornecedor: fornecedores[i % fornecedores.length],
      subLinha: subLinhas[i % subLinhas.length],
      /* Um sem classificação e um numa classe sem regra, para o alerta fiscal ter o que mostrar em
         dev — sem isso o caminho só apareceria em produção. */
      codClaTri: i === 3 ? "" : String(70 + (i % 5)),
      qtEstoque: 40 + i * 17,
      descricaoGenerica: nome.toUpperCase(),
      descricaoComercial: nome.split(" ")[0]!.toUpperCase(),
      principio: nome.split(" ")[0]!.toUpperCase(),
      unidadeVenda: "UN",
      caixaFechada: 50,
      codigoBarra: `789${String(5000 + i).padStart(10, "0")}`,
      dun14: "",
      ncm: "30049099",
      cest: "1300300",
      // Curva de exemplo: A nos primeiros, B no meio, C no fim, e um sem venda (null).
      curva: i % 7 === 6 ? null : i < 4 ? "A" : i < 8 ? "B" : "C",
      pcCurva: i % 7 === 6 ? null : +(8.5 + i * 6.2).toFixed(2),
      qtVendida: i % 7 === 6 ? null : 320 - i * 21,
      vlCusto: null,
      pcIcms: null,
      pcPisCofins: null,
      /* Um a cada 5 com redução de base, para a memória exercitar o caso. */
      pcRedIcms: i % 5 === 0 ? 29.41 : 0,
      prcVendaAtual: null,
      prcSugerido: null,
      mcSugerida: null,
      mkSugerido: null,
      vlIcms: null,
      /* ST e seus insumos vêm do CÁLCULO (EXEMPLOS.calculo), como nas consultas reais — o catálogo
         não os conhece. */
      vlSt: null,
      vlComSt: null,
      pcIcmsNominal: null,
      pcDiferimento: null,
      vlPmpf: null,
      pcMva: null,
      pcRecBaseIcmsSt: null,
      pcDebIcms: null,
    }));
  },
};
