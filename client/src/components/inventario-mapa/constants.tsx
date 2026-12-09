/**
 * Ícones e cores do Mapa de Inventário. Cores de status pensadas para
 * NOC (verde/vermelho/âmbar/azul) e funcionam em tema claro e escuro.
 */
import {
  Monitor,
  MonitorSmartphone,
  BatteryCharging,
  Plug,
  ScanBarcode,
  Cable,
  type LucideIcon,
} from "lucide-react";
import { STATUS_ROTULOS, type EquipmentType, type EquipmentStatus, type PerifericoTipo } from "@shared/inventarioMapa";

export const equipmentIcons: Record<EquipmentType, LucideIcon> = {
  Computador: Monitor,
};

export const equipmentColors: Record<EquipmentType, string> = {
  Computador: "#22D3EE",
};

/* O tipo vem do banco (e da coleta), não só da UI: um valor fora de `EquipmentType` não pode derrubar o
   mapa inteiro com um ícone `undefined` (React #130). Cai no visual de Computador. */
export const iconeDoTipo = (tipo: string): LucideIcon =>
  equipmentIcons[tipo as EquipmentType] ?? equipmentIcons.Computador;
export const corDoTipo = (tipo: string): string =>
  equipmentColors[tipo as EquipmentType] ?? equipmentColors.Computador;

export const perifericoIcons: Record<PerifericoTipo, LucideIcon> = {
  Monitor: MonitorSmartphone,
  Nobreak: BatteryCharging,
  Estabilizador: Plug,
  "Leitor de código de barras": ScanBarcode,
  Outro: Cable,
};

/** Cor de cada status (hex — usada em pontos/indicadores no canvas). */
export const statusColors: Record<EquipmentStatus, string> = {
  Online: "#34D399",
  Offline: "#F87171",
  Alerta: "#FBBF24",
  Manutencao: "#60A5FA",
};

/** Rótulo amigável do status — mora no shared porque os relatórios também o usam. */
export const statusLabels: Record<EquipmentStatus, string> = STATUS_ROTULOS;
