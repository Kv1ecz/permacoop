// @ts-check
/**
 * T3 de Verificação e Validação (PUCRS): testes de SISTEMA (E2E) da jornada
 * "pedir, corrigir e ter aprovado um pedido de licença".
 *
 * A aplicação completa roda (NestJS + Nunjucks + PostgreSQL) e o Playwright
 * comanda um Firefox como dois usuários reais:
 *   John Doe   (john@doe.com):   pede e corrige a licença
 *   Jane Smith (jane@smith.com): modera o pedido
 *
 * Datas (março de 2030, sem feriado): seg 04 a qua 06, corrigido para sex 08 ao meio-dia.
 */
import { test, expect } from '@playwright/test';
import { resetLeaveRequests } from './db';

const JOHN = 'playwright/.auth/johnDoe.json';
const JANE = 'playwright/.auth/janeSmith.json';
const LIST_URL = '/app/people/leave_requests';

/** @type {string} */
let leaveRequestId;

/**
 * @param {import('@playwright/test').Page} page
 * @param {{type?: string, startDate: string, startsAllDay?: boolean, endDate: string, endsAllDay?: boolean, comment?: string}} data
 */
async function fillLeaveRequestForm(page, data) {
  await page.selectOption('#type', data.type || 'paid');
  await page.fill('#startDate', data.startDate);
  await page.selectOption('#startsAllDay', String(data.startsAllDay ?? true));
  await page.fill('#endDate', data.endDate);
  await page.selectOption('#endsAllDay', String(data.endsAllDay ?? true));
  await page.fill('#comment', data.comment || '');
}

/**
 * Linhas da tabela "Liste des congés" (a página também tem a tabela de resumo).
 * @param {import('@playwright/test').Page} page
 */
function leaveRequestRows(page) {
  return page
    .locator('div.pc-stack')
    .filter({ has: page.getByRole('heading', { name: 'Liste des congés' }) })
    .last()
    .locator('table tbody tr');
}

test.describe.configure({ mode: 'serial', timeout: 30 * 1000 });

test.beforeAll(async () => {
  await resetLeaveRequests();
});

