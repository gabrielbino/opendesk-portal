import { describe, expect, it } from "vitest";
import { instanteDaParedeSP } from "@shared/datas";
import {
  aplicarUltimaVista,
  deveMemorizar,
  caminhoDeRede,
  ehCaminhoDeRede,
  estadoDoLayout,
  formatarContagem,
  intervaloLegivel,
  lerLayouts,
  lerPrioridade,
  mapearColunas1051,
  ordenarLayouts,
  resumoLayouts,
} from "@shared/layoutsIntegracao";

/* Linhas reais da 1051 (28/10/2026). */
const LEGRAND = {
  Des_Grupo: "LEGRAND SC PR", Qtd_MinIntervMov: 180, Dat_UltExpCad: "2026-10-28 15:14:00.0",
  Des_DirCad: "D:\\erp\\legrand\\SC\\Cadastro", Tip_Priori: "2-NORMAL", Des_ExtPadPed: "TXT",
  Dat_ProxAcionamento: "2026-10-28 18:14:00.0",
};
const ALFA = {
  Des_Grupo: "ALFA-SC", Qtd_MinIntervMov: 1440, Dat_UltExpCad: "2026-10-28 03:49:00.0",
  Des_DirCad: "D:\\erp\\Catarinense\\opendesk\\pre\\Bkp", Tip_Priori: "5-CRITICA", Des_ExtPadPed: "PED",
  Dat_ProxAcionamento: "2026-10-29 03:49:00.0",
};
const LIMEWEB = {
  Des_Grupo: "LIMEWEB-SC", Qtd_MinIntervMov: 0, Dat_UltExpCad: "2026-10-28 00:01:00.0",
  Des_DirCad: "C:\\LimeWeb\\SC\\Retorno", Tip_Priori: "4-MAIS ALTA", Des_ExtPadPed: "TXT",
  Dat_ProxAcionamento: "2026-10-28 00:01:00.0",
};
const GEOLAB = {
  Des_Grupo: "GEOLAB SC LISTA", Qtd_MinIntervMov: 240, Dat_UltExpCad: "2026-10-28 13:03:00.0",
  Des_DirCad: "D:\\erp\\geolabsc\\Retorno", Tip_Priori: "2-NORMAL", Dat_ProxAcionamento: "2026-10-28 17:03:00.0",
};

function ler(linhas: Record<string, unknown>[]) {
  const { mapa, faltando } = mapearColunas1051(Object.keys(linhas[0]));
  expect(faltando).toEqual([]);
  return lerLayouts(linhas, mapa);
}

/** 28/10/2026 16:00 em SP = 19:00 UTC. */
const AS_16H = Date.UTC(2026, 9, 28, 19, 0, 0);

describe("leitura da 1051", () => {
  /* 🔒 Trava: a data do ERP é horário de SÃO PAULO. Lida como UTC (o `new Date(texto)` na VM),
     toda contagem sairia 3h errada — com a tela respondendo normalmente. */
  it("lê a data do ERP como horário de São Paulo, qualquer que seja o fuso do runtime", () => {
    expect(instanteDaParedeSP("2026-10-28 15:14:00.0")).toBe(Date.UTC(2026, 9, 28, 18, 14, 0));
    expect(instanteDaParedeSP("2026-10-28T15:14")).toBe(Date.UTC(2026, 9, 28, 18, 14, 0));
    expect(instanteDaParedeSP("")).toBeNull();
    expect(instanteDaParedeSP("2026-02-31 10:00:00")).toBeNull();
  });

  it("normaliza a linha, com extensão opcional e prioridade legível", () => {
    const [l, g] = ler([LEGRAND, GEOLAB]);
    expect(l).toMatchObject({
      nome: "LEGRAND SC PR", intervaloMin: 180, extensao: "TXT",
      prioridade: { nivel: 2, rotulo: "Normal" },
      ultimaEm: Date.UTC(2026, 9, 28, 18, 14), proximaEm: Date.UTC(2026, 9, 28, 21, 14),
    });
    expect(g.extensao).toBeNull();
    expect(lerPrioridade("5-CRITICA")).toEqual({ nivel: 5, rotulo: "Crítica" });
    expect(lerPrioridade("4-MAIS ALTA")).toEqual({ nivel: 4, rotulo: "Mais alta" });
  });

  /* 🔒 Trava: o nome se repete na 1051 (COOPER, FCT IMBITUBA LISTA) — a chave do card é nome + pasta,
     senão o React descartaria um dos dois cards. */
  it("a chave do card é nome + pasta", () => {
    const [a, b] = ler([LEGRAND, { ...LEGRAND, Des_DirCad: "D:\\outra" }]);
    expect(a.chave).not.toBe(b.chave);
  });

  it("aponta coluna obrigatória que falta em vez de devolver cards vazios", () => {
    expect(mapearColunas1051(["Des_Grupo", "Qtd_MinIntervMov"]).faltando).toEqual(["ultimaEm", "proximaEm"]);
  });
});

