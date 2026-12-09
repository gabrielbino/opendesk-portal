/**
 * Regras da **coleta do pendrive** → equipamento do mapa.
 *
 * O arquivo é gerado por `connector/inventario-coletor/coletar.ps1` e tem dois usos:
 *  • **importar em lote** (cria computadores novos, soltos no mapa) — ver `coletaToEquipment`;
 *  • **atualizar UM computador já mapeado**, pela modal dele — é o que `mesclarColeta` resolve.
 *
 * As regras moram aqui, fora do React, porque são decisões de dado e não de tela: o que a máquina
 * tem autoridade para sobrescrever e o que é curadoria de quem cadastrou. Testadas em
 * `server/inventarioColeta.test.ts`.
 */
import type { EquipmentFicha, EquipmentGeral } from "./inventarioMapa";

/** Estrutura (flexível) do JSON do coletor. Todo campo é opcional: versões antigas têm menos. */
export interface Coleta {
  nome?: string;
  patrimonio?: string;
  serial?: string;
  mac?: string;
  sistemaOperacional?: string;
  responsavel?: string;
  departamento?: string;
  fabricante?: string;
  modelo?: string;
  ipv4?: string;
  cpu?: string;
  ramGB?: number | string | null;
  disco?: string;
  /** ISO local gravado pelo coletor ("2026-09-14T13:45:02"). */
  coletadoEm?: string;
  perifericos?: { tipo?: string; descricao?: string; patrimonio?: string }[];
}

const texto = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Memória em GB. O coletor manda número, mas JSON editado à mão manda "8" ou "8 GB". */
export function normalizarMemoria(valor: Coleta["ramGB"]): number | null {
  if (valor == null || valor === "") return null;
  const n = typeof valor === "number" ? valor : Number(String(valor).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/**
 * Data da coleta → epoch-ms. O coletor grava ISO **sem fuso** ("2026-09-14T13:45:02"), que o
 * JavaScript lê como hora local — que é o certo, já que o relógio é o da máquina inventariada.
 * Texto inválido vira `null` em vez de `Invalid Date`.
 */
export function normalizarColetadoEm(valor?: string): number | null {
  if (!valor) return null;
  const ms = new Date(valor).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** Ficha técnica que a coleta descreve (sem olhar o que já existe no cadastro). */
export function fichaDaColeta(coleta: Coleta): EquipmentFicha {
  return {
    fabricante: texto(coleta.fabricante),
    modelo: texto(coleta.modelo),
    serial: texto(coleta.serial),
    processador: texto(coleta.cpu),
    memoriaGB: normalizarMemoria(coleta.ramGB),
    disco: texto(coleta.disco),
    ipv4: texto(coleta.ipv4),
    coletadoEm: normalizarColetadoEm(coleta.coletadoEm),
  };
}

/** Normaliza para comparar identidade: sem acento, sem separador, minúsculo. */
function chave(v: string): string {
  return v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

/**
 * A coleta é DESTA máquina?
 *
 * Confere série, MAC e nome — basta um bater. Serve de rede de segurança na atualização pela
 * modal: escolher o arquivo errado sobrescreveria o hardware de um computador com o de outro, e o
 * erro só apareceria semanas depois, num inventário que não fecha.
 *
 * ⚠️ Não bater **não** significa que está errado: máquina renomeada, placa de rede trocada ou
 * cadastro feito à mão antes da primeira coleta caem aqui legitimamente. Por isso isto devolve um
 * booleano para a tela PERGUNTAR, não para bloquear.
 */
export function coletaCombina(
  alvo: { geral: Pick<EquipmentGeral, "nome" | "mac">; ficha?: Pick<EquipmentFicha, "serial"> },
  coleta: Coleta,
): boolean {
  const serialAtual = chave(alvo.ficha?.serial ?? "");
  const serialColeta = chave(texto(coleta.serial));
  if (serialAtual && serialColeta && serialAtual === serialColeta) return true;

  const macAtual = chave(alvo.geral.mac);
  const macColeta = chave(texto(coleta.mac));
  if (macAtual && macColeta && macAtual === macColeta) return true;

  const nomeAtual = chave(alvo.geral.nome);
  const nomeColeta = chave(texto(coleta.nome));
  return !!nomeAtual && !!nomeColeta && nomeAtual === nomeColeta;
}

export interface DadosDoEquipamento {
  geral: EquipmentGeral;
  ficha: EquipmentFicha;
}

/**
 * Aplica a coleta sobre o cadastro existente e devolve o resultado.
 *
 * ─── Quem manda em quê ─────────────────────────────────────────────────────────────────────────
 * • **A máquina manda** no hardware e no que ela mede: ficha inteira, MAC, sistema operacional.
 *   É o motivo de atualizar — ela acabou de dizer o que tem.
 * • **O cadastro manda** no que foi escolhido por gente: **nome** (ninguém chamou de "Guiche-02"
 *   por acaso; o hostname da máquina costuma ser outro), departamento, setor e status.
 * • **Preenche só a lacuna** em patrimônio e responsável: a coleta completa o que está vazio, mas
 *   não apaga o que alguém digitou — etiqueta de patrimônio do BIOS falha com frequência, e o
 *   "responsável" cadastrado costuma ser mais confiável que o usuário logado no momento da coleta.
 *
 * ⚠️ **Campo vazio na coleta nunca apaga** valor existente (vale para a ficha inteira): coletor
 * antigo não traz disco, máquina sem etiqueta não traz série. Zerar o que já estava certo seria
 * perder informação por causa de uma coleta mais pobre.
 *
 * 📌 Periféricos ficam de fora de propósito: a coleta traz os monitores, e mesclar sem identidade
 * confiável duplicaria a lista a cada atualização. Monitor trocado se ajusta na aba Periféricos.
 */
export function mesclarColeta(atual: DadosDoEquipamento, coleta: Coleta): DadosDoEquipamento {
  const nova = fichaDaColeta(coleta);
  const manter = (vindo: string, existente: string) => vindo || existente;

  return {
    geral: {
      ...atual.geral,
      mac: manter(texto(coleta.mac), atual.geral.mac),
      sistemaOperacional: manter(
        texto(coleta.sistemaOperacional),
        atual.geral.sistemaOperacional,
      ),
      patrimonio: atual.geral.patrimonio || texto(coleta.patrimonio),
      responsavel: atual.geral.responsavel || texto(coleta.responsavel),
    },
    ficha: {
      fabricante: manter(nova.fabricante, atual.ficha.fabricante),
      modelo: manter(nova.modelo, atual.ficha.modelo),
      serial: manter(nova.serial, atual.ficha.serial),
      processador: manter(nova.processador, atual.ficha.processador),
      memoriaGB: nova.memoriaGB ?? atual.ficha.memoriaGB,
      disco: manter(nova.disco, atual.ficha.disco),
      ipv4: manter(nova.ipv4, atual.ficha.ipv4),
      coletadoEm: nova.coletadoEm ?? atual.ficha.coletadoEm,
    },
  };
}
