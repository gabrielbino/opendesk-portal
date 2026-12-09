import { MessageCircle } from "lucide-react";

import { trpcCliente } from "@/lib/trpcCliente";
import { cn } from "@/lib/utils";
import {
  CONTATO_CLIENTE,
  ROTULO_LINK_WHATSAPP,
  linkWhatsApp,
  mensagemDeContato,
  type ContextoContato,
  type MotivoContato,
} from "@shared/portalClienteContato";

/**
 * "Fale com a gente pelo WhatsApp" do Portal do Cliente — abre a conversa com a mensagem pronta do
 * motivo (regras e travas em `shared/portalClienteContato.ts`).
 *
 * Sem número configurado (ou enquanto ele carrega, ou se a consulta falhar) mostra a orientação de
 * antes, em texto: a tela nunca fica com um link quebrado nem com a frase pela metade.
 */
export default function ContatoWhatsApp({
  motivo,
  contexto,
  className,
}: {
  motivo: MotivoContato;
  contexto?: ContextoContato;
  className?: string;
}) {
  /* Mesma chave em toda tela: uma busca só, compartilhada pelo React Query. */
  const contato = trpcCliente.acesso.contato.useQuery(undefined, { staleTime: 10 * 60_000, retry: false });
  const numero = contato.data?.whatsapp;

  if (!numero) return <span className={className}>{CONTATO_CLIENTE[motivo].semLink}</span>;

  return (
    <a
      href={linkWhatsApp(numero, mensagemDeContato(motivo, contexto))}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline",
        className,
      )}
    >
      <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {ROTULO_LINK_WHATSAPP}
    </a>
  );
}
