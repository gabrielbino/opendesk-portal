import { META_PORTAL_CLIENTE, ROTA_CLIENTE, TELAS_CLIENTE } from "@shared/portalCliente";

/**
 * Onde o portal do cliente mora NESTA página — decidido uma vez, ao carregar.
 *
 * - Pelo endereço dos clientes, o servidor marca o HTML (`META_PORTAL_CLIENTE`) e o portal fica na
 *   RAIZ: `cliente.opendesk.example/entrar`.
 * - Em qualquer outro endereço, ele mora em `/cliente` (`portal.opendesk.example/cliente/entrar`).
 *
 * Todo redirecionamento fora do wouter (troca de página inteira) passa por `caminhoCliente`; dentro
 * do wouter os caminhos já são relativos à base.
 */
export const PORTAL_NA_RAIZ =
  document.querySelector(`meta[name="${META_PORTAL_CLIENTE}"]`)?.getAttribute("content") === "cliente";

export const BASE_PORTAL_CLIENTE = PORTAL_NA_RAIZ ? "" : ROTA_CLIENTE;

/** Esta página é do portal do cliente? */
export const EH_PORTAL_CLIENTE =
  PORTAL_NA_RAIZ || new RegExp(`^${ROTA_CLIENTE}(/|$)`).test(window.location.pathname);

/** Caminho absoluto de uma tela do portal do cliente, já com a base desta página. */
export function caminhoCliente(tela: (typeof TELAS_CLIENTE)[keyof typeof TELAS_CLIENTE]): string {
  return `${BASE_PORTAL_CLIENTE}${tela}`;
}
