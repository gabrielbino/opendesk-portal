import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CAMPOS_PADRAO, camposDoCabecalho, lerExclusao, nomeDoArquivo } from "../connector/monitor-arquivos/ftpLogIis.mjs";
import { chaveDaOrigem, nomeDoUsuario, payloadCardRecebido, problemaNoRecebimento, recebimentoDoLayout } from "@shared/layoutsRecebimento";

/* Linhas REAIS do log do FTP do IIS (SRV-ERP, 28/10/2026), com o IP trocado. */
const CABECALHO =
  "#Fields: date time c-ip cs-username s-ip s-port cs-method cs-uri-stem sc-status sc-win32-status sc-substatus x-session x-fullpath";
const RETR =
  "2026-10-28 11:22:59 10.0.0.1 erpDIST\\catarinense 10.0.45.125 21 RETR 053409553_2810_MS.ZIP 226 0 0 s1 /catarinense/opendesk/pre/053409553_2810_MS.ZIP";
const DELE =
  "2026-10-28 11:22:59 10.0.0.1 erpDIST\\catarinense 10.0.45.125 21 DELE 053409553_2810_MS.ZIP 250 0 0 s1 /catarinense/opendesk/pre/053409553_2810_MS.ZIP";
const DELE_FALHOU =
  "2026-10-28 11:23:10 10.0.0.1 erpDIST\\catarinense 10.0.45.125 21 DELE nao_existe.zip 550 2 0 s1 /catarinense/opendesk/pre/nao_existe.zip";
const CONEXAO = "2026-10-28 00:00:00 10.0.0.1 - 10.0.45.125 21 ControlChannelOpened - - 0 0 s2 -";

describe("leitura do log do FTP do IIS (coletor)", () => {
  it("lê o cabeçalho de campos", () => {
    expect(camposDoCabecalho(CABECALHO)).toEqual(CAMPOS_PADRAO);
    expect(camposDoCabecalho(DELE)).toBeNull();
  });

  /* 🔒 Trava: só a exclusão BEM-SUCEDIDA conta como recebimento — o download sozinho, a tentativa
     que falhou (550) e as linhas de conexão não. */
  it("devolve só DELE com status 250, com usuário, pasta, arquivo e horário em UTC", () => {
    expect(lerExclusao(DELE)).toEqual({
      ocorridoEm: "2026-10-28T11:22:59Z",
      usuario: "erpDIST\\catarinense",
      pasta: "/catarinense/opendesk/pre",
      arquivo: "053409553_2810_MS.ZIP",
    });
    expect([RETR, DELE_FALHOU, CONEXAO, CABECALHO].map((l) => lerExclusao(l))).toEqual([null, null, null, null]);
  });

  it("respeita a ordem de campos do cabeçalho e o '+' do IIS no lugar de espaço", () => {
    const campos = ["date", "time", "cs-method", "sc-status", "cs-username", "x-fullpath"];
    expect(lerExclusao("2026-10-29 12:30:26 DELE 250 erpDIST\\redemasterfarma /redemasterfarma/opendesk+sc/OpenDesk+SC.txt", campos)).toMatchObject({
      pasta: "/redemasterfarma/opendesk sc",
      arquivo: "OpenDesk SC.txt",
    });
  });

  it("nome do arquivo do dia em UTC", () => {
    expect(nomeDoArquivo(Date.UTC(2026, 9, 29, 23, 59))).toBe("u_ex261029.log");
    expect(nomeDoArquivo(Date.UTC(2026, 9, 30, 0, 1))).toBe("u_ex261030.log");
  });
});

