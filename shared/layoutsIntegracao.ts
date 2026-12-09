/**
 * **Indicadores → Layouts Integração** — regras puras.
 *
 * Fonte: consulta **1051** da API do ERP (`Layouts_integracao`, sem parâmetro), uma linha por layout
 * de integração com o horário da última exportação e o do próximo acionamento. Roda nas duas pontas:
 * o servidor lê e normaliza, a tela calcula a situação e a contagem regressiva a cada segundo.
 *
 * ─── O que a 1051 devolve (medido em 28/10/2026: 37 linhas, ~1s) ──────────────────────────────────
 * `Des_Grupo` (nome) · `Qtd_MinIntervMov` (intervalo em minutos) · `Dat_UltExpCad` (última
 * exportação) · `Dat_ProxAcionamento` (próximo) · `Des_DirCad` (pasta) · `Tip_Priori`
 * ("2-NORMAL", "5-CRITICA"…) · `Des_ExtPadPed` (TXT/PED; vazio em 9 de 37).
 *
 * ⚠️ **O próximo é CALCULADO, não observado**: `próximo = última + intervalo` em 37/37 linhas. Por isso
 * "atrasada" (passou do próximo e a última não andou) é um sinal real — a consulta não esconde atraso.
 * ⚠️ **Intervalo 0 = sem agendamento** (só a LIMEWEB-SC, medido): o próximo é igual à última, e sem
 * esta regra o card ficaria "atrasado" para sempre.
 * ⚠️ **O nome não é único** (COOPER e FCT IMBITUBA LISTA aparecem 2×, com pastas diferentes): a chave
 * do card é nome + pasta.
 * ⚠️ As datas vêm SEM fuso — são lidas como horário de São Paulo (`instanteDaParedeSP`).
 */

import { instanteDaParedeSP } from "./datas";

export interface PrioridadeLayout {
  /** 1 (baixa) … 5 (crítica); 0 quando o texto não traz número. */
  nivel: number;
  rotulo: string;
}

export interface LayoutIntegracao {
  /** Nome + pasta — o nome sozinho se repete. */
  chave: string;
  nome: string;
  pasta: string;
  /** Extensão do arquivo do layout (TXT, PED…); `null` quando a consulta não informa. */
  extensao: string | null;
  prioridade: PrioridadeLayout;
  /** Minutos entre um acionamento e outro; 0 = sem agendamento. */
  intervaloMin: number;
  ultimaEm: number | null;
  proximaEm: number | null;
  /**
   * A data da última exportação veio VAZIA no ERP com intervalo agendado: é o comando de "reenviar a
   * lista" do operador (zerar `Dat_UltExpCad`). Nesse caso `ultimaEm`/`proximaEm` NÃO vêm do ERP — vêm
   * da última exportação que o PORTAL viu (`aplicarUltimaVista`), para o atraso continuar contando.
   */
  reenvio: boolean;
}

/* ─────────────────────────────── Leitura da linha da API ─────────────────────────────── */

/** Coluna da 1051 para cada campo (comparação sem caixa, acento, espaço e `_`). */
export const CAMPOS_1051 = {
  nome: ["Des_Grupo"],
  intervaloMin: ["Qtd_MinIntervMov"],
  ultimaEm: ["Dat_UltExpCad"],
  proximaEm: ["Dat_ProxAcionamento"],
  pasta: ["Des_DirCad"],
  prioridade: ["Tip_Priori"],
  extensao: ["Des_ExtPadPed"],
} as const;
type CampoApi = keyof typeof CAMPOS_1051;

/** Sem estes o card não tem o que mostrar; `extensao` é opcional (vem vazia em parte das linhas). */
const OBRIGATORIOS: CampoApi[] = ["nome", "intervaloMin", "ultimaEm", "proximaEm"];

