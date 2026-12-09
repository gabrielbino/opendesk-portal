/**
 * **Importação de custos por planilha** — regras puras, compartilhadas pelos painéis que deixam o
 * operador trocar o custo de um produto em lote.
 *
 * Nasceu no Mapa de Compras (out/2026) e subiu para cá no 2º consumidor, a Formação de Preço
 * (simular preço com o custo de uma negociação nova). O formato é o MESMO nos dois, de propósito: o
 * comprador que já monta a planilha para um painel não precisa aprender outra para o vizinho.
 *
 * Esta camada não sabe de Excel nem de banco: recebe a matriz de células (o cliente converte o
 * arquivo) e os produtos da tela, e decide **o que casa, o que não casa e por quê**. Testes em
 * `server/importacaoCustos.test.ts`.
 */

import { parseNumeroBr } from "./numeroBr";
import { normalizarCabecalho, normalizarEan } from "./planilha";

/**
 * As duas colunas da planilha, na grafia oficial — fonte única do modelo para download, do texto
 * da tela e das mensagens de erro. O cabeçalho é comparado ignorando acento, caixa e espaço
 * repetido.
 */
export const COLUNAS_CUSTO = { chave: "Código do produto ou EAN", custo: "Custo" } as const;

/** Teto de linhas — folgado para o catálogo inteiro de uma região (~4,3 mil) e finito. */
export const MAX_LINHAS_CUSTO = 20_000;

/** Custo a aplicar, por código do produto. */
export type CustosPorCodigo = Record<number, number>;

export interface LinhaCusto {
  /** Número da linha no arquivo, como o Excel numera — é assim que o operador acha o erro. */
  linha: number;
  /** O que estava na coluna de código/EAN, como texto. */
  chaveOriginal: string;
  /** Só os dígitos da chave (código ou EAN). */
  chave: string;
  /** Custo em número; null quando vazio, texto, zero ou negativo. */
  custo: number | null;
  custoOriginal: string;
}

export interface LeituraCustos {
  linhas: LinhaCusto[];
  /** Mensagem quando o arquivo não serve — nesse caso `linhas` vem vazio. */
  erro?: string;
}

/**
 * Lê a matriz de células (linhas × colunas) do `.xlsx`/`.csv` que o operador subiu.
 *
 * As colunas são achadas pelo NOME, nunca pela posição (colunas trocadas importariam o custo como
 * código, calado), procurando o cabeçalho nas 10 primeiras linhas. **Outras colunas são ignoradas**
 * — o modelo baixado traz a descrição do produto para o operador se achar, e recusar o próprio
 * modelo seria absurdo. Chave repetida: a primeira ocorrência manda.
 */
export function lerPlanilhaCustos(matriz: readonly (readonly unknown[])[]): LeituraCustos {
  const alvoChave = normalizarCabecalho(COLUNAS_CUSTO.chave);
  const alvoCusto = normalizarCabecalho(COLUNAS_CUSTO.custo);
  let cabecalho = -1;
  let colChave = -1;
  let colCusto = -1;
  for (let i = 0; i < Math.min(matriz.length, 10) && cabecalho < 0; i++) {
    const linha = matriz[i] ?? [];
    const ch = linha.findIndex((c) => normalizarCabecalho(c) === alvoChave);
    const cu = linha.findIndex((c) => normalizarCabecalho(c) === alvoCusto);
    if (ch >= 0 && cu >= 0) {
      cabecalho = i;
      colChave = ch;
      colCusto = cu;
    }
  }
  if (cabecalho < 0) {
    return {
      linhas: [],
      erro: `A planilha precisa ter as colunas "${COLUNAS_CUSTO.chave}" e "${COLUNAS_CUSTO.custo}".`,
    };
  }

  const linhas: LinhaCusto[] = [];
  const vistos = new Set<string>();
  for (let i = cabecalho + 1; i < matriz.length; i++) {
    const celulas = matriz[i] ?? [];
    const chaveOriginal = String(celulas[colChave] ?? "").trim();
    const custoOriginal = String(celulas[colCusto] ?? "").trim();
    if (chaveOriginal === "" && custoOriginal === "") continue;
    const chave = normalizarEan(celulas[colChave]);
    if (chave !== "" && vistos.has(chave)) continue;
    if (chave !== "") vistos.add(chave);
    const bruto = celulas[colCusto];
    /* "R$ 12,50" digitado à mão vale o mesmo que 12,5. */
    const n =
      typeof bruto === "number" ? bruto : parseNumeroBr(custoOriginal.replace(/^R\$\s*/i, ""));
    linhas.push({
      linha: i + 1,
      chaveOriginal,
      chave,
      custo: n != null && Number.isFinite(n) && n > 0 ? n : null,
      custoOriginal,
    });
  }
  return { linhas };
}

/** O mínimo que o casamento precisa saber de um produto da tela. */
export interface ProdutoComChave {
  codigo: number;
  ean: string | null;
}

export interface ResultadoCustos {
  /** Custos a aplicar, por código do produto. */
  custos: CustosPorCodigo;
  /** Quantos produtos recebem custo. */
  aplicados: number;
  /** Linhas cuja chave não casa com nenhum produto da tela (outro recorte, código errado). */
  naoEncontradas: LinhaCusto[];
  /** Linhas que casaram mas sem custo utilizável (vazio, texto, zero ou negativo). */
  semCusto: LinhaCusto[];
  /**
   * Linhas que casaram com um produto que **não aceita** custo informado — o painel diz qual e por
   * quê (na Formação de Preço: o produto sem regra tributária, cuja conta não existe). Separadas das
   * "não encontradas" porque o motivo é outro, e misturá-las mandaria o operador conferir um código
   * que está certo.
   */
  recusadas: LinhaCusto[];
}

/**
 * Casa as linhas com os produtos da tela: pelo **EAN** (sem zeros à esquerda, como o Excel o
 * deixa) e, não achando, pelo **código** do produto. O EAN vem primeiro porque é único e longo;
 * código é número curto, e um EAN nunca coincide com um código do catálogo (medido: códigos até 6
 * dígitos, EAN de 12–13).
 *
 * `aceita` (opcional) é a regra do painel para "este produto pode receber custo?" — ausente, todos
 * podem.
 */
export function casarCustos(
  linhas: readonly LinhaCusto[],
  produtos: readonly ProdutoComChave[],
  aceita?: (codigo: number) => boolean,
): ResultadoCustos {
  const porEan = new Map<string, number>();
  const porCodigo = new Map<string, number>();
  for (const p of produtos) {
    const ean = normalizarEan(p.ean);
    if (ean) porEan.set(ean, p.codigo);
    porCodigo.set(String(p.codigo), p.codigo);
  }
  const custos: CustosPorCodigo = {};
  const naoEncontradas: LinhaCusto[] = [];
  const semCusto: LinhaCusto[] = [];
  const recusadas: LinhaCusto[] = [];
  for (const l of linhas) {
    const codigo = l.chave ? (porEan.get(l.chave) ?? porCodigo.get(l.chave)) : undefined;
    if (codigo == null) {
      naoEncontradas.push(l);
      continue;
    }
    if (aceita && !aceita(codigo)) {
      recusadas.push(l);
      continue;
    }
    if (l.custo == null) {
      semCusto.push(l);
      continue;
    }
    if (custos[codigo] == null) custos[codigo] = l.custo;
  }
  return { custos, aplicados: Object.keys(custos).length, naoEncontradas, semCusto, recusadas };
}
