# Operação e formulários

O menu lateral apresenta Operação, Cadastros e Gestão. A navegação móvel mantém os quatro acessos frequentes, nesta ordem: Rotas, Abastecimentos, Manutenções e Gerencial. A entrada e o acesso após login levam a Rotas; `/dashboard` é mantido apenas como redirecionamento para não quebrar endereços antigos.

Gerencial reúne veículos, motoristas, histórico, configurações e, para administradores, relatórios e usuários. A busca de páginas mantém os atalhos internos e respeita o perfil do usuário.

## Origem das rotas

Novas rotas exigem a seleção de **Entrega**, **Cobrança**, **Venda**, **Mídia** ou **Outros**. O valor continua sendo salvo em `origem`, compatível com histórico e exportações existentes. Na edição, origens antigas continuam visíveis como “registro anterior”; abrir uma rota existente não converte nem apaga seu valor.

## Formulários e confirmações

- Os formulários de saída, abastecimento e manutenção têm seções, rótulos associados aos campos, indicação de obrigatoriedade e teclado decimal em celulares.
- O encerramento e o cancelamento de rotas, assim como a conclusão de manutenção, apresentam os dados de referência e os erros dentro do próprio diálogo.
- As alterações administrativas e a remoção de observações usam confirmações com resumo, no lugar de `window.confirm`.
- Os comprovantes de sucesso de operações reais são exibidos somente depois que a gravação no Firestore termina com sucesso.
- Durante o salvamento, os formulários de entrada ficam bloqueados e os diálogos não podem ser dispensados. Ações de voltar são neutras; ações de exclusão e cancelamento efetivo usam vermelho.
- As transições de entrada, os estados dos botões e a animação de sucesso respeitam `prefers-reduced-motion`.

## Conferência antes de finalizar uma rota

O encerramento passa por duas etapas: preenchimento do retorno e revisão dos dados. A revisão calcula a distância pela diferença entre as leituras final e inicial, apresenta o destino e compara a distância com o histórico disponível ao usuário. A ação de corrigir preserva os dados preenchidos; a gravação só ocorre após a confirmação explícita.

Para a média histórica, são usadas pelo menos 3 e no máximo 20 rotas concluídas comparáveis, priorizando mesmo veículo e trajeto, mesmo trajeto e, na ausência desses, mesmo veículo. A distância mais de 50% e pelo menos 5 km acima da média exibe um aviso, sem impedir a confirmação. Também são sinalizados retornos sem quilometragem e distâncias de pelo menos 500 km sem histórico suficiente. Sem amostra válida, não é exibida uma média inventada. O usuário escolhe corrigir os dados ou confirmar a finalização, sem uma caixa de seleção adicional.

A transação verifica novamente os dados da rota que estavam em conferência, evitando salvar uma leitura com uma referência de partida alterada por outra operação.

Nenhuma migração de dados, regra de acesso ou dependência nova é necessária para estas alterações de interface.

## Conferência local

`npm run dev` disponibiliza `/preview/operacao`, com dados fictícios, exemplos das abas e os mesmos componentes de formulário e conferência usados pelas telas reais. Na aba Rotas, a leitura inicial de 45230 e a final de 45320 simulam 90 km contra uma média de 30 km. Alterar a final para 45260 demonstra a conferência sem alerta. A prévia não grava dados e retorna página não encontrada em produção. `/preview/design` continua disponível para a revisão da gestão de usuários.

As operações autenticadas continuam dependendo de login e das permissões existentes. A conferência visual usa somente dados de demonstração; não altera registros da frota real.
