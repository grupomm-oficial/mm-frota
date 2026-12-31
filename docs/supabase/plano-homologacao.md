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

### Integração de leitura (relatórios)

O rascunho `report-api-draft.sql` cria um schema de API separado (`mm_frota_api`) com uma única função de leitura, `read_report_bundle`. Ela usa `SECURITY INVOKER`, as regras RLS já testadas e a identidade do token, não um UID ou papel informado pelo cliente. Retorna um snapshot consistente para veículos, rotas, abastecimentos e manutenções, sem nomes de login, arquivo bruto, senhas ou auditoria. O limite de 20 mil registros por conjunto falha explicitamente se excedido; não publica relatórios parciais. A camada `lib/supabase-report-homologation.ts` converte os campos para os tipos de `lib/reporting.ts`, reutiliza o cálculo existente, preserva a loja e identificação históricas, valida os dados e rejeita respostas com identidade diferente ou sessão encerrada. Não substitui valores históricos ausentes pelos atuais: sinaliza a necessidade de revisão da projeção.

O transporte de homologação aceita apenas `http://127.0.0.1:3099`, somente em modo não produtivo e com tokens de fixture (emissor `https://fixture.invalid`, audiência `fixture`); não permite enviar tokens Firebase reais para esse gateway. Não há importação desse módulo pelas telas atuais. A CI prepara PostgREST descartável com apenas o schema de API, assina JWTs sintéticos com uma chave exclusiva de testes e verifica a comunicação HTTP, RLS, identidade, erros de transporte e totais do relatório. Isso ainda não é uma integração hospedada do Supabase nem validação de tokens reais. Nenhuma claim Firebase foi modificada e não são necessários segredos da produção.

Antes de ativar a aplicação: concluir projeção integral do arquivo tipado, preservar perfis e campos legados (inclusive troca obrigatória de senha), implementar transações de escrita e auditoria, completar adapters de telas/cadastros/fechamentos, testar integração de autenticação Firebase com um Supabase dedicado e validar equivalência do backup real. A interface aprovada permanecerá inalterada; nenhuma escrita deve ser encaminhada a dois bancos simultaneamente.

O provedor Firebase Auth permanece do lado da identidade; o PostgreSQL passa a guardar os dados operacionais posteriormente. Não copiar senhas nem recriar contas. O Supabase suporta Firebase como provedor externo. Os UIDs Firebase são texto, não UUID; projetar associação com `auth.jwt()->>'sub'`, após validar emissor/audiência e integração configurada, e não converter IDs silenciosamente via `auth.uid()`. Não usar metadados editáveis pelo usuário para autorização. Papéis de negócio e escopo vêm de perfis protegidos, com verificação de conta ativa no banco. A integração hospedada requer custom claim `role: authenticated`; isso altera identidade e exige teste em provedores/contas fictícias e aprovação específica antes de qualquer mudança nos usuários reais. Não substituir claims existentes. Usar token Firebase atual, nunca chave de serviço no navegador. Não habilitar integração real durante homologação local.

## Portões de validação

### Operações transacionais (rascunho em homologação)

`write-api-draft.sql` e `lib/supabase-write-homologation.ts` implementam início, encerramento, cancelamento e observações de rotas; criação de abastecimentos; início e conclusão de manutenções; preparação, gravação e leitura de versões de fechamento mensal. Cada comando valida identidade, vínculo, estado e campos no banco, grava auditoria e recibo de idempotência na mesma transação. O papel de escrita é privado, sem login e sem bypass de RLS; o cliente não ganha permissões de escrita nas tabelas. Um bloqueio transacional global serializa os comandos do protótipo, além dos índices únicos de reserva. O identificador de requisição precisa ser mantido caso a resposta de rede seja perdida. O fechamento congela dados de origem da competência (fuso America/Sao_Paulo), sem confiar em totais enviados pelo navegador, e exige revisão esperada e SHA-256 do conteúdo revisado. Versões legadas continuam imutáveis. O adaptador permanece restrito a tokens fictícios e ao gateway local; nenhuma tela operacional foi conectada.

O arquivo `write-integration.test.ts` verifica o ciclo operacional por HTTP, inclusive concorrência, idempotência, invalidação da conferência e atualização de fechamento, e `write-api-verify.sql` confere registros, quilometragem, auditoria e permissões diretamente no PostgreSQL. Ainda faltam correções administrativas gerais, semântica segura de exclusão/arquivamento, CRUD de cadastros, apresentação de versões de fechamento no layout existente, projeção íntegra do backup real e validação de autenticação real. Não autoriza publicação.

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


