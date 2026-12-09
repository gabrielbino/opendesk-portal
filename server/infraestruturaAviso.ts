import { and, desc, eq, inArray } from "drizzle-orm";

import {
  avaliarAviso,
  CATEGORIA_CARD_INFRA,
  payloadDoAviso,
  type ConfigAvisoInfra,
  type EstadoParada,
  type ItemVigiado,
} from "@shared/infraestruturaAviso";
import type { ItemHistorico } from "@shared/infraestruturaHistorico";
import { infraestruturaAviso, infraestruturaAvisoEstado } from "../drizzle/schema";
import { enfileirarWhatsApp } from "./contatosStore";
import { getDb } from "./db";
import { carregarInfraestrutura, type FotoInfra } from "./infraestruturaFontes";

/**
 * Infraestrutura → Monitoramento → **avisos por WhatsApp** (o "cérebro" no servidor).
 *
 * A cada verificação (job a cada 2 min), UMA leitura do Grafana (a mesma foto em cache da tela)
 * serve a todos os avisos ligados; cada um decide pela regra pura `avaliarAviso` o que avisar,
 * grava o estado das paradas e manda UMA mensagem. Ver docs/infraestrutura-handoff.md.
 */

async function db() {
  const conn = await getDb();
  if (!conn) throw new Error("Banco de dados indisponível.");
  return conn;
}

const normalizar = (c: ConfigAvisoInfra): ConfigAvisoInfra => ({
  nome: c.nome.trim(),
  itens: Array.from(new Set(c.itens)),
  limiteMin: Math.trunc(c.limiteMin),
  recorrente: c.recorrente,
  repetirMin: Math.trunc(c.repetirMin),
  avisarRetorno: c.avisarRetorno,
  destinoIds: Array.from(new Set(c.destinoIds)),
});

/** Itens da foto no formato do aviso (monitores + antenas). */
export function itensDaFoto(foto: Pick<FotoInfra, "monitores" | "antenas">): ItemHistorico[] {
  return [
    ...foto.monitores.map((m) => ({
      chave: m.chave,
      nome: m.nome,
      onde: m.host,
      situacao: m.situacao,
      texto: m.texto,
      foraDesde: m.inicioParada?.em ?? null,
      tipo: /link/i.test(m.secao) ? ("link" as const) : ("servico" as const),
      grupo: m.secao || "Serviços",
    })),
    ...foto.antenas.map((a) => ({
      chave: a.chave,
      nome: `Antena ${a.nome}`,
      onde: a.host,
      situacao: a.situacao,
      texto: a.ping == null ? null : a.ping ? "Online" : "Fora do ar",
      foraDesde: a.inicioParada?.em ?? null,
      tipo: "antena" as const,
      grupo: "Antenas Wi-Fi",
    })),
  ];
}

/** Lista com quantos itens cada aviso tem fora AGORA (já avisados) — o selo da lista. */
export async function listarAvisos() {
  const conn = await db();
  const avisos = await conn
    .select()
    .from(infraestruturaAviso)
    .orderBy(desc(infraestruturaAviso.ativo), infraestruturaAviso.nome);
  const estados = await conn.select().from(infraestruturaAvisoEstado);
  return avisos.map((a) => ({
    ...a,
    foraAgora: estados.filter((e) => e.avisoId === a.id && e.avisadoEm != null).length,
  }));
}

export async function salvarAviso(input: ConfigAvisoInfra & { id?: number }, userId: number) {
  const conn = await db();
  const c = normalizar(input);
  if (input.id) {
    await conn.update(infraestruturaAviso).set(c).where(eq(infraestruturaAviso.id, input.id));
    return { id: input.id };
  }
  const [r] = await conn
    .insert(infraestruturaAviso)
    .values({ ...c, ativo: true, criadoPorId: userId });
  return { id: Number((r as { insertId: number }).insertId) };
}

/** Ligar/desligar. Desligar limpa as paradas em curso: ao religar, o que estiver fora avisa de novo. */
export async function definirAtivo(id: number, ativo: boolean) {
  const conn = await db();
  await conn.update(infraestruturaAviso).set({ ativo }).where(eq(infraestruturaAviso.id, id));
  if (!ativo) {
    await conn.delete(infraestruturaAvisoEstado).where(eq(infraestruturaAvisoEstado.avisoId, id));
  }
}

