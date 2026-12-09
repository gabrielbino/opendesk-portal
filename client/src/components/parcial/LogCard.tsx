import { ScrollText } from "lucide-react";

import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { NIVEL_CLS, NIVEL_ICONE, fmtDataHora } from "@/components/parcial/types";

/** Log de atividades do bot (compartilhado entre todos os envios). */
export default function LogCard() {
  const logsQuery = trpc.parcial.getLogs.useQuery({ limit: 100 }, { refetchInterval: 10000 });
  const logs = logsQuery.data ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ScrollText size={18} /> Log de atividades
        </CardTitle>
      </CardHeader>
      <CardContent>
        {logsQuery.isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-5 w-full" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground text-sm">Sem registros.</div>
        ) : (
          <div className="max-h-80 overflow-y-auto space-y-1.5 font-mono text-xs">
            {logs.map((l) => (
              <div key={l.id} className="flex gap-2 leading-relaxed">
                <span className="text-muted-foreground/70 shrink-0">{fmtDataHora(l.ts)}</span>
                <span className={`shrink-0 ${NIVEL_CLS[l.nivel] ?? ""}`}>{NIVEL_ICONE[l.nivel] ?? "•"}</span>
                <span className="text-foreground break-words">{l.msg}</span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
