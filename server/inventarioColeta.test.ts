/**
 * Regras da coleta do pendrive (`shared/inventarioColeta.ts`).
 *
 * O que os testes protegem: quem tem autoridade sobre cada campo quando uma coleta atualiza um
 * computador já cadastrado. É a parte da funcionalidade em que errar destrói dado sem avisar —
 * sobrescrever o nome curado, apagar a série porque a coleta veio pobre, ou aplicar o arquivo de
 * outra máquina.
 */
import { describe, expect, it } from "vitest";

import { FICHA_VAZIA, type EquipmentFicha, type EquipmentGeral } from "@shared/inventarioMapa";
import {
  coletaCombina,
  fichaDaColeta,
  mesclarColeta,
  normalizarColetadoEm,
  normalizarMemoria,
  type Coleta,
} from "@shared/inventarioColeta";

const geral = (over: Partial<EquipmentGeral> = {}): EquipmentGeral => ({
  nome: "Guiche-02",
  patrimonio: "0090",
  mac: "F0:1F:AF:FE:48:A9",
  sistemaOperacional: "Windows 7 Professional 6.1.76",
  responsavel: "Maria",
  departamento: "Logística",
  status: "Online",
  ...over,
});

const ficha = (over: Partial<EquipmentFicha> = {}): EquipmentFicha => ({
  ...FICHA_VAZIA,
  ...over,
});

const COLETA_CHEIA: Coleta = {
  nome: "DESKTOP-4F2K1",
  patrimonio: "0091",
  serial: "ABC123",
  mac: "AA:BB:CC:DD:EE:FF",
  sistemaOperacional: "Windows 10 Pro 10.0.19045",
  responsavel: "OPENDESK\\joao",
  fabricante: "Dell",
  modelo: "OptiPlex 3060",
  ipv4: "10.0.25.143",
  cpu: "Intel Core i5-8400",
  ramGB: 8,
  disco: "SSD 480 GB",
  coletadoEm: "2026-09-14T13:45:02",
};

describe("normalizações", () => {
  it("memória aceita número e texto, e rejeita lixo", () => {
    expect(normalizarMemoria(8)).toBe(8);
    expect(normalizarMemoria("8")).toBe(8);
    expect(normalizarMemoria("8 GB")).toBe(8);
    expect(normalizarMemoria(7.6)).toBe(8);
    for (const v of [null, undefined, "", 0, "abc"]) expect(normalizarMemoria(v as never)).toBeNull();
  });

  it("data da coleta sem fuso é lida como hora LOCAL da máquina inventariada", () => {
    const ms = normalizarColetadoEm("2026-09-14T13:45:02")!;
    const d = new Date(ms);
    expect(d.getHours()).toBe(13);
    expect(d.getDate()).toBe(14);
  });

  it("data ausente ou inválida vira null, nunca Invalid Date", () => {
    expect(normalizarColetadoEm(undefined)).toBeNull();
    expect(normalizarColetadoEm("ontem")).toBeNull();
  });

  it("a ficha sai da coleta com os nomes do domínio", () => {
    const f = fichaDaColeta(COLETA_CHEIA);
    expect(f.processador).toBe("Intel Core i5-8400"); // `cpu` no coletor
    expect(f.memoriaGB).toBe(8); // `ramGB` no coletor
    expect(f.disco).toBe("SSD 480 GB");
  });
});

