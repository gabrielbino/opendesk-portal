import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Building2, Mail, ShieldCheck } from "lucide-react";

import CampoAcesso, { BotaoAcesso } from "@/components/cliente/CampoAcesso";
import ContatoWhatsApp from "@/components/cliente/ContatoWhatsApp";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpcCliente } from "@/lib/trpcCliente";
import { CODIGO_DIGITOS, VALIDADE_MIN } from "@shared/cadastroVerificacao";
import { mascaraCnpj } from "@shared/cnpj";
import { cnpjDigitado, MENSAGEM_NEUTRA_CLIENTE } from "@shared/portalCliente";

/**
 * Adicionar outro CLIENTE PAGADOR à conta, de dentro do portal (quem cuida de mais de uma rede). A
 * prova é a mesma do primeiro acesso: código no e-mail DO CADASTRO daquele pagador — que pode ser
 * outro endereço, e por isso o servidor liga o pagador à conta da sessão, não à do e-mail digitado.
 */
export default function AdicionarPagadorDialog({
  open,
  onOpenChange,
  onAdicionado,
}: {
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
  /** Recebe a loja que deve abrir em seguida. */
  onAdicionado: (cnpj: string) => void | Promise<void>;
}) {
  const [etapa, setEtapa] = useState<"identificar" | "codigo">("identificar");
  const [cnpj, setCnpj] = useState("");
  const [email, setEmail] = useState("");
  const [codigo, setCodigo] = useState("");

  useEffect(() => {
    if (!open) {
      setEtapa("identificar");
      setCnpj("");
      setEmail("");
      setCodigo("");
    }
  }, [open]);

  const pedir = trpcCliente.acesso.pedirCodigo.useMutation({
    onSuccess: () => {
      setCodigo("");
      setEtapa("codigo");
    },
    onError: (e) => toast.error(e.message),
  });
  const confirmar = trpcCliente.acesso.confirmarCodigo.useMutation({
    onSuccess: async (r) => {
      if (r.status === "entrou") {
        onOpenChange(false);
        await onAdicionado(r.cnpj);
      }
    },
    onError: (e) => toast.error(e.message),
  });

  const cnpjOk = cnpjDigitado(cnpj) !== null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="pr-10 sm:pr-12">
          <DialogTitle>Adicionar cliente pagador</DialogTitle>
          <DialogDescription>
            {etapa === "identificar"
              ? "Informe o CNPJ do cliente pagador e o e-mail que está no cadastro dele com a OpenDesk. As lojas que ele paga aparecem na sua conta."
              : (
                <>
                  {MENSAGEM_NEUTRA_CLIENTE} Não recebeu?{" "}
                  <ContatoWhatsApp motivo="codigo-nao-recebido" contexto={{ cnpj }} />
                </>
              )}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (etapa === "identificar") pedir.mutate({ cnpj, email });
            else confirmar.mutate({ cnpj, email, codigo });
          }}
          className="space-y-4"
        >
          {etapa === "identificar" ? (
            <>
              <CampoAcesso
                rotulo="CNPJ do cliente pagador"
                icone={Building2}
                inputMode="numeric"
                autoFocus
                placeholder="00.000.000/0000-00"
                value={cnpj}
                onChange={(e) => setCnpj(mascaraCnpj(e.target.value))}
                dica={cnpj.replace(/\D/g, "").length === 14 && !cnpjOk ? "Este CNPJ não é válido." : null}
                erro
                required
              />
              <CampoAcesso
                rotulo="E-mail do cadastro"
                icone={Mail}
                type="email"
                placeholder="empresa@email.com.br"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </>
          ) : (
            <CampoAcesso
              rotulo="Código"
              icone={ShieldCheck}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              placeholder={"0".repeat(CODIGO_DIGITOS)}
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, CODIGO_DIGITOS))}
              dica={`O código vale por ${VALIDADE_MIN} minutos.`}
              className="text-center text-lg font-semibold tracking-[0.4em] tabular-nums placeholder:font-normal"
              required
            />
          )}

          <BotaoAcesso
            carregando={pedir.isPending || confirmar.isPending}
            textoCarregando="Aguarde..."
            disabled={etapa === "identificar" ? !cnpjOk : codigo.length !== CODIGO_DIGITOS}
          >
            {etapa === "identificar" ? "Enviar código" : "Adicionar"}
            <ArrowRight size={15} />
          </BotaoAcesso>

          {etapa === "codigo" && (
            <button
              type="button"
              onClick={() => pedir.mutate({ cnpj, email })}
              disabled={pedir.isPending}
              className="w-full text-center text-sm text-primary font-medium hover:underline disabled:opacity-60"
            >
              Enviar outro código
            </button>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
