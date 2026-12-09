import { eq, desc, asc, and, or, like, sql, gte, gt, lt, lte, ne, isNull, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { naJanela, numeroSql, somaSql, textoSql } from "./db/sqlAgregados";
import { condicaoIntervalo, condicoesFiltro } from "./db/suporteFiltros";
import { STATUS_ACOMPANHADOS, STATUS_VIVOS } from "@shared/chatFila";
import {
  contarPorStatus,
  PRIORIDADE_STATUS,
  statusEfetivo,
  type StatusOperador,
} from "@shared/chatOperadores";
import { type FiltrosChamado, type IntervaloData } from "@shared/suporteFiltros";
import { fimDoDia, hojeSP, inicioDoDia, somarDias } from "@shared/datas";
import { janelaDoIntervalo, marcosDaTransicao } from "@shared/suporteIndicadores";
import { 
  InsertUser, users, User,
  tickets, InsertTicket, Ticket,
  comments, InsertComment, Comment,
  activities, InsertActivity, Activity,
  attachments, InsertAttachment, Attachment,
  announcements, InsertAnnouncement, Announcement,
  announcementReads,
  projects, InsertProject, Project,
  projectPhases, InsertProjectPhase, ProjectPhase,
  projectComments, InsertProjectComment, ProjectComment,
  dailyTasks, InsertDailyTask, DailyTask,
  permissionGroups, InsertPermissionGroup, PermissionGroup,
  departments, InsertDepartment, Department,
  chatRatings, InsertChatRating, ChatRating,
  projectActivityHistory, InsertProjectActivityHistory, ProjectActivityHistory,
  ticketEvaluations, InsertTicketEvaluation, TicketEvaluation,
  projectAttachments, InsertProjectAttachment, ProjectAttachment
} from "../drizzle/schema";
import * as schema from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      // Fixa o fuso da conexão em UTC ('Z') para que as colunas TIMESTAMP sejam lidas/gravadas
      // de forma CONSISTENTE em qualquer servidor (dev em America/Sao_Paulo × produção em UTC).
      // Sem isso o mysql2 usa o fuso LOCAL do processo → o mesmo instante é interpretado com
      // deslocamento entre ambientes (ex.: o "há X sem leitura" do Monitor de Integrações divergia
      // entre dev e prod). Em produção (UTC) é no-op; só alinha o dev. A exibição em horário de
      // Santa Catarina fica na camada de apresentação (Intl com timeZone America/Sao_Paulo).
      const base = process.env.DATABASE_URL;
      const connStr = /[?&]timezone=/i.test(base)
        ? base
        : base + (base.includes("?") ? "&" : "?") + "timezone=Z";
      // TLS: obrigatório em bancos gerenciados (ex.: TiDB Cloud, usado na demo pública). Liga sozinho
      // quando o host é TiDB, ou com DATABASE_SSL=true. Usa a cadeia de CAs pública do Node.
      const useSsl = process.env.DATABASE_SSL === "true" || /tidbcloud\.com/i.test(base);
      _db = useSsl ? drizzle({ connection: { uri: connStr, ssl: { minVersion: "TLSv1.2" } } }) : drizzle(connStr);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// ============ USER QUERIES ============

/**
 * Cria um usuário interno.
 *
 * Atenção: o grupo entra INTEIRO (`grupo`), não como id. O modelo de permissão do portal é
 * cópia-na-atribuição: `sys_usuarios.permissions` guarda uma cópia do que o grupo tinha no momento
 * da atribuição, e é essa cópia que o `requirePermission` lê no servidor. Receber só o id deixava
 * passar a versão que gravava `groupId` e esquecia `permissions`.
 *
 * E o sintoma disso era pior que "sem acesso": o `auth.me` MESCLA as permissões do grupo na
 * resposta (`{...grupo, ...usuario}`), então o portal do recém-criado DESENHARIA os cards dos
 * módulos do grupo e cada chamada dentro deles voltaria FORBIDDEN — tela que promete o que o
 * servidor recusa. Com o grupo inteiro na assinatura, os dois campos saem do mesmo objeto e não há
 * como escrever um sem o outro. (Medido em set/2026: os 55 usuários de produção estavam em dia com
 * o grupo, então a divergência ainda não tinha chegado a ninguém.)
 */
export async function createUser(user: {
  name: string;
  email: string;
  passwordHash: string;
  departmentId?: number;
  grupo?: { id: number; permissions: unknown } | null;
  role?: 'user' | 'admin';
}): Promise<User | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    const result = await db.insert(users).values({
      name: user.name,
      email: user.email,
      passwordHash: user.passwordHash,
      loginMethod: 'internal',
      role: user.role || 'user',
      departmentId: user.departmentId,
      groupId: user.grupo?.id,
      // A cópia-na-atribuição descrita acima: sem esta linha o usuário nascia com o grupo e sem acesso.
      ...(user.grupo ? { permissions: user.grupo.permissions } : {}),
    });
    
    const insertId = result[0].insertId;
    const created = await db.select().from(users).where(eq(users.id, insertId)).limit(1);
    return created.length > 0 ? created[0] : null;
  } catch (error) {
    console.error("[Database] Failed to create user:", error);
    throw error;
  }
}

export async function getUserByEmail(email: string): Promise<User | undefined> {
  const db = await getDb();
  if (!db) return undefined;

  const result = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function upsertOAuthUser(user: {
  openId: string;
  name?: string;
  email?: string;
}): Promise<void> {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const existingUser = await db.select().from(users).where(eq(users.openId, user.openId)).limit(1);
    
    if (existingUser.length > 0) {
      // Update existing user
      await db.update(users).set({
        lastSignedIn: new Date(),
        ...(user.name && { name: user.name }),
        ...(user.email && { email: user.email }),
      }).where(eq(users.openId, user.openId));
    } else {
      // Create new OAuth user
      await db.insert(users).values({
        openId: user.openId,
        name: user.name || 'Usuário OAuth',
        email: user.email || `${user.openId}@oauth.local`,
        loginMethod: 'oauth',
        role: user.openId === ENV.ownerOpenId ? 'admin' : 'user',
        lastSignedIn: new Date(),
      });
    }
  } catch (error) {
    console.error("[Database] Failed to upsert OAuth user:", error);
    throw error;
  }
}

// Legacy function for OAuth compatibility
export async function upsertUser(user: InsertUser): Promise<void> {
  if (user.openId) {
    await upsertOAuthUser({
      openId: user.openId,
      name: user.name || undefined,
      email: user.email || undefined,
    });
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

/**
 * Remove campos sensíveis (o `passwordHash` bcrypt) de um objeto de usuário ANTES de devolver ao
 * cliente. Use em TODA borda tRPC que retorna usuário(s) — o hash nunca deve sair do servidor.
 * As funções de DB continuam trazendo a linha completa (login/troca-de-senha/backup precisam).
 */
export function sanitizeUser<T extends { passwordHash?: unknown } | null | undefined>(
  user: T,
): T extends null | undefined ? null : Omit<NonNullable<T>, "passwordHash"> {
  if (!user) return null as never;
  const { passwordHash: _omit, ...rest } = user as NonNullable<T> & { passwordHash?: unknown };
  return rest as never;
}

export async function getUserById(id: number) {
  const db = await getDb();
  if (!db) return undefined;

  const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function getAllUsers() {
  const db = await getDb();
  if (!db) return [];

  return await db.select().from(users).orderBy(users.name);
}

/** Mapa leve id→foto, SÓ de quem tem foto (payload pequeno). Pra mostrar avatar de terceiros em listas/chamados. */
export async function getUserAvatars(): Promise<{ id: number; avatarUrl: string }[]> {
  const db = await getDb();
  if (!db) return [];

  const rows = await db.select({ id: users.id, avatarUrl: users.avatarUrl }).from(users);
  return rows.filter((r): r is { id: number; avatarUrl: string } => typeof r.avatarUrl === "string" && r.avatarUrl.length > 0);
}

export async function getUsersByRole(role: 'admin' | 'user') {
  const db = await getDb();
  if (!db) return [];

  return await db.select().from(users)
    .where(eq(users.role, role))
    .orderBy(users.name);
}

/**
 * **Usuário ativo**: aprovado **e** habilitado. É a definição única de quem pode aparecer em
 * qualquer seletor, filtro ou lista de destinatários do portal.
 *
 * ⚠️ Antes existia só o "aprovado" — e desabilitar alguém o tirava do login, mas **não** das
 * telas: o desligado continuava aparecendo para ser escolhido como solicitante de chamado,
 * responsável de projeto, menção no comentário e destinatário de alerta (set/2026). Habilitar/
 * desabilitar é o gesto que o RH usa no desligamento, então ele tem de valer em toda parte.
 *
 * A tela de **Gerenciamento de Usuários** é a única exceção proposital: ela usa `getAllUsers`,
 * porque é onde se vê e se reativa quem está desabilitado.
 */
export const USUARIO_ATIVO = eq(users.enabled, true);

/**
 * Colunas que um usuário expõe para OUTRO usuário. Lista explícita, e não `select()` + remoção do
 * que é secreto: assim uma coluna sensível nova (um token, um hash) **não vaza por esquecimento** —
 * ela simplesmente não entra. `server/db.test.ts` trava a lista contra nomes suspeitos.
 *
 * ⚠️ Corrige um vazamento real (set/2026): `users.list` devolvia `db.select()` cru, **sem**
 * `sanitizeUser`, então qualquer usuário autenticado lia o `passwordHash` de todo mundo.
 */
export const COLUNAS_USUARIO_PUBLICO = {
  id: users.id,
  name: users.name,
  email: users.email,
  role: users.role,
  departmentId: users.departmentId,
  groupId: users.groupId,
  avatarUrl: users.avatarUrl,
} as const;

/**
 * Usuários que podem ser escolhidos em qualquer lugar do portal (seletores, filtros, menções,
 * destinatários). Ponto ÚNICO: quem lista gente para escolher chama isto e ganha as duas garantias
 * — só ativos, e nada de secreto no payload.
 */
export async function getUsuariosAtivos() {
  const db = await getDb();
  if (!db) return [];

  return await db
    .select(COLUNAS_USUARIO_PUBLICO)
    .from(users)
    .where(USUARIO_ATIVO)
    .orderBy(users.name);
}

export async function updateUserRole(id: number, role: 'user' | 'admin'): Promise<User | null> {
  const db = await getDb();
  if (!db) return null;

  await db.update(users).set({ role }).where(eq(users.id, id));
  
  const updated = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return updated.length > 0 ? updated[0] : null;
}

export async function updateUserLastSignIn(id: number): Promise<void> {
  const db = await getDb();
  if (!db) return;

  await db.update(users).set({ lastSignedIn: new Date() }).where(eq(users.id, id));
}

export async function deleteUser(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const result = await db.delete(users).where(eq(users.id, id));
  return result[0].affectedRows > 0;
}

export async function updateUserData(id: number, data: { name?: string; email?: string }): Promise<User | null> {
  const db = await getDb();
  if (!db) return null;

  const updateData: any = {};
  if (data.name) updateData.name = data.name;
  if (data.email) updateData.email = data.email;

  if (Object.keys(updateData).length === 0) return null;

  await db.update(users)
    .set(updateData)
    .where(eq(users.id, id));

  const updated = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return updated[0] || null;
}

/** Auto-serviço de perfil: atualiza nome/foto/whatsapp do próprio usuário (campos com `undefined` são ignorados; `null`/'' limpam). */
export async function updateUserProfile(
  id: number,
  data: { name?: string; avatarUrl?: string | null; whatsapp?: string | null },
): Promise<User | null> {
  const db = await getDb();
  if (!db) return null;

  const updateData: Record<string, unknown> = {};
  if (data.name !== undefined) updateData.name = data.name;
  if (data.avatarUrl !== undefined) updateData.avatarUrl = data.avatarUrl;
  if (data.whatsapp !== undefined) updateData.whatsapp = data.whatsapp;
  if (Object.keys(updateData).length === 0) {
    const atual = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return atual[0] || null;
  }

  await db.update(users).set(updateData).where(eq(users.id, id));
  const updated = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return updated[0] || null;
}

export async function updateUserPassword(id: number, passwordHash: string): Promise<User | null> {
  const db = await getDb();
  if (!db) return null;

  await db.update(users)
    .set({ passwordHash })
    .where(eq(users.id, id));

  const updated = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return updated[0] || null;
}

export async function toggleUserEnabled(id: number, enabled: boolean): Promise<User | null> {
  const db = await getDb();
  if (!db) return null;

  await db.update(users)
    .set({ enabled })
    .where(eq(users.id, id));

  const updated = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return updated[0] || null;
}

export async function updateUserPermissions(id: number, permissions: string[]): Promise<User | null> {
  const db = await getDb();
  if (!db) return null;

  // Convert array of module names to object format for consistency
  // {chamados: true, suporte: true, ...}
  const permissionsObj: Record<string, boolean> = {};
  for (const module of permissions) {
    permissionsObj[module] = true;
  }

  await db.update(users)
    .set({ permissions: permissionsObj as any })
    .where(eq(users.id, id));

  const updated = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return updated[0] || null;
}

export async function updateUserPermissionsGranular(
  id: number,
  permissions: Record<string, { create: boolean; read: boolean; update: boolean; delete: boolean }>
): Promise<User | null> {
  const db = await getDb();
  if (!db) return null;

  // Store granular CRUD permissions as JSON object
  await db.update(users)
    .set({ permissions: permissions as any, updatedAt: new Date() })
    .where(eq(users.id, id));

  const updated = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return updated[0] || null;
}

// ============ TICKET QUERIES ============

export async function createTicket(ticket: InsertTicket): Promise<Ticket | null> {
  const db = await getDb();
  if (!db) return null;

  // Sanitize ticket data - convert empty strings to null for optional fields
  const sanitizedTicket = {
    ...ticket,
    assignedToId: ticket.assignedToId || null,
    assignedToName: ticket.assignedToName || null,
  };

  const result = await db.insert(tickets).values(sanitizedTicket);
  const insertId = result[0].insertId;
  
  const created = await db.select().from(tickets).where(eq(tickets.id, insertId)).limit(1);
  return created.length > 0 ? created[0] : null;
}

export async function getTicketById(id: number): Promise<Ticket | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.select().from(tickets).where(eq(tickets.id, id)).limit(1);
  return result.length > 0 ? result[0] : null;
}

export async function getTicketByTicketId(ticketId: string): Promise<Ticket | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.select().from(tickets).where(eq(tickets.ticketId, ticketId)).limit(1);
  return result.length > 0 ? result[0] : null;
}

export async function getAllTickets(filters?: {
  status?: string;
  priority?: string;
  departmentId?: number;
  search?: string;
  creatorId?: number; // Filter by creator (fallback if no group)
  groupId?: number; // Filter by permission group - users in same group see each other's tickets
  /**
   * Filtros multi-seleção do painel (status, prioridade, setor, responsável, categoria).
   * Traduzidos pelo MESMO builder que os Indicadores usam — ver `server/db/suporteFiltros.ts`.
   * Os campos `status`/`priority`/`departmentId` acima são os antigos de valor único; seguem
   * porque o job de auto-close os usa.
   */
  filtros?: FiltrosChamado;
  /** Intervalo de ABERTURA do chamado (`createdAt`) — a coluna "Criado" da tabela. */
  intervalo?: IntervaloData;
}): Promise<Ticket[]> {
  const db = await getDb();
  if (!db) return [];

  let query = db.select().from(tickets);
  
  const conditions = [];
  
  // Filter by group: users in the same permission group see each other's tickets
  if (filters?.groupId) {
    // Get all user IDs that belong to the same group
    const groupMembers = await db.select({ id: users.id })
      .from(users)
      .where(eq(users.groupId, filters.groupId));
    
    const memberIds = groupMembers.map(m => m.id);
    
    if (memberIds.length > 0) {
      conditions.push(inArray(tickets.createdById, memberIds));
    } else {
      // No members in group, show only own tickets
      if (filters?.creatorId) {
        conditions.push(eq(tickets.createdById, filters.creatorId));
      }
    }
  } else if (filters?.creatorId) {
    // Fallback: if user has no group, show only their own tickets
    conditions.push(eq(tickets.createdById, filters.creatorId));
  }
  
  if (filters?.status && filters.status !== 'all') {
    conditions.push(eq(tickets.status, filters.status as any));
  }
  if (filters?.priority && filters.priority !== 'all') {
    conditions.push(eq(tickets.priority, filters.priority as any));
  }
  if (filters?.departmentId) {
    conditions.push(eq(tickets.departmentId, filters.departmentId));
  }
  if (filters?.search) {
    conditions.push(
      or(
        like(tickets.title, `%${filters.search}%`),
        like(tickets.description, `%${filters.search}%`),
        like(tickets.ticketId, `%${filters.search}%`)
      )
    );
  }

  conditions.push(...condicoesFiltro(filters?.filtros));
  const noIntervalo = condicaoIntervalo(filters?.intervalo);
  if (noIntervalo) conditions.push(noIntervalo);

  if (conditions.length > 0) {
    query = query.where(and(...conditions)) as any;
  }

  return await query.orderBy(desc(tickets.createdAt));
}

export async function updateTicket(id: number, data: Partial<InsertTicket>): Promise<Ticket | null> {
  const db = await getDb();
  if (!db) return null;

  const agora = Date.now();

  /**
   * Estampa os marcos de atendimento AQUI, no ponto único por onde passa toda alteração de
   * chamado (rotina de update, kanban, avaliação do solicitante). Fazer isso no router deixaria
   * de fora quem chama `updateTicket` direto — e um marco que falha às vezes é pior que não ter
   * marco. A regra em si é pura e testada: `marcosDaTransicao`.
   */
  let marcos: Partial<InsertTicket> = {};
  if (data.status !== undefined) {
    const atual = await getTicketById(id);
    if (atual && atual.status !== data.status) {
      marcos = marcosDaTransicao(
        {
          status: atual.status,
          firstResponseAt: atual.firstResponseAt ?? null,
          resolvedAt: atual.resolvedAt ?? null,
        },
        data.status,
        agora,
      );
    }
  }

  await db.update(tickets).set({
    ...data,
    ...marcos,
    updatedAt: agora,
  }).where(eq(tickets.id, id));

  return await getTicketById(id);
}

export async function deleteTicket(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  // Delete related data first
  await db.delete(comments).where(eq(comments.ticketId, id));
  await db.delete(activities).where(eq(activities.ticketId, id));
  await db.delete(attachments).where(eq(attachments.ticketId, id));
  
  const result = await db.delete(tickets).where(eq(tickets.id, id));
  return result[0].affectedRows > 0;
}

export async function getNextTicketNumber(): Promise<number> {
  const db = await getDb();
  if (!db) return 1;

  // Use MAX(id) instead of COUNT(*) to avoid duplicate ticketIds when tickets are deleted
  const result = await db.select({ maxId: somaSql(sql`COALESCE(MAX(id), 0)`) }).from(tickets);
  return (result[0]?.maxId || 0) + 1;
}

// ============ COMMENT QUERIES ============

export async function createComment(comment: InsertComment): Promise<Comment | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.insert(comments).values(comment);
  const insertId = result[0].insertId;
  
  const created = await db.select().from(comments).where(eq(comments.id, insertId)).limit(1);
  return created.length > 0 ? created[0] : null;
}