describe("situação e contagem", () => {
  it("em dia: conta até o próximo e mostra o quanto do intervalo já passou", () => {
    const [l] = ler([LEGRAND]);
    const e = estadoDoLayout(l, Date.UTC(2026, 9, 28, 18, 30)); // 15:30 SP, 16 de 180 min
    expect(e.situacao).toBe("em_dia");
    expect(formatarContagem(e.ms!)).toBe("02:44:00");
    expect(e.progresso).toBeCloseTo(16 / 180, 6);
  });

  /* 🔒 Trava: "em risco" só quando falta MENOS de 10% do intervalo (decisão do negócio, 28/10/2026)
     — exatamente 10% ainda é normal — e continua contando PARA BAIXO, sem virar atrasada antes. */
  it("em risco só quando falta menos de 10% do intervalo", () => {
    const [l] = ler([LEGRAND]); // 15:14 → 18:14, intervalo de 180 min (10% = 18 min)
    expect(estadoDoLayout(l, Date.UTC(2026, 9, 28, 20, 56)).situacao).toBe("em_dia"); // 17:56 SP, faltam 18 min
    const e = estadoDoLayout(l, Date.UTC(2026, 9, 28, 20, 57)); // 17:57 SP, faltam 17 min
    expect(e.situacao).toBe("em_risco");
    expect(formatarContagem(e.ms!)).toBe("00:17:00");
  });

  it("atrasada: passou do próximo e conta desde ele", () => {
    const [l] = ler([GEOLAB]);
    const e = estadoDoLayout(l, Date.UTC(2026, 9, 28, 20, 30)); // 17:30 SP, próximo era 17:03
    expect(e.situacao).toBe("atrasada");
    expect(formatarContagem(e.ms!)).toBe("00:27:00");
  });

  /* 🔒 Trava: intervalo 0 (LIMEWEB) tem próximo = última — sem esta regra o card ficaria "atrasado"
     para sempre e o KPI de atrasadas nunca zeraria. */
  it("intervalo 0 é sem agendamento, nunca atrasada", () => {
    const [l] = ler([LIMEWEB]);
    expect(estadoDoLayout(l, AS_16H)).toEqual({ situacao: "sem_agendamento", ms: null, progresso: null });
  });

  it("formata contagem com dias e intervalo legível", () => {
    expect(formatarContagem(26 * 3600_000 + 61_000)).toBe("1d 02:01:01");
    expect(intervaloLegivel(1440)).toBe("a cada 24 h");
    expect(intervaloLegivel(90)).toBe("a cada 1 h 30 min");
    expect(intervaloLegivel(45)).toBe("a cada 45 min");
    expect(intervaloLegivel(0)).toBe("sem agendamento");
  });

  it("ordena atrasadas primeiro, depois a próxima mais perto, sem agendamento no fim", () => {
    const agora = Date.UTC(2026, 9, 28, 20, 30); // 17:30 SP
    const ordem = ordenarLayouts(ler([LIMEWEB, ALFA, LEGRAND, GEOLAB]), agora).map((l) => l.nome);
    expect(ordem).toEqual(["GEOLAB SC LISTA", "LEGRAND SC PR", "ALFA-SC", "LIMEWEB-SC"]);
    expect(resumoLayouts(ler([LIMEWEB, ALFA, LEGRAND, GEOLAB]), agora)).toMatchObject({
      total: 4, atrasadas: 1, emDia: 2, emRisco: 0, semAgendamento: 1, criticas: 1, proximaEm: Date.UTC(2026, 9, 28, 21, 14),
    });
  });
});

