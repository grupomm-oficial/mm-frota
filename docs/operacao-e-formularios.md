# Operação e formulários

O menu lateral e a navegação móvel compartilham os quatro acessos, nesta ordem: Rotas, Abastecimentos, Manutenções e Gerencial. A entrada e o acesso após login levam a Rotas; `/dashboard` é mantido apenas como redirecionamento para não quebrar endereços antigos.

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

Nenhuma migração de dados, regra de acesso ou dependência nova é necessária para estas alterações de interface.

## Conferência local

`npm run dev` disponibiliza `/preview/operacao`, com dados fictícios e os mesmos componentes de formulário usados pelas telas reais. A prévia não grava dados e retorna página não encontrada em produção. `/preview/design` continua disponível para a revisão da gestão de usuários.

As operações autenticadas continuam dependendo de login e das permissões existentes. A conferência visual usa somente dados de demonstração; não altera registros da frota real.
