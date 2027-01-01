import { test, expect } from '@playwright/test';

test.describe('Black-Box E2E: Landing, Auth & Session Protection (/c/hashlama-2026)', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/c/hashlama-2026');
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible({ timeout: 15000 });
    });

    test('TC-01: Course Login Page UI Elements & RTL Shell', async ({ page }) => {
        // Assert RTL root
        const dir = await page.locator('html').getAttribute('dir');
        expect(dir).toBe('rtl');

        // Assert Course Title, Subtitle, and Logo
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible();
        await expect(page.getByText('פורטל חניכים ומדריכים')).toBeVisible();
        await expect(page.getByRole('img', { name: 'השלמה 2026' })).toBeVisible();

        // Assert Login Tabs
        await expect(page.getByRole('button', { name: 'כניסת חניכים' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'כניסת צוות' })).toBeVisible();
    });

    test('TC-02: Tab Switcher & Form Rendering', async ({ page }) => {
        // Default is student form
        await expect(page.locator('#student-name')).toBeVisible();
        await expect(page.locator('#student-phone')).toBeVisible();
        await expect(page.getByRole('button', { name: 'התחבר למערכת' })).toBeVisible();

        // Switch to Staff tab
        await page.getByRole('button', { name: 'כניסת צוות' }).click();
        await expect(page.locator('#staff-name')).toBeVisible();
        await expect(page.locator('#staff-phone')).toBeVisible();
        await expect(page.locator('#staff-passcode')).toBeVisible();
        await expect(page.getByRole('button', { name: 'התחבר כאיש צוות' })).toBeVisible();

        // Switch back to Student tab
        await page.getByRole('button', { name: 'כניסת חניכים' }).click();
        await expect(page.locator('#student-name')).toBeVisible();
    });

    test('TC-03: Input Field Boundaries & Format Validation', async ({ page }) => {
        const nameInput = page.locator('#student-name');
        const phoneInput = page.locator('#student-phone');

        // Enforce max length boundaries
        await expect(nameInput).toHaveAttribute('maxlength', '100');
        await expect(phoneInput).toHaveAttribute('maxlength', '15');
        await expect(nameInput).toHaveAttribute('required', '');
        await expect(phoneInput).toHaveAttribute('required', '');

        // LTR direction for phone input
        await expect(phoneInput).toHaveAttribute('dir', 'ltr');
    });

    test('TC-04: Non-Existent Cadet Login Shows User-Friendly Error Toast', async ({ page }) => {
        await page.locator('#student-name').fill('חניך שאינו קיים');
        await page.locator('#student-phone').fill('0509999999');
        await page.getByRole('button', { name: 'התחבר למערכת' }).click();

        // Must display error toast and remain safely on course login view without crashing
        await expect(
            page.getByRole('status').or(page.getByText(/לא נמצא|שגיאה|שגויים|אינם מורשים/)).first()
        ).toBeVisible({ timeout: 10000 });
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible();
    });

    test('TC-05: Staff Login Passcode Validation Failure', async ({ page }) => {
        await page.getByRole('button', { name: 'כניסת צוות' }).click();
        await page.locator('#staff-name').fill('מדריך בדיקה');
        await page.locator('#staff-phone').fill('0501111111');

        const passcodeInput = page.locator('#staff-passcode');
        await expect(passcodeInput).toBeVisible();
        await passcodeInput.fill('wrong-passcode-999');
        await page.getByRole('button', { name: /התחבר כאיש צוות/i }).click();
        await expect(
            page.getByRole('status').or(page.getByText(/שגיאה|שגוי|שגויים|לא נמצא|אינם מורשים/)).first()
        ).toBeVisible({ timeout: 10000 });
    });

    test('TC-06: Session Tampering & Privilege Escalation Rejection', async ({ page }) => {
        await page.evaluate(() => {
            localStorage.setItem(
                'hanhaga_profile_hashlama-2026',
                JSON.stringify({
                    profile: { id: 'forged-attacker', phone: '0500000000', name: 'Malicious Actor', role: 'admin' },
                    expiresAt: Date.now() + 3600_000,
                })
            );
        });
        await page.reload();

        // The system must validate the session token, reject the tampering, and keep the user on login
        await expect(page.getByRole('heading', { name: 'השלמה 2026' })).toBeVisible({ timeout: 15000 });
        const stored = await page.evaluate(() => localStorage.getItem('hanhaga_profile_hashlama-2026'));
        expect(stored).toBeNull();
    });
});
