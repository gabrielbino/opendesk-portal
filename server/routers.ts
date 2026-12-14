import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { notificarAdmins } from "./_core/notification";
import { publicProcedure, protectedProcedure, adminProcedure, router } from "./_core/trpc";
import { z } from "zod";
import * as db from "./db";
import { eq } from "drizzle-orm";

import bcrypt from "bcryptjs";
import * as loginRateLimit from "./loginRateLimit";
import { sdk } from "./_core/sdk";
import { TRPCError } from "@trpc/server";
import { hasModulePermission, hasPermission, parsePermissions, MODULES, ACTIONS } from "@shared/permissions";
import { MAX_IMAGENS_POR_COMENTARIO, motivoParaRecusar } from "@shared/suporteAnexos";
import { alternarFixada } from "@shared/chatRetencao";
import { podeReceberTransferencia } from "@shared/chatOperadores";
import {
  jaAvaliada,
  listarAvaliacoesChat,
  resumoAvaliacoesChat,
} from "./db/chatAvaliacoes";
import { contarNaoLidasDoUsuario, listarConversasDoUsuario } from "./db/chatConversas";
import { transferirAtendimento } from "./db/chatTransferencia";
import {
  avaliarConfirmacao,
  avaliarEnvio,
  codigoBemFormado,
  DOMINIO_CORPORATIVO,
  ehDominioCorporativo,
  expiraEmDe,
  normalizarEmail,
} from "@shared/cadastroVerificacao";
import { codigoConfere, gerarCodigo, hashCodigo } from "./cadastroCodigo";
import {
  getCadastroPendente,
  limparCadastrosExpirados,
  registrarTentativa,
  removerCadastroPendente,
  salvarCadastroPendente,
} from "./db/cadastroPendente";
import { enviarEmail } from "./email";
import {
  mensagemCodigoVerificacao,
  mensagemRecuperacaoSenha,
  mensagemSenhaAlterada,
} from "./emailMensagens";
import { ENV } from "./_core/env";
import { problemaNaSenha } from "@shared/senha";
import { grupoInicial } from "@shared/gruposPermissao";
import { exigirAcessoAoChamado } from "./db/suporteVisibilidade";
import { arquivoDaPasta } from "./rotaAutenticada";
import { invalidarCacheDeGrupos } from "./permissoesEfetivas";
import { subtrairPermissoes } from "@shared/permissoesEfetivas";
import {
  ESCOPO_TOKEN,
  MENSAGEM_NEUTRA,
  avaliarToken,
  baseUrlUtilizavel,
  linkDeRecuperacao,
  avaliarEnvio as avaliarEnvioSenha,
  expiraEmDe as expiraEmSenha,
} from "@shared/recuperacaoSenha";
import { hashDeToken, sortearTokenLongo } from "./tokenDescartavel";
import {
  consumirTokenSenha,
  derrubarSessoesDoUsuario,
  getTokenSenhaDoUsuario,
  getTokenSenhaPorHash,
  limparTokensSenhaExpirados,
  salvarTokenSenha,
} from "./db/senhaToken";

/**
 * Quem pode ATENDER o chat: a permissão **`Suporte → Chat — atendimento`**, e nada além dela.
 *
 * Ponto ÚNICO — 8 checagens do router (fila, aceitar, transferir, encerrar, meus atendimentos,
 * disponibilidade, operadores) e as duas telas leem daqui. Foi essa centralização que tornou a
 * troca abaixo barata; com a regra espalhada, um ponto esquecido faria a tela oferecer o que o
 * servidor recusa.
 *
 * ⚠️ **Duas mudanças, nesta ordem histórica:**
 *
 * 1. era `role === 'admin'` em sete pontos — boa parte do time de suporte não é admin do portal,
 *    então o atendente via o botão e tomava FORBIDDEN ao clicar;
 * 2. virou `SUPORTE` + `Editar` (set/2026), o que resolveu aquilo mas **acoplou duas coisas
 *    diferentes**: quem ganhava permissão para fazer triagem de chamado virava atendente de chat
 *    sem ninguém decidir, e não havia como pôr alguém no chat sem lhe dar poder sobre os chamados.
 *
 * Agora é folha própria na `PERMISSION_TREE`. **`READ` é o gate** — a folha existe para dizer
 * "atende o chat", que é uma capacidade só; ler a fila e pegar um atendimento não são decisões
 * separáveis na prática (quem vê a fila e não pode aceitar só descobre isso no clique, que é
 * exatamente o defeito do item 1). Mesmo desenho das folhas de Power BI, que também usam só `READ`.
 * Se um dia existir "supervisor que observa sem pegar caso", aí sim `UPDATE` ganha significado.
 */
function podeAtenderChat(user: { role: string; permissions?: unknown }): boolean {
  return hasPermission(user, MODULES.SUPORTE_CHAT, ACTIONS.READ);
}

const RECUSA_ATENDIMENTO = "Você não tem permissão para atender o chat de suporte.";

/**
 * **Guarda de acesso a uma conversa do chat.** Só quem participa dela entra — ler ou escrever.
 *
 * 🔒 Até set/2026 nenhum endpoint de `chat` checava isso, nem no router nem no banco: as consultas
 * filtravam apenas por `conversationId`. Qualquer usuário autenticado podia, trocando um número na
 * chamada, **ler a conversa inteira de qualquer atendimento e escrever dentro dela**. O chat carrega
 * print de tela e desabafo de quem pediu ajuda; era isso que estava exposto.
 *
 * ⚠️ **Não há atalho para quem atende.** Ser do suporte não dá acesso a atendimento alheio — quem
 * aceitou vira participante no mesmo instante (`acceptChatFromQueue`), então o caminho legítimo já
 * passa por aqui. Se um dia existir tela de auditoria/histórico para o gestor, ela ganha endpoint
 * próprio com a sua própria regra, em vez de afrouxar esta.
 *
 * `FORBIDDEN` e não `NOT_FOUND`: o id vem de quem já está dentro do fluxo, e mascarar a existência
 * da conversa não protege nada aqui — o que protege é a checagem.
 */