export async function getCommentsByTicketId(ticketId: number): Promise<Comment[]> {
  const db = await getDb();
  if (!db) return [];

  return await db.select().from(comments).where(eq(comments.ticketId, ticketId)).orderBy(desc(comments.createdAt));
}

export async function deleteComment(commentId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const result = await db.delete(comments).where(eq(comments.id, commentId));
  return result[0].affectedRows > 0;
}

// ============ ACTIVITY QUERIES ============

export async function createActivity(activity: InsertActivity): Promise<Activity | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.insert(activities).values(activity);
  const insertId = result[0].insertId;
  
  const created = await db.select().from(activities).where(eq(activities.id, insertId)).limit(1);
  return created.length > 0 ? created[0] : null;
}

export async function getActivitiesByTicketId(ticketId: number): Promise<Activity[]> {
  const db = await getDb();
  if (!db) return [];

  return await db.select().from(activities).where(eq(activities.ticketId, ticketId)).orderBy(desc(activities.createdAt));
}

// ============ ATTACHMENT QUERIES ============

export async function createAttachment(attachment: InsertAttachment): Promise<Attachment | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.insert(attachments).values(attachment);
  const insertId = result[0].insertId;
  
  const created = await db.select().from(attachments).where(eq(attachments.id, insertId)).limit(1);
  return created.length > 0 ? created[0] : null;
}

export async function getAttachmentsByTicketId(ticketId: number): Promise<Attachment[]> {
  const db = await getDb();
  if (!db) return [];

  return await db.select().from(attachments).where(eq(attachments.ticketId, ticketId)).orderBy(desc(attachments.createdAt));
}

/**
 * Um anexo pelo id — existe para a guarda de acesso descobrir a QUAL chamado ele pertence.
 *
 * O `ticketId` tem de sair do banco, nunca do corpo da requisição: quem chama escolheria um
 * chamado que pode ver para apagar o anexo de um que não pode.
 */
export async function getAttachmentById(id: number): Promise<Attachment | null> {
  const db = await getDb();
  if (!db) return null;

  const achados = await db.select().from(attachments).where(eq(attachments.id, id)).limit(1);
  return achados.length > 0 ? achados[0] : null;
}

export async function deleteAttachment(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const result = await db.delete(attachments).where(eq(attachments.id, id));
  return result[0].affectedRows > 0;
}

/**
 * Remove os anexos de UM comentário — usado quando o comentário é apagado.
 *
 * Sem isto, apagar um comentário deixaria as imagens dele órfãs: a linha continua na tabela com um
 * `commentId` que não existe mais, some da tela (nenhum comentário a reivindica) e ainda assim
 * aparece no backup e na contagem. Como o comentário é o dono, ele leva as imagens junto.
 */
export async function deleteAttachmentsByCommentId(commentId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const result = await db.delete(attachments).where(eq(attachments.commentId, commentId));
  return result[0].affectedRows;
}

// ============ ANNOUNCEMENT QUERIES ============

export async function createAnnouncement(announcement: InsertAnnouncement): Promise<Announcement | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.insert(announcements).values(announcement);
  const insertId = result[0].insertId;
  
  const created = await db.select().from(announcements).where(eq(announcements.id, insertId)).limit(1);
  return created.length > 0 ? created[0] : null;
}

/**
 * Comunicados no ar para UM usuário, cada um já sabendo se ele o abriu (`lido`).
 *
 * ⚠️ O `lido` vem no MESMO retorno, por `LEFT JOIN`, e não numa segunda consulta: com duas idas, a
 * lista chegaria antes das leituras e todo aviso já lido piscaria por um instante a cada carga da
 * home — justamente o efeito que o pulso existe para evitar.
 */
export async function getActiveAnnouncementsForUser(
  userId: number,
): Promise<(Announcement & { lido: boolean })[]> {
  const db = await getDb();
  if (!db) return [];

  const now = Date.now();
  const linhas = await db
    .select({ comunicado: announcements, leituraId: announcementReads.id })
    .from(announcements)
    .leftJoin(
      announcementReads,
      and(
        eq(announcementReads.announcementId, announcements.id),
        eq(announcementReads.userId, userId),
      ),
    )
    .where(
      and(
        eq(announcements.isActive, 1),
        or(
          sql`${announcements.expiresAt} IS NULL`,
          sql`${announcements.expiresAt} > ${now}`
        )
      )
    )
    .orderBy(desc(announcements.createdAt));

  return linhas.map((l) => ({ ...l.comunicado, lido: l.leituraId != null }));
}

/**
 * Registra que o usuário abriu o comunicado. Idempotente pela UNIQUE — reabrir o mesmo aviso não
 * cria linha nova nem reescreve a data da PRIMEIRA leitura, que é a informação que interessa.
 */
export async function markAnnouncementRead(
  announcementId: number,
  userId: number,
): Promise<void> {
  const db = await getDb();
  if (!db) return;

  await db
    .insert(announcementReads)
    .values({ announcementId, userId, readAt: Date.now() })
    .onDuplicateKeyUpdate({ set: { announcementId } });
}

/** Leituras de um comunicado — chamado ao excluí-lo, para não deixar linha apontando para o nada. */
export async function deleteAnnouncementReads(announcementId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const result = await db
    .delete(announcementReads)
    .where(eq(announcementReads.announcementId, announcementId));
  return result[0].affectedRows;
}

export async function updateAnnouncement(id: number, data: Partial<InsertAnnouncement>): Promise<Announcement | null> {
  const db = await getDb();
  if (!db) return null;

  await db.update(announcements).set(data).where(eq(announcements.id, id));
  
  const updated = await db.select().from(announcements).where(eq(announcements.id, id)).limit(1);
  return updated.length > 0 ? updated[0] : null;
}

export async function deleteAnnouncement(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const result = await db.delete(announcements).where(eq(announcements.id, id));
  return result[0].affectedRows > 0;
}

// ============ STATISTICS ============

export async function getTicketStats() {
  const db = await getDb();
  if (!db) return { total: 0, open: 0, inProgress: 0, resolved: 0 };

  const allTickets = await db.select().from(tickets);
  
  return {
    total: allTickets.length,
    open: allTickets.filter(t => t.status === 'Novos').length,
    inProgress: allTickets.filter(t => t.status === 'Em Andamento').length,
    resolved: allTickets.filter(t => t.status === 'Em Análise' || t.status === 'Pendente ERP').length,
  };
}

// Export db object for tests
export const db = {
  getTickets: getAllTickets,
  getTicketById,
  createTicket,
  updateTicket,
};

// ============ PROJECT QUERIES ============

export async function createProject(project: InsertProject): Promise<Project | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.insert(projects).values(project);
  const insertId = result[0].insertId;
  
  const created = await db.select().from(projects).where(eq(projects.id, insertId)).limit(1);
  return created.length > 0 ? created[0] : null;
}

export async function getProjectById(id: number): Promise<Project | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
  return result.length > 0 ? result[0] : null;
}

export async function getProjectByProjectId(projectId: string): Promise<Project | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.select().from(projects).where(eq(projects.projectId, projectId)).limit(1);
  return result.length > 0 ? result[0] : null;
}

export async function getAllProjects(filters?: {
  status?: string;
  priority?: string;
  sector?: string;
  projectType?: string;
  search?: string;
}): Promise<Project[]> {
  const db = await getDb();
  if (!db) return [];

  let query = db.select().from(projects);
  
  const conditions = [];
  
  if (filters?.status && filters.status !== 'all') {
    conditions.push(eq(projects.status, filters.status as any));
  }
  if (filters?.priority && filters.priority !== 'all') {
    conditions.push(eq(projects.priority, filters.priority as any));
  }
  
  if (filters?.sector) {
    conditions.push(eq(projects.sector, filters.sector as any));
  }
  if (filters?.projectType && filters.projectType !== 'all') {
    conditions.push(eq(projects.projectType, filters.projectType as any));
  }
  if (filters?.search) {
    conditions.push(
      or(
        like(projects.name, `%${filters.search}%`),
        like(projects.description, `%${filters.search}%`),
        like(projects.projectId, `%${filters.search}%`)
      )
    );
  }

  if (conditions.length > 0) {
    query = query.where(and(...conditions)) as any;
  }

  // Order by kanbanOrder (when set) first, then by createdAt desc as fallback
  // This ensures drag-and-drop order is preserved after page refresh
  return await (query as any).orderBy(
    sql`CASE WHEN ${projects.kanbanOrder} IS NULL THEN 1 ELSE 0 END`,
    asc(projects.kanbanOrder),
    desc(projects.createdAt)
  );
}

export async function updateProject(id: number, data: Partial<InsertProject>): Promise<Project | null> {
  const db = await getDb();
  if (!db) return null;

  await db.update(projects).set({
    ...data,
    updatedAt: Date.now(),
  }).where(eq(projects.id, id));

  return await getProjectById(id);
}

export async function deleteProject(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  // Delete related phases first
  await db.delete(projectPhases).where(eq(projectPhases.projectId, id));
  
  const result = await db.delete(projects).where(eq(projects.id, id));
  return result[0].affectedRows > 0;
}

