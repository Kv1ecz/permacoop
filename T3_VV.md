# T3 de Verificação e Validação de Software (PUCRS, 2026/2)

Este fork do [Permacoop](https://github.com/fairnesscoop/permacoop) acrescenta testes para a jornada de usuário **"pedir, corrigir e ter aprovado um pedido de licença"**.

Grupo: Luís Felipe Kvieczinski Leal da Silva e Ravel.

## O que foi acrescentado

| Nível | Arquivo | Ferramentas | Casos |
|---|---|---|---|
| Unitário | `src/Application/HumanResource/Leave/Command/UpdateLeaveRequestCommandHandler.spec.ts` | Jest + ts-mockito | 5 (U1 a U5) |
| Integração | `test/integration/leave-request.integration.ts` | Jest + TypeORM + PostgreSQL 12 real | 19 (I1 a I4) |
| Sistema (E2E) | `e2e/leave_requests.spec.js` (+ `e2e/auth.jane.setup.js`, `e2e/db.js`) | Playwright + Firefox | 8 (S1 a S8) |

Os testes cujo nome começa com `DEFEITO-` **falham de propósito**: eles descrevem o comportamento esperado pelas regras de negócio, e o sistema não o cumpre. Os defeitos estão explicados no relatório.

## Como rodar (Windows, Linux ou macOS)

Pré-requisitos: Node.js 16 ou mais novo (testado no 24) e Docker.

```bash
npm ci
npx playwright install firefox
docker compose -p permacoop up -d
npm run build && npm run assets:build

# banco dos testes E2E
docker compose -p permacoop exec -T database createdb permacoop_test
DATABASE_NAME=permacoop_test npm run migration:migrate
DATABASE_NAME=permacoop_test npm run seed:run

# banco dos testes de integração
docker compose -p permacoop exec -T database createdb permacoop_integration
DATABASE_NAME=permacoop_integration npm run migration:migrate
DATABASE_NAME=permacoop_integration npm run seed:run
```

No PowerShell, troque `DATABASE_NAME=x comando` por `$env:DATABASE_NAME='x'; comando`.

```bash
npm run t3:unit          # unitários novos
npm run t3:integration   # integração com PostgreSQL
npm run t3:e2e           # jornada no navegador (sobe a aplicação na porta 3038)

npm test                 # suíte unitária original + nova (use TZ=UTC, ver relatório)
npm run test:e2e         # todos os E2E, em série
```

## Mudanças de configuração no fork

- `playwright.config.ts`: o `webServer` usava `make start-dist`, que não existe no Windows. Agora usa `npm run start` e sobe o servidor em UTC.
- `jest.integration.config.js`: configuração separada para os testes de integração, que rodam em série e em UTC.
- `package.json`: scripts `test:integration`, `test:e2e` e `t3:*`.
