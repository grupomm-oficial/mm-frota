# Atualizacao de seguranca e estabilidade

Esta entrega modifica o aplicativo e as regras do Firestore em conjunto. Os arquivos locais nao publicam as regras automaticamente. Nao ative apenas uma das partes em producao.

## Comportamento

- As regras verificam campos adicionados, removidos e modificados. Usuarios comuns nao podem mudar o proprio papel, loja ou status de acesso.
- Rotas reservam veiculo e motorista na mesma transacao. Manutencoes reservam o veiculo. As regras verificam os vinculos do estado final, inclusive em gravacoes feitas fora da interface.
- Finalizar, cancelar e excluir uma operacao libera apenas os vinculos pertencentes a ela. Encerramentos repetidos sao recusados.
- Abastecimentos e conclusoes conferem o KM atual no servidor. O KM operacional nunca diminui, inclusive em correcoes administrativas de registros historicos. Uma correcao excepcional do hodometro deve ser planejada separadamente, com justificativa e verificacao dos historicos.
- Correcoes administrativas recusam formularios que ficaram desatualizados durante outra edicao. O historico em `auditLogs` guarda autor, horario do servidor e dados anteriores/posteriores de rotas, abastecimentos e manutencoes. Nem o administrador do aplicativo pode alterar ou apagar esses eventos pelas regras do cliente.
- Alteracoes de perfil, bloqueio e troca obrigatoria de senha atualizam a sessao pela assinatura do documento do usuario.
- Fechamentos gerenciais ficam restritos a administradores no banco. A resolucao de nomes de login continua usando leitura publica por nome conhecido em `usernames`; a listagem permanece proibida. Trocar esse fluxo exige uma futura camada de autenticacao no servidor.

## Preparacao dos dados existentes

Novos veiculos/motoristas ja recebem `operationsVersion: 1` e reservas vazias. Cadastros antigos precisam ser preparados antes da ativacao. O aplicativo recusa iniciar uma operacao com cadastro nao preparado.

O utilitario `scripts/prepare-fleet.mjs` le os dados, detecta veiculos/motoristas em mais de uma rota, sobreposicao de rota/manutencao, referencias ausentes e lojas divergentes. Preserva a maior quilometragem encontrada e vincula as operacoes abertas sem excluir historicos. Por padrao, apenas simula.

Rotas legadas ja abertas com motorista inativo ou de outra loja geram aviso e preservam a reserva existente, sem reativar, transferir motorista, alterar loja historica ou cancelar rota automaticamente. O inicio de novas rotas continua exigindo motorista ativo e da mesma loja. Quando a loja historica registrada na rota difere da loja atual do veiculo, somente o administrador pode encerrar essa rota com o KM real e auditoria; a loja historica nao muda. Loja historica ausente, vinculos inexistentes e reservas simultaneas continuam bloqueando a preparacao ate revisao.

1. Execute `npm ci` e as verificacoes abaixo.
2. Em uma janela sem lancamentos, faca backup do Firestore pelo procedimento da operacao. Configure credenciais administrativas por Application Default Credentials ou `GOOGLE_APPLICATION_CREDENTIALS` em um terminal local seguro.
3. Simule explicitamente no projeto desejado:

   ```powershell
   npm run prepare:fleet -- --project=grupomm-frota-69a09
   ```

4. Confira as mudancas e resolva todos os conflitos. Aplique apenas depois de revisar a simulacao:

   ```powershell
   npm run prepare:fleet -- --project=grupomm-frota-69a09 --apply
   ```

   A aplicacao salva uma copia JSON dos dados originais no diretorio atual, ignorada pelo Git, e verifica novamente se os dados mudaram antes de gravar. Guarde essa copia em local protegido. Mais de 450 cadastros a alterar exigem um plano de migracao por lotes; o utilitario interrompe sem aplicar.

5. Ainda na janela de manutencao, publique as regras e o aplicativo atualizado. O projeto deve ser indicado explicitamente ao publicar as regras:

   ```powershell
   firebase deploy --only firestore:rules --project grupomm-frota-69a09
   ```

6. Reabra o sistema com a nova versao. Confira login de administrador/responsavel, inicio/fim/cancelamento de rota, abastecimento, manutencao e bloqueio de usuario. Nao restaure a versao antiga da interface sem coordenar a compatibilidade com as novas regras.

## Verificacoes locais

Na entrega anterior foram aprovados 25 testes no emulador. A revisao de dezembro de 2026 amplia a cobertura e exige nova validacao conforme [roteiro de homologacao](homologacao.md); a aprovacao anterior nao substitui os novos testes. Nenhuma regra ou migracao foi aplicada ao projeto de producao nesta rodada.

Use Node.js 24, npm e Firebase CLI. O emulador precisa de Java; Java 21 e recomendado para a CLI atual. A execucao usa exclusivamente o projeto ficticio `demo-mm-frota`, porta 8085 e regras locais. Os testes recusam iniciar sem o emulador.

```powershell
npm run lint
npm run typecheck
npm test
npm audit
npm run build
```

Os testes exercitam as regras reais e as mesmas transacoes usadas pelas telas, incluindo concorrencia de veiculo/motorista, conflito com manutencao, KM, auditoria, edicoes obsoletas e planejamento da preparacao. A automacao do GitHub executa essas verificacoes sem credenciais de producao.

O override de `@grpc/grpc-js` mantem a serie 1.13 em um patch corrigido, porque o SDK do Firestore fixa uma versao anterior. Ele evita o downgrade de Firebase sugerido automaticamente pelo npm. Reavalie o override quando o SDK atualizar essa dependencia.

Este pacote nao ativa backup agendado nem monitoramento de producao. O fechamento mensal passa a ter revisoes imutaveis com snapshot, autor, data e justificativa; apenas o administrador pode criar uma nova revisao. Fechamentos legados sem snapshot nao podem ter detalhes antigos reconstruidos com garantia. O historico protege as revisoes contra alteracao pelo cliente, mas nao substitui backup, controles administrativos do projeto ou auditoria contabil externa. As novas regras ainda precisam ser verificadas no emulador.