test.describe('Jornada: pedir, corrigir e ter aprovado um pedido de licença', () => {
  test.describe('como John (quem pede)', () => {
    test.use({ storageState: JOHN });

    test('S1 John pede uma licença paga e ela fica "En attente de validation"', async ({ page }) => {
      await page.goto(LIST_URL);
      await page.getByRole('link', { name: 'Faire une demande de congés' }).click();
      await page.waitForURL('/app/people/leave-requests/add');

      await fillLeaveRequestForm(page, {
        startDate: '2030-03-04',
        endDate: '2030-03-06',
        comment: 'Férias em família'
      });
      await page.getByRole('button', { name: 'Enregistrer' }).click();

      await page.waitForURL(LIST_URL);
      const row = leaveRequestRows(page).first();
      await expect(row).toContainText('John Doe');
      await expect(row).toContainText('Congé payé');
      await expect(row).toContainText('3 jours');
      await expect(row).toContainText('En attente de validation');

      const href = await row
        .locator('a[href^="/app/people/leaves/"]')
        .first()
        .getAttribute('href');
      leaveRequestId = String(href).split('/').pop() || '';
      expect(leaveRequestId).toMatch(/^[0-9a-f-]{36}$/);
    });

    test('S2 John não pode moderar o próprio pedido, mas pode editá-lo', async ({ page }) => {
      await page.goto(`/app/people/leaves/${leaveRequestId}`);

      await expect(
        page.getByText('Vous ne pouvez pas modérer cette demande de congés.')
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Accepter la demande de congés' })
      ).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Modifier' })).toBeVisible();
    });

    test('S3 John corrige o pedido: termina na sexta (08/03) ao meio-dia', async ({ page }) => {
      await page.goto(`/app/people/leaves/${leaveRequestId}`);
      await page.getByRole('link', { name: 'Modifier' }).click();
      await page.waitForURL(`/app/people/leave-requests/edit/${leaveRequestId}`);

      await fillLeaveRequestForm(page, {
        startDate: '2030-03-04',
        endDate: '2030-03-08',
        endsAllDay: false,
        comment: 'Férias em família (corrigido)'
      });
      await page.getByRole('button', { name: 'Enregistrer' }).click();

      await page.waitForURL(LIST_URL);
      const row = leaveRequestRows(page).first();
      await expect(row).toContainText('4,5 jours');
      await expect(row).toContainText('En attente de validation');
    });

    test('S4 John não consegue pedir outra licença que encosta no período já pedido', async ({ page }) => {
      await page.goto('/app/people/leave-requests/add');
      await fillLeaveRequestForm(page, {
        startDate: '2030-03-08',
        endDate: '2030-03-12'
      });

      const [response] = await Promise.all([
        page.waitForResponse(
          r => r.url().endsWith('/app/people/leave-requests/add') && r.request().method() === 'POST'
        ),
        page.getByRole('button', { name: 'Enregistrer' }).click()
      ]);
      expect(response.status()).toBe(400);

      await page.goto(LIST_URL);
      await expect(leaveRequestRows(page)).toHaveCount(1);
    });
  });

  test.describe('como Jane (quem modera)', () => {
    test.use({ storageState: JANE });

    test('S5 Jane aprova o pedido do John com um comentário', async ({ page }) => {
      await page.goto(`/app/people/leaves/${leaveRequestId}`);
      await expect(page.getByRole('link', { name: 'Modifier' })).toHaveCount(0);

      await page.fill('form #comment', 'Bom descanso!');
      await page.getByRole('button', { name: 'Accepter la demande de congés' }).click();

      await page.waitForURL(LIST_URL);
      await expect(leaveRequestRows(page).first()).toContainText('Accepté');

      // O detalhe registra quem moderou. Observação para o relatório: o
      // comentário da moderação é gravado, mas a tela não o mostra.
      await page.goto(`/app/people/leaves/${leaveRequestId}`);
      const details = page.locator('table').first();
      await expect(details).toContainText('Accepté');
      await expect(details).toContainText('Jane Smith');
      await expect(details).toContainText('08/03/2030');
    });

    test('S6 Jane não consegue moderar de novo um pedido já aprovado', async ({ page }) => {
      await page.goto(`/app/people/leaves/${leaveRequestId}`);
      await expect(
        page.getByRole('button', { name: 'Refuser la demande de congés' })
      ).toHaveCount(0);

      const response = await page.request.post(
        `/app/people/leave-requests/moderation/${leaveRequestId}`,
        { form: { action: 'deny', comment: 'mudei de ideia' }, maxRedirects: 0 }
      );
      expect(response.status()).toBe(400);
    });
  });

  test.describe('como John, depois da aprovação', () => {
    test.use({ storageState: JOHN });

    test('S7 os dias úteis aparecem no FairCalendar e o botão "Modifier" some', async ({ page }) => {
      await page.goto(`/app/people/leaves/${leaveRequestId}`);
      await expect(page.getByRole('link', { name: 'Modifier' })).toHaveCount(0);

      await page.goto('/app/faircalendar?year=2030&month=3');
      const calendar = page.getByTestId('pc-faircalendar-view-calendar');
      await expect(calendar).toBeVisible();
      // 4 dias inteiros (7h) de segunda a quinta e meio dia (3h30) na sexta
      await expect(calendar.getByText(/^7h - Congé payé/)).toHaveCount(4);
      await expect(calendar.getByText(/^3h30 - Congé payé/)).toHaveCount(1);
    });

    test('S8 DEFEITO-01: o servidor deve recusar a edição de um pedido já aprovado', async ({ page }) => {
      // A tela esconde o botão, mas o endpoint continua aceitando o POST.
      const response = await page.request.post(
        `/app/people/leave-requests/edit/${leaveRequestId}`,
        {
          form: {
            type: 'paid',
            startDate: '2030-03-18',
            startsAllDay: 'true',
            endDate: '2030-03-19',
            endsAllDay: 'true',
            comment: 'tentativa de mudar depois de aprovado'
          },
          maxRedirects: 0
        }
      );

      expect(response.status()).toBe(400);
    });
  });
});
