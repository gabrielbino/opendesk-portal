import { useAuth } from '@/_core/hooks/useAuth';
import { trpc } from '@/lib/trpc';
import { Eye, EyeOff, ArrowRight, ArrowLeft, User, Mail, Lock, ShieldCheck } from 'lucide-react';
import LoadingSpinner from '@/components/LoadingSpinner';
import ContasDemo from '@/components/ContasDemo';
import { motion, AnimatePresence } from 'framer-motion';
import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { toast } from 'sonner';
import { CODIGO_DIGITOS, VALIDADE_MIN } from '@shared/cadastroVerificacao';
import { SENHA_MIN } from '@shared/senha';

/**
 * `verificar` é a etapa do código enviado por e-mail, entre pedir a conta e tê-la criada.
 * `recuperar` é o pedido do link de redefinição de senha — só o e-mail, sem senha.
 */
type AuthMode = 'login' | 'register' | 'verificar' | 'recuperar';

export default function Login() {
  const { isAuthenticated, loading: authLoading } = useAuth();
  const [, setLocation] = useLocation();
  const [mode, setMode] = useState<AuthMode>('login');
  const [showPassword, setShowPassword] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [codigo, setCodigo] = useState('');

  /** Volta à tela de entrar e limpa o que não deve sobreviver à troca. */
  const voltarParaLogin = () => {
    setMode('login');
    setName('');
    setPassword('');
    setCodigo('');
  };

  const contasDemo = trpc.auth.demo.useQuery(undefined, { staleTime: Infinity });

  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: () => {
      toast.success('Login realizado com sucesso!');
      setLocation('/dashboard');
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });

  const solicitarMutation = trpc.auth.solicitarCadastro.useMutation({
    onSuccess: () => {
      /* Os dados do formulário FICAM em memória: o reenvio do código precisa deles. */
      setCodigo('');
      setMode('verificar');
      toast.success('Código enviado para o seu e-mail.');
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });

  const recuperarMutation = trpc.auth.pedirRecuperacao.useMutation({
    /*
      ⚠️ Só há `onSuccess`: o servidor responde a MESMA coisa exista a conta ou não, então a tela
      não tem o que diferenciar. Tratar erro aqui seria tratar erro de rede, não de negócio.
    */
    onSuccess: (data) => {
      toast.success(data.message);
      voltarParaLogin();
    },
    onError: (error) => toast.error(error.message),
  });

  const confirmarMutation = trpc.auth.confirmarCadastro.useMutation({
    /* O servidor já devolve o cookie de sessão — a pessoa entra direto, sem redigitar nada. */
    onSuccess: (data) => {
      toast.success(data.message);
      setLocation('/dashboard');
    },
    onError: (error) => {
      toast.error(error.message);
      setCodigo('');
    },
  });

  useEffect(() => {
    if (isAuthenticated && !authLoading) {
      setLocation('/dashboard');
    }
  }, [isAuthenticated, authLoading, setLocation]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'login') {
      loginMutation.mutate({ email, password });
    } else if (mode === 'register') {
      solicitarMutation.mutate({ name, email, password });
    } else if (mode === 'recuperar') {
      recuperarMutation.mutate({ email });
    } else {
      confirmarMutation.mutate({ email, codigo });
    }
  };

  const isLoading =
    loginMutation.isPending ||
    solicitarMutation.isPending ||
    confirmarMutation.isPending ||
    recuperarMutation.isPending;

  /** A senha só participa de entrar e de criar conta. */
  const pedeSenha = mode === 'login' || mode === 'register';

  const titulo = {
    login: 'Entrar na conta',
    register: 'Criar conta',
    verificar: 'Confirme seu e-mail',
    recuperar: 'Recuperar senha',
  }[mode];

  const subtitulo = {
    login: 'Insira suas credenciais para acessar o portal',
    register: 'Preencha os dados para solicitar acesso',
    verificar: `Enviamos um código de ${CODIGO_DIGITOS} dígitos para ${email}`,
    recuperar: 'Informe seu e-mail corporativo e enviaremos um link para criar uma nova senha',
  }[mode];

  if (authLoading) {
    return <LoadingSpinner fullScreen size="lg" text="Carregando..." />;
  }

  return (
    <div className="min-h-screen w-full flex bg-[var(--background)]">

      {/* ── Left Panel: Branding (hidden on mobile) ── */}
      {/* Gradiente da marca (tokens `--brand*` de index.css). O `via-65%` segura o navy na maior
          parte do painel e deixa o azul-aço só no canto inferior direito — o painel é ALTO, e levar
          a cor clara para toda a área derrubaria o contraste do texto branco. */}
      <div className="hidden lg:flex lg:w-[45%] xl:w-1/2 relative overflow-hidden bg-gradient-to-br from-brand-dark via-brand via-65% to-brand-light flex-col justify-between p-10 xl:p-14">
        {/* Decorative shapes */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute -top-20 -left-20 w-80 h-80 rounded-full bg-white/10" />
          <div className="absolute top-1/3 -right-16 w-64 h-64 rounded-full bg-white/10" />
          <div className="absolute -bottom-16 left-1/4 w-96 h-96 rounded-full bg-white/10" />
          {/* Grid pattern */}
          <div
            className="absolute inset-0 opacity-[0.04]"
            style={{
              backgroundImage: 'linear-gradient(rgba(255,255,255,1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,1) 1px, transparent 1px)',
              backgroundSize: '48px 48px',
            }}
          />
        </div>

        {/* Logo */}
        <div className="relative flex items-center gap-3">
          <img
            src="/logo-opendesk.svg"
            alt="OpenDesk"
            className="h-12 w-auto object-contain xl:h-14"
          />
        </div>

        {/* Hero text */}
        <div className="relative space-y-6">
          <h1 className="text-white font-bold leading-tight" style={{ fontSize: 'clamp(2rem, 3.5vw, 3rem)' }}>
            Gestão de Suporte,<br />
            Desenvolvimento<br />
            e Produtividade
          </h1>
          <p className="text-white/70 text-base leading-relaxed max-w-sm">
            Sistema integrado para equipes de TI. Chamados, projetos e ferramentas em um único portal.
          </p>

          <div className="space-y-3 pt-2">
            {[
              'Gestão de Chamados e SLA',
              'Controle de Projetos e Tarefas',
              'Inventário e Gestão de TI',
            ].map(item => (
              <div key={item} className="flex items-center gap-3">
                <div className="w-1.5 h-1.5 rounded-full bg-brand-light shrink-0" />
                <span className="text-white/80 text-sm">{item}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="relative">
          <p className="text-white/50 text-xs">
            © {new Date().getFullYear()} OpenDesk — Acesso exclusivo para colaboradores
          </p>
        </div>
      </div>

      {/* ── Right Panel: Form ── */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 sm:px-8 py-10 min-h-screen">

        {/* Mobile logo — fundo branco pede a assinatura COLORIDA.
            Antes usava a versão branca com `brightness-0`, um filtro que pinta tudo de preto e
            descarta as duas cores da marca. */}
        <div className="lg:hidden flex items-center gap-3 mb-8">
          <img
            src="/logo-opendesk-dashboard.svg"
            alt="OpenDesk"
            className="h-10 w-auto object-contain"
          />
        </div>

        <div className="w-full max-w-sm rounded-2xl border border-border bg-surface-raised p-6 shadow-sm sm:max-w-md sm:p-7 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
          <AnimatePresence mode="wait">
            <motion.div
              key={mode}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.25 }}
            >
              {/* Header */}
              <div className="mb-8">
                <h2 className="text-2xl font-bold text-brand">{titulo}</h2>
                {/* `break-words`: o e-mail corporativo é longo e estouraria o card a 375px. */}
                <p className="text-muted-foreground text-sm mt-1 break-words">{subtitulo}</p>
              </div>

              {/* Form */}
              {mode === 'login' && (
                <ContasDemo
                  contas={contasDemo.data}
                  entrando={loginMutation.isPending}
                  onEntrar={(c) => {
                    setEmail(c.email);
                    setPassword(c.senha);
                    loginMutation.mutate({ email: c.email, password: c.senha });
                  }}
                />
              )}

              <form onSubmit={handleSubmit} className="space-y-4">

                {/* Código (verificação apenas) */}
                {mode === 'verificar' && (
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1.5">
                      Código de verificação
                    </label>
                    <div className="relative">
                      <ShieldCheck size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                      <input
                        /* `text` + `inputMode` em vez de `type="number"`: o number descarta zeros à
                           esquerda e ainda desenha as setinhas de incremento num campo que não é
                           quantidade. O teclado numérico vem do inputMode. */
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        autoFocus
                        placeholder={'0'.repeat(CODIGO_DIGITOS)}
                        value={codigo}
                        onChange={e => setCodigo(e.target.value.replace(/\D/g, '').slice(0, CODIGO_DIGITOS))}
                        required
                        className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-border bg-card text-center text-lg font-semibold tracking-[0.4em] tabular-nums text-foreground placeholder:font-normal placeholder:tracking-[0.4em] placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-ring transition-all"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground mt-1.5">
                      O código vale por {VALIDADE_MIN} minutos.
                    </p>
                  </div>
                )}

                {/* Name (register only) */}
                {mode === 'register' && (
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1.5">
                      Nome completo
                    </label>
                    <div className="relative">
                      <User size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                      <input
                        type="text"
                        placeholder="Seu nome completo"
                        value={name}
                        onChange={e => setName(e.target.value)}
                        required
                        className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-ring transition-all"
                      />
                    </div>
                  </div>
                )}

                {/* Email — some na etapa do código (o endereço já está no subtítulo).
                    Desmontado, não escondido por CSS: campo `required` invisível trava o envio do
                    formulário, porque o navegador não consegue focá-lo para apontar o erro. O valor
                    não se perde — ele vive no estado do React, não no DOM. */}
                {mode !== 'verificar' && (
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">
                    E-mail
                  </label>
                  <div className="relative">
                    <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <input
                      type="email"
                      placeholder="seu@email.com"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      required
                      className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-ring transition-all"
                    />
                  </div>
                </div>
                )}

                {/* Password — mesma razão do e-mail acima; também não participa da recuperação. */}
                {pedeSenha && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-sm font-medium text-foreground">Senha</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => setMode('recuperar')}
                        className="text-xs text-primary hover:underline"
                      >
                        Esqueceu a senha?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="••••••••"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      required
                      minLength={mode === 'register' ? SENHA_MIN : undefined}
                      className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-ring transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(v => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  {/* A regra aparece ANTES do erro: cobrar depois de digitar é fazer refazer. */}
                  {mode === 'register' && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Pelo menos {SENHA_MIN} caracteres, sem sequências nem o nome da empresa.
                    </p>
                  )}
                </div>
                )}

                {/* Submit */}
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 active:scale-[0.98] disabled:opacity-60 transition-all shadow-sm mt-2"
                >
                  {isLoading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                      Processando...
                    </>
                  ) : (
                    <>
                      {
                        { login: 'Entrar', register: 'Criar conta', verificar: 'Confirmar', recuperar: 'Enviar link' }[
                          mode
                        ]
                      }
                      <ArrowRight size={15} />
                    </>
                  )}
                </button>
              </form>

              {/* Register notice */}
              {mode === 'register' && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="mt-4 p-3 rounded-lg border border-brand/20 bg-brand/5"
                >
                  <p className="text-brand text-xs text-center leading-relaxed">
                    Enviaremos um código para o seu e-mail corporativo. Ao confirmá-lo, sua conta já
                    fica ativa — um administrador libera os módulos depois.
                  </p>
                </motion.div>
              )}

              {/* Reenvio — o servidor é quem decide se pode; aqui só oferecemos o gesto. */}
              {mode === 'verificar' && (
                <div className="mt-4 text-center">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => solicitarMutation.mutate({ name, email, password })}
                    className="text-sm text-primary font-medium hover:underline disabled:opacity-60 disabled:no-underline"
                  >
                    Não recebeu? Reenviar código
                  </button>
                </div>
              )}

              {/* Mode switch */}
              <div className="mt-6 text-center">
                {mode === 'login' ? (
                  <p className="text-sm text-muted-foreground">
                    Não tem uma conta?{' '}
                    <button
                      type="button"
                      onClick={() => setMode('register')}
                      className="text-primary font-medium hover:underline"
                    >
                      Cadastrar-se
                    </button>
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={mode === 'verificar' ? () => setMode('register') : voltarParaLogin}
                    className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mx-auto"
                  >
                    <ArrowLeft size={14} />
                    {mode === 'verificar' ? 'Corrigir meus dados' : 'Voltar para login'}
                  </button>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Mobile footer */}
        <p className="lg:hidden mt-10 text-xs text-muted-foreground text-center">
          © {new Date().getFullYear()} OpenDesk — Acesso exclusivo para colaboradores
        </p>
      </div>
    </div>
  );
}
