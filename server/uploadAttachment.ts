import { Router } from 'express';
import { storagePut } from './storage';
import * as db from './db';
import { exigirAcessoAoChamado } from './db/suporteVisibilidade';
import { chaveDeArquivo, usuarioDaRequisicao } from './rotaAutenticada';

const router = Router();

/**
 * `POST /api/upload-attachment` — imagem/arquivo de CHAMADO (abertura e comentário) e do CHAT, em
 * JSON base64. Quem registra o arquivo depois (`attachments.create`, `comments.create`,
 * `chat.sendMessage`) só aceita a chave que esta rota emitiu para aquele chamado/conversa.
 */
router.post('/upload-attachment', async (req, res) => {
  /*
    ⚠️ Esta rota GRAVA no storage do portal e era **aberta**: qualquer um na rede podia despejar
    arquivo em `tickets/<id>/…` sem sessão nenhuma. Passou a exigir o cookie de sessão — e, desde
    set/2026, ACESSO ao chamado/conversa: antes bastava estar logado para gravar na pasta de
    qualquer chamado, só sabendo o id.
  */
  const user = await usuarioDaRequisicao(req);
  if (!user) {
    return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
  }

  try {
    const { fileName, fileData, mimeType, ticketId, conversationId } = req.body;

    if (!fileName || !fileData) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    /*
      Duas origens, duas pastas: chamado e conversa do chat. A pasta vem do SERVIDOR a partir de
      qual id chegou — se ela viesse do corpo da requisição, quem chamasse escolheria onde gravar,
      e a sanitização do nome de arquivo logo abaixo perderia a graça.
    */
    const escopo =
      conversationId != null
        ? { pasta: 'chat', id: Number(conversationId) }
        : ticketId != null
          ? { pasta: 'tickets', id: Number(ticketId) }
          : null;
    if (!escopo || !Number.isInteger(escopo.id) || escopo.id <= 0) {
      return res.status(400).json({ error: 'Informe ticketId ou conversationId' });
    }

    const temAcesso =
      escopo.pasta === 'chat'
        ? await db.ehParticipanteDaConversa(escopo.id, user.id)
        : await exigirAcessoAoChamado(user, escopo.id).then(
            () => true,
            () => false,
          );
    if (!temAcesso) {
      return res.status(403).json({ error: 'Sem acesso para anexar aqui.' });
    }

    const buffer = Buffer.from(fileData, 'base64');
    /* Chave do servidor, com aleatório de crypto (era `Math.random`, ~5 caracteres). */
    const fileKey = chaveDeArquivo(`${escopo.pasta}/${escopo.id}`, fileName);
    const { url } = await storagePut(fileKey, buffer, mimeType);

    res.json({ fileUrl: url, fileKey });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Upload failed' });
  }
});

export default router;
