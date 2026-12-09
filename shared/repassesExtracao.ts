/**
 * Leitura LOCAL do PDF do contrato de repasse — do texto extraído para uma SUGESTÃO de
 * preenchimento, campo a campo, dizendo de onde saiu cada valor. Pura: recebe o texto (as linhas
 * que `server/repassesPdfTexto.ts` tira do PDF) e o nome do arquivo.
 *
 * Por que existe (set/2026): a extração por IA mandava o contrato para fora, e a decisão do negócio
 * é que dado de contrato não sai da casa. Os contratos da OpenDesk seguem UM modelo ("CONTRATO DE
 * FORNECIMENTO/PARCERIA NEGOCIAL": "Que fazem de um lado, <PARCEIRO>, CNPJ …", "O contrato inicia
 * em … e finaliza em …", "conforme escala: …"), então padrões de texto cobrem o essencial — medido
 * nos contratos da REDEFAR (associativismo) e da F Q MORADA (farmácia).
 *
 * Princípios:
 * - **Sugestão, nunca decisão**: todo campo volta com o TRECHO de origem e a confiança; o que não
 *   foi encontrado simplesmente não vem, e a tela pede para preencher.
 * - **Divergência vira AVISO, não escolha silenciosa**: o contrato da MORADA traz, no bloco de
 *   assinatura, o CNPJ de OUTRO parceiro (modelo copiado); a leitura usa o do preâmbulo e avisa.
 * - O vocabulário de CNPJ/estado/grupo/validação é o de `shared/repasses.ts` — nada duplicado.
 */
import { corrigirDiaIso, ehDiaIso } from "./datas";
import {
  CNPJS_OPENDESK,
  cnpjValido,
  ehCnpjDaOpenDesk,
  formatarCnpj,
  MENSAGEM_CNPJ_INVALIDO,
  soDigitos,
  type Estado,
  type Grupo,
} from "./repasses";

export type Confianca = "alta" | "media" | "baixa";

export interface CampoExtraido<T> {
  valor: T;
  /** O pedaço do PDF de onde o valor saiu — é o que a pessoa confere. */
  trecho: string;
  confianca: Confianca;
}

export interface TaxaExtraida {
  categoria: string;
  percentual: number;
}

export interface ExtracaoContrato {
  /** O PDF tem texto? Escaneado (imagem) não tem, e aí nada é sugerido. */
  temTexto: boolean;
  parceiro?: CampoExtraido<string>;
  cnpj?: CampoExtraido<string>;
  estado?: CampoExtraido<Estado>;
  grupo?: CampoExtraido<Grupo>;
  vigenciaInicio?: CampoExtraido<string>;
  vigenciaFim?: CampoExtraido<string>;
  gatilhoMensal?: CampoExtraido<number>;
  taxas?: CampoExtraido<TaxaExtraida[]>;
  /** Do anexo: "RAZÃO SOCIAL — CNPJ — CIDADE/UF". */
  filiais?: CampoExtraido<string[]>;
  observacoes?: CampoExtraido<string>;
  /** O que a pessoa precisa saber antes de confirmar (divergências, datas corrigidas…). */
  alertas: string[];
}

/** Menos que isto de texto útil = PDF escaneado (o rodapé de assinatura eletrônica sozinho passa disso). */
const MINIMO_DE_TEXTO = 200;

const RE_CNPJ = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g;
const RE_DATA_BR = /(\d{2})\/(\d{2})\/(\d{4})/;

const UFS = new Set([
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR",
  "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
]);

/**
 * Religa o CNPJ que o PDF quebrou entre duas linhas: `"93.541.436/0001-" + "21"` vira
 * `"93.541.436/0001-21"`. Medido no contrato da SERENA (set/2026): o preâmbulo e o bloco de
 * assinatura da OpenDesk quebram exatamente assim, e sem religar a leitura não achava nem o parceiro.
 */
export function juntarCnpjsQuebrados(texto: string): string {
  return texto.replace(
    /(\d{2})\.\s*(\d{3})\.\s*(\d{3})\s*\/\s*(\d{4})\s*-\s*(\d{2})(?!\d)/g,
    "$1.$2.$3/$4-$5",
  );
}

/** Para comparar razão social: sem acento, caixa, pontuação e espaço duplo. */
const chaveDoNome = (nome: string) =>
  nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

