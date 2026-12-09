import { toast } from "sonner";
import { Copy, ExternalLink, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { copiarTexto } from "@/lib/copiarTexto";
import { URL_CONSULTA_NFE, chaveEmBlocos } from "@shared/portalClienteFinanceiro";

/**
 * Conferir a nota na consulta pública da NF-e (Portal Nacional, Sefaz): a chave de acesso para copiar
 * e o link para a consulta. A página da Sefaz não aceita a chave pela URL e pede um captcha, então o
 * caminho é copiar aqui e colar lá. Vale também para a nota cancelada — é lá que o cliente confirma
 * que ela não vale mais.
 */
export default function ConferirNaSefaz({ chave, numero }: { chave: string; numero: number }) {
  const copiar = async () => {
    const ok = await copiarTexto(chave);
    if (ok) toast.success("Chave copiada. Cole na consulta da Sefaz.");
    else toast.error("Não foi possível copiar. Selecione a chave e copie manualmente.");
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={`Conferir a nota fiscal ${numero} na Sefaz`}>
          <ShieldCheck className="h-4 w-4" />
          Conferir
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] space-y-3">
        <div>
          <p className="text-sm font-medium">Conferir na Sefaz</p>
          <p className="text-xs text-muted-foreground">
            Copie a chave de acesso e cole na consulta pública da NF-e para ver a situação da nota na Receita.
          </p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Chave de acesso</p>
          <p className="select-all break-words font-mono text-xs tabular-nums">{chaveEmBlocos(chave)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={copiar}>
            <Copy className="h-4 w-4" />
            Copiar chave
          </Button>
          <Button size="sm" variant="outline" asChild>
            <a href={URL_CONSULTA_NFE} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" />
              Abrir consulta
            </a>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