describe("caminho de rede da pasta (ícone de pasta do card)", () => {
  /* `String.raw`: caminho do Windows sem dobrar cada barra (e sem errar uma). */
  const r = String.raw;

  /* 🔒 Trava: o caminho da 1051 é o do SERVIDOR do ERP (D:\erp…), que não abre de outro
     computador — o card copia o compartilhamento de rede. */
  it("troca D:\\erp pelo compartilhamento e mantém o resto do caminho", () => {
    expect(caminhoDeRede(r`D:\erp\legrand\SC\Cadastro`)).toBe(r`\\10.0.45.125\erp\legrand\SC\Cadastro`);
    expect(caminhoDeRede(r`d:\erp\Fct\SC`)).toBe(r`\\10.0.45.125\erp\Fct\SC`);
    expect(ehCaminhoDeRede(r`D:\erp\Fct`)).toBe(true);
  });

  it("fora dos compartilhamentos volta como veio (não inventa rede)", () => {
    expect(caminhoDeRede(r`C:\LimeWeb\SC\Retorno`)).toBe(r`C:\LimeWeb\SC\Retorno`);
    expect(caminhoDeRede(r`D:\erp2\x`)).toBe(r`D:\erp2\x`);
    expect(ehCaminhoDeRede(r`C:\LimeWeb\SC\Retorno`)).toBe(false);
  });
});

describe("Layouts Integração — reenvio solicitado (data zerada no ERP)", () => {
  /* O operador manda reenviar a lista zerando Dat_UltExpCad: a 1051 traz a data (e o próximo) vazios. */
  const ZERADA = { ...LEGRAND, Dat_UltExpCad: null, Dat_ProxAcionamento: null };
  const VISTA = Date.UTC(2026, 9, 28, 18, 14);

  it("data vazia com intervalo = reenvio; sem intervalo não é (é só sem agendamento)", () => {
    const [z] = ler([ZERADA]);
    expect(z.reenvio).toBe(true);
    const [semAgenda] = ler([{ ...ZERADA, Qtd_MinIntervMov: 0 }]);
    expect(semAgenda.reenvio).toBe(false);
    const [normal] = ler([LEGRAND]);
    expect(normal.reenvio).toBe(false);
  });

  it("🔒 com a última exportação vista, segue ATRASADO contando dela (próximo = vista + intervalo)", () => {
    const [z] = ler([ZERADA]);
    const [l] = aplicarUltimaVista([z], new Map([[z.chave, { ultimaEm: VISTA, intervaloMin: 180 }]]), VISTA);
    expect(l.ultimaEm).toBe(VISTA);
    expect(l.proximaEm).toBe(VISTA + 180 * 60_000);
    const agora = VISTA + 200 * 60_000;
    expect(estadoDoLayout(l, agora)).toMatchObject({ situacao: "atrasada", ms: 20 * 60_000 });
  });

  it("🔒 zerado que o portal NUNCA viu fica fora da tela (cadastro abandonado não vira lixo)", () => {
    const [z, n] = ler([ZERADA, GEOLAB]);
    expect(aplicarUltimaVista([z, n], new Map(), n.proximaEm!).map((l) => l.nome)).toEqual([n.nome]);
  });

  it("layout com data segue como veio, mesmo havendo vista antiga guardada", () => {
    const [n] = ler([LEGRAND]);
    expect(aplicarUltimaVista([n], new Map([[n.chave, { ultimaEm: 1, intervaloMin: 180 }]]), n.proximaEm!)[0]).toEqual(n);
  });
});

describe("Layouts Integração — só memoriza layout vivo", () => {
  it("🔒 exportação parada há mais de 7 dias não é memorizada (cadastro velho nunca vira reenvio)", () => {
    const [l] = ler([LEGRAND]); // próximo em 28/10/2026 21:14 UTC
    const proximo = l.proximaEm!;
    expect(deveMemorizar(l, proximo + 6 * 86_400_000)).toBe(true);
    expect(deveMemorizar(l, proximo + 8 * 86_400_000)).toBe(false);
    const [z] = ler([{ ...LEGRAND, Dat_UltExpCad: null, Dat_ProxAcionamento: null }]);
    expect(deveMemorizar(z, proximo)).toBe(false);
  });
});

