/**
 * Tipos e helpers da TELA de Repasses — o que as peças de `components/repasses/*` compartilham.
 * Regras de domínio moram em `shared/repasses.ts` (situação, CNPJ, schemas) e a leitura do PDF em
 * `shared/repassesExtracao.ts`; aqui fica só o formato da tela e a conversão de ida e volta.
 */
import type { inferRouterOutputs } from "@trpc/server";
import type { z } from "zod";
import { toast } from "sonner";

import { contar } from "@/lib/plural";
import {
  camposEditaveisSchema,
  MENSAGEM_VIGENCIA,
  primeiroErro,
  vigenciaCoerente,
  type Estado,
  type Grupo,
  type Situacao,
} from "@shared/repasses";
import type { ExtracaoContrato } from "@shared/repassesExtracao";
import type { AppRouter } from "../../../../server/routers";

type RouterOutputs = inferRouterOutputs<AppRouter>;
export type ContratoDTO = RouterOutputs["repasses"]["list"][number];
export type LogContrato = RouterOutputs["repasses"]["getLogs"][number];

export interface TaxaRepasse {
  categoria: string;
  percentual: number;
}

/** Contrato na tela — salvo (`id` numérico) ou rascunho de cadastro (`id` nulo). */
export interface Contrato {
  id: number | null;
  estado: Estado;
  grupo: Grupo;
  parceiro: string;
  cnpj: string;
  gatilhoMensal: number;
  vigenciaInicio: string;
  vigenciaFim: string;
  taxasRepasse: TaxaRepasse[];
  filiais: string[];
  apelidoInterno?: string | null;
  observacoes?: string | null;
  pdfFileName?: string | null;
  /** Só no rascunho: a chave que o upload devolveu, para gravar junto do contrato. */
  pdfFileKey?: string | null;
  /** Contrato salvo com PDF guardado — abre por `/api/repasses/:id/pdf`. */
  temPdf?: boolean;
  /** Derivadas da vigência pelo servidor (nunca gravadas). */
  situacao?: Situacao;
  diasParaVencer?: number;
  exclusaoPendente?: ContratoDTO["exclusaoPendente"];
  /** Só no rascunho: o que a leitura local do PDF encontrou (e de onde), para a pessoa conferir. */
  leitura?: ExtracaoContrato | null;
  createdByName?: string | null;
  updatedByName?: string | null;
  createdAt?: number | null;
  updatedAt?: number | null;
}

export interface Escopo {
  estado: Estado;
  grupo: Grupo;
}

export const ROTULO_ESTADO: Record<Estado, string> = {
  SC: "Santa Catarina",
  RS: "Rio Grande do Sul",
};

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatarBRL = (valor: number) => moeda.format(valor);

