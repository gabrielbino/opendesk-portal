SET NAMES utf8mb4;
-- ============================================================================
-- OpenDesk — seed do banco do PORTAL (idempotente). Roda DEPOIS de schema.sql.
-- No docker-compose o MySQL usa MYSQL_DATABASE=opendesk, então o banco padrão já
-- é `opendesk` (não precisa de USE). Para rodar à mão: mysql ... opendesk < seed.sql
-- ============================================================================

-- ── Linhas-padrão de configuração (singletons e parâmetros) ──
-- Geradas pelas migrações server/scripts/*/apply-schema.mjs num banco vazio; o app faz UPDATE
-- nessas linhas e, sem elas, a tela fica "vazia".
INSERT IGNORE INTO `gn_classificacao_alerta` (`id`, `ativo`, `destinoIds`, `diasSemana`, `horaInicio`, `horaFim`, `intervaloMin`, `avisarFornecedores`, `avisarCuradoria`, `avisarResolvido`, `avisadoEm`, `ultimoEnvioEm`, `ultimoEnvioQtd`, `atualizadoPor`, `atualizadoEm`) VALUES (1,0,'[]','[1, 2, 3, 4, 5]',8,18,30,1,0,1,NULL,NULL,NULL,NULL,'2026-12-08 17:07:21');
INSERT IGNORE INTO `monarq_alerta_tela_config` (`id`, `ativo`, `destinatarioIds`, `updatedAt`) VALUES (1,1,'[]','2026-12-08 17:07:22');
INSERT IGNORE INTO `monarq_backup_config` (`id`, `extensoesZip`, `manterDias`, `manterUnidade`, `retencaoZipMeses`, `caminhosExtras`, `ultimoCorte`, `ultimaExecucaoEm`, `ultimoOk`, `ultimoResumo`, `ultimoErros`, `updatedAt`) VALUES (1,'[\"._rm\"]',5,'uteis',12,NULL,NULL,NULL,NULL,NULL,NULL,'2026-12-08 17:07:22');
INSERT IGNORE INTO `monarq_coletor` (`id`, `online`, `ultimoHeartbeat`, `versao`, `updatedAt`) VALUES (1,0,NULL,NULL,'2026-12-08 17:07:22');
INSERT IGNORE INTO `monarq_resumo_config` (`id`, `ativo`, `hora`, `minuto`, `diasSemana`, `incluirPedidos`, `incluirListas`, `destinoIds`, `diaRef`, `ultimoEnvioEm`, `ultimoOk`, `ultimoDetalhe`, `updatedAt`) VALUES (1,0,21,0,'[1, 2, 3, 4, 5]',1,1,NULL,NULL,NULL,NULL,NULL,'2026-12-08 17:07:22');
INSERT IGNORE INTO `monarq_wa_conta` (`id`, `nome`, `status`, `qrDataUrl`, `qrTs`, `grupos`, `online`, `ultimoHeartbeat`, `logoutSolicitado`, `ativo`, `createdAt`, `updatedAt`) VALUES ('monitor','Monitor de Integrações','aguardando_qr',NULL,NULL,NULL,0,NULL,0,1,'2026-12-08 17:07:22','2026-12-08 17:07:22');
INSERT IGNORE INTO `parcial_estado` (`id`, `status`, `pausado`, `grupo`, `cron`, `horaInicio`, `horaFim`, `medias`, `horariosPadrao`, `forcarEnvio`, `ultimoEnvio`, `proximoEnvio`, `botOnline`, `ultimoHeartbeat`, `createdAt`, `updatedAt`) VALUES (1,'iniciando',0,'SC - OPENDESK COMERCIAL','0 7-19 * * 1-5',7,19,'{\"GVSC NORTE\": 50000, \"GVSC OESTE\": 55000, \"GVSC CAPITAL\": 80000, \"GV KEY ACCOUNT\": 130000}','[11, 13, 15, 17, 19, 20]',0,NULL,NULL,0,NULL,'2026-12-08 17:07:22','2026-12-08 17:07:22');
INSERT IGNORE INTO `parcial_imagem` (`id`, `mimeType`, `base64`, `geradoEm`, `updatedAt`) VALUES (1,'image/png',NULL,NULL,'2026-12-08 17:07:22');
INSERT IGNORE INTO `parcial_qr` (`id`, `dataUrl`, `ts`, `updatedAt`) VALUES (1,NULL,NULL,'2026-12-08 17:07:22');
INSERT IGNORE INTO `relatorios_cadastro_fiscal_alerta` (`id`, `ativo`, `destinoIds`, `diasSemana`, `horaInicio`, `horaFim`, `ultimaHoraEnviada`, `ultimoEnvioEm`, `ultimoEnvioQtd`, `atualizadoPor`, `atualizadoEm`) VALUES (1,1,'[]','[1, 2, 3, 4, 5]',8,18,NULL,NULL,NULL,NULL,'2026-12-08 17:07:23');
INSERT IGNORE INTO `sys_backup_remoto` (`id`, `ultimaExecucaoEm`, `ultimoSucessoEm`, `ultimaCopia`, `ultimaCopiaBytes`, `totalCopias`, `usoBytes`, `faixaAvisada`, `atrasoAvisadoEm`, `ultimoErro`) VALUES (1,NULL,NULL,NULL,NULL,0,0,0,NULL,NULL);
INSERT IGNORE INTO `sys_parametros` (`id`, `chave`, `valor`, `tipo`, `modulo`, `descricao`, `updatedBy`, `updatedAt`, `createdAt`) VALUES (1,'PORTAL_CLIENTE_WHATSAPP','','string','portal_cliente','WhatsApp de atendimento do Portal do Cliente, com DDD (ex.: (48) 99999-1234). Vazio = sem link, a tela mostra \"Fale com seu representante\"','seed','2026-12-08 17:07:21','2026-12-08 17:07:21'),(2,'PESCADOR_MC_VAR_COMISSAO','','string','pescador','MC · Comissão (fração; 0.04 = 4%). Vazio = a comissão de cada produto, da tabela do vendedor','seed','2026-12-08 17:07:23','2026-12-08 17:07:23'),(3,'PESCADOR_HIST_TOLERANCIA','0.01','number','pescador','Histórico · Diferença em R$ por unidade a partir da qual a venda conta como fora da política (acima deste valor)','seed','2026-12-08 17:07:23','2026-12-08 17:07:23');

-- ── Admin de demonstração (login: admin@opendesk.local / admin123) ──
-- Hash bcrypt de "admin123" (custo 10). Troque a senha após o primeiro acesso.
INSERT IGNORE INTO `sys_usuarios`
  (`name`, `email`, `passwordHash`, `loginMethod`, `role`, `enabled`, `permissions`)
VALUES
  ('Administrador Demo', 'admin@opendesk.local',
   '$2b$10$Zn0drd1imIYq9GR8z8AOQOYZpoXCnyzTS6911yYTo9pp9DamLRP32',
   'internal', 'admin', 1, '[]');

-- ── Departamentos de exemplo ──
INSERT IGNORE INTO `sys_departamentos` (`name`) VALUES
  ('Tecnologia'), ('Suporte'), ('Comercial'), ('Financeiro'), ('Operações');
