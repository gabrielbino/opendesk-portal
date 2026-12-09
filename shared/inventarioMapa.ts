/**
 * Contrato de domínio do Mapa de Inventário (Almoxarifado de TI).
 * Compartilhado entre servidor (server/db + router) e cliente (canvas React
 * Flow) — fonte única dos tipos, para não haver drift. Hierarquia:
 * Área → Setor → Equipamento → Periféricos.
 */

export interface Position {
  x: number;
  y: number;
}

export interface Tamanho {
  width: number;
  height: number;
}

// ── Equipamento ──────────────────────────────────────────────────────────

export type EquipmentType = "Computador";

export type EquipmentStatus = "Online" | "Offline" | "Alerta" | "Manutencao";

export type PerifericoTipo =
  | "Monitor"
  | "Nobreak"
  | "Estabilizador"
  | "Leitor de código de barras"
  | "Outro";

/** Periférico acessório de um computador (monitor, nobreak, etc.). */
export interface Periferico {
  id: string;
  tipo: PerifericoTipo;
  descricao: string;
  patrimonio: string;
}

export interface EquipmentGeral {
  nome: string;
  patrimonio: string;
  mac: string;
  sistemaOperacional: string;
  responsavel: string;
  departamento: string;
  status: EquipmentStatus;
}

/**
 * **Ficha técnica** — a configuração da máquina.
 *
 * Separada do `geral` porque as duas metades têm origens diferentes: o `geral` é cadastro (quem
 * usa, onde fica, qual o patrimônio) e a ficha é **hardware**, que o coletor do pendrive lê da
 * própria máquina (`connector/inventario-coletor/coletar.ps1`).
 *
 * ⚠️ O coletor já lia fabricante, modelo, série, processador, memória e IP desde sempre — e a
 * importação **jogava fora**, porque não havia onde guardar. Esta ficha é esse lugar; nada aqui é
 * dado novo a garimpar, é dado que já chegava e se perdia na porta.
 *
 * Todo campo continua editável à mão: máquina que nunca rodou o coletor se preenche digitando, e
 * quem roda o coletor depois sobrescreve com o que a máquina disse.
 */
export interface EquipmentFicha {
  fabricante: string;
  modelo: string;
  /** Número de série do BIOS — identidade de fábrica, não muda com formatação. */
  serial: string;
  processador: string;
  /** Memória RAM em GB. `null` = desconhecida (≠ 0 GB, que seria uma máquina sem memória). */
  memoriaGB: number | null;
  /** Armazenamento, em texto livre ("SSD 480 GB", "HD 1 TB + SSD 240 GB"). */
  disco: string;
  ipv4: string;
  /** Carimbo da última coleta (epoch-ms). `null` = a ficha nunca veio do coletor. */
  coletadoEm: number | null;
}

/** Ficha em branco — ponto único, para equipamento novo e para linha antiga sem ficha. */
export const FICHA_VAZIA: EquipmentFicha = {
  fabricante: "",
  modelo: "",
  serial: "",
  processador: "",
  memoriaGB: null,
  disco: "",
  ipv4: "",
  coletadoEm: null,
};

export interface Equipment {
  id: string;
  tipo: EquipmentType;
  /** Setor ao qual pertence; `null` = solto no mapa (posição absoluta). */
  setorId: string | null;
  posicao: Position;
  geral: EquipmentGeral;
  ficha: EquipmentFicha;
  perifericos: Periferico[];
}

// ── Setor ────────────────────────────────────────────────────────────────

export interface Setor {
  id: string;
  nome: string;
  cor: string;
  /** Área à qual pertence; `null` = solto no mapa (posição absoluta). */
  areaId: string | null;
  posicao: Position;
  tamanho: Tamanho;
}

// ── Área ─────────────────────────────────────────────────────────────────

export interface Area {
  id: string;
  nome: string;
  cor: string;
  posicao: Position;
  tamanho: Tamanho;
}

// ── Snapshot / projeto ─────────────────────────────────────────────────────

export interface MapaSnapshot {
  areas: Area[];
  setores: Setor[];
  equipamentos: Equipment[];
}

// ── Constantes de apoio (UI) ───────────────────────────────────────────────

export const EQUIPMENT_TYPES: EquipmentType[] = ["Computador"];

export const EQUIPMENT_STATUSES: EquipmentStatus[] = [
  "Online",
  "Offline",
  "Alerta",
  "Manutencao",
];

export const PERIFERICO_TIPOS: PerifericoTipo[] = [
  "Monitor",
  "Nobreak",
  "Estabilizador",
  "Leitor de código de barras",
  "Outro",
];

export const SETOR_TAMANHO_PADRAO: Tamanho = { width: 320, height: 240 };
export const AREA_TAMANHO_PADRAO: Tamanho = { width: 640, height: 460 };

/** Paleta de cores sugeridas para novos setores. */
export const SETOR_CORES: string[] = [
  "#22D3EE",
  "#818CF8",
  "#F472B6",
  "#34D399",
  "#FBBF24",
  "#F87171",
  "#A78BFA",
  "#38BDF8",
];

/** Cores sugeridas para novas áreas. */
export const AREA_CORES: string[] = [
  "#38BDF8",
  "#F472B6",
  "#A78BFA",
  "#F59E0B",
  "#34D399",
  "#F87171",
];

/** Rótulo amigável do status (o enum usa "Manutencao" sem acento) — tela e relatórios. */
export const STATUS_ROTULOS: Record<EquipmentStatus, string> = {
  Online: "Online",
  Offline: "Offline",
  Alerta: "Alerta",
  Manutencao: "Manutenção",
};
