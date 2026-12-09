/**
 * EAN por código de produto — para os exports dos painéis de Controle de Estoque (Superestocados,
 * Rupturas, Validades Curtas).
 *
 * O EAN vem da MESMA consulta que alimenta os três painéis (`dia_estoque_sc/rs`, coluna "EAN",
 * incluída em out/2026), mas não é gravado nas tabelas deles: é CADASTRO do produto, não estoque —
 * um por código, igual nas duas regiões (medido: 4.216 em SC e 4.129 em RS, nenhum vazio, nenhum
 * código com dois EANs). Gravar em cada tabela seria mexer em três schemas e três sincronizações
 * (a do Superestocados é uma rotação em várias tabelas) por um dado que não muda com o estoque.
 *
 * Cache por região (1h). Se um código pedido não está no mapa, ele é recarregado UMA vez — produto
 * novo, que entrou no painel depois do mapa montado, não sai sem EAN por causa do cache. Se a API
 * falhar e já houver mapa, usa o que tem (EAN não muda); sem mapa nenhum, a falha sobe.
 */
import { fetchProdutosEstoque } from "./erpQueries";

type Regiao = "SC" | "RS";

const VALIDADE_MS = 60 * 60 * 1000;
/** Recarga por código ausente: no máximo uma a cada 5 min, para um código sem EAN não martelar a API. */
const RECARGA_MIN_MS = 5 * 60 * 1000;

const cache = new Map<Regiao, { mapa: Map<number, string>; em: number }>();
const emAndamento = new Map<Regiao, Promise<Map<number, string>>>();

async function carregar(regiao: Regiao): Promise<Map<number, string>> {
  const pendente = emAndamento.get(regiao);
  if (pendente) return pendente;
  const p = (async () => {
    try {
      const produtos = await fetchProdutosEstoque(regiao);
      const mapa = new Map<number, string>();
      for (const prod of produtos) if (prod.ean) mapa.set(prod.codigo, prod.ean);
      cache.set(regiao, { mapa, em: Date.now() });
      return mapa;
    } catch (erro) {
      const velho = cache.get(regiao);
      if (velho) return velho.mapa;
      throw erro;
    } finally {
      emAndamento.delete(regiao);
    }
  })();
  emAndamento.set(regiao, p);
  return p;
}

async function mapaDaRegiao(regiao: Regiao, codigos: readonly number[]): Promise<Map<number, string>> {
  const atual = cache.get(regiao);
  const idade = atual ? Date.now() - atual.em : Infinity;
  if (!atual || idade > VALIDADE_MS) return carregar(regiao);
  const falta = codigos.some((c) => !atual.mapa.has(c));
  return falta && idade > RECARGA_MIN_MS ? carregar(regiao) : atual.mapa;
}

/**
 * EAN de cada código pedido, nas regiões informadas (UNIFICADO = as duas). Código sem EAN fica
 * fora do mapa — quem exporta escreve célula vazia.
 */
export async function eansPorCodigo(regioes: readonly Regiao[], codigos: readonly number[]): Promise<Map<number, string>> {
  const mapas = await Promise.all(regioes.map((r) => mapaDaRegiao(r, codigos)));
  const out = new Map<number, string>();
  for (const m of mapas) for (const c of codigos) if (!out.has(c) && m.has(c)) out.set(c, m.get(c)!);
  return out;
}

/** "SC" | "RS" | "UNIFICADO" → as regiões a consultar. */
export function regioesDe(regiao: string): Regiao[] {
  return regiao === "SC" || regiao === "RS" ? [regiao] : ["SC", "RS"];
}