### Previa isolada da interface e cadastros

A rota local /preview/supabase reutiliza os componentes e a identidade visual do MM Frota. Ela conecta painel, rotas, abastecimentos, manutencoes, veiculos, motoristas e relatorios/fechamentos ao gateway PostgREST ficticio (127.0.0.1:3099), com perfil administrador ou colaborador. O diretorio de usuarios e somente leitura e nao inclui logins nem senhas. Nenhuma pagina oficial troca de banco. O SQL catalog-api-draft.sql protege cadastro, edicao e inativacao com revisoes, reserva de veiculo/motorista, RLS, auditoria e recibos; nao permite apagar historicos. A CI cria a base descartavel, aplica o SQL e testa as chamadas HTTP com tokens sinteticos.

Para abrir a previa, primeiro inicie localmente uma copia descartavel dos servicos e fixtures definidos em .github/workflows/supabase-homologacao.yml (PostgreSQL 17 e PostgREST v16.8, porta local 3099; nenhum projeto remoto). Em um terminal PowerShell separado, execute:

```powershell
$env:MM_FROTA_SUPABASE_PREVIEW="1"
$env:NEXT_PUBLIC_MM_FROTA_EMULATOR="1"
$env:MM_FROTA_FIXTURE_JWT_SECRET="fixture-only-ci-secret-never-use-in-production-2026"
npm run dev -- --hostname 127.0.0.1 --port 3017
```

Abra http://127.0.0.1:3017/preview/supabase. A rota fica desativada em build de producao. A previa usa somente dados inventados, tokens de curta duracao e nao tem fallback para Firebase real. O modo colaborador usa ?perfil=colaborador. A homologacao da interface em navegador, administracao de contas/lojas, correcoes historicas, projecao integral e teste de identidade Firebase real continuam sendo portoes de liberacao.

### Ensaio privado do backup real (31/12/2026)

O comando SIMULAR-MIGRACAO-SUPABASE.cmd abre a copia criptografada mais recente
no Windows, com senha oculta. A rotina somente le o arquivo local; nao chama
Firebase, Supabase, GitHub ou Vercel. O comprovante SHA-256 da restauracao
anterior e confrontado com o arquivo efetivamente aberto. O backup continua
intacto e nunca e exportado em texto claro. O relatorio local ignorado pelo Git
.mm-frota-supabase-preflight.json contem somente contagens, codigos de revisao,
data da copia e hash do envelope criptografado.

O projecao plan separa cada caminho original em projetado, revisao obrigatoria
ou arquivo apenas. Campos originais e subcolecoes ficam no arquivo tipado;
nenhum dado e substituido por dados atuais. Verifica vinculos, status,
quilometragem, datas, versoes mensais e indices de login. IDs ausentes,
valores incompatíveis e conflitos nao sao corrigidos automaticamente. Lojas
legadas derivadas de identificadores textuais e valores padrao de compatibilidade
devem ser revisados. O campo must_change_password e conservado no modelo
relacional; nenhum hash ou senha e copiado. Os clientes continuam autenticando
exclusivamente no Firebase ate validacao posterior da integracao de identidade.

Esta conferencia e em memoria, nao uma importacao real. O teste
projection-plan.test.mjs em CI aplica uma amostra exclusivamente ficticia nas
tabelas PostgreSQL vazias, confere os registros e arquivo por leitura,
valida as restricoes e executa ROLLBACK. Nao envia backup real, dados pessoais,
segredos ou resultados de inventario para CI. A proxima etapa exige PostgreSQL
local dedicado, descartavel e protegido (nao usar os outros projetos da
organizacao), com protecao dos logs e rede. A importacao do backup privado
e a comparacao dos relatorios reais ainda sao portoes de liberacao.

Caso o backup nao inclua Firebase Authentication, a existencia das contas
e o sucesso dos logins reais nao podem ser confirmados pelo arquivo.
Nao exportar senhas, nao redefinir contas nem alterar claims nesta fase.
Como a equipe pode continuar lancando dados, este ensaio nao comprova que o
backup ainda representa a base atual; nova copia e reconciliacao imediatamente
antes da troca continuam obrigatorias.

### Compatibilidade de registros legados (segunda rodada)

