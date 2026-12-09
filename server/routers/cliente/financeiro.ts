/**
 * Painéis BOLETOS e NOTAS FISCAIS do Portal do Cliente — tudo sobre o `lojaProcedure`: o CNPJ do
 * input já foi conferido como loja ATIVA da conta antes de chegar aqui, e as consultas 1053/1054/1055
 * repetem o filtro pelo CNPJ (segunda camada).
 *
 * As decisões de exibição (situação, linha digitável, se XML/DANFE podem ser baixados) saem daqui
 * prontas, das regras puras de `shared/portalClienteFinanceiro.ts` — a tela só desenha.
 */

import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { diasEntre, ehDiaIso, hojeSP, somarDias } from "@shared/datas";
import {
  JANELA_NOTAS_DIAS,
  ROTULO_SITUACAO_NOTA,
  bancoDoBoleto,
  conferirXmlDaNota,
  ehAPagar,
  linhaDigitavel,
  nomeArquivoXml,
  podeBaixarDocumentos,
  podePagarPeloBoleto,
  situacaoDaNota,
  situacaoDoTitulo,
  statusPermiteDocumentos,
} from "@shared/portalClienteFinanceiro";
import { bancoTemPdf, montarBoleto, podeGerarBoletoPdf } from "@shared/portalClienteBoleto";
import { montarDanfe, nomeArquivoDanfe, type DanfePronta } from "@shared/portalClienteDanfe";
import { lojaProcedure, routerCliente } from "../../_core/trpcCliente";
import {
  fetchPortalClienteBoleto,
  fetchPortalClienteNotas,
  fetchPortalClienteTitulos,
  fetchPortalClienteXml,
} from "../../erpQueries";
import { exigirApi } from "../../portalClienteAcesso";
import { gerarBoletoPdf } from "../../portalClienteBoletoPdf";
import { gerarDanfePdf } from "../../portalClienteDanfePdf";

const diaIso = z.string().refine(ehDiaIso, "Data inválida.");
const chaveDeAcesso = z.string().regex(/^\d{44}$/, "Chave de acesso inválida.");

/**
 * O XML da nota, se ela pode sair para o cliente (do CNPJ, com XML, EMITIDA e o arquivo conferido por
 * `conferirXmlDaNota`). Tudo o que não pode responde a mesma mensagem: respostas diferentes viram
 * detector de quais chaves existem. O motivo de um XML recusado vai só para o log.
 */
async function xmlEntregavel(cnpj: string, chave: string, documento: "XML" | "DANFE"): Promise<string> {
  exigirApi();
  const naoDisponivel = () =>
    new TRPCError({ code: "NOT_FOUND", message: `${documento} não disponível para esta nota.` });
  const nota = await fetchPortalClienteXml({ cnpj, chave });
  if (!nota || !statusPermiteDocumentos(nota.status)) throw naoDisponivel();
  const conferencia = conferirXmlDaNota(nota.xml, chave);
  if (!conferencia.ok) {
    console.warn(
      `[Portal do Cliente] XML da chave ${chave} recusado (${conferencia.motivo}, ${nota.xml.length} caracteres).`,
    );
    throw naoDisponivel();
  }
  return nota.xml;
}