describe("a coleta é desta máquina?", () => {
  it("a série basta, mesmo com nome e MAC diferentes", () => {
    const alvo = { geral: geral({ nome: "Guiche-02", mac: "" }), ficha: ficha({ serial: "abc123" }) };
    expect(coletaCombina(alvo, { serial: "ABC-123", nome: "OUTRO" })).toBe(true);
  });

  it("o MAC basta, comparado sem separador", () => {
    const alvo = { geral: geral({ mac: "F0:1F:AF:FE:48:A9" }), ficha: ficha() };
    expect(coletaCombina(alvo, { mac: "f01faffe48a9" })).toBe(true);
  });

  it("o nome basta", () => {
    expect(coletaCombina({ geral: geral(), ficha: ficha() }, { nome: "guiche-02" })).toBe(true);
  });

  it("nada em comum não combina — a tela pergunta antes de sobrescrever", () => {
    const alvo = { geral: geral({ nome: "Guiche-02", mac: "F0:1F:AF:FE:48:A9" }), ficha: ficha() };
    expect(coletaCombina(alvo, COLETA_CHEIA)).toBe(false);
  });

  it("campo vazio dos dois lados NÃO conta como igual", () => {
    /* Sem isto, qualquer coleta sem série "combinaria" com todo equipamento sem série — a guarda
       viraria decoração exatamente no caso em que ela precisa morder. */
    const alvo = { geral: geral({ nome: "", mac: "" }), ficha: ficha({ serial: "" }) };
    expect(coletaCombina(alvo, { serial: "", mac: "", nome: "" })).toBe(false);
  });
});

describe("mesclar a coleta no cadastro", () => {
  const atual = {
    geral: geral(),
    ficha: ficha({ serial: "ANTIGO", disco: "HD 500 GB", memoriaGB: 4 }),
  };

  it("a máquina manda no hardware", () => {
    const r = mesclarColeta(atual, COLETA_CHEIA);
    expect(r.ficha.processador).toBe("Intel Core i5-8400");
    expect(r.ficha.memoriaGB).toBe(8); // era 4
    expect(r.ficha.disco).toBe("SSD 480 GB"); // era HD 500
    expect(r.ficha.serial).toBe("ABC123"); // a série de fábrica é dela
  });

  it("a máquina manda no MAC e no sistema operacional", () => {
    const r = mesclarColeta(atual, COLETA_CHEIA);
    expect(r.geral.mac).toBe("AA:BB:CC:DD:EE:FF");
    expect(r.geral.sistemaOperacional).toBe("Windows 10 Pro 10.0.19045");
  });

  it("NUNCA sobrescreve o nome — é curadoria, não fato da máquina", () => {
    /* O hostname é "DESKTOP-4F2K1"; quem cadastrou chamou de "Guiche-02" porque é isso que
       identifica o posto. Perder esse nome numa atualização de rotina seria o pior estrago. */
    const r = mesclarColeta(atual, COLETA_CHEIA);
    expect(r.geral.nome).toBe("Guiche-02");
  });

  it("não mexe em departamento, setor nem status", () => {
    const r = mesclarColeta(atual, COLETA_CHEIA);
    expect(r.geral.departamento).toBe("Logística");
    expect(r.geral.status).toBe("Online");
  });

  it("patrimônio e responsável: preenche a lacuna, não substitui o preenchido", () => {
    const r = mesclarColeta(atual, COLETA_CHEIA);
    expect(r.geral.patrimonio).toBe("0090"); // mantém o cadastrado
    expect(r.geral.responsavel).toBe("Maria");

    const vazio = { geral: geral({ patrimonio: "", responsavel: "" }), ficha: ficha() };
    const r2 = mesclarColeta(vazio, COLETA_CHEIA);
    expect(r2.geral.patrimonio).toBe("0091"); // completa o que faltava
    expect(r2.geral.responsavel).toBe("OPENDESK\\joao");
  });

  it("campo VAZIO na coleta não apaga o que já existe", () => {
    /* Coletor antigo não traz disco; máquina sem etiqueta não traz série. Uma coleta mais pobre
       não pode destruir o que já estava certo. */
    const pobre: Coleta = { nome: "Guiche-02", cpu: "Intel Core i3" };
    const r = mesclarColeta(atual, pobre);
    expect(r.ficha.serial).toBe("ANTIGO");
    expect(r.ficha.disco).toBe("HD 500 GB");
    expect(r.ficha.memoriaGB).toBe(4);
    expect(r.geral.mac).toBe("F0:1F:AF:FE:48:A9");
    expect(r.ficha.processador).toBe("Intel Core i3"); // o que veio, vale
  });

  it("não muta o objeto recebido", () => {
    const antes = JSON.stringify(atual);
    mesclarColeta(atual, COLETA_CHEIA);
    expect(JSON.stringify(atual)).toBe(antes);
  });
});
