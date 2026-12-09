import { describe, expect, it } from "vitest";

import {
  AGENDA_ALERTA_PADRAO,
  casaBusca,
  chaveDaHora,
  COLUNAS_FISCAL,
  decidirDisparo,
  ehHoraDeChecar,
  MAX_PRODUTOS_NA_MENSAGEM,
  mensagemDeTesteSemPendencias,
  mensagemDoAlerta,
  textoDaColuna,
  type ProdutoFiscal,
} from "@shared/cadastroFiscal";

/* Instantes em UTC escritos à mão: São Paulo é UTC−3 (sem horário de verão desde 2019). Assim a
   suíte dá o mesmo resultado em qualquer fuso de máquina — a VM roda em UTC, o dev em BRT. */
const quinta = (horaSP: number, min = 0) =>
  new Date(Date.UTC(2026, 9, 15, horaSP + 3, min)); // 15/10/2026 = quinta-feira
const sabado = (horaSP: number) => new Date(Date.UTC(2026, 9, 17, horaSP + 3, 0));

function produto(codigo: number, extra: Partial<ProdutoFiscal> = {}): ProdutoFiscal {
  return {
    codigo,
    ean: `789${codigo}`,
    produto: `PRODUTO ${codigo}`,
    fabricante: "EMS",
    ncm: "30049099",
    cest: null,
    origem: "Nacional",
    ct: "45",
    descricaoCt: "FCIA POP - MEDICAMENTO",
    prcRefFcia: 0,
    ...extra,
  };
}

describe("ehHoraDeChecar — agenda do alerta (fim INCLUSIVO)", () => {
  it("checa das 08h às 18h em dia útil, as duas pontas incluídas", () => {
    const horas = Array.from({ length: 24 }, (_, h) => h).filter((h) => ehHoraDeChecar(AGENDA_ALERTA_PADRAO, quinta(h)));
    expect(horas).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
  });

  it("🔒 a checagem das 18h EXISTE (a regra da agenda contínua, de fim exclusivo, a perderia)", () => {
    expect(ehHoraDeChecar(AGENDA_ALERTA_PADRAO, quinta(18))).toBe(true);
    expect(ehHoraDeChecar(AGENDA_ALERTA_PADRAO, quinta(18, 59))).toBe(true);
    expect(ehHoraDeChecar(AGENDA_ALERTA_PADRAO, quinta(19))).toBe(false);
  });

  it("fim de semana não checa", () => {
    expect(ehHoraDeChecar(AGENDA_ALERTA_PADRAO, sabado(10))).toBe(false);
  });

  it("decide pelo relógio de SÃO PAULO: 08h em SP é 11h UTC", () => {
    expect(ehHoraDeChecar(AGENDA_ALERTA_PADRAO, new Date("2026-10-15T11:00:00Z"))).toBe(true);
    expect(ehHoraDeChecar(AGENDA_ALERTA_PADRAO, new Date("2026-10-15T08:00:00Z"))).toBe(false); // 05h em SP
  });

  it("fim 24 (o AgendaConfig oferece) vale como 23h, sem estourar", () => {
    const agenda = { diasSemana: [4], horaInicio: 0, horaFim: 24 };
    expect(ehHoraDeChecar(agenda, quinta(23))).toBe(true);
    expect(ehHoraDeChecar(agenda, quinta(0))).toBe(true);
  });

  it("sem dia marcado nunca checa", () => {
    expect(ehHoraDeChecar({ diasSemana: [], horaInicio: 0, horaFim: 23 }, quinta(10))).toBe(false);
  });
});

describe("chaveDaHora — não enviar duas vezes na mesma hora", () => {
  it("mesma hora em SP = mesma chave; hora seguinte = outra", () => {
    expect(chaveDaHora(quinta(8, 0))).toBe("2026-10-15T08");
    expect(chaveDaHora(quinta(8, 59))).toBe("2026-10-15T08");
    expect(chaveDaHora(quinta(9, 0))).toBe("2026-10-15T09");
  });
});

/**
 * Simulação do disparo como ele roda na VM: cron `0 * * * *` em **UTC**, a semana inteira, sobre a
 * MESMA `decidirDisparo` do handler. `pendentes(t)` diz se a 1040 traria produto naquele instante.
 * Devolve os instantes em que uma mensagem SAIRIA, em hora de SP ("seg 08").
 */
function simularSemana(
  pendentes: (t: Date) => boolean,
  opcoes: { cronRepetido?: boolean } = {},
): string[] {
  const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const estado = { ...AGENDA_ALERTA_PADRAO, ativo: true, destinoIds: [1], ultimaHoraEnviada: null as string | null };
  const enviados: string[] = [];
  const inicio = Date.UTC(2026, 9, 12, 0, 0); // seg 12/10/2026 00:00 UTC
  for (let h = 0; h < 24 * 7; h++) {
    const disparos = opcoes.cronRepetido ? [0, 5] : [0]; // minutos da hora em que o cron chama
    for (const min of disparos) {
      const agora = new Date(inicio + h * 3_600_000 + min * 60_000);
      const d = decidirDisparo(estado, agora);
      if (!d.consultar || !pendentes(agora)) continue; // lista vazia = nada a fazer
      estado.ultimaHoraEnviada = d.hora; // o handler grava a hora após enviar
      const sp = new Date(agora.getTime() - 3 * 3_600_000);
      enviados.push(`${DIAS[sp.getUTCDay()]} ${String(sp.getUTCHours()).padStart(2, "0")}`);
    }
  }
  return enviados;
}