export interface LinhaDoAnexo {
  razaoSocial: string;
  cnpj: string;
  cidade: string;
  uf: string | null;
  /** A linha como veio, para mostrar de onde saiu. */
  origem: string;
}

/**
 * A tabela do ANEXO ("Relação de CNPJs que farão parte desta negociação": CÓDIGO · RAZÃO SOCIAL ·
 * CNPJ · CIDADE · UF). É de onde saem as FILIAIS — e, no contrato da SERENA, o CNPJ CERTO do
 * parceiro, que o preâmbulo trazia com dígitos trocados.
 *
 * O PDF quebra célula comprida em mais de uma linha, CENTRALIZADA na vertical: "SÃO CRISTÓVÃO DO"
 * e "SC" aparecem ANTES da linha do CNPJ, e "SUL" depois dele, na mesma linha. Por isso as linhas
 * sem CNPJ são guardadas e juntadas à próxima linha que tem.
 */
export function lerAnexo(linhas: string[]): LinhaDoAnexo[] {
  const inicio = linhas.findIndex((l) => /^ANEXO\b/i.test(l) || /rela[çc][ãa]o de cnpjs/i.test(l));
  if (inicio < 0) return [];
  const saida: LinhaDoAnexo[] = [];
  let pendentes: string[] = [];
  for (const linha of linhas.slice(inicio + 1)) {
    if (/raz[ãa]o social|rela[çc][ãa]o de cnpjs/i.test(linha)) continue; // cabeçalho da tabela
    const m = /^(?:\d+\s+)?(.+?)\s+(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})\s*(.*)$/.exec(linha);
    if (!m) {
      pendentes.push(linha);
      continue;
    }
    const palavras = [...pendentes, m[3]].join(" ").trim().split(/\s+/).filter(Boolean);
    const uf = palavras.find((p) => UFS.has(p)) ?? null;
    const cidade = palavras.filter((p, i) => !(p === uf && i === palavras.indexOf(uf))).join(" ");
    saida.push({
      razaoSocial: limparNome(m[1]),
      cnpj: m[2],
      cidade,
      uf,
      origem: trecho([...pendentes, linha].join(" "), 120),
    });
    pendentes = [];
  }
  return saida;
}

const textoDaFilial = (l: LinhaDoAnexo) =>
  [l.razaoSocial, formatarCnpj(l.cnpj), [l.cidade, l.uf].filter(Boolean).join("/")].filter(Boolean).join(" — ");

/* ────────────────────────────── utilitários ────────────────────────────── */

/** `"150.000,00"` → 150000. */
export function valorBr(texto: string): number | null {
  const limpo = texto.replace(/[R$\s]/g, "").replace(/\./g, "").replace(",", ".");
  const n = Number(limpo);
  return limpo !== "" && Number.isFinite(n) ? n : null;
}

/** `"31/06/2026"` → `{ dia: "2026-06-30", corrigida: true }` (o dia estourado vai ao fim do mês). */
function diaDoTextoBr(texto: string): { dia: string; corrigida: boolean } | null {
  const m = RE_DATA_BR.exec(texto);
  if (!m) return null;
  const bruto = `${m[3]}-${m[2]}-${m[1]}`;
  const dia = corrigirDiaIso(bruto);
  return ehDiaIso(dia) ? { dia, corrigida: dia !== bruto } : null;
}