export async function getNextProjectNumber(): Promise<number> {
  const db = await getDb();
  if (!db) return 1;

  const result = await db.select({ 
    maxNum: somaSql(sql`COALESCE(MAX(CAST(SUBSTRING(projectId, 6) AS UNSIGNED)), 0)`) 
  }).from(projects);
  return (result[0]?.maxNum || 0) + 1;
}

// ============ PROJECT PHASE QUERIES ============

export async function createProjectPhase(phase: InsertProjectPhase): Promise<ProjectPhase | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.insert(projectPhases).values(phase);
  const insertId = result[0].insertId;
  
  const created = await db.select().from(projectPhases).where(eq(projectPhases.id, insertId)).limit(1);
  return created.length > 0 ? created[0] : null;
}

export async function getPhasesByProjectId(projectId: number): Promise<ProjectPhase[]> {
  const db = await getDb();
  if (!db) return [];

  return await db.select().from(projectPhases)
    .where(eq(projectPhases.projectId, projectId))
    .orderBy(projectPhases.order);
}

export async function updateProjectPhase(id: number, data: Partial<InsertProjectPhase>): Promise<ProjectPhase | null> {
  const db = await getDb();
  if (!db) return null;

  await db.update(projectPhases).set({
    ...data,
    updatedAt: Date.now(),
  }).where(eq(projectPhases.id, id));

  const updated = await db.select().from(projectPhases).where(eq(projectPhases.id, id)).limit(1);
  return updated.length > 0 ? updated[0] : null;
}

export async function deleteProjectPhase(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  // Get phase to find projectId
  const phase = await db.select().from(projectPhases).where(eq(projectPhases.id, id)).limit(1);
  if (phase.length > 0) {
    // Update project's updatedAt timestamp
    await db.update(projects).set({ updatedAt: Date.now() }).where(eq(projects.id, phase[0].projectId));
  }

  const result = await db.delete(projectPhases).where(eq(projectPhases.id, id));
  return result[0].affectedRows > 0;
}

export async function updateProjectProgress(projectId: number): Promise<void> {
  const db = await getDb();
  if (!db) return;

  const phases = await getPhasesByProjectId(projectId);
  if (phases.length === 0) return;

  const completedPhases = phases.filter(p => p.status === 'Concluída').length;
  const progress = Math.round((completedPhases / phases.length) * 100);

  await db.update(projects).set({ progress, updatedAt: Date.now() }).where(eq(projects.id, projectId));
}

// ============ PROJECT COMMENT QUERIES ============

export async function createProjectComment(comment: InsertProjectComment): Promise<ProjectComment | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    const result = await db.insert(projectComments).values(comment);
    const insertId = (result as any)[0]?.insertId;
    if (!insertId) return null;
    
    // Update project's updatedAt timestamp
    await db.update(projects).set({ updatedAt: Date.now() }).where(eq(projects.id, comment.projectId));
    
    const [newComment] = await db.select().from(projectComments).where(eq(projectComments.id, Number(insertId)));
    return newComment || null;
  } catch (error) {
    console.error("[Database] Failed to create project comment:", error);
    return null;
  }
}

export async function getProjectComments(projectId: number): Promise<ProjectComment[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    return await db.select().from(projectComments).where(eq(projectComments.projectId, projectId)).orderBy(desc(projectComments.createdAt));
  } catch (error) {
    console.error("[Database] Failed to get project comments:", error);
    return [];
  }
}

export async function deleteProjectComment(commentId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    // Get comment to find projectId
    const comment = await db.select().from(projectComments).where(eq(projectComments.id, commentId)).limit(1);
    if (comment.length > 0) {
      // Update project's updatedAt timestamp
      await db.update(projects).set({ updatedAt: Date.now() }).where(eq(projects.id, comment[0].projectId));
    }
    
    await db.delete(projectComments).where(eq(projectComments.id, commentId));
    return true;
  } catch (error) {
    console.error("[Database] Failed to delete project comment:", error);
    return false;
  }
}

// ============ PROJECT ANALYTICS ============

export async function getProjectAnalytics() {
  const db = await getDb();
  if (!db) return null;

  try {
    const allProjects = await db.select().from(projects);
    const now = Date.now();

    const total = allProjects.length;
    const byStatus = {
      planejamento: allProjects.filter(p => p.status === 'Planejamento').length,
      emAndamento: allProjects.filter(p => p.status === 'Em Andamento').length,
      emPausa: allProjects.filter(p => p.status === 'Em Pausa').length,
      concluido: allProjects.filter(p => p.status === 'Concluído').length,
      cancelado: allProjects.filter(p => p.status === 'Cancelado').length,
    };

    const byPriority = {
      baixa: allProjects.filter(p => p.priority === 'Baixa').length,
      media: allProjects.filter(p => p.priority === 'Média').length,
      alta: allProjects.filter(p => p.priority === 'Alta').length,
      critica: allProjects.filter(p => p.priority === 'Crítica').length,
    };

    // Projects with deadline in next 7 days
    const sevenDaysFromNow = now + (7 * 24 * 60 * 60 * 1000);
    const upcomingDeadlines = allProjects.filter(
      p => p.endDate && p.endDate > now && p.endDate <= sevenDaysFromNow && p.status !== 'Concluído'
    );

    // Overdue projects
    const overdue = allProjects.filter(
      p => p.endDate && p.endDate < now && p.status !== 'Concluído' && p.status !== 'Cancelado'
    );

    // Average progress
    const activeProjects = allProjects.filter(
      p => p.status !== 'Concluído' && p.status !== 'Cancelado'
    );
    const avgProgress = activeProjects.length > 0
      ? Math.round(activeProjects.reduce((sum, p) => sum + (p.progress || 0), 0) / activeProjects.length)
      : 0;

    return {
      total,
      byStatus,
      byPriority,
      upcomingDeadlines: upcomingDeadlines.length,
      overdue: overdue.length,
      avgProgress,
      criticalProjects: overdue.slice(0, 5).map(p => ({
        id: p.id,
        name: p.name,
        priority: p.priority,
        endDate: p.endDate,
        progress: p.progress,
      })),
    };
  } catch (error) {
    console.error('[Database] Failed to get project analytics:', error);
    return null;
  }
}

export async function getTodayProjectTasks() {
  const db = await getDb();
  if (!db) return [];

  try {
    /* Bordas do dia de SP (shared/datas.ts): com setHours, a VM em UTC virava o dia às 21h. */
    const todayStart = inicioDoDia(Date.now());
    const todayEnd = fimDoDia(Date.now()) + 1;

    // Get phases that should be worked on today (within date range or in progress)
    const phases = await db
      .select({
        id: projectPhases.id,
        name: projectPhases.name,
        status: projectPhases.status,
        projectId: projectPhases.projectId,
        projectName: projects.name,
        startDate: projectPhases.startDate,
        endDate: projectPhases.endDate,
        priority: projects.priority,
      })
      .from(projectPhases)
      .leftJoin(projects, eq(projectPhases.projectId, projects.id))
      .where(
        and(
          eq(projectPhases.status, 'Em Andamento'),
          eq(projects.status, 'Em Andamento')
        )
      );

    return phases;
  } catch (error) {
    console.error('[Database] Failed to get today tasks:', error);
    return [];
  }
}

// ============ DAILY TASKS ============

export async function createDailyTask(task: InsertDailyTask): Promise<DailyTask | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.insert(dailyTasks).values(task);
  const insertId = result[0].insertId;
  
  const created = await db.select().from(dailyTasks).where(eq(dailyTasks.id, insertId)).limit(1);
  return created.length > 0 ? created[0] : null;
}

export async function getDailyTasksByProjectId(projectId: number): Promise<DailyTask[]> {
  const db = await getDb();
  if (!db) return [];

  return await db.select().from(dailyTasks)
    .where(eq(dailyTasks.projectId, projectId))
    .orderBy(desc(dailyTasks.dueDate));
}

export async function getDailyTaskById(id: number): Promise<DailyTask | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.select().from(dailyTasks).where(eq(dailyTasks.id, id)).limit(1);
  return result.length > 0 ? result[0] : null;
}

export async function getTodayDailyTasks(): Promise<DailyTask[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    /* Bordas do dia de SP (shared/datas.ts): com setHours, a VM em UTC virava o dia às 21h. */
    const todayStart = inicioDoDia(Date.now());
    const todayEnd = fimDoDia(Date.now()) + 1;

    return await db.select().from(dailyTasks)
      .where(
        and(
          gte(dailyTasks.dueDate, todayStart),
          lt(dailyTasks.dueDate, todayEnd)
        )
      )
      .orderBy(dailyTasks.priority, dailyTasks.dueDate);
  } catch (error) {
    console.error('[Database] Failed to get today daily tasks:', error);
    return [];
  }
}

export async function updateDailyTask(id: number, data: Partial<InsertDailyTask>): Promise<DailyTask | null> {
  const db = await getDb();
  if (!db) return null;

  await db.update(dailyTasks).set({
    ...data,
    updatedAt: Date.now(),
  }).where(eq(dailyTasks.id, id));

  return await getDailyTaskById(id);
}

export async function completeDailyTask(id: number): Promise<DailyTask | null> {
  const db = await getDb();
  if (!db) return null;

  await db.update(dailyTasks).set({
    status: 'Concluída',
    completedAt: Date.now(),
    updatedAt: Date.now(),
  }).where(eq(dailyTasks.id, id));

  return await getDailyTaskById(id);
}

export async function deleteDailyTask(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const result = await db.delete(dailyTasks).where(eq(dailyTasks.id, id));
  return result[0].affectedRows > 0;
}

// ============ PERMISSION GROUPS ============

export async function getPermissionGroups(): Promise<PermissionGroup[]> {
  const db = await getDb();
  if (!db) return [];

  return await db.select().from(permissionGroups).orderBy(permissionGroups.name);
}

export async function getPermissionGroupById(id: number): Promise<PermissionGroup | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.select().from(permissionGroups).where(eq(permissionGroups.id, id)).limit(1);
  return result.length > 0 ? result[0] : null;
}

/**
 * O grupo que usuários novos herdam, ou `null` se ninguém marcou um.
 *
 * `limit(1)` com ordem explícita para a resposta não depender da ordem que o MySQL resolver
 * devolver — mas o caso de dois padrões não deve existir: quem marca um desmarca os outros
 * (`tornarPadraoExclusivo`).
 */
export async function getGrupoPadrao(): Promise<PermissionGroup | null> {
  const db = await getDb();
  if (!db) return null;

  const achados = await db
    .select()
    .from(permissionGroups)
    .where(eq(permissionGroups.isDefault, true))
    .orderBy(permissionGroups.id)
    .limit(1);
  return achados.length > 0 ? achados[0] : null;
}

/**
 * Garante que só UM grupo carrega a marca de padrão: desmarca todos os outros.
 *
 * Atenção: "Padrão" responde a uma pergunta de resposta única — em que grupo cai quem acabou de se
 * cadastrar. Com dois marcados a resposta passaria a depender da ordem das linhas, e a tela
 * mostraria dois selos "Padrão" sem dizer qual vale. Desmarcar os outros no momento da marcação é
 * o que mantém a promessa do selo verdadeira.
 */
async function tornarPadraoExclusivo(idQueFicaPadrao: number): Promise<void> {
  const db = await getDb();
  if (!db) return;

  await db
    .update(permissionGroups)
    .set({ isDefault: false, updatedAt: Date.now() })
    .where(and(eq(permissionGroups.isDefault, true), ne(permissionGroups.id, idQueFicaPadrao)));
}

/**
 * Define o grupo padrão, ou tira o padrão de todos com `null`.
 *
 * Desmarca ANTES de marcar: na ordem inversa, uma falha no meio deixaria dois grupos padrão, que é
 * o estado que a exclusividade existe para impedir. Falhando assim, o pior caso é ficar sem padrão
 * nenhum — e sem padrão o portal volta ao comportamento antigo (conta nova entra sem acesso), que
 * é seguro.
 */
export async function definirGrupoPadrao(id: number | null): Promise<PermissionGroup | null> {
  const db = await getDb();
  if (!db) return null;

  await db
    .update(permissionGroups)
    .set({ isDefault: false, updatedAt: Date.now() })
    .where(eq(permissionGroups.isDefault, true));

  if (id === null) return null;

  await db
    .update(permissionGroups)
    .set({ isDefault: true, updatedAt: Date.now() })
    .where(eq(permissionGroups.id, id));

  return await getPermissionGroupById(id);
}

export async function createPermissionGroup(group: {
  name: string;
  description?: string;
  permissions: Record<string, boolean | { create: boolean; read: boolean; update: boolean; delete: boolean }>;
  isDefault?: boolean;
}): Promise<PermissionGroup | null> {
  const db = await getDb();
  if (!db) return null;

  const now = Date.now();
  const result = await db.insert(permissionGroups).values({
    name: group.name,
    description: group.description || null,
    permissions: group.permissions as any,
    isDefault: group.isDefault || false,
    createdAt: now,
    updatedAt: now,
  });

  const insertId = Number(result[0].insertId);
  if (group.isDefault) await tornarPadraoExclusivo(insertId);
  return await getPermissionGroupById(insertId);
}

export async function updatePermissionGroup(
  id: number,
  data: {
    name?: string;
    description?: string;
    permissions?: Record<string, boolean | { create: boolean; read: boolean; update: boolean; delete: boolean }>;
    isDefault?: boolean;
  }
): Promise<PermissionGroup | null> {
  const db = await getDb();
  if (!db) return null;

  const updateData: any = {
    ...data,
    updatedAt: Date.now(),
  };

  if (data.permissions) {
    updateData.permissions = data.permissions;
  }

  await db.update(permissionGroups).set(updateData).where(eq(permissionGroups.id, id));

  if (data.isDefault) await tornarPadraoExclusivo(id);

  return await getPermissionGroupById(id);
}

export async function deletePermissionGroup(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  // First, remove group assignment from users
  await db.update(users).set({ groupId: null }).where(eq(users.groupId, id));

  const result = await db.delete(permissionGroups).where(eq(permissionGroups.id, id));
  return result[0].affectedRows > 0;
}

