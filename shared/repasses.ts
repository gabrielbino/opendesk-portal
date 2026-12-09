/**
 * Regras do submódulo Repasses (Gestão de Negócios → Contratos) — puras, valendo no servidor e na
 * tela. Ver docs/repasses-handoff.md.
 *
 * O que mora aqui:
 * - a SITUAÇÃO do contrato (Vigente · A vencer · Vencido), sempre DERIVADA da vigência;
 * - a validação do contrato (CNPJ com dígito verificador, vigência coerente, taxas em 0–100) — o
 *   MESMO schema confere o formulário antes de enviar e o servidor antes de gravar;
 * - o vocabulário do histórico.
 */
import { z } from "zod";

import { corrigirDiaIso, diasEntre, ehDiaIso, type DiaIso } from "./datas";

export const ESTADOS = ["SC", "RS"] as const;
export type Estado = (typeof ESTADOS)[number];

export const GRUPOS = ["Associativismo", "Farmácias"] as const;
export type Grupo = (typeof GRUPOS)[number];

/* ────────────────────────────── Situação ────────────────────────────── */

export const SITUACOES = ["Vigente", "A vencer", "Vencido"] as const;
export type Situacao = (typeof SITUACOES)[number];

/** A partir de quantos dias do fim da vigência o contrato passa a "A vencer". */
export const DIAS_A_VENCER = 60;

/**
 * Situação do contrato em `hoje` (calendário SP).
 *
 * 🐛 **Por que é derivada e nunca gravada** (set/2026): a situação era uma COLUNA calculada só ao
 * criar ou editar. Contrato que passava do fim da vigência seguia "Vigente" na lista, nos KPIs e
 * nos filtros até alguém abri-lo e salvar — e havia ainda um "status manual" que congelava de vez.
 * Derivada na leitura, ela não tem como envelhecer.
 *
 * O dia do fim é INCLUSIVO: o contrato vale até `vigenciaFim` e vence no dia seguinte.
 */
export function situacaoDoContrato(
  vigenciaFim: DiaIso,
  hoje: DiaIso,
): { situacao: Situacao; diasParaVencer: number } {
  const diasParaVencer = diasEntre(hoje, vigenciaFim);
  const situacao: Situacao =
    diasParaVencer < 0 ? "Vencido" : diasParaVencer <= DIAS_A_VENCER ? "A vencer" : "Vigente";
  return { situacao, diasParaVencer };
}

/* ────────────────────────────── CNPJ ────────────────────────────── */

/**
 * CNPJs da própria OpenDesk — nunca são o PARCEIRO do contrato (a OpenDesk é sempre a outra parte).
 * Conferidos pelo dígito verificador em set/2026.
 */
export const CNPJS_OPENDESK: Record<Estado, string> = {
  SC: "09589145000225",
  RS: "09589145000144",
};

/* CNPJ (dígitos, validação, formatação) mora em `shared/cnpj.ts` — o Pescador também usa. */
export { cnpjValido, formatarCnpj, soDigitos } from "./cnpj";
import { cnpjValido, formatarCnpj, soDigitos } from "./cnpj";

/**
 * Mensagem ÚNICA do CNPJ que não fecha a conta dos dígitos verificadores — no campo, no aviso ao
 * salvar e na leitura do PDF. A trava é proposital (decisão do negócio, set/2026): um número assim
 * não pode pertencer a empresa nenhuma, e o erro costuma estar no próprio contrato (a SERENA tinha
 * dígitos trocados no preâmbulo). O que a pessoa precisa fazer é conferir o cadastro do cliente.
 */
export const MENSAGEM_CNPJ_INVALIDO = "CNPJ inválido — validar o cadastro do cliente.";

export function ehCnpjDaOpenDesk(valor: string): boolean {
  return Object.values(CNPJS_OPENDESK).includes(soDigitos(valor));
}

/* ────────────────────────────── Validação ────────────────────────────── */

const textoOpcional = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v == null || v.trim() === "" ? null : v.trim()));

