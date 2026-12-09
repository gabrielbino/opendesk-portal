/**
 * Camada de dados da personalização dos MODELOS DE E-MAIL.
 *
 * Fonte da verdade do CONTEÚDO PADRÃO é `shared/emailTemplates.ts`; o banco guarda só o que foi
 * alterado. Sem linha, devolve o padrão — ver o comentário da tabela em `drizzle/schema.ts`.
 */

import { eq } from "drizzle-orm";

import { emailTemplate } from "../../drizzle/schema";
import { getDb } from "../db";
import type { ConfigEmail, ModeloEmail } from "../../shared/emailTemplates";
import { acharModelo } from "../../shared/emailTemplates";

export type PersonalizacaoEmail = {
  config: ConfigEmail;
  /** Marca personalizada (data URI). Vazio = assinatura oficial embutida no código. */
  logoDataUri: string | null;
  atualizadoEm: Date | null;
  atualizadoPorId: number | null;
  /** Está no padrão de fábrica (nenhuma linha salva)? */
  padrao: boolean;
};

/**
 * Completa o que foi salvo com o padrão do modelo.
 *
 * Não é só conveniência: quando um CAMPO NOVO entra em `CAMPOS_EMAIL`, as linhas já salvas não
 * o têm. Sem a mesclagem, o campo chegaria `undefined` no montador e sairia "undefined" escrito
 * dentro do e-mail — o mesmo motivo pelo qual o `equipmentFichaSchema` do Mapa de Inventário põe
 * `.default()` em tudo.
 */
function comPadrao(modelo: ModeloEmail, salvo: unknown): ConfigEmail {
  const parcial = (salvo ?? {}) as Partial<ConfigEmail>;
  const completo = { ...modelo.padrao };
  for (const chave of Object.keys(modelo.padrao) as (keyof ConfigEmail)[]) {
    const v = parcial[chave];
    if (v !== undefined && v !== null) (completo[chave] as unknown) = v;
  }
  return completo;
}

/** Lê a personalização de um modelo, já mesclada com o padrão. */
export async function getPersonalizacaoEmail(modeloId: string): Promise<PersonalizacaoEmail> {
  const modelo = acharModelo(modeloId);
  if (!modelo) throw new Error(`Modelo de e-mail desconhecido: ${modeloId}`);

  const db = await getDb();
  /*
    Sem banco, o padrão ainda serve. Envio de e-mail não deve depender da tabela de personalização
    — ela existe para CUSTOMIZAR, não para funcionar.
  */
  if (!db) {
    return { config: modelo.padrao, logoDataUri: null, atualizadoEm: null, atualizadoPorId: null, padrao: true };
  }

  const linhas = await db
    .select()
    .from(emailTemplate)
    .where(eq(emailTemplate.id, modeloId))
    .limit(1);

  const l = linhas[0];
  if (!l) {
    return { config: modelo.padrao, logoDataUri: null, atualizadoEm: null, atualizadoPorId: null, padrao: true };
  }

  return {
    config: comPadrao(modelo, l.config),
    logoDataUri: l.logoDataUri || null,
    atualizadoEm: l.atualizadoEm ?? null,
    atualizadoPorId: l.atualizadoPorId ?? null,
    padrao: false,
  };
}

/**
 * Quais modelos estão personalizados, e por quem — para a LISTA da tela.
 *
 * Uma consulta só, e não um `getPersonalizacaoEmail` por modelo: são poucas linhas hoje, mas o
 * registro cresce, e o N+1 nasce exatamente assim (ver o `getPainel` do Monitor de Integrações).
 */
export async function listarPersonalizacoes(): Promise<
  Map<string, { atualizadoEm: Date | null; atualizadoPorId: number | null }>
> {
  const db = await getDb();
  if (!db) return new Map();

  const linhas = await db
    .select({
      id: emailTemplate.id,
      atualizadoEm: emailTemplate.atualizadoEm,
      atualizadoPorId: emailTemplate.atualizadoPorId,
    })
    .from(emailTemplate);

  return new Map(
    linhas.map((l) => [
      l.id,
      { atualizadoEm: l.atualizadoEm ?? null, atualizadoPorId: l.atualizadoPorId ?? null },
    ]),
  );
}

/** Grava (ou substitui) a personalização de um modelo. */
export async function salvarPersonalizacaoEmail(dados: {
  modeloId: string;
  config: ConfigEmail;
  logoDataUri: string | null;
  usuarioId: number;
}): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");

  const linha = {
    id: dados.modeloId,
    config: dados.config,
    logoDataUri: dados.logoDataUri,
    atualizadoPorId: dados.usuarioId,
  };

  await db.insert(emailTemplate).values(linha).onDuplicateKeyUpdate({ set: linha });
}

/** Apaga a personalização — o modelo volta ao padrão de fábrica. */
export async function restaurarPadraoEmail(modeloId: string): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not connected");
  await db.delete(emailTemplate).where(eq(emailTemplate.id, modeloId));
}
