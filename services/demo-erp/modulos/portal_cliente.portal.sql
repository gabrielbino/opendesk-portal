SET NAMES utf8mb4;
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Conta de DEMONSTRAÇÃO do Portal do Cliente (banco opendesk) — para entrar em /cliente sem passar
-- pelo primeiro acesso (que exige código enviado por e-mail).
--
--   login: cliente@opendesk.local  ·  senha: cliente123   (hash bcrypt custo 10)
--
-- A conta é do CLIENTE PAGADOR "Farmácia Bem Estar" (Cod_Cliente 50101, CNPJ 92.345.678/0001-24 no
-- ERP sintético — services/demo-erp/modulos/portal_cliente.sql), e o e-mail que "provou" o acesso
-- (`emailCadastro`) é o mesmo do cadastro dele no ERP: é isso que mantém o vínculo ATIVO quando o
-- login revalida o pagador contra a consulta `portal_cliente_cadastro`.
--
-- As lojas abaixo são só o ponto de partida: a cada login o portal refaz o espelho a partir de
-- `portal_cliente_lojas_pagador` (verificadoEm = 0 força a revalidação também no 1º uso de loja).
-- Idempotente: pode rodar de novo, e restaura a senha/ativação da conta demo.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
USE opendesk;

INSERT INTO externo_conta (email, nome, passwordHash, ativo, versaoSessao, origem)
VALUES ('cliente@opendesk.local', 'Cliente Demo (Farmácia Bem Estar)',
        '$2b$10$SlnCSkL4r/fJFR65TVgIhuFnLLMaa7Qci4M.Rhv3CtMydUXr4IazK', 1, 0, NULL)
ON DUPLICATE KEY UPDATE
  nome = VALUES(nome),
  passwordHash = VALUES(passwordHash),
  ativo = 1,
  desabilitadoEm = NULL,
  desabilitadoPorId = NULL;

SET @conta := (SELECT id FROM externo_conta WHERE email = 'cliente@opendesk.local');

INSERT INTO externo_pagador (contaId, codPagador, cnpj, razaoSocial, fantasia, emailCadastro, situacao, motivoSuspensao, verificadoEm, suspensoEm)
VALUES (@conta, 50101, '92345678000124', 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar',
        'cliente@opendesk.local', 'ativo', NULL, 0, NULL)
ON DUPLICATE KEY UPDATE
  cnpj = VALUES(cnpj),
  razaoSocial = VALUES(razaoSocial),
  fantasia = VALUES(fantasia),
  emailCadastro = VALUES(emailCadastro),
  situacao = 'ativo',
  motivoSuspensao = NULL,
  suspensoEm = NULL,
  verificadoEm = 0;

SET @pagador := (SELECT id FROM externo_pagador WHERE contaId = @conta AND codPagador = 50101);

INSERT INTO externo_vinculo (contaId, pagadorId, cnpj, codCliente, razaoSocial, fantasia) VALUES
  (@conta, @pagador, '92345678000124', 50101, 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar'),
  (@conta, @pagador, '92345678000205', 50102, 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar - Centro'),
  (@conta, @pagador, '92345678000396', 50103, 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar - Trindade')
ON DUPLICATE KEY UPDATE
  pagadorId = VALUES(pagadorId),
  codCliente = VALUES(codCliente),
  razaoSocial = VALUES(razaoSocial),
  fantasia = VALUES(fantasia);

SELECT c.id, c.email, c.ativo, p.codPagador, p.situacao, COUNT(v.id) AS lojas
FROM externo_conta c
JOIN externo_pagador p ON p.contaId = c.id
LEFT JOIN externo_vinculo v ON v.pagadorId = p.id
WHERE c.email = 'cliente@opendesk.local'
GROUP BY c.id, c.email, c.ativo, p.codPagador, p.situacao;
