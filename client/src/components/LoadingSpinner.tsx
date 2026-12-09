import { motion } from 'framer-motion';

/**
 * Spinner de carregamento do portal — anéis nas cores da marca girando em volta do **símbolo** da
 * OPENDESK.
 *
 * Antes o centro escrevia "OPENDESK" em texto (fonte do sistema, sobre um círculo ciano) — marca
 * "montada em código", fora da identidade. Agora usa o símbolo oficial: o mesmo arquivo do ícone da
 * aba (`android-chrome-192x192.png`, 11 KB, fundo transparente) — leve o bastante para uma tela que
 * aparece justamente **antes** de o app carregar; a assinatura completa (125 KB) seria pesada aqui.
 *
 * Cores vêm dos tokens `--brand*` (index.css): trocar a marca não passa por este arquivo.
 */

interface LoadingSpinnerProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  text?: string;
  fullScreen?: boolean;
}

/**
 * Medidas por tamanho — **fonte única**. Antes o mesmo número aparecia em três lugares (um mapa de
 * classes e dois `style` inline repetidos por anel), o que fazia qualquer ajuste ter de ser feito
 * em triplicado.
 */
const TAMANHOS = {
  sm: { anel: 48, marca: 22, texto: 'text-sm' },
  md: { anel: 80, marca: 38, texto: 'text-base' },
  lg: { anel: 112, marca: 54, texto: 'text-lg' },
  xl: { anel: 144, marca: 70, texto: 'text-xl' },
} as const;

export default function LoadingSpinner({
  size = 'md',
  text = 'Carregando...',
  fullScreen = false,
}: LoadingSpinnerProps) {
  const { anel, marca, texto } = TAMANHOS[size];
  const medidaAnel = { width: anel, height: anel };

  const content = (
    <div className="flex flex-col items-center justify-center gap-4">
      {/* Marca + anéis */}
      <div className="relative flex items-center justify-center" style={medidaAnel}>
        {/* Anel externo — navy da marca */}
        <motion.div
          className="absolute inset-0 rounded-full border-4 border-transparent border-t-brand border-r-brand"
          animate={{ rotate: 360 }}
          transition={{ duration: 1.5, repeat: Infinity, ease: 'linear' }}
        />

        {/* Anel interno — azul-aço, girando ao contrário */}
        <motion.div
          className="absolute inset-0 rounded-full border-4 border-transparent border-b-brand-light border-l-brand-light"
          animate={{ rotate: -360 }}
          transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
        />

        {/* Símbolo da marca, com respiração suave */}
        <motion.img
          src="/android-chrome-192x192.png"
          alt="OPENDESK"
          style={{ width: marca, height: marca }}
          className="object-contain"
          animate={{ scale: [1, 1.06, 1], opacity: [0.85, 1, 0.85] }}
          transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
        />
      </div>

      {/* Texto */}
      {text && (
        <motion.p
          className={`${texto} font-medium text-foreground/90`}
          animate={{ opacity: [0.5, 1, 0.5] }}
          transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
        >
          {text}
        </motion.p>
      )}

      {/* Pontinhos */}
      <div className="flex gap-1.5">
        {[0, 1, 2].map((i) => (
          <motion.div
            key={i}
            className="h-2 w-2 rounded-full bg-brand-light"
            animate={{ y: [0, -8, 0], opacity: [0.3, 1, 0.3] }}
            transition={{ duration: 0.8, repeat: Infinity, ease: 'easeInOut', delay: i * 0.15 }}
          />
        ))}
      </div>
    </div>
  );

  if (fullScreen) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-background">
        {content}
      </div>
    );
  }

  return content;
}
