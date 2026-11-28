import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Multi-Course Portal E2E: Gateway, Isolation, Not-Found & Control Login', () => {
    test('MC-01: Root Gateway (/) displays active courses and navigates to /c/<slug>', async ({ page }) => {
        await page.goto('/');

        await expect(page.getByRole('heading', { name: 'פורטל הנהגה' })).toBeVisible({ timeout: 15000 });
        await expect(page.getByText('בחר קורס לכניסה')).toBeVisible();
        await expect(page.getByRole('link', { name: 'מרכז שליטה' })).toHaveCount(0);

        const select = page.locator('#course-gateway-select');
        await expect(select).toBeVisible({ timeout: 15000 });

        // Both active courses must be available in the selector
        const optionValues = await select.locator('option').evaluateAll((opts) =>
            opts.map((o) => (o as HTMLOptionElement).value)
        );
        expect(optionValues).toContain('hanhaga-2026');
        expect(optionValues).toContain('hashlama-2026');

        // Gateway WCAG 2.1 AA check
        const axeResults = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa'])
            .disableRules(['color-contrast'])
            .analyze();
        expect(axeResults.violations).toEqual([]);

        // Select hashlama-2026 and click CTA
        await select.selectOption('hashlama-2026');
        await page.getByRole('button', { name: 'המשך לעמוד הקורס' }).click();

        await expect(page).toHaveURL(/\/c\/hashlama-2026$/);
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible({ timeout: 15000 });
    });

    test('MC-02: Course pages (/c/hashlama-2026 & /c/hanhaga-2026) render isolated branding without cross-course clutter', async ({ page }) => {
        // 1. Visit /c/hashlama-2026
        await page.goto('/c/hashlama-2026');
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible({ timeout: 15000 });
        await expect(page.getByRole('img', { name: 'השלמה 2026' })).toBeVisible();
        await expect(page.getByText(/גרסה .* • השלמה 2026/)).toBeVisible();
        await expect(page.locator('#course-gateway-select')).toHaveCount(0);
        await expect(page.getByText('בחר קורס לכניסה')).toHaveCount(0);
        await expect(page.getByText('קורס הנהגה 2026')).toHaveCount(0);

        // 2. Visit /c/hanhaga-2026
        await page.goto('/c/hanhaga-2026');
        await expect(page.getByRole('heading', { name: 'קורס הנהגה 2026' })).toBeVisible({ timeout: 15000 });
        await expect(page.getByRole('img', { name: 'קורס הנהגה 2026' })).toBeVisible();
        await expect(page.getByText(/גרסה .* • קורס הנהגה 2026/)).toBeVisible();
        await expect(page.locator('#course-gateway-select')).toHaveCount(0);
        await expect(page.getByText('בחר קורס לכניסה')).toHaveCount(0);
        await expect(page.getByText('השלמה 2026')).toHaveCount(0);
    });

    test('MC-03: Unknown course (/c/nonexistent-course-xyz) displays not-found screen with zero data exposure', async ({ page }) => {
        await page.goto('/c/nonexistent-course-xyz');

        await expect(page.getByRole('heading', { name: 'הקורס לא נמצא' })).toBeVisible({ timeout: 15000 });
        await expect(page.getByRole('button', { name: 'חזרה לבחירת קורס' })).toBeVisible();

        // Ensure no course login form or course data leaks onto the page
        await expect(page.locator('#student-name')).toHaveCount(0);
        await expect(page.locator('#staff-name')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'כניסת חניכים' })).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'כניסת צוות' })).toHaveCount(0);
    });

    test('MC-04: Control Portal (/control) renders login form and rejects invalid credentials with HTTP 401', async ({ page }) => {
        await page.goto('/control');

        await expect(page.getByRole('heading', { name: 'מרכז שליטה בקורסים' })).toBeVisible({ timeout: 15000 });
        const usernameInput = page.locator('#super-admin-username');
        const passwordInput = page.locator('#super-admin-password');
        await expect(usernameInput).toBeVisible();
        await expect(passwordInput).toBeVisible();

        await usernameInput.fill('invalid-admin-user');
        await passwordInput.fill('invalid-password-123');

        const [loginRes] = await Promise.all([
            page.waitForResponse(
                (res) => res.url().includes('/api/v1/super-admin/login') && res.request().method() === 'POST'
            ),
            page.getByRole('button', { name: 'כניסה למרכז השליטה' }).click(),
        ]);

        expect(loginRes.status()).toBe(401);
        const errorAlert = page.locator('#main-content').getByRole('alert');
        await expect(errorAlert).toBeVisible({ timeout: 10000 });
        await expect(errorAlert).toContainText('שם משתמש או סיסמה שגויים');
        await expect(page.getByRole('heading', { name: 'מרכז שליטה בקורסים' })).toBeVisible();
    });

    test('MC-05: Control Portal (/control) logs in with valid credentials and exposes per-course faculty passcode UI', async ({ page }) => {
        await page.goto('/control');

        await expect(page.getByRole('heading', { name: 'מרכז שליטה בקורסים' })).toBeVisible({ timeout: 15000 });
        await page.locator('#super-admin-username').fill('course-manager');
        await page.locator('#super-admin-password').fill('idanavivmanage');

        const [loginRes] = await Promise.all([
            page.waitForResponse(
                (res) => res.url().includes('/api/v1/super-admin/login') && res.request().method() === 'POST'
            ),
            page.getByRole('button', { name: 'כניסה למרכז השליטה' }).click(),
        ]);

        expect(loginRes.status()).toBe(200);

        // Dashboard loads existing active courses
        await expect(page.getByRole('heading', { name: 'מרכז שליטה בקורסים' })).toBeVisible({ timeout: 15000 });
        await expect(page.getByText('קורס הנהגה 2026')).toBeVisible({ timeout: 15000 });
        await expect(page.getByText('השלמה 2026')).toBeVisible({ timeout: 15000 });

        // Existing courses remain on default passcode (no custom passcode badge)
        await expect(page.getByText('סיסמת סגל ייחודית')).toHaveCount(0);

        // Create Course modal exposes optional per-course faculty passcode input
        await page.getByRole('button', { name: 'צור קורס חדש' }).click();
        await expect(page.locator('#course-staff-passcode-input')).toBeVisible({ timeout: 10000 });
        await page.getByRole('button', { name: 'ביטול' }).click();

        // Course card exposes per-course faculty passcode editor modal
        const passcodeButtons = page.getByRole('button', { name: 'סיסמת סגל' });
        await expect(passcodeButtons.first()).toBeVisible();
        await passcodeButtons.first().click();

        await expect(page.getByRole('heading', { name: 'סיסמת סגל לקורס' })).toBeVisible({ timeout: 10000 });
        await expect(page.locator('#edit-course-staff-passcode')).toBeVisible();
        await expect(page.getByRole('button', { name: 'שמור סיסמה' })).toBeVisible();
        await page.getByRole('button', { name: 'ביטול' }).click();
    });
});
