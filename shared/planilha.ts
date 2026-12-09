import { diaSP, diasEntre, paraDiaIso, partesSP } from "./datas";

/**
 * Células de DATA para as planilhas exportadas (`.xlsx` via SheetJS) — fonte única do projeto.
 *
 * Data vai para a planilha como DATA DE VERDADE (número de série do Excel + formato), não como
 * texto. Texto `"2026-09-25"` aparece em ordem americana, e mesmo o texto `"25/09/2026"` é só
 * texto: ordenar a coluna põe 01/10 antes de 25/09, e o filtro do Excel não agrupa por ano/mês.
 * Com a célula de data, o Excel mostra `dd/mm/aaaa` (o formato vai na célula, então não depende do
 * idioma de quem abre) e ordena, filtra e calcula como data.
 *
 * O número de série é calculado como aritmética de CALENDÁRIO (dias desde 30/12/1899), sem passar
 * por `Date` local: o `Date` do SheetJS converte pelo fuso do processo, e a VM roda em UTC —
 * mesma armadilha do "Conta de DIA" no CLAUDE.md.
 *
 * Uso: a célula entra direto no array do `aoa_to_sheet` (`[codigo, nome, celulaDia(venc)]`).
 * Não esqueça a largura da coluna: data mais estreita que 10 caracteres aparece como `#####`
 * (`larguraDasColunas` já conta isso).
 */

/** Formato de dia exibido pelo Excel. Fixo na célula: não depende do idioma de quem abre. */
export const FORMATO_DIA_PLANILHA = "dd/mm/yyyy";
export const FORMATO_DATA_HORA_PLANILHA = "dd/mm/yyyy hh:mm";

/** Célula numérica com formato — a forma que o SheetJS aceita dentro do `aoa_to_sheet`. */
export interface CelulaData {
  t: "n";
  v: number;
  z: string;
}

/** Dia 0 do calendário do Excel (o "1900" dele conta um 29/02/1900 que não existiu). */
const EPOCA_EXCEL = "1899-12-30";

export function ehCelulaData(valor: unknown): valor is CelulaData {
  return typeof valor === "object" && valor !== null && (valor as CelulaData).t === "n";
}

/**
 * Dia de calendário → célula de data. Aceita `"AAAA-MM-DD"` (com ou sem hora) e `"DD/MM/AAAA"`.
 *
 * Vazio vira célula vazia (não `"-"`: texto numa coluna de data atrapalha o filtro por data do
 * Excel). Texto que não é data volta **como veio** — exportar é mostrar, e sumir com um valor
 * esquisito esconderia o problema em vez de expô-lo.
 */
export function celulaDia(valor: string | null | undefined): CelulaData | string {
  if (valor == null || valor.trim() === "") return "";
  const dia = paraDiaIso(valor);
  if (!dia) return valor;
  return { t: "n", v: diasEntre(EPOCA_EXCEL, dia), z: FORMATO_DIA_PLANILHA };
}

/** Formato de MÊS (cabeçalho de série mensal): o Excel em pt-BR mostra "jan/26". */
export const FORMATO_MES_PLANILHA = "mmm/yy";

/** 1º dia do mês → célula de data exibida como mês. Continua DATA: ordena e filtra como data. */
export function celulaMes(dia: string): CelulaData | string {
  const c = celulaDia(dia);
  return typeof c === "string" ? c : { ...c, z: FORMATO_MES_PLANILHA };
}

/** Instante → célula de data e hora, no relógio de São Paulo. Vazio ou inválido vira célula vazia. */
export function celulaDataHora(valor: Date | number | null | undefined): CelulaData | "" {
  if (valor == null) return "";
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return "";
  const { hora, minuto } = partesSP(data);
  const fracao = (hora * 60 + minuto) / (24 * 60);
  return { t: "n", v: diasEntre(EPOCA_EXCEL, diaSP(data)) + fracao, z: FORMATO_DATA_HORA_PLANILHA };
}

/**
 * Largura de cada coluna (`ws["!cols"]`) pelo conteúdo: o maior entre o cabeçalho e os valores,
 * entre 8 e 50 caracteres. Célula de data conta o tamanho do FORMATO, não do número de série —
 * senão a coluna nasceria com 5 caracteres e o Excel mostraria `#####` no lugar da data.
 * `fixas` sobrescreve por nome de cabeçalho (ex.: `{ Produto: 40 }`).
 */
export function larguraDasColunas(
  cabecalho: readonly string[],
  linhas: readonly (readonly unknown[])[],
  fixas: Readonly<Record<string, number>> = {},
): { wch: number }[] {
  return cabecalho.map((titulo, i) => {
    if (fixas[titulo] != null) return { wch: fixas[titulo] };
    let maior = titulo.length;
    for (const linha of linhas) {
      const valor = linha[i];
      const tamanho = ehCelulaData(valor) ? valor.z.length : valor == null ? 0 : String(valor).length;
      if (tamanho > maior) maior = tamanho;
    }
    return { wch: Math.min(50, Math.max(8, maior + 2)) };
  });
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Leitura de planilha IMPORTADA (o operador sobe um .xlsx/.csv)
   Nasceram na importação de preços da Formação de Preço e subiram para cá no 2º consumidor (a
   importação de custos do Mapa de Compras, out/2026).
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * O EAN reduzido à sua forma comparável: **só dígitos, sem zeros à esquerda**.
 *
 * Os dois descartes são deliberados:
 *  • **não-dígitos** saem porque a planilha vem digitada à mão (espaço, ponto, hífen aparecem);
 *  • **zeros à esquerda** saem porque o Excel os perde ao tratar a coluna como número — e porque
 *    "0789…" e "789…" são o mesmo produto (UPC-A de 12 dígitos preenchido para EAN-13). Se o zero
 *    valesse, 29 produtos do catálogo de SC ficariam inalcançáveis por uma planilha bem preenchida.
 *
 * Devolve `""` quando não sobra dígito nenhum — é o que distingue célula vazia de EAN válido, e por
 * isso o chamador nunca deve tratar `""` como chave.
 */
export function normalizarEan(valor: unknown): string {
  if (valor === null || valor === undefined) return "";
  /* Número vindo do Excel: `String` de um inteiro até 2^53 não usa notação científica, então o EAN
     de 13 dígitos sobrevive. É por isso que a planilha deve ser lida com `raw: true` — com o valor
     já formatado pela célula, um EAN numérico chega como "7,89123E+12" e o dado morre antes daqui. */
  return String(valor).replace(/\D/g, "").replace(/^0+/, "");
}

/**
 * Minúsculo, sem acento, com espaços colapsados — a forma em que os cabeçalhos são comparados.
 * Não é tolerância a "outro formato": é o mesmo nome escrito por um humano ("Líquido" e "Liquido").
 */
export function normalizarCabecalho(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
