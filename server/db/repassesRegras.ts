/**
 * Banco das regras ESTRUTURADAS do contrato de repasse (`repasses_regras`). O formato do documento
 * e as regras puras estão em shared/repassesRegras.ts; a transcrição em
 * docs/repasses-regras-contratos.md.
 */
import { TRPCError } from "@trpc/server";
import { eq, isNull } from "drizzle-orm";

import { contratosRepasse, repassesRegras } from "../../drizzle/schema";
import {
  cnpjsInvalidos,
  contarSelos,
  cruzamentosDeEscopo,
  regrasDocumentoSchema,
  type CruzamentoDeEscopo,
  type RegrasDocumento,
} from "@shared/repassesRegras";
import { getDb } from "../db";

export interface RegrasDoContratoDTO {
  documento: RegrasDocumento;
  revisao: "a_revisar" | "conferida";
  conferidaPorNome: string | null;
  conferidaEm: number | null;
  atualizadoPorNome: string | null;
  atualizadoEm: number;
  selos: { ambiguos: number; respondidas: number; naoConformes: number };
  /** CNPJ que está noutro contrato de vigência cruzada, com o papel em cada um (aceito ou conflito). */
  cruzamentos: CruzamentoDeEscopo[];
  cnpjsInvalidos: string[];
}

async function banco() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
  return db;
}

/**
 * Documento gravado → validado. Documento que não passa no schema é DEFEITO (só se grava validado),
 * e mostrar meia regra seria pior que dizer que ela está quebrada.
 */
function lerDocumento(contratoId: number, bruto: unknown): RegrasDocumento {
  const p = regrasDocumentoSchema.safeParse(typeof bruto === "string" ? JSON.parse(bruto) : bruto);
  if (!p.success) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: `As regras do contrato #${contratoId} estão num formato inválido: ${p.error.issues[0]?.message ?? "?"}`,
    });
  }
  return p.data;
}

/** Regras do contrato, com os selos e os conflitos de escopo. `null` = ainda sem regras estruturadas. */
export async function getRegrasDoContrato(contratoId: number): Promise<RegrasDoContratoDTO | null> {
  const db = await banco();
  const todos = await db
    .select({
      contratoId: repassesRegras.contratoId,
      documento: repassesRegras.documento,
      revisao: repassesRegras.revisao,
      conferidaPorNome: repassesRegras.conferidaPorNome,
      conferidaEm: repassesRegras.conferidaEm,
      atualizadoPorNome: repassesRegras.atualizadoPorNome,
      atualizadoEm: repassesRegras.atualizadoEm,
      parceiro: contratosRepasse.parceiro,
      titular: contratosRepasse.cnpj,
      vigenciaInicio: contratosRepasse.vigenciaInicio,
      vigenciaFim: contratosRepasse.vigenciaFim,
    })
    .from(repassesRegras)
    .innerJoin(contratosRepasse, eq(contratosRepasse.id, repassesRegras.contratoId))
    /* Contrato excluído não disputa CNPJ com ninguém. */
    .where(isNull(contratosRepasse.excluidoEm));

  const alvo = todos.find((r) => r.contratoId === contratoId);
  if (!alvo) return null;

  const paraEscopo = todos.map((r) => ({
    id: r.contratoId,
    parceiro: r.parceiro,
    titular: r.titular,
    vigenciaInicio: r.vigenciaInicio,
    vigenciaFim: r.vigenciaFim,
    cnpjs: lerDocumento(r.contratoId, r.documento).escopo.cnpjs.map((c) => c.cnpj),
  }));
  const documento = lerDocumento(contratoId, alvo.documento);

  return {
    documento,
    revisao: alvo.revisao,
    conferidaPorNome: alvo.conferidaPorNome,
    conferidaEm: alvo.conferidaEm,
    atualizadoPorNome: alvo.atualizadoPorNome,
    atualizadoEm: alvo.atualizadoEm,
    selos: contarSelos(documento),
    cruzamentos: cruzamentosDeEscopo(paraEscopo.find((c) => c.id === contratoId)!, paraEscopo),
    cnpjsInvalidos: cnpjsInvalidos(documento),
  };
}
