import { AlertTriangle, CloudUpload, Database, HardDrive, Loader2, RefreshCw, ShieldCheck, TerminalSquare } from "lucide-react";
import { toast } from "sonner";

import KpiGrid from "@/components/KpiGrid";
import SubmodulePage from "@/components/templates/SubmodulePage";
import KpiCard from "@/components/templates/KpiCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { BYTES_POR_GB, FAIXAS_DE_AVISO, HORAS_ATE_ATRASO, RETENCAO } from "@shared/backupRemoto";
import { formatarDataBr, formatarDataHoraBr } from "@shared/datas";

const tamanho = (bytes: number) =>
  bytes >= BYTES_POR_GB
    ? `${(bytes / BYTES_POR_GB).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} GB`
    : `${(bytes / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;

/**
 * Administração → Backups: o STATUS do backup do banco (set/2026). Ver docs/backup-remoto.md.
 *
 * O backup é o `mysqldump` diário da VM; a redundância é a cópia CRIPTOGRAFADA dele no Cloudflare R2.
 * Esta tela mostra os dois e o uso do plano gratuito — e não restaura nada: restaurar é por script,
 * de propósito (a tela antiga repunha só parte das tabelas e deixava o banco incoerente).
 */
export default function BackupManagement() {
  const status = trpc.backups.status.useQuery(undefined, { refetchOnWindowFocus: false });
  const enviar = trpc.backups.enviarAgora.useMutation({
    onSuccess: (r) => {
      toast.success(r.enviado ? `Cópia ${r.enviado} enviada e conferida.` : "A cópia de hoje já estava no R2.");
      status.refetch();
    },
    onError: (e) => {
      toast.error(e.message);
      status.refetch();
    },
  });

  const s = status.data;
  const pct = s ? (s.usoBytes / (s.limiteGb * BYTES_POR_GB)) * 100 : 0;
  const tomDoUso = pct >= FAIXAS_DE_AVISO[1] ? "danger" : pct >= FAIXAS_DE_AVISO[0] ? "warning" : "default";
  const ultimoLocal = s?.dumpsLocais[0];

  return (
    <SubmodulePage
      title="Backups"
      subtitle="mysqldump diário da VM + cópia criptografada no Cloudflare R2"
      icon={<HardDrive size={20} />}
      iconGradient="from-amber-500 to-amber-600"
      backPath="/admin"
      backLabel="Administração"
      headerActions={
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => status.refetch()} disabled={status.isFetching} title="Atualizar">
            <RefreshCw className={cn("h-4 w-4", status.isFetching && "animate-spin")} />
          </Button>
          <Button
            size="sm"
            onClick={() => enviar.mutate()}
            disabled={!s?.configurado || enviar.isPending}
            title={s?.configurado ? "Enviar a cópia de hoje agora" : "Configure o backup remoto primeiro"}
            className="gap-1.5"
          >
            {enviar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudUpload className="h-4 w-4" />}
            <span className="hidden sm:inline">Enviar agora</span>
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {status.error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            Não foi possível ler o status: {status.error.message}
          </div>
        )}

        {s && !s.configurado && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" /> Backup remoto não configurado
            </p>
            <p className="mt-1 text-xs">
              O banco continua com o backup local da VM, mas sem cópia fora dela. Defina no <code>.env</code> as variáveis{" "}
              <code>BACKUP_REMOTO_ENDPOINT</code>, <code>_BUCKET</code>, <code>_ACCESS_KEY_ID</code>,{" "}
              <code>_SECRET_ACCESS_KEY</code> e <code>_CHAVE</code> — passo a passo em <code>docs/backup-remoto.md</code>.
            </p>
          </div>
        )}

        {s?.estado?.ultimoErro && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            <p className="font-semibold">Última execução falhou</p>
            <p className="mt-1 break-words text-xs">
              {formatarDataHoraBr(s.estado.ultimaExecucaoEm)} — {s.estado.ultimoErro}
            </p>
          </div>
        )}

        <KpiGrid cols={4}>
          <KpiCard
            title="Última cópia remota"
            value={s?.estado?.ultimoSucessoEm ? formatarDataHoraBr(s.estado.ultimoSucessoEm) : "—"}
            loading={status.isLoading}
            icon={<ShieldCheck className="h-4 w-4" />}
            iconColor="text-emerald-500"
            tone={s?.configurado ? (s.atrasado ? "danger" : "success") : "default"}
            pulse={Boolean(s?.atrasado)}
            valueClassName="truncate text-lg tabular-nums"
            sublabel={
              s?.atrasado
                ? `atrasada — mais de ${HORAS_ATE_ATRASO}h sem cópia nova`
                : s?.estado?.ultimaCopiaBytes
                  ? `${tamanho(s.estado.ultimaCopiaBytes)} · criptografada`
                  : "criptografada (AES-256)"
            }
          />
          <KpiCard
            title="Cópias no R2"
            value={s ? s.copias.length : "—"}
            loading={status.isLoading}
            icon={<Database className="h-4 w-4" />}
            iconColor="text-sky-500"
            valueClassName="tabular-nums"
            sublabel={`${RETENCAO.diarias} diárias + 1 por mês (${RETENCAO.mensais} meses)`}
          />
          <KpiCard
            title="Uso do plano gratuito"
            value={s ? `${pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—"}
            loading={status.isLoading}
            icon={<CloudUpload className="h-4 w-4" />}
            iconColor="text-amber-500"
            tone={tomDoUso}
            valueClassName="tabular-nums"
            sublabel={s ? `${tamanho(s.usoBytes)} de ${s.limiteGb} GB · aviso em ${FAIXAS_DE_AVISO.join("% e ")}%` : undefined}
          />
          <KpiCard
            title="Último dump local"
            value={ultimoLocal ? formatarDataBr(ultimoLocal.dia) : "—"}
            loading={status.isLoading}
            icon={<HardDrive className="h-4 w-4" />}
            iconColor="text-slate-500"
            tone={s && !ultimoLocal ? "danger" : "default"}
            valueClassName="tabular-nums"
            sublabel={ultimoLocal ? `${tamanho(ultimoLocal.bytes)} · mysqldump da VM (14 dias)` : "nenhum dump encontrado na VM"}
          />
        </KpiGrid>

        {s && (
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted" title={`${tamanho(s.usoBytes)} de ${s.limiteGb} GB`}>
            <div
              className={cn(
                "h-full rounded-full transition-all",
                tomDoUso === "danger" ? "bg-rose-500" : tomDoUso === "warning" ? "bg-amber-500" : "bg-emerald-500",
              )}
              style={{ width: `${Math.min(100, pct)}%` }}
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ListaDeCopias
            titulo="Cópias no Cloudflare R2"
            descricao={s?.bucket ? `bucket ${s.bucket}` : "criptografadas — abrem só com a chave"}
            itens={s?.copias.map((c) => ({ dia: c.dia, bytes: c.bytes })) ?? []}
            carregando={status.isLoading}
            vazio={s?.configurado ? (s.erroAoListar ? `Não foi possível listar: ${s.erroAoListar}` : "Nenhuma cópia ainda — use Enviar agora.") : "Backup remoto não configurado."}
          />
          <ListaDeCopias
            titulo="Dumps locais (VM)"
            descricao="/var/backups/opendesk — gerados às 02:30 BRT, guardados por 14 dias"
            itens={s?.dumpsLocais.map((d) => ({ dia: d.dia, bytes: d.bytes })) ?? []}
            carregando={status.isLoading}
            vazio="Nenhum dump encontrado neste servidor (no dev é o esperado)."
          />
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <TerminalSquare className="h-4 w-4" /> Como restaurar
            </CardTitle>
            <CardDescription className="text-xs">
              Pelo terminal, de propósito — e funciona de qualquer máquina com o repositório e o <code>.env</code>, inclusive se a
              VM tiver sido perdida.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <Comando rotulo="Listar as cópias" comando="npx tsx server/scripts/backup/restaurar.ts --listar" />
            <Comando rotulo="Testar uma cópia (abre, descompacta, não grava)" comando="npx tsx server/scripts/backup/restaurar.ts --conferir AAAA-MM-DD" />
            <Comando rotulo="Baixar e abrir" comando="npx tsx server/scripts/backup/restaurar.ts --baixar AAAA-MM-DD" />
            <p className="flex items-start gap-1.5 pt-1 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Aplicar no banco (<code>gunzip -c … | sudo mysql opendesk</code>) SOBRESCREVE tudo — faça antes um mysqldump do estado atual.
            </p>
          </CardContent>
        </Card>
      </div>
    </SubmodulePage>
  );
}

function ListaDeCopias({
  titulo,
  descricao,
  itens,
  carregando,
  vazio,
}: {
  titulo: string;
  descricao: string;
  itens: { dia: string; bytes: number }[];
  carregando: boolean;
  vazio: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{titulo}</CardTitle>
        <CardDescription className="truncate text-xs" title={descricao}>
          {descricao}
          {itens.length > 0 && ` · ${contar(itens.length, "arquivo", "arquivos")}`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {carregando ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-7 w-full" />
            ))}
          </div>
        ) : itens.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">{vazio}</p>
        ) : (
          <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {itens.map((i) => (
              <li key={i.dia} className="flex items-center justify-between px-3 py-1.5 text-sm">
                <span className="tabular-nums">{formatarDataBr(i.dia)}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{tamanho(i.bytes)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function Comando({ rotulo, comando }: { rotulo: string; comando: string }) {
  return (
    <div className="min-w-0">
      <p className="text-muted-foreground">{rotulo}</p>
      <code className="mt-0.5 block overflow-x-auto whitespace-nowrap rounded-md bg-muted px-2 py-1.5 font-mono text-[11px] text-foreground">
        {comando}
      </code>
    </div>
  );
}