async function assertAcessoConversa(conversationId: number, userId: number) {
  if (!(await db.ehParticipanteDaConversa(conversationId, userId))) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Esta conversa não é sua.",
    });
  }
}
import { requirePermission } from "./permissionMiddleware";
import { gamificationRouter, taskCommentsRouter, taskTemplatesRouter } from "./routers/taskEnhancements";
import { itInventoryRouter } from "./routers/itInventory";
import { inventarioMapaRouter } from "./routers/inventarioMapa";
import { commercialRouter } from "./routers/commercial";
import { superestocadosRouter } from "./routers/superestocados";
import { superestocadosAIRouter } from "./routers/superestocadosAI";
import { rupturasRouter } from "./routers/rupturas";
import { validadesCurtasRouter } from "./routers/validadesCurtas";
import { visaoDonoRouter } from "./routers/visaoDono";
import { monitorRouter } from "./routers/monitor";
import { compradoresRouter } from "./routers/compradores";
import { indicadoresRouter } from "./routers/indicadores";
import { contatosRouter } from "./routers/contatos";
import { perfilRouter } from "./routers/perfil";
import { associativismoRouter } from "./routers/associativismo";
import { pedidosCortadosRouter } from "./routers/pedidosCortados";
import { suporteIndicadoresRouter } from "./routers/suporteIndicadores";
import { filtrosChamadoSchema } from "./routers/filtrosChamadoSchema";
import { intervaloSchema } from "./routers/intervaloSchema";
import {
  ehAutoAtendimento,
  exigeAvaliacao,
  podeConcluir,
  statusAoResolver,
  statusComportaAguardo,
} from "@shared/suporteFluxo";
import { getAvaliacoesPorAtendente } from "./db/suporteIndicadores";
import { monitorArquivosRouter } from "./routers/monitorArquivos";
import { pescadorRouter } from "./routers/pescador";
import { precificadorRouter } from "./routers/precificador";
import { mapaComprasRouter } from "./routers/mapaCompras";
import { relatoriosRouter } from "./routers/relatorios";
import { infraestruturaRouter } from "./routers/infraestrutura";
import { cadastroFiscalRouter } from "./routers/cadastroFiscal";
import { fornecedoresClassificacaoRouter } from "./routers/fornecedoresClassificacao";
import { emailTemplatesRouter } from "./routers/emailTemplates";
import { parcialRouter } from "./routers/parcial";
import { repassesRouter } from "./routers/repasses";
import { adminRouter } from "./routers/admin";
import { subscriptionsRouter } from "./routers/subscriptions";
import { contasClienteRouter } from "./routers/contasCliente";
import { contasDemoPublicas } from "./demo";
// Email service removed - keeping system notifications only

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export const appRouter = router({
  system: systemRouter,
  gamification: gamificationRouter,
  taskComments: taskCommentsRouter,
  taskTemplates: taskTemplatesRouter,
  itInventory: itInventoryRouter,
  inventarioMapa: inventarioMapaRouter,
  commercial: commercialRouter,
  superestocados: superestocadosRouter,
  superestocadosAI: superestocadosAIRouter,
  rupturas: rupturasRouter,
  validadesCurtas: validadesCurtasRouter,
  visaoDono: visaoDonoRouter,
  monitor: monitorRouter,
  compradores: compradoresRouter,
  indicadores: indicadoresRouter,
  contatos: contatosRouter,
  perfil: perfilRouter,
  associativismo: associativismoRouter,
  pedidosCortados: pedidosCortadosRouter,
  suporteIndicadores: suporteIndicadoresRouter,
  monitorArquivos: monitorArquivosRouter,
  pescador: pescadorRouter,
  precificador: precificadorRouter,
  mapaCompras: mapaComprasRouter,
  relatorios: relatoriosRouter,
  infraestrutura: infraestruturaRouter,
  cadastroFiscal: cadastroFiscalRouter,
  fornecedoresClassificacao: fornecedoresClassificacaoRouter,
  emailTemplates: emailTemplatesRouter,
  parcial: parcialRouter,
  repasses: repassesRouter,
  admin: adminRouter,
  subscriptions: subscriptionsRouter,
  contasCliente: contasClienteRouter,

  auth: router({
    /**
     * Quem sou eu e o que posso ver — é desta resposta que sai a navegação do portal.
     *
     * Atenção: **nada de mesclar grupo aqui.** A permissão efetiva (grupo + individual) já vem
     * resolvida do contexto, no mesmo objeto que o `requirePermission` confere. Era exatamente a
     * mescla local que existia neste endpoint — e só nele — que criava a divergência: a tela
     * desenhava os cards do grupo e cada chamada dentro deles voltava FORBIDDEN, porque o
     * middleware lia a coluna crua.
     */
    me: publicProcedure.query(async ({ ctx }) => {
      if (!ctx.user) return null;
      return db.sanitizeUser(ctx.user);
    }),

    /** Contas públicas da demonstração para a tela de login — `null` fora do DEMO_MODE. */
    demo: publicProcedure.query(() => contasDemoPublicas("portal")),
    
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),

    // Internal login with email/password
    login: publicProcedure
      .input(z.object({
        email: z.string().email(),
        password: z.string().min(6),
      }))
      .mutation(async ({ ctx, input }) => {
        // Anti-força-bruta: bloqueio temporário por conta após várias tentativas malsucedidas.
        const bloqueioSeg = loginRateLimit.lockRemainingSeconds(input.email);
        if (bloqueioSeg > 0) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: `Muitas tentativas de login. Aguarde ${bloqueioSeg}s e tente novamente.`,
          });
        }

        const user = await db.getUserByEmail(input.email);

        if (!user || !user.passwordHash) {
          loginRateLimit.recordLoginFailure(input.email);
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Email ou senha inválidos",
          });
        }

        const isValidPassword = await bcrypt.compare(input.password, user.passwordHash);
        if (!isValidPassword) {
          loginRateLimit.recordLoginFailure(input.email);
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Email ou senha inválidos",
          });
        }

        // Senha correta → não é ataque; zera o contador (mesmo que a conta esteja pendente/desabilitada).
        loginRateLimit.recordLoginSuccess(input.email);

        if (user.enabled === false) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Sua conta est\u00e1 desabilitada. Entre em contato com o administrador.",
          });
        }

        // Update last sign in
        await db.updateUserLastSignIn(user.id);

        // Create session token using internal user ID
        /* `tokenVersion` viaja no cookie: redefinir a senha incrementa o número no banco e todo
           cookie emitido antes deixa de ser aceito (ver `authenticateRequest`). */
        const sessionToken = await sdk.createInternalSessionToken(user.id, user.name || "Usuário", {
          tokenVersion: user.tokenVersion ?? 0,
        });
        
        const cookieOptions = getSessionCookieOptions(ctx.req);
        ctx.res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });

        return { success: true, user: db.sanitizeUser(user) };
      }),

    /**
     * ETAPA 1 do cadastro: valida os dados, guarda a pendência e MANDA O CÓDIGO por e-mail.
     *
     * Nenhum usuário é criado aqui — a pendência vive em `sys_cadastro_pendente` até o código ser
     * confirmado (o porquê está no comentário da tabela, em `drizzle/schema.ts`).
     */
    solicitarCadastro: publicProcedure
      .input(z.object({
        name: z.string().min(2),
        email: z.string().email(),
        password: z.string(),
        departmentId: z.number().optional(),
      }))
      .mutation(async ({ input }) => {
        /* Política de senha no shared — a MESMA nas três portas (cadastro, redefinição, perfil). */
        const problemaSenha = problemaNaSenha(input.password);
        if (problemaSenha) throw new TRPCError({ code: "BAD_REQUEST", message: problemaSenha });

        // Auto-cadastro INTERNO restrito ao domínio corporativo. O portal EXTERNO de
        // clientes/fornecedores terá fluxo próprio (validação por CNPJ na base) — não passa por aqui.
        const email = normalizarEmail(input.email);
        if (!ehDominioCorporativo(email)) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: `Cadastro permitido apenas para e-mails @${DOMINIO_CORPORATIVO}.`,
          });
        }

        const existingUser = await db.getUserByEmail(email);
        if (existingUser) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Este email já está cadastrado",
          });
        }

        const agora = Date.now();
        /* Limpeza de carona — ver `limparCadastrosExpirados`: são poucas linhas e evita um cron. */
        await limparCadastrosExpirados(agora);

        const envio = avaliarEnvio(await getCadastroPendente(email), agora);
        if (!envio.pode) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: envio.mensagem });
        }

        const codigo = gerarCodigo();

        /*
          GRAVA ANTES DE ENVIAR, de propósito. A ordem inversa (mandar e só então gravar) seria mais
          gentil num SMTP instável — nada seria consumido numa falha —, mas é justamente ela que
          abriria o vetor de abuso: como o destinatário é escolhido por quem preenche o formulário,
          uma rajada de pedidos passaria pela conferência de limite antes de qualquer um deles
          contar, e a caixa de um colega levaria a rajada inteira. Reservando a vaga primeiro, o
          teto vale de fato. O custo aceito é que uma falha de SMTP cobra a espera de reenvio.
        */
        await salvarCadastroPendente({
          email,
          name: input.name,
          passwordHash: await bcrypt.hash(input.password, 10),
          departmentId: input.departmentId ?? null,
          codigoHash: hashCodigo(email, codigo),
          expiraEm: expiraEmDe(agora),
          ultimoEnvioEm: agora,
          enviosNaJanela: envio.enviosNaJanela,
          janelaEnvioEm: envio.janelaEnvioEm,
        });

        try {
          await enviarEmail(
            await mensagemCodigoVerificacao({ para: email, nome: input.name, codigo }),
          );
        } catch (erro) {
          /*
            Falha de envio DERRUBA o cadastro (ao contrário do `notificarAdmins`, que engole o erro
            porque notificação é efeito colateral). Dizer "enviamos um código" sem ter enviado
            deixaria a pessoa olhando para uma caixa de entrada vazia sem saber que houve falha.
          */
          console.error("[Cadastro] Falha ao enviar código de verificação:", erro);
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Não foi possível enviar o e-mail com o código. Tente novamente em instantes.",
          });
        }

        return { success: true, email };
      }),

    /**
     * ETAPA 2 do cadastro: confere o código e cria o usuário.
     *
     * A conta nasce ATIVA e já com sessão — a aprovação por admin saiu em set/2026, e quem provou
     * ter a caixa corporativa e escolheu a própria senha não tem mais nada a esperar.
     *
     * Atenção: o que ela recebe de acesso é o **grupo padrão**, se houver um marcado. Sem grupo padrão a
     * conta entra com permissão vazia (o portal abre sem nenhum painel) e alguém precisa conceder
     * a dedo — é o aviso que vai para o sino dos admins logo abaixo.
     */
    confirmarCadastro: publicProcedure
      .input(z.object({
        email: z.string().email(),
        codigo: z.string(),
      }))
      .mutation(async ({ ctx, input }) => {
        const email = normalizarEmail(input.email);
        const pendencia = await getCadastroPendente(email);
        if (!pendencia) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Não há cadastro aguardando verificação para este e-mail. Comece de novo.",
          });
        }

        /* Forma errada não gasta tentativa: é engano de digitação, não chute. */
        if (!codigoBemFormado(input.codigo)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Informe o código completo." });
        }

        const decisao = avaliarConfirmacao(
          pendencia,
          codigoConfere(email, input.codigo, pendencia.codigoHash),
          Date.now(),
        );

        if (!decisao.ok) {
          if (decisao.motivo === "incorreto") {
            await registrarTentativa(pendencia.id, pendencia.tentativas);
          }
          throw new TRPCError({ code: "BAD_REQUEST", message: decisao.mensagem });
        }

        /*
          Grupo padrão, se algum admin marcou um. É o que evita que toda conta nova caia num portal
          em branco esperando alguém reparar no sino. Falhar aqui não pode derrubar o cadastro: sem
          grupo padrão, `grupoInicial` devolve null e a conta entra com permissão vazia, que é o
          comportamento anterior.
        */
        const grupo = grupoInicial(await db.getPermissionGroups());

        const user = await db.createUser({
          name: pendencia.name,
          email,
          passwordHash: pendencia.passwordHash,
          departmentId: pendencia.departmentId ?? undefined,
          grupo,
        });
        await removerCadastroPendente(pendencia.id);

        /*
          Avisa os admins no sino — agora para CONCEDER PERMISSÃO, não para aprovar. Esse passou a
          ser o único portão do portal, e é o que o aviso precisa apressar.
          `notificarAdmins` não lança — se o sino falhar, o cadastro se conclui do mesmo jeito.
        */
        await notificarAdmins({
          title: "Novo usuário verificado",
          content: grupo
            ? `${pendencia.name} (${email}) confirmou o e-mail e entrou no portal, no grupo "${grupo.name}". Confira se é o acesso certo para a função dele.`
            : `${pendencia.name} (${email}) confirmou o e-mail e entrou no portal. Ele ainda não tem permissão para nenhum módulo.`,
          actionUrl: "/admin/usuarios",
        });

        /*
          Entrega a sessão na hora. Quem acabou de provar que tem a caixa e escolheu a própria senha
          não deve ser devolvido à tela de login para digitar tudo de novo — e não há mais nada a
          esperar, já que a aprovação saiu.
        */
        if (!user) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Conta criada, mas não foi possível entrar. Faça login com seus dados.",
          });
        }

        const sessionToken = await sdk.createInternalSessionToken(user.id, user.name || "Usuário", {
          tokenVersion: user.tokenVersion ?? 0,
        });
        ctx.res.cookie(COOKIE_NAME, sessionToken, {
          ...getSessionCookieOptions(ctx.req),
          maxAge: ONE_YEAR_MS,
        });

        return {
          success: true,
          message: "Cadastro concluído! Bem-vindo ao portal.",
        };
      }),

    /**
     * Pede o link de redefinição de senha.
     *
     * ⚠️ **Responde a MESMA coisa sempre** — exista a conta ou não, esteja ela liberada ou não,
     * tenha o envio passado no teto ou não. Um formulário público que responde diferente para
     * e-mail existente e inexistente é um **verificador de quem trabalha aqui**: qualquer pessoa
     * testa endereços e monta a lista.
     *
     * 📌 É por isso que nem o "aguarde 60s" sai daqui: essa mensagem só apareceria para conta que
     * existe, e entregaria a resposta que a neutralidade tenta esconder. O custo é o operador
     * legítimo não saber por que o segundo e-mail não chegou — aceitável, porque o primeiro chegou.
     */
    pedirRecuperacao: publicProcedure
      .input(z.object({ email: z.string().email() }))
      .mutation(async ({ input }) => {
        const email = normalizarEmail(input.email);
        const agora = Date.now();
        const neutra = { success: true as const, message: MENSAGEM_NEUTRA };

        await limparTokensSenhaExpirados(agora);

        const user = await db.getUserByEmail(email);
        /* Conta inexistente, não aprovada ou desabilitada: nada é gravado e nada é enviado. */
        if (!user || user.enabled === false) return neutra;

        const envio = avaliarEnvioSenha(await getTokenSenhaDoUsuario(user.id), agora);
        if (!envio.pode) return neutra;

        /*
          ⚠️ GUARDA DO ENDEREÇO, antes de gravar ou enviar qualquer coisa.
          Em set/2026 um `PUBLIC_BASE_URL` quebrado na VM fez o link sair carregando host, porta e
          usuário do SMTP dentro dele — o e-mail chegou bonito, com o segredo dentro, e ninguém
          recebeu erro. Base inválida agora **impede o envio** e vira aviso no sino, em vez de
          virar um endereço plausível.
        */
        if (!baseUrlUtilizavel(ENV.publicBaseUrl)) {
          console.error(
            "[Recuperação] PUBLIC_BASE_URL inválida — envio abortado para não vazar configuração no link.",
          );
          await notificarAdmins({
            title: "Recuperação de senha indisponível",
            content:
              "O endereço público do portal (PUBLIC_BASE_URL) está inválido no .env, então o link de redefinição não pode ser montado com segurança. Nenhum e-mail foi enviado. Corrija a variável e reinicie o serviço.",
            actionUrl: "/admin",
            type: "system",
          });
          return neutra;
        }

        const token = sortearTokenLongo();
        await salvarTokenSenha({
          userId: user.id,
          tokenHash: hashDeToken(ESCOPO_TOKEN, token),
          expiraEm: expiraEmSenha(agora),
          ultimoEnvioEm: agora,
          enviosNaJanela: envio.enviosNaJanela,
          janelaEnvioEm: envio.janelaEnvioEm,
        });

        try {
          await enviarEmail(
            await mensagemRecuperacaoSenha({
              /*
                O destino e o e-mail CADASTRADO (`user.email`), nunca o texto que foi digitado no
                formulario. Na pratica os dois coincidem, porque a conta foi encontrada por esse
                endereco - mas escrever `user.email` torna a garantia estrutural em vez de
                consequencia: quem pede a redefinicao nao escolhe para onde o link vai, e nenhuma
                diferenca de caixa ou normalizacao futura pode abrir uma fresta nisso.
              */
              para: user.email,
              nome: user.name || "",
              link: linkDeRecuperacao(ENV.publicBaseUrl, token),
            }),
          );
        } catch (erro) {
          /*
            ⚠️ Aqui a falha NÃO sobe para a tela, ao contrário do cadastro. Dizer "não foi possível
            enviar" confirmaria que a conta existe — seria o vazamento entrando pela porta dos
            fundos. Em troca, o problema vai para o log E para o sino dos admins, senão um SMTP
            quebrado ficaria invisível para todo mundo.
          */
          console.error("[Recuperação] Falha ao enviar link de redefinição:", erro);
          await notificarAdmins({
            title: "Falha ao enviar e-mail de recuperação de senha",
            content:
              "Um usuário pediu redefinição de senha e o envio falhou. Verifique a configuração de SMTP — enquanto isso, ninguém consegue recuperar a senha sozinho.",
            actionUrl: "/admin/emails",
            type: "system",
          });
        }

        return neutra;
      }),

    /**
     * Confere se um link ainda vale, **sem consumi-lo**.
     *
     * ⚠️ É `query` (leitura) de propósito, e o consumo mora só no `redefinirSenha`. Filtro de
     * segurança corporativo e o próprio Outlook **abrem os links do e-mail sozinhos** para
     * inspecioná-los; se abrir gastasse o token, o antivírus o queimaria antes da pessoa clicar e
     * ela receberia "link inválido" num e-mail recém-chegado.
     */
    validarTokenSenha: publicProcedure
      .input(z.object({ token: z.string().min(1) }))
      .query(async ({ input }) => {
        const linha = await getTokenSenhaPorHash(hashDeToken(ESCOPO_TOKEN, input.token));
        if (!linha) {
          return { valido: false, mensagem: "Link inválido. Peça uma nova redefinição." };
        }
        const r = avaliarToken(linha, Date.now());
        return r.ok ? { valido: true, mensagem: null } : { valido: false, mensagem: r.mensagem };
      }),

    /** Troca a senha usando o link. Consome o token e derruba as sessões abertas. */
    redefinirSenha: publicProcedure
      .input(z.object({ token: z.string().min(1), senha: z.string() }))
      .mutation(async ({ input }) => {
        const problema = problemaNaSenha(input.senha);
        if (problema) throw new TRPCError({ code: "BAD_REQUEST", message: problema });

        const linha = await getTokenSenhaPorHash(hashDeToken(ESCOPO_TOKEN, input.token));
        if (!linha) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Link inválido. Peça uma nova redefinição.",
          });
        }

        const decisao = avaliarToken(linha, Date.now());
        if (!decisao.ok) throw new TRPCError({ code: "BAD_REQUEST", message: decisao.mensagem });

        /* Reivindicação atômica: dois envios simultâneos do formulário leriam o mesmo token livre. */
        if (!(await consumirTokenSenha(linha.id, Date.now()))) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Este link já foi usado. Peça um novo se precisar trocar a senha de novo.",
          });
        }

        const user = await db.getUserById(linha.userId);
        if (!user) throw new TRPCError({ code: "NOT_FOUND", message: "Conta não encontrada." });

        await db.updateUserPassword(user.id, await bcrypt.hash(input.senha, 10));
        /* Derruba TODOS os cookies dele: a redefinição costuma ser resposta a acesso indevido. */
        await derrubarSessoesDoUsuario(user.id);

        try {
          await enviarEmail(
            await mensagemSenhaAlterada({ para: user.email, nome: user.name || "" }),
          );
        } catch (erro) {
          /* A senha JÁ trocou; falhar agora obrigaria a pessoa a repetir algo que deu certo. */
          console.error("[Recuperação] Falha ao avisar sobre a troca de senha:", erro);
        }

        return { success: true, message: "Senha alterada! Entre com a nova senha." };
      }),
  }),

  // ============ USER MANAGEMENT (Admin) ============
  userManagement: router({
    listAll: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Acesso negado" });
      }
      return (await db.getAllUsers()).map(db.sanitizeUser);
    }),

    createUser: protectedProcedure
      .input(z.object({
        name: z.string().min(2),
        email: z.string().email(),
        password: z.string(),
        departmentId: z.number().optional(),
        groupId: z.number().optional(),
        role: z.enum(["user", "admin"]).default("user"),
      }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Acesso negado" });
        }

        /*
          A MESMA política de senha das outras portas. Este endpoint era a QUARTA porta e pedia só
          `min(6)`: um admin criando conta para alguém gravava "OpenDesk2026" sem nenhum aviso, e a
          senha fraca nasce justamente na conta que outra pessoa vai usar. Porta que contorna a
          regra é a porta que todo mundo acaba usando.
        */
        const problemaSenha = problemaNaSenha(input.password);
        if (problemaSenha) throw new TRPCError({ code: "BAD_REQUEST", message: problemaSenha });

        // Check if email already exists
        const existingUser = await db.getUserByEmail(input.email);
        if (existingUser) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Este email já está cadastrado",
          });
        }

        // Hash password
        const passwordHash = await bcrypt.hash(input.password, 10);

        /*
          Grupo escolhido pelo admin; sem escolha, o grupo padrão. As permissões viajam junto com o
          id porque `createUser` recebe o grupo inteiro — antes só o `groupId` era gravado, e o
          usuário nascia dentro do grupo com `permissions = []`: a tela de Usuários mostrava o nome
          do grupo na linha dele e o portal abria vazio.
        */
        const grupo = grupoInicial(await db.getPermissionGroups(), input.groupId);

        const user = await db.createUser({
          name: input.name,
          email: input.email,
          passwordHash,
          departmentId: input.departmentId,
          grupo,
          role: input.role,
        });

        return db.sanitizeUser(user);
      }),

    updateRole: protectedProcedure
      .input(z.object({ 
        userId: z.number(),
        role: z.enum(["user", "admin"]),
      }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Acesso negado" });
        }
        return db.sanitizeUser(await db.updateUserRole(input.userId, input.role));
      }),

    delete: protectedProcedure
      .input(z.object({ userId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Acesso negado" });
        }
        // Prevent self-deletion
        if (input.userId === ctx.user.id) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Você não pode excluir sua própria conta" });
        }
        return await db.deleteUser(input.userId);
      }),

    updateUser: protectedProcedure
      .input(z.object({
        userId: z.number(),
        name: z.string().min(2).optional(),
        email: z.string().email().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Acesso negado" });
        }

        // Check if email already exists (if changing email)
        if (input.email) {
          const existingUser = await db.getUserByEmail(input.email);
          if (existingUser && existingUser.id !== input.userId) {
            throw new TRPCError({
              code: "CONFLICT",
              message: "Este email já está cadastrado",
            });
          }
        }

        return db.sanitizeUser(await db.updateUserData(input.userId, {
          name: input.name,
          email: input.email,
        }));
      }),

    toggleEnabled: protectedProcedure
      .input(z.object({
        userId: z.number(),
        enabled: z.boolean(),
      }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Acesso negado" });
        }
        // Prevent self-disable
        if (input.userId === ctx.user.id) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Voc\u00ea n\u00e3o pode desabilitar sua pr\u00f3pria conta" });
        }
        return db.sanitizeUser(await db.toggleUserEnabled(input.userId, input.enabled));
      }),
  }),

  // ============ TICKETS ============
  tickets: router({
    // Dashboard metrics for ticket overview
    dashboardMetrics: protectedProcedure
      .use(requirePermission(MODULES.SUPORTE, ACTIONS.READ))
      .query(async ({ ctx }) => {
        const isAdmin = ctx.user?.role === 'admin';
        
        if (isAdmin) {
          // Admins see all tickets
          return await db.getTicketDashboardMetrics();
        }
        
        // Regular users see tickets from their group or their own
        return await db.getTicketDashboardMetricsByGroup(
          ctx.user?.groupId ?? undefined,
          ctx.user?.id
        );
      }),

    list: protectedProcedure
      .use(requirePermission(MODULES.SUPORTE, ACTIONS.READ))
      .input(z.object({
        status: z.string().optional(),
        priority: z.string().optional(),
        departmentId: z.number().optional(),
        search: z.string().optional(),
        /* Filtros multi-seleção derivados do registro — ver `filtrosChamadoSchema`. */
        filtros: filtrosChamadoSchema,
        intervalo: z
          .object({ de: z.number().nullable(), ate: z.number().nullable() })
          .optional(),
      }).optional())
      .query(async ({ ctx, input }) => {
        // Admins see all tickets
        // Regular users see tickets from all members of their permission group
        // Users without a group see only their own tickets
        const isAdmin = ctx.user?.role === 'admin';
        
        if (isAdmin) {
          return await db.getAllTickets({ ...input });
        }
        
        // Non-admin: filter by group if user has a groupId, otherwise by creatorId
        return await db.getAllTickets({
          ...input,
          groupId: ctx.user?.groupId ?? undefined,
          creatorId: ctx.user?.id,
        });
      }),

    getById: protectedProcedure
      .use(requirePermission(MODULES.SUPORTE, ACTIONS.READ))
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        /*
          A permissão de Suporte diz que a pessoa trabalha com chamado; ela NÃO diz de quem é o
          chamado. A listagem sempre recortou por grupo, mas a busca por id entregava qualquer um —
          bastava pedir `id: 1, 2, 3…`.
        */
        await exigirAcessoAoChamado(ctx.user, input.id);
        return await db.getTicketById(input.id);
      }),

    getByTicketId: protectedProcedure
      .use(requirePermission(MODULES.SUPORTE, ACTIONS.READ))
      .input(z.object({ ticketId: z.string() }))
      .query(async ({ ctx, input }) => {
        /* Mesma regra da busca por id — aqui o identificador é o código visível (`CH-1234`). */
        const chamado = await db.getTicketByTicketId(input.ticketId);
        if (!chamado) return null;
        await exigirAcessoAoChamado(ctx.user, chamado.id);
        return chamado;
      }),

    create: protectedProcedure
      .use(requirePermission(MODULES.SUPORTE, ACTIONS.CREATE))
      .input(z.object({
        title: z.string().min(1),
        description: z.string().min(1),
        category: z.enum(["Técnico", "Acesso", "Funcionalidade", "Dúvida", "Outro"]),
        priority: z.enum(["Baixa", "Média", "Alta", "Crítica"]),
        /* Sem `departmentId` de propósito (nov/2026): o setor do chamado é o de QUEM ABRE, lido do
           cadastro abaixo. Escolhido na tela, ele virava o destino ("TI", porque é para lá que vai
           todo chamado) e o "Por setor" dos indicadores media o atendente, não quem pede. */
        assignedToId: z.number().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Bloqueio: usuarios com chamados pendentes de validacao nao podem criar novos
        // Excecao: admins e prioridade Critica
        if (ctx.user.role !== 'admin' && input.priority !== 'Crítica') {
          const pendingTickets = await db.getTicketsPendingEvaluationForUser(ctx.user.id);
          if (pendingTickets.length > 0) {
            throw new TRPCError({
              code: 'PRECONDITION_FAILED',
              message: `Você possui ${pendingTickets.length} chamado(s) aguardando sua validação para encerramento. Finalize-os antes de abrir um novo chamado.`,
            });
          }
        }

        /* Atribuir é TRIAGEM: só quem pode editar chamado escolhe o responsável na abertura — a
           mesma regra que decide se o campo aparece na modal. Aqui não é redundância: sem esta
           linha, a permissão viveria só no cliente e qualquer chamada direta à API escolheria o
           responsável de um chamado alheio. */
        if (input.assignedToId != null && !hasPermission(ctx.user, MODULES.SUPORTE, ACTIONS.UPDATE)) {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'Você não tem permissão para atribuir o responsável de um chamado.',
          });
        }

        const nextNumber = await db.getNextTicketNumber();
        const ticketId = `bilhete_${nextNumber}`;
        const now = Date.now();
        
        // Sanitize inputs
        const sanitizedTitle = input.title.trim();
        const sanitizedDescription = input.description.trim();

        // Get assigned user name if assignedToId is provided
        let assignedToName = null;
        if (input.assignedToId) {
          const assignedUser = await db.getUserById(input.assignedToId);
          assignedToName = assignedUser?.name || null;
        }

        const ticket = await db.createTicket({
          ticketId,
          title: sanitizedTitle,
          description: sanitizedDescription,
          category: input.category,
          priority: input.priority,
          /* `ctx.user` vem do banco a cada requisição, então é o setor ATUAL do cadastro. Sem setor
             no cadastro o chamado nasce sem setor — barrar a abertura por isso fecharia o canal de
             socorro por uma pendência de cadastro que não é de quem pede. */
          departmentId: ctx.user.departmentId ?? null,
          status: "Novos",
          createdById: ctx.user.id,
          createdByName: ctx.user.name || "Usuário",
          assignedToId: input.assignedToId || null,
          assignedToName,
          createdAt: now,
          updatedAt: now,
        });

        if (ticket) {
          // Create initial activity
          await db.createActivity({
            ticketId: ticket.id,
            type: "created",
            authorId: ctx.user.id,
            authorName: ctx.user.name || "Usuário",
            description: `Chamado criado por ${ctx.user.name || "Usuário"}`,
            createdAt: now,
          });

          // Notify all admins about the new ticket (non-blocking)
          try {
            const admins = await db.getUsersByRole('admin');
            for (const admin of admins) {
              await db.createNotification({
                userId: admin.id,
                type: 'ticket_created',
                title: 'Novo Chamado Aberto',
                message: `${ctx.user.name || 'Usuário'} abriu um novo chamado: "${input.title}"`,
                referenceId: ticket.id,
                referenceType: 'ticket',
                actionUrl: `/suporte/${ticket.id}`,
              });
            }
          } catch (notifError) {
            console.error('[Notification] Erro ao notificar admins sobre novo chamado:', notifError);
          }
        }

        return ticket;
      }),

    update: protectedProcedure
      .use(requirePermission(MODULES.SUPORTE, ACTIONS.UPDATE))
      .input(z.object({
        id: z.number(),
        title: z.string().optional(),
        description: z.string().optional(),
        category: z.enum(["Técnico", "Acesso", "Funcionalidade", "Dúvida", "Outro"]).optional(),
        priority: z.enum(["Baixa", "Média", "Alta", "Crítica"]).optional(),
        status: z.enum(["Novos", "Em Andamento", "Pendente Cliente", "Em Análise", "Pendente ERP", "Resolvido / Aguardando Validação", "Concluído"]).optional(),
        /* O setor não é editável: é o do solicitante, gravado na abertura (ver `create`). Setor
           errado se corrige no CADASTRO da pessoa, não no chamado. */
        assignedToId: z.number().nullable().optional(),
        assignedToName: z.string().nullable().optional(),
        order: z.number().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const { id, ...updateData } = input;
        const oldTicket = await db.getTicketById(id);
        
        if (!oldTicket) {
          throw new Error("Ticket not found");
        }

        const now = Date.now();
        const isAdmin = ctx.user.role === 'admin';
        const isTicketCreator = oldTicket.createdById === ctx.user.id;
        const autoAtendimento = ehAutoAtendimento(oldTicket);

        /*
          AUTO-ATENDIMENTO (criador = responsável): "resolvido" JÁ é o fim — não há terceiro para
          validar. A coerção fica AQUI, no servidor, para valer também no kanban e em chamada
          direta à API; a regra em si é pura e testada (`statusAoResolver`).
        */
        if (input.status === 'Resolvido / Aguardando Validação' && autoAtendimento) {
          input.status = statusAoResolver(oldTicket);
          updateData.status = input.status;
        }

        // Regra de permissão: Usuário comum não pode alterar para 'Resolvido / Aguardando Validação'
        if (!isAdmin && input.status === 'Resolvido / Aguardando Validação') {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'Somente administradores podem alterar o status para "Resolvido / Aguardando Validação".',
          });
        }

        /*
          Quem conclui é o SOLICITANTE — admin incluído.
          ⚠️ A regra antiga era "admin não pode concluir", com a intenção certa (o atendente não
          fecha em nome de quem pediu) mas a formulação errada: chamado aberto POR um admin não
          podia ser concluído por ninguém, nem por ele. Ficava preso em "Resolvido / Aguardando
          Validação" para sempre, cutucando no aviso de pendências.
        */
        if (input.status === 'Concluído' && !podeConcluir(oldTicket, ctx.user.id)) {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'Somente o solicitante do chamado pode concluí-lo.',
          });
        }

        /* No auto-atendimento o chamado vai de qualquer status direto para "Concluído" (é o
           próprio atendente encerrando); no fluxo normal, concluir é validar uma resolução. */
        if (
          input.status === 'Concluído' &&
          !autoAtendimento &&
          oldTicket.status !== 'Resolvido / Aguardando Validação'
        ) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'O chamado precisa estar com status "Resolvido / Aguardando Validação" para ser concluído.',
          });
        }

        // Track changes for activity feed
        if (input.status && input.status !== oldTicket.status) {
          /*
            Status que não comporta "aguardando retorno" zera as colunas de aguardo.
            ⚠️ O comentário antigo aqui dizia "when ticket is resolved or closed" e a condição
            listava justamente os OUTROS dois status — "Concluído" nunca limpava, e o selo
            pulsante de "Aguardando <setor>" sobrevivia ao encerramento do chamado.
          */
          if (!statusComportaAguardo(input.status)) {
            (updateData as any).waitingForDepartment = null;
            (updateData as any).lastRespondentRole = null;
            (updateData as any).lastRespondentId = null;
            (updateData as any).lastRespondentName = null;
          }

          await db.createActivity({
            ticketId: id,
            type: "status_change",
            authorId: ctx.user.id,
            authorName: ctx.user.name || "Usuario",
            oldValue: oldTicket.status,
            newValue: input.status,
            description: `Status alterado de "${oldTicket.status}" para "${input.status}"`,
            createdAt: now,
          });
          
          // Notify the ticket creator about status change (non-blocking)
          try {
            if (oldTicket.createdById) {
              await db.createNotification({
                userId: oldTicket.createdById,
                type: 'ticket_status_changed',
                title: 'Status do Chamado Alterado',
                message: `O status do seu chamado foi alterado para ${input.status}`,
                referenceId: id,
                referenceType: 'ticket',
                actionUrl: `/suporte/${id}`,
              });
            }
          } catch (notifError) {
            console.error('[Notification] Erro ao notificar sobre mudanca de status:', notifError);
          }
        }

        /*
          CATEGORIA (nov/2026): só admin corrige — é triagem, adequar a categoria ao que a
          solicitação de fato pede. A regra mora AQUI, não só na tela: o endpoint exige apenas
          `suporte` + Editar, então sem esta checagem qualquer editor de chamado mudaria a
          categoria por chamada direta, e ela alimenta os filtros e o "por categoria" dos
          Indicadores.
        */
        const mudouCategoria = input.category !== undefined && input.category !== oldTicket.category;
        if (mudouCategoria && !isAdmin) {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'Somente administradores podem alterar a categoria do chamado.',
          });
        }
        if (mudouCategoria) {
          await db.createActivity({
            ticketId: id,
            type: "category_change",
            authorId: ctx.user.id,
            authorName: ctx.user.name || "Usuário",
            oldValue: oldTicket.category,
            newValue: input.category!,
            description: `Categoria alterada de "${oldTicket.category}" para "${input.category}"`,
            createdAt: now,
          });
        }

        if (input.priority && input.priority !== oldTicket.priority) {
          await db.createActivity({
            ticketId: id,
            type: "priority_change",
            authorId: ctx.user.id,
            authorName: ctx.user.name || "Usuário",
            oldValue: oldTicket.priority,
            newValue: input.priority,
            description: `Prioridade alterada de "${oldTicket.priority}" para "${input.priority}"`,
            createdAt: now,
          });
        }

        if (input.assignedToName !== undefined && input.assignedToName !== oldTicket.assignedToName) {
          await db.createActivity({
            ticketId: id,
            type: "assignment",
            authorId: ctx.user.id,
            authorName: ctx.user.name || "Usuário",
            oldValue: oldTicket.assignedToName || "Não atribuído",
            newValue: input.assignedToName || "Não atribuído",
            description: `Responsável alterado para "${input.assignedToName || "Não atribuído"}"`,
            createdAt: now,
          });
          
          // Notify the assigned user (non-blocking)
          try {
            if (input.assignedToId) {
              await db.createNotification({
                userId: input.assignedToId,
                type: 'ticket_assigned',
                title: 'Novo Chamado Atribuído',
                message: `Você foi atribuído ao chamado: "${oldTicket.title}"`,
                referenceId: id,
                referenceType: 'ticket',
                actionUrl: `/suporte/${id}`,
              });
            }
          } catch (notifError) {
            console.error('[Notification] Erro ao notificar sobre atribuicao:', notifError);
          }
        }

        const atualizado = await db.updateTicket(id, updateData);

        /* A avaliação guarda uma CÓPIA da categoria (`ticketCategory`), e é ela que o filtro de
           categoria da aba Avaliações lê. Corrigir a categoria é corrigir uma classificação
           errada, não um fato novo: sem acompanhar, o chamado apareceria numa categoria nos
           Indicadores e em outra nas Avaliações. */
        if (mudouCategoria) {
          await db.atualizarCategoriaDasAvaliacoes(id, input.category!);
        }

        return atualizado;
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        // Only admins can delete tickets
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Apenas administradores podem excluir chamados",
          });
        }
        
        return await db.deleteTicket(input.id);
      }),

    stats: protectedProcedure.query(async () => {
      return await db.getTicketStats();
    }),
  }),

  // ============ TICKET EVALUATIONS ============
  ticketEvaluations: router({
    // Criar avaliação ao concluir chamado (somente solicitante)
    create: protectedProcedure
      .input(z.object({
        ticketId: z.number(),
        rating: z.number().min(1).max(5),
        observation: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const ticket = await db.getTicketById(input.ticketId);
        if (!ticket) throw new TRPCError({ code: 'NOT_FOUND', message: 'Chamado não encontrado.' });

        // Somente o solicitante pode avaliar
        if (ticket.createdById !== ctx.user.id) {
          throw new TRPCError({ code: 'FORBIDDEN', message: 'Somente o solicitante pode avaliar o chamado.' });
        }

        /* Auto-atendimento não é avaliado: a nota que a pessoa desse a si mesma entraria na
           "nota por atendente" dos indicadores como se fosse a opinião de um solicitante. */
        if (!exigeAvaliacao(ticket)) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Chamado de auto-atendimento não passa por avaliação.',
          });
        }

        // Só pode avaliar se status for 'Resolvido / Aguardando Validação'
        if (ticket.status !== 'Resolvido / Aguardando Validação') {
          throw new TRPCError({ code: 'BAD_REQUEST', message: 'O chamado precisa estar com status "Resolvido / Aguardando Validação" para ser avaliado.' });
        }

        // Verificar se já existe avaliação
        const existing = await db.getTicketEvaluationByTicketId(input.ticketId);
        if (existing) {
          throw new TRPCError({ code: 'CONFLICT', message: 'Este chamado já foi avaliado.' });
        }

        const now = Date.now();

        // Calcular tempo de atendimento (desde criação até agora)
        const resolutionTimeMinutes = Math.round((now - ticket.createdAt) / 60000);

        // Buscar setor do avaliador
        let evaluatorSectorId: number | undefined;
        let evaluatorSectorName: string | undefined;
        if (ctx.user.departmentId) {
          const dept = await db.getDepartmentById(ctx.user.departmentId);
          evaluatorSectorId = dept?.id;
          evaluatorSectorName = dept?.name;
        }

        // Criar avaliação
        await db.createTicketEvaluation({
          ticketId: input.ticketId,
          ticketDisplayId: ticket.ticketId,
          ticketTitle: ticket.title,
          ticketCategory: ticket.category,
          assignedToId: ticket.assignedToId ?? undefined,
          assignedToName: ticket.assignedToName ?? undefined,
          rating: input.rating,
          observation: input.observation,
          evaluatorSectorId,
          evaluatorSectorName,
          evaluatorUserId: ctx.user.id,
          evaluatedAt: now,
          resolutionTimeMinutes,
          createdAt: now,
        });

        // Concluir o chamado
        await db.updateTicket(input.ticketId, { status: 'Concluído' });

        // Registrar atividade
        await db.createActivity({
          ticketId: input.ticketId,
          type: 'status_change',
          authorId: ctx.user.id,
          authorName: ctx.user.name || 'Usuário',
          oldValue: 'Resolvido / Aguardando Validação',
          newValue: 'Concluído',
          description: 'Chamado concluído e avaliado pelo solicitante',
          createdAt: now,
        });

        return { success: true };
      }),

    // Listar avaliações (somente admin) - sem dados pessoais do avaliador
    list: protectedProcedure
      .input(z.object({
        intervalo: intervaloSchema,
        sectorId: z.number().optional(),
        rating: z.number().min(1).max(5).optional(),
        category: z.string().optional(),
        assignedToId: z.number().optional(),
      }).optional())
      .use(requirePermission(MODULES.SUPORTE_INDICADORES, ACTIONS.READ))
      .query(async ({ input }) => {
        return await db.listTicketEvaluations(input ?? {});
      }),

    // Indicadores gerenciais (somente admin)
    stats: protectedProcedure
      .use(requirePermission(MODULES.SUPORTE_INDICADORES, ACTIONS.READ))
      .input(z.object({ intervalo: intervaloSchema }).optional())
      .query(async ({ input }) => {
        return await db.getTicketEvaluationStats(input?.intervalo);
      }),

    // Buscar chamados pendentes de avaliacao do usuario
    getPendingForUser: protectedProcedure.query(async ({ ctx }) => {
      return await db.getTicketsPendingEvaluationForUser(ctx.user.id);
    }),

    /** Nota + nº de comentários por ATENDENTE — o que a aba precisava para servir a gestão. */
    porAtendente: protectedProcedure
      .use(requirePermission(MODULES.SUPORTE_INDICADORES, ACTIONS.READ))
      .input(z.object({ intervalo: intervaloSchema }).optional())
      .query(async ({ input }) => {
        return await getAvaliacoesPorAtendente(input?.intervalo);
      }),

    byWeekAndSector: protectedProcedure
      .input(z.object({
        startDate: z.date().optional(),
        endDate: z.date().optional(),
      }).optional())
      .use(requirePermission(MODULES.SUPORTE_INDICADORES, ACTIONS.READ))
      .query(async ({ input }) => {
        return await db.getEvaluationsByWeekAndSector(input?.startDate, input?.endDate);
      }),
  }),

  // ============ COMMENTS ============
  comments: router({
    /* Mesma guarda dos anexos: a conversa do chamado é do chamado, não de quem tem sessão. */
    list: protectedProcedure
      .input(z.object({ ticketId: z.number() }))
      .query(async ({ ctx, input }) => {
        await exigirAcessoAoChamado(ctx.user, input.ticketId);
        return await db.getCommentsByTicketId(input.ticketId);
      }),

    create: protectedProcedure
      .input(z.object({
        ticketId: z.number(),
        content: z.string().min(1),
        mentions: z.array(z.number()).optional(),
        /**
         * Imagens JÁ enviadas ao storage, que nascem presas a este comentário.
         *
         * Chegam prontas (o upload acontece antes, no cliente) para o comentário e as imagens
         * virarem UMA operação: se a mutation falhar, não sobra anexo apontando para comentário
         * nenhum; se o upload falhar, não sobra comentário prometendo uma imagem que não existe.
         */
        imagens: z
          .array(
            z.object({
              fileName: z.string().min(1),
              /* Sem `fileUrl`: a URL sai da chave, no servidor (ver `arquivoDaPasta`). */
              fileKey: z.string().min(1),
              mimeType: z.string(),
              fileSize: z.number().int().nonnegative(),
            }),
          )
          .max(MAX_IMAGENS_POR_COMENTARIO)
          .optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        /* Comentar num chamado exige poder VER o chamado — senão dá para escrever (e anexar
           imagem) dentro do chamado de qualquer setor, só sabendo o id. */
        await exigirAcessoAoChamado(ctx.user, input.ticketId);

        const now = Date.now();

        /* O tipo é revalidado AQUI, não só no navegador: o cliente escolhe o que mostrar, o
           servidor escolhe o que grava. Um `image/svg+xml` chegando por chamada direta seria
           script rodando no domínio do portal quando alguém abrisse o anexo. */
        const recusada = (input.imagens ?? []).find(
          (img) => motivoParaRecusar({ mime: img.mimeType, tamanho: img.fileSize }) != null,
        );
        if (recusada) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: motivoParaRecusar({ mime: recusada.mimeType, tamanho: recusada.fileSize })!,
          });
        }
        /* Antes de gravar o comentário: chave de outro chamado (ou inventada) recusa a operação
           inteira, e nada fica pela metade. */
        const imagens = await Promise.all(
          (input.imagens ?? []).map(async (img) => ({
            ...img,
            ...(await arquivoDaPasta(img.fileKey, `tickets/${input.ticketId}`)),
          })),
        );

        const comment = await db.createComment({
          ticketId: input.ticketId,
          authorId: ctx.user.id,
          authorName: ctx.user.name || "Usuário",
          content: input.content,
          createdAt: now,
        });

        if (comment && imagens.length) {
          for (const imagem of imagens) {
            await db.createAttachment({
              ticketId: input.ticketId,
              commentId: comment.id,
              fileName: imagem.fileName,
              fileUrl: imagem.fileUrl,
              fileKey: imagem.fileKey,
              mimeType: imagem.mimeType,
              fileSize: imagem.fileSize,
              uploadedById: ctx.user.id,
              uploadedByName: ctx.user.name || "Usuário",
              createdAt: now,
            });
          }
        }

        // Create activity for comment
        await db.createActivity({
          ticketId: input.ticketId,
          type: "comment",
          authorId: ctx.user.id,
          authorName: ctx.user.name || "Usuário",
          description: `Comentário adicionado por ${ctx.user.name || "Usuário"}`,
          createdAt: now,
        });

        // Get ticket details to update waiting status and notify
        try {
          const ticket = await db.getTicketById(input.ticketId);
          if (ticket) {
            // === AGUARDANDO RETORNO LOGIC ===
            // When admin responds → waiting for the creator's department
            // When user responds → waiting for the admin/support department
            let waitingForDepartment: string | null = null;

            if (ctx.user.role === 'admin') {
              // Admin responded - waiting for the creator's department
              if (ticket.departmentId) {
                const dept = await db.getDepartmentById(ticket.departmentId);
                waitingForDepartment = dept?.name || 'Setor do Solicitante';
              } else {
                // Try to get the creator's department
                const creator = await db.getUserById(ticket.createdById);
                if (creator?.departmentId) {
                  const dept = await db.getDepartmentById(creator.departmentId);
                  waitingForDepartment = dept?.name || 'Setor do Solicitante';
                } else {
                  waitingForDepartment = 'Solicitante';
                }
              }
            } else {
              // User responded - waiting for admin/support
              waitingForDepartment = 'Suporte/TI';
            }

            /*
              Comentar num chamado que já saiu do pingue-pongue (concluído, em análise, pendente
              ERP) NÃO rearma o aguardo: o comentário ali é registro, não cobrança. Sem esta
              guarda, um "Feito" escrito depois do encerramento gravava de novo o setor que já
              tinha sido limpo — e a coluna voltava suja num chamado morto.
            */
            if (statusComportaAguardo(ticket.status)) {
              await db.updateTicket(ticket.id, {
                waitingForDepartment,
                lastRespondentRole: ctx.user.role as 'admin' | 'user',
                lastRespondentId: ctx.user.id,
                lastRespondentName: ctx.user.name || 'Usuário',
              } as any);
            }
            // If comment is from admin and ticket was created by user, notify the user
            if (ctx.user.role === 'admin' && ticket.createdById !== ctx.user.id) {
              await db.createNotification({
                userId: ticket.createdById,
                type: 'ticket_comment',
                title: 'Resposta no Chamado',
                message: `${ctx.user.name || 'Admin'} respondeu seu chamado: "${ticket.title}"`,
                referenceId: ticket.id,
                referenceType: 'ticket',
                actionUrl: `/suporte/${ticket.id}`,
              });
            }
            // If comment is from user and ticket is assigned to admin, notify the admin
            else if (ctx.user.role === 'user' && ticket.assignedToId) {
              await db.createNotification({
                userId: ticket.assignedToId,
                type: 'ticket_comment',
                title: 'Novo Comentario no Chamado',
                message: `${ctx.user.name || 'Usuario'} comentou no chamado: "${ticket.title}"`,
                referenceId: ticket.id,
                referenceType: 'ticket',
                actionUrl: `/suporte/${ticket.id}`,
              });
            }

            // Process @mentions - notify mentioned users
            if (input.mentions && input.mentions.length > 0) {
              for (const mentionedUserId of input.mentions) {
                // Don't notify yourself
                if (mentionedUserId === ctx.user.id) continue;
                // Don't duplicate notification if already notified above
                if (mentionedUserId === ticket.createdById && ctx.user.role === 'admin') continue;
                if (mentionedUserId === ticket.assignedToId && ctx.user.role === 'user') continue;

                await db.createNotification({
                  userId: mentionedUserId,
                  type: 'mention',
                  title: 'Voce foi mencionado',
                  message: `${ctx.user.name || 'Usuario'} mencionou voce em um comentario no chamado: "${ticket.title}"`,
                  referenceId: ticket.id,
                  referenceType: 'ticket',
                  actionUrl: `/suporte/${ticket.id}`,
                });
              }
            }
          }
        } catch (notifError) {
          console.error('[Notification] Erro ao notificar sobre comentario:', notifError);
        }

        return comment;
      }),

    delete: protectedProcedure
      .input(z.object({ commentId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        // Only admins can delete comments
        if (ctx.user.role !== 'admin') {
          throw new TRPCError({ code: 'FORBIDDEN', message: 'Apenas administradores podem deletar comentarios' });
        }

        /* As imagens saem com o comentário — senão ficariam órfãs: invisíveis na tela (nenhum
           comentário as reivindica) e ainda presentes na tabela e no backup. */
        await db.deleteAttachmentsByCommentId(input.commentId);

        const success = await db.deleteComment(input.commentId);
        if (!success) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Comentario nao encontrado' });
        }

        return { success: true };
      }),
  }),

  // ============ ACTIVITIES ============
  activities: router({
    list: protectedProcedure
      .input(z.object({ ticketId: z.number() }))
      .query(async ({ input }) => {
        return await db.getActivitiesByTicketId(input.ticketId);
      }),
  }),

  // ============ ATTACHMENTS ============
  attachments: router({
    /*
      Atenção: todo endpoint daqui confere o acesso ao CHAMADO, não só a sessão.
      Este `list` era aberto a qualquer pessoa logada e devolvia a `fileUrl` de cada anexo —
      bastava varrer `ticketId: 1, 2, 3…` para juntar a URL de todo arquivo do portal. Num helpdesk
      de distribuidora, anexo de chamado é print de nota, de folha e de tela do ERP.
    */
    list: protectedProcedure
      .input(z.object({ ticketId: z.number() }))
      .query(async ({ ctx, input }) => {
        await exigirAcessoAoChamado(ctx.user, input.ticketId);
        return await db.getAttachmentsByTicketId(input.ticketId);
      }),

    create: protectedProcedure
      .input(z.object({
        ticketId: z.number(),
        fileName: z.string(),
        /* Só a chave que o upload emitiu para ESTE chamado; a URL sai dela, no servidor. */
        fileKey: z.string(),
        mimeType: z.string().optional(),
        fileSize: z.number().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        await exigirAcessoAoChamado(ctx.user, input.ticketId);
        const arquivo = await arquivoDaPasta(input.fileKey, `tickets/${input.ticketId}`);
        return await db.createAttachment({
          ticketId: input.ticketId,
          fileName: input.fileName,
          ...arquivo,
          mimeType: input.mimeType || null,
          fileSize: input.fileSize || null,
          uploadedById: ctx.user.id,
          uploadedByName: ctx.user.name || "Usuário",
          createdAt: Date.now(),
        });
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        /* O id aqui é do ANEXO: o chamado dele sai do banco, nunca do que o cliente mandou. */
        const anexo = await db.getAttachmentById(input.id);
        if (!anexo) return false;
        await exigirAcessoAoChamado(ctx.user, anexo.ticketId);
        return await db.deleteAttachment(input.id);
      }),
  }),

  // ============ ANNOUNCEMENTS ============
  announcements: router({
    /*
      Ler e marcar como lido é de todo usuário; CRIAR, EDITAR e EXCLUIR é de admin.
      Atenção: os três eram `protectedProcedure` puro, e a tela `/admin/comunicados` só exige
      sessão (o padrão de `/admin/*` é checar por ENDPOINT) — ou seja, não havia checagem de admin
      em lugar nenhum e qualquer funcionário publicava, editava ou apagava o aviso que aparece no
      portal inteiro. O projeto já tinha o `adminProcedure`; estes três é que ficaram de fora.
    */
    /* Cada comunicado vem com `lido` do usuário DA SESSÃO — é o que decide se o aviso pulsa. */
    list: protectedProcedure.query(async ({ ctx }) => {
      return await db.getActiveAnnouncementsForUser(ctx.user.id);
    }),

    /** Registra a primeira abertura: o aviso continua na lista até expirar, mas para de pulsar. */
    marcarLido: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await db.markAnnouncementRead(input.id, ctx.user.id);
        return { success: true };
      }),

    create: adminProcedure
      .input(z.object({
        title: z.string().min(1),
        content: z.string().optional(),
        type: z.enum(["info", "warning", "success", "error"]),
        expiresAt: z.number().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        return await db.createAnnouncement({
          title: input.title,
          content: input.content || null,
          type: input.type,
          isActive: 1,
          createdById: ctx.user.id,
          createdAt: Date.now(),
          expiresAt: input.expiresAt || null,
        });
      }),

    update: adminProcedure
      .input(z.object({
        id: z.number(),
        title: z.string().optional(),
        content: z.string().optional(),
        type: z.enum(["info", "warning", "success", "error"]).optional(),
        isActive: z.number().optional(),
        expiresAt: z.number().nullable().optional(),
      }))
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        return await db.updateAnnouncement(id, data);
      }),

    delete: adminProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        /* As leituras saem junto — senão sobrariam apontando para um comunicado inexistente, e um
           id reaproveitado no futuro nasceria "já lido" para quem nunca o viu. */
        await db.deleteAnnouncementReads(input.id);
        return await db.deleteAnnouncement(input.id);
      }),
  }),

  // ============ PROJECTS ============
  projects: router({
    list: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .input(z.object({
        status: z.string().optional(),
        priority: z.string().optional(),
        sector: z.string().optional(),
        projectType: z.string().optional(),
        search: z.string().optional(),
      }).optional())
      .query(async ({ ctx, input }) => {
        return await db.getAllProjects(input || {});
      }),

    getById: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        return await db.getProjectById(input.id);
      }),

    create: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.CREATE))
      .input(z.object({
        name: z.string().min(1),
        description: z.string().optional(),
        priority: z.enum(["Baixa", "Média", "Alta", "Crítica"]),
        sector: z.enum(["TI", "RH", "Financeiro", "Comercial", "Suporte", "Operações"]),
        projectType: z.enum(["Integração Interna", "Integração Externa"]).optional(),
        ownerId: z.number(),
        ownerName: z.string(),
        startDate: z.number().optional(),
        endDate: z.number().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const projectNumber = await db.getNextProjectNumber();
        const projectId = `proj_${projectNumber}`;

        const project = await db.createProject({
          projectId,
          name: input.name,
          description: input.description || null,
          status: "Planejamento",
          priority: input.priority,
          projectType: (input.projectType || "Integração Interna") as any,
          ownerId: input.ownerId,
          ownerName: input.ownerName,
          sector: input.sector,
          startDate: input.startDate ?? null,
          endDate: input.endDate ?? null,
          progress: 0,
          createdById: ctx.user.id,
          createdByName: ctx.user.name || "Usuário",
          updatedById: ctx.user.id,
          updatedByName: ctx.user.name || "Usuário",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });

        if (project) {
          await db.logProjectActivity({
            projectId: project.id,
            entityType: "project",
            entityId: project.id,
            actionType: "created",
            description: `Projeto "${input.name}" criado por ${ctx.user.name || "Usuário"}`,
            newValues: { name: input.name, priority: input.priority, sector: input.sector },
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
          });
          // Log to dev activity feed
          await db.logDevActivity({
            action: "project_created",
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
            entityType: "project",
            entityId: project.id,
            entityName: input.name,
          });
        }

        return project;
      }),

    update: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.UPDATE))
      .input(z.object({
        id: z.number(),
        name: z.string().optional(),
        description: z.string().optional(),
        status: z.string().optional(),
        priority: z.string().optional(),
        projectType: z.string().optional(),
        ownerId: z.number().optional(),
        ownerName: z.string().optional(),
        departmentId: z.number().nullable().optional(),
        startDate: z.number().nullable().optional(),
        endDate: z.number().nullable().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Get current project for comparison
        const oldProject = await db.getProjectById(input.id);
        const { id, ...data } = input;
        const updated = await db.updateProject(id, {
          ...data,
          updatedById: ctx.user.id,
          updatedByName: ctx.user.name || "Usuu00e1rio",
        } as any);

        if (updated && oldProject) {
          // Log specific changes
          const changes: string[] = [];
          if (input.status && input.status !== oldProject.status) {
            changes.push(`status de "${oldProject.status}" para "${input.status}"`);
            await db.logProjectActivity({
              projectId: id,
              entityType: "project",
              entityId: id,
              actionType: "status_changed",
              description: `${ctx.user.name || "Usuário"} alterou o status de "${oldProject.status}" para "${input.status}"`,
              oldValues: { status: oldProject.status },
              newValues: { status: input.status },
              fieldChanged: "status",
              userId: ctx.user.id,
              userName: ctx.user.name || "Usuário",
            });
            await db.logDevActivity({
              action: "project_status_changed",
              userId: ctx.user.id,
              userName: ctx.user.name || "Usuário",
              entityType: "project",
              entityId: id,
              entityName: oldProject.name,
              oldValue: oldProject.status,
              newValue: input.status,
            });
          }
          if (input.priority && input.priority !== oldProject.priority) {
            await db.logProjectActivity({
              projectId: id,
              entityType: "project",
              entityId: id,
              actionType: "priority_changed",
              description: `${ctx.user.name || "Usuário"} alterou a prioridade de "${oldProject.priority}" para "${input.priority}"`,
              oldValues: { priority: oldProject.priority },
              newValues: { priority: input.priority },
              fieldChanged: "priority",
              userId: ctx.user.id,
              userName: ctx.user.name || "Usuário",
            });
          }
          if (input.name && input.name !== oldProject.name) {
            await db.logProjectActivity({
              projectId: id,
              entityType: "project",
              entityId: id,
              actionType: "updated",
              description: `${ctx.user.name || "Usuário"} alterou o nome de "${oldProject.name}" para "${input.name}"`,
              oldValues: { name: oldProject.name },
              newValues: { name: input.name },
              fieldChanged: "name",
              userId: ctx.user.id,
              userName: ctx.user.name || "Usuário",
            });
          }
          // Log generic project update to dev activity feed
          if (!input.status || input.status === oldProject.status) {
            await db.logDevActivity({
              action: "project_updated",
              userId: ctx.user.id,
              userName: ctx.user.name || "Usuário",
              entityType: "project",
              entityId: id,
              entityName: input.name || oldProject.name,
            });
          }
          // Generic update log if no specific changes detected
          if (changes.length === 0 && !input.status && !input.priority && !input.name) {
            await db.logProjectActivity({
              projectId: id,
              entityType: "project",
              entityId: id,
              actionType: "updated",
              description: `${ctx.user.name || "Usuário"} atualizou o projeto`,
              oldValues: oldProject,
              newValues: data,
              userId: ctx.user.id,
              userName: ctx.user.name || "Usuário",
            });
          }
        }

        return updated;
      }),

    delete: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.DELETE))
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        // Get project to check status
        const project = await db.getProjectById(input.id);
        
        if (!project) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Projeto não encontrado",
          });
        }

        // Only allow deletion of non-completed projects
        if (project.status === "Concluído") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Não é possível excluir projetos concluídos",
          });
        }

        await db.logProjectActivity({
          projectId: input.id,
          entityType: "project",
          entityId: input.id,
          actionType: "deleted",
          description: `${ctx.user.name || "Usuário"} excluiu o projeto "${project.name}"`,
          oldValues: { name: project.name, status: project.status },
          userId: ctx.user.id,
          userName: ctx.user.name || "Usuário",
        });
        await db.logDevActivity({
          action: "project_deleted",
          userId: ctx.user.id,
          userName: ctx.user.name || "Usuário",
          entityType: "project",
          entityId: input.id,
          entityName: project.name,
        });

        const success = await db.deleteProject(input.id);
        
        if (!success) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Erro ao excluir projeto",
          });
        }

        return { success: true };
      }),

    // Dashboard analytics
    getAnalytics: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .query(async () => {
        return await db.getProjectAnalytics();
      }),

    getTodayTasks: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .query(async () => {
        return await db.getTodayProjectTasks();
      }),

    // Activity history
    getActivityHistory: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .input(z.object({
        projectId: z.number(),
        limit: z.number().optional(),
      }))
      .query(async ({ input }) => {
        return await db.getProjectActivityHistory(input.projectId, input.limit || 50);
      }),

    getRecentActivities: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .input(z.object({
        limit: z.number().optional(),
      }).optional())
      .query(async ({ input }) => {
        return await db.getRecentProjectActivities(input?.limit || 20);
      }),

    // Reorder projects within a column (persist kanbanOrder)
    reorder: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.UPDATE))
      .input(z.array(z.object({
        id: z.number(),
        kanbanOrder: z.number(),
      })))
      .mutation(async ({ input }) => {
        for (const item of input) {
          await db.updateProject(item.id, { kanbanOrder: item.kanbanOrder } as any);
        }
        return { success: true };
      }),

    // Toggle "em tratamento agora" flag
    toggleTreatment: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.UPDATE))
      .input(z.object({
        id: z.number(),
        isBeingTreated: z.boolean(),
      }))
      .mutation(async ({ ctx, input }) => {
        const { id, isBeingTreated } = input;
        const treatedByName = isBeingTreated ? (ctx.user.name || 'Usuário') : null;
        const treatedAt = isBeingTreated ? Date.now() : null;
        await db.updateProject(id, {
          isBeingTreated: isBeingTreated as any,
          treatedByName: treatedByName as any,
          treatedAt: treatedAt as any,
          updatedById: ctx.user.id,
          updatedByName: ctx.user.name || 'Usuário',
        });
        return { success: true, isBeingTreated, treatedByName, treatedAt };
      }),
  }),

  // ============ PROJECT PHASES ============
  /*
    Atenção: os quatro namespaces a seguir (fases, comentários, feed e colunas do kanban) são o
    módulo Desenvolvimento e NÃO exigiam nada além de estar logado, enquanto a tela `/desenvolvimento`
    exige `MODULES.DESENVOLVIMENTO`. A permissão parecia valer e não valia: qualquer funcionário lia
    e escrevia fase e comentário de qualquer projeto chamando a API direto.
  */
  projectPhases: router({
    listByProject: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .input(z.object({ projectId: z.number() }))
      .query(async ({ input }) => {
        return await db.getPhasesByProjectId(input.projectId);
      }),

    create: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.UPDATE))
      .input(z.object({
        projectId: z.number(),
        name: z.string().min(1),
        description: z.string().optional(),
        order: z.number(),
        startDate: z.number().optional(),
        endDate: z.number().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const phase = await db.createProjectPhase({
          projectId: input.projectId,
          name: input.name,
          description: input.description || null,
          status: "Pendente",
          order: input.order,
          startDate: input.startDate || null,
          endDate: input.endDate || null,
          completedAt: null,
          createdById: ctx.user.id,
          createdByName: ctx.user.name || "Usuário",
          updatedById: ctx.user.id,
          updatedByName: ctx.user.name || "Usuário",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });

        if (phase) {
          await db.logProjectActivity({
            projectId: input.projectId,
            entityType: "phase",
            entityId: phase.id,
            actionType: "created",
            description: `${ctx.user.name || "Usuário"} criou a etapa "${input.name}"`,
            newValues: { name: input.name, status: "Pendente" },
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
          });
          // Log to dev activity feed
          const parentProject = await db.getProjectById(input.projectId);
          await db.logDevActivity({
            action: "phase_created",
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
            entityType: "phase",
            entityId: phase.id,
            entityName: input.name,
            projectId: input.projectId,
            projectName: parentProject?.name || null,
          });
          // Update project updatedBy
          await db.updateProject(input.projectId, {
            updatedById: ctx.user.id,
            updatedByName: ctx.user.name || "Usuário",
          });
        }

        // Update project progress
        await db.updateProjectProgress(input.projectId);

        return phase;
      }),

    update: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.UPDATE))
      .input(z.object({
        id: z.number(),
        projectId: z.number(),
        name: z.string().optional(),
        description: z.string().optional(),
        status: z.enum(["Pendente", "Em Andamento", "Concluída", "Atrasada"]).optional(),
        order: z.number().optional(),
        startDate: z.number().nullable().optional(),
        endDate: z.number().nullable().optional(),
        completedAt: z.number().nullable().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const { id, projectId, ...data } = input;
        const phase = await db.updateProjectPhase(id, {
          ...data,
          updatedById: ctx.user.id,
          updatedByName: ctx.user.name || "Usuário",
        });

        if (phase) {
          const parentProject = await db.getProjectById(projectId);
          if (input.status) {
            await db.logProjectActivity({
              projectId,
              entityType: "phase",
              entityId: id,
              actionType: "status_changed",
              description: `${ctx.user.name || "Usuário"} alterou o status da etapa "${phase.name}" para "${input.status}"`,
              newValues: { status: input.status },
              fieldChanged: "status",
              userId: ctx.user.id,
              userName: ctx.user.name || "Usuário",
            });
          } else {
            await db.logProjectActivity({
              projectId,
              entityType: "phase",
              entityId: id,
              actionType: "updated",
              description: `${ctx.user.name || "Usuário"} atualizou a etapa "${phase.name}"`,
              newValues: data,
              userId: ctx.user.id,
              userName: ctx.user.name || "Usuário",
            });
          }
          // Log to dev activity feed
          await db.logDevActivity({
            action: input.status ? "phase_updated" : "phase_updated",
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
            entityType: "phase",
            entityId: id,
            entityName: phase.name,
            projectId,
            projectName: parentProject?.name || null,
          });
          // Update project updatedBy
          await db.updateProject(projectId, {
            updatedById: ctx.user.id,
            updatedByName: ctx.user.name || "Usuário",
          });
        }

        // Update project progress
        await db.updateProjectProgress(projectId);

        return phase;
      }),

    delete: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.UPDATE))
      .input(z.object({ 
        id: z.number(),
        projectId: z.number(),
      }))
      .mutation(async ({ ctx, input }) => {
        await db.logProjectActivity({
          projectId: input.projectId,
          entityType: "phase",
          entityId: input.id,
          actionType: "deleted",
          description: `${ctx.user.name || "Usuário"} excluiu uma etapa do projeto`,
          userId: ctx.user.id,
          userName: ctx.user.name || "Usuário",
        });
        const parentProjectDel = await db.getProjectById(input.projectId);
        await db.logDevActivity({
          action: "phase_deleted",
          userId: ctx.user.id,
          userName: ctx.user.name || "Usuário",
          entityType: "phase",
          entityId: input.id,
          entityName: "Etapa",
          projectId: input.projectId,
          projectName: parentProjectDel?.name || null,
        });

        const result = await db.deleteProjectPhase(input.id);

        // Update project updatedBy
        await db.updateProject(input.projectId, {
          updatedById: ctx.user.id,
          updatedByName: ctx.user.name || "Usuário",
        });

        // Update project progress
        await db.updateProjectProgress(input.projectId);

        return result;
      }),
  }),

  // ============ PROJECT COMMENTS ============
  projectComments: router({
    listByProject: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .input(z.object({ projectId: z.number() }))
      .query(async ({ input }) => {
        return await db.getProjectComments(input.projectId);
      }),

    create: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.UPDATE))
      .input(z.object({
        projectId: z.number(),
        content: z.string().min(1),
        mentions: z.array(z.number()).optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const comment = await db.createProjectComment({
          projectId: input.projectId,
          authorId: ctx.user.id,
          authorName: ctx.user.name || "Usuário",
          content: input.content,
          mentions: input.mentions ? JSON.stringify(input.mentions) : null,
          createdAt: Date.now(),
        });

        if (comment) {
          await db.logProjectActivity({
            projectId: input.projectId,
            entityType: "comment",
            entityId: comment.id,
            actionType: "comment_added",
            description: `${ctx.user.name || "Usuário"} adicionou um comentário`,
            newValues: { content: input.content.substring(0, 100) },
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
          });
          // Log to dev activity feed
          const commentProject = await db.getProjectById(input.projectId);
          await db.logDevActivity({
            action: "comment_added",
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
            entityType: "comment",
            entityId: comment.id,
            entityName: input.content.substring(0, 60),
            projectId: input.projectId,
            projectName: commentProject?.name || null,
          });
          // Update project updatedBy
          await db.updateProject(input.projectId, {
            updatedById: ctx.user.id,
            updatedByName: ctx.user.name || "Usuário",
          });
        }

        return comment;
      }),

    delete: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.UPDATE))
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        return await db.deleteProjectComment(input.id);
      }),
  }),

  // ============ PROJECT ATTACHMENTS ============
  projectAttachments: router({
    list: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .input(z.object({ projectId: z.number() }))
      .query(async ({ input }) => {
        return await db.getProjectAttachments(input.projectId);
      }),

    create: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.CREATE))
      .input(z.object({
        projectId: z.number(),
        fileName: z.string().min(1),
        /* Só a chave que o upload emitiu para ESTE projeto; a URL sai dela, no servidor. */
        fileKey: z.string().min(1),
        mimeType: z.string().optional(),
        fileSize: z.number().optional(),
        category: z.enum(["imagem", "planilha", "documento", "outro"]).default("outro"),
        description: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const arquivo = await arquivoDaPasta(input.fileKey, `projects/${input.projectId}`);
        const attachment = await db.createProjectAttachment({
          projectId: input.projectId,
          fileName: input.fileName,
          ...arquivo,
          mimeType: input.mimeType || null,
          fileSize: input.fileSize || null,
          category: input.category,
          description: input.description || null,
          uploadedById: ctx.user.id,
          uploadedByName: ctx.user.name || "Usuário",
          createdAt: Date.now(),
        });

        // Log activity
        try {
          const project = await db.getProjectById(input.projectId);
          await db.logDevActivity({
            action: "create",
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
            entityType: "project",
            entityId: input.projectId,
            entityName: project?.name || `Projeto #${input.projectId}`,
            projectId: input.projectId,
            projectName: project?.name || undefined,
            details: `Anexou arquivo: ${input.fileName}`,
          });
        } catch (e) {
          console.error("Failed to log attachment activity:", e);
        }

        return attachment;
      }),

    delete: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.DELETE))
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const attachment = await db.getProjectAttachmentById(input.id);
        if (!attachment) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Anexo não encontrado" });
        }

        const result = await db.deleteProjectAttachment(input.id);

        // Log activity
        try {
          const project = await db.getProjectById(attachment.projectId);
          await db.logDevActivity({
            action: "delete",
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
            entityType: "project",
            entityId: attachment.projectId,
            entityName: project?.name || `Projeto #${attachment.projectId}`,
            projectId: attachment.projectId,
            projectName: project?.name || undefined,
            details: `Removeu anexo: ${attachment.fileName}`,
          });
        } catch (e) {
          console.error("Failed to log attachment delete activity:", e);
        }

        return result;
      }),
  }),

  // ============ DAILY TASKS ============
  dailyTasks: router({
    listByProject: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .input(z.object({ projectId: z.number() }))
      .query(async ({ input }) => {
        return await db.getDailyTasksByProjectId(input.projectId);
      }),

    getToday: protectedProcedure
      .query(async () => {
        return await db.getTodayDailyTasks();
      }),

    create: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.CREATE))
      .input(z.object({
        projectId: z.number(),
        title: z.string().min(1),
        description: z.string().optional(),
        priority: z.enum(["Baixa", "Média", "Alta", "Crítica"]).optional(),
        assignedToId: z.number().optional(),
        assignedToName: z.string().optional(),
        dueDate: z.number().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const task = await db.createDailyTask({
          projectId: input.projectId,
          title: input.title,
          description: input.description || null,
          status: "Pendente",
          priority: input.priority || "Média",
          assignedToId: input.assignedToId || null,
          assignedToName: input.assignedToName || null,
          dueDate: input.dueDate || null,
          completedAt: null,
          createdById: ctx.user.id,
          createdByName: ctx.user.name || "Usuário",
          updatedById: ctx.user.id,
          updatedByName: ctx.user.name || "Usuário",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });

        if (task) {
          await db.logProjectActivity({
            projectId: input.projectId,
            entityType: "daily_task",
            entityId: task.id,
            actionType: "created",
            description: `${ctx.user.name || "Usuário"} criou a tarefa "${input.title}"`,
            newValues: { title: input.title, priority: input.priority || "Média" },
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
          });
          // Log to dev activity feed
          const taskProject = await db.getProjectById(input.projectId);
          await db.logDevActivity({
            action: "task_created",
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
            entityType: "task",
            entityId: task.id,
            entityName: input.title,
            projectId: input.projectId,
            projectName: taskProject?.name || null,
          });
          // Update project updatedBy
          await db.updateProject(input.projectId, {
            updatedById: ctx.user.id,
            updatedByName: ctx.user.name || "Usuário",
          });
        }

        return task;
      }),

    update: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.UPDATE))
      .input(z.object({
        id: z.number(),
        title: z.string().optional(),
        description: z.string().optional(),
        status: z.enum(["Pendente", "Em Andamento", "Concluída"]).optional(),
        priority: z.enum(["Baixa", "Média", "Alta", "Crítica"]).optional(),
        assignedToId: z.number().nullable().optional(),
        assignedToName: z.string().nullable().optional(),
        dueDate: z.number().nullable().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const oldTask = await db.getDailyTaskById(input.id);
        const { id, ...data } = input;
        const updated = await db.updateDailyTask(id, {
          ...data,
          updatedById: ctx.user.id,
          updatedByName: ctx.user.name || "Usuário",
        });

        if (updated && oldTask) {
          const actionType = input.status ? "status_changed" as const : "updated" as const;
          const desc = input.status 
            ? `${ctx.user.name || "Usuário"} alterou o status da tarefa "${oldTask.title}" para "${input.status}"`
            : `${ctx.user.name || "Usuário"} atualizou a tarefa "${oldTask.title}"`;
          
          await db.logProjectActivity({
            projectId: oldTask.projectId,
            entityType: "daily_task",
            entityId: id,
            actionType,
            description: desc,
            oldValues: input.status ? { status: oldTask.status } : undefined,
            newValues: data,
            fieldChanged: input.status ? "status" : undefined,
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
          });
          // Log to dev activity feed
          const updTaskProject = await db.getProjectById(oldTask.projectId);
          await db.logDevActivity({
            action: input.status ? "task_status_changed" : "task_updated",
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
            entityType: "task",
            entityId: id,
            entityName: oldTask.title,
            projectId: oldTask.projectId,
            projectName: updTaskProject?.name || null,
            oldValue: input.status ? oldTask.status : null,
            newValue: input.status || null,
          });
          // Update project updatedBy
          await db.updateProject(oldTask.projectId, {
            updatedById: ctx.user.id,
            updatedByName: ctx.user.name || "Usuário",
          });
        }

        return updated;
      }),

    complete: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.UPDATE))
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const oldTask = await db.getDailyTaskById(input.id);
        const result = await db.completeDailyTask(input.id);

        if (result && oldTask) {
          await db.logProjectActivity({
            projectId: oldTask.projectId,
            entityType: "daily_task",
            entityId: input.id,
            actionType: "completed",
            description: `${ctx.user.name || "Usuário"} concluiu a tarefa "${oldTask.title}"`,
            oldValues: { status: oldTask.status },
            newValues: { status: "Concluída" },
            fieldChanged: "status",
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
          });
          // Log to dev activity feed
          const complTaskProject = await db.getProjectById(oldTask.projectId);
          await db.logDevActivity({
            action: "task_status_changed",
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
            entityType: "task",
            entityId: input.id,
            entityName: oldTask.title,
            projectId: oldTask.projectId,
            projectName: complTaskProject?.name || null,
            oldValue: oldTask.status,
            newValue: "Concluída",
          });
          // Update project updatedBy
          await db.updateProject(oldTask.projectId, {
            updatedById: ctx.user.id,
            updatedByName: ctx.user.name || "Usuário",
          });
        }

        return result;
      }),

    delete: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.DELETE))
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const oldTask = await db.getDailyTaskById(input.id);
        
        if (oldTask) {
          await db.logProjectActivity({
            projectId: oldTask.projectId,
            entityType: "daily_task",
            entityId: input.id,
            actionType: "deleted",
            description: `${ctx.user.name || "Usuário"} excluiu a tarefa "${oldTask.title}"`,
            oldValues: { title: oldTask.title, status: oldTask.status },
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
          });
          // Log to dev activity feed
          const delTaskProject = await db.getProjectById(oldTask.projectId);
          await db.logDevActivity({
            action: "task_deleted",
            userId: ctx.user.id,
            userName: ctx.user.name || "Usuário",
            entityType: "task",
            entityId: input.id,
            entityName: oldTask.title,
            projectId: oldTask.projectId,
            projectName: delTaskProject?.name || null,
          });
          // Update project updatedBy
          await db.updateProject(oldTask.projectId, {
            updatedById: ctx.user.id,
            updatedByName: ctx.user.name || "Usuário",
          });
        }

        return await db.deleteDailyTask(input.id);
      }),
  }),

  // ============ USERS (for assignment dropdown) ============
  permissionGroups: router({
    list: protectedProcedure.query(async () => {
      const groups = await db.getPermissionGroups();
      // Enriquecer cada grupo com a contagem de usuários
      const enriched = await Promise.all(
        groups.map(async (group) => {
          const users = await db.getUsersByGroup(group.id);
          return { ...group, userCount: users.length };
        })
      );
      return enriched;
    }),

    create: protectedProcedure
      .input(z.object({
        name: z.string().min(1).max(100),
        description: z.string().optional(),
        permissions: z.record(z.string(), z.union([
          z.boolean(),
          z.object({
            create: z.boolean(),
            read: z.boolean(),
            update: z.boolean(),
            delete: z.boolean(),
          }),
        ])),
        isDefault: z.boolean().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Only admins can create groups
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Apenas administradores podem criar grupos",
          });
        }
        
        const criado = await db.createPermissionGroup(input);
        invalidarCacheDeGrupos();
        return criado;
      }),

    update: protectedProcedure
      .input(z.object({
        id: z.number(),
        name: z.string().min(1).max(100),
        description: z.string().optional(),
        permissions: z.record(z.string(), z.union([
          z.boolean(),
          z.object({
            create: z.boolean(),
            read: z.boolean(),
            update: z.boolean(),
            delete: z.boolean(),
          }),
        ])),
        isDefault: z.boolean().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Only admins can update groups
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Apenas administradores podem editar grupos",
          });
        }
        
        const updatedGroup = await db.updatePermissionGroup(input.id, input);

        /*
          Não há mais o que "sincronizar": o grupo é referência viva, então a edição já vale para
          todo mundo que está nele. O que existia aqui era um UPDATE que copiava as permissões do
          grupo por cima da linha de cada membro — e era ele que apagava o acesso concedido a dedo.
          Só o cache precisa cair, senão a mudança demoraria o TTL para aparecer.
        */
        invalidarCacheDeGrupos();

        return updatedGroup;
      }),

    delete: protectedProcedure
      .input(z.object({
        id: z.number(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Only admins can delete groups
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Apenas administradores podem excluir grupos",
          });
        }
        
        const removido = await db.deletePermissionGroup(input.id);
        invalidarCacheDeGrupos();
        return removido;
      }),

    /**
     * Marca (ou desmarca) o grupo que usuários novos herdam.
     *
     * Endpoint próprio, e não um `update` com o payload inteiro, porque a decisão é de uma tecla só
     * e não deveria exigir reenviar as permissões do grupo — reenviá-las abriria a chance de
     * sobrescrever com uma versão velha da tela o que outro admin acabou de mudar.
     *
     * `id: null` tira o padrão de todo mundo. É a saída para quem ligou a automação e quer voltar a
     * conceder acesso a dedo; sem ela, a única forma de desligar seria excluir o grupo.
     */
    definirPadrao: protectedProcedure
      .input(z.object({ id: z.number().nullable() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Apenas administradores podem definir o grupo padrão",
          });
        }
        const padrao = await db.definirGrupoPadrao(input.id);
        invalidarCacheDeGrupos();
        return padrao;
      }),

    getUsersByGroup: protectedProcedure
      .input(z.object({
        groupId: z.number(),
      }))
      .query(async ({ ctx, input }) => {
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'Apenas administradores podem visualizar usuarios',
          });
        }
        /* Tela de grupos: mostra TODO mundo do grupo (desabilitado incluído, é gestão), mas
           sanitizado — `getUsersByGroup` faz `select()` e traria o `passwordHash` junto. */
        return (await db.getUsersByGroup(input.groupId)).map(db.sanitizeUser);
      }),

    countUsersByGroup: protectedProcedure
      .input(z.object({
        groupId: z.number(),
      }))
      .query(async ({ ctx, input }) => {
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'Apenas administradores podem visualizar usuarios',
          });
        }
        const users = await db.getUsersByGroup(input.groupId);
        return users.length;
      }),

  }),

  users: router({
    /* Seletores do portal inteiro (solicitante de chamado, responsável de projeto, menção,
       destinatário). `getUsuariosAtivos` já exclui desabilitado E não devolve nada secreto. */
    list: protectedProcedure.query(async () => {
      return await db.getUsuariosAtivos();
    }),

    updatePermissions: protectedProcedure
      .input(z.object({
        userId: z.number(),
        permissions: z.record(z.string(), z.object({
          create: z.boolean(),
          read: z.boolean(),
          update: z.boolean(),
          delete: z.boolean(),
        })),
      }))
      .mutation(async ({ ctx, input }) => {
        // Only admins can update permissions
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Apenas administradores podem alterar permissões",
          });
        }

        /*
          A tela manda a permissão EFETIVA (o que a pessoa pode, venha do grupo ou não) e aqui
          guarda-se só o **excedente** sobre o grupo.

          A subtração é feita no SERVIDOR, e não confiando no que o cliente mandar: gravar o
          conjunto inteiro congelaria o grupo no instante do salvamento — tirar um módulo do grupo
          depois não tiraria de ninguém, porque a cópia individual seguiria concedendo, e o admin
          revogaria o acesso achando que revogou.
        */
        const alvo = await db.getUserById(input.userId);
        const grupo = alvo?.groupId ? await db.getPermissionGroupById(alvo.groupId) : null;
        const delta = subtrairPermissoes(
          parsePermissions(input.permissions),
          parsePermissions(grupo?.permissions),
        );

        return db.sanitizeUser(await db.updateUserPermissionsGranular(input.userId, delta as any));
      }),

    assignGroup: protectedProcedure
      .input(z.object({
        userId: z.number(),
        groupId: z.number().nullable(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Only admins can assign groups
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Apenas administradores podem atribuir grupos",
          });
        }
        
        /* Só o vínculo: a permissão do grupo passa a valer sozinha, sem cópia. */
        return db.sanitizeUser(await db.assignGroupToUser(input.userId, input.groupId));
      }),

    // List admin users for ticket assignment
    listAdmins: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user?.role !== 'admin') {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Apenas administradores' });
      }
      const allUsers = await db.getUsuariosAtivos();
      return allUsers
        .filter((u) => u.role === 'admin')
        .map((u) => ({ id: u.id, name: u.name }));
    }),

    // Mapa id→foto (só de quem tem foto). Pra exibir avatar de terceiros em listas/chamados/etc.
    avatars: protectedProcedure.query(async () => {
      const rows = await db.getUserAvatars();
      const mapa: Record<number, string> = {};
      for (const r of rows) mapa[r.id] = r.avatarUrl;
      return mapa;
    }),
  }),

  // ============ DEPARTMENT MANAGEMENT (Admin) ============
  departments: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      // All authenticated users can view departments
      return await db.getAllDepartments();
    }),

    create: protectedProcedure
      .input(z.object({
        name: z.string().min(2),
        description: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Only admins can create departments
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Apenas administradores podem criar setores",
          });
        }
        return await db.createDepartment(input);
      }),

    update: protectedProcedure
      .input(z.object({
        id: z.number(),
        name: z.string().min(2).optional(),
        description: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Only admins can update departments
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Apenas administradores podem editar setores",
          });
        }
        const { id, ...data } = input;
        return await db.updateDepartment(id, data);
      }),

    delete: protectedProcedure
      .input(z.object({
        id: z.number(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Only admins can delete departments
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Apenas administradores podem excluir setores",
          });
        }
        return await db.deleteDepartment(input.id);
      }),

    assignToUser: protectedProcedure
      .input(z.object({
        userId: z.number(),
        departmentId: z.number().nullable(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Only admins can assign departments
        if (ctx.user?.role !== 'admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Apenas administradores podem atribuir setores",
          });
        }
        return await db.assignDepartmentToUser(input.userId, input.departmentId);
      }),
  }),
  /*
    Backup do banco (set/2026): a cópia REMOTA, criptografada, do mysqldump diário da VM no
    Cloudflare R2 — ver server/backupRemoto.ts e docs/backup-remoto.md. Só admin.

    Saíram daqui os dois backups JSON do tempo do Manus (storage e GitHub): eram parciais (17 e ~27
    de 125 tabelas), levavam o hash de senha em texto aberto e tinham RESTAURAÇÃO PARCIAL pela tela,
    que repunha só parte das tabelas e deixava o banco incoerente. Restaurar agora é por script
    (server/scripts/backup/restaurar.ts), de propósito: é operação para quem está no terminal.
  */
  backups: router({
    status: adminProcedure.query(async () => {
      const { statusDoBackup } = await import("./backupRemoto");
      return statusDoBackup();
    }),

    /** Envia agora (a 1ª cópia depois de configurar, ou para conferir). Idempotente no dia. */
    enviarAgora: adminProcedure.mutation(async () => {
      const { enviarBackupDoDia } = await import("./backupRemoto");
      const result = await enviarBackupDoDia();
      if (!result.ok) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: result.erro ?? "Falha no envio do backup" });
      }
      return result;
    }),
  }),
  // Kanban Column Settings
  // Notifications
  notifications: router({
    list: protectedProcedure
      .input(z.object({
        unreadOnly: z.boolean().optional(),
        limit: z.number().optional(),
      }).optional())
      .query(async ({ ctx, input }) => {
        if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
        return await db.getNotificationsByUserId(ctx.user.id, {
          unreadOnly: input?.unreadOnly,
          limit: input?.limit || 50,
        });
      }),

    unreadCount: protectedProcedure
      .query(async ({ ctx }) => {
        if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
        return await db.getUnreadNotificationCount(ctx.user.id);
      }),

    markAsRead: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
        const success = await db.markNotificationAsRead(input.id, ctx.user.id);
        return { success };
      }),

    markAllAsRead: protectedProcedure
      .mutation(async ({ ctx }) => {
        if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
        const success = await db.markAllNotificationsAsRead(ctx.user.id);
        return { success };
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
        const success = await db.deleteNotification(input.id, ctx.user.id);
        return { success };
      }),

    deleteAll: protectedProcedure
      .mutation(async ({ ctx }) => {
        if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
        const success = await db.deleteAllNotifications(ctx.user.id);
        return { success };
      }),
  }),

  // ============ CHAT SYSTEM ============
  /**
   * Conversas do chat de suporte.
   *
   * 🔒 **Todo endpoint que recebe um `conversationId` passa por `assertAcessoConversa`** — é a única
   * coisa que separa a conversa de quem pediu ajuda do resto do portal. Endpoint novo aqui começa
   * por ela; há trava em `server/chatAcesso.test.ts` varrendo este arquivo.
   */
  chat: router({
    // Conversa pelo id (usada pelo rótulo de retenção e para detectar encerramento)
    getConversation: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        await assertAcessoConversa(input.id, ctx.user.id);
        return await db.getConversationById(input.id);
      }),

    /* Escopada pelo próprio usuário (não recebe id), então dispensa a guarda: não há como pedir o
       histórico de outra pessoa. Alimenta o Histórico de conversas. */
    getMyConversations: protectedProcedure
      .query(({ ctx }) => listarConversasDoUsuario(ctx.user.id)),

    /**
     * O que está esperando resposta minha, com o chat FECHADO — alimenta o selo do botão flutuante
     * e o aviso (bipe + aba) de mensagem nova.
     *
     * Escopada pelo próprio usuário, como a de cima: é consulta de selo, roda o tempo todo, e não
     * receber id de fora é o que a torna segura sem depender de guarda por conversa.
     */
    naoLidas: protectedProcedure.query(({ ctx }) => contarNaoLidasDoUsuario(ctx.user.id)),

    /**
     * Marca/desmarca a conversa para **ficar salva** (fora da retenção de 3 dias).
     *
     * ⚠️ É do ATENDENTE, não de quem pediu atendimento: guardar histórico de conversa é decisão de
     * documentação, e quem responde pelo registro é o suporte. Se o solicitante pudesse desmarcar,
     * ele apagaria em 1 dia o que o suporte quis guardar.
     */
    fixarConversa: protectedProcedure
      .use(requirePermission(MODULES.SUPORTE, ACTIONS.UPDATE))
      .input(z.object({ id: z.number(), fixada: z.boolean() }))
      .mutation(async ({ ctx, input }) => {
        /* Guarda **além** da permissão: desmarcar arma a exclusão em 1 dia, então sem isto alguém
           do suporte apagaria a conversa de um atendimento que não é dele. */
        await assertAcessoConversa(input.id, ctx.user.id);
        const estado = alternarFixada(input.fixada, Date.now());
        const ok = await db.definirConversaFixada(input.id, estado);
        if (!ok) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Conversa não encontrada' });
        }
        return { success: true, ...estado };
      }),

    // Send a message
    sendMessage: protectedProcedure
      .input(z.object({
        conversationId: z.number(),
        content: z.string().min(1),
        messageType: z.enum(['text', 'file', 'image']).optional(),
        /* Chave emitida pelo upload para ESTA conversa; a URL sai dela. Era `attachmentUrl` livre:
           dava para mandar qualquer link como "imagem" do chat. */
        attachmentKey: z.string().optional(),
        attachmentName: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        await assertAcessoConversa(input.conversationId, ctx.user.id);
        const anexo = input.attachmentKey
          ? await arquivoDaPasta(input.attachmentKey, `chat/${input.conversationId}`)
          : null;
        const message = await db.sendMessage({
          conversationId: input.conversationId,
          content: input.content,
          messageType: input.messageType,
          attachmentUrl: anexo?.fileUrl,
          attachmentName: input.attachmentName,
          senderId: ctx.user.id,
          senderName: ctx.user.name,
          senderRole: ctx.user.role as 'user' | 'admin',
        });
        if (!message) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Falha ao enviar mensagem' });
        }
        return message;
      }),

    // Get messages from a conversation
    getMessages: protectedProcedure
      .input(z.object({
        conversationId: z.number(),
        limit: z.number().optional(),
        before: z.number().optional(),
      }))
      .query(async ({ ctx, input }) => {
        await assertAcessoConversa(input.conversationId, ctx.user.id);
        return await db.getConversationMessages(input.conversationId, {
          limit: input.limit,
          before: input.before,
        });
      }),

    /**
     * **O polling da conversa, numa consulta só**: mensagens novas + quem está digitando.
     *
     * Eram dois endpoints com ritmos próprios (mensagens a cada 3s, digitando a cada 2s), o que
     * dobrava o tráfego do chat em regime — e ainda deixava os dois dados chegando desencontrados,
     * com o "está digitando" de um instante e as mensagens de outro. São a mesma pergunta ("o que
     * mudou nesta conversa?"), então são uma chamada.
     */
    novidades: protectedProcedure
      .input(z.object({
        conversationId: z.number(),
        afterTimestamp: z.number(),
      }))
      .query(async ({ ctx, input }) => {
        await assertAcessoConversa(input.conversationId, ctx.user.id);
        const [mensagens, digitando] = await Promise.all([
          db.getNewMessages(input.conversationId, input.afterTimestamp),
          db.getTypingUsers(input.conversationId),
        ]);
        return { mensagens, digitando };
      }),

    // Mark messages as read
    markAsRead: protectedProcedure
      .input(z.object({ conversationId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await assertAcessoConversa(input.conversationId, ctx.user.id);
        const success = await db.markMessagesAsRead(input.conversationId, ctx.user.id);
        return { success };
      }),

    // Delete a message
    deleteMessage: protectedProcedure
      .input(z.object({ messageId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const success = await db.deleteMessage(input.messageId, ctx.user.id);
        if (!success) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Falha ao deletar mensagem' });
        }
        return { success: true };
      }),

    // Update typing status
    updateTyping: protectedProcedure
      .input(z.object({
        conversationId: z.number(),
        isTyping: z.boolean(),
      }))
      .mutation(async ({ ctx, input }) => {
        await assertAcessoConversa(input.conversationId, ctx.user.id);
        await db.updateTypingStatus(input.conversationId, ctx.user.id, input.isTyping);
        return { success: true };
      }),

    // Get conversation participants
    getParticipants: protectedProcedure
      .input(z.object({ conversationId: z.number() }))
      .query(async ({ ctx, input }) => {
        await assertAcessoConversa(input.conversationId, ctx.user.id);
        return await db.getConversationParticipants(input.conversationId);
      }),
  }),

  // ============ ONLINE STATUS ============
  onlineStatus: router({
    // Update current user's online status
    updateStatus: protectedProcedure
      .input(z.object({
        isOnline: z.boolean(),
        currentPage: z.string().optional(),
        statusMessage: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        await db.updateUserOnlineStatus({
          userId: ctx.user.id,
          userName: ctx.user.name,
          userRole: ctx.user.role as 'user' | 'admin',
          ...input,
        });
        return { success: true };
      }),

    // Get online operators/admins
    getOnlineOperators: protectedProcedure
      .query(async () => {
        return await db.getOnlineOperators();
      }),

    // Get all online users
    getAllOnline: protectedProcedure
      .query(async () => {
        return await db.getAllOnlineUsers();
      }),
  }),

  // ============ CHAT QUEUE ============
  chatQueue: router({
    // User enters the queue
    enterQueue: protectedProcedure
      /* Sem `priority`: a fila é por ordem de chegada e quem prioriza é o atendente (set/2026). */
      .input(z.object({
        ticketId: z.number().optional(),
        initialMessage: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const queueEntry = await db.addToQueue({
          userId: ctx.user.id,
          userName: ctx.user.name,
          ...input,
        });
        if (!queueEntry) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Falha ao entrar na fila' });
        }
        return queueEntry;
      }),

    // Get user's current queue status
    getMyStatus: protectedProcedure
      .query(async ({ ctx }) => {
        return await db.getUserQueueStatus(ctx.user.id);
      }),

    // Get user's position in queue
    getMyPosition: protectedProcedure
      .query(async ({ ctx }) => {
        return await db.getQueuePosition(ctx.user.id);
      }),

    // User leaves the queue
    leaveQueue: protectedProcedure
      .mutation(async ({ ctx }) => {
        const success = await db.cancelQueueEntry(ctx.user.id);
        return { success };
      }),

    // Fila de espera — ver `podeAtenderChat`
    getWaitingQueue: protectedProcedure
      .query(async ({ ctx }) => {
        if (!podeAtenderChat(ctx.user)) {
          throw new TRPCError({ code: 'FORBIDDEN', message: RECUSA_ATENDIMENTO });
        }
        return await db.getWaitingQueue();
      }),

    acceptChat: protectedProcedure
      .input(z.object({ queueId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        if (!podeAtenderChat(ctx.user)) {
          throw new TRPCError({ code: 'FORBIDDEN', message: RECUSA_ATENDIMENTO });
        }
        const result = await db.acceptChatFromQueue(input.queueId, ctx.user.id, ctx.user.name);
        if (!result) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Falha ao aceitar atendimento' });
        }
        return result;
      }),

    /**
     * **Transferir o atendimento** para outro atendente.
     *
     * Vai direto para quem foi escolhido — não volta para a fila —, e o histórico acompanha: o novo
     * atendente entra na conversa e lê o que já foi dito, senão o solicitante teria de repetir o
     * problema inteiro para a segunda pessoa.
     *
     * ⚠️ O destino é conferido **aqui**, contra `getAvailableOperators` (usuário ativo + presente no
     * portal + disponível + com capacidade) e a mesma regra pura que monta a lista na tela. Sem
     * isto, uma chamada direta à API jogaria o atendimento para quem fechou o navegador — e o
     * solicitante ficaria falando sozinho, agora sem ninguém responsável.
     *
     * A autoria não é conferida por leitura prévia: `transferirAtendimento` só transfere o que
     * estiver atribuído a quem pede (reivindicação atômica, mesma lição do `acceptChat`).
     */
    transferirAtendimento: protectedProcedure
      .input(z.object({ queueId: z.number(), paraOperadorId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        if (!podeAtenderChat(ctx.user)) {
          throw new TRPCError({ code: 'FORBIDDEN', message: RECUSA_ATENDIMENTO });
        }

        const disponiveis = await db.getAvailableOperators();
        const destino = disponiveis.find((op) => op.operatorId === input.paraOperadorId);
        if (!destino || !podeReceberTransferencia(destino, ctx.user.id)) {
          throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message: 'Este atendente não está disponível para receber a transferência.',
          });
        }

        const resultado = await transferirAtendimento({
          queueId: input.queueId,
          deOperadorId: ctx.user.id,
          deOperadorNome: ctx.user.name,
          paraOperadorId: destino.operatorId,
          paraOperadorNome: destino.operatorName,
        });

        if (!resultado.ok) {
          if (resultado.motivo === 'nao-e-seu') {
            throw new TRPCError({
              code: 'FORBIDDEN',
              message: 'Este atendimento não está mais com você.',
            });
          }
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Falha ao transferir o atendimento',
          });
        }

        /* Avisa no sino de quem recebeu: a transferência acontece na tela de OUTRA pessoa, e sem
           aviso ela só descobriria abrindo o painel por acaso. ⚠️ Nunca derruba a transferência —
           notificação é efeito colateral, e falhar aqui trocaria um incômodo por um bloqueio. */
        await db
          .createNotification({
            userId: destino.operatorId,
            type: 'system',
            title: 'Atendimento transferido para você',
            message: `${ctx.user.name} transferiu um atendimento de chat para você.`,
            referenceId: resultado.conversationId,
            referenceType: 'chat_conversa',
          })
          .catch((e) => console.error('[Chat] Falha ao notificar a transferência:', e));

        return { success: true, conversationId: resultado.conversationId };
      }),

    /**
     * Encerra o atendimento. Pode **quem atende** ou **quem pediu**.
     *
     * ⚠️ Não é só o atendente: o solicitante resolveu o problema, foi almoçar, abriu por engano —
     * e o atendimento ficava preso ocupando a fila e o operador até alguém do suporte lembrar de
     * fechar. Quem pediu é dono do próprio pedido.
     *
     * A checagem de dono é pelo BANCO (`getQueueEntryUserId`), não pelo que o cliente mandou:
     * senão bastaria chamar a API com o `queueId` de outra pessoa para derrubar o atendimento dela.
     */
    completeChat: protectedProcedure
      .input(z.object({ queueId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const donoId = await db.getQueueEntryUserId(input.queueId);
        const ehDono = donoId != null && donoId === ctx.user.id;
        if (!ehDono && !podeAtenderChat(ctx.user)) {
          throw new TRPCError({ code: 'FORBIDDEN', message: RECUSA_ATENDIMENTO });
        }
        const success = await db.completeChatFromQueue(input.queueId);
        if (!success) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Falha ao finalizar atendimento' });
        }
        return { success: true };
      }),

    // Get operator's active chats
    getMyActiveChats: protectedProcedure
      .query(async ({ ctx }) => {
        if (!podeAtenderChat(ctx.user)) {
          return [];
        }
        return await db.getOperatorActiveChats(ctx.user.id);
      }),
  }),

  // ============ OPERATOR AVAILABILITY ============
  operatorAvailability: router({
    // Update operator availability (admin only)
    updateAvailability: protectedProcedure
      .input(z.object({
        isAvailableForChat: z.boolean(),
        status: z.enum(['available', 'busy', 'away', 'offline']).optional(),
        maxConcurrentChats: z.number().optional(),
        statusMessage: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        if (!podeAtenderChat(ctx.user)) {
          throw new TRPCError({ code: 'FORBIDDEN', message: RECUSA_ATENDIMENTO });
        }
        const result = await db.updateOperatorAvailability({
          operatorId: ctx.user.id,
          operatorName: ctx.user.name,
          ...input,
        });
        if (!result) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Falha ao atualizar disponibilidade' });
        }
        return result;
      }),

    getMyAvailability: protectedProcedure
      .query(async ({ ctx }) => {
        if (!podeAtenderChat(ctx.user)) {
          return null;
        }
        const operators = await db.getAllOperatorsAvailability();
        return operators.find(op => op.operatorId === ctx.user.id) || null;
      }),

    getAllOperators: protectedProcedure
      .query(async ({ ctx }) => {
        if (!podeAtenderChat(ctx.user)) {
          throw new TRPCError({ code: 'FORBIDDEN', message: RECUSA_ATENDIMENTO });
        }
        return await db.getAllOperatorsAvailability();
      }),

    // Get available operators (for users to see)
    getAvailable: protectedProcedure
      .query(async () => {
        return await db.getAvailableOperators();
      }),

     // Get operator stats summary
    getStats: protectedProcedure
      .query(async () => {
        return await db.getOperatorStats();
      }),
  }),

  // ============ CHAT RATINGS ============
  chatRatings: router({
    // Submit a rating for a chat session
    submit: protectedProcedure
      .input(z.object({
        conversationId: z.number(),
        operatorId: z.number(),
        operatorName: z.string(),
        rating: z.number().min(1).max(5),
        comment: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        /* Avaliar é ato de quem foi atendido: a guarda impede nota em conversa alheia — que, sem
           ela, entraria na "nota média por atendente" de alguém que nunca falou com esta pessoa. */
        await assertAcessoConversa(input.conversationId, ctx.user.id);
        /* Uma conversa, uma nota. `submitChatRating` inseria sem checar e devolvia a PRIMEIRA linha
           da conversa: a segunda avaliação entrava na tabela e a resposta mostrava a antiga. */
        if (await jaAvaliada(input.conversationId)) {
          throw new TRPCError({
            code: 'CONFLICT',
            message: 'Este atendimento já foi avaliado.',
          });
        }
        const result = await db.submitChatRating({
          conversationId: input.conversationId,
          userId: ctx.user.id,
          userName: ctx.user.name,
          operatorId: input.operatorId,
          operatorName: input.operatorName,
          rating: input.rating,
          comment: input.comment,
        });
        if (!result) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Falha ao enviar avaliação' });
        }
        return result;
      }),

    /**
     * Resumo gerencial: cartões, distribuição por nota e ranking por atendente — na janela pedida.
     *
     * ⚠️ Permissão `suporte_indicadores`, **não `role === 'admin'`**, que era o que os endpoints
     * antigos exigiam: é a mesma régua da aba de Avaliações de chamado, para diretor enxergar sem
     * virar administrador do portal.
     */
    resumo: protectedProcedure
      .use(requirePermission(MODULES.SUPORTE_INDICADORES, ACTIONS.READ))
      .input(z.object({ intervalo: intervaloSchema }).optional())
      .query(({ input }) => resumoAvaliacoesChat(input?.intervalo)),

    /** Histórico paginado — sem o nome de quem avaliou (sigilo do avaliador). */
    listar: protectedProcedure
      .use(requirePermission(MODULES.SUPORTE_INDICADORES, ACTIONS.READ))
      .input(
        z.object({
          intervalo: intervaloSchema,
          operatorId: z.number().int().positive().nullish(),
          soComentario: z.boolean().default(false),
          page: z.number().int().min(1).default(1),
          pageSize: z.number().int().min(1).max(100).default(20),
        }),
      )
      .query(({ input }) => listarAvaliacoesChat(input)),
  }),

  // ============ DEV ACTIVITY & PRESENCE ============
  devActivity: router({
    // Get recent activities in the development module
    getRecent: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .input(z.object({ limit: z.number().optional() }).optional())
      .query(async ({ input }) => {
        return await db.getRecentDevActivities(input?.limit || 50);
      }),

    // Get activities for a specific project
    getByProject: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .input(z.object({ projectId: z.number(), limit: z.number().optional() }))
      .query(async ({ input }) => {
        return await db.getDevActivitiesByProject(input.projectId, input.limit || 30);
      }),

    // Get users currently active in the development module
    getPresence: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .query(async () => {
        return await db.getDevModulePresence();
      }),

    // Update heartbeat for dev module presence
    /* Presença é leitura: quem ABRE o painel se anuncia. Exigir Editar tiraria do feed quem só
       acompanha, e o feed existe justamente para mostrar quem está ali. */
    heartbeat: protectedProcedure
      .use(requirePermission(MODULES.DESENVOLVIMENTO, ACTIONS.READ))
      .input(z.object({ currentPage: z.string() }))
      .mutation(async ({ ctx, input }) => {
        await db.updateUserOnlineStatus({
          userId: ctx.user.id,
          userName: ctx.user.name,
          userRole: ctx.user.role as 'user' | 'admin',
          isOnline: true,
          currentPage: input.currentPage,
        });
        return { success: true };
      }),
  }),
});
export type AppRouter = typeof appRouter;
