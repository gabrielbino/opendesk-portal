/**
 * Código de barras CODE 128 — o da chave de acesso na DANFE (padrão do Manual de Orientação da NF-e)
 * e o do número do pedido no canhoto.
 *
 * Regra pura: devolve a sequência de barras e espaços em MÓDULOS; quem desenha escolhe a largura do
 * módulo. Conjunto C (pares de dígitos) quando o texto é só dígitos em quantidade PAR — é o caso da
 * chave (44) e o que deixa a barra curta o bastante para caber no quadro; senão o conjunto B (ASCII
 * imprimível).
 *
 * Conferido barra a barra contra a DANFE impressa pelo ERP (ver `server/portalClienteDanfe.test.ts`).
 */

/** Larguras de barra/espaço (alternadas, começando por barra) de cada um dos 107 símbolos. */
const PADROES = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
] as const;

export const PADROES_CODIGO128: readonly string[] = PADROES;

const INICIO_B = 104;
const INICIO_C = 105;
const PARADA = 106;

/** Os valores dos símbolos (início + dados + verificador + parada). Lança em caractere fora do B. */
export function simbolosCodigo128(texto: string): number[] {
  if (!texto) throw new Error("Código 128: texto vazio.");
  const conjuntoC = /^\d+$/.test(texto) && texto.length % 2 === 0;
  const dados: number[] = [];
  if (conjuntoC) {
    for (let i = 0; i < texto.length; i += 2) dados.push(Number(texto.slice(i, i + 2)));
  } else {
    for (const c of texto) {
      const codigo = c.charCodeAt(0);
      if (codigo < 32 || codigo > 127) throw new Error(`Código 128: caractere fora do conjunto B (${c}).`);
      dados.push(codigo - 32);
    }
  }
  const inicio = conjuntoC ? INICIO_C : INICIO_B;
  const soma = dados.reduce((acc, v, i) => acc + v * (i + 1), inicio);
  return [inicio, ...dados, soma % 103, PARADA];
}

export type ElementoBarra = { barra: boolean; modulos: number };

/** Barras e espaços alternados, em módulos (sem a zona de silêncio — quem desenha deixa a margem). */
export function elementosCodigo128(texto: string): ElementoBarra[] {
  const saida: ElementoBarra[] = [];
  for (const simbolo of simbolosCodigo128(texto)) {
    PADROES[simbolo].split("").forEach((largura, i) => saida.push({ barra: i % 2 === 0, modulos: Number(largura) }));
  }
  return saida;
}
