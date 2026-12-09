import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  avaliarAviso,
  descreverAviso,
  CATEGORIA_CARD_INFRA,
  MAX_CARDS_NA_IMAGEM,
  payloadDoAviso,
  problemaNoAviso,
  type ConfigAvisoInfra,
  type EstadoParada,
  type ItemVigiado,
} from "@shared/infraestruturaAviso";

const MIN = 60_000;
const T0 = 1_800_000_000_000;

const aviso: ConfigAvisoInfra = {
  nome: "ERP",
  itens: ["m:SRV|NFE|ERP NFE"],
  limiteMin: 5,
  recorrente: false,
  repetirMin: 30,
  avisarRetorno: true,
  destinoIds: [1],
};

const nfe = (situacao: ItemVigiado["situacao"], texto: string | null = "Parado"): ItemVigiado => ({
  chave: "m:SRV|NFE|ERP NFE",
  nome: "ERP NFE",
  onde: "SRV",
  situacao,
  texto,
});

describe("avaliarAviso", () => {
  it("parada nova dentro do limite: grava o estado, não avisa", () => {
    const a = avaliarAviso(aviso, [nfe("falha")], [], T0);
    expect(a.avisar).toEqual([]);
    expect(a.gravar).toEqual([
      { chave: nfe("falha").chave, desdeEm: T0, avisadoEm: null, ultimoEnvioEm: null },
    ]);
  });

  it("passou do limite: avisa uma vez e carimba", () => {
    const estado: EstadoParada = {
      chave: nfe("falha").chave,
      desdeEm: T0,
      avisadoEm: null,
      ultimoEnvioEm: null,
    };
    const a = avaliarAviso(aviso, [nfe("falha")], [estado], T0 + 6 * MIN);
    expect(a.avisar).toHaveLength(1);
    expect(a.gravar[0].avisadoEm).toBe(T0 + 6 * MIN);
    // rodada seguinte: já avisado, não recorrente → silêncio, e o estado não é regravado
    const b = avaliarAviso(aviso, [nfe("falha")], [a.gravar[0]], T0 + 20 * MIN);
    expect(b.avisar).toEqual([]);
    expect(b.gravar).toEqual([]);
  });

  it("limite 0 avisa na mesma rodada em que vê a parada", () => {
    const a = avaliarAviso({ ...aviso, limiteMin: 0 }, [nfe("falha")], [], T0);
    expect(a.avisar).toHaveLength(1);
  });

  it("recorrente repete só depois de repetirMin", () => {
    const rec = { ...aviso, recorrente: true };
    const estado: EstadoParada = {
      chave: nfe("falha").chave,
      desdeEm: T0,
      avisadoEm: T0 + 5 * MIN,
      ultimoEnvioEm: T0 + 5 * MIN,
    };
    expect(avaliarAviso(rec, [nfe("falha")], [estado], T0 + 20 * MIN).avisar).toEqual([]);
    const b = avaliarAviso(rec, [nfe("falha")], [estado], T0 + 36 * MIN);
    expect(b.avisar).toEqual([expect.objectContaining({ repeticao: true })]);
  });

  it("sem leitura do Zabbix também é fora (o servidor inteiro caiu)", () => {
    const a = avaliarAviso({ ...aviso, limiteMin: 0 }, [nfe("sem_dados", null)], [], T0);
    expect(a.avisar).toHaveLength(1);
  });

  it("'Verificar' (atenção) não é parada", () => {
    expect(
      avaliarAviso({ ...aviso, limiteMin: 0 }, [nfe("atencao", "Verificar")], [], T0).avisar,
    ).toEqual([]);
  });

  it("voltou: apaga o estado e avisa a volta só se a parada tinha sido avisada", () => {
    const avisado: EstadoParada = {
      chave: nfe("ok").chave,
      desdeEm: T0,
      avisadoEm: T0,
      ultimoEnvioEm: T0,
    };
    const a = avaliarAviso(aviso, [nfe("ok", "OK")], [avisado], T0 + MIN);
    expect(a.remover).toEqual([avisado.chave]);
    expect(a.voltaram).toHaveLength(1);
    const naoAvisado = { ...avisado, avisadoEm: null, ultimoEnvioEm: null };
    expect(avaliarAviso(aviso, [nfe("ok", "OK")], [naoAvisado], T0 + MIN).voltaram).toEqual([]);
    expect(
      avaliarAviso({ ...aviso, avisarRetorno: false }, [nfe("ok", "OK")], [avisado], T0 + MIN)
        .voltaram,
    ).toEqual([]);
  });

  it("item que não veio na foto fica como está — leitura falha não reinicia a parada", () => {
    const estado: EstadoParada = {
      chave: nfe("falha").chave,
      desdeEm: T0,
      avisadoEm: T0,
      ultimoEnvioEm: T0,
    };
    const a = avaliarAviso(aviso, [], [estado], T0 + MIN);
    expect(a).toEqual({ gravar: [], remover: [], avisar: [], voltaram: [] });
  });

  it("item que deixou de ser vigiado sai do estado em silêncio", () => {
    const estado: EstadoParada = {
      chave: "a:ANTENA",
      desdeEm: T0,
      avisadoEm: T0,
      ultimoEnvioEm: T0,
    };
    const a = avaliarAviso(aviso, [], [estado], T0);
    expect(a.remover).toEqual(["a:ANTENA"]);
    expect(a.voltaram).toEqual([]);
  });
});