export async function getUsersByGroup(groupId: number): Promise<User[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    return await db.select().from(users).where(eq(users.groupId, groupId));
  } catch (error) {
    console.error("[Database] Failed to get users by group:", error);
    return [];
  }
}

/**
 * Põe (ou tira) o usuário de um grupo.
 *
 * Atenção: grava SÓ o vínculo. A versão anterior copiava as permissões do grupo por cima da coluna
 * do usuário, e com o grupo virando **referência viva** (ver `shared/permissoesEfetivas.ts`) essa
 * cópia passou a ser o problema em vez da solução: ela congelaria o grupo no momento da
 * atribuição, e tirar um módulo do grupo depois não tiraria de ninguém — o admin revogaria o
 * acesso e ele continuaria valendo, sem nada na tela dizer isso.
 *
 * `sys_usuarios.permissions` guarda agora só o que foi concedido **individualmente**, além do
 * grupo. Sair do grupo, por isso, não apaga esses extras: eles nunca foram do grupo.
 */
export async function assignGroupToUser(userId: number, groupId: number | null): Promise<User | null> {
  const db = await getDb();
  if (!db) return null;

  if (groupId !== null) {
    const grupo = await getPermissionGroupById(groupId);
    if (!grupo) return null;
  }

  await db.update(users).set({ groupId }).where(eq(users.id, userId));

  const user = await getUserById(userId);
  return user || null;
}

// ============ DEPARTMENT QUERIES ============

export async function createDepartment(data: { name: string; description?: string }): Promise<Department | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    const result = await db.insert(departments).values({
      name: data.name,
      description: data.description,
    });
    
    const insertId = result[0].insertId;
    const created = await db.select().from(departments).where(eq(departments.id, insertId)).limit(1);
    return created.length > 0 ? created[0] : null;
  } catch (error) {
    console.error("[Database] Failed to create department:", error);
    throw error;
  }
}

export async function getAllDepartments(): Promise<Department[]> {
  const db = await getDb();
  if (!db) return [];

  return await db.select().from(departments).orderBy(departments.name);
}

export async function getDepartmentById(id: number): Promise<Department | null> {
  const db = await getDb();
  if (!db) return null;

  const result = await db.select().from(departments).where(eq(departments.id, id)).limit(1);
  return result.length > 0 ? result[0] : null;
}

export async function updateDepartment(id: number, data: { name?: string; description?: string }): Promise<Department | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    await db.update(departments).set(data).where(eq(departments.id, id));
    return await getDepartmentById(id);
  } catch (error) {
    console.error("[Database] Failed to update department:", error);
    throw error;
  }
}

export async function deleteDepartment(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    // First, remove department assignment from users
    await db.update(users).set({ departmentId: null }).where(eq(users.departmentId, id));

    const result = await db.delete(departments).where(eq(departments.id, id));
    return result[0].affectedRows > 0;
  } catch (error) {
    console.error("[Database] Failed to delete department:", error);
    throw error;
  }
}

export async function assignDepartmentToUser(userId: number, departmentId: number | null): Promise<User | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    await db.update(users).set({ departmentId }).where(eq(users.id, userId));
    const user = await getUserById(userId);
    return user || null;
  } catch (error) {
    console.error("[Database] Failed to assign department to user:", error);
    throw error;
  }
}

// ============ PRODUCTS ============

// ============ PURCHASE ORDERS ============

// ==================== Purchasing Tasks Functions ====================

// ============================================
// Kanban Column Settings
// ============================================

// ============ NOTIFICATION QUERIES ============

const notifications = (schema as any).notifications;
type Notification = any;
type InsertNotification = any;

export async function createNotification(notification: {
  userId: number;
  type: 'stock_critical' | 'stock_low' | 'request_created' | 'request_updated' | 'request_completed' | 'task_assigned' | 'task_due_soon' | 'ticket_created' | 'ticket_updated' | 'ticket_comment' | 'ticket_assigned' | 'ticket_status_changed' | 'mention' | 'system';
  title: string;
  message: string;
  referenceId?: number | string;
  referenceType?: string;
  actionUrl?: string;
}): Promise<Notification | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    const result = await db.insert(notifications).values({
      ...notification,
      referenceId: notification.referenceId ? Number(notification.referenceId) : undefined,
      isRead: false,
      createdAt: Date.now(),
    });
    
    const insertId = result[0].insertId;
    const created = await db.select().from(notifications).where(eq(notifications.id, insertId)).limit(1);
    return created.length > 0 ? created[0] : null;
  } catch (error) {
    console.error("[Database] Failed to create notification:", error);
    throw error;
  }
}

export async function getNotificationsByUserId(userId: number, options?: {
  unreadOnly?: boolean;
  limit?: number;
}): Promise<Notification[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    let conditions = [eq(notifications.userId, userId)];
    
    if (options?.unreadOnly) {
      conditions.push(eq(notifications.isRead, false));
    }
    
    let query = db.select().from(notifications)
      .where(and(...conditions))
      .orderBy(desc(notifications.createdAt));
    
    if (options?.limit) {
      query = query.limit(options.limit) as any;
    }
    
    return await query;
  } catch (error) {
    console.error("[Database] Failed to get notifications:", error);
    return [];
  }
}

export async function getUnreadNotificationCount(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  try {
    const result = await db.select({ count: somaSql(sql`count(*)`) })
      .from(notifications)
      .where(and(
        eq(notifications.userId, userId),
        eq(notifications.isRead, false)
      ));
    
    return result[0]?.count || 0;
  } catch (error) {
    console.error("[Database] Failed to get unread count:", error);
    return 0;
  }
}

export async function markNotificationAsRead(id: number, userId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    const result = await db.update(notifications)
      .set({ isRead: true })
      .where(and(
        eq(notifications.id, id),
        eq(notifications.userId, userId)
      ));
    
    return result[0].affectedRows > 0;
  } catch (error) {
    console.error("[Database] Failed to mark notification as read:", error);
    return false;
  }
}

export async function markAllNotificationsAsRead(userId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    await db.update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, userId));
    
    return true;
  } catch (error) {
    console.error("[Database] Failed to mark all notifications as read:", error);
    return false;
  }
}

export async function deleteNotification(id: number, userId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    const result = await db.delete(notifications)
      .where(and(
        eq(notifications.id, id),
        eq(notifications.userId, userId)
      ));
    
    return result[0].affectedRows > 0;
  } catch (error) {
    console.error("[Database] Failed to delete notification:", error);
    return false;
  }
}

export async function deleteAllNotifications(userId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    await db.delete(notifications)
      .where(eq(notifications.userId, userId));
    
    return true;
  } catch (error) {
    console.error("[Database] Failed to delete all notifications:", error);
    return false;
  }
}

// ============ CHAT SYSTEM ============

// Import chat tables from schema
const chatConversations = (schema as any).chatConversations;
const chatParticipants = (schema as any).chatParticipants;
const chatMessages = (schema as any).chatMessages;
const userOnlineStatus = (schema as any).userOnlineStatus;

type ChatConversation = any;
type InsertChatConversation = any;
type ChatParticipant = any;
type InsertChatParticipant = any;
type ChatMessage = any;
type InsertChatMessage = any;
type UserOnlineStatus = any;
type InsertUserOnlineStatus = any;

// ============ CONVERSATION QUERIES ============

export async function getConversationById(id: number): Promise<ChatConversation | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    const result = await db.select().from(chatConversations)
      .where(eq(chatConversations.id, id))
      .limit(1);
    
    return result.length > 0 ? result[0] : null;
  } catch (error) {
    console.error("[Database] Failed to get conversation:", error);
    return null;
  }
}

/**
 * O usuário participa desta conversa?
 *
 * É a base da autorização do chat. Até set/2026 **nenhum** endpoint de `chat` verificava isso: a
 * consulta de mensagens filtrava só por `conversationId`, então qualquer pessoa autenticada lia — e
 * escrevia — em qualquer atendimento trocando um número na chamada. Como o chat carrega print de
 * tela e texto solto, isso expunha o que as pessoas escrevem achando que é conversa privada.
 *
 * ⚠️ `leftAt` nulo é exigido: quem saiu (ou foi removido) da conversa deixa de alcançá-la.
 */
export async function ehParticipanteDaConversa(
  conversationId: number,
  userId: number,
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const linhas = await db
    .select({ id: chatParticipants.id })
    .from(chatParticipants)
    .where(
      and(
        eq(chatParticipants.conversationId, conversationId),
        eq(chatParticipants.userId, userId),
        isNull(chatParticipants.leftAt),
      ),
    )
    .limit(1);
  return linhas.length > 0;
}

/**
 * Marca/desmarca a conversa como salva. As DUAS colunas mudam juntas — o estado vem pronto de
 * `alternarFixada` (shared), que é quem garante que marcar limpa a desmarcação anterior.
 */
export async function definirConversaFixada(
  id: number,
  estado: { fixada: boolean; desmarcadaEm: number | null },
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const r = await db
    .update(chatConversations)
    .set({ ...estado, updatedAt: Date.now() })
    .where(eq(chatConversations.id, id));
  return r[0].affectedRows > 0;
}

// ============ MESSAGE QUERIES ============

export async function sendMessage(data: {
  conversationId: number;
  senderId: number;
  senderName: string;
  senderRole: 'user' | 'operator' | 'admin';
  content: string;
  messageType?: 'text' | 'file' | 'image';
  attachmentUrl?: string;
  attachmentName?: string;
}): Promise<ChatMessage | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    const now = Date.now();
    
    const result = await db.insert(chatMessages).values({
      conversationId: data.conversationId,
      senderId: data.senderId,
      senderName: data.senderName,
      senderRole: data.senderRole,
      content: data.content,
      messageType: data.messageType || 'text',
      attachmentUrl: data.attachmentUrl,
      attachmentName: data.attachmentName,
      createdAt: now,
    });

    // Update conversation lastMessageAt
    await db.update(chatConversations)
      .set({ lastMessageAt: now, updatedAt: now })
      .where(eq(chatConversations.id, data.conversationId));

    const messageId = result[0].insertId;
    const created = await db.select().from(chatMessages)
      .where(eq(chatMessages.id, messageId))
      .limit(1);
    
    return created.length > 0 ? created[0] : null;
  } catch (error) {
    console.error("[Database] Failed to send message:", error);
    return null;
  }
}

export async function getConversationMessages(
  conversationId: number,
  options?: { limit?: number; before?: number }
): Promise<ChatMessage[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    let conditions = [
      eq(chatMessages.conversationId, conversationId),
      eq(chatMessages.isDeleted, false),
    ];

    if (options?.before) {
      conditions.push(lt(chatMessages.createdAt, options.before));
    }

    let query = db.select()
      .from(chatMessages)
      .where(and(...conditions))
      .orderBy(desc(chatMessages.createdAt));

    if (options?.limit) {
      query = query.limit(options.limit) as any;
    }

    const messages = await query;
    return messages.reverse(); // Return in chronological order
  } catch (error) {
    console.error("[Database] Failed to get messages:", error);
    return [];
  }
}

export async function getNewMessages(
  conversationId: number,
  afterTimestamp: number
): Promise<ChatMessage[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    const messages = await db.select()
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.conversationId, conversationId),
          gt(chatMessages.createdAt, afterTimestamp),
          eq(chatMessages.isDeleted, false)
        )
      )
      .orderBy(asc(chatMessages.createdAt));

    return messages;
  } catch (error) {
    console.error("[Database] Failed to get new messages:", error);
    return [];
  }
}

export async function markMessagesAsRead(
  conversationId: number,
  userId: number
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    await db.update(chatParticipants)
      .set({ lastReadAt: Date.now() })
      .where(
        and(
          eq(chatParticipants.conversationId, conversationId),
          eq(chatParticipants.userId, userId)
        )
      );
    
    return true;
  } catch (error) {
    console.error("[Database] Failed to mark messages as read:", error);
    return false;
  }
}

export async function deleteMessage(
  messageId: number,
  userId: number
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    const result = await db.update(chatMessages)
      .set({ isDeleted: true, deletedAt: Date.now() })
      .where(
        and(
          eq(chatMessages.id, messageId),
          /* Só o AUTOR apaga a própria mensagem — a condição está no `WHERE` de propósito: é a
             mesma operação que autoriza e que grava, então não há janela entre conferir e agir. */
          eq(chatMessages.senderId, userId)
        )
      );

    /* ⚠️ O retorno tem de refletir o que aconteceu. Antes era `return true` fixo, ignorando o
       resultado: apagar mensagem de outro (ou um id inexistente) afetava 0 linhas e a API
       respondia "apagada" — a tela confirmaria uma exclusão que o banco recusou. */
    return result[0].affectedRows > 0;
  } catch (error) {
    console.error("[Database] Failed to delete message:", error);
    return false;
  }
}

// ============ TYPING INDICATOR ============

export async function updateTypingStatus(
  conversationId: number,
  userId: number,
  isTyping: boolean
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    await db.update(chatParticipants)
      .set({ 
        isTyping,
        typingUpdatedAt: Date.now()
      })
      .where(
        and(
          eq(chatParticipants.conversationId, conversationId),
          eq(chatParticipants.userId, userId)
        )
      );
    
    return true;
  } catch (error) {
    console.error("[Database] Failed to update typing status:", error);
    return false;
  }
}

export async function getTypingUsers(conversationId: number): Promise<{ userId: number; userName: string }[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    // Get users who are typing and updated within last 5 seconds
    const fiveSecondsAgo = Date.now() - 5000;
    
    const typing = await db.select({
      userId: chatParticipants.userId,
      userName: chatParticipants.userName,
    })
      .from(chatParticipants)
      .where(
        and(
          eq(chatParticipants.conversationId, conversationId),
          eq(chatParticipants.isTyping, true),
          gt(chatParticipants.typingUpdatedAt, fiveSecondsAgo)
        )
      );

    return typing;
  } catch (error) {
    console.error("[Database] Failed to get typing users:", error);
    return [];
  }
}

// ============ ONLINE STATUS ============