export const formatarPercentual = (valor: number) =>
  `${valor.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

/** "Expira em 12 dias" · "Vence hoje" · "Vencido há 3 dias". */
export function textoDoPrazo(dias: number): string {
  if (dias > 0) return `Expira em ${contar(dias, "dia", "dias")}`;
  if (dias === 0) return "Vence hoje";
  return `Vencido há ${contar(-dias, "dia", "dias")}`;
}

/** Endereço do PDF do contrato (a rota confere a permissão do módulo; mesma origem leva o cookie). */
export const urlDoPdf = (id: number, baixar = false) =>
  `/api/repasses/${id}/pdf${baixar ? "?download=1" : ""}`;

export function dbToUi(d: ContratoDTO): Contrato {
  return {
    id: d.id,
    estado: d.estado,
    grupo: d.grupo,
    parceiro: d.parceiro,
    cnpj: d.cnpj,
    gatilhoMensal: d.gatilhoMensal,
    vigenciaInicio: d.vigenciaInicio,
    vigenciaFim: d.vigenciaFim,
    taxasRepasse: d.taxas,
    filiais: d.filiais,
    apelidoInterno: d.apelidoInterno,
    observacoes: d.observacoes,
    pdfFileName: d.pdfFileName,
    temPdf: d.temPdf,
    situacao: d.situacao,
    diasParaVencer: d.diasParaVencer,
    exclusaoPendente: d.exclusaoPendente,
    createdByName: d.createdByName,
    updatedByName: d.updatedByName,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

export function rascunhoVazio(escopo: Escopo): Contrato {
  return {
    id: null,
    estado: escopo.estado,
    grupo: escopo.grupo,
    parceiro: "",
    cnpj: "",
    gatilhoMensal: 0,
    vigenciaInicio: "",
    vigenciaFim: "",
    taxasRepasse: [],
    filiais: [],
  };
}

/* ────────────────────────────── PDF ────────────────────────────── */

export interface PdfEnviado {
  pdfFileKey: string;
  pdfFileName: string;
  /** Leitura LOCAL do texto do PDF, feita no servidor junto do upload. */
  sugestao: ExtracaoContrato;
}

export const TAMANHO_MAX_PDF = 10 * 1024 * 1024;

/**
 * Envia o PDF do contrato para `POST /api/repasses/pdf` e devolve a chave que o servidor montou e a
 * leitura do texto. O servidor confere sessão, permissão e se o conteúdo é mesmo PDF; aqui só se
 * barra o óbvio antes de gastar o upload.
 */
export async function enviarPdfDoContrato(file: File): Promise<PdfEnviado> {
  if (!file.name.toLowerCase().endsWith(".pdf")) throw new Error("Apenas arquivos PDF são aceitos.");
  if (file.size > TAMANHO_MAX_PDF) throw new Error("Arquivo muito grande. Máximo 10 MB.");
  const formData = new FormData();
  formData.append("file", file);
  const resp = await fetch("/api/repasses/pdf", { method: "POST", body: formData });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.error || "Falha no envio do arquivo.");
  return data;
}

/**
 * Aplica ao contrato o que a leitura do PDF encontrou. Só os campos ENCONTRADOS mudam — na
 * renovação, o que o PDF novo não traz continua com o valor atual do contrato.
 */
export function aplicarLeitura(base: Contrato, pdf: PdfEnviado): Contrato {
  const x = pdf.sugestao;
  return {
    ...base,
    parceiro: x.parceiro?.valor ?? base.parceiro,
    cnpj: x.cnpj?.valor ?? base.cnpj,
    estado: x.estado?.valor ?? base.estado,
    grupo: x.grupo?.valor ?? base.grupo,
    vigenciaInicio: x.vigenciaInicio?.valor ?? base.vigenciaInicio,
    vigenciaFim: x.vigenciaFim?.valor ?? base.vigenciaFim,
    gatilhoMensal: x.gatilhoMensal?.valor ?? base.gatilhoMensal,
    taxasRepasse: x.taxas?.valor ?? base.taxasRepasse,
    filiais: x.filiais?.valor ?? base.filiais,
    observacoes: x.observacoes?.valor ?? base.observacoes,
    pdfFileKey: pdf.pdfFileKey,
    pdfFileName: pdf.pdfFileName,
    leitura: x,
  };
}

/* ────────────────────────────── ida para o servidor ────────────────────────────── */

/** Campos editáveis no formato do schema (linhas em branco do formulário saem aqui). */
export function camposDoFormulario(c: Contrato) {
  return {
    apelidoInterno: c.apelidoInterno ?? null,
    estado: c.estado,
    grupo: c.grupo,
    gatilhoMensal: c.gatilhoMensal,
    vigenciaInicio: c.vigenciaInicio,
    vigenciaFim: c.vigenciaFim,
    observacoes: c.observacoes ?? null,
    taxas: c.taxasRepasse.filter((t) => t.categoria.trim().length > 0),
    filiais: c.filiais.filter((f) => f.trim().length > 0),
  };
}

export function contratoDoFormulario(c: Contrato) {
  return {
    ...camposDoFormulario(c),
    parceiro: c.parceiro,
    cnpj: c.cnpj,
    pdfFileName: c.pdfFileName ?? null,
    pdfFileKey: c.pdfFileKey ?? null,
  };
}

export const camposEditaveisValidos = camposEditaveisSchema.refine(vigenciaCoerente, {
  message: MENSAGEM_VIGENCIA,
  path: ["vigenciaFim"],
});

/**
 * Confere com o MESMO schema do servidor antes de enviar: o erro aparece na hora, com a mensagem
 * certa ("CNPJ inválido — confira os dígitos"), em vez de um BAD_REQUEST genérico na volta.
 */
export function validar(schema: z.ZodType, dados: unknown): boolean {
  const r = schema.safeParse(dados);
  if (!r.success) toast.error(primeiroErro(r.error));
  return r.success;
}
