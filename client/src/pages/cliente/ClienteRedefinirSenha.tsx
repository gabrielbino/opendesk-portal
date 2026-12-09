import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Lock, ShieldCheck } from "lucide-react";

import LoadingSpinner from "@/components/LoadingSpinner";
import CampoAcesso, { BotaoAcesso } from "@/components/cliente/CampoAcesso";
import MolduraAcessoCliente from "@/components/cliente/MolduraAcessoCliente";
import { trpcCliente } from "@/lib/trpcCliente";
import { SENHA_MIN, problemaNaSenha } from "@shared/senha";

/**
 * Onde cai o link de nova senha do PORTAL DO CLIENTE. Abrir a página NÃO consome o link — só o envio
 * do formulário consome (antivírus abre links de e-mail sozinho; ver a tela interna equivalente).
 */
export default function ClienteRedefinirSenha() {
  const [, setLocation] = useLocation();
  const token = useMemo(() => new URLSearchParams(window.location.search).get("t") ?? "", []);
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");

  const validacao = trpcCliente.senha.validar.useQuery({ token }, { enabled: token.length > 0, retry: false });
  const redefinir = trpcCliente.senha.redefinir.useMutation({
    onSuccess: (r) => {
      toast.success(r.message);
      setLocation("/entrar");
    },
    onError: (e) => toast.error(e.message),
  });

  if (token && validacao.isLoading) return <LoadingSpinner fullScreen size="lg" text="Conferindo o link..." />;

  const problema = senha ? problemaNaSenha(senha) : null;
  const diferentes = confirmacao.length > 0 && senha !== confirmacao;
  const invalido = !token || validacao.data?.valido === false;

  return (
    <MolduraAcessoCliente>
      {invalido ? (
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-950/40">
            <ShieldCheck size={20} className="text-amber-600 dark:text-amber-400" />
          </div>
          <h2 className="text-xl font-bold text-brand">Link indisponível</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {validacao.data?.mensagem ?? "Link inválido. Peça um novo."}
          </p>
          <button
            type="button"
            onClick={() => setLocation("/entrar")}
            className="mt-6 mx-auto flex items-center gap-1.5 text-sm text-primary font-medium hover:underline"
          >
            <ArrowLeft size={14} />
            Voltar para entrar
          </button>
        </div>
      ) : (
        <>
          <div className="mb-6">
            <h2 className="text-2xl font-bold text-brand">Criar nova senha</h2>
            <p className="text-muted-foreground text-sm mt-1">Escolha a nova senha do Portal do Cliente.</p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!problema && !diferentes) redefinir.mutate({ token, senha });
            }}
            className="space-y-4"
          >
            <CampoAcesso
              rotulo="Nova senha"
              icone={Lock}
              senha
              autoFocus
              autoComplete="new-password"
              placeholder="••••••••••"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              dica={problema ?? `Pelo menos ${SENHA_MIN} caracteres, sem sequências óbvias.`}
              erro={!!problema}
              required
            />
            <CampoAcesso
              rotulo="Repita a senha"
              icone={Lock}
              senha
              autoComplete="new-password"
              placeholder="••••••••••"
              value={confirmacao}
              onChange={(e) => setConfirmacao(e.target.value)}
              dica={diferentes ? "As senhas não são iguais." : null}
              erro
              required
            />
            <BotaoAcesso
              carregando={redefinir.isPending}
              textoCarregando="Salvando..."
              disabled={!!problema || diferentes || !senha || !confirmacao}
            >
              Salvar nova senha
              <ArrowRight size={15} />
            </BotaoAcesso>
          </form>
          <p className="mt-4 text-xs text-muted-foreground text-center leading-relaxed">
            Ao salvar, todas as sessões abertas nesta conta serão encerradas.
          </p>
        </>
      )}
    </MolduraAcessoCliente>
  );
}
