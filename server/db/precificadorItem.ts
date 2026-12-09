/**
 * De/para entre o **item do domínio** (`ItemPrecificacao`) e a **linha do banco**
 * (`precificador_item`).
 *
 * Mora num módulo próprio, sem conexão nem `getDb`, para poder ser **testado sem banco**: o
 * mapeamento é escrito à mão e esquecer um campo não quebra nada na hora — o dado só some ao
 * reabrir o rascunho. Foi exatamente o que aconteceu com `pcPisCofins` (set/2026), que era lido de
 * volta mas nunca gravado; a trava em `server/precificador.test.ts` fecha essa porta.
 *
 * ⚠️ `decimal` no MySQL volta como **string** pelo driver, e o drizzle espera string na escrita —
 * daí os dois conversores (`num` na leitura, `dec` na escrita).
 */

import { precificadorItem } from "../../drizzle/schema";
import { type ItemPrecificacao } from "@shared/precificador";

/** DECIMAL/qualquer numérico do driver → number | null (sem NaN silencioso). */
function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** DECIMAL do drizzle espera string; number|null → string|null. */
const dec = (v: number | null | undefined): string | null => (v == null ? null : String(v));

/** Linha do banco → item do domínio. */
export function itemDoBanco(r: typeof precificadorItem.$inferSelect): ItemPrecificacao {
  return {
    cdProduto: r.cdProduto,
    tipoProduto: r.tipoProduto ?? null,
    codigoBarra: r.codigoBarra ?? null,
    fornecedor: r.fornecedor ?? null,
    codClaTri: r.codClaTri ?? null,
    ncm: r.ncm ?? null,
    cest: r.cest ?? null,
    prcVendaAtual: num(r.prcVendaAtual),
    pcDesconto: num(r.pcDesconto),
    vlVenda: num(r.vlVenda),
    mcProduto: num(r.mcProduto),
    mkProduto: num(r.mkProduto),
    vlVerba: num(r.vlVerba),
    pcVerba: num(r.pcVerba),
    curva: r.curva ?? null,
    pcComissao: num(r.pcComissao),
    pcExtra: num(r.pcExtra),
    pcFrete: num(r.pcFrete),
    qtEstoque: num(r.qtEstoque),
    vlCusto: num(r.vlCusto),
    vlCustoConsulta: num(r.vlCustoConsulta),
    pcIcms: num(r.pcIcms),
    pcPisCofins: num(r.pcPisCofins),
    pcRedIcms: num(r.pcRedIcms),
    vlIcms: num(r.vlIcms),
    vlSt: num(r.vlSt),
    vlComSt: num(r.vlComSt),
    pcTxStExtra: num(r.pcTxStExtra),
    pcIcmsNominal: num(r.pcIcmsNominal),
    pcDiferimento: num(r.pcDiferimento),
    vlPmpf: num(r.vlPmpf),
    pcMva: num(r.pcMva),
    pcRecBaseIcmsSt: num(r.pcRecBaseIcmsSt),
    pcDebIcms: num(r.pcDebIcms),
  };
}

/** Item do domínio → linha do banco. Espelho de `itemDoBanco`; os dois são testados juntos. */
export function itemParaBanco(
  idPrecificacao: number,
  i: ItemPrecificacao,
): typeof precificadorItem.$inferInsert {
  return {
    idPrecificacao,
    cdProduto: i.cdProduto,
    tipoProduto: i.tipoProduto,
    codigoBarra: i.codigoBarra,
    fornecedor: i.fornecedor,
    codClaTri: i.codClaTri,
    ncm: i.ncm,
    cest: i.cest,
    prcVendaAtual: dec(i.prcVendaAtual),
    pcDesconto: dec(i.pcDesconto),
    vlVenda: dec(i.vlVenda),
    mcProduto: dec(i.mcProduto),
    mkProduto: dec(i.mkProduto),
    vlVerba: dec(i.vlVerba),
    pcVerba: dec(i.pcVerba),
    curva: i.curva,
    pcComissao: dec(i.pcComissao),
    pcExtra: dec(i.pcExtra),
    pcFrete: dec(i.pcFrete),
    qtEstoque: dec(i.qtEstoque),
    vlCusto: dec(i.vlCusto),
    vlCustoConsulta: dec(i.vlCustoConsulta),
    pcIcms: dec(i.pcIcms),
    pcPisCofins: dec(i.pcPisCofins),
    pcRedIcms: dec(i.pcRedIcms),
    vlIcms: dec(i.vlIcms),
    vlSt: dec(i.vlSt),
    vlComSt: dec(i.vlComSt),
    pcTxStExtra: dec(i.pcTxStExtra),
    pcIcmsNominal: dec(i.pcIcmsNominal),
    pcDiferimento: dec(i.pcDiferimento),
    vlPmpf: dec(i.vlPmpf),
    pcMva: dec(i.pcMva),
    pcRecBaseIcmsSt: dec(i.pcRecBaseIcmsSt),
    pcDebIcms: dec(i.pcDebIcms),
  };
}
