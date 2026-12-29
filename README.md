# MM Frota

Sistema de gestao de frotas em Next.js, React e Firebase Authentication/Firestore.

## Desenvolvimento

Requisitos: Node.js 24 e npm. Instale as dependencias com `npm ci` e inicie com `npm run dev`.

O cliente usa as variaveis `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` e `NEXT_PUBLIC_FIREBASE_APP_ID`. Configure os valores do projeto autorizado em `.env.local` (ignorado pelo Git) ou no ambiente de build de producao. Estas variaveis fazem parte do cliente web e nao devem conter credenciais de administrador. Nao configure o Firebase real em previews de homologacao. Os testes usam exclusivamente o emulador e dados ficticios.

## Verificacoes

```powershell
npm run lint
npm run typecheck
npm run test:unit
npm test
npm audit
npm run build
```

`npm test` exige Java 21 e usa Firebase CLI 15.34.1, Auth na porta 9099 e Firestore na porta 8085. O projeto ficticio demo-mm-frota e encerrado ao concluir. Nao precisa de credenciais de producao.

Use `npm run check:release` para executar todas as verificacoes em sequencia e `npm run homologacao` para testar a interface em http://127.0.0.1:3015/login com dados ficticios. Consulte [o roteiro de homologacao](docs/homologacao.md).

## Atualizacao de seguranca

Antes de publicar esta versao, prepare os cadastros existentes e publique as regras junto com o aplicativo. O utilitario apenas simula por padrao e exige o projeto explicitamente.

Consulte [o procedimento de preparacao, publicacao e validacao](docs/seguranca-estabilidade.md).

As melhorias de gestão de usuários e do visual estão descritas em [usuários e identidade visual](docs/usuarios-design.md).

A navegação principal, as opções de origem e os novos formulários estão descritos em [operação e formulários](docs/operacao-e-formularios.md).

Consulte [a revisao de estabilidade de dezembro de 2026](docs/revisao-estabilidade-20261228.md) para as correcoes e os criterios de homologacao. O build usa a alternativa Webpack suportada pelo Next.js.
