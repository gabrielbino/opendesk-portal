import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  permissoesEfetivas,
  subtrairPermissoes,
  unirPermissoes,
} from "../shared/permissoesEfetivas";
import { alternarAcao, alternarHub, alternarModulo, normalizarAcessos } from "../shared/gruposPermissao";
import { MODULES, findPermissionGroup, hasPermission, parsePermissions } from "../shared/permissions";

const TUDO = { create: true, read: true, update: true, delete: true };
const SO_LER = { create: false, read: true, update: false, delete: false };
const SO_EXCLUIR = { create: false, read: false, update: false, delete: true };

describe("Permissão efetiva — grupo como referência viva", () => {
  it("soma o que o grupo dá com o que foi dado a dedo", () => {
    const e = permissoesEfetivas(
      { [MODULES.RUPTURAS]: SO_LER },
      { [MODULES.SUPORTE]: TUDO },
    );
    expect(e[MODULES.SUPORTE]).toEqual(TUDO);
    expect(e[MODULES.RUPTURAS]).toEqual(SO_LER);
  });

  /**
   * TRAVA: a união é por AÇÃO, nunca por módulo.
   *
   * A mescla antiga era `{...grupo, ...individual}`, e em JS isso SUBSTITUI o módulo inteiro.
   * Resultado: conceder "Excluir" a dedo num módulo apagava o "Ler/Criar/Editar" que a pessoa tinha
   * pelo grupo — o gesto de DAR acesso tirava acesso, e a tela não dizia nada. O modo de falhar é
   * silencioso e ao contrário da intenção, que é o pior par possível.
   */
  it("conceder uma ação não apaga as que vêm do grupo", () => {
    const e = permissoesEfetivas(
      { [MODULES.SUPORTE]: SO_EXCLUIR },
      { [MODULES.SUPORTE]: { create: true, read: true, update: true, delete: false } },
    );
    expect(e[MODULES.SUPORTE]).toEqual(TUDO);
  });

  it("sem grupo, vale só o individual", () => {
    const e = permissoesEfetivas({ [MODULES.PESCADOR]: SO_LER }, null);
    expect(e[MODULES.PESCADOR]).toEqual(SO_LER);
    expect(e[MODULES.SUPORTE]).toBeUndefined();
  });

  it("enxerga nome antigo de módulo dos dois lados", () => {
    const e = permissoesEfetivas({ diretoria_cortes_bi: true }, { diretoria_vendas_bi: true });
    expect(e[MODULES.INDICADORES_CORTES_BI]?.read).toBe(true);
    expect(e[MODULES.INDICADORES_VENDAS_BI]?.read).toBe(true);
  });

  /**
   * TRAVA: o que se grava no usuário é o DELTA sobre o grupo.
   *
   * Gravar o conjunto inteiro congelaria o grupo no instante do salvamento: tirar um módulo do
   * grupo depois não tiraria de ninguém que já estava nele, porque a cópia individual seguiria
   * concedendo. O admin revogaria o acesso, a tela confirmaria, e o acesso continuaria valendo.
   */
  it("subtrair deixa só o excedente", () => {
    const delta = subtrairPermissoes(
      parsePermissions({ [MODULES.SUPORTE]: TUDO, [MODULES.RUPTURAS]: SO_LER }),
      parsePermissions({ [MODULES.SUPORTE]: TUDO }),
    );
    expect(delta[MODULES.SUPORTE]).toBeUndefined();
    expect(delta[MODULES.RUPTURAS]).toEqual(SO_LER);
  });

  it("quem está em dia com o grupo fica sem nada gravado", () => {
    const grupo = { [MODULES.SUPORTE]: TUDO, [MODULES.PESCADOR]: SO_LER };
    expect(subtrairPermissoes(parsePermissions(grupo), parsePermissions(grupo))).toEqual({});
  });

  /** Ida e volta: o delta somado ao grupo reconstrói exatamente o efetivo. */
  it("delta + grupo = efetivo", () => {
    const grupo = parsePermissions({ [MODULES.SUPORTE]: { ...TUDO, delete: false } });
    const efetivo = parsePermissions({ [MODULES.SUPORTE]: TUDO, [MODULES.RUPTURAS]: SO_LER });
    const delta = subtrairPermissoes(efetivo, grupo);
    expect(unirPermissoes(grupo, delta)).toEqual(efetivo);
  });

  /**
   * TRAVA de fonte: a mescla NÃO pode voltar ao `auth.me`.
   *
   * Era ela que criava duas respostas para a mesma pergunta — o endpoint que monta a tela mesclava
   * o grupo, o middleware que protege cada chamada não. Agora quem resolve é o contexto, uma vez
   * por requisição, e os dois leem o MESMO objeto. Uma mescla local aqui voltaria a divergir em
   * silêncio no dia em que as duas contas discordassem.
   */
  it("auth.me não mescla nada por conta própria", () => {
    const fonte = readFileSync(join(__dirname, "routers.ts"), "utf8");
    const trecho = fonte.slice(
      fonte.indexOf("me: publicProcedure"),
      fonte.indexOf("logout: publicProcedure"),
    );
    expect(trecho).not.toMatch(/getPermissionGroupById|mergedPermissions|\.\.\.groupPerms/);
    expect(trecho).toContain("sanitizeUser(ctx.user)");
  });

  /**
   * TRAVA de fonte: o contexto resolve a permissão efetiva.
   *
   * Se esta chamada sumir, tudo continua "funcionando": o login entra, a tela desenha, e o portal
   * simplesmente para de enxergar o que vem do grupo — 55 pessoas perdem acesso de uma vez, sem
   * nenhum erro em lugar nenhum.
   */
  it("o contexto aplica a permissão efetiva", () => {
    const fonte = readFileSync(join(__dirname, "_core", "context.ts"), "utf8");
    /* A CHAMADA, não o import: deixar o import e apagar a linha que usa é exatamente o formato de
       um "limpei isso aqui" mal dado, e o import sozinho passaria de graça num `toContain`. */
    expect(fonte).toMatch(/user\s*=\s*await\s+comPermissoesEfetivas\(\s*user\s*\)/);
  });

  /**
   * TRAVA de fonte: a cópia-na-atribuição não pode voltar.
   *
   * `assignGroupToUser` e as funções de "sincronizar" copiavam as permissões do grupo para dentro
   * da linha do usuário. Com o grupo vivo, essa cópia é exatamente o que impede a revogação de
   * funcionar — e ela é fácil de reintroduzir por parecer "manter em dia".
   */
  it("atribuir grupo não copia permissões", () => {
    const fonte = readFileSync(join(__dirname, "db.ts"), "utf8");
    const trecho = fonte.slice(
      fonte.indexOf("export async function assignGroupToUser"),
      fonte.indexOf("// ============ DEPARTMENT QUERIES ============"),
    );
    expect(trecho).not.toContain("permissions:");
    expect(fonte).not.toContain("syncAllUsersInGroup");
    expect(fonte).not.toContain("syncUserPermissionsFromGroup");
  });
});

