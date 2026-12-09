/**
 * **Ritmo do chat de suporte** — todos os intervalos de polling num lugar só.
 *
 * Estavam escritos à mão em quatro componentes, cada um com o seu número: era impossível responder
 * "quanto o chat custa por usuário?" sem abrir os quatro e somar. Aqui dá para ler a conta inteira.
 *
 * ⚠️ **Aba em segundo plano NÃO consulta.** O `refetchInterval` do React Query só dispara com a aba
 * visível (`refetchIntervalInBackground` é `false` por padrão), e o painel do solicitante só existe
 * enquanto está aberto. O custo é por **aba em foco com o chat aberto**, não por usuário logado —
 * detalhe que muda a ordem de grandeza e que vale lembrar antes de "otimizar" estes números.
 *
 * 📌 Se um dia o volume pedir, o caminho é trocar o polling por SSE/WebSocket, não encurtar os
 * intervalos: a conversa em tempo real é o caso clássico de empurrar em vez de perguntar.
 */

/** Dentro da conversa: mensagens novas **e** quem está digitando, na mesma chamada (`novidades`). */
export const INTERVALO_CONVERSA = 3_000;

/**
 * De quanto em quanto tempo **reavisar** que continuo digitando.
 *
 * ⚠️ O servidor considera alguém "digitando" por **5s a partir do último aviso**
 * (`getTypingUsers`). O aviso era mandado UMA vez, no primeiro caractere — então, num texto longo,
 * o indicador do outro lado sumia no quinto segundo e não voltava mais, embora a pessoa seguisse
 * escrevendo. 2,5s mantém a janela sempre viva, com folga para uma requisição lenta.
 */
export const REAVISO_DIGITANDO = 2_500;

/** Silêncio que encerra o "está digitando" — o tempo de parar para pensar sem o selo sumir. */
export const PARAR_DE_DIGITAR = 3_000;

/**
 * Situação do meu pedido na fila (aceito? encerrado?). É por aqui que a avaliação aparece ao
 * encerrar, então não pode arrastar — 3s é o limite do que passa por "instantâneo" para quem espera.
 */
export const INTERVALO_STATUS_FILA = 3_000;

/** Minha posição na fila — só enquanto espero; acompanha o status para os dois números baterem. */
export const INTERVALO_POSICAO_FILA = 3_000;

/**
 * Selo de "gente esperando" no botão flutuante, para quem atende. Roda em toda tela do portal
 * (o botão é global), então é o intervalo mais caro do conjunto — 15s é o que o torna barato.
 *
 * ⚠️ Roda **em segundo plano** junto com as não-lidas: as duas alimentam o mesmo aviso (bipe +
 * aba), e alerta que só dispara com a aba na frente não é alerta.
 */
export const INTERVALO_FILA_SELO = 15_000;

/**
 * **Não-lidas com o chat fechado** — o selo e o aviso de mensagem nova.
 *
 * ⚠️ Roda com a **aba em segundo plano** (`refetchIntervalInBackground`), e é por isso que ela
 * existe: quem está em outra aba ou com a janela fechada não tem nenhuma outra fonte de "chegou
 * mensagem". Só ela e o selo da fila fazem isso — as duas alimentam o alerta da aba, que só serve
 * para a aba que NÃO está na frente. As demais continuam paradas em segundo plano de propósito: a
 * de 3s da conversa aberta, rodando o dia todo em abas esquecidas, custaria mais que todo o resto.
 *
 * 15s é o atraso máximo do aviso. Para quem fechou a janela, é rápido o bastante; encurtar aqui
 * multiplica por todas as abas abertas do portal, não só pelas que têm chat na frente.
 */
export const INTERVALO_NAO_LIDAS = 15_000;

/** Fila de espera dentro do Painel de Atendimento — mais rápido porque a tela existe para isso. */
export const INTERVALO_PAINEL_FILA = 5_000;

/** Contadores e lista de operadores no painel: mudam devagar e ninguém decide por eles no segundo. */
export const INTERVALO_PAINEL_RESUMO = 15_000;

/**
 * Tela inicial do solicitante ("operadores disponíveis"): é olhada por alguns segundos antes de
 * clicar em Iniciar. Antes eram duas consultas a 5s e 10s para pintar dois números.
 */
export const INTERVALO_DISPONIBILIDADE = 15_000;

/**
 * Do lado do atendente, detectar que o outro encerrou. Saber que a pessoa saiu não é urgente como
 * receber mensagem, e uma consulta a cada 2s por atendimento aberto custaria o dia inteiro.
 */
export const INTERVALO_CONVERSA_ENCERRADA = 10_000;