describe("recebimento do card", () => {
  const ORIGEM = { usuario: "erpDIST\\catarinense", pasta: "/catarinense/opendesk/pre" };
  /* ALFA-SC: exportou 29/10 03:50 (Brasília) = 06:50 UTC. */
  const EXPORTOU = Date.UTC(2026, 9, 29, 6, 50);
  const ex = (h: number, m: number, o: Partial<typeof ORIGEM> = {}, arquivo = "x.ZIP") => ({
    ...ORIGEM,
    ...o,
    arquivo,
    ocorridoEm: Date.UTC(2026, 9, 29, h, m),
  });

  /** 29/10 15:00 Brasília = 18:00 UTC. */
  const AGORA = Date.UTC(2026, 9, 29, 18, 0);

  it("recebido: primeira exclusão da origem depois da exportação, com a contagem", () => {
    const r = recebimentoDoLayout([ORIGEM], [ex(12, 6), ex(11, 41), ex(11, 41, {}, "y.ZIP")], EXPORTOU, AGORA);
    expect(r).toEqual({ situacao: "recebido", em: Date.UTC(2026, 9, 29, 11, 41), usuario: ORIGEM.usuario, arquivos: 3 });
  });

  /* 🔒 Trava: exclusão ANTERIOR à exportação é o arquivo de ontem — não confirma o de hoje. */
  it("exclusão antes da exportação não conta: aguardando", () => {
    expect(recebimentoDoLayout([ORIGEM], [ex(5, 0)], EXPORTOU, AGORA).situacao).toBe("aguardando");
  });

  /* 🔒 Trava: vale SÓ O DIA de hoje (decisão do negócio). Layout que exportou ontem às 10:17 e foi
     buscado ontem às 11:00 fica "aguardando" hoje — a busca de ontem não deixa o card verde. */
  it("busca de ontem não vale hoje, mesmo depois da última exportação", () => {
    const exportouOntem = Date.UTC(2026, 9, 28, 13, 17); // 28/10 10:17 Brasília
    const buscouOntem = { ...ORIGEM, arquivo: "x.ZIP", ocorridoEm: Date.UTC(2026, 9, 28, 14, 0) }; // 28/10 11:00
    const hojeCedo = Date.UTC(2026, 9, 29, 11, 0); // 29/10 08:00
    expect(recebimentoDoLayout([ORIGEM], [buscouOntem], exportouOntem, hojeCedo).situacao).toBe("aguardando");
    expect(recebimentoDoLayout([ORIGEM], [buscouOntem], exportouOntem, Date.UTC(2026, 9, 28, 20, 0)).situacao).toBe("recebido"); // 28/10 17:00
    /* A meia-noite é a de Brasília, não a de UTC: busca às 22:30 de 28/10 (01:30 UTC de 29/10) é de ONTEM. */
    const buscouTarde = { ...buscouOntem, ocorridoEm: Date.UTC(2026, 9, 29, 1, 30) };
    expect(recebimentoDoLayout([ORIGEM], [buscouTarde], exportouOntem, hojeCedo).situacao).toBe("aguardando");
  });

  /* 🔒 Trava: outro usuário ou outra pasta não confirmam — o mesmo cliente apaga centenas de arquivos
     em /nfc e /faltas, e eles não são o arquivo do layout. */
  it("outro usuário ou outra pasta não confirmam", () => {
    const outras = [ex(9, 0, { pasta: "/catarinense/opendesk/nfc" }), ex(9, 0, { usuario: "erpDIST\\outro" })];
    expect(recebimentoDoLayout([ORIGEM], outras, EXPORTOU, AGORA).situacao).toBe("aguardando");
  });

  it("compara sem caixa e sem barra no fim (o Windows não distingue)", () => {
    const r = recebimentoDoLayout([{ usuario: "erpdist\\CATARINENSE", pasta: "/Catarinense/opendesk/pre/" }], [ex(9, 0)], EXPORTOU, AGORA);
    expect(r.situacao).toBe("recebido");
    expect(chaveDaOrigem({ usuario: " X\\Y ", pasta: "a/b/" })).toBe("x\\y|/a/b");
  });

  it("sem horário de exportação não há o que confirmar", () => {
    expect(recebimentoDoLayout([ORIGEM], [ex(9, 0)], null, AGORA).situacao).toBe("sem_exportacao");
  });

  it("imagem do aviso: conteúdo do card já formatado e legenda", () => {
    const layout = {
      chave: "ALFA-SC|p", nome: "ALFA-SC", pasta: "p", extensao: "PED",
      prioridade: { nivel: 5, rotulo: "Crítica" }, intervaloMin: 1440,
      ultimaEm: EXPORTOU, proximaEm: EXPORTOU + 1440 * 60_000,
    };
    const r = recebimentoDoLayout([ORIGEM], [ex(11, 41), ex(11, 41, {}, "y.ZIP")], EXPORTOU, AGORA);
    const p = payloadCardRecebido(layout, r, AGORA);
    expect(p).toMatchObject({
      nome: "ALFA-SC", critica: true, prioridade: "Crítica", situacao: "Normal", cor: "verde",
      recebidoPor: "catarinense", recebidoEm: "29/10/2026 08:41", recebidoHora: "08:41", recebidoDia: "29/10/2026", arquivos: 2,
      ultima: "29/10/2026 03:50", proxima: "30/10/2026 03:50", intervalo: "a cada 24 h",
    });
    expect(p.caption).toBe("✅ ALFA-SC — recebido pelo cliente (catarinense) em 29/10/2026 08:41 · 2 arquivos");
  });

  it("nome curto do usuário e validação da configuração", () => {
    expect(problemaNoRecebimento([ORIGEM], { avisarWhatsApp: true, destinoIds: [] })).toMatch(/contato/);
    expect(problemaNoRecebimento([ORIGEM], { avisarWhatsApp: false, destinoIds: [] })).toBeNull();
    expect(problemaNoRecebimento([ORIGEM], { avisarWhatsApp: true, destinoIds: [1], dias: [] })).toMatch(/dia da semana/);
    expect(problemaNoRecebimento([ORIGEM], { avisarWhatsApp: false, destinoIds: [], dias: [] })).toBeNull();
    expect(nomeDoUsuario("erpDIST\\catarinense")).toBe("catarinense");
    expect(problemaNoRecebimento([])).toMatch(/ao menos/);
    expect(problemaNoRecebimento([{ usuario: " ", pasta: "/x" }])).toMatch(/vazios/);
    expect(problemaNoRecebimento([ORIGEM])).toBeNull();
  });
});

describe("dias da semana do aviso de recebido", () => {
  /** 🔒 O filtro do dia fica ANTES do registro do envio: senão o dia desmarcado gastaria o "uma vez por dia". */
  it("o envio só considera as confirmações do dia marcado", () => {
    const fonte = readFileSync("server/layoutsRecebimento.ts", "utf8");
    const corpo = fonte.slice(fonte.indexOf("export async function avisarRecebidos"));
    const filtro = corpo.indexOf("avisaNoDia(c.dias, new Date(agora))");
    expect(filtro).toBeGreaterThan(-1);
    expect(filtro).toBeLessThan(corpo.indexOf("insert(indicadoresLayoutRecebimentoEnvio)"));
  });
});
