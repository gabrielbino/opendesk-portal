import { nanoid } from "nanoid";

/**
 * Gera um id curto e único para áreas, setores, equipamentos e periféricos.
 * Prefixado por tipo para facilitar leitura; cabe em VARCHAR(36).
 */
export function generateId(prefix?: string): string {
  const id = nanoid(16);
  return prefix ? `${prefix}_${id}` : id;
}
