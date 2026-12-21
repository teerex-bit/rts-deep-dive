import pg from 'pg';
import { expect, test, type Page } from '@playwright/test';
import { resetLocalE2eAccount } from '../helpers/local-e2e';
import { appRuntimeUrl } from '../setup/app-runtime';
import { e2eUser } from '../fixtures/users';

type TestUser = ReturnType<typeof e2eUser>;

async function signInOrCreate(page: Page, user: TestUser, create: boolean) {
  await page.goto(appRuntimeUrl(create ? '/sign-up' : '/sign-in'));
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await Promise.all([
    page.waitForURL(/\/dashboard$/),
    page.getByRole('button', { name: create ? 'Create account' : 'Sign in' }).click(),
  ]);
}

async function signOut(page: Page) {
  await Promise.all([
    page.waitForURL(/\/sign-in$/),
    page.getByRole('button', { name: 'Sign out' }).click(),
  ]);
}

async function resumeA1(page: Page, section: string, sectionNumber: number) {
  await page.goto(appRuntimeUrl('/deep-dive'));
  await page.getByRole('link', { name: 'Resume Pay Attention · A1' }).click();
  await expect(page).toHaveURL(new RegExp('section=' + section + '$'));
  await expect(page.getByRole('progressbar', { name: 'Section ' + sectionNumber + ' of 9' })).toBeVisible();
}

test('pilot foundation: same device, two authenticated participants, independent unfinished A1 resume', async ({ page }, testInfo) => {
  const a = e2eUser('agent-x-resume-a', testInfo.project.name);
  const b = e2eUser('agent-x-resume-b', testInfo.project.name);
  const privateA = 'Synthetic participant A reflection: I noticed impatience.';
  await Promise.all([resetLocalE2eAccount(a.email), resetLocalE2eAccount(b.email)]);
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  try {
    await signInOrCreate(page, a, true);
    await page.goto(appRuntimeUrl('/deep-dive/awaken/pay-attention'));
    for (let n = 2; n <= 6; n++) {
      await page.getByRole('button', { name: 'NEXT', exact: true }).click();
      await expect(page.getByRole('progressbar', { name: 'Section ' + n + ' of 9' })).toBeVisible();
    }
    await expect(page).toHaveURL(/section=reflection$/);
    await page.getByLabel(/What happened\?/).fill(privateA);
    await page.getByRole('button', { name: 'Save & continue' }).click();
    await expect(page).toHaveURL(/section=go-deeper$/);
    await expect(page.getByRole('progressbar', { name: 'Section 7 of 9' })).toBeVisible();
    await signOut(page);

    await signInOrCreate(page, b, true);
    await page.goto(appRuntimeUrl('/deep-dive/awaken/pay-attention'));
    await expect(page.getByRole('progressbar', { name: 'Section 1 of 9' })).toBeVisible();
    await expect(page.getByText(privateA, { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'NEXT', exact: true }).click();
    await expect(page).toHaveURL(/section=moment$/);
    await expect(page.getByRole('progressbar', { name: 'Section 2 of 9' })).toBeVisible();
    await signOut(page);

    await signInOrCreate(page, a, false);
    await resumeA1(page, 'go-deeper', 7);
    await expect(page.getByRole('heading', { level: 1, name: 'Outside and inside' })).toBeVisible();
    await signOut(page);

    await signInOrCreate(page, b, false);
    await resumeA1(page, 'moment', 2);
    await expect(page.getByRole('group', { name: 'A message on your phone' })).toBeVisible();
    await expect(page.getByText(privateA, { exact: true })).toHaveCount(0);

    const result = await pool.query(
      `select u.email, p.last_section_id, p.completed_at, r.body
       from auth.users u
       join public.deep_dive_module_progress p on p.user_id=u.id
       left join public.deep_dive_reflections r on (r.progress_id,r.user_id)=(p.id,p.user_id)
       where u.email=any($1::text[]) and p.module_id='awaken.pay-attention'
       order by u.email`,
      [[a.email,b.email]],
    );
    expect(result.rows).toEqual([
      { email: a.email, last_section_id: 'go-deeper', completed_at: null, body: privateA },
      { email: b.email, last_section_id: 'moment', completed_at: null, body: null },
    ]);
  } finally {
    await pool.end();
    await Promise.all([resetLocalE2eAccount(a.email), resetLocalE2eAccount(b.email)]);
  }
});