describe("disparo de hora em hora — simulação da semana (cron em UTC, regra em SP)", () => {
  it("🔒 produto nunca corrigido: 11 mensagens por dia útil, das 08h às 18h, nenhuma depois", () => {
    const enviados = simularSemana(() => true);
    const horasSeg = enviados.filter((e) => e.startsWith("seg")).map((e) => e.slice(4));
    expect(horasSeg).toEqual(["08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18"]);
    for (const dia of ["seg", "ter", "qua", "qui", "sex"]) {
      expect(enviados.filter((e) => e.startsWith(dia))).toHaveLength(11);
    }
    expect(enviados).toHaveLength(55);
    // Nada fora da janela: nem 07h, nem 19h, nem madrugada, nem fim de semana.
    expect(enviados.some((e) => /^(sáb|dom)/.test(e))).toBe(false);
    expect(enviados.every((e) => Number(e.slice(4)) >= 8 && Number(e.slice(4)) <= 18)).toBe(true);
  });

  it("cron chamado duas vezes na mesma hora não duplica a mensagem", () => {
    expect(simularSemana(() => true, { cronRepetido: true })).toHaveLength(55);
  });

  it("corrigido o cadastro, as mensagens param na hora seguinte", () => {
    const corrigidoEm = Date.UTC(2026, 9, 14, 14 + 3, 30); // qua 14:30 SP
    const enviados = simularSemana((t) => t.getTime() < corrigidoEm);
    expect(enviados.at(-1)).toBe("qua 14");
    expect(enviados).toHaveLength(11 + 11 + 7); // seg + ter + qua 08..14
  });

  it("produto que aparece no meio do dia começa a avisar na hora cheia seguinte", () => {
    const apareceEm = Date.UTC(2026, 9, 13, 10 + 3, 20); // ter 10:20 SP
    const enviados = simularSemana((t) => t.getTime() >= apareceEm);
    expect(enviados[0]).toBe("ter 11");
  });

  it("alerta desligado ou sem contato nunca envia", () => {
    const base = { ...AGENDA_ALERTA_PADRAO, ultimaHoraEnviada: null };
    const dezDaManha = quinta(10);
    expect(decidirDisparo({ ...base, ativo: false, destinoIds: [1] }, dezDaManha)).toEqual({ consultar: false, motivo: "inativo" });
    expect(decidirDisparo({ ...base, ativo: true, destinoIds: [] }, dezDaManha)).toEqual({ consultar: false, motivo: "sem destinos WhatsApp" });
  });
});

describe("mensagemDoAlerta", () => {
  it("🔒 lista vazia não gera mensagem (o negócio quer silêncio quando está tudo certo)", () => {
    expect(mensagemDoAlerta([], "https://portal/x")).toBeNull();
  });

  it("traz a contagem, os produtos e o link", () => {
    const m = mensagemDoAlerta([produto(1), produto(2)], "https://portal.exemplo/relatorios/cadastro-fiscal")!;
    expect(m).toContain("2 produtos");
    expect(m).toContain("• 1 – PRODUTO 1");
    expect(m).toContain("• 2 – PRODUTO 2");
    expect(m).toContain("https://portal.exemplo/relatorios/cadastro-fiscal");
    expect(m).not.toContain("…e mais");
  });

  it("singular com 1 produto", () => {
    expect(mensagemDoAlerta([produto(7)], null)).toContain("1 produto com classe");
  });

  it(`🔒 lista no máximo ${MAX_PRODUTOS_NA_MENSAGEM} e diz quantos sobraram`, () => {
    const lista = Array.from({ length: 23 }, (_, i) => produto(i + 1));
    const m = mensagemDoAlerta(lista, null)!;
    expect(m.split("\n").filter((l) => l.startsWith("• "))).toHaveLength(MAX_PRODUTOS_NA_MENSAGEM);
    expect(m).toContain("23 produtos");
    expect(m).toContain("…e mais 13 produtos.");
  });

  it("sem link válido sai sem a linha do portal", () => {
    expect(mensagemDoAlerta([produto(1)], null)).not.toContain("Veja no portal");
  });

  it("teste vem marcado", () => {
    expect(mensagemDoAlerta([produto(1)], null, true)).toContain("[TESTE]");
  });

  it("🔒 teste com lista vazia ainda gera mensagem (canal OK) — sem ela o canal só seria testável em dia de problema", () => {
    const m = mensagemDeTesteSemPendencias("https://portal.exemplo/relatorios/cadastro-fiscal");
    expect(m).toContain("[TESTE]");
    expect(m).toContain("Canal de alerta OK");
    expect(m).toContain("https://portal.exemplo/relatorios/cadastro-fiscal");
    expect(mensagemDeTesteSemPendencias(null)).not.toContain("Painel:");
  });
});

describe("colunas e busca", () => {
  it("registro sem chave repetida", () => {
    const chaves = COLUNAS_FISCAL.map((c) => c.key);
    expect(new Set(chaves).size).toBe(chaves.length);
  });

  it("preço de referência exibido em pt-BR; nulo vira traço", () => {
    expect(textoDaColuna(produto(1, { prcRefFcia: 0 }), "prcRefFcia")).toBe("0,00");
    expect(textoDaColuna(produto(1, { prcRefFcia: null }), "prcRefFcia")).toBe("—");
  });

  it("busca por código, EAN, nome ou fabricante, sem acento nem caixa", () => {
    const p = produto(123, { produto: "DIPIRONA SÓDICA", fabricante: "Medley" });
    expect(casaBusca(p, "123")).toBe(true);
    expect(casaBusca(p, "789123")).toBe(true);
    expect(casaBusca(p, "sodica")).toBe(true);
    expect(casaBusca(p, "MEDLEY")).toBe(true);
    expect(casaBusca(p, "eurofarma")).toBe(false);
    expect(casaBusca(p, "  ")).toBe(true);
  });
});
