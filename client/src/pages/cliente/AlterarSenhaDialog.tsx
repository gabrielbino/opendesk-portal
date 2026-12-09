import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Lock } from "lucide-react";

import CampoAcesso, { BotaoAcesso } from "@/components/cliente/CampoAcesso";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpcCliente } from "@/lib/trpcCliente";
import { SENHA_MIN, problemaNaSenha } from "@shared/senha";

/** Trocar a senha de dentro do portal. Esta sessão continua; as outras são encerradas. */
export default function AlterarSenhaDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
}) {
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [confirmacao, setConfirmacao] = useState("");

  useEffect(() => {
    if (!open) {
      setAtual("");
      setNova("");
      setConfirmacao("");
    }
  }, [open]);

  const alterar = trpcCliente.senha.alterar.useMutation({
    onSuccess: () => {
      toast.success("Senha alterada. As sessões em outros aparelhos foram encerradas.");
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });

  const problema = nova ? problemaNaSenha(nova) : null;
  const diferentes = confirmacao.length > 0 && nova !== confirmacao;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="pr-10 sm:pr-12">
          <DialogTitle>Alterar senha</DialogTitle>
          <DialogDescription>Ao salvar, as sessões abertas em outros aparelhos serão encerradas.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!problema && !diferentes) alterar.mutate({ atual, nova });
          }}
          className="space-y-4"
        >
          <CampoAcesso
            rotulo="Senha atual"
            icone={Lock}
            senha
            autoFocus
            autoComplete="current-password"
            value={atual}
            onChange={(e) => setAtual(e.target.value)}
            required
          />
          <CampoAcesso
            rotulo="Nova senha"
            icone={Lock}
            senha
            autoComplete="new-password"
            value={nova}
            onChange={(e) => setNova(e.target.value)}
            dica={problema ?? `Pelo menos ${SENHA_MIN} caracteres, sem sequências óbvias.`}
            erro={!!problema}
            required
          />
          <CampoAcesso
            rotulo="Repita a nova senha"
            icone={Lock}
            senha
            autoComplete="new-password"
            value={confirmacao}
            onChange={(e) => setConfirmacao(e.target.value)}
            dica={diferentes ? "As senhas não são iguais." : null}
            erro
            required
          />
          <BotaoAcesso
            carregando={alterar.isPending}
            textoCarregando="Salvando..."
            disabled={!!problema || diferentes || !atual || !nova || !confirmacao}
          >
            Salvar nova senha
          </BotaoAcesso>
        </form>
      </DialogContent>
    </Dialog>
  );
}