export const financeiroRouter = routerCliente({
  /** Títulos A PAGAR da loja (vencidos inclusos), já com situação e linha digitável. */
  titulos: lojaProcedure.query(async ({ ctx }) => {
    exigirApi();
    const hoje = hojeSP();
    const titulos = await fetchPortalClienteTitulos(ctx.loja.cnpj);
    return titulos.flatMap((t) => {
      const situacao = situacaoDoTitulo(t, hoje);
      if (!ehAPagar(situacao)) return [];
      const pagavel = podePagarPeloBoleto(t, hoje);
      return [
        {
          id: t.codDocumento,
          documento: t.parcela ? `${t.numDocumento}-${t.parcela}` : t.numDocumento,
          emissao: t.emissao,
          vencimento: t.vencimento,
          valor: t.valor,
          saldo: t.saldo,
          situacao,
          /* Só para título que pode ser pago pelo boleto — ver `podePagarPeloBoleto`. */
          linhaDigitavel: pagavel ? linhaDigitavel(t.codBarra) : null,
          banco: pagavel ? bancoDoBoleto(t.codBarra) : null,
          /* Pelo banco do código de barras; o `boletoPdf` confere de novo com o agente de cobrança. */
          pdfDisponivel: pagavel && bancoTemPdf(t.codBarra),
          /* A pagar sem código de barras = ainda não registrado no banco. */
          semBoleto: !pagavel,
          nota: t.numeroNota ? { serie: t.serieNota, numero: t.numeroNota } : null,
        },
      ];
    });
  }),

  /** Notas de saída da loja no período (no máximo os últimos `JANELA_NOTAS_DIAS`). */
  notas: lojaProcedure
    .input(z.object({ de: diaIso, ate: diaIso }))
    .query(async ({ ctx, input }) => {
      exigirApi();
      const hoje = hojeSP();
      const limite = somarDias(hoje, -JANELA_NOTAS_DIAS);
      if (input.de > input.ate || input.ate > hoje || input.de < limite || diasEntre(input.de, input.ate) > JANELA_NOTAS_DIAS) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Escolha um período dentro dos últimos ${JANELA_NOTAS_DIAS} dias.`,
        });
      }
      const notas = await fetchPortalClienteNotas({ cnpj: ctx.loja.cnpj, de: input.de, ate: input.ate });
      return notas.flatMap((n) => {
        /* Em aberto e cancelada que nunca foi autorizada não chegam ao cliente — ver `situacaoDaNota`. */
        const situacao = situacaoDaNota(n);
        if (!situacao) return [];
        return [
          {
            chave: n.chave,
            serie: n.serie,
            numero: n.numero,
            emissao: n.emissao,
            valor: n.valor,
            situacao,
            rotuloSituacao: ROTULO_SITUACAO_NOTA[situacao],
            documentosDisponiveis: podeBaixarDocumentos(n),
          },
        ];
      });
    }),

  /**
   * XML autorizado de uma nota. O arquivo vem como texto no JSON (até `TETO_XML_NOTA`) e o navegador
   * monta o download. Nota de outro CNPJ, sem XML, cancelada ou com XML recusado respondem a MESMA coisa.
   */
  xml: lojaProcedure
    .input(z.object({ chave: chaveDeAcesso }))
    .mutation(async ({ ctx, input }) => {
      const xml = await xmlEntregavel(ctx.loja.cnpj, input.chave, "XML");
      return { nome: nomeArquivoXml(input.chave), conteudo: xml };
    }),

  /**
   * DANFE em PDF, montada aqui a partir do XML (o ERP também monta na hora e não guarda). Mesma régua
   * do XML: nota de outro CNPJ, sem XML ou cancelada respondem a MESMA coisa.
   */
  danfePdf: lojaProcedure
    .input(z.object({ chave: chaveDeAcesso }))
    .mutation(async ({ ctx, input }) => {
      const xml = await xmlEntregavel(ctx.loja.cnpj, input.chave, "DANFE");
      let danfe: DanfePronta;
      try {
        danfe = montarDanfe(xml, Date.now());
      } catch (e) {
        console.error(`[Portal do Cliente] DANFE da chave ${input.chave}: ${(e as Error).message}`);
        throw new TRPCError({ code: "NOT_FOUND", message: "DANFE não disponível para esta nota. Use o XML." });
      }
      const pdf = gerarDanfePdf(danfe);
      return { nome: nomeArquivoDanfe(input.chave), base64: pdf.toString("base64") };
    }),

  /**
   * Boleto em PDF, montado aqui a partir do ERP (que não guarda o arquivo). Título de outro CNPJ,
   * pago, de banco sem layout conferido ou com agente de outro banco respondem a MESMA coisa.
   */
  boletoPdf: lojaProcedure
    .input(z.object({ codDocumento: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      exigirApi();
      const dados = await fetchPortalClienteBoleto({ cnpj: ctx.loja.cnpj, codDocumento: input.codDocumento });
      const hoje = hojeSP();
      if (!dados || !podeGerarBoletoPdf(dados, hoje)) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Boleto em PDF não disponível para este título. Use o código para pagar.",
        });
      }
      const pdf = gerarBoletoPdf(montarBoleto(dados, hoje));
      return { nome: `boleto-${dados.numDocumento}${dados.parcela}.pdf`, base64: pdf.toString("base64") };
    }),
});
