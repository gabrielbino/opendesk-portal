export const ENV = {
  appId: process.env.VITE_APP_ID ?? "",
  cookieSecret: process.env.JWT_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  oAuthServerUrl: process.env.OAUTH_SERVER_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",
  /** Instância pública de demonstração: mostra as contas demo no login e as protege (shared/demo.ts). */
  demoMode: process.env.DEMO_MODE === "true",
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",
  connectorSharedToken: process.env.CONNECTOR_SHARED_TOKEN ?? "",
  /** Token compartilhado com o bot "Envio de Parcial" (roda no servidor local). */
  parcialBotToken: process.env.PARCIAL_BOT_TOKEN ?? "",
  /** Token compartilhado com os agentes do "Monitor de Integrações" (coletor + WA gateway na VM). */
  monitorAgenteToken: process.env.MONITOR_AGENTE_TOKEN ?? "",
  /**
   * Token para autorizar os jobs agendados (`/api/scheduled/*`) via header
   * `Authorization: Bearer <token>` quando o portal roda FORA do Manus (crontab/systemd timers).
   * No Manus, a autorização segue pelo `isCron` do SDK; ver server/_core/cronAuth.ts.
   */
  cronSharedToken: process.env.CRON_SHARED_TOKEN ?? "",
  /**
   * Storage de arquivos (anexos/uploads/backup). Desacopla do Forge do Manus.
   * - "forge" (padrão se houver credencial Forge): storage do Manus (compat).
   * - "s3":    S3 ou compatível (MinIO) — ver campos s3*.
   * - "local": disco local da VM (servido em /local-storage/*).
   * Sem STORAGE_DRIVER: usa "forge" se houver credencial, senão "local".
   */
  storageDriver: (process.env.STORAGE_DRIVER ?? "").trim().toLowerCase(),
  /** Base pública do portal (ex.: https://portal.dominio) para montar URLs absolutas do storage local. */
  publicBaseUrl: (process.env.PUBLIC_BASE_URL ?? "").replace(/\/+$/, ""),
  /**
   * Base pública do PORTAL DO CLIENTE (ex.: https://cliente.opendesk.example). Preenchida, liga a
   * separação por hostname (`server/portalClienteHost.ts`) e é dela que sai o link de nova senha do
   * cliente. Vazia: o portal do cliente responde em `/cliente` de qualquer host.
   */
  publicClienteBaseUrl: (process.env.PUBLIC_CLIENTE_BASE_URL ?? "").replace(/\/+$/, ""),
  /** Storage local: diretório-raiz dos arquivos. */
  localStorageDir: process.env.LOCAL_STORAGE_DIR ?? "./data/uploads",
  /** Storage S3/MinIO. */
  s3Bucket: process.env.S3_BUCKET ?? "",
  s3Region: process.env.S3_REGION ?? "us-east-1",
  s3Endpoint: process.env.S3_ENDPOINT ?? "", // vazio = AWS; preencher p/ MinIO
  s3AccessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
  s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
  s3ForcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? "").toLowerCase() === "true", // MinIO = true
  /** URL pública do bucket (opcional). Se vazio, `storageGet` devolve URL pré-assinada. */
  s3PublicUrl: (process.env.S3_PUBLIC_URL ?? "").replace(/\/+$/, ""),
  /**
   * SMTP de saída — hoje o **serviço de e-mail transacional** (`smtp.example.com`), o mesmo serviço que
   * o ERP já usa. Sem `smtpHost` o envio fica desligado, e quem depende dele recusa a operação em
   * vez de seguir em silêncio — ver `server/email.ts`.
   *
   * ⚠️ Neste serviço `smtpUser` é o **nome da conta**, não um endereço; e `smtpFrom` é qualquer
   * endereço de um **domínio autorizado** no painel. A regra "remetente = caixa autenticada" vale
   * para SMTP de caixa postal (`email-ssl.com.br`), que é outro produto.
   */
  smtpHost: process.env.SMTP_HOST ?? "",
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpUser: process.env.SMTP_USER ?? "",
  smtpPass: process.env.SMTP_PASS ?? "",
  smtpFrom: process.env.SMTP_FROM ?? process.env.SMTP_USER ?? "",
  /**
   * Nome exibido como remetente na caixa de entrada.
   * ⚠️ Deve casar com o "Título do cabeçalho" em Administração → Modelos de E-mail: remetente e
   * corpo anunciando nomes diferentes é o que um e-mail fraudulento faz.
   */
  smtpFromNome: process.env.SMTP_FROM_NOME ?? "Portal OPENDESK",
  /**
   * Backup REMOTO (Cloudflare R2, compatível com S3) — cópia criptografada do `mysqldump` diário da
   * VM. Ver docs/backup-remoto.md. Sem endpoint/bucket/credenciais/chave o job se recusa (e avisa):
   * nunca envia sem criptografar.
   */
  backupRemotoEndpoint: process.env.BACKUP_REMOTO_ENDPOINT ?? "", // https://<conta>.r2.cloudflarestorage.com
  backupRemotoBucket: process.env.BACKUP_REMOTO_BUCKET ?? "",
  backupRemotoAccessKeyId: process.env.BACKUP_REMOTO_ACCESS_KEY_ID ?? "",
  backupRemotoSecretAccessKey: process.env.BACKUP_REMOTO_SECRET_ACCESS_KEY ?? "",
  /** Chave AES-256 em base64 (32 bytes). ⚠️ Guardar TAMBÉM fora da VM — sem ela a cópia não abre. */
  backupRemotoChave: process.env.BACKUP_REMOTO_CHAVE ?? "",
  /** Limite do plano gratuito, em GB — os avisos de 70% e 90% saem daqui. */
  backupRemotoLimiteGb: Number(process.env.BACKUP_REMOTO_LIMITE_GB ?? 10),
  /** Onde o cron da VM grava os dumps (`opendesk-AAAA-MM-DD.sql.gz`). */
  backupLocalDir: process.env.BACKUP_LOCAL_DIR ?? "/var/backups/opendesk",
};
