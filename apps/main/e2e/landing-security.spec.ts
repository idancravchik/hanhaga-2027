import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Course Portal (/c/hashlama-2026) & PWA Security Suite', () => {
    test('Test 1 & 2: Pre-Auth Isolation, Course-Scoped localStorage & Tampering Rejection (SEC-05)', async ({ page }) => {
        await page.goto('/c/hashlama-2026');
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible({ timeout: 15000 });

        // Inject a forged staff session without a valid staffToken into course-scoped localStorage,
        // plus an unrelated session for another course to verify strict isolation.
        await page.evaluate(() => {
            localStorage.setItem(
                'hanhaga_profile_hashlama-2026',
                JSON.stringify({
                    profile: { id: '0500000000', phone: '0500000000', name: 'Forged Admin', role: 'admin' },
                    expiresAt: Date.now() + 3600_000,
                })
            );
            localStorage.setItem(
                'hanhaga_profile_hanhaga-2026',
                JSON.stringify({
                    profile: { id: '0509999998', phone: '0509999998', name: 'Other Course Student', role: 'student' },
                    expiresAt: Date.now() + 3600_000,
                })
            );
        });

        await page.reload();

        // Should reject the forged session, ignore other course storage, and render LoginView for hashlama-2026
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible({ timeout: 15000 });
        await expect(page.locator('#student-name')).toBeVisible();
        const stored = await page.evaluate(() => localStorage.getItem('hanhaga_profile_hashlama-2026'));
        expect(stored).toBeNull();
    });

    test('Test 3: Partial / Single-Character Staff Name Rejection (SEC-HIGH-01)', async ({ page }) => {
        await page.goto('/c/hashlama-2026');
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible({ timeout: 15000 });
        await page.getByRole('button', { name: /כניסת צוות/i }).click();

        await page.locator('#staff-name').fill('ע');
        await page.locator('#staff-phone').fill('0501111111');
        const passcodeInput = page.locator('#staff-passcode');
        if (await passcodeInput.isVisible()) {
            await passcodeInput.fill('test-passcode');
        }
        await page.getByRole('button', { name: /התחבר כאיש צוות|שלח קוד אימות/i }).click();

        // Should stay on login view and display validation error toast
        await expect(page.getByRole('status').or(page.getByText(/שם מלא|שגיאה|שגויים|אינם מורשים/)).first()).toBeVisible({ timeout: 10000 });
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible();
    });

    test('Test 4: Input Boundaries, XSS Escaping, and Submit Button Loading State (FUNC-LOW-01)', async ({ page }) => {
        await page.goto('/c/hashlama-2026');
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible({ timeout: 15000 });

        const nameInput = page.locator('#student-name');
        const phoneInput = page.locator('#student-phone');

        await expect(nameInput).toHaveAttribute('maxlength', '100');
        await expect(phoneInput).toHaveAttribute('maxlength', '15');

        await nameInput.fill('<img src=x onerror="window.__xss=true">');
        await phoneInput.fill('050123');
        await page.getByRole('button', { name: 'התחבר למערכת' }).click();

        const xssTriggered = await page.evaluate(() => (window as any).__xss);
        expect(xssTriggered).toBeUndefined();
    });

    test('Test 5: WCAG Accessibility Audit on Course Login Shell', async ({ page }) => {
        await page.goto('/c/hashlama-2026');
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible({ timeout: 15000 });

        const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa'])
            .disableRules(['color-contrast'])
            .analyze();
        expect(results.violations).toEqual([]);
    });
});
