import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import ToggleChip from "@/components/ToggleChip";
import { fmtDataHora, type EnvioData } from "@/components/parcial/types";

export type PreviewItem = {
  sig: string;
  label: string;
  base64: string | null;
  mimeType: string;
  geradoEm: string | null;
};

/** Preview por recorte (painel completo + cada área enviada aos contatos). */
export default function PreviewCard({
  envio,
  previews,
  loading,
}: {
  envio: EnvioData;
  previews: PreviewItem[];
  loading: boolean;
}) {
  const [previewSig, setPreviewSig] = useState<string>("completo");
  const previewSel = previews.find((p) => p.sig === previewSig) ?? previews[0] ?? null;
  const imagemSrc = previewSel?.base64 ? `data:${previewSel.mimeType ?? "image/png"};base64,${previewSel.base64}` : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ImageIcon size={18} /> Preview das imagens
        </CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : previews.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground text-sm">
            Nenhuma imagem gerada ainda para {envio.nome}. Elas aparecem após o primeiro envio ou ao clicar em Atualizar.
          </div>
        ) : (
          <div className="space-y-3">
            {previews.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {previews.map((p) => (
                  <ToggleChip
                    key={p.sig}
                    active={(previewSel?.sig ?? "") === p.sig}
                    onClick={() => setPreviewSig(p.sig)}
                    title={p.label}
                  >
                    <span className="max-w-[200px] truncate">{p.sig === "completo" ? "Painel completo" : p.label}</span>
                  </ToggleChip>
                ))}
              </div>
            )}
            {imagemSrc ? (
              <div className="space-y-2">
                <img
                  src={imagemSrc}
                  alt={`Pedidos Sem ST — ${envio.nome} — ${previewSel?.label ?? ""}`}
                  className="w-full rounded-lg border border-border"
                />
                <p className="text-[11px] text-muted-foreground text-right">Gerada em {fmtDataHora(previewSel?.geradoEm)}</p>
              </div>
            ) : (
              <div className="text-center py-12 text-muted-foreground text-sm">Recorte sem imagem.</div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
