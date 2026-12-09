/**
 * Monitor TV — fonte ÚNICA das chaves/labels de painel e dos modos de região.
 *
 * Compartilhado por:
 *  - client (registry `TV_PANELS` mapeia key → view; player e editor usam labels/modos);
 *  - server (validação zod do router + persistência da playlist).
 *
 * Adicionar um painel novo = 1 entrada em `MONITOR_PANEL_KEYS` + `MONITOR_PANELS` (rótulo,
 * se usa região, quem pode ver) + a view no registry do client (`TV_PANELS`). `panelKey` é
 * gravado como VARCHAR (não ENUM) justamente para um painel novo não exigir ALTER TABLE — a
 * validação vem daqui.
 */

import { MODULES, hasModulePermission, type Module } from "./permissions";

/** Painéis modo TV disponíveis para a rotação. Ordem = ordem padrão no player e no editor. */
export const MONITOR_PANEL_KEYS = [
  "superestocados",
  "superestocados_produtos",
  "rupturas",
  "pedidos_layout",
  "layouts_integracao",
  "layouts_integracao_criticas",
  "infra_monitoramento",
  "infra_estatisticas",
] as const;
export type MonitorPanelKey = (typeof MONITOR_PANEL_KEYS)[number];

/** Quem pode ver o painel: um módulo (READ) ou só admin — o MESMO gate da rota standalone. */
export type MonitorPanelAcesso = Module | "admin";

export type MonitorPanelMeta = {
  label: string;
  /**
   * O painel é recortado por região e por Top (rankings)? Telas de status (Monitoramento,
   * Layouts) são uma tela só: o player NÃO as expande por região (senão "Por estado" mostraria
   * a mesma tela duas vezes) e o editor esconde Região/Top.
   */
  usaRegiao: boolean;
  acesso: MonitorPanelAcesso;
};

export const MONITOR_PANELS: Record<MonitorPanelKey, MonitorPanelMeta> = {
  superestocados: {
    label: "Superestocadas (indústrias)",
    usaRegiao: true,
    acesso: MODULES.SUPERESTOCADOS,
  },
  superestocados_produtos: {
    label: "Superestocados (produtos)",
    usaRegiao: true,
    acesso: MODULES.SUPERESTOCADOS,
  },
  rupturas: { label: "Rupturas", usaRegiao: true, acesso: MODULES.RUPTURAS },
  pedidos_layout: {
    label: "Pedidos por Layout",
    usaRegiao: true,
    acesso: MODULES.INDICADORES_PEDIDOS_LAYOUT,
  },
  layouts_integracao: {
    label: "Layouts Integração",
    usaRegiao: false,
    acesso: MODULES.INDICADORES_LAYOUTS_INTEGRACAO,
  },
  /* A mesma tela no filtro "Só críticas" (card completo, 4 por linha): visão própria porque o player
     não carrega a querystring do painel. */
  layouts_integracao_criticas: {
    label: "Layouts Integração (só críticas)",
    usaRegiao: false,
    acesso: MODULES.INDICADORES_LAYOUTS_INTEGRACAO,
  },
  infra_monitoramento: { label: "Monitoramento (links e serviços)", usaRegiao: false, acesso: "admin" },
  infra_estatisticas: { label: "Monitoramento — Estatísticas", usaRegiao: false, acesso: "admin" },
};

export const MONITOR_PANEL_LABELS = Object.fromEntries(
  MONITOR_PANEL_KEYS.map((k) => [k, MONITOR_PANELS[k].label]),
) as Record<MonitorPanelKey, string>;

/**
 * Painéis do modo ad-hoc pela URL quando `paineis` não vem: os rankings de estoque, que é o que
 * esse modo sempre mostrou. Lista FIXA, não "todo painel com região": um telão já montado com o
 * link sem `paineis` não pode ganhar painel novo sozinho (o Pedidos por Layout, nov/2026, também
 * tem região e entraria calado).
 */