/** Apaga o aviso e, pela FK em cascata, as paradas dele. */
export async function excluirAviso(id: number) {
  const conn = await db();
  await conn.delete(infraestruturaAviso).where(eq(infraestruturaAviso.id, id));
}

export interface ResultadoVerificacao {
  avisosLigados: number;
  mensagens: number;
  itensAvisados: number;
  retornos: number;
}

/** Uma rodada: lê o Grafana uma vez e dispara o que cada aviso ligado tiver a dizer. */
export async function verificarAvisos(agora = Date.now()): Promise<ResultadoVerificacao> {
  const conn = await db();
  const avisos = await conn
    .select()
    .from(infraestruturaAviso)
    .where(eq(infraestruturaAviso.ativo, true));
  const resultado: ResultadoVerificacao = {
    avisosLigados: avisos.length,
    mensagens: 0,
    itensAvisados: 0,
    retornos: 0,
  };
  if (avisos.length === 0) return resultado;

  const itens = itensDaFoto(await carregarInfraestrutura());
  const registros = await conn
    .select()
    .from(infraestruturaAvisoEstado)
    .where(
      inArray(
        infraestruturaAvisoEstado.avisoId,
        avisos.map((a) => a.id),
      ),
    );

  for (const aviso of avisos) {
    const estados: EstadoParada[] = registros
      .filter((r) => r.avisoId === aviso.id)
      .map((r) => ({
        chave: r.chave,
        desdeEm: r.desdeEm,
        avisadoEm: r.avisadoEm,
        ultimoEnvioEm: r.ultimoEnvioEm,
      }));
    const a = avaliarAviso(aviso, itens, estados, agora);

    /* Grava ANTES de enfileirar: se a fila falhar, o pior caso é um aviso a menos, nunca uma rajada
       repetida a cada verificação. */
    for (const e of a.gravar) {
      await conn
        .insert(infraestruturaAvisoEstado)
        .values({ avisoId: aviso.id, ...e })
        .onDuplicateKeyUpdate({ set: { avisadoEm: e.avisadoEm, ultimoEnvioEm: e.ultimoEnvioEm } });
    }
    if (a.remover.length > 0) {
      await conn
        .delete(infraestruturaAvisoEstado)
        .where(
          and(
            eq(infraestruturaAvisoEstado.avisoId, aviso.id),
            inArray(infraestruturaAvisoEstado.chave, a.remover),
          ),
        );
    }

    /* Imagem dos cards (o gateway desenha o PNG a partir do JSON), como nos Layouts Integração. */
    const payload = payloadDoAviso(aviso.nome, a.avisar, a.voltaram, agora);
    if (!payload) continue;
    await enfileirarWhatsApp(aviso.destinoIds, JSON.stringify(payload), CATEGORIA_CARD_INFRA);
    resultado.mensagens++;
    resultado.itensAvisados += a.avisar.length;
    resultado.retornos += a.voltaram.length;
  }
  return resultado;
}

/**
 * Teste do editor: manda a IMAGEM de exemplo (um item fora e um que voltou), para conferir o canal e
 * o desenho de uma vez — sem Python/Pillow no gateway, o teste já acusa.
 */
export async function testarWhatsApp(nome: string, destinoIds: number[]) {
  const agora = Date.now();
  const exemplo = (situacao: "falha" | "ok"): ItemVigiado => ({
    chave: "teste",
    nome: situacao === "falha" ? "Serviço de exemplo" : "Link de exemplo",
    onde: "TESTE",
    situacao,
    texto: situacao === "falha" ? "Parado" : "UP",
    tipo: situacao === "falha" ? "servico" : "link",
  });
  const payload = payloadDoAviso(
    nome.trim() || "sem nome",
    [{ item: exemplo("falha"), foraMs: 12 * 60_000, desdeEm: agora - 12 * 60_000, repeticao: false }],
    [exemplo("ok")],
    agora,
  )!;
  const teste = { ...payload, caption: `🔔 [TESTE] ${payload.caption}` };
  return { enviados: await enfileirarWhatsApp(destinoIds, JSON.stringify(teste), CATEGORIA_CARD_INFRA) };
}
