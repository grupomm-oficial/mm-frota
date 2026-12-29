# MM Frota — migração de Firestore para PostgreSQL/Supabase

## Escopo e isolamento

Esta branch parte da versão de homologação Firebase aprovada. Não altera produção, autenticação existente, regras Firestore ou variáveis Vercel. Não requer criar, pausar ou usar nenhum projeto Supabase hospedado. A primeira etapa roda apenas com documentos fictícios em Node e PostgreSQL descartável. Não carregar backups reais, credenciais, hashes de senha ou dados pessoais no GitHub ou na CI. Nenhuma importação real foi autorizada para projetos hospedados nesta etapa.

## Estratégia de dados

1. Arquivo privado de importação: cada documento fica identificado pelo caminho completo, ID original e caminho do pai. Valores mantêm os tipos de origem de forma explícita. O manifesto inclui contagens por coleção e SHA-256 determinístico do conteúdo. Coleções não mapeadas são sinalizadas e mantidas; nunca descartadas. Subcoleções podem ter pais ausentes: não criar registros fictícios para preencher histórico.
2. Projeção relacional (a implementar após inventário privado): `users` (UID Firebase textual), `stores` (chaves legadas ou catálogo), `vehicles`, `drivers`, `routes`, `fuelings`, `maintenances`, `monthlySummaries` e revisões, `auditLogs`. Preservar chaves originais, histórico de loja e responsável e todos os campos; vincular registros após analisar inconsistências legadas — não coagir vínculos ausentes nem alterar histórico automaticamente. Índices para responsáveis, loja, veículo, data e estado. Usar tipos financeiros exatos e timestamps com timezone; preservar precisão original no arquivo tipado. Arquivo de importação é privado, não substitui as tabelas operacionais.
3. Rotas/abastecimentos/manutenções exigem transações PostgreSQL, bloqueios de linha/índices de unicidade para operações abertas, validação de KM monotônico e auditoria na mesma transação. Fechamento mantém revisões imutáveis e atualização administrativa com histórico. Precisamos reproduzir os 57 testes Firebase e adicionar concorrência real, cancelamento, histórico legado, relatórios e autorização por loja/responsável. Não permitir exclusão em cascata dos históricos.

## Autenticação: conservar Firebase Auth na primeira fase

### Estrutura operacional em homologação

Os arquivos `operational-schema-draft.sql` e `operational-schema-test.sql` adicionam 16 tabelas (incluindo catálogo, perfis, vínculos, identidade, índice de login privado, operações, rotas, abastecimentos, manutenções, fechamento, versões, auditoria e controle da projeção). O arquivo tipado continua sendo a fonte integral de todos os campos originais. A tabela de disposições evita tratar documentos não projetados como migrados. A projeção real e a conferência de cada campo ainda não foram implementadas; valores históricos incompatíveis não serão preenchidos ou descartados automaticamente.

Uma reserva comum para rota/manutenção usa índices únicos parciais por veículo e motorista; a CI testa conflitos em sessões PostgreSQL distintas. KM percorrido é calculado pelo banco; versões mensais e auditoria são protegidas contra reescrita. RLS usa UID textual e autoridade interna, com configuração de emissor/audiência inicialmente vazia. Nenhum cliente pode escrever diretamente; a listagem de logins permanece privada. As políticas de leitura refletem o escopo do Firestore (inclusive leitura de motoristas pelos usuários ativos). A CI simula JWT, não valida assinatura de token real. Os procedimentos transacionais de escrita, bloqueios de odômetro entre operações, auditoria na mesma transação, autorização de edição histórica e APIs ainda precisam ser implementados e testados. O schema não deve ser exposto à Data API nesta fase.

O pipeline executa o arquivo privado, o modelo operacional e os testes de concorrência com dados inteiramente fictícios; não depende de nenhum projeto Supabase hospedado.

O provedor Firebase Auth permanece do lado da identidade; o PostgreSQL passa a guardar os dados operacionais posteriormente. Não copiar senhas nem recriar contas. O Supabase suporta Firebase como provedor externo. Os UIDs Firebase são texto, não UUID; projetar associação com `auth.jwt()->>'sub'`, após validar emissor/audiência e integração configurada, e não converter IDs silenciosamente via `auth.uid()`. Não usar metadados editáveis pelo usuário para autorização. Papéis de negócio e escopo vêm de perfis protegidos, com verificação de conta ativa no banco. A integração hospedada requer custom claim `role: authenticated`; isso altera identidade e exige teste em provedores/contas fictícias e aprovação específica antes de qualquer mudança nos usuários reais. Não substituir claims existentes. Usar token Firebase atual, nunca chave de serviço no navegador. Não habilitar integração real durante homologação local.

## Portões de validação

- [ ] Contrato tipado e teste de arquivo privado em PostgreSQL descartável.
- [ ] Inventário privado de campos, relações e exceções reais, sem dados no repositório.
- [ ] Migrações SQL versionadas, tabelas operacionais e APIs; RLS e grants explícitos, acesso negado por padrão; testes com perfis fictícios, acesso cruzado e sem sessão.
- [ ] Adapter de acesso ao banco em branch separada; login, sessão e operações mantêm os mesmos fluxos. Nenhuma mudança no runtime Firebase nesta etapa.
- [ ] Conferência de contagens, chaves, valores e relatórios do backup real em ambiente privado autorizado; simulação da importação, sem sobrescrever produção.
- [ ] Teste dos logins existentes, funções e senhas preservadas sem copiar credenciais.
- [ ] Janela de manutenção com cópia atualizada e validação final, reversão testada e decisão explícita do responsável. Não excluir o Firebase, mesclar a main ou publicar antes dos portões.

## Rodar a primeira etapa

`node --test scripts/supabase/migration-contract.test.mjs`

O SQL em `archive-schema-draft.sql` não é uma migração final do Supabase; roda em banco descartável com papéis fictícios `anon`, `authenticated` e `service_role`. A CI verifica o contrato e o SQL, sem segredos ou dados reais. Depois que o ambiente Supabase local estiver disponível, usar o CLI suportado para gerar migrações e executar os advisors e testes de RLS do ambiente real. A aplicação permanece no Firebase até uma liberação coordenada.

Referências: [Firebase Auth com Supabase](https://supabase.com/docs/guides/auth/third-party/firebase-auth), [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security), [Migração do Firestore](https://supabase.com/kb/guides/migrate-from-firestore-data).