const brDoDia = (dia: string) => `${dia.slice(8)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

/** Trecho curto para exibir: sem quebra, no máximo `max` caracteres. */
function trecho(texto: string, max = 160): string {
  const t = texto.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Nome como veio, sem espaço solto antes de vírgula e sem pontuação pendurada. */
function limparNome(nome: string): string {
  return nome
    .replace(/\s+/g, " ")
    .replace(/\s+,/g, ",")
    .replace(/^[\s,.;:–-]+|[\s,.;:–-]+$/g, "")
    .trim();
}

/* ────────────────────────────── campos ────────────────────────────── */

function lerParceiro(corrido: string, nomeArquivo: string, anexo: LinhaDoAnexo[], x: ExtracaoContrato) {
  /* "Que fazem de um lado, REDEFAR … LTDA , CNPJ 91.226.199/0001-26" ou "… LTDA, 09.403.284/0004-84" */
  const m = /de um lado,\s*(.+?)\s*,?\s*(?:inscrit[ao] no\s+)?(?:CNPJ\s*(?:\/MF)?\s*(?:n[º°o]\.?)?\s*[:.]?\s*)?(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/i.exec(
    corrido,
  );
  if (m && !ehCnpjDaOpenDesk(m[2])) {
    x.parceiro = { valor: limparNome(m[1]), trecho: trecho(m[0]), confianca: "alta" };
    if (cnpjValido(m[2])) {
      x.cnpj = { valor: formatarCnpj(m[2]), trecho: trecho(m[0]), confianca: "alta" };
    } else {
      /* O CNPJ do preâmbulo não existe (dígitos verificadores não conferem) — erro de digitação no
         próprio contrato. Se o anexo traz a MESMA razão social com um CNPJ válido, é esse. */
      const doAnexo = anexo.find(
        (l) => chaveDoNome(l.razaoSocial) === chaveDoNome(m[1]) && cnpjValido(l.cnpj),
      );
      if (doAnexo) {
        x.cnpj = { valor: formatarCnpj(doAnexo.cnpj), trecho: `Anexo: ${doAnexo.origem}`, confianca: "media" };
        x.alertas.push(
          `${MENSAGEM_CNPJ_INVALIDO} O contrato traz ${m[2]} (dígitos trocados); no anexo, a mesma ` +
            `razão social aparece com ${formatarCnpj(doAnexo.cnpj)}, que confere — usei esse.`,
        );
      } else {
        x.alertas.push(
          `${MENSAGEM_CNPJ_INVALIDO} O contrato traz ${m[2]}, que não confere nos dígitos verificadores ` +
            `(provável erro de digitação no próprio contrato).`,
        );
      }
    }
  } else {
    /* Fora do modelo: o nome do arquivo costuma trazer a razão social ("CONTRATO - F Q MORADA LTDA"). */
    const doArquivo = nomeArquivo
      .replace(/\.pdf$/i, "")
      .split(/\s+-\s+/)
      .map((s) => s.replace(/\[.*?\]/g, "").trim())
      .find((s) => /\b(LTDA|S\/?A|EIRELI|EPP|ME)\b/i.test(s));
    if (doArquivo) {
      x.parceiro = { valor: limparNome(doArquivo), trecho: `Nome do arquivo: ${nomeArquivo}`, confianca: "baixa" };
    }
  }

  /* Outros CNPJs de terceiros no documento (ex.: bloco de assinatura) — não escolhemos, avisamos. */
  /* Os do anexo são as filiais — citados de propósito, não entram no aviso. */
  const doAnexo = new Set(anexo.map((l) => soDigitos(l.cnpj)));
  const outros = Array.from(new Set(corrido.match(RE_CNPJ) ?? []))
    .filter((c) => cnpjValido(c) && !ehCnpjDaOpenDesk(c) && !doAnexo.has(soDigitos(c)))
    .map(formatarCnpj)
    .filter((c) => c !== x.cnpj?.valor);
  if (x.cnpj && outros.length > 0) {
    x.alertas.push(
      `O PDF cita também ${outros.join(", ")} — além de ${x.cnpj.valor}, do preâmbulo. ` +
        `Confira qual é o CNPJ do parceiro (contrato feito a partir de outro costuma trazer o CNPJ antigo).`,
    );
  } else if (!x.cnpj && outros.length === 1) {
    x.cnpj = { valor: outros[0], trecho: `CNPJ encontrado no documento: ${outros[0]}`, confianca: "baixa" };
  }
}

function lerEstado(corrido: string, x: ExtracaoContrato) {
  /* O estabelecimento da OpenDesk que assina decide a região: 0002-72 é SC, 0001-91 é RS. */
  const opendesk = (Object.entries(CNPJS_OPENDESK) as [Estado, string][]).filter(([, cnpj]) =>
    (corrido.match(RE_CNPJ) ?? []).some((c) => soDigitos(c) === cnpj),
  );
  if (opendesk.length === 1) {
    const [estado, cnpj] = opendesk[0];
    x.estado = { valor: estado, trecho: `CNPJ da OpenDesk no contrato: ${formatarCnpj(cnpj)}`, confianca: "alta" };
    return;
  }
  if (opendesk.length > 1) x.alertas.push("O PDF cita os CNPJs da OpenDesk de SC e de RS — confira o estado.");
  /* Senão, a UF da sede do parceiro: "com sede na … – Pomerode - SC". */
  const sede = /com sede na(.{0,160}?)\b(SC|RS)\b/i.exec(corrido);
  if (sede) {
    x.estado = { valor: sede[2].toUpperCase() as Estado, trecho: trecho(sede[0]), confianca: "media" };
  }
}

function lerGrupo(corrido: string, nomeArquivo: string, x: ExtracaoContrato) {
  /* O TEXTO não distingue (os dois modelos falam em "rede" e "associados"); o nome do arquivo sim. */
  if (/associativismo/i.test(nomeArquivo)) {
    x.grupo = { valor: "Associativismo", trecho: `Nome do arquivo: ${nomeArquivo}`, confianca: "alta" };
  } else if (/associativismo/i.test(corrido)) {
    x.grupo = { valor: "Associativismo", trecho: "O texto cita associativismo", confianca: "media" };
  } else {
    x.grupo = {
      valor: "Farmácias",
      trecho: "Nem o arquivo nem o texto citam associativismo",
      confianca: "baixa",
    };
  }
}

function lerVigencia(corrido: string, x: ExtracaoContrato) {
  const m =
    /inicia(?:-se)?\s+em\s+(\d{2}\/\d{2}\/\d{4})\s+e\s+(?:finaliza|termina|encerra)(?:-se)?\s+em\s+(\d{2}\/\d{2}\/\d{4})/i.exec(
      corrido,
    ) ?? /vig[êe]ncia\s+de\s+(\d{2}\/\d{2}\/\d{4})\s+(?:a|at[ée])\s+(\d{2}\/\d{2}\/\d{4})/i.exec(corrido);
  if (m) {
    const ini = diaDoTextoBr(m[1]);
    const fim = diaDoTextoBr(m[2]);
    for (const [campo, lido, bruto] of [
      ["vigenciaInicio", ini, m[1]],
      ["vigenciaFim", fim, m[2]],
    ] as const) {
      if (!lido) continue;
      x[campo] = { valor: lido.dia, trecho: trecho(m[0]), confianca: "alta" };
      if (lido.corrigida) {
        x.alertas.push(`O PDF diz ${bruto}, data que não existe — usei ${brDoDia(lido.dia)}.`);
      }
    }
  }

  /* "a partir do dia 01/04/2025": se não bate com o início da vigência, o modelo foi reaproveitado. */
  const aPartir = /a partir\s+do\s+dia\s+(\d{2}\/\d{2}\/\d{4})/i.exec(corrido);
  const desde = aPartir ? diaDoTextoBr(aPartir[1]) : null;
  if (desde && !x.vigenciaInicio) {
    x.vigenciaInicio = { valor: desde.dia, trecho: trecho(aPartir![0]), confianca: "media" };
  } else if (desde && x.vigenciaInicio && desde.dia !== x.vigenciaInicio.valor) {
    x.alertas.push(
      `A cláusula de fornecimento cita ${aPartir![1]}, mas a vigência começa em ` +
        `${brDoDia(x.vigenciaInicio.valor)} — confira o início.`,
    );
  }
}

/** Linhas da escala de repasse: entre "conforme escala"/"repasse financeiro" e o próximo parágrafo. */
function linhasDaEscala(linhas: string[]): string[] | null {
  const inicio = linhas.findIndex((l) => /conforme\s+(?:a\s+)?escala|repasse\s+financeiro/i.test(l));
  if (inicio < 0) return null;
  /* A frase de abertura pode ocupar 2 linhas ("…REPASSE FINANCEIRO (DEPÓSITO EM / CONTA), … escala:"). */
  let corpo = inicio + 1;
  while (corpo < linhas.length && !/\d\s*%/.test(linhas[corpo]) && corpo - inicio <= 2) corpo++;
  const saida: string[] = [];
  for (let i = corpo; i < linhas.length; i++) {
    if (/^(Par[áa]grafo|Cl[áa]usula|Da\s+Vig|Observa[çc][õo]es)/i.test(linhas[i])) break;
    saida.push(linhas[i]);
  }
  return saida;
}

function lerTaxas(linhas: string[], x: ExtracaoContrato) {
  const escala = linhasDaEscala(linhas);
  if (!escala) return;
  /* Uma faixa pode quebrar em 2 linhas: acumula até aparecer o percentual. */
  const faixas: TaxaExtraida[] = [];
  const trechos: string[] = [];
  let acumulado = "";
  for (const linha of escala) {
    acumulado = `${acumulado} ${linha}`.trim();
    const pct = /(\d+(?:,\d+)?)\s*%/g;
    const achados = Array.from(acumulado.matchAll(pct));
    if (achados.length === 0) continue;
    const ultimo = achados[achados.length - 1];
    /* Limite de repasse ("não poderá exceder a 10%") não é taxa. */
    if (/exceder|limitad|m[áa]xim/i.test(acumulado)) {
      acumulado = "";
      continue;
    }
    /* "Repasse de 4% em Similares, Genéricos…" — a categoria vem DEPOIS do percentual. */
    const depois = /(\d+(?:,\d+)?)\s*%\s+(?:em|sobre|nas?|nos?|para)\s+(.+)$/i.exec(acumulado);
    if (depois) {
      const percentual = Number(depois[1].replace(",", "."));
      const cat = depois[2].replace(/[\s:;,.–-]+$/, "").trim();
      if (cat && percentual >= 0 && percentual <= 100) {
        faixas.push({ categoria: cat.charAt(0).toUpperCase() + cat.slice(1), percentual });
        trechos.push(trecho(acumulado, 80));
      }
      acumulado = "";
      continue;
    }
    const categoria = acumulado
      .slice(0, ultimo.index)
      .replace(/[:;,]?\s*(?:repasse|desconto|bonifica[çc][ãa]o)\s+de\s*$/i, "")
      .replace(/^compras\s+de\s+/i, "")
      .replace(/,(?=[A-Za-zÀ-ÿ])/g, ", ") // "Similares,Maxinutri"; nunca "150.000,00"
      .replace(/[\s:;,.–-]+$/, "")
      .trim();
    const percentual = Number(ultimo[1].replace(",", "."));
    if (categoria && percentual >= 0 && percentual <= 100) {
      faixas.push({ categoria: categoria.charAt(0).toUpperCase() + categoria.slice(1), percentual });
      trechos.push(trecho(acumulado, 80));
    }
    acumulado = "";
  }
  if (faixas.length > 0) {
    x.taxas = { valor: faixas, trecho: trechos.join(" · "), confianca: "alta" };
  }
}

function lerGatilho(corrido: string, x: ExtracaoContrato) {
  /* 1) Valor mensal explícito: "sendo um mínimo de R$20.000,00 por mês" / "compra mínima MENSAL de R$…". */
  const porMes =
    /R\$\s*([\d.]+,\d{2})\s*,?\s*(?:por|ao)\s+m[êe]s/i.exec(corrido) ??
    /m[íi]nim[ao]\s+mensal.{0,40}?R\$\s*([\d.]+,\d{2})/i.exec(corrido);
  if (porMes) {
    const v = valorBr(porMes[1]);
    if (v != null) {
      x.gatilhoMensal = { valor: v, trecho: trecho(porMes[0]), confianca: "alta" };
      return;
    }
  }
  /* 2) Só o trimestral: divide por 3 e avisa. */
  /* `.{0,40}?` e não `[^R]`: com a flag i, `[^R]` exclui também o "r" de "no valor de" (SERENA). */
  const tri = /m[íi]nim[ao]\s+trimestral.{0,40}?R\$\s*([\d.]+,\d{2})/i.exec(corrido);
  if (tri) {
    const v = valorBr(tri[1]);
    if (v != null) {
      x.gatilhoMensal = { valor: Math.round((v / 3) * 100) / 100, trecho: trecho(tri[0]), confianca: "media" };
      x.alertas.push(`O contrato fixa mínimo TRIMESTRAL de R$ ${tri[1]}; o gatilho mensal sugerido é 1/3 disso.`);
      return;
    }
  }
  /* 3) Escala por faixa de compra: o gatilho é a PRIMEIRA faixa (o menor valor que dá repasse). */
  const faixas = Array.from(corrido.matchAll(/compras\s+(?:acima\s+)?de\s+R\$\s*([\d.]+,\d{2})/gi));
  const valores = faixas.map((f) => valorBr(f[1])).filter((v): v is number => v != null);
  if (valores.length > 0) {
    const menor = Math.min(...valores);
    const origem = faixas.find((f) => valorBr(f[1]) === menor)!;
    x.gatilhoMensal = { valor: menor, trecho: `1ª faixa da escala: ${trecho(origem[0])}`, confianca: "media" };
  }
}

function lerObservacoes(corrido: string, x: ExtracaoContrato) {
  const partes: string[] = [];
  const trechos: string[] = [];
  /* Periodicidade do pagamento: "pagamento MENSAL na forma de REPASSE" / "REPASSE FINANCEIRO (…), Trimestral". */
  const periodo =
    /pagamento\s+(mensal|trimestral|semestral|anual)/i.exec(corrido) ??
    /repasse\s+financeiro[^.]{0,60}?\b(mensal|trimestral|semestral|anual)\b/i.exec(corrido);
  const aoFimDoMes = !periodo && /repasse\s+financeiro[^.]{0,80}?\bao\s+final\s+do\s+m[êe]s/i.exec(corrido);
  if (periodo) {
    partes.push(`Pagamento do repasse: ${periodo[1].toLowerCase()}.`);
    trechos.push(trecho(periodo[0], 80));
  } else if (aoFimDoMes) {
    partes.push("Pagamento do repasse: mensal (ao final do mês).");
    trechos.push(trecho(aoFimDoMes[0], 80));
  }
  /* Base de cálculo: "Para efeito de pagamento de repasse será(ão) considerad(o/as) apenas …". */
  const base = /para efeito de pagamento de repasse\s+((?:ser[áa]|ser[ãa]o)\s+considerad[oa]s?\s+[^.]+)\./i.exec(
    corrido,
  );
  if (base) {
    partes.push(`Base: ${base[1].replace(/\s+,/g, ",").replace(/\s+/g, " ").trim()}.`);
    trechos.push(trecho(base[0], 80));
  }
  /* Bloco "OBSERVAÇÕES IMPORTANTES" (limites, valor total do contrato…) vai como veio. */
  const importantes = /observa[çc][õo]es importantes\s+(.+?)\s+(?=par[áa]grafo|cl[áa]usula|da vig)/i.exec(corrido);
  if (importantes) {
    partes.push(`Observações do contrato: ${importantes[1].replace(/\s+([.,])/g, "$1").trim()}`);
    trechos.push(trecho(importantes[0], 80));
  }
  if (partes.length > 0) {
    x.observacoes = { valor: partes.join("\n"), trecho: trechos.join(" · "), confianca: "media" };
  }
}

const contarLinhas = (n: number) => (n === 1 ? "1 linha" : `${n} linhas`);

/* ────────────────────────────── entrada ────────────────────────────── */

/**
 * Sugestão de preenchimento a partir do texto do PDF. `linhas` na ordem de leitura (página a
 * página, de cima para baixo), como `textoDoPdf` devolve.
 */
export function extrairCamposDoContrato(linhas: string[], nomeArquivo: string): ExtracaoContrato {
  const limpas = linhas.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const corrido = juntarCnpjsQuebrados(limpas.join(" "));
  const anexo = lerAnexo(limpas);
  const x: ExtracaoContrato = {
    temTexto: corrido.replace(/\s/g, "").length >= MINIMO_DE_TEXTO,
    alertas: [],
  };
  if (!x.temTexto) {
    x.alertas.push(
      "Este PDF não tem texto legível (provavelmente foi escaneado como imagem) — preencha os campos à mão.",
    );
    return x;
  }

  lerParceiro(corrido, nomeArquivo, anexo, x);
  lerEstado(corrido, x);
  lerGrupo(corrido, nomeArquivo, x);
  lerVigencia(corrido, x);
  lerGatilho(corrido, x);
  lerTaxas(limpas, x);
  lerObservacoes(corrido, x);

  if (anexo.length > 0) {
    x.filiais = {
      valor: anexo.map(textoDaFilial),
      trecho: `Anexo: ${contarLinhas(anexo.length)} com CNPJ`,
      confianca: "alta",
    };
    const invalidos = anexo.filter((l) => !cnpjValido(l.cnpj)).map((l) => `${l.razaoSocial} (${l.cnpj})`);
    if (invalidos.length > 0) {
      x.alertas.push(`No anexo, CNPJ que não confere nos dígitos verificadores: ${invalidos.join("; ")}.`);
    }
  } else if (/\banexo\b/i.test(corrido)) {
    /* Anexo citado e nenhuma linha lida: é imagem (escaneado) — as filiais ficam à mão. */
    x.alertas.push("O contrato cita um anexo, mas ele não tem texto legível (imagem) — cadastre as filiais à mão.");
  }
  return x;
}
