/**
 * Leitor de XML MÍNIMO — o suficiente para documentos fiscais (NF-e), sem dependência nova.
 *
 * O XML da NF-e é gerado por máquina (ACBr no ERP) e tem forma regular: elementos, atributos,
 * texto com entidades. Este leitor monta a árvore e oferece busca por caminho; não valida schema
 * nem assinatura (quem garante o documento é a Sefaz e o ERP, não o portal).
 *
 * Prefixo de namespace é descartado no nome (`ds:Signature` vira `Signature`): a NF-e não usa
 * prefixo, e casar por nome local é o que torna a busca simples.
 */

export type NoXml = {
  nome: string;
  atributos: Record<string, string>;
  filhos: NoXml[];
  /** Texto direto do elemento (sem o dos filhos), já com as entidades resolvidas. */
  texto: string;
};

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function resolverEntidades(texto: string): string {
  return texto.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (inteira, corpo: string) => {
    if (corpo.startsWith("#x")) return String.fromCodePoint(parseInt(corpo.slice(2), 16));
    if (corpo.startsWith("#")) return String.fromCodePoint(parseInt(corpo.slice(1), 10));
    return ENTIDADES[corpo] ?? inteira;
  });
}

function nomeLocal(nome: string): string {
  const i = nome.indexOf(":");
  return i >= 0 ? nome.slice(i + 1) : nome;
}

const ABERTURA = /^<([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/;
const ATRIBUTO = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function lerAtributos(trecho: string): Record<string, string> {
  const atributos: Record<string, string> = {};
  const re = new RegExp(ATRIBUTO.source, "g");
  for (let a = re.exec(trecho); a; a = re.exec(trecho)) atributos[nomeLocal(a[1])] = resolverEntidades(a[2] ?? a[3] ?? "");
  return atributos;
}

/** Lê o documento e devolve o elemento raiz. Lança em XML malformado. */
export function lerXml(xml: string): NoXml {
  const raiz: NoXml = { nome: "#documento", atributos: {}, filhos: [], texto: "" };
  const pilha: NoXml[] = [raiz];
  let i = 0;

  const pularAte = (fim: string) => {
    const j = xml.indexOf(fim, i);
    if (j < 0) throw new Error(`XML malformado: "${fim}" não encontrado.`);
    i = j + fim.length;
  };

  while (i < xml.length) {
    const atual = pilha[pilha.length - 1];
    if (xml[i] !== "<") {
      const j = xml.indexOf("<", i);
      const fim = j < 0 ? xml.length : j;
      atual.texto += resolverEntidades(xml.slice(i, fim));
      i = fim;
      continue;
    }
    if (xml.startsWith("<?", i)) pularAte("?>");
    else if (xml.startsWith("<!--", i)) pularAte("-->");
    else if (xml.startsWith("<![CDATA[", i)) {
      const j = xml.indexOf("]]>", i);
      if (j < 0) throw new Error('XML malformado: "]]>" não encontrado.');
      atual.texto += xml.slice(i + 9, j);
      i = j + 3;
    } else if (xml.startsWith("<!", i)) pularAte(">");
    else if (xml.startsWith("</", i)) {
      const j = xml.indexOf(">", i);
      if (j < 0) throw new Error("XML malformado: fechamento sem '>'.");
      const nome = nomeLocal(xml.slice(i + 2, j).trim());
      if (pilha.length < 2 || atual.nome !== nome) {
        throw new Error(`XML malformado: </${nome}> fecha <${atual.nome}>.`);
      }
      pilha.pop();
      i = j + 1;
    } else {
      /* A tag termina no primeiro ">" fora de aspas; o recorte até lá é o que a expressão confere. */
      let fim = i + 1;
      let aspas: string | null = null;
      for (; fim < xml.length; fim++) {
        const c = xml[fim];
        if (aspas) {
          if (c === aspas) aspas = null;
        } else if (c === '"' || c === "'") aspas = c;
        else if (c === ">") break;
      }
      const m = ABERTURA.exec(xml.slice(i, fim + 1));
      if (!m) throw new Error(`XML malformado perto da posição ${i}.`);
      const no: NoXml = { nome: nomeLocal(m[1]), atributos: lerAtributos(m[2]), filhos: [], texto: "" };
      atual.filhos.push(no);
      if (!m[3]) pilha.push(no);
      i = fim + 1;
    }
  }
  if (pilha.length !== 1) throw new Error(`XML malformado: <${pilha[pilha.length - 1].nome}> não foi fechado.`);
  const elementos = raiz.filhos;
  if (elementos.length !== 1) throw new Error("XML malformado: o documento precisa de um elemento raiz.");
  return elementos[0];
}

/** O primeiro descendente pelo caminho de nomes (`no(nfe, "ide", "nNF")`), ou `null`. */
export function no(base: NoXml | null | undefined, ...caminho: string[]): NoXml | null {
  let atual: NoXml | null = base ?? null;
  for (const nome of caminho) {
    if (!atual) return null;
    atual = atual.filhos.find((f) => f.nome === nome) ?? null;
  }
  return atual;
}

/** Todos os filhos DIRETOS com o nome. */
export function nos(base: NoXml | null | undefined, nome: string): NoXml[] {
  return base ? base.filhos.filter((f) => f.nome === nome) : [];
}

/** Texto do descendente pelo caminho, sem espaços nas pontas; "" quando não existe. */
export function texto(base: NoXml | null | undefined, ...caminho: string[]): string {
  return (no(base, ...caminho)?.texto ?? "").trim();
}

/** Primeiro descendente com o nome, em qualquer profundidade (busca em largura). */
export function buscar(base: NoXml | null | undefined, nome: string): NoXml | null {
  if (!base) return null;
  const fila = [...base.filhos];
  while (fila.length) {
    const atual = fila.shift()!;
    if (atual.nome === nome) return atual;
    fila.push(...atual.filhos);
  }
  return null;
}
