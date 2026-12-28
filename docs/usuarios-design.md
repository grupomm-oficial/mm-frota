# Usuários e identidade visual

A administração de usuários fica em `/admin/usuarios`, acessível pela área **Gerencial** e pela busca de páginas. O cadastro usa os dois perfis efetivamente suportados pelo sistema: administrador e responsável.

## Gestão de acessos

- Diretório atualizado em tempo real, com busca sem diferenciação de acentos, filtros por unidade/perfil/situação, ordenação e paginação.
- Cadastro com validação dos campos e reserva do nome de usuário em transação. A autenticação auxiliar usa sessão em memória e é encerrada ao concluir; o administrador continua conectado na sessão principal.
- Credenciais temporárias ficam disponíveis apenas no aviso do cadastro e podem ser reveladas ou copiadas pela pessoa que administra o sistema. Senhas não são gravadas no Firestore nem no histórico de auditoria.
- Edição com proteção contra alterações simultâneas. Mudanças no nome de usuário atualizam o vínculo de login atomicamente; o e-mail da autenticação permanece protegido neste formulário.
- Bloqueio, reativação e solicitação de troca de senha com confirmação. As operações de cadastro e alteração ficam registradas em `auditLogs`, com autor e horário do servidor.
- Recuperação por e-mail é solicitada ao Firebase somente após o administrador confirmar a ação na interface. O envio depende da configuração de Authentication e das condições do provedor; nenhum e-mail real foi enviado nos testes desta entrega.
- Painel de detalhes com dados da conta, perfil, datas registradas e veículos vinculados. Administradores continuam acessando toda a frota, mesmo sem vínculos individuais.
- O horário do último acesso é registrado a partir dos próximos logins. Contas antigas sem data mostram **Sem registro**, sem inferir que nunca foram utilizadas.

## Visual do sistema

O padrão mantém a marca do Grupo MM com navegação em azul profundo, dourado nas ações principais e na página selecionada e azul nos indicadores de apoio. O conteúdo usa superfícies claras ou azul escuro, conforme o tema escolhido. O padrão base fica em `styles/workspace.css`; o acabamento operacional, os formulários e as animações ficam em `styles/operations.css`.

O menu principal exibe **Rotas**, **Abastecimentos**, **Manutenções** e **Gerencial**, nesta ordem. Rotas é a página inicial, e o antigo `/dashboard` redireciona para `/rotas`. Cadastros, histórico, configurações e administração ficam em Gerencial. A busca de páginas continua disponível com **Ctrl + K**; Enter abre o primeiro resultado. No celular, a navegação inferior usa a mesma lista do menu lateral. Escolhas de tema já salvas continuam respeitadas.

As mudanças incluem foco visível, rótulos nos campos, estados por texto e ícone, navegação por teclado e link para saltar ao conteúdo principal.

## Ativação e validação

Publique o aplicativo e as regras de `firestore.rules` em conjunto. As regras agora exigem auditoria para cadastro/alterações administrativas de usuários, protegem o vínculo do nome de login e aceitam o registro de último acesso apenas com horário do servidor.

A preparação dos cadastros de frota da etapa anterior continua necessária se ainda não foi aplicada: veja [segurança e estabilidade](seguranca-estabilidade.md). Os novos campos de data dos usuários são opcionais para contas existentes; não há preenchimento retroativo de acessos.

Validação da gestão de acessos: 35 testes aprovados no emulador. Os testes exercitam permissões, nomes de usuário concorrentes, renomeação de login, edições obsoletas, bloqueio/reativação, horários e auditoria, além das operações de frota existentes.

A revisão visual foi conferida no navegador em desktop e celular, com busca, abertura do cadastro, painel de detalhes e navegação móvel. O formulário demonstrativo coube em 390 × 844 sem rolagem horizontal. Os modos claro e escuro também foram inspecionados. As capturas locais ficam em `artifacts/revisao-visual/`, fora do versionamento.

Durante `npm run dev`, `/preview/design` exibe o padrão com dados fictícios e sem gravação de contas. A rota exibe a página não encontrada fora do modo de desenvolvimento, conferida também com `next start`; a autenticação das telas reais continua obrigatória. A revisão passou em `npm run lint` e `npm run build`, incluindo TypeScript. Nenhuma alteração foi publicada automaticamente na produção.
