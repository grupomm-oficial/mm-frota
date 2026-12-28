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
- Testes atuais: 3 unitarios, 40 de regras/operacoes, 4 de integracao de autenticacao.
- O emulador e iniciado e encerrado pelo comando; precisa de acesso a rede
  para instalar a CLI e baixar os emuladores inicialmente.
- Em 28/12/2026, lint, TypeScript, os tres testes unitarios e o build passaram.
  A suite de emuladores nao foi executada nesta maquina: Java e CLI
  indisponiveis, instalacao pela rede bloqueada. A auditoria npm tambem nao concluiu por
  indisponibilidade do servico de rede. A aprovacao da suite
  completa, da auditoria atual, do teste de interface e do backup e obrigatoria.

## 2. Testar a interface

Em outro momento, sem a suite automatizada rodando:

```powershell
npm run homologacao
```

Abra http://127.0.0.1:3015/login. A tela deve mostrar que esta em homologacao.
Se nao mostrar, interrompa o teste imediatamente. Nao use `npm run dev`
para essa verificacao: ele usa a configuracao normal do aplicativo.

Todos os logins ficticios comecam com a mesma senha: `FrotaDemo2026!`.

| Login | Finalidade |
| --- | --- |
| admin.demo | Administrador |
| responsavel.demo | Responsavel da Loja Demo A |
| primeiro.demo | Troca de senha obrigatoria |
| bloqueado.demo | Usuario bloqueado |
| outra.loja.demo | Responsavel da Loja Demo B |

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
- [ ] Em dois navegadores/sessoes, tentar disputar o mesmo veiculo; apenas uma operacao deve vencer.
- [ ] Abastecimento e manutencao atualizam status e KM sem permitir regressao.
- [ ] Relatorios e historicos preservam a loja do registro e nao duplicam documentos.
- [ ] Encerrar mes com administrador; verificar revisao 1, totais, autor, data e PDF.
- [ ] Alterar um lancamento, atualizar o fechamento mediante justificativa e verificar revisao 2.
- [ ] Abrir revisao 1 novamente; valores e PDF devem continuar iguais aos registrados,
      sem recalcular a partir dos dados atuais. Confirmar que responsavel nao pode revisar fechamento.
- [ ] Validar telas em desktop e celular, estados vazios, erros, formularios e navegacao.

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

- Confirme o projeto e o responsavel pelo backup, com credenciais autorizadas.
- Faca uma exportacao gerenciada do Firestore para armazenamento privado e
  verifique sua conclusao; registre a data e o local seguro. Verifique tambem
  a estrategia de recuperacao do Firebase Authentication. Nao envie backups ao Git.
- Teste a restauracao em um projeto separado/autorizado, sem sobrescrever producao.
- Execute somente a simulacao descrita em [seguranca-estabilidade.md](seguranca-estabilidade.md)
  e revise conflitos. Nenhuma migracao real foi executada durante esta revisao.
- Planeje uma janela de manutencao para a migracao e publicacao coordenada
  das regras e do aplicativo, apenas depois da aprovacao da homologacao.
- Confirmar backup, restauracao, ausencia de conflitos, CI e checklist de
  aceite antes de solicitar autorizacao final para publicar.

Nao publicar se houver uma etapa pendente ou com falha.
