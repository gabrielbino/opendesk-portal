/**
 * Relatório do **Mapa de Inventário** (Almoxarifado de TI): o registro de colunas que o operador
 * escolhe antes de exportar, valendo igual no Excel, no PDF e no Word.
 *
 * Coluna nova = 1 linha em `COLUNAS_INVENTARIO`; ela aparece sozinha na escolha e nos três formatos.
 * Área e Setor NÃO são colunas escolhíveis: o PDF e o Word agrupam por eles (título de seção), e o
 * Excel os traz sempre na frente — sem eles a planilha perde a referência de onde a máquina está.
 */

import { STATUS_ROTULOS, type Equipment } from "./inventarioMapa";

export type ColunaInventario = {
  key: string;
  rotulo: string;
  /** Texto da célula. Periféricos vêm separados por "; " — o Word os quebra em linhas. */
  texto: (eq: Equipment) => string;
  /** Valor para a planilha (número fica número). Sem ele, vale o texto. */
  valorPlanilha?: (eq: Equipment) => string | number;
  align?: "right" | "center";
  /** Marcada na primeira exportação (as 8 colunas que o relatório sempre teve). */
  padrao?: boolean;
};

export function perifericosDoEquipamento(eq: Equipment): string[] {
  return eq.perifericos.map((p) => {
    const desc = p.descricao ? ` - ${p.descricao}` : "";
    const pat = p.patrimonio ? ` (${p.patrimonio})` : "";
    return `${p.tipo}${desc}${pat}`;
  });
}

export const COLUNAS_INVENTARIO: readonly ColunaInventario[] = [
  { key: "nome", rotulo: "Nome", texto: (e) => e.geral.nome, padrao: true },
  { key: "patrimonio", rotulo: "Patrimônio", texto: (e) => e.geral.patrimonio, padrao: true },
  { key: "mac", rotulo: "Endereço MAC", texto: (e) => e.geral.mac, padrao: true },
  { key: "so", rotulo: "Sistema Operacional", texto: (e) => e.geral.sistemaOperacional, padrao: true },
  { key: "responsavel", rotulo: "Responsável", texto: (e) => e.geral.responsavel, padrao: true },
  { key: "departamento", rotulo: "Departamento", texto: (e) => e.geral.departamento, padrao: true },
  { key: "status", rotulo: "Status", texto: (e) => STATUS_ROTULOS[e.geral.status] ?? e.geral.status, padrao: true },
  { key: "perifericos", rotulo: "Periféricos", texto: (e) => perifericosDoEquipamento(e).join("; "), padrao: true },
  {
    key: "qtdPerifericos",
    rotulo: "Qtd. Periféricos",
    texto: (e) => String(e.perifericos.length),
    valorPlanilha: (e) => e.perifericos.length,
    align: "right",
  },
  { key: "processador", rotulo: "Processador", texto: (e) => e.ficha?.processador ?? "" },
  {
    key: "memoria",
    rotulo: "Memória (GB)",
    texto: (e) => (e.ficha?.memoriaGB == null ? "" : String(e.ficha.memoriaGB)),
    valorPlanilha: (e) => e.ficha?.memoriaGB ?? "",
    align: "right",
  },
  { key: "disco", rotulo: "Armazenamento", texto: (e) => e.ficha?.disco ?? "" },
  { key: "fabricante", rotulo: "Fabricante", texto: (e) => e.ficha?.fabricante ?? "" },
  { key: "modelo", rotulo: "Modelo", texto: (e) => e.ficha?.modelo ?? "" },
  { key: "serial", rotulo: "Nº de série", texto: (e) => e.ficha?.serial ?? "" },
  { key: "ip", rotulo: "Endereço IP", texto: (e) => e.ficha?.ipv4 ?? "" },
];

export const COLUNAS_INVENTARIO_PADRAO: readonly string[] = COLUNAS_INVENTARIO.filter((c) => c.padrao).map((c) => c.key);

/**
 * Colunas escolhidas, na ORDEM do registro. Chave desconhecida (coluna que saiu, lixo salvo no
 * navegador) é ignorada; sem nenhuma válida volta às do padrão — relatório sem coluna não existe.
 */
export function colunasEscolhidas(chaves: readonly string[] | null | undefined): ColunaInventario[] {
  const marcadas = new Set(chaves ?? []);
  const escolhidas = COLUNAS_INVENTARIO.filter((c) => marcadas.has(c.key));
  return escolhidas.length ? escolhidas : COLUNAS_INVENTARIO.filter((c) => c.padrao);
}