O projetor aceita datas datetime-local dos formularios antigos (ano >= 2020,
horario de Brasilia, -03:00) sem alterar a representacao original no arquivo.
Datas invalidas e fusos historicos ambiguos continuam em revisao. Referencias
historicas a veiculos, motoristas ou responsaveis ausentes sao conservadas em
colunas separadas, sem criar cadastros ficticios ou vinculos de autorizacao;
uma operacao aberta nao pode usar essas colunas. O cancelamento antigo sem
data/motivo e marcado explicitamente, sem inventar valores. Novos cancelamentos
continuam obrigados a fornecer os dois campos. O indice de login orfao fica
em uma tabela privada bloqueada, sem acesso por clientes. Fechamentos anteriores
ao sistema de versoes ficam em uma tabela imutavel, com os totais originais e
snapshot tipado, sem recalcular ou inventar uma revisao. A leitura de resumo
legado e restrita a administradores; a tela de consulta dos fechamentos
legados e a validacao de contas reais ainda precisam ser concluidas.

O relatorio local inclui os motivos de revisao ainda pendentes, classificacoes
de compatibilidade, formatos e existencia de referencias por contagem, sem
nomes, caminhos ou IDs reais. A CI testa amostras ficticias das formas antigas
e suas restricoes. Reexecute SIMULAR-MIGRACAO-SUPABASE.cmd com a copia privada
para comparar a versao legacy-2 ao resultado anterior. Nenhuma mudanca e
aplicada aos documentos originais e nenhuma liberacao e autorizada.

### Ultima excecao de formato do indice de login (legacy-3)

A segunda leitura privada encontrou um indice de login com e-mail mas sem
userId ou uid. O esquema privado agora aceita source_user_id nulo somente
quando a causa registrada e UID_NOT_RECORDED. O registro e o conteudo original
continuam preservados, sem deduzir UID por e-mail ou criar uma permissao.
O login atual consulta o indice Firebase por e-mail e autentica no Firebase;
esse fluxo permanece intacto. Antes de desativar o indice antigo, verificar
se esse alias e usado e se o UID autenticado corresponde a um perfil ativo.
A classificacao de compatibilidade de dados nao equivale a validar o login.

### Importacao real local e verificacao relacional

Instale PostgreSQL 17 para Windows (servidor e ferramentas de linha de comando).
O script IMPORTAR-SUPABASE-LOCAL.cmd detecta a instalacao em Program Files
ou PATH, seleciona o backup previamente conferido na versao legacy-3 e
solicita a senha oculta. Nao usa conexoes de ambiente, o servidor padrao,
projetos Supabase hospedados ou credenciais da producao. Cria uma instancia
transitoria PostgreSQL 17 em subpasta privada do TEMP (ACL do usuario e
SYSTEM, senha aleatoria SCRAM, porta aleatoria em 127.0.0.1). Os dados ficam
em claro apenas nos arquivos privados da instancia enquanto o ensaio roda;
nao os use se a seguranca do computador/disco nao for adequada. O script
encerra a instancia e remove exclusivamente a pasta que criou. A exclusao
normal nao equivale a apagamento forense; caso haja falha de encerramento,
a pasta privada permanece para limpeza controlada. O backup criptografado
original nunca e apagado.

O importador exige o hash do backup validado, zero incompatibilidades,
banco isolado vazio, grava o arquivo tipado e a projecao em transacao,
confere todos os campos e confirma o commit. Reconecta em outro processo,
rele os registros, hashes e disposicoes, compara novamente e testa a API
de leitura com perfis sinteticos em transacoes revertidas; nenhuma identidade
de teste persiste. O comparador usa o motor original de relatorios para
conferir o escopo de cada perfil e 13 metricas mensais, sem substituir os
valores historicos dos fechamentos. O relatorio local ignorado pelo Git
.mm-frota-supabase-import.json contem apenas resultados agregados. A CI
reproduz o commit, reconexao, comparacao e RLS com dados ficticios em um
banco descartavel. A criacao da instancia privada Windows precisa ser
validada na propria maquina.

Se autorizado no comando, a consulta ao Firebase Authentication e somente
de leitura: compara UID, e-mail, estado de acesso, indices e o alias sem
UID com os perfis do backup, sem guardar hash de senha, redefinir credenciais
ou fazer login. Nao comprova senhas, tokens reais ou autentificacao futura
no Supabase. Conservar o resolver de logins e Firebase Authentication ate
validacao de identidade real. Nenhuma leitura Firestore e realizada neste
ensaio. O backup de 29/12 apenas confirma a copia dessa data; nova copia
e reconciliacao na janela de corte continuam obrigatorias.
