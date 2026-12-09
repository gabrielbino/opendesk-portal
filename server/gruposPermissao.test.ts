import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  alternarAcao,
  alternarHub,
  alternarModulo,
  contarAcoes,
  contarModulos,
  estadoDoHub,
  folhasConcedidas,
  grupoInicial,
  normalizarAcessos,
  resumirGrupo,
  siglasDeAcoes,
} from "../shared/gruposPermissao";
import {
  MODULES,
  PERMISSION_TREE,
  collectLeafModules,
  findPermissionGroup,
  parsePermissions,
} from "../shared/permissions";

const TUDO = { create: true, read: true, update: true, delete: true };
const SO_LER = { create: false, read: true, update: false, delete: false };

describe("Grupos de permissão — qual grupo o usuário novo herda", () => {
  const grupos = [
    { id: 1, name: "ADMIN", isDefault: false },
    { id: 2, name: "Standard", isDefault: true },
    { id: 3, name: "Comercial", isDefault: false },
  ];

  it("usa o grupo escolhido quando há escolha", () => {
    expect(grupoInicial(grupos, 3)?.name).toBe("Comercial");
  });

  it("cai no grupo padrão quando ninguém escolheu", () => {
    expect(grupoInicial(grupos)?.name).toBe("Standard");
    expect(grupoInicial(grupos, null)?.name).toBe("Standard");
  });

  /**
   * TRAVA: sem padrão marcado a resposta é `null` — NUNCA "o primeiro da lista".
   *
   * O modo de falhar é catastrófico e silencioso. Os grupos chegam ordenados por nome, e o
   * primeiro da lista em produção é o **ADMIN** (medido: 25 módulos concedidos). Um `?? grupos[0]`
   * escrito por conveniência daria acesso administrativo a toda pessoa que se cadastrasse sozinha
   * com um e-mail do domínio — e a tela não mostraria erro nenhum, porque o cadastro funcionaria
   * perfeitamente.
   */
  it("sem grupo padrão não inventa um: devolve null", () => {
    const semPadrao = grupos.map((g) => ({ ...g, isDefault: false }));
    expect(grupoInicial(semPadrao)).toBeNull();
    expect(grupoInicial([])).toBeNull();
  });

  it("id inexistente não cai no padrão por acidente", () => {
    /* Escolher explicitamente um grupo que sumiu é erro de quem chamou, não convite ao padrão. */
    expect(grupoInicial(grupos, 999)).toBeNull();
  });

  /**
   * TRAVA de fonte: o cadastro por e-mail precisa continuar aplicando o grupo padrão.
   *
   * Sumir com esta linha não quebra nada visível — o cadastro conclui, a pessoa entra, e o portal
   * abre vazio. É indistinguível de "nenhum admin marcou um padrão", então ninguém investiga.
   */
  it("confirmarCadastro aplica o grupo padrão ao criar a conta", () => {
    const fonte = readFileSync(join(__dirname, "routers.ts"), "utf8");
    const trecho = fonte.slice(
      fonte.indexOf("confirmarCadastro: publicProcedure"),
      fonte.indexOf("pedirRecuperacao: publicProcedure"),
    );
    expect(trecho).toContain("grupoInicial(");
    expect(trecho).toMatch(/createUser\(\{[\s\S]*?grupo,/);
  });
});

describe("Grupos de permissão — resumo do cartão", () => {
  it("conta módulos e ações", () => {
    const p = parsePermissions({ [MODULES.SUPORTE]: TUDO, [MODULES.RUPTURAS]: SO_LER });
    expect(contarModulos(p)).toBe(2);
    expect(contarAcoes(p)).toBe(5);
  });

  it("siglas saem na ordem da legenda (L C E X)", () => {
    expect(siglasDeAcoes(TUDO)).toBe("LCEX");
    expect(siglasDeAcoes({ create: true, read: true, update: false, delete: false })).toBe("LC");
    expect(siglasDeAcoes({ create: false, read: false, update: false, delete: false })).toBe("");
    expect(siglasDeAcoes(undefined)).toBe("");
  });

  /**
   * TRAVA: o resumo lista só as áreas com ALGUMA folha concedida.
   *
   * É a razão de o resumo existir. A versão anterior da tela desenhava a árvore inteira dentro de
   * cada cartão, com o não concedido em cinza — então cada módulo novo do portal deixava os 14
   * cartões mais altos de uma vez. Se uma área com zero concedidas voltar à lista, o cartão volta a
   * crescer junto com o catálogo, e o painel volta ao problema que motivou o redesenho.
   */
  it("não lista área sem nada concedido", () => {
    const resumo = resumirGrupo({ [MODULES.SUPORTE]: SO_LER });
    expect(resumo.areas).toEqual([{ label: "Suporte", concedidas: 1, total: 3 }]);
    expect(resumo.areas.every((a) => a.concedidas > 0)).toBe(true);
    /* O denominador é o catálogo inteiro, para a tela poder dizer "1 de N áreas". */
    expect(resumo.totalAreas).toBe(PERMISSION_TREE.length);
  });

  it("grupo vazio não tem área nenhuma", () => {
    expect(resumirGrupo({}).areas).toHaveLength(0);
    expect(resumirGrupo(null).areas).toHaveLength(0);
    expect(resumirGrupo([]).modulos).toBe(0);
  });

  /**
   * TRAVA: o resumo enxerga chave ANTIGA de módulo renomeado.
   *
   * `diretoria_cortes_bi` virou `indicadores_cortes_bi` em jul/2026, e os grants gravados antes
   * disso seguem com o nome velho no banco. As duas cópias que a tela e o `PermissionsDialog`
   * tinham da conversão NÃO traduziam o legado: o módulo aparecia desmarcado para quem o tinha, e
   * salvar a tela o apagava — perda de acesso sem nenhum erro. Ler pelo `parsePermissions` do
   * shared é o que fecha isso.
   */
  it("conta grant gravado com o nome antigo do módulo", () => {
    const resumo = resumirGrupo({ diretoria_cortes_bi: true });
    expect(resumo.modulos).toBe(1);
    expect(resumo.areas.map((a) => a.label)).toEqual(["Indicadores"]);
    expect(folhasConcedidas({ diretoria_cortes_bi: true })[0].label).toBe(
      "Indicadores — Visões Power BI — Cortes",
    );
  });

  it("a folha concedida carrega o caminho inteiro, para não haver dois 'Vendas por Fabricante'", () => {
    const folhas = folhasConcedidas({
      [MODULES.INDICADORES_FABRICANTES_BI]: SO_LER,
      [MODULES.RELATORIOS_VENDAS_FABRICANTE]: SO_LER,
    });
    expect(folhas.map((f) => f.label)).toEqual([
      "Indicadores — Visões Power BI — Vendas por Fabricante",
      "Relatórios — Vendas por Fabricante",
    ]);
  });
});

describe("Edição de acessos — as regras que as duas telas compartilham", () => {
  it("normalizar traz TODOS os módulos preenchidos", () => {
    const a = normalizarAcessos({ [MODULES.SUPORTE]: SO_LER });
    expect(Object.keys(a).sort()).toEqual(Object.values(MODULES).sort());
    expect(a[MODULES.RUPTURAS]).toEqual({
      create: false,
      read: false,
      update: false,
      delete: false,
    });
  });

  /**
   * TRAVA: chave que o formulário não conhece não pode entrar no objeto editado.
   *
   * O formulário manda o objeto INTEIRO de volta no salvamento. Se `normalizarAcessos` copiasse o
   * que veio do banco, uma chave morta (módulo removido do portal, lixo de migração antiga) seria
   * regravada a cada edição e nunca sairia do banco.
   */
  it("descarta chave que não é módulo do portal", () => {
    const a = normalizarAcessos({ modulo_que_nao_existe: true, [MODULES.SUPORTE]: SO_LER });
    expect(a).not.toHaveProperty("modulo_que_nao_existe");
  });

  it("alternar uma ação mexe só nela", () => {
    const antes = normalizarAcessos({ [MODULES.SUPORTE]: SO_LER });
    const depois = alternarAcao(antes, MODULES.SUPORTE, "create");
    expect(depois[MODULES.SUPORTE]).toEqual({
      create: true,
      read: true,
      update: false,
      delete: false,
    });
    /* Imutável: a tela guarda o valor anterior em estado do React. */
    expect(antes[MODULES.SUPORTE].create).toBe(false);
  });

  /**
   * TRAVA: módulo com acesso PARCIAL é DESLIGADO pelo clique, não completado.
   *
   * O checkbox do módulo aparece marcado quando há qualquer ação ligada, e clicar num checkbox
   * marcado desmarca — é o que a caixinha mostra. Completar para as 4 ações concederia
   * silenciosamente Editar e Excluir a quem só tinha Ler, no gesto que a pessoa fez esperando
   * REMOVER acesso. Conceder por engano é o erro caro deste formulário.
   */
  it("módulo com acesso parcial desliga ao ser clicado", () => {
    const antes = normalizarAcessos({ [MODULES.SUPORTE]: SO_LER });
    expect(alternarModulo(antes, MODULES.SUPORTE)[MODULES.SUPORTE]).toEqual({
      create: false,
      read: false,
      update: false,
      delete: false,
    });
  });

  it("módulo zerado liga as quatro ações", () => {
    const antes = normalizarAcessos({});
    expect(alternarModulo(antes, MODULES.SUPORTE)[MODULES.SUPORTE]).toEqual(TUDO);
  });

  it("estado do hub: none / some / all", () => {
    const suporte = findPermissionGroup("Suporte")!;
    const folhas = collectLeafModules(suporte);
    expect(estadoDoHub(normalizarAcessos({}), suporte)).toBe("none");
    expect(estadoDoHub(normalizarAcessos({ [folhas[0]]: SO_LER }), suporte)).toBe("some");
    const todas = Object.fromEntries(folhas.map((m) => [m, TUDO]));
    expect(estadoDoHub(normalizarAcessos(todas), suporte)).toBe("all");
  });

  /**
   * TRAVA: o checkbox do hub alcança TODAS as folhas dele.
   *
   * O rótulo promete "marca todos os submódulos". A tela filtra folhas por busca, e a tentação é
   * fazer o hub agir só sobre o que está visível — aí o MESMO gesto passa a significar coisas
   * diferentes conforme o que estiver digitado, com a tela respondendo normalmente nos dois casos.
   * Por isso a regra é pura e não recebe o filtro: não há como ela consultá-lo.
   */
  it("hub marca e desmarca todas as folhas, inclusive as de sub-hubs", () => {
    const negocios = findPermissionGroup("Gestão de Negócios")!;
    const folhas = collectLeafModules(negocios);
    expect(folhas.length).toBeGreaterThan(5);

    const ligado = alternarHub(normalizarAcessos({}), negocios);
    expect(folhas.every((m) => ligado[m].read)).toBe(true);
    /* Nada fora do hub foi tocado. */
    expect(ligado[MODULES.SUPORTE].read).toBe(false);

    expect(collectLeafModules(negocios).every((m) => !alternarHub(ligado, negocios)[m].read)).toBe(
      true,
    );
  });

  it("hub parcialmente ligado completa em vez de desligar", () => {
    const suporte = findPermissionGroup("Suporte")!;
    const folhas = collectLeafModules(suporte);
    const parcial = normalizarAcessos({ [folhas[0]]: SO_LER });
    const depois = alternarHub(parcial, suporte);
    expect(folhas.every((m) => depois[m].read)).toBe(true);
  });
});