const normalizar = (nome: string) =>
  nome.replace(/^﻿/, "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Qual coluna alimenta cada campo, e os obrigatórios que faltam — quem chama transforma a falta em
 * ERRO: coluna renomeada na consulta não pode virar 37 cards "sem agendamento" com cara de dado real.
 */
export function mapearColunas1051(colunas: string[]): { mapa: Partial<Record<CampoApi, string>>; faltando: CampoApi[] } {
  const porNome = new Map(colunas.map((c) => [normalizar(c), c]));
  const mapa: Partial<Record<CampoApi, string>> = {};
  for (const campo of Object.keys(CAMPOS_1051) as CampoApi[]) {
    const achada = CAMPOS_1051[campo].map((c) => porNome.get(normalizar(c))).find(Boolean);
    if (achada) mapa[campo] = achada;
  }
  return { mapa, faltando: OBRIGATORIOS.filter((c) => !mapa[c]) };
}

const texto = (v: unknown) => {
  const s = v == null ? "" : String(v).trim();
  return s.toUpperCase() === "NULL" ? "" : s;
};

/** "5-CRITICA" → { nivel: 5, rotulo: "Crítica" }; sem número → nível 0 com o texto como veio. */
export function lerPrioridade(v: unknown): PrioridadeLayout {
  const s = texto(v);
  const m = s.match(/^(\d+)\s*-\s*(.+)$/);
  if (!m) return { nivel: 0, rotulo: s || "—" };
  const nome = m[2].trim().toLowerCase().replace("critica", "crítica");
  return { nivel: Number(m[1]), rotulo: nome.charAt(0).toUpperCase() + nome.slice(1) };
}

export function lerLayouts(linhas: Record<string, unknown>[], mapa: Partial<Record<CampoApi, string>>): LayoutIntegracao[] {
  const ler = (l: Record<string, unknown>, c: CampoApi) => (mapa[c] ? l[mapa[c]!] : undefined);
  const saida: LayoutIntegracao[] = [];
  for (const l of linhas) {
    const nome = texto(ler(l, "nome"));
    if (!nome) continue;
    const pasta = texto(ler(l, "pasta"));
    const intervaloBruto = ler(l, "intervaloMin");
    /* Intervalo VAZIO = o "zerar" do ERP para reenviar a lista (medido em 27/11/2026 na ASSOCIADAS
       RS: o comando apaga `Qtd_MinIntervMov`, não a data). Zero explícito segue "sem agendamento". */
    const intervaloVazio = intervaloBruto == null || String(intervaloBruto).trim() === "";
    const intervalo = Number(intervaloBruto);
    const intervaloMin = Number.isFinite(intervalo) && intervalo > 0 ? intervalo : 0;
    const ultimaEm = dataValida(instanteDaParedeSP(ler(l, "ultimaEm")));
    saida.push({
      chave: `${nome}|${pasta}`,
      nome,
      pasta,
      extensao: texto(ler(l, "extensao")) || null,
      prioridade: lerPrioridade(ler(l, "prioridade")),
      intervaloMin,
      ultimaEm,
      proximaEm: ultimaEm == null ? null : dataValida(instanteDaParedeSP(ler(l, "proximaEm"))),
      reenvio: intervaloVazio || (intervaloMin > 0 && ultimaEm == null),
    });
  }
  return saida;
}

/**
 * "Zerar" a data no ERP pode gravar a data ZERO do SQL Server (1900-01-01 / 1899-12-30) em vez de
 * deixar o campo vazio (27/11/2026: a ASSOCIADAS RS zerada sumiu da 1051). Data antes de 2000 = zerada.
 */
const DATA_ZERO_ATE = Date.UTC(2000, 0, 1);
function dataValida(ms: number | null): number | null {
  return ms == null || ms < DATA_ZERO_ATE ? null : ms;
}

/**
 * **Reenvio solicitado** (27/11/2026): quando o app que gera as listas trava, o operador manda reenviar
 * ZERANDO a data da última exportação no ERP — e com ela some a informação de quando foi a última. O
 * portal guarda a última exportação que viu de cada layout (`vistas`, chave → instante) e:
 * - layout zerado que o portal JÁ VIU exportando → `ultimaEm` = a vista, `proximaEm` = vista +
 *   intervalo: o card segue ATRASADO, com o atraso contado de lá, e o aviso por WhatsApp continua;
 * - layout zerado que o portal NUNCA viu → fica FORA (decisão do negócio): é cadastro abandonado ou
 *   nunca usado, e mostrá-lo encheria a tela de lixo no primeiro dia.
 * Layout com data segue como veio.
 */
export const MEMORIA_RECENTE_DIAS = 7;

/**
 * O portal só MEMORIZA a exportação de um layout VIVO: próximo acionamento até `MEMORIA_RECENTE_DIAS`
 * atrás (a mesma janela da 1051). Sem isto, se a consulta voltar sem o filtro de 7 dias, cadastro
 * parado desde 2024 seria memorizado e, zerado um dia, apareceria como "reenvio" atrasado há anos — e
 * nome repetido (MEDQUIMICA vem 2× na 1051) herdaria a data velha do irmão (medido em 27/11/2026).
 */
export function deveMemorizar(l: LayoutIntegracao, agora: number): boolean {
  if (l.reenvio || l.ultimaEm == null || l.proximaEm == null) return false;
  return l.proximaEm >= agora - MEMORIA_RECENTE_DIAS * 86_400_000;
}

/**
 * Monta a lista da TELA: aplica a última exportação vista nos zerados e, para TODOS, a regra dos
 * `MEMORIA_RECENTE_DIAS` — só fica o layout que acionou (ou deveria ter acionado) nos últimos 7 dias.
 * É a mesma janela da 1051, repetida aqui de propósito (27/11/2026): com a consulta sem esse filtro,
 * cadastros parados desde 2024 (GEOLAB, MEDQUIMICA…) apareciam como "atrasados há 1.059 dias". A tela
 * não pode depender de o SQL estar certo. Sem agendamento (intervalo 0) segue aparecendo, em cinza.
 */
/** O que o portal lembra de um layout VIVO: a última exportação e o intervalo agendado. */
export interface UltimaVista {
  ultimaEm: number;
  /** `null` em linha gravada antes de o intervalo ser memorizado (27/11/2026). */
  intervaloMin: number | null;
}

export function aplicarUltimaVista(
  layouts: readonly LayoutIntegracao[],
  vistas: ReadonlyMap<string, UltimaVista>,
  agora: number,
): LayoutIntegracao[] {
  const desde = agora - MEMORIA_RECENTE_DIAS * 86_400_000;
  const saida: LayoutIntegracao[] = [];
  for (const l of layouts) {
    let item = l;
    if (l.reenvio) {
      const vista = vistas.get(l.chave);
      if (vista == null) continue;
      /* O zerar apaga o intervalo OU a data: o que veio vazio sai da memória; a data é a MAIS NOVA
         entre a da linha e a vista (o app pode ter exportado depois de zerado). */
      const intervaloMin = l.intervaloMin > 0 ? l.intervaloMin : (vista.intervaloMin ?? 0);
      if (intervaloMin <= 0) continue;
      const ultimaEm = Math.max(l.ultimaEm ?? 0, vista.ultimaEm);
      item = { ...l, intervaloMin, ultimaEm, proximaEm: ultimaEm + intervaloMin * 60_000 };
    }
    if (item.intervaloMin > 0 && (item.proximaEm == null || item.proximaEm < desde)) continue;
    saida.push(item);
  }
  return saida;
}

/* ─────────────────────────────── Caminho de rede da pasta ─────────────────────────────── */

/**
 * Pastas LOCAIS do servidor do ERP que estão compartilhadas na rede. A 1051 devolve o caminho como o
 * servidor o vê (`D:\erp\...`), que não abre de outro computador; o card copia o caminho de rede.
 * `D:\erp` = `\\10.0.45.125\erp` (SRV-ERP — confirmado pelo negócio em 28/10/2026, o
 * mesmo compartilhamento que o coletor do Monitor de Integrações monta). Compartilhamento novo = 1
 * linha aqui.
 */
export const COMPARTILHAMENTOS_ERP: { local: string; rede: string }[] = [
  { local: "D:\\erp", rede: "\\\\10.0.45.125\\erp" },
];

/**
 * `D:\erp\legrand\SC` → `\\10.0.45.125\erp\legrand\SC`. Caminho fora dos compartilhamentos
 * (ex.: `C:\LimeWeb\...`) volta como veio — copiar o que existe é melhor que inventar uma rede.
 */
export function caminhoDeRede(pasta: string): string {
  for (const { local, rede } of COMPARTILHAMENTOS_ERP) {
    if (pasta.toLowerCase() === local.toLowerCase()) return rede;
    if (pasta.toLowerCase().startsWith(local.toLowerCase() + "\\")) return rede + pasta.slice(local.length);
  }
  return pasta;
}

/** O caminho está num compartilhamento conhecido (abre de qualquer computador da rede)? */
export function ehCaminhoDeRede(pasta: string): boolean {
  return caminhoDeRede(pasta) !== pasta || pasta.startsWith("\\\\");
}

/* ─────────────────────────────── Situação e contagem ─────────────────────────────── */

/**
 * O layout fica **em risco** (laranja) quando falta MENOS que esta fração do intervalo para o próximo
 * acionamento — ainda sem atraso. Decisão do negócio em 28/10/2026: **menos de 10%** (barra acima de
 * 90%). Medido no mesmo dia: com o limite em "20% decorrido", 33 dos 37 cards ficavam laranja e o
 * sinal deixava de dizer alguma coisa. Mudar o limite = mudar este número.
 */
export const RISCO_QUANDO_FALTA = 0.1;

export type SituacaoLayout = "em_dia" | "em_risco" | "atrasada" | "sem_agendamento";

export interface EstadoLayout {
  situacao: SituacaoLayout;
  /** Até o próximo (em dia) ou desde o próximo (atrasada); `null` sem agendamento. */
  ms: number | null;
  /** Quanto do intervalo já passou desde a última, 0–1 (o card mostra o complemento, o que FALTA); `null` sem agendamento. */
  progresso: number | null;
}

/** Situação do layout no instante `agora` — chamada a cada segundo pela tela. */
export function estadoDoLayout(l: LayoutIntegracao, agora: number): EstadoLayout {
  if (l.intervaloMin <= 0 || l.proximaEm == null) return { situacao: "sem_agendamento", ms: null, progresso: null };
  if (agora > l.proximaEm) return { situacao: "atrasada", ms: agora - l.proximaEm, progresso: 1 };
  const total = l.intervaloMin * 60_000;
  const decorrido = l.ultimaEm == null ? 0 : agora - l.ultimaEm;
  const progresso = Math.min(1, Math.max(0, decorrido / total));
  const falta = (l.proximaEm - agora) / total;
  return { situacao: falta < RISCO_QUANDO_FALTA ? "em_risco" : "em_dia", ms: l.proximaEm - agora, progresso };
}

const p2 = (n: number) => String(n).padStart(2, "0");

/** Contagem no formato de relógio: `"02:05:09"`, e com dias à frente quando passa de 24h (`"1d 03:12:09"`). */
export function formatarContagem(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const dias = Math.floor(s / 86_400);
  const relogio = `${p2(Math.floor((s % 86_400) / 3600))}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}`;
  return dias > 0 ? `${dias}d ${relogio}` : relogio;
}

/** 1440 → "a cada 24 h" · 90 → "a cada 1 h 30 min" · 45 → "a cada 45 min" · 0 → "sem agendamento". */
export function intervaloLegivel(min: number): string {
  if (min <= 0) return "sem agendamento";
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `a cada ${m} min`;
  return m ? `a cada ${h} h ${m} min` : `a cada ${h} h`;
}

/**
 * Ordem dos cards: **atrasadas primeiro** (a mais atrasada no topo — é o que pede ação), depois as em
 * dia pela próxima mais perto, e as sem agendamento no fim. Empate pelo nome, para não dançar.
 */
export function ordenarLayouts(layouts: LayoutIntegracao[], agora: number): LayoutIntegracao[] {
  /* Em dia e em risco formam UM grupo ordenado pelo tempo: "em risco" é cor, não fila à parte. */
  const grupo = (s: SituacaoLayout) => (s === "atrasada" ? 0 : s === "sem_agendamento" ? 2 : 1);
  return [...layouts].sort((a, b) => {
    const ea = estadoDoLayout(a, agora);
    const eb = estadoDoLayout(b, agora);
    const ga = grupo(ea.situacao), gb = grupo(eb.situacao);
    if (ga !== gb) return ga - gb;
    if (ga === 0) return (eb.ms ?? 0) - (ea.ms ?? 0) || a.nome.localeCompare(b.nome, "pt-BR");
    if (ga === 1) return (ea.ms ?? 0) - (eb.ms ?? 0) || a.nome.localeCompare(b.nome, "pt-BR");
    return a.nome.localeCompare(b.nome, "pt-BR");
  });
}

/** Contagens para os KPIs. */
export function resumoLayouts(layouts: LayoutIntegracao[], agora: number) {
  let atrasadas = 0, emDia = 0, emRisco = 0, semAgendamento = 0, criticas = 0;
  let proximaEm: number | null = null;
  for (const l of layouts) {
    const e = estadoDoLayout(l, agora);
    if (e.situacao === "atrasada") atrasadas++;
    else if (e.situacao === "em_dia" || e.situacao === "em_risco") {
      if (e.situacao === "em_risco") emRisco++;
      else emDia++;
      if (proximaEm == null || (l.proximaEm ?? Infinity) < proximaEm) proximaEm = l.proximaEm;
    } else semAgendamento++;
    if (l.prioridade.nivel >= 5) criticas++;
  }
  return { total: layouts.length, atrasadas, emDia, emRisco, semAgendamento, criticas, proximaEm };
}