export async function updateUserOnlineStatus(data: {
  userId: number;
  userName: string;
  userRole: 'user' | 'admin';
  isOnline: boolean;
  currentPage?: string;
  statusMessage?: string;
}): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    // Try to update existing record
    const existing = await db.select().from(userOnlineStatus)
      .where(eq(userOnlineStatus.userId, data.userId))
      .limit(1);

    if (existing.length > 0) {
      await db.update(userOnlineStatus)
        .set({
          isOnline: data.isOnline,
          lastActivityAt: Date.now(),
          currentPage: data.currentPage,
          statusMessage: data.statusMessage || 'Disponível',
        })
        .where(eq(userOnlineStatus.userId, data.userId));
    } else {
      await db.insert(userOnlineStatus).values({
        userId: data.userId,
        userName: data.userName,
        userRole: data.userRole,
        isOnline: data.isOnline,
        lastActivityAt: Date.now(),
        currentPage: data.currentPage,
        statusMessage: data.statusMessage || 'Disponível',
      });
    }
    
    return true;
  } catch (error) {
    console.error("[Database] Failed to update online status:", error);
    return false;
  }
}

export async function getOnlineOperators(): Promise<UserOnlineStatus[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    // Consider users online if they were active in the last 2 minutes
    const twoMinutesAgo = Date.now() - 120000;
    
    const operators = await db.select()
      .from(userOnlineStatus)
      .where(
        and(
          eq(userOnlineStatus.userRole, 'admin'),
          eq(userOnlineStatus.isOnline, true),
          gt(userOnlineStatus.lastActivityAt, twoMinutesAgo)
        )
      );

    return operators;
  } catch (error) {
    console.error("[Database] Failed to get online operators:", error);
    return [];
  }
}

export async function getAllOnlineUsers(): Promise<UserOnlineStatus[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    const twoMinutesAgo = Date.now() - 120000;
    
    const users = await db.select()
      .from(userOnlineStatus)
      .where(
        and(
          eq(userOnlineStatus.isOnline, true),
          gt(userOnlineStatus.lastActivityAt, twoMinutesAgo)
        )
      );

    return users;
  } catch (error) {
    console.error("[Database] Failed to get online users:", error);
    return [];
  }
}

// ============ PARTICIPANT QUERIES ============

export async function getConversationParticipants(conversationId: number): Promise<ChatParticipant[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    const participants = await db.select()
      .from(chatParticipants)
      .where(
        and(
          eq(chatParticipants.conversationId, conversationId),
          isNull(chatParticipants.leftAt)
        )
      );

    return participants;
  } catch (error) {
    console.error("[Database] Failed to get participants:", error);
    return [];
  }
}

// ============ CHAT QUEUE FUNCTIONS ============

const chatQueue = (schema as any).chatQueue;
type ChatQueue = any;
const operatorAvailability = (schema as any).operatorAvailability;
type OperatorAvailability = any;

/**
 * Add user to chat queue
 */
export async function addToQueue(data: {
  userId: number;
  userName: string;
  ticketId?: number;
  initialMessage?: string;
}): Promise<ChatQueue | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    // Check if user is already in queue
    const existing = await db.select().from(chatQueue)
      .where(
        and(
          eq(chatQueue.userId, data.userId),
          inArray(chatQueue.status, [...STATUS_VIVOS])
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return existing[0]; // Already in queue
    }

    // Get next position
    const lastInQueue = await db.select({ maxPos: numeroSql(sql`MAX(position)`) })
      .from(chatQueue)
      .where(eq(chatQueue.status, 'waiting'));
    
    const nextPosition = (lastInQueue[0]?.maxPos || 0) + 1;

    const result = await db.insert(chatQueue).values({
      userId: data.userId,
      userName: data.userName,
      ticketId: data.ticketId,
      position: nextPosition,
      status: 'waiting',
      initialMessage: data.initialMessage,
      enteredAt: Date.now(),
    });

    const queueId = result[0].insertId;
    const created = await db.select().from(chatQueue)
      .where(eq(chatQueue.id, queueId))
      .limit(1);

    return created.length > 0 ? created[0] : null;
  } catch (error) {
    console.error("[Database] Failed to add to queue:", error);
    return null;
  }
}

/**
 * Situação atual do pedido de atendimento de um usuário.
 *
 * ⚠️ A lista de status vem de **`STATUS_ACOMPANHADOS`** (shared), e inclui `completed` de propósito:
 * este endpoint é o único canal por onde a tela de quem pediu descobre que o atendimento acabou.
 * A lista escrita à mão aqui não tinha `completed`, então ao encerrar a consulta passava a devolver
 * `null` — a janela ficava eternamente "conectada" e a modal de avaliação nunca abria. Ver o
 * cabeçalho de `shared/chatFila.ts`; há teste travando a relação entre as duas listas.
 */
export async function getUserQueueStatus(userId: number): Promise<ChatQueue | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    const status = await db.select().from(chatQueue)
      .where(
        and(
          eq(chatQueue.userId, userId),
          inArray(chatQueue.status, [...STATUS_ACOMPANHADOS])
        )
      )
      /* Mais recente primeiro: um `completed` antigo nunca esconde o pedido de agora. */
      .orderBy(desc(chatQueue.enteredAt))
      .limit(1);

    return status.length > 0 ? status[0] : null;
  } catch (error) {
    console.error("[Database] Failed to get user queue status:", error);
    return null;
  }
}

/**
 * Get all users waiting in queue (for operators)
 */
export async function getWaitingQueue(): Promise<ChatQueue[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    /**
     * **Ordem de chegada, e só.** A fila tinha um campo de prioridade (normal/alta/urgente) que
     * nunca foi usado: o cliente mandava sempre `normal`, e a ordenação `desc(priority)` sobre
     * TEXTO colocava "alta" **atrás** de "normal" (alfabeticamente `high < normal < urgent`) — um
     * bug latente esperando a primeira vez que alguém marcasse prioridade.
     *
     * Removido por decisão do negócio (set/2026): quem prioriza é o atendente, olhando a fila. A
     * coluna física continua em `chat_fila` com o default, porque `DROP COLUMN` é irreversível e
     * não paga o risco — mas nada no código a escreve ou lê.
     */
    const queue = await db.select().from(chatQueue)
      .where(eq(chatQueue.status, 'waiting'))
      .orderBy(asc(chatQueue.position));

    return queue;
  } catch (error) {
    console.error("[Database] Failed to get waiting queue:", error);
    return [];
  }
}

/**
 * Get queue position for a user
 */
export async function getQueuePosition(userId: number): Promise<{ position: number; total: number } | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    const userQueue = await db.select().from(chatQueue)
      .where(
        and(
          eq(chatQueue.userId, userId),
          eq(chatQueue.status, 'waiting')
        )
      )
      .limit(1);

    if (userQueue.length === 0) return null;

    const userPosition = userQueue[0].position;

    // Count how many are ahead
    const ahead = await db.select({ count: somaSql(sql`COUNT(*)`) })
      .from(chatQueue)
      .where(
        and(
          eq(chatQueue.status, 'waiting'),
          lt(chatQueue.position, userPosition)
        )
      );

    const total = await db.select({ count: somaSql(sql`COUNT(*)`) })
      .from(chatQueue)
      .where(eq(chatQueue.status, 'waiting'));

    return {
      position: (ahead[0]?.count || 0) + 1,
      total: total[0]?.count || 0,
    };
  } catch (error) {
    console.error("[Database] Failed to get queue position:", error);
    return null;
  }
}

/**
 * Aceitar um atendimento da fila (ação do operador).
 *
 * ⚠️ **A entrada é REIVINDICADA antes de qualquer coisa ser criada.** Antes, a função lia o status,
 * conferia `=== 'waiting'` em JavaScript e só depois gravava: dois operadores clicando no mesmo
 * item — o que a fila compartilhada torna provável, não hipotético — passavam os dois pela
 * conferência e **criavam duas conversas** para o mesmo pedido, cada um falando numa, com a fila
 * apontando para a última.
 *
 * A reivindicação é um `UPDATE ... WHERE status = 'waiting'`, que o MySQL resolve atomicamente:
 * quem chega depois afeta **0 linhas** e recebe `null` (o router transforma em erro na tela). O
 * estado intermediário é `assigned` — que já existia no enum e continua sendo "vivo" para
 * `getMyStatus`, então quem espera não vê a tela piscar enquanto a conversa é montada.
 */
export async function acceptChatFromQueue(
  queueId: number,
  operatorId: number,
  operatorName: string
): Promise<{ queue: ChatQueue; conversation: ChatConversation } | null> {
  const db = await getDb();
  if (!db) return null;

  const now = Date.now();

  /* Reivindica: só UM operador sai daqui com linha afetada. */
  const reivindicacao = await db
    .update(chatQueue)
    .set({ status: 'assigned', assignedOperatorId: operatorId, assignedOperatorName: operatorName })
    .where(and(eq(chatQueue.id, queueId), eq(chatQueue.status, 'waiting')));
  if (reivindicacao[0].affectedRows === 0) return null;

  try {
    const queueEntry = await db.select().from(chatQueue)
      .where(eq(chatQueue.id, queueId))
      .limit(1);
    if (queueEntry.length === 0) return null;

    const entry = queueEntry[0];

    // Create conversation
    const convResult = await db.insert(chatConversations).values({
      ticketId: entry.ticketId,
      title: entry.initialMessage?.substring(0, 50) || 'Chat de Suporte',
      type: 'support_request',
      status: 'active',
      createdById: entry.userId,
      createdByName: entry.userName,
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const conversationId = convResult[0].insertId;

    // Add participants
    await db.insert(chatParticipants).values([
      {
        conversationId,
        userId: entry.userId,
        userName: entry.userName,
        role: 'user',
        joinedAt: now,
      },
      {
        conversationId,
        userId: operatorId,
        userName: operatorName,
        role: 'operator',
        joinedAt: now,
      },
    ]);

    /**
     * A descrição que o solicitante escreveu ao entrar na fila vira a **primeira mensagem** da
     * conversa.
     *
     * Antes ela só existia em `chat_fila.initialMessage` e como título: o operador lia na fila e,
     * ao aceitar, a conversa abria com um "Fulano aceitou o atendimento" e mais nada. Quem pediu
     * achava que já tinha explicado; quem atendia precisava perguntar de novo o que acabara de ler.
     *
     * ⚠️ Vai com o horário em que foi ESCRITA (`enteredAt`), não com o de agora: é quando a pessoa
     * falou, e isso também garante que ela fique **antes** da mensagem de sistema — com os dois no
     * mesmo milissegundo, a ordenação por `createdAt` ficaria a cargo do acaso.
     */
    const descricao = entry.initialMessage?.trim();
    if (descricao) {
      await db.insert(chatMessages).values({
        conversationId,
        senderId: entry.userId,
        senderName: entry.userName,
        senderRole: 'user',
        content: descricao,
        messageType: 'text',
        createdAt: entry.enteredAt,
      });
    }

    // Add system message
    await db.insert(chatMessages).values({
      conversationId,
      senderId: operatorId,
      senderName: 'Sistema',
      senderRole: 'system',
      content: `${operatorName} aceitou o atendimento`,
      messageType: 'system',
      createdAt: now,
    });

    // Update queue entry
    await db.update(chatQueue)
      .set({
        status: 'in_progress',
        conversationId,
        assignedOperatorId: operatorId,
        assignedOperatorName: operatorName,
        acceptedAt: now,
      })
      .where(eq(chatQueue.id, queueId));

    // Update operator active chats count
    await db.update(operatorAvailability)
      .set({
        currentActiveChats: sql`currentActiveChats + 1`,
        lastActiveAt: now,
        updatedAt: now,
      })
      .where(eq(operatorAvailability.operatorId, operatorId));

    // Get updated records
    const updatedQueue = await db.select().from(chatQueue)
      .where(eq(chatQueue.id, queueId))
      .limit(1);

    const conversation = await db.select().from(chatConversations)
      .where(eq(chatConversations.id, conversationId))
      .limit(1);

    return {
      queue: updatedQueue[0],
      conversation: conversation[0],
    };
  } catch (error) {
    console.error("[Database] Failed to accept chat from queue:", error);
    /* Devolve a entrada à fila. Sem isto, uma falha depois da reivindicação deixaria o pedido
       preso em `assigned` para sempre: some da fila de espera (que só lista `waiting`) e nunca
       vira conversa — quem pediu ficaria esperando um atendimento que não existe mais. */
    await db
      .update(chatQueue)
      .set({ status: 'waiting', assignedOperatorId: null, assignedOperatorName: null })
      .where(and(eq(chatQueue.id, queueId), eq(chatQueue.status, 'assigned')))
      .catch((e) => console.error("[Database] Failed to release queue entry:", e));
    return null;
  }
}

/**
 * Complete/close a chat from queue
 */
/**
 * De quem é este atendimento na fila. Serve à autorização de **finalizar**: além de quem atende,
 * quem PEDIU o atendimento pode encerrá-lo — e o servidor precisa saber se o pedido é dele.
 */
export async function getQueueEntryUserId(queueId: number): Promise<number | null> {
  const db = await getDb();
  if (!db) return null;

  const linhas = await db
    .select({ userId: chatQueue.userId })
    .from(chatQueue)
    .where(eq(chatQueue.id, queueId))
    .limit(1);
  return linhas.length > 0 ? Number(linhas[0].userId) : null;
}

export async function completeChatFromQueue(queueId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    const queueEntry = await db.select().from(chatQueue)
      .where(eq(chatQueue.id, queueId))
      .limit(1);

    if (queueEntry.length === 0) return false;

    const entry = queueEntry[0];
    const now = Date.now();

    // Update queue
    await db.update(chatQueue)
      .set({
        status: 'completed',
        completedAt: now,
      })
      .where(eq(chatQueue.id, queueId));

    // Update conversation if exists
    if (entry.conversationId) {
      await db.update(chatConversations)
        .set({ status: 'resolved', updatedAt: now })
        .where(eq(chatConversations.id, entry.conversationId));
    }

    // Decrease operator active chats
    if (entry.assignedOperatorId) {
      await db.update(operatorAvailability)
        .set({
          currentActiveChats: sql`GREATEST(currentActiveChats - 1, 0)`,
          updatedAt: now,
        })
        .where(eq(operatorAvailability.operatorId, entry.assignedOperatorId));
    }

    return true;
  } catch (error) {
    console.error("[Database] Failed to complete chat from queue:", error);
    return false;
  }
}

/**
 * Cancel queue entry (user leaves queue)
 */
export async function cancelQueueEntry(userId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  try {
    await db.update(chatQueue)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(chatQueue.userId, userId),
          eq(chatQueue.status, 'waiting')
        )
      );

    return true;
  } catch (error) {
    console.error("[Database] Failed to cancel queue entry:", error);
    return false;
  }
}