describe("Edição de acessos — o piso do grupo", () => {
  const grupo = normalizarAcessos({ [MODULES.SUPORTE]: SO_LER });
  const efetivo = normalizarAcessos({ [MODULES.SUPORTE]: SO_LER });

  /**
   * TRAVA: nenhum caminho da tela consegue descer abaixo do que o grupo concede.
   *
   * A caixinha do que vem do grupo é `disabled`, mas isso é pintura. O piso mora na REGRA pura
   * porque há três caminhos até ela (a ação, o módulo, o hub) e basta um esquecer o `disabled`
   * para a tela voltar a oferecer um gesto que não obedece — a pessoa desmarca, salva, e na
   * próxima abertura está marcado de novo.
   */
  it("desmarcar uma ação do grupo não tem efeito", () => {
    const depois = alternarAcao(efetivo, MODULES.SUPORTE, "read", grupo);
    expect(depois[MODULES.SUPORTE].read).toBe(true);
  });

  it("desligar o módulo não tira o que vem do grupo", () => {
    const depois = alternarModulo(efetivo, MODULES.SUPORTE, grupo);
    expect(depois[MODULES.SUPORTE].read).toBe(true);
  });

  it("desmarcar o hub inteiro não tira o que vem do grupo", () => {
    const suporte = findPermissionGroup("Suporte")!;
    const tudoLigado = alternarHub(efetivo, suporte, grupo);
    const desligando = alternarHub(tudoLigado, suporte, grupo);
    expect(desligando[MODULES.SUPORTE].read).toBe(true);
  });

  it("o que NÃO vem do grupo continua editável", () => {
    const comExtra = alternarAcao(efetivo, MODULES.SUPORTE, "create", grupo);
    expect(comExtra[MODULES.SUPORTE].create).toBe(true);
    const semExtra = alternarAcao(comExtra, MODULES.SUPORTE, "create", grupo);
    expect(semExtra[MODULES.SUPORTE].create).toBe(false);
    /* e o do grupo segue intocado */
    expect(semExtra[MODULES.SUPORTE].read).toBe(true);
  });

  it("sem base, tudo é editável (é o formulário do próprio grupo)", () => {
    const depois = alternarAcao(efetivo, MODULES.SUPORTE, "read");
    expect(depois[MODULES.SUPORTE].read).toBe(false);
  });
});

