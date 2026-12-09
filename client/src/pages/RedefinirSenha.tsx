import { useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';

import { trpc } from '@/lib/trpc';
import LoadingSpinner from '@/components/LoadingSpinner';
import { PARAM_TOKEN } from '@shared/recuperacaoSenha';
import { SENHA_MIN, problemaNaSenha } from '@shared/senha';

/**
 * Tela onde o link do e-mail de recuperação cai.
 *
 * Abrir esta página **não consome** o token — ela só pergunta ao servidor se ele ainda vale. O
 * consumo acontece no envio do formulário. Filtro de segurança corporativo e o próprio Outlook
 * abrem os links do e-mail sozinhos para inspecioná-los; se a abertura gastasse o token, o
 * antivírus o queimaria antes de a pessoa clicar, e ela receberia "link inválido" num e-mail que
 * acabou de chegar.
 */
export default function RedefinirSenha() {
  const [, setLocation] = useLocation();

  const token = useMemo(
    () => new URLSearchParams(window.location.search).get(PARAM_TOKEN) ?? '',
    [],
  );

  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [mostrar, setMostrar] = useState(false);

  const validacao = trpc.auth.validarTokenSenha.useQuery(
    { token },
    { enabled: token.length > 0, retry: false },
  );

  const redefinir = trpc.auth.redefinirSenha.useMutation({
    onSuccess: (data) => {
      toast.success(data.message);
      setLocation('/');
    },
    onError: (error) => toast.error(error.message),
  });

  /* Validação local só para não gastar ida ao servidor com erro óbvio — quem decide é ele. */
  const problema = senha ? problemaNaSenha(senha) : null;
  const naoConfere = confirmacao.length > 0 && senha !== confirmacao;
  const podeEnviar = !problema && !naoConfere && senha.length > 0 && confirmacao.length > 0;

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    if (podeEnviar) redefinir.mutate({ token, senha });
  };

  if (token && validacao.isLoading) {
    return <LoadingSpinner fullScreen size="lg" text="Conferindo o link..." />;
  }

  const invalido = !token || validacao.data?.valido === false;

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-[var(--background)] px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface-raised p-6 shadow-sm sm:max-w-md sm:p-7">
        <div className="flex justify-center mb-6">
          <img src="/logo-opendesk-dashboard.svg" alt="OpenDesk" className="h-10 w-auto object-contain" />
        </div>

        {invalido ? (
          <div className="text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-950/40">
              <ShieldCheck size={20} className="text-amber-600 dark:text-amber-400" />
            </div>
            <h2 className="text-xl font-bold text-brand">Link indisponível</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {validacao.data?.mensagem ?? 'Link inválido. Peça uma nova redefinição.'}
            </p>
            <button
              type="button"
              onClick={() => setLocation('/')}
              className="mt-6 mx-auto flex items-center gap-1.5 text-sm text-primary font-medium hover:underline"
            >
              <ArrowLeft size={14} />
              Ir para o login
            </button>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-brand">Criar nova senha</h2>
              <p className="text-muted-foreground text-sm mt-1">
                Escolha uma senha nova para entrar no portal.
              </p>
            </div>

            <form onSubmit={enviar} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1.5">Nova senha</label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <input
                    type={mostrar ? 'text' : 'password'}
                    autoFocus
                    autoComplete="new-password"
                    placeholder="••••••••••"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    required
                    className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-ring transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setMostrar((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {mostrar ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <p className={`mt-1 text-xs ${problema ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}`}>
                  {problema ?? `Pelo menos ${SENHA_MIN} caracteres, sem sequências nem o nome da empresa.`}
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1.5">Repita a senha</label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <input
                    type={mostrar ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="••••••••••"
                    value={confirmacao}
                    onChange={(e) => setConfirmacao(e.target.value)}
                    required
                    className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-ring transition-all"
                  />
                </div>
                {naoConfere && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">As senhas não são iguais.</p>
                )}
              </div>

              <button
                type="submit"
                disabled={!podeEnviar || redefinir.isPending}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 active:scale-[0.98] disabled:opacity-60 transition-all shadow-sm mt-2"
              >
                {redefinir.isPending ? (
                  <>
                    <div className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    Salvar nova senha
                    <ArrowRight size={15} />
                  </>
                )}
              </button>
            </form>

            {/* Avisa ANTES de salvar: quem está trocando a senha do celular precisa saber que o
                computador do trabalho vai pedir login de novo. */}
            <p className="mt-4 text-xs text-muted-foreground text-center leading-relaxed">
              Ao salvar, todas as sessões abertas nesta conta serão encerradas.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