// ============ OPERATOR AVAILABILITY FUNCTIONS ============

/**
 * Update operator availability
 */
export async function updateOperatorAvailability(data: {
  operatorId: number;
  operatorName: string;
  isAvailableForChat: boolean;
  status?: 'available' | 'busy' | 'away' | 'offline';
  maxConcurrentChats?: number;
  statusMessage?: string;
}): Promise<OperatorAvailability | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    const now = Date.now();
    
    // Check if record exists
    const existing = await db.select().from(operatorAvailability)
      .where(eq(operatorAvailability.operatorId, data.operatorId))
      .limit(1);

    if (existing.length > 0) {
      await db.update(operatorAvailability)
        .set({
          operatorName: data.operatorName,
          isAvailableForChat: data.isAvailableForChat,
          status: data.status || (data.isAvailableForChat ? 'available' : 'offline'),
          maxConcurrentChats: data.maxConcurrentChats ?? existing[0].maxConcurrentChats,
          statusMessage: data.statusMessage,
          lastActiveAt: now,
          updatedAt: now,
        })
        .where(eq(operatorAvailability.operatorId, data.operatorId));
    } else {
      await db.insert(operatorAvailability).values({
        operatorId: data.operatorId,
        operatorName: data.operatorName,
        isAvailableForChat: data.isAvailableForChat,
        status: data.status || (data.isAvailableForChat ? 'available' : 'offline'),
        maxConcurrentChats: data.maxConcurrentChats || 3,
        currentActiveChats: 0,
        statusMessage: data.statusMessage,
        lastActiveAt: now,
        updatedAt: now,
      });
    }

    const updated = await db.select().from(operatorAvailability)
      .where(eq(operatorAvailability.operatorId, data.operatorId))
      .limit(1);

    return updated.length > 0 ? updated[0] : null;
  } catch (error) {
    console.error("[Database] Failed to update operator availability:", error);
    return null;
  }
}

/**
 * O operador como as telas do chat o veem: o registro da tabela com o **status efetivo** no lugar
 * do declarado.
 *
 * Escrito campo a campo, e não derivado de `OperatorAvailability`: o `$inferSelect` do Drizzle é um
 * tipo adiado, e um `Omit<…, "status">` sobre ele chega vazio do outro lado — o consumidor recebia
 * um objeto "sem propriedade nenhuma" e o `status` como `any`. Explícito, a tela e o servidor sabem
 * exatamente o que trafega, e os quatro estados viram união literal (o TS cobra o caso novo se um
 * dia houver um quinto).
 */
export interface OperadorDoPainel {
  id: number;
  operatorId: number;
  operatorName: string;
  isAvailableForChat: boolean;
  /** **Efetivo** — o declarado já corrigido pela presença no portal. */
  status: StatusOperador;
  maxConcurrentChats: number;
  currentActiveChats: number;
  lastActiveAt: number | null;
  statusMessage: string | null;
  updatedAt: number;
}

/**
 * **A lista de operadores do chat** — a ÚNICA consulta que lê a tabela para listar; as duas funções
 * abaixo derivam desta. Duas listas com dois SQLs foi como o painel passou a discordar de si mesmo.
 *
 * Duas correções moram aqui (set/2026), as duas do mesmo tipo: a tabela `chat_operador_*` guarda o
 * que foi DECLARADO, e declarado não é o estado atual.
 *
 * 1. **Só usuário ATIVO** (`innerJoin` + `USUARIO_ATIVO`): quem saiu da empresa continuava listado
 *    como operador — a linha de disponibilidade dele nunca é apagada, e desabilitar é justamente o
 *    gesto do desligamento. Mesma régua de `getUsuariosAtivos`, e o **nome sai de `sys_usuarios`**,
 *    não do `operatorName` denormalizado (que congela quem trocou de nome).
 * 2. **Status corrigido pela presença** (`statusEfetivo`): quem se marcava disponível e fechava o
 *    portal seguia em verde, e a fila esperava por alguém que não estava lá. O `lastActiveAt` desta
 *    tabela não serve — ele só muda quando a pessoa MEXE no interruptor; a presença de verdade é o
 *    heartbeat do portal (`sys_status_online`), o mesmo que alimenta "usuários online".
 *
 * ⚠️ O estado declarado **não é reescrito** no banco: quem volta encontra o interruptor como
 * deixou, sem ter de se marcar disponível de novo depois de cada café.
 */
export async function getAllOperatorsAvailability(): Promise<OperadorDoPainel[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    const linhas = await db.select({
      operador: operatorAvailability,
      nome: users.name,
      online: userOnlineStatus.isOnline,
      ultimaAtividadeEm: userOnlineStatus.lastActivityAt,
    })
      .from(operatorAvailability)
      .innerJoin(users, eq(users.id, operatorAvailability.operatorId))
      .leftJoin(userOnlineStatus, eq(userOnlineStatus.userId, operatorAvailability.operatorId))
      .where(USUARIO_ATIVO);

    const agora = Date.now();
    const operadores: OperadorDoPainel[] = linhas.map(
      ({ operador, nome, online, ultimaAtividadeEm }) => ({
        id: operador.id,
        operatorId: operador.operatorId,
        operatorName: nome || operador.operatorName,
        isAvailableForChat: operador.isAvailableForChat,
        /* `isOnline` falso = a aba avisou que saiu; sem isso um `lastActivityAt` recente de quem
           acabou de fechar o portal ainda contaria como presente por 2 minutos. */
        status: statusEfetivo(operador.status, online ? ultimaAtividadeEm : null, agora),
        maxConcurrentChats: operador.maxConcurrentChats,
        currentActiveChats: operador.currentActiveChats,
        lastActiveAt: operador.lastActiveAt ?? null,
        statusMessage: operador.statusMessage ?? null,
        updatedAt: operador.updatedAt,
      }),
    );

    return operadores
      /* Ordenado por quem pode atender primeiro — e a ordem é a do estado EFETIVO, senão o ausente
         que se declarou disponível continuaria encabeçando a lista. */
      .sort(
        (a, b) =>
          PRIORIDADE_STATUS[a.status] - PRIORIDADE_STATUS[b.status] ||
          a.currentActiveChats - b.currentActiveChats ||
          a.operatorName.localeCompare(b.operatorName, "pt-BR"),
      );
  } catch (error) {
    console.error("[Database] Failed to get operators availability:", error);
    return [];
  }
}

/**
 * Quem pode aceitar um atendimento AGORA — as três condições juntas: disponível, no estado
 * `available` e com capacidade sobrando.
 *
 * Deriva da lista acima, e não de um SQL próprio, porque o `status` que interessa é o **efetivo**:
 * escrito em SQL, esta consulta teria de repetir a regra de presença e o join do usuário ativo, e
 * repetir regra é como uma das cópias deixa de receber a correção.
 */
export async function getAvailableOperators(): Promise<OperadorDoPainel[]> {
  const operadores = await getAllOperatorsAvailability();
  return operadores.filter(
    (op) =>
      op.isAvailableForChat &&
      op.status === "available" &&
      op.currentActiveChats < op.maxConcurrentChats,
  );
}

/**
 * Get operator stats summary
 *
 * ⚠️ `available` aqui é a contagem por **status** (efetivo) — os 4 baldes somam o total de
 * operadores ativos, que é o que o Painel de Atendimento mostra. **NÃO é "quantos podem atender
 * agora"**: não checa `isAvailableForChat` nem a capacidade. Para número voltado ao usuário use
 * `getAvailableOperators()`, que aplica as três condições — foi a divergência que fazia o Dashboard
 * anunciar "6 disponíveis" com ninguém apto a atender.
 */
export async function getOperatorStats(): Promise<{
  available: number;
  busy: number;
  away: number;
  offline: number;
  totalInQueue: number;
}> {
  const db = await getDb();
  if (!db) return { available: 0, busy: 0, away: 0, offline: 0, totalInQueue: 0 };

  try {
    /* Conta a MESMA lista que a tela desenha. Agrupar por status em SQL era mais barato e mentia
       duas vezes: contava operador desligado e chamava de disponível quem fechou o portal. */
    const operadores = await getAllOperatorsAvailability();

    const queueCount = await db.select({ count: somaSql(sql`COUNT(*)`) })
      .from(chatQueue)
      .where(eq(chatQueue.status, 'waiting'));

    return {
      ...contarPorStatus(operadores),
      totalInQueue: queueCount[0]?.count || 0,
    };
  } catch (error) {
    console.error("[Database] Failed to get operator stats:", error);
    return { available: 0, busy: 0, away: 0, offline: 0, totalInQueue: 0 };
  }
}

/**
 * Get operator's active chats
 */
export async function getOperatorActiveChats(operatorId: number): Promise<ChatQueue[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    const chats = await db.select().from(chatQueue)
      .where(
        and(
          eq(chatQueue.assignedOperatorId, operatorId),
          eq(chatQueue.status, 'in_progress')
        )
      )
      .orderBy(desc(chatQueue.acceptedAt));

    return chats;
  } catch (error) {
    console.error("[Database] Failed to get operator active chats:", error);
    return [];
  }
}

// ============ CHAT RATINGS ============

/**
 * Submit a rating for a chat session
 */
export async function submitChatRating(data: {
  conversationId: number;
  userId: number;
  userName: string;
  operatorId: number;
  operatorName: string;
  rating: number;
  comment?: string;
}): Promise<ChatRating | null> {
  const db = await getDb();
  if (!db) return null;
  
  try {
    const now = Date.now();
    await db.insert(chatRatings).values({
      conversationId: data.conversationId,
      userId: data.userId,
      userName: data.userName,
      operatorId: data.operatorId,
      operatorName: data.operatorName,
      rating: data.rating,
      comment: data.comment || null,
      createdAt: now,
    });
    
    const result = await db.select().from(chatRatings)
      .where(eq(chatRatings.conversationId, data.conversationId))
      .limit(1);
    
    return result.length > 0 ? result[0] : null;
  } catch (error) {
    console.error("[Database] Failed to submit chat rating:", error);
    return null;
  }
}

// ============ DASHBOARD METRICS ============

export interface TicketDashboardMetrics {
  /** Contagem por status */
  statusCounts: {
    status: string;
    count: number;
  }[];
  /** Contagem por categoria/assunto */
  categoryCounts: {
    category: string;
    count: number;
  }[];
  /** Contagem por prioridade */
  priorityCounts: {
    priority: string;
    count: number;
  }[];
  /** Métricas de tempo de resposta (em horas) */
  responseTime: {
    average: number;
    min: number;
    max: number;
    median: number;
  };
  /** Total de chamados */
  totalTickets: number;
  /** Chamados criados nos últimos 7 dias */
  recentTickets: number;
  /** Chamados criados nos últimos 30 dias */
  monthlyTickets: number;
  /** Evolução diária dos últimos 30 dias */
  dailyTrend: {
    date: string;
    opened: number;
    closed: number;
  }[];
  /** Tempo médio de resolução por categoria (em horas) */
  avgResolutionByCategory: {
    category: string;
    avgHours: number;
    count: number;
  }[];
  /** Top departamentos por volume de chamados */
  departmentCounts: {
    departmentId: number | null;
    departmentName: string;
    count: number;
  }[];
}

/**
 * Get comprehensive dashboard metrics for tickets
 */
