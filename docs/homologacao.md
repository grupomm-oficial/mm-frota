# Roteiro de homologacao — MM Frota

## 1. Preparacao no Windows

Este ambiente usa apenas dados ficticios e os emuladores locais de Auth e Firestore.
Nao e necessario fazer login na conta Firebase de producao. Nao use credenciais
reais neste ambiente. Instale Node.js 24 e Java 21 (por exemplo, Eclipse Temurin);
abra um novo PowerShell normal apos a instalacao.

Na pasta do repositorio:

```powershell
node --version
java -version
npm ci
npx -y firebase-tools@15.34.1 --version
npm run check:release
```

A verificacao completa executa lint, TypeScript, todos os testes, auditoria de
dependencias e build; qualquer etapa com erro impede a aprovacao. Para executar
somente os testes de relatorios, use `npm run test:unit`. Para executar a suite
completa sem as outras verificacoes, use `npm test`.

- Auth local: 127.0.0.1:9099.
- Firestore local: 127.0.0.1:8085.
- Projeto ficticio: demo-mm-frota.
- Suite atual: 10 unitarios, 41 de regras/operacoes, 4 de integracao de autenticacao (55 no total).
- O emulador e iniciado e encerrado pelo comando; precisa de acesso a rede
  para instalar a CLI e baixar os emuladores inicialmente.
- Em 28/12/2026, o GitHub Actions aprovou lint, TypeScript e os 47 testes (3 unitarios, 40 de regras/operacoes e 4 de autenticacao). A primeira auditoria encontrou 19 vulnerabilidades; uma atualizacao do lockfile sem --force retornou zero. A nova suite completa, o teste de interface e o backup ainda precisam ser confirmados antes de publicar.

## 2. Testar a interface

Em outro momento, sem a suite automatizada rodando:

```powershell
npm run homologacao
```

Abra http://127.0.0.1:3015/login. A tela deve mostrar que esta em homologacao.
Se nao mostrar, interrompa o teste imediatamente. Nao use `npm run dev`
para essa verificacao: ele usa a configuracao normal do aplicativo.

O comando de homologacao apresenta no terminal os acessos ficticios do emulador.
Use exclusivamente os acessos exibidos nessa execucao, com os perfis de
administrador, responsavel da Loja Demo A, primeiro acesso com troca obrigatoria
de senha, usuario bloqueado e responsavel da Loja Demo B. Nao copie credenciais
para esta documentacao nem use senhas da producao.

Os dados de exemplo incluem dois veiculos, motoristas ativos e um inativo.
O reinicio do ambiente recria os exemplos. Encerre o terminal com Ctrl+C
quando terminar.

### Checklist de aceite manual

- [ ] Login com administrador e responsavel; senha errada recusada.
- [ ] Usuario bloqueado nao acessa o painel; primeiro acesso exige troca de senha.
- [ ] Usuario comum nao abre paginas administrativas nem ve dados da outra loja.
- [ ] Criar veiculo sem KM inicial; resultado e KM 0.
- [ ] Motorista inativo ou ja reservado nao pode iniciar outra rota.
- [ ] Iniciar, finalizar e cancelar rota; veiculo e motorista sao liberados corretamente.
- [ ] Na finalizacao: revisar KM, destino, distancia e media historica; confirmar com aviso sem caixa de selecao; corrigir sem perder os campos; simular KM invalido e conexao indisponivel.
- [ ] Clicar rapidamente duas vezes em salvar; conferir apenas um lancamento e um evento de auditoria. Em caso de falha de rede, consultar o historico antes de reenviar.
- [ ] Em dois navegadores/sessoes, tentar disputar o mesmo veiculo; apenas uma operacao deve vencer.
- [ ] Abastecimento e manutencao atualizam status e KM sem permitir regressao.
- [ ] Relatorios e historicos preservam a loja do registro e nao duplicam documentos.
- [ ] Encerrar mes com administrador; verificar revisao 1, totais, autor, data e PDF.
- [ ] Alterar um lancamento, atualizar o fechamento mediante justificativa e verificar revisao 2.
- [ ] Abrir revisao 1 novamente; valores e PDF devem continuar iguais aos registrados,
      sem recalcular a partir dos dados atuais. Confirmar que responsavel nao pode revisar fechamento.
- [ ] Validar telas em desktop e celular, estados vazios, erros, formularios e navegacao.
- [ ] Realizar um piloto em ambiente isolado com pelo menos um administrador e dois colaboradores habituais; registrar erros e dificuldades. Nao usar dados pessoais/reais no teste.

## 3. Branch de homologacao e automacao

O repositorio remoto e publico. Nao envie senhas, credenciais de servico,
arquivos de ambiente, backups, capturas com dados reais ou informacoes pessoais.
A branch de homologacao deve conter apenas as alteracoes revisadas.
A main e o ambiente de producao nao devem ser alterados nesta etapa.

Quem tiver permissao de escrita pode executar, na raiz do repositorio:

```powershell
git status --short
git switch -c homologacao/mm-frota-20261228
```

Revise os arquivos modificados e nao rastreados, inclusive a lista de arquivos
a publicar. Adicione ao Git apenas arquivos de codigo, configuracao e
documentacao revisados; confira `git diff --cached` antes de:

```powershell
git commit -m "Corrige estabilidade e prepara homologacao da frota"
git push -u origin homologacao/mm-frota-20261228
```

A automacao `.github/workflows/security-checks.yml` sera acionada no push e
nos pull requests. Confirme todas as etapas com sucesso. Uma integracao
Vercel existente pode criar uma previa; verifique que ela nao aponta para
dados de producao antes de fazer testes. Nao mescle na main nesta etapa.

## 4. Backup e preparacao para producao (nao executar durante homologacao)

O procedimento detalhado, incluindo o ensaio automatizado de exportação e restauração
fictícia, está em [Backup e recuperação](backup-e-restauracao.md).

- Confirme o projeto e o responsavel pelo backup, com credenciais autorizadas.
- Faca uma exportacao gerenciada do Firestore para armazenamento privado e
  verifique sua conclusao; registre a data e o local seguro. Verifique tambem
  a estrategia de recuperacao do Firebase Authentication. Nao envie backups ao Git.
- Teste a restauracao em um projeto separado/autorizado, sem sobrescrever producao.
- Execute somente a simulacao descrita em [seguranca-estabilidade.md](seguranca-estabilidade.md)
  e revise conflitos. Nenhuma migracao real foi executada durante esta revisao.
- Planeje uma janela de manutencao para a migracao e publicacao coordenada
  das regras e do aplicativo, apenas depois da aprovacao da homologacao.
- Registre o commit e o deploy anterior, as regras anteriores e o ponto de recuperação. Se houver falha crítica, suspenda novos lançamentos, preserve os registros criados após a mudança e coordene a reversão de aplicativo e regras. Nunca restaure a base inteira sobre produção sem reconciliação e autorização explícita.
- Confirmar backup, restauracao, ausencia de conflitos, CI e checklist de
  aceite antes de solicitar autorizacao final para publicar.

Nao publicar se houver uma etapa pendente ou com falha.