/** Dia `AAAA-MM-DD`; "31/06" digitado ou extraído vira o último dia do mês antes de validar. */
const diaSchema = (rotulo: string) =>
  z
    .string()
    .transform(corrigirDiaIso)
    .refine(ehDiaIso, `Informe a data de ${rotulo}.`);

export const taxaRepasseSchema = z.object({
  categoria: z.string().trim().min(1, "Categoria da taxa obrigatória.").max(255),
  percentual: z
    .number({ error: "Percentual da taxa inválido." })
    .min(0, "Percentual da taxa não pode ser negativo.")
    .max(100, "Percentual da taxa acima de 100%."),
});

/** Campos EDITÁVEIS de um contrato (a identidade — parceiro e CNPJ — fica em `contratoRepasseSchema`). */
export const camposEditaveisSchema = z.object({
  apelidoInterno: textoOpcional(255),
  estado: z.enum(ESTADOS),
  grupo: z.enum(GRUPOS),
  gatilhoMensal: z
    .number({ error: "Gatilho mensal inválido." })
    .finite()
    .min(0, "Gatilho mensal não pode ser negativo."),
  vigenciaInicio: diaSchema("início da vigência"),
  vigenciaFim: diaSchema("fim da vigência"),
  observacoes: textoOpcional(5000),
  taxas: z.array(taxaRepasseSchema).max(200).default([]),
  filiais: z.array(z.string().trim().min(1).max(512)).max(1000).default([]),
});

/** Vigência coerente: o fim não pode vir antes do início. */
export function vigenciaCoerente(v: { vigenciaInicio: string; vigenciaFim: string }): boolean {
  return !ehDiaIso(v.vigenciaInicio) || !ehDiaIso(v.vigenciaFim)
    ? true // a falta da data já é acusada pelo campo; aqui só a ordem
    : diasEntre(v.vigenciaInicio, v.vigenciaFim) >= 0;
}

export const MENSAGEM_VIGENCIA = "O fim da vigência é anterior ao início.";

/** Contrato inteiro — criação e renovação. */
export const contratoRepasseSchema = camposEditaveisSchema
  .extend({
    parceiro: z.string().trim().min(1, "Informe a razão social do parceiro.").max(512),
    cnpj: z
      .string()
      .refine(cnpjValido, MENSAGEM_CNPJ_INVALIDO)
      .refine((v) => !ehCnpjDaOpenDesk(v), "Este é o CNPJ da OpenDesk — informe o CNPJ do parceiro.")
      .transform(formatarCnpj),
    pdfFileName: textoOpcional(255),
    pdfFileKey: z.string().max(255).nullable().optional(),
  })
  .refine(vigenciaCoerente, { message: MENSAGEM_VIGENCIA, path: ["vigenciaFim"] });

export type ContratoRepasseEntrada = z.input<typeof contratoRepasseSchema>;
export type ContratoRepasseValido = z.output<typeof contratoRepasseSchema>;

/** Primeira mensagem de erro de uma validação — para o toast do formulário. */
export function primeiroErro(erro: z.ZodError): string {
  return erro.issues[0]?.message ?? "Dados inválidos.";
}

/* ────────────────────────────── Exclusão e histórico ────────────────────────────── */

/**
 * Motivo do pedido de exclusão (obrigatório para quem não é admin): é o que o admin lê para decidir
 * sem precisar ir perguntar.
 */
export const motivoSchema = z.string().trim().min(3, "Explique o motivo em poucas palavras.").max(1000);

export const ACOES_LOG = [
  "criacao",
  "edicao",
  "atualizacao",
  "exclusao_solicitada",
  "exclusao_recusada",
  "exclusao",
  "regras",
  "apuracao",
] as const;
export type AcaoLog = (typeof ACOES_LOG)[number];

export const ROTULO_ACAO_LOG: Record<AcaoLog, string> = {
  criacao: "Cadastrado",
  edicao: "Editado",
  atualizacao: "Atualizado com novo PDF",
  exclusao_solicitada: "Exclusão solicitada",
  exclusao_recusada: "Exclusão recusada — contrato restaurado",
  exclusao: "Excluído definitivamente",
  regras: "Regras do contrato",
  apuracao: "Apuração fechada",
};