describe("Layouts Integração — a tela só mostra o que acionou nos últimos 7 dias", () => {
  it("🔒 parado há mais de 7 dias some da tela, com data (GEOLAB 2024) ou zerado com vista velha (MEDQUIMICA)", () => {
    const [vivo] = ler([LEGRAND]);
    const agora = vivo.proximaEm! + 8 * 86_400_000;
    expect(aplicarUltimaVista([vivo], new Map(), agora)).toEqual([]);
    expect(aplicarUltimaVista([vivo], new Map(), vivo.proximaEm! + 6 * 86_400_000)).toHaveLength(1);
    const [z] = ler([{ ...LEGRAND, Dat_UltExpCad: null, Dat_ProxAcionamento: null }]);
    expect(aplicarUltimaVista([z], new Map([[z.chave, { ultimaEm: vivo.ultimaEm!, intervaloMin: 180 }]]), agora)).toEqual([]);
  });

  it("sem agendamento (intervalo 0) continua na tela, em cinza", () => {
    const [s] = ler([{ ...LEGRAND, Qtd_MinIntervMov: 0 }]);
    expect(aplicarUltimaVista([s], new Map(), s.proximaEm! + 30 * 86_400_000)).toHaveLength(1);
  });
});

describe("Layouts Integração — data zero do SQL Server conta como zerada", () => {
  it("🔒 1900-01-01 / 1899-12-30 = reenvio (o ERP pode 'zerar' gravando a data zero)", () => {
    for (const zero of ["1900-01-01 00:00:00.0", "1899-12-30 00:00:00.0"]) {
      const [z] = ler([{ ...LEGRAND, Dat_UltExpCad: zero, Dat_ProxAcionamento: "1900-01-02 00:00:00.0" }]);
      expect([z.reenvio, z.ultimaEm, z.proximaEm]).toEqual([true, null, null]);
    }
  });
});

describe("Layouts Integração — zerar apaga a data, o intervalo ou os dois", () => {
  const VISTA = Date.UTC(2026, 10, 27, 7, 57); // 04:57 em SP
  const NOVA = Date.UTC(2026, 10, 27, 13, 47); // 10:47 em SP
  const vistas = (chave: string) => new Map([[chave, { ultimaEm: VISTA, intervaloMin: 60 }]]);

  it("🔒 só a data zerada: intervalo da linha, data da memória", () => {
    const [z] = ler([{ ...LEGRAND, Dat_UltExpCad: null, Dat_ProxAcionamento: null }]);
    const [l] = aplicarUltimaVista([z], vistas(z.chave), VISTA);
    expect([l.reenvio, l.ultimaEm, l.intervaloMin, l.proximaEm]).toEqual([true, VISTA, 180, VISTA + 180 * 60_000]);
  });

  it("🔒 só o intervalo vazio (o caso da ASSOCIADAS RS): data da linha, intervalo da memória", () => {
    const [z] = ler([{ ...LEGRAND, Qtd_MinIntervMov: null, Dat_UltExpCad: "2026-11-27 10:47:00.0", Dat_ProxAcionamento: null }]);
    expect(z.reenvio).toBe(true);
    const [l] = aplicarUltimaVista([z], vistas(z.chave), NOVA);
    expect([l.ultimaEm, l.intervaloMin, l.proximaEm]).toEqual([NOVA, 60, NOVA + 60 * 60_000]);
    expect(estadoDoLayout(l, NOVA + 61 * 60_000).situacao).toBe("atrasada");
  });

  it("🔒 os dois vazios: data e intervalo da memória", () => {
    const [z] = ler([{ ...LEGRAND, Qtd_MinIntervMov: null, Dat_UltExpCad: null, Dat_ProxAcionamento: null }]);
    const [l] = aplicarUltimaVista([z], vistas(z.chave), VISTA);
    expect([l.ultimaEm, l.intervaloMin, l.proximaEm]).toEqual([VISTA, 60, VISTA + 60 * 60_000]);
  });

  it("intervalo vazio sem memória de intervalo fica fora (não há como contar o atraso)", () => {
    const [z] = ler([{ ...LEGRAND, Qtd_MinIntervMov: null }]);
    expect(aplicarUltimaVista([z], new Map([[z.chave, { ultimaEm: VISTA, intervaloMin: null }]]), VISTA)).toEqual([]);
  });
});