describe("Permissão efetiva — o que o servidor de fato confere", () => {
  it("o gate lê a efetiva, então o grupo libera o módulo", () => {
    const efetiva = permissoesEfetivas(null, { [MODULES.RUPTURAS]: SO_LER });
    const usuario = { role: "user", permissions: efetiva };
    expect(hasPermission(usuario, MODULES.RUPTURAS, "read")).toBe(true);
    expect(hasPermission(usuario, MODULES.RUPTURAS, "delete")).toBe(false);
    expect(hasPermission(usuario, MODULES.SUPORTE, "read")).toBe(false);
  });
});

describe("O que as telas PROMETEM tem de bater com o modelo", () => {
  const ler = (p: string) => readFileSync(join(__dirname, "..", "client", "src", p), "utf8");

  const TELAS = [
    "pages/PermissionGroupsManagement.tsx",
    "pages/UserManagement.tsx",
    "components/PermissionsDialog.tsx",
    "components/permissoes/RegrasDeAcesso.tsx",
  ];

  /**
   * TRAVA: o vocabulário da cópia-na-atribuição não pode sobreviver nos textos.
   *
   * Esta é a regressão que de fato aconteceu. Quando o grupo virou referência viva, o CÓDIGO mudou
   * e as modais de confirmação continuaram dizendo o contrário — "as permissões já copiadas para
   * eles continuam valendo" ao excluir um grupo (agora elas caem) e "as permissões atuais
   * continuam como estão" ao tirar alguém do grupo (agora ela perde o bloco do grupo).
   *
   * O modo de falhar é o pior possível para uma tela de permissão: o admin lê a frase, confirma
   * acreditando nela, e o efeito é o oposto. Nada quebra, nenhum teste de comportamento reclama —
   * só o acesso de alguém muda de um jeito que ninguém pediu.
   */
  it("nenhuma tela promete que a permissão é copiada ou sobrevive", () => {
    /* Frases do modelo ANTIGO. Não é censura de palavra: cada uma descreve a cópia. */
    const PROIBIDAS = [
      /permiss[õo]es j[áa] copiadas/i,
      /permiss[õo]es atuais continuam/i,
      /substituem as de agora/i,
      /sincroniz\w* (as )?permiss/i,
    ];

    for (const tela of TELAS) {
      const fonte = ler(tela);
      for (const frase of PROIBIDAS) {
        expect(fonte, `${tela} descreve o modelo antigo: ${frase}`).not.toMatch(frase);
      }
    }
  });

  /**
   * TRAVA: as duas telas que concedem acesso oferecem as regras.
   *
   * O botão sumir de uma delas não quebra nada — a tela funciona igual. Só que o único lugar onde
   * o modelo está explicado para quem administra deixa de estar ao alcance na hora em que a
   * decisão é tomada, e a explicação volta a viver só num doc que ninguém abre nesse momento.
   */
  it("grupos e usuários abrem a MESMA modal de regras", () => {
    for (const tela of ["pages/PermissionGroupsManagement.tsx", "pages/UserManagement.tsx"]) {
      expect(ler(tela), tela).toContain("<RegrasDeAcesso");
    }
  });

  /**
   * TRAVA: a modal de acessos avisa que o que vem do grupo não se edita ali.
   *
   * Sem o aviso, um checkbox marcado e desabilitado parece defeito da tela, não regra do sistema —
   * e o admin vai procurar o bug em vez de ir editar o grupo.
   */
  it("a modal de acessos explica o cadeado do grupo", () => {
    const fonte = ler("components/PermissionsDialog.tsx");
    expect(fonte).toMatch(/travado/i);
    expect(fonte).toContain("rotuloDaBase");
  });
});