export async function getTicketDashboardMetrics(): Promise<TicketDashboardMetrics> {
  const db = await getDb();
  if (!db) {
    return {
      statusCounts: [],
      categoryCounts: [],
      priorityCounts: [],
      responseTime: { average: 0, min: 0, max: 0, median: 0 },
      totalTickets: 0,
      recentTickets: 0,
      monthlyTickets: 0,
      dailyTrend: [],
      avgResolutionByCategory: [],
      departmentCounts: [],
    };
  }

  try {
    // Get all tickets
    const allTickets = await db.select().from(tickets);
    const allDepartments = await db.select().from(departments);
    
    const now = Date.now();
    const sevenDaysAgo = now - (7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = now - (30 * 24 * 60 * 60 * 1000);

    // Status counts
    const statusMap = new Map<string, number>();
    for (const t of allTickets) {
      statusMap.set(t.status, (statusMap.get(t.status) || 0) + 1);
    }
    const statusCounts = Array.from(statusMap.entries()).map(([status, count]) => ({ status, count }));

    // Category counts
    const categoryMap = new Map<string, number>();
    for (const t of allTickets) {
      categoryMap.set(t.category, (categoryMap.get(t.category) || 0) + 1);
    }
    const categoryCounts = Array.from(categoryMap.entries()).map(([category, count]) => ({ category, count }));

    // Priority counts
    const priorityMap = new Map<string, number>();
    for (const t of allTickets) {
      priorityMap.set(t.priority, (priorityMap.get(t.priority) || 0) + 1);
    }
    const priorityCounts = Array.from(priorityMap.entries()).map(([priority, count]) => ({ priority, count }));

    /* TEMPO ATÉ A 1ª RESPOSTA (horas): de `createdAt` até `firstResponseAt`, o marco estampado
       na 1ª saída de "Novos" (ver shared/suporteIndicadores.ts).
       ⚠️ Até set/2026 isto era `updatedAt - createdAt` dos chamados em "Em Análise"/"Pendente
       ERP" — nem eram os resolvidos, e `updatedAt` muda a cada edição: o cartão "Tempo Médio
       de Resposta" do painel exibia um número sem significado. Chamado antigo sem marco fica
       FORA da conta (o backfill do apply-schema cobre o histórico com log de atividades). */
    const responseTimes = allTickets
      .filter((t) => t.firstResponseAt != null)
      .map((t) => (t.firstResponseAt! - t.createdAt) / (1000 * 60 * 60))
      .filter((h) => h >= 0);

    const responseTime = {
      average: responseTimes.length > 0 
        ? Math.round((responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length) * 10) / 10 
        : 0,
      min: responseTimes.length > 0 
        ? Math.round(Math.min(...responseTimes) * 10) / 10 
        : 0,
      max: responseTimes.length > 0 
        ? Math.round(Math.max(...responseTimes) * 10) / 10 
        : 0,
      median: responseTimes.length > 0 
        ? (() => {
            const sorted = [...responseTimes].sort((a, b) => a - b);
            const mid = Math.floor(sorted.length / 2);
            return Math.round((sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
          })()
        : 0,
    };

    // Recent and monthly counts
    const recentTickets = allTickets.filter(t => t.createdAt >= sevenDaysAgo).length;
    const monthlyTickets = allTickets.filter(t => t.createdAt >= thirtyDaysAgo).length;

    // Daily trend for last 30 days
    const dailyTrend: { date: string; opened: number; closed: number }[] = [];
    for (let i = 29; i >= 0; i--) {
      /* Dia de SP: na VM (UTC) o setHours deslocava cada barra do gráfico em 3h. */
      const dia = somarDias(hojeSP(now), -i);
      const dayStartMs = inicioDoDia(dia);
      const dayEndMs = fimDoDia(dia);
      
      const opened = allTickets.filter(t => t.createdAt >= dayStartMs && t.createdAt <= dayEndMs).length;
      const closed = allTickets.filter(t => 
        (t.status === 'Em Análise' || t.status === 'Pendente ERP') &&
        t.updatedAt >= dayStartMs && t.updatedAt <= dayEndMs
      ).length;
      
      dailyTrend.push({
        date: dia,
        opened,
        closed,
      });
    }

    /* TEMPO DE RESOLUÇÃO por categoria (horas): `createdAt` → `resolvedAt`. Mesma correção do
       tempo de resposta acima — antes usava `updatedAt` de chamados que nem estavam resolvidos. */
    const categoryResolution = new Map<string, { total: number; count: number }>();
    for (const t of allTickets.filter((t) => t.resolvedAt != null)) {
      const hours = (t.resolvedAt! - t.createdAt) / (1000 * 60 * 60);
      if (hours < 0) continue;
      const existing = categoryResolution.get(t.category) || { total: 0, count: 0 };
      existing.total += hours;
      existing.count += 1;
      categoryResolution.set(t.category, existing);
    }
    const avgResolutionByCategory = Array.from(categoryResolution.entries()).map(([category, data]) => ({
      category,
      avgHours: Math.round((data.total / data.count) * 10) / 10,
      count: data.count,
    }));

    // Department counts
    const deptMap = new Map<number | null, number>();
    for (const t of allTickets) {
      deptMap.set(t.departmentId, (deptMap.get(t.departmentId) || 0) + 1);
    }
    const deptLookup = new Map(allDepartments.map(d => [d.id, d.name]));
    const departmentCounts = Array.from(deptMap.entries()).map(([departmentId, count]) => ({
      departmentId,
      departmentName: departmentId ? (deptLookup.get(departmentId) || 'Desconhecido') : 'Sem departamento',
      count,
    }));

    return {
      statusCounts,
      categoryCounts,
      priorityCounts,
      responseTime,
      totalTickets: allTickets.length,
      recentTickets,
      monthlyTickets,
      dailyTrend,
      avgResolutionByCategory,
      departmentCounts,
    };
  } catch (error) {
    console.error("[Database] Failed to get ticket dashboard metrics:", error);
    return {
      statusCounts: [],
      categoryCounts: [],
      priorityCounts: [],
      responseTime: { average: 0, min: 0, max: 0, median: 0 },
      totalTickets: 0,
      recentTickets: 0,
      monthlyTickets: 0,
      dailyTrend: [],
      avgResolutionByCategory: [],
      departmentCounts: [],
    };
  }
}

/**
 * Get ticket dashboard metrics filtered by group or user
 * Admins see all tickets, regular users see tickets from their group
 */
export async function getTicketDashboardMetricsByGroup(
  groupId?: number,
  userId?: number
): Promise<TicketDashboardMetrics> {
  const db = await getDb();
  if (!db) {
    return {
      statusCounts: [],
      categoryCounts: [],
      priorityCounts: [],
      responseTime: { average: 0, min: 0, max: 0, median: 0 },
      totalTickets: 0,
      recentTickets: 0,
      monthlyTickets: 0,
      dailyTrend: [],
      avgResolutionByCategory: [],
      departmentCounts: [],
    };
  }

  try {
    // Get all tickets
    let allTickets = await db.select().from(tickets);
    
    // Filter by group or user
    if (groupId) {
      // Get all users in this group
      const groupUsers = await db.select().from(users).where(eq(users.groupId, groupId));
      const userIds = groupUsers.map(u => u.id);
      // Filter tickets created by users in this group
      allTickets = allTickets.filter(t => userIds.includes(t.createdById));
    } else if (userId) {
      // Filter tickets created by this user
      allTickets = allTickets.filter(t => t.createdById === userId);
    }
    
    const allDepartments = await db.select().from(departments);
    
    const now = Date.now();
    const sevenDaysAgo = now - (7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = now - (30 * 24 * 60 * 60 * 1000);

    // Status counts
    const statusMap = new Map<string, number>();
    for (const t of allTickets) {
      statusMap.set(t.status, (statusMap.get(t.status) || 0) + 1);
    }
    const statusCounts = Array.from(statusMap.entries()).map(([status, count]) => ({ status, count }));

    // Category counts
    const categoryMap = new Map<string, number>();
    for (const t of allTickets) {
      categoryMap.set(t.category, (categoryMap.get(t.category) || 0) + 1);
    }
    const categoryCounts = Array.from(categoryMap.entries()).map(([category, count]) => ({ category, count }));

    // Priority counts
    const priorityMap = new Map<string, number>();
    for (const t of allTickets) {
      priorityMap.set(t.priority, (priorityMap.get(t.priority) || 0) + 1);
    }
    const priorityCounts = Array.from(priorityMap.entries()).map(([priority, count]) => ({ priority, count }));

    /* TEMPO ATÉ A 1ª RESPOSTA (horas): de `createdAt` até `firstResponseAt`, o marco estampado
       na 1ª saída de "Novos" (ver shared/suporteIndicadores.ts).
       ⚠️ Até set/2026 isto era `updatedAt - createdAt` dos chamados em "Em Análise"/"Pendente
       ERP" — nem eram os resolvidos, e `updatedAt` muda a cada edição: o cartão "Tempo Médio
       de Resposta" do painel exibia um número sem significado. Chamado antigo sem marco fica
       FORA da conta (o backfill do apply-schema cobre o histórico com log de atividades). */
    const responseTimes = allTickets
      .filter((t) => t.firstResponseAt != null)
      .map((t) => (t.firstResponseAt! - t.createdAt) / (1000 * 60 * 60))
      .filter((h) => h >= 0);

    const responseTime = {
      average: responseTimes.length > 0 
        ? Math.round((responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length) * 10) / 10 
        : 0,
      min: responseTimes.length > 0 
        ? Math.round(Math.min(...responseTimes) * 10) / 10 
        : 0,
      max: responseTimes.length > 0 
        ? Math.round(Math.max(...responseTimes) * 10) / 10 
        : 0,
      median: responseTimes.length > 0 
        ? (() => {
            const sorted = [...responseTimes].sort((a, b) => a - b);
            const mid = Math.floor(sorted.length / 2);
            return Math.round((sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
          })()
        : 0,
    };

    // Recent and monthly counts
    const recentTickets = allTickets.filter(t => t.createdAt >= sevenDaysAgo).length;
    const monthlyTickets = allTickets.filter(t => t.createdAt >= thirtyDaysAgo).length;

    // Daily trend for last 30 days
    const dailyTrend: { date: string; opened: number; closed: number }[] = [];
    for (let i = 29; i >= 0; i--) {
      /* Dia de SP: na VM (UTC) o setHours deslocava cada barra do gráfico em 3h. */
      const dia = somarDias(hojeSP(now), -i);
      const dayStartMs = inicioDoDia(dia);
      const dayEndMs = fimDoDia(dia);
      
      const opened = allTickets.filter(t => t.createdAt >= dayStartMs && t.createdAt <= dayEndMs).length;
      const closed = allTickets.filter(t => 
        (t.status === 'Em Análise' || t.status === 'Pendente ERP') &&
        t.updatedAt >= dayStartMs && t.updatedAt <= dayEndMs
      ).length;
      
      dailyTrend.push({
        date: dia,
        opened,
        closed,
      });
    }

    /* TEMPO DE RESOLUÇÃO por categoria (horas): `createdAt` → `resolvedAt`. Mesma correção do
       tempo de resposta acima — antes usava `updatedAt` de chamados que nem estavam resolvidos. */
    const categoryResolution = new Map<string, { total: number; count: number }>();
    for (const t of allTickets.filter((t) => t.resolvedAt != null)) {
      const hours = (t.resolvedAt! - t.createdAt) / (1000 * 60 * 60);
      if (hours < 0) continue;
      const existing = categoryResolution.get(t.category) || { total: 0, count: 0 };
      existing.total += hours;
      existing.count += 1;
      categoryResolution.set(t.category, existing);
    }
    const avgResolutionByCategory = Array.from(categoryResolution.entries()).map(([category, data]) => ({
      category,
      avgHours: Math.round((data.total / data.count) * 10) / 10,
      count: data.count,
    }));

    // Department counts
    const deptMap = new Map<number | null, number>();
    for (const t of allTickets) {
      deptMap.set(t.departmentId, (deptMap.get(t.departmentId) || 0) + 1);
    }
    const deptLookup = new Map(allDepartments.map(d => [d.id, d.name]));
    const departmentCounts = Array.from(deptMap.entries()).map(([departmentId, count]) => ({
      departmentId,
      departmentName: departmentId ? (deptLookup.get(departmentId) || 'Desconhecido') : 'Sem departamento',
      count,
    }));

    return {
      statusCounts,
      categoryCounts,
      priorityCounts,
      responseTime,
      totalTickets: allTickets.length,
      recentTickets,
      monthlyTickets,
      dailyTrend,
      avgResolutionByCategory,
      departmentCounts,
    };
  } catch (error) {
    console.error("[Database] Failed to get ticket dashboard metrics by group:", error);
    return {
      statusCounts: [],
      categoryCounts: [],
      priorityCounts: [],
      responseTime: { average: 0, min: 0, max: 0, median: 0 },
      totalTickets: 0,
      recentTickets: 0,
      monthlyTickets: 0,
      dailyTrend: [],
      avgResolutionByCategory: [],
      departmentCounts: [],
    };
  }
}

// ============ PROJECT ACTIVITY HISTORY ============

export async function logProjectActivity(data: {
  projectId: number;
  entityType: "project" | "phase" | "daily_task" | "comment";
  entityId: number;
  actionType: "created" | "updated" | "deleted" | "status_changed" | "progress_changed" | "priority_changed" | "assigned" | "completed" | "comment_added";
  description: string;
  oldValues?: any;
  newValues?: any;
  fieldChanged?: string;
  userId: number;
  userName: string;
}): Promise<ProjectActivityHistory | null> {
  const db = await getDb();
  if (!db) return null;

  try {
    const result = await db.insert(projectActivityHistory).values({
      projectId: data.projectId,
      entityType: data.entityType,
      entityId: data.entityId,
      actionType: data.actionType,
      description: data.description,
      oldValues: data.oldValues ? JSON.stringify(data.oldValues) : null,
      newValues: data.newValues ? JSON.stringify(data.newValues) : null,
      fieldChanged: data.fieldChanged || null,
      userId: data.userId,
      userName: data.userName,
      createdAt: Date.now(),
    });

    const insertId = result[0].insertId;
    const created = await db.select().from(projectActivityHistory).where(eq(projectActivityHistory.id, insertId)).limit(1);
    return created.length > 0 ? created[0] : null;
  } catch (error) {
    console.error("[Database] Failed to log project activity:", error);
    return null;
  }
}

export async function getProjectActivityHistory(projectId: number, limit: number = 50): Promise<ProjectActivityHistory[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    return await db.select().from(projectActivityHistory)
      .where(eq(projectActivityHistory.projectId, projectId))
      .orderBy(desc(projectActivityHistory.createdAt))
      .limit(limit);
  } catch (error) {
    console.error("[Database] Failed to get project activity history:", error);
    return [];
  }
}

export async function getRecentProjectActivities(limit: number = 20): Promise<ProjectActivityHistory[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    return await db.select().from(projectActivityHistory)
      .orderBy(desc(projectActivityHistory.createdAt))
      .limit(limit);
  } catch (error) {
    console.error("[Database] Failed to get recent project activities:", error);
    return [];
  }
}

// ============ TICKET EVALUATIONS ============

export async function createTicketEvaluation(data: InsertTicketEvaluation): Promise<void> {
  const db = await getDb();
  if (!db) return;
  try {
    await db.insert(ticketEvaluations).values(data);
  } catch (error) {
    console.error("[Database] Failed to create ticket evaluation:", error);
    throw error;
  }
}

export async function getTicketEvaluationByTicketId(ticketId: number): Promise<TicketEvaluation | null> {
  const db = await getDb();
  if (!db) return null;
  try {
    const result = await db.select().from(ticketEvaluations).where(eq(ticketEvaluations.ticketId, ticketId)).limit(1);
    return result.length > 0 ? result[0] : null;
  } catch (error) {
    console.error("[Database] Failed to get ticket evaluation:", error);
    return null;
  }
}

/**
 * Leva a categoria corrigida do chamado à CÓPIA que a avaliação guarda (`ticketCategory`) — é ela
 * que o filtro de categoria da aba Avaliações lê. Ver `tickets.update`.
 */
export async function atualizarCategoriaDasAvaliacoes(
  ticketId: number,
  categoria: string,
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db
    .update(ticketEvaluations)
    .set({ ticketCategory: categoria })
    .where(eq(ticketEvaluations.ticketId, ticketId));
}

type PublicTicketEvaluation = Omit<TicketEvaluation, 'evaluatorUserId'>;

export async function listTicketEvaluations(filters: {
  intervalo?: IntervaloData;
  sectorId?: number;
  rating?: number;
  category?: string;
  assignedToId?: number;
}): Promise<PublicTicketEvaluation[]> {
  const db = await getDb();
  if (!db) return [];
  try {
    const conditions: any[] = [];
    /*
      ⚠️ Esta janela era SÓ o limite inferior (`>= cutoff`), calculado aqui numa terceira cópia da
      conta de período. Passava despercebido enquanto o fim era sempre "agora" — mas com intervalo
      fechado ("01/08 a 31/08") o Histórico listaria avaliações POSTERIORES ao fim escolhido,
      enquanto os cartões acima, que já limitavam os dois lados, mostrariam outro número. Agora as
      três consultas da aba passam pelo mesmo `naJanela`.
    */
    conditions.push(naJanela(ticketEvaluations.evaluatedAt, janelaDoIntervalo(filters.intervalo, Date.now())));
    if (filters.sectorId) {
      conditions.push(eq(ticketEvaluations.evaluatorSectorId, filters.sectorId));
    }
    if (filters.rating) {
      conditions.push(eq(ticketEvaluations.rating, filters.rating));
    }
    if (filters.category) {
      conditions.push(eq(ticketEvaluations.ticketCategory, filters.category));
    }
    if (filters.assignedToId) {
      conditions.push(eq(ticketEvaluations.assignedToId, filters.assignedToId));
    }
    const query = db.select({
      id: ticketEvaluations.id,
      ticketId: ticketEvaluations.ticketId,
      ticketDisplayId: ticketEvaluations.ticketDisplayId,
      ticketTitle: ticketEvaluations.ticketTitle,
      ticketCategory: ticketEvaluations.ticketCategory,
      assignedToId: ticketEvaluations.assignedToId,
      assignedToName: ticketEvaluations.assignedToName,
      rating: ticketEvaluations.rating,
      observation: ticketEvaluations.observation,
      evaluatorSectorId: ticketEvaluations.evaluatorSectorId,
      evaluatorSectorName: ticketEvaluations.evaluatorSectorName,
      // evaluatorUserId NOT included in response - sigilo
      evaluatedAt: ticketEvaluations.evaluatedAt,
      resolutionTimeMinutes: ticketEvaluations.resolutionTimeMinutes,
      createdAt: ticketEvaluations.createdAt,
    }).from(ticketEvaluations);
    if (conditions.length > 0) {
      return await query.where(and(...conditions)).orderBy(desc(ticketEvaluations.evaluatedAt));
    }
    return await query.orderBy(desc(ticketEvaluations.evaluatedAt));
  } catch (error) {
    console.error("[Database] Failed to list ticket evaluations:", error);
    return [];
  }
}

/**
 * Indicadores da aba Avaliações, **dentro da janela do período**.
 *
 * ⚠️ Até set/2026 esta função não recebia período nenhum: os 4 cartões somavam o histórico
 * inteiro enquanto as abas "Por Semana" e "Histórico" respeitavam o seletor — dois números
 * contando populações diferentes na mesma tela, com o rótulo dizendo "no período selecionado".
 *
 * Também agregava em JS depois de um `select().from(...)` sem `WHERE`, ou seja, carregava a
 * tabela toda de avaliações a cada abertura da aba. Agora é `GROUP BY` no banco.
 */
export async function getTicketEvaluationStats(intervalo?: IntervaloData): Promise<{
  total: number;
  averageRating: number;
  bySector: { sectorName: string; count: number; averageRating: number }[];
  byRating: { rating: number; count: number }[];
}> {
  const db = await getDb();
  const vazio = { total: 0, averageRating: 0, bySector: [], byRating: [] };
  if (!db) return vazio;
  try {
    /* "Todo o histórico" não tem limite inferior — é o que o `de: null` diz ao `naJanela`. */
    const janela = naJanela(ticketEvaluations.evaluatedAt, janelaDoIntervalo(intervalo, Date.now()));
    const semSetor = 'Sem setor';
    const rotuloSetor = sql`COALESCE(${ticketEvaluations.evaluatorSectorName}, ${semSetor})`;

    const [geral, porSetor, porNota] = await Promise.all([
      db
        .select({
          total: somaSql(sql`COUNT(*)`),
          media: numeroSql(sql`AVG(${ticketEvaluations.rating})`),
        })
        .from(ticketEvaluations)
        .where(janela),
      db
        .select({
          sectorName: textoSql(rotuloSetor),
          count: somaSql(sql`COUNT(*)`),
          averageRating: numeroSql(sql`AVG(${ticketEvaluations.rating})`),
        })
        .from(ticketEvaluations)
        .where(janela)
        .groupBy(rotuloSetor),
      db
        .select({ rating: ticketEvaluations.rating, count: somaSql(sql`COUNT(*)`) })
        .from(ticketEvaluations)
        .where(janela)
        .groupBy(ticketEvaluations.rating),
    ]);

    const arredondar1 = (v: number | null) => (v == null ? 0 : Math.round(v * 10) / 10);
    const contagemPorNota = new Map(porNota.map((r) => [r.rating, r.count]));

    return {
      total: geral[0]?.total ?? 0,
      averageRating: arredondar1(geral[0]?.media ?? null),
      bySector: porSetor.map((s) => ({
        sectorName: s.sectorName,
        count: s.count,
        averageRating: arredondar1(s.averageRating),
      })),
      /* Sempre as 5 notas, inclusive as zeradas: a distribuição precisa das barras vazias. */
      byRating: [1, 2, 3, 4, 5].map((r) => ({ rating: r, count: contagemPorNota.get(r) ?? 0 })),
    };
  } catch (error) {
    console.error("[Database] Failed to get ticket evaluation stats:", error);
    return vazio;
  }
}

export async function getTicketsPendingEvaluationForUser(userId: number) {
  const db = await getDb();
  if (!db) return [];

  try {
    const result = await db
      .select({
        id: tickets.id,
        ticketId: tickets.ticketId,
        title: tickets.title,
        description: tickets.description,
        category: tickets.category,
        priority: tickets.priority,
        status: tickets.status,
        createdAt: tickets.createdAt,
        updatedAt: tickets.updatedAt,
        assignedToName: tickets.assignedToName,
      })
      .from(tickets)
      .where(
        and(
          eq(tickets.createdById, userId),
          eq(tickets.status, 'Resolvido / Aguardando Validação'),
          /* Auto-atendimento (criador = responsável) não é avaliado — e antes ficava cutucando
             no aviso de pendências sem ter como resolver. Ver shared/suporteFluxo.ts. */
          or(isNull(tickets.assignedToId), ne(tickets.assignedToId, tickets.createdById)),
        )
      )
      .orderBy(desc(tickets.updatedAt));
    
    return result;
  } catch (error) {
    console.error("[Database] Failed to get pending evaluations:", error);
    return [];
  }
}

export type EvaluationWeekSectorRow = {
  /** Chave ISO da semana, `YYYYWW` (ex.: "202633"). SEMPRE string — ver aviso abaixo. */
  yearWeek: string;
  /** Segunda-feira da semana, `YYYY-MM-DD`. */
  weekStart: string;
  sector: string | null;
  averageRating: number;
  totalEvaluations: number;
};

export async function getEvaluationsByWeekAndSector(
  startDate?: Date,
  endDate?: Date,
): Promise<EvaluationWeekSectorRow[]> {
  const db = await getDb();
  if (!db) return [];

  try {
    /* `evaluatedAt` (não `createdAt`) é o campo de período do resto do painel — os dois nascem
       iguais no insert, mas a semântica que vale é a da avaliação. */
    const conditions = [];
    if (startDate) conditions.push(gte(ticketEvaluations.evaluatedAt, startDate.getTime()));
    if (endDate) conditions.push(lte(ticketEvaluations.evaluatedAt, endDate.getTime()));

    // Use MySQL/TiDB-compatible YEARWEEK function (mode 1 = ISO week, Monday start)
    // SUBDATE(date, days) is fully compatible with TiDB and avoids INTERVAL expr DAY syntax issues
    const instante = sql`FROM_UNIXTIME(${ticketEvaluations.evaluatedAt}/1000)`;
    const chaveSemana = sql`YEARWEEK(${instante}, 1)`;
    const inicioSemana = sql`DATE_FORMAT(SUBDATE(${instante}, WEEKDAY(${instante})), '%Y-%m-%d')`;

    /* ⚠️ Os conversores de `db/sqlAgregados` NÃO são decoração: o driver devolve `YEARWEEK` como
       NÚMERO (202633) e `ROUND(AVG(…))` como STRING ("4.00"). Declarar `sql<string>` não converte
       nada — era o bug desta aba, que estourava em `yearWeek.localeCompare` ao ordenar as semanas. */
    return await db
      .select({
        yearWeek: textoSql(chaveSemana),
        weekStart: textoSql(inicioSemana),
        sector: ticketEvaluations.evaluatorSectorName,
        averageRating: somaSql(sql`ROUND(AVG(${ticketEvaluations.rating}), 2)`),
        totalEvaluations: somaSql(sql`COUNT(${ticketEvaluations.id})`),
      })
      .from(ticketEvaluations)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .groupBy(chaveSemana, inicioSemana, ticketEvaluations.evaluatorSectorName)
      .orderBy(sql`${chaveSemana} DESC`, ticketEvaluations.evaluatorSectorName);
  } catch (error) {
    console.error("[Database] Failed to get evaluations by week and sector:", error);
    return [];
  }
}

// ============ DEV ACTIVITY LOG ============

/**
 * Log a development activity
 */
export async function logDevActivity(data: {
  action: string;
  userId: number;
  userName: string;
  entityType: string;
  entityId: number;
  entityName: string;
  projectId?: number | null;
  projectName?: string | null;
  details?: string | null;
  oldValue?: string | null;
  newValue?: string | null;
}) {
  const db = await getDb();
  if (!db) return;
  try {
    const now = Date.now();
    await db.insert(schema.devActivityLog).values({
      action: data.action as any,
      userId: data.userId,
      userName: data.userName,
      entityType: data.entityType as any,
      entityId: data.entityId,
      entityName: data.entityName,
      projectId: data.projectId ?? null,
      projectName: data.projectName ?? null,
      details: data.details ?? null,
      oldValue: data.oldValue ?? null,
      newValue: data.newValue ?? null,
      createdAt: now,
    });
  } catch (error) {
    console.error("[Database] Failed to log dev activity:", error);
  }
}

/**
 * Get recent dev activities (feed)
 */
export async function getRecentDevActivities(limit: number = 50) {
  const db = await getDb();
  if (!db) return [];
  try {
    const result = await db
      .select()
      .from(schema.devActivityLog)
      .orderBy(sql`${schema.devActivityLog.createdAt} DESC`)
      .limit(limit);
    return result;
  } catch (error) {
    console.error("[Database] Failed to get dev activities:", error);
    return [];
  }
}

/**
 * Get dev activities for a specific project
 */
export async function getDevActivitiesByProject(projectId: number, limit: number = 30) {
  const db = await getDb();
  if (!db) return [];
  try {
    const result = await db
      .select()
      .from(schema.devActivityLog)
      .where(eq(schema.devActivityLog.projectId, projectId))
      .orderBy(sql`${schema.devActivityLog.createdAt} DESC`)
      .limit(limit);
    return result;
  } catch (error) {
    console.error("[Database] Failed to get project dev activities:", error);
    return [];
  }
}

/**
 * Get users currently active in the development module
 */
export async function getDevModulePresence() {
  const db = await getDb();
  if (!db) return [];
  try {
    const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
    const result = await db
      .select()
      .from(schema.userOnlineStatus)
      .where(
        and(
          eq(schema.userOnlineStatus.isOnline, true),
          gte(schema.userOnlineStatus.lastActivityAt, fiveMinutesAgo),
          like(schema.userOnlineStatus.currentPage, '%desenvolvimento%')
        )
      );
    return result;
  } catch (error) {
    console.error("[Database] Failed to get dev module presence:", error);
    return [];
  }
}

// ============ PROJECT ATTACHMENTS ============

export async function createProjectAttachment(data: {
  projectId: number;
  fileName: string;
  fileUrl: string;
  fileKey: string;
  mimeType: string | null;
  fileSize: number | null;
  category: "imagem" | "planilha" | "documento" | "outro";
  description?: string | null;
  uploadedById: number;
  uploadedByName: string;
  createdAt: number;
}): Promise<ProjectAttachment | null> {
  const db = await getDb();
  if (!db) return null;
  try {
    const result = await db.insert(projectAttachments).values({
      projectId: data.projectId,
      fileName: data.fileName,
      fileUrl: data.fileUrl,
      fileKey: data.fileKey,
      mimeType: data.mimeType,
      fileSize: data.fileSize,
      category: data.category,
      description: data.description || null,
      uploadedById: data.uploadedById,
      uploadedByName: data.uploadedByName,
      createdAt: data.createdAt,
    });
    const insertId = (result as any)[0]?.insertId;
    if (insertId) {
      const rows = await db.select().from(projectAttachments).where(eq(projectAttachments.id, insertId));
      return rows[0] || null;
    }
    return null;
  } catch (error) {
    console.error("[Database] Failed to create project attachment:", error);
    return null;
  }
}

export async function getProjectAttachments(projectId: number): Promise<ProjectAttachment[]> {
  const db = await getDb();
  if (!db) return [];
  try {
    return await db
      .select()
      .from(projectAttachments)
      .where(eq(projectAttachments.projectId, projectId))
      .orderBy(desc(projectAttachments.createdAt));
  } catch (error) {
    console.error("[Database] Failed to get project attachments:", error);
    return [];
  }
}

export async function getProjectAttachmentById(id: number): Promise<ProjectAttachment | null> {
  const db = await getDb();
  if (!db) return null;
  try {
    const rows = await db.select().from(projectAttachments).where(eq(projectAttachments.id, id));
    return rows[0] || null;
  } catch (error) {
    console.error("[Database] Failed to get project attachment:", error);
    return null;
  }
}

export async function deleteProjectAttachment(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  try {
    const result = await db.delete(projectAttachments).where(eq(projectAttachments.id, id));
    return (result as any)[0]?.affectedRows > 0;
  } catch (error) {
    console.error("[Database] Failed to delete project attachment:", error);
    return false;
  }
}