export const MONITOR_PANEL_KEYS_PADRAO_URL: MonitorPanelKey[] = [
  "superestocados",
  "superestocados_produtos",
  "rupturas",
];

/** A conta logada na TV pode ver este painel? Mesmo gate da rota standalone do painel. */
export function podeVerPainel(
  user: { role: string; permissions?: unknown } | null | undefined,
  key: MonitorPanelKey,
): boolean {
  if (!user) return false;
  const acesso = MONITOR_PANELS[key].acesso;
  if (acesso === "admin") return user.role === "admin";
  return hasModulePermission(user, acesso);
}

/** Quem pode ver, em uma frase (dica no editor e aviso no player). */
export function rotuloAcessoPainel(key: MonitorPanelKey): string {
  return MONITOR_PANELS[key].acesso === "admin"
    ? "Só aparece para conta de administrador"
    : `Exige permissão em ${MONITOR_PANELS[key].label}`;
}

/**
 * Modo de região de um item: o player EXPANDE cada modo em slides de região FIXA
 * (sem timers aninhados — decisão travada no handoff).
 */
export const MONITOR_REGION_MODES = ["unificado", "estados", "estados_unificado"] as const;
export type MonitorRegionMode = (typeof MONITOR_REGION_MODES)[number];

export const MONITOR_REGION_MODE_LABELS: Record<MonitorRegionMode, string> = {
  unificado: "Unificado",
  estados: "Por estado",
  estados_unificado: "Estado + unificado",
};

/** Regiões concretas (RankingRegion) em que cada modo se expande, na ordem exibida. */
export type MonitorRegion = "SC" | "RS" | "UNIFICADO";
export const MONITOR_REGION_MODE_EXPANSION: Record<MonitorRegionMode, MonitorRegion[]> = {
  unificado: ["UNIFICADO"],
  estados: ["SC", "RS"],
  estados_unificado: ["SC", "RS", "UNIFICADO"],
};

/**
 * Regiões em que UM item da playlist vira slides. Painel sem região é sempre um slide só (a
 * região gravada no item é ignorada).
 */
export function regioesDoItem(key: MonitorPanelKey, modo: MonitorRegionMode): MonitorRegion[] {
  return MONITOR_PANELS[key].usaRegiao ? MONITOR_REGION_MODE_EXPANSION[modo] : ["UNIFICADO"];
}

/** Opções de Top oferecidas no editor. */
export const MONITOR_TOPS = [10, 20] as const;
export type MonitorTop = (typeof MONITOR_TOPS)[number];

/** Padrões de um item novo criado no editor. */
export const MONITOR_ITEM_DEFAULTS = {
  regionMode: "estados_unificado" as MonitorRegionMode,
  top: 10,
  dwellSeconds: 30,
  enabled: true,
};

/** Item da playlist (como devolvido pelo router / consumido pelo player e editor). */
export type MonitorPlaylistItem = {
  id: number;
  ordem: number;
  panelKey: MonitorPanelKey;
  regionMode: MonitorRegionMode;
  top: number;
  dwellSeconds: number;
  enabled: boolean;
};

export type MonitorPlaylist = {
  id: number;
  slug: string;
  nome: string;
  itens: MonitorPlaylistItem[];
};

/** Resumo de playlist para a lista do editor. */
export type MonitorPlaylistSummary = {
  id: number;
  slug: string;
  nome: string;
  totalItens: number;
};

/** É uma chave de painel conhecida? (defesa no player contra keys órfãs no banco). */
export function isMonitorPanelKey(k: string): k is MonitorPanelKey {
  return (MONITOR_PANEL_KEYS as readonly string[]).includes(k);
}

/**
 * slug canônico a partir de um nome livre (kebab-case, sem acento). A unicidade é
 * garantida no server (sufixo -2, -3… em colisão).
 */
export function slugifyPlaylist(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // remove marcas diacríticas (acentos)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}
