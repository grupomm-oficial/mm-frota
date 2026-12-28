# Revisao de estabilidade - dezembro de 2026

## Correcoes desta rodada

- Cadastros novos usam KM zero quando o campo fica vazio. As regras exigem um KM numerico em novos veiculos e normalizam o KM nulo/ausente dos cadastros legados na primeira operacao; o hodometro continua monotonicamente crescente.
- Consultas de rotas, abastecimentos, manutencoes e relatorios combinam os veiculos vinculados com os lancamentos de autoria do usuario, sem duplicar documentos. Perder o vinculo nao elimina o historico proprio, nem libera novas gravacoes no veiculo.
- Custos e distancias de cada loja usam a loja registrada no lancamento; apenas registros antigos sem loja recorrem ao cadastro atual. Correcoes administrativas preservam o vinculo historico de veiculo e loja.
- A lista para iniciar rota exige motorista ativo e sem reserva. As reservas locais acompanham inicio, encerramento, cancelamento, exclusao e substituicao; a transacao continua sendo a verificacao final.
- Rotas finalizadas usam o encerramento, canceladas usam a data do cancelamento (com fallback para datas antigas), e rotas abertas usam a saida. Historico, detalhes do veiculo e relatorios compartilham a mesma funcao de referencia.
- O ESLint ignora apenas os artefatos gerados localmente, sem desativar as regras do aplicativo.
- O build usa Webpack, alternativa suportada pelo Next.js 16.4, apos falha interna do Turbopack nesta maquina.

## Validacao antes da publicacao

1. Executar em sequencia: npm run lint, npm run typecheck, npm run test:unit, npm test e npm run build.
2. Os tres testes unitarios de relatorios podem ser executados sem emulador. Os testes de seguranca e concorrencia exigem Java e Firebase CLI; somente o projeto ficticio demo-mm-frota deve ser usado.
3. Em um ambiente de homologacao, testar login de administrador e responsavel, cadastro, inicio/fim/cancelamento de rota, abastecimento, manutencao, permissao de historico, relatorios, recuperacao de senha e PDF em desktop e celular.
4. Revisar a preparacao dos dados e backup conforme seguranca-estabilidade.md; publicar aplicativo e regras do Firestore em conjunto apenas apos autorizacao.
5. A politica aprovada permite ao administrador atualizar o fechamento criando nova revisao, sem alterar as anteriores. Cada revisao guarda o snapshot, autor, data e justificativa. Fechamentos legados sem snapshot sao identificados e nao devem ser tratados como documentos historicos imutaveis. Validar a criacao, revisao, consulta e PDF em homologacao.

Nenhum dado real, regra em producao ou deploy foi alterado nesta rodada.

O ambiente de homologacao preparado usa Auth/Firestore locais e usuarios ficticios; consulte [o roteiro completo](homologacao.md).