describe("início da parada vindo do Zabbix", () => {
  it("parada nova nasce com o horário do Zabbix, não com a hora em que o portal viu", () => {
    const desde = T0 - 3 * 60 * MIN;
    const a = avaliarAviso(aviso, [{ ...nfe("falha"), foraDesde: desde }], [], T0);
    expect(a.gravar[0].desdeEm).toBe(desde);
    expect(a.avisar).toEqual([expect.objectContaining({ foraMs: 3 * 60 * MIN, desdeEm: desde })]);
  });

  it("horário no futuro (relógio torto) nunca vira desdeEm depois de agora", () => {
    const a = avaliarAviso(aviso, [{ ...nfe("falha"), foraDesde: T0 + MIN }], [], T0);
    expect(a.gravar[0].desdeEm).toBe(T0);
  });
});

describe("mensagem e validação", () => {
  it("imagem do alerta: um card por item, texto já formatado; nada a dizer = null", () => {
    const p = payloadDoAviso(
      "ERP",
      [{ item: { ...nfe("falha"), tipo: "servico" }, foraMs: 12 * MIN, desdeEm: T0, repeticao: false }],
      [nfe("ok", "OK")],
      T0 + 12 * MIN,
    )!;
    expect(p.titulo).toBe("1 item fora · 1 item voltou");
    expect(p.destaque).toEqual({ tom: "fora", qtd: "1", rotulo: "item fora do ar", sub: "1 voltou · Aviso: ERP" });
    expect(p.caption).toContain("🔴 1 item fora · 1 item voltou — ERP");
    expect(p.itens[0]).toMatchObject({ nome: "ERP NFE", estado: "fora", selo: "Parado", tipo: "servico" });
    expect(p.itens[0].detalhe).toMatch(/^Fora desde \d\d\/\d\d \d\d:\d\d · há 12 min$/);
    expect(p.itens[1]).toMatchObject({ estado: "voltou", detalhe: "Voltou a funcionar", tipo: "servico" });
    expect(payloadDoAviso("ERP", [], [], T0)).toBeNull();
    // Só retornos: o topo fica verde e conta quem voltou.
    expect(payloadDoAviso("ERP", [], [nfe("ok", "OK")], T0)!.destaque).toEqual({
      tom: "voltou", qtd: "1", rotulo: "item voltou a funcionar", sub: "Aviso: ERP",
    });
  });

  it("sem leitura vira selo próprio; passa do teto da imagem = 'e mais N'", () => {
    const muitos = Array.from({ length: MAX_CARDS_NA_IMAGEM + 3 }, (_, i) => ({
      item: { ...nfe("sem_dados", null), nome: `item ${i}` },
      foraMs: MIN,
      desdeEm: T0,
      repeticao: false,
    }));
    const p = payloadDoAviso("ERP", muitos, [], T0 + MIN)!;
    expect(p.itens).toHaveLength(MAX_CARDS_NA_IMAGEM);
    expect(p.restantes).toBe(3);
    expect(p.itens[0].selo).toBe("Sem leitura");
  });

  it("categoria cabe na coluna da fila (VARCHAR 16) e bate com o registro do gateway", () => {
    expect(CATEGORIA_CARD_INFRA.length).toBeLessThanOrEqual(16);
    const gateway = readFileSync("connector/monitor-wa-gateway/index.mjs", "utf8");
    expect(gateway).toContain(
      `${CATEGORIA_CARD_INFRA}: { script: join(__dirname, "gerar_imagem_card_infra.py")`,
    );
  });

  it("valida o essencial", () => {
    expect(problemaNoAviso(aviso)).toBeNull();
    expect(problemaNoAviso({ ...aviso, itens: [] })).toMatch(/item/);
    expect(problemaNoAviso({ ...aviso, destinoIds: [] })).toMatch(/contato/);
    expect(problemaNoAviso({ ...aviso, recorrente: true, repetirMin: 1 })).toMatch(/repetição/);
    expect(descreverAviso(aviso)).toBe(
      "fora há mais de 5 min · uma vez por parada · avisa a volta",
    );
  });
});
