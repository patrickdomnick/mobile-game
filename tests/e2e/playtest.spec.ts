import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const RESULTS_DIR = path.resolve(process.cwd(), 'test-results');

test.describe('Pearl Loom v3.0 — iPhone 16 WebGPU Onboarding, Menus, Miniature Previews, Custom Mode & Gameplay E2E', () => {
  test('verifies First-Load 3D Unravel Intro, Tutorial Tooltips & Scoring Guide, 4-Row Start Menu, Theme-Synced 1-Col Level Select, Daily Library, Random Studio, Custom Builder, Special Pearl Tooltips & Full Gameplay', async ({
    page,
    context,
    request,
  }) => {
    fs.mkdirSync(RESULTS_DIR, { recursive: true });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. Verify PWA manifest, icons, SW, WASM, live config.json & v3 52-level JSON endpoints
    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.name).toBe('Pearl Loom');
    expect(manifest.display).toBe('standalone');
    expect(manifest.orientation).toBe('portrait');
    expect(manifest.start_url).toBe('./');

    expect((await request.get('/sw.js')).status()).toBe(200);
    expect((await request.get('/apple-touch-icon.png')).status()).toBe(200);
    expect((await request.get('/game.wasm')).status()).toBe(200);

    const configRes = await request.get('/config.json');
    expect(configRes.status()).toBe(200);
    const configJson = await configRes.json();
    expect(configJson.version).toBe(2);
    expect(configJson.scoring?.heartBonusMax).toBe(2000);
    expect(configJson.scoring?.heartBonusMin).toBe(200);
    expect(configJson.jiggle.intervalMs).toBeGreaterThan(0);
    expect(configJson.leaderboard?.mode).toBe('cloudflare');
    expect(configJson.leaderboard?.apiBaseUrl).toMatch(/^https:\/\/.+\.workers\.dev$/);

    // Keep headless E2E offline & deterministic (including Service Worker precache!) so automated tests never pollute production D1!
    await context.route('**/config.json', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...configJson,
          leaderboard: {
            ...configJson.leaderboard,
            mode: 'mock',
            apiBaseUrl: '',
          },
        }),
      });
    });

    const levelsRes = await request.get('/levels.json');
    expect(levelsRes.status()).toBe(200);
    const levelsJson = await levelsRes.json();
    expect(levelsJson.version).toBe(6);
    expect(levelsJson.chapters.length).toBe(4);
    expect(levelsJson.levels.length).toBe(220);

    // 2. Fresh Launch -> Must boot into First-Load 3D Unravel Intro Animation!
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__GAME_TEST__), undefined, { timeout: 15_000 });
    await page.evaluate(async () => {
      await window.__GAME_TEST__!.ready();
    });

    const introBoot = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(introBoot.screen).toBe('intro');
    expect(introBoot.introActive).toBe(true);
    expect(introBoot.tutorialActive).toBe(true);
    expect(introBoot.onboardingCompleted).toBe(false);
    expect(introBoot.configSource).toBe('network');
    expect(introBoot.levelsCatalog.source).toBe('network');
    expect(introBoot.levelsCatalog.count).toBe(220);
    expect(introBoot.renderer.validationErrors).toEqual([]);
    await expect(page.locator('#overlay-intro')).toBeVisible();

    // At 1.5s (90 ticks) the logo & finished embroidery should still be held serenely intact!
    await page.evaluate(async () => {
      await window.__GAME_TEST__!.stepTicks(90, true);
    });
    expect((await page.evaluate(() => window.__GAME_TEST__!.getState())).introActive).toBe(true);

    // Advance mid-unravel (~3.1s) so pearls are visibly gliding from hoop to board & capture screenshot
    await page.evaluate(async () => {
      await window.__GAME_TEST__!.stepTicks(95, false);
    });
    await page.screenshot({ path: path.join(RESULTS_DIR, 'intro-unravel.png') });

    // Let the calmer 3D unravel finish naturally (~5.3s total) -> transitions automatically into Guided Tutorial Level 1!
    await page.evaluate(async () => {
      await window.__GAME_TEST__!.stepTicks(200, false);
    });
    const afterIntro = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(afterIntro.introActive).toBe(false);
    expect(afterIntro.screen).toBe('playing');
    expect(afterIntro.levelIndex).toBe(0);
    expect(afterIntro.totalPearls).toBe(14);
    expect(afterIntro.tutorialActive).toBe(true);
    expect(afterIntro.tutorialStep).toBe(0);
    expect(afterIntro.activeTooltipTitle).toBe('Match the active colors');
    expect(afterIntro.tiles.every((t) => t.unblocked), 'Level 1 Warm-Up must have 0 blockers').toBe(true);
    expect(afterIntro.tiles.every((t) => t.special === 'none'), 'Level 1 Warm-Up must have 0 specials').toBe(true);
    await expect(page.locator('#overlay-intro')).toBeHidden();
    await expect(page.locator('#tutorial-tooltip')).toBeVisible();
    await page.screenshot({ path: path.join(RESULTS_DIR, 'tutorial-tooltip.png') });

    // 3. Play through Tutorial Level 1 -> Verify progressive tooltips (Steps 0 -> 1 -> 2) & Post-Level-1 Scoring Debrief!
    await page.evaluate(async () => {
      for (let i = 0; i < 3; i++) {
        const cur = window.__GAME_TEST__!.getState();
        const t = cur.tiles.find((x) => x.alive && x.unblocked && cur.activeColors.includes(x.color));
        if (!t) break;
        window.__GAME_TEST__!.tapTile(t.index);
        await window.__GAME_TEST__!.stepTicks(24, true);
      }
      await window.__GAME_TEST__!.stepTicks(4, true);
    });
    const midTut1 = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(midTut1.tutorialStep).toBe(1);
    expect(midTut1.activeTooltipTitle).toBe('Follow each arrow & tray');

    await page.evaluate(async () => {
      for (let i = 0; i < 4; i++) {
        const cur = window.__GAME_TEST__!.getState();
        const t = cur.tiles.find((x) => x.alive && x.unblocked && cur.activeColors.includes(x.color));
        if (!t) break;
        window.__GAME_TEST__!.tapTile(t.index);
        await window.__GAME_TEST__!.stepTicks(24, true);
      }
      await window.__GAME_TEST__!.stepTicks(4, true);
    });
    const midTut2 = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(midTut2.tutorialStep).toBe(2);
    expect(midTut2.activeTooltipTitle).toBe('Undo, Hint & Restart');

    // Finish Tutorial Level 1 -> Scoring & Stars Debrief must appear!
    await page.evaluate(async () => {
      for (let i = 0; i < 12; i++) {
        const cur = window.__GAME_TEST__!.getState();
        if (cur.phase === 'complete') break;
        const t =
          cur.tiles.find((x) => x.alive && x.unblocked && cur.activeColors.includes(x.color)) ??
          cur.tiles.find((x) => x.alive && x.unblocked);
        if (!t) break;
        window.__GAME_TEST__!.tapTile(t.index);
        await window.__GAME_TEST__!.stepTicks(24, true);
      }
      await window.__GAME_TEST__!.stepTicks(26, false);
    });
    const tutDone = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(tutDone.phase).toBe('complete');
    expect(tutDone.onboardingCompleted).toBe(true);
    expect(tutDone.gallery.completedCuratedIds).toContain(0);
    expect(tutDone.playerName.length).toBeGreaterThanOrEqual(4);
    expect(tutDone.playerName).not.toBe('You');
    await expect(page.locator('#overlay-complete')).toBeVisible();
    await expect(page.locator('#complete-name-card')).toBeVisible();
    await expect(page.locator('#complete-tutorial-guide')).toBeVisible();
    await expect(page.locator('#btn-next-level')).toHaveText('Continue to Level 2');
    await expect(page.locator('#btn-complete-menu')).toBeVisible();
    await page.screenshot({ path: path.join(RESULTS_DIR, 'tutorial-scoring.png') });

    // One-time post-L1 Name Confirmation: test reroll + Apply hides card for subsequent levels
    await page.locator('#btn-complete-name-reroll').click();
    const rerolledName = await page.locator('#input-complete-player-name').inputValue();
    expect(rerolledName.length).toBeGreaterThanOrEqual(4);
    expect(rerolledName).not.toBe('You');
    await page.locator('#btn-complete-name-apply').click();
    await expect(page.locator('#complete-name-card')).toBeHidden();

    // Return to refined 4-Row Start Menu
    await page.locator('#btn-complete-menu').click();
    await expect(page.locator('#overlay-start-menu')).toBeVisible();

    // 4. Verify Refined 4-Row Start Menu Layout (NO campaign strip, Level Select at bottom, clean touch targets)
    const menuAudit = await page.evaluate(() => {
      const capable = document
        .querySelector('meta[name="apple-mobile-web-app-capable"]')
        ?.getAttribute('content');
      const viewport = document
        .querySelector('meta[name="viewport"]')
        ?.getAttribute('content');
      const selectors = [
        '#btn-menu-settings',
        '#btn-mode-journey',
        '#btn-mode-daily',
        '#btn-mode-daily-library',
        '#btn-mode-random',
        '#btn-mode-custom',
        '#btn-menu-gallery',
      ];
      const buttons = selectors.map((sel) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        const rect = el?.getBoundingClientRect();
        return {
          sel,
          top: rect?.top ?? 0,
          height: rect?.height ?? 0,
          inBounds:
            rect != null &&
            rect.width > 0 &&
            rect.left >= 0 &&
            rect.top >= 0 &&
            rect.right <= window.innerWidth + 1 &&
            rect.bottom <= window.innerHeight + 1,
        };
      });
      const yOf = (sel: string) => buttons.find((b) => b.sel === sel)?.top ?? 0;
      return {
        capable,
        viewport,
        noOverflowX: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        noOverflowY: document.documentElement.scrollHeight <= document.documentElement.clientHeight,
        hasOldCampaignStrip: Boolean(document.querySelector('#menu-campaign-strip')),
        rowOrderValid:
          yOf('#btn-mode-journey') < yOf('#btn-mode-daily') &&
          yOf('#btn-mode-daily') < yOf('#btn-mode-random') &&
          yOf('#btn-mode-random') < yOf('#btn-menu-gallery'),
        dailySameRow: Math.abs(yOf('#btn-mode-daily') - yOf('#btn-mode-daily-library')) < 4,
        randomCustomSameRow: Math.abs(yOf('#btn-mode-random') - yOf('#btn-mode-custom')) < 4,
        buttons,
      };
    });

    expect(menuAudit.capable).toBe('yes');
    expect(menuAudit.viewport).toContain('viewport-fit=cover');
    expect(menuAudit.noOverflowX).toBe(true);
    expect(menuAudit.noOverflowY).toBe(true);
    expect(menuAudit.hasOldCampaignStrip).toBe(false);
    expect(menuAudit.rowOrderValid).toBe(true);
    expect(menuAudit.dailySameRow).toBe(true);
    expect(menuAudit.randomCustomSameRow).toBe(true);
    for (const btn of menuAudit.buttons) {
      expect(btn.inBounds, `${btn.sel} out of viewport`).toBe(true);
      expect(btn.height, `${btn.sel} touch target too short`).toBeGreaterThanOrEqual(36);
    }
    await expect(page.locator('#menu-journey-main')).toHaveText('Play Jewel Heart');
    await page.screenshot({ path: path.join(RESULTS_DIR, 'start-menu.png') });

    // 5. Verify Spacious Settings Drawer (4 individual Special Pearl cards + Replay Tutorial + Haptics + Install Guide)
    await page.locator('#btn-menu-settings').click();
    await expect(page.locator('#overlay-settings')).toBeVisible();
    await expect(page.locator('.special-guide-card')).toHaveCount(4);
    await expect(page.locator('#btn-replay-tutorial')).toBeVisible();
    await expect(page.locator('#btn-test-haptic')).toBeVisible();
    await page.locator('#overlay-settings').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.screenshot({ path: path.join(RESULTS_DIR, 'settings-specials.png') });
    await page.locator('#overlay-settings').evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.locator('[data-solar-preset="18.25"]').click();
    expect((await page.evaluate(() => window.__GAME_TEST__!.getState())).timeMode).toBe('manual');
    await page.locator('#btn-solar-auto').click();
    expect((await page.evaluate(() => window.__GAME_TEST__!.getState())).timeMode).toBe('auto');
    await page.locator('#btn-close-settings').click();
    await expect(page.locator('#overlay-settings')).toBeHidden();

    // 6. Verify Theme-Synced 1-Column Square Level Select with 55 Levels/Campaign, 11 Visual Tier Dividers & Cached Bitmap Previews!
    await page.locator('#btn-menu-gallery').click();
    await expect(page.locator('#overlay-gallery')).toBeVisible();
    await expect(page.locator('#overlay-gallery')).toHaveAttribute('data-view-theme', '0');
    await expect(page.locator('#chapter-tabs .chapter-tab')).toHaveCount(4);
    await expect(page.locator('#chapter-tier-pills .tier-pill')).toHaveCount(11);
    await expect(page.locator('#gallery-grid .gallery-tier-divider')).toHaveCount(11);
    await expect(page.locator('#gallery-grid .square-level-card')).toHaveCount(55);
    await expect(page.locator('#gallery-grid img.embroidery-preview-svg')).toHaveCount(55);
    // Confirm Endless & Seed controls are completely removed from Level Select!
    await expect(page.locator('#overlay-gallery #seed-form')).toHaveCount(0);
    await expect(page.locator('#overlay-gallery #seed-diff-picker')).toHaveCount(0);

    // Wait for radial rAF bitmap hydration and assert all 55 cached previews decoded cleanly!
    await page.waitForFunction(
      () => {
        const imgs = Array.from(document.querySelectorAll('#gallery-grid img.embroidery-preview-svg')) as HTMLImageElement[];
        return imgs.length === 55 && imgs.every((img) => img.complete && img.naturalWidth > 0);
      },
      undefined,
      { timeout: 5_000 },
    );

    // Confirm 1-column square proportions & sequential locking (Lvl 1 done, Lvl 2 unlocked/current, Lvl 3 locked)
    const cardGeom = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#gallery-grid .square-level-card')) as HTMLElement[];
      const r0 = cards[0]?.getBoundingClientRect();
      const r1 = cards[1]?.getBoundingClientRect();
      const lockedStyle = cards[2] ? getComputedStyle(cards[2]).borderTopStyle : '';
      return {
        singleCol: Boolean(r0 && r1 && Math.abs(r0.left - r1.left) < 2 && r1.top > r0.bottom),
        aspectRatio: r0 ? r0.width / Math.max(1, r0.height) : 0,
        lockedBorderStyle: lockedStyle,
      };
    });
    expect(cardGeom.singleCol).toBe(true);
    expect(cardGeom.aspectRatio).toBeGreaterThan(0.92);
    expect(cardGeom.aspectRatio).toBeLessThan(1.08);
    expect(cardGeom.lockedBorderStyle).toBe('solid');
    await expect(page.locator('#gallery-grid .square-level-card[data-level-index="0"]')).toHaveClass(/is-completed/);
    await expect(page.locator('#gallery-grid .square-level-card[data-level-index="1"]')).toHaveAttribute('data-locked', 'false');
    await expect(page.locator('#gallery-grid .square-level-card[data-level-index="1"]')).toHaveClass(/is-current/);
    await expect(page.locator('#gallery-grid .square-level-card[data-level-index="2"]')).toHaveAttribute('data-locked', 'true');
    await page.screenshot({ path: path.join(RESULTS_DIR, 'level-select-jewel.png') });

    // Switch Campaign tabs -> Verify sheet theme styling + live background sync!
    await page.locator('#chapter-tabs .chapter-tab[data-chapter-id="1"]').click();
    await expect(page.locator('#overlay-gallery')).toHaveAttribute('data-view-theme', '1');
    expect((await page.evaluate(() => window.__GAME_TEST__!.getState())).themeIndex).toBe(1);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'level-select-neon.png') });

    await page.locator('#chapter-tabs .chapter-tab[data-chapter-id="2"]').click();
    await expect(page.locator('#overlay-gallery')).toHaveAttribute('data-view-theme', '2');
    await page.screenshot({ path: path.join(RESULTS_DIR, 'level-select-pop.png') });

    await page.locator('#chapter-tabs .chapter-tab[data-chapter-id="0"]').click();
    await page.locator('#btn-close-gallery').click();
    await expect(page.locator('#overlay-gallery')).toBeHidden();

    // 6b. Visually verify live sculpted Square .1 Fun Breather Boards (Cyber Arcade L41 Space Invader & Pop Studio L11 Pop Smile)!
    await page.evaluate(async () => {
      window.__GAME_TEST__!.enterGame();
      window.__GAME_TEST__!.loadLevel(95); // Campaign 1 L41: Arcade Sprite (8x8 Space Invader, 34 tiles, 3 colors)
      await window.__GAME_TEST__!.stepTicks(6, false);
    });
    if (await page.locator('#tutorial-tooltip').isVisible()) {
      await page.locator('#btn-tooltip-dismiss').click();
    }
    const invaderState = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(invaderState.levelName).toBe('Arcade Sprite');
    expect(invaderState.totalPearls).toBe(34);
    expect(invaderState.gridCols).toBe(8);
    expect(invaderState.gridRows).toBe(8);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'fun-shape-invader.png') });

    await page.evaluate(async () => {
      window.__GAME_TEST__!.loadLevel(120); // Campaign 2 L11: Pop Smile (6x6 Smiley, 18 tiles, 3 colors)
      await window.__GAME_TEST__!.stepTicks(6, false);
    });
    if (await page.locator('#tutorial-tooltip').isVisible()) {
      await page.locator('#btn-tooltip-dismiss').click();
    }
    const smileState = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(smileState.levelName).toBe('Pop Smile');
    expect(smileState.totalPearls).toBe(18);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'fun-shape-smile.png') });

    // 6c. Visually verify GLOWING Locked Pearl side locks across Jewel, Neon, and Pop Locked Showcases!
    for (const [lvlId, wantName, file] of [
      [31, 'Gilded Vault', 'locked-redesign-jewel.png'],
      [86, 'Firewall Lock', 'locked-redesign-neon.png'],
      [141, 'Boxed Edition', 'locked-redesign-pop.png'],
    ] as const) {
      await page.evaluate(async (id) => {
        window.__GAME_TEST__!.loadLevel(id);
        await window.__GAME_TEST__!.stepTicks(6, false);
      }, lvlId);
      if (await page.locator('#tutorial-tooltip').isVisible()) {
        await page.locator('#btn-tooltip-dismiss').click();
      }
      const lockSt = await page.evaluate(() => window.__GAME_TEST__!.getState());
      expect(lockSt.levelName).toBe(wantName);
      expect(lockSt.tiles.some((t) => t.special === 'locked' && t.lockedNow)).toBe(true);
      await page.screenshot({ path: path.join(RESULTS_DIR, file) });
    }
    await page.evaluate(() => window.__GAME_TEST__!.openStartMenu());

    // 7. Verify Daily Stitch Completion -> Saved into Daily Library with Miniature SVG Preview + Replay!
    await page.locator('#btn-mode-daily').click();
    await page.evaluate(async () => {
      window.__GAME_TEST__!.loadDaily(20261125);
      await window.__GAME_TEST__!.stepTicks(3, true);
      for (let i = 0; i < 45; i++) {
        const cur = window.__GAME_TEST__!.getState();
        if (cur.phase === 'complete') break;
        const mv = window.__GAME_TEST__!.hint();
        if (mv < 0) break;
        window.__GAME_TEST__!.tapTile(mv);
        await window.__GAME_TEST__!.stepTicks(20, true);
      }
      await window.__GAME_TEST__!.stepTicks(24, true);
    });
    const dailySolved = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(dailySolved.phase).toBe('complete');
    expect(dailySolved.gallery.dailyHistoryCount).toBeGreaterThanOrEqual(1);

    await page.evaluate(() => window.__GAME_TEST__!.openStartMenu());
    await page.locator('#btn-mode-daily-library').click();
    await expect(page.locator('#overlay-daily-library')).toBeVisible();
    await expect(page.locator('#daily-library-grid .square-level-card')).toHaveCount(1);
    await expect(page.locator('#daily-library-grid .embroidery-preview-svg')).toHaveCount(1);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'daily-library.png') });
    await page.locator('#btn-close-daily-library').click();

    // 8. Verify Dedicated Random Studio (Seed on top, Style picker, Difficulty picker, Completed Archive!)
    await page.locator('#btn-mode-random').click();
    await expect(page.locator('#overlay-random')).toBeVisible();
    await expect(page.locator('#random-style-picker .style-pill-btn')).toHaveCount(5);
    await expect(page.locator('#seed-diff-picker .seed-diff-pill')).toHaveCount(4);

    // Choose explicit Pop Art style (2) + Easy (5x5) + Seed 551234 -> solve -> verify appears in archive!
    await page.locator('#random-style-picker .style-pill-btn[data-random-style="2"]').click();
    await page.locator('#seed-diff-picker .seed-diff-pill[data-seed-difficulty="0"]').click();
    await page.locator('#input-custom-seed').fill('551234');
    await page.locator('#btn-play-seed').click();
    await expect(page.locator('#overlay-random')).toBeHidden();
    await page.evaluate(async () => {
      await window.__GAME_TEST__!.stepTicks(3, true);
    });
    const randStart = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(randStart.mode).toBe('mandala');
    expect(randStart.themeIndex).toBe(2);
    expect(randStart.gridCols).toBe(5);
    expect(randStart.seed).toBe(551234);

    await page.evaluate(async () => {
      for (let i = 0; i < 32; i++) {
        const cur = window.__GAME_TEST__!.getState();
        if (cur.phase === 'complete') break;
        const mv = window.__GAME_TEST__!.hint();
        if (mv < 0) break;
        window.__GAME_TEST__!.tapTile(mv);
        await window.__GAME_TEST__!.stepTicks(20, true);
      }
      await window.__GAME_TEST__!.stepTicks(24, true);
    });
    await page.evaluate(() => window.__GAME_TEST__!.openStartMenu());
    await page.locator('#btn-mode-random').click();
    await expect(page.locator('#random-history-grid .square-level-card')).toHaveCount(1);
    await expect(page.locator('#random-history-grid .embroidery-preview-svg')).toHaveCount(1);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'random-studio.png') });
    await page.locator('#btn-close-random').click();

    // 9. Verify New Custom Mode Builder (Style, Width 5..8, Height 5..8, Colors 3..6, Special Pearl toggles)
    await page.locator('#btn-mode-custom').click();
    await expect(page.locator('#overlay-custom')).toBeVisible();
    await page.locator('#custom-style-picker .style-pill-btn[data-custom-theme="3"]').click();
    await page.locator('#custom-cols-picker .seg-btn[data-custom-cols="6"]').click();
    await page.locator('#custom-rows-picker .seg-btn[data-custom-rows="5"]').click();
    await page.locator('#custom-colors-picker .seg-btn[data-custom-colors="4"]').click();
    await expect(page.locator('#overlay-custom')).toHaveAttribute('data-view-theme', '3');
    await expect(page.locator('#custom-size-readout')).toHaveText('6 × 5');
    await page.screenshot({ path: path.join(RESULTS_DIR, 'custom-builder.png') });

    await page.locator('#btn-start-custom').click();
    await expect(page.locator('#overlay-custom')).toBeHidden();
    await page.evaluate(() => window.__GAME_TEST__!.stepTicks(3, true));
    const customSt = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(customSt.mode).toBe('custom');
    expect(customSt.themeIndex).toBe(3);
    expect(customSt.gridCols).toBe(6);
    expect(customSt.gridRows).toBe(5);
    expect(customSt.renderer.validationErrors).toEqual([]);

    // Solve this Custom pattern and verify it is saved into Custom Mode's Completed Archive with SVG preview!
    await page.evaluate(async () => {
      for (let i = 0; i < 42; i++) {
        const cur = window.__GAME_TEST__!.getState();
        if (cur.phase === 'complete') break;
        const mv = window.__GAME_TEST__!.hint();
        if (mv < 0) break;
        window.__GAME_TEST__!.tapTile(mv);
        await window.__GAME_TEST__!.stepTicks(18, true);
      }
      await window.__GAME_TEST__!.stepTicks(24, true);
    });
    const customDone = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(customDone.phase).toBe('complete');
    expect(customDone.gallery.customHistoryCount).toBeGreaterThanOrEqual(1);

    await page.evaluate(() => window.__GAME_TEST__!.openStartMenu());
    await page.locator('#btn-mode-custom').click();
    await expect(page.locator('#custom-history-grid .square-level-card')).toHaveCount(1);
    await expect(page.locator('#custom-history-grid .embroidery-preview-svg')).toHaveCount(1);
    await page.locator('#overlay-custom').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.screenshot({ path: path.join(RESULTS_DIR, 'custom-archive.png') });
    await page.locator('#btn-close-custom').click();

    // 10. Verify First-Encounter Special Pearl Tooltips
    await page.evaluate(async () => {
      window.__GAME_TEST__!.enterGame();
      // Load 8x8 Grand Masterpiece finale (Level 49) which has Hidden & Locked pearls not yet encountered in Easy/Daily!
      window.__GAME_TEST__!.loadLevel(49);
      await window.__GAME_TEST__!.stepTicks(3, false);
    });
    const specialTipSt = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(specialTipSt.activeTooltipTitle, 'First-encounter Special Pearl tooltip should appear').toBeTruthy();
    await page.screenshot({ path: path.join(RESULTS_DIR, 'special-tooltip.png') });
    await page.locator('#btn-tooltip-dismiss').click();

    // 10b. Visually verify Hardcore Level 55 Eternal Diadem (full 64/64 board, 6 glowing Locked + 9 Hidden + 3 Hearts)!
    await page.evaluate(async () => {
      window.__GAME_TEST__!.loadLevel(54);
      await window.__GAME_TEST__!.stepTicks(6, false);
    });
    if (await page.locator('#tutorial-tooltip').isVisible()) {
      await page.locator('#btn-tooltip-dismiss').click();
    }
    const hc55 = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(hc55.levelName).toBe('Eternal Diadem');
    expect(hc55.totalPearls).toBe(64);
    expect(hc55.tiles.filter((t) => t.special === 'locked').length).toBeGreaterThanOrEqual(6);
    expect(hc55.tiles.filter((t) => t.special === 'hidden').length).toBeGreaterThanOrEqual(9);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'hardcore-l55-jewel.png') });

    // 11. Verify ALL 4 Worlds Visual Pop, Contrast & Saturation + Final-Color Victory Rush Mode
    const chapterSamples = [
      { level: 2, expectedTheme: 0, file: 'theme-0-jewel.png' },
      { level: 57, expectedTheme: 1, file: 'theme-1-neon.png' },
      { level: 112, expectedTheme: 2, file: 'theme-2-popart.png' },
      { level: 167, expectedTheme: 3, file: 'theme-3-prism.png' },
    ];
    const themeCaptures: Buffer[] = [];
    await page.evaluate(async () => {
      window.__GAME_TEST__!.setTimeOfDayOverride(12.5);
      await window.__GAME_TEST__!.stepTicks(2, true);
    });
    for (const sample of chapterSamples) {
      await page.evaluate(async (lvl) => {
        window.__GAME_TEST__!.loadLevel(lvl);
        await window.__GAME_TEST__!.stepTicks(3, false);
      }, sample.level);
      const st = await page.evaluate(() => window.__GAME_TEST__!.getState());
      expect(st.themeIndex).toBe(sample.expectedTheme);
      expect(st.renderer.validationErrors).toEqual([]);
      const buf = await page.screenshot({ path: path.join(RESULTS_DIR, sample.file) });
      themeCaptures.push(buf);
    }

    const analyzeCanvasPng = async (png: Buffer) => {
      const b64 = png.toString('base64');
      return page.evaluate(async (dataUrl) => {
        const img = new Image();
        img.src = dataUrl;
        await img.decode();
        const w = 96;
        const h = 208;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0, w, h);
        const y0 = Math.floor(h * 0.15);
        const y1 = Math.floor(h * 0.85);
        const data = ctx.getImageData(0, y0, w, y1 - y0).data;
        const lums: number[] = [];
        const sats: number[] = [];
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i] / 255;
          const g = data[i + 1] / 255;
          const b = data[i + 2] / 255;
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          lums.push(0.299 * r + 0.587 * g + 0.114 * b);
          sats.push(maxC > 0.05 ? (maxC - minC) / maxC : 0);
        }
        lums.sort((a, b) => a - b);
        sats.sort((a, b) => a - b);
        const pct = (arr: number[], p: number) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))];
        return {
          p10Lum: pct(lums, 0.1),
          p95Lum: pct(lums, 0.95),
          p95Sat: pct(sats, 0.95),
        };
      }, `data:image/png;base64,${b64}`);
    };

    const jewelMetrics = await analyzeCanvasPng(themeCaptures[0]);
    const neonMetrics = await analyzeCanvasPng(themeCaptures[1]);
    const popMetrics = await analyzeCanvasPng(themeCaptures[2]);
    const prismMetrics = await analyzeCanvasPng(themeCaptures[3]);
    expect(jewelMetrics.p95Lum - jewelMetrics.p10Lum).toBeGreaterThan(0.35);
    expect(jewelMetrics.p95Sat).toBeGreaterThan(0.55);
    expect(neonMetrics.p10Lum).toBeLessThan(0.38);
    expect(neonMetrics.p95Sat).toBeGreaterThan(0.60);
    expect(popMetrics.p95Sat).toBeGreaterThan(0.65);
    expect(prismMetrics.p95Sat).toBeGreaterThan(0.55);

    // Final-Color Victory Rush Mode + Auto-Resolve Queue check on Level 3
    await page.evaluate(async () => {
      window.__GAME_TEST__!.loadLevel(2);
      await window.__GAME_TEST__!.stepTicks(3, true);
      for (let i = 0; i < 30; i++) {
        const cur = window.__GAME_TEST__!.getState();
        if (cur.phase === 'complete' || cur.finalColorMode) break;
        const mv = window.__GAME_TEST__!.hint();
        if (mv < 0) break;
        window.__GAME_TEST__!.tapTile(mv);
        await window.__GAME_TEST__!.stepTicks(16, true);
      }
      await window.__GAME_TEST__!.stepTicks(6, false);
    });
    const rushSt = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(rushSt.finalColorMode).toBe(true);
    expect(rushSt.audio.finalRushMode).toBe(true);
    await expect(page.locator('#swatch-caption')).toHaveText('FINISH');

    // 12. Reload -> Returning player must skip intro straight to Start Menu with all archives persisted!
    const versionRes = await request.get('/version.json');
    expect(versionRes.status()).toBe(200);
    const versionJson = await versionRes.json();
    expect(typeof versionJson.buildId).toBe('string');
    expect(versionJson.buildId.length).toBeGreaterThan(4);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__GAME_TEST__), undefined, { timeout: 15_000 });
    await page.evaluate(async () => {
      await window.__GAME_TEST__!.ready();
    });
    const reloaded = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(reloaded.screen).toBe('menu');
    expect(reloaded.onboardingCompleted).toBe(true);
    expect(reloaded.gallery.completedCuratedIds).toContain(0);
    expect(reloaded.gallery.dailyHistoryCount).toBeGreaterThanOrEqual(1);
    expect(reloaded.gallery.randomHistoryCount).toBeGreaterThanOrEqual(1);
    expect(reloaded.gallery.customHistoryCount).toBeGreaterThanOrEqual(1);

    // 13. Verify In-App PWA Update Banner appears cleanly on Start Menu, stays hidden during active gameplay, and dismisses cleanly!
    await expect(page.locator('#update-banner')).toBeHidden();
    await page.evaluate(() => window.__GAME_TEST__!.simulateUpdateAvailable());
    await expect(page.locator('#update-banner')).toBeVisible();
    await page.screenshot({ path: path.join(RESULTS_DIR, 'update-banner.png') });
    await page.evaluate(() => window.__GAME_TEST__!.enterGame());
    await expect(page.locator('#update-banner')).toBeHidden();
    await page.evaluate(() => window.__GAME_TEST__!.openStartMenu());
    await expect(page.locator('#update-banner')).toBeVisible();
    await page.locator('#btn-dismiss-update').click();
    await expect(page.locator('#update-banner')).toBeHidden();

    // 14. Verify Star-Tier Card Borders (3★ Full, 2★ Dashed, 1★ Corners), Auto-Start at Active Frontier, Visual Tier Dividers & Floating Back-to-Top!
    await page.evaluate(() => {
      const raw = localStorage.getItem('pearl-loom-gallery-v2');
      const parsed = raw ? JSON.parse(raw) : { catalogVersion: 6, completedCurated: {} };
      parsed.catalogVersion = 6;
      parsed.completedCurated = {
        ...parsed.completedCurated,
        0: { bestScore: 14650, bestStars: 3, bestMaxStreak: 12, completedAt: '2026-11-29' },
        1: { bestScore: 11820, bestStars: 2, bestMaxStreak: 8, completedAt: '2026-11-29' },
        2: { bestScore: 9840, bestStars: 1, bestMaxStreak: 5, completedAt: '2026-11-29' },
        3: { bestScore: 17980, bestStars: 3, bestMaxStreak: 13, completedAt: '2026-11-29' },
        4: { bestScore: 13910, bestStars: 2, bestMaxStreak: 9, completedAt: '2026-11-29' },
        5: { bestScore: 12150, bestStars: 1, bestMaxStreak: 6, completedAt: '2026-11-29' },
      };
      localStorage.setItem('pearl-loom-gallery-v2', JSON.stringify(parsed));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__GAME_TEST__), undefined, { timeout: 15_000 });
    await page.evaluate(async () => {
      await window.__GAME_TEST__!.ready();
    });

    await page.locator('#btn-menu-gallery').click();
    await expect(page.locator('#overlay-gallery')).toBeVisible();
    await page.waitForFunction(
      () => {
        const imgs = Array.from(document.querySelectorAll('#gallery-grid img.embroidery-preview-svg')) as HTMLImageElement[];
        return imgs.length === 55 && imgs.every((img) => img.complete && img.naturalWidth > 0);
      },
      undefined,
      { timeout: 5_000 },
    );

    // Must automatically start scrolled straight to current active Level 7 (index 6, in Tier 2) with floating ↑ Top button visible!
    const frontierView = await page.evaluate(() => {
      const sheet = document.getElementById('overlay-gallery')!;
      const cur = document.querySelector('#gallery-grid .square-level-card.is-current') as HTMLElement | null;
      const sr = sheet.getBoundingClientRect();
      const cr = cur?.getBoundingClientRect();
      return {
        scrollTop: sheet.scrollTop,
        currentLevelIdx: cur?.dataset.levelIndex ?? '',
        inViewport: Boolean(cr && cr.top < sr.bottom && cr.bottom > sr.top),
      };
    });
    expect(frontierView.currentLevelIdx).toBe('6');
    expect(frontierView.scrollTop).toBeGreaterThan(1500);
    expect(frontierView.inViewport).toBe(true);
    await expect(page.locator('#btn-gallery-top')).toBeVisible();
    const fabGeom = await page.locator('#btn-gallery-top').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, right: r.right };
    });
    expect(fabGeom.top).toBeGreaterThan(720);
    expect(fabGeom.bottom).toBeLessThanOrEqual(845);
    expect(fabGeom.right).toBeGreaterThan(330);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'level-select-top-fab.png') });

    // Assert Star-Tier Border classes & precision SVG overlays
    await expect(page.locator('#gallery-grid .square-level-card[data-level-index="0"]')).toHaveClass(/is-stars-3/);
    await expect(page.locator('#gallery-grid .square-level-card[data-level-index="0"] .card-star-frame')).toHaveCount(0);
    await expect(page.locator('#gallery-grid .square-level-card[data-level-index="1"]')).toHaveClass(/is-stars-2/);
    await expect(page.locator('#gallery-grid .square-level-card[data-level-index="1"] .card-star-frame-2')).toHaveCount(1);
    await expect(page.locator('#gallery-grid .square-level-card[data-level-index="2"]')).toHaveClass(/is-stars-1/);
    await expect(page.locator('#gallery-grid .square-level-card[data-level-index="2"] .card-star-frame-1')).toHaveCount(1);
    // Tier 1 divider should show ✓ 5/5 cleared state!
    await expect(page.locator('#gallery-grid .gallery-tier-divider').first()).toHaveClass(/is-done/);

    // Capture Tier 11 Hardcore visual divider + Level 51 Crown Labyrinth card!
    await page.evaluate(() => {
      const sheet = document.getElementById('overlay-gallery')!;
      const div10 = document.querySelectorAll('#gallery-grid .gallery-tier-divider')[10] as HTMLElement;
      const sr = sheet.getBoundingClientRect();
      const dr = div10.getBoundingClientRect();
      sheet.scrollTop = Math.max(0, Math.round(sheet.scrollTop + (dr.top - sr.top) - 24));
    });
    await expect(page.locator('#gallery-grid .gallery-tier-divider.is-hardcore')).toHaveCount(1);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'level-select-hardcore-tier.png') });

    // Tap floating ↑ Top pill -> smoothly jumps back to scrollTop === 0 and hides FAB!
    await page.locator('#btn-gallery-top').click();
    await page.waitForFunction(() => (document.getElementById('overlay-gallery')?.scrollTop ?? 999) < 4, undefined, {
      timeout: 4_000,
    });
    await expect(page.locator('#btn-gallery-top')).toBeHidden();

    // Scroll cleanly to showcase 3★ full solid border + 2★ dashed line border
    await page.evaluate(() => {
      const sheet = document.getElementById('overlay-gallery')!;
      const card0 = document.querySelector('#gallery-grid .square-level-card[data-level-index="0"]') as HTMLElement;
      const sr = sheet.getBoundingClientRect();
      const cr = card0.getBoundingClientRect();
      sheet.scrollTop = Math.max(0, Math.round(sheet.scrollTop + (cr.top - sr.top) - 24));
    });
    await page.screenshot({ path: path.join(RESULTS_DIR, 'star-borders-3-2.png') });

    // Scroll cleanly to showcase 2★ dashed line border + 1★ corners-only border
    await page.evaluate(() => {
      const sheet = document.getElementById('overlay-gallery')!;
      const card1 = document.querySelector('#gallery-grid .square-level-card[data-level-index="1"]') as HTMLElement;
      const sr = sheet.getBoundingClientRect();
      const cr = card1.getBoundingClientRect();
      sheet.scrollTop = Math.max(0, Math.round(sheet.scrollTop + (cr.top - sr.top) - 24));
    });
    await page.screenshot({ path: path.join(RESULTS_DIR, 'star-borders-2-1.png') });

    // Scroll cleanly to showcase bold Tier 2 visual divider between Level 5 (2★) and Level 6 (1★)
    await page.evaluate(() => {
      const sheet = document.getElementById('overlay-gallery')!;
      const div1 = document.querySelectorAll('#gallery-grid .gallery-tier-divider')[1] as HTMLElement;
      const sr = sheet.getBoundingClientRect();
      const dr = div1.getBoundingClientRect();
      sheet.scrollTop = Math.max(0, Math.round(sheet.scrollTop + (dr.top - sr.top) - 260));
    });
    await page.screenshot({ path: path.join(RESULTS_DIR, 'star-borders-divider.png') });

    // 15. Verify v3.4 Level & Daily Leaderboards (Level Select Rank Pills, Top-3 Podium, Inline Name Edit, Pop Art Theme & Completion Spotlight)!
    // Scroll back to Level 1 & Level 2 cards so rank pills are cleanly visible in Level Select
    await page.evaluate(() => {
      const sheet = document.getElementById('overlay-gallery')!;
      sheet.scrollTop = 0;
    });
    const lvl0RankPill = page.locator('#gallery-grid .square-level-card[data-level-index="0"] .card-rank-btn');
    const lvl6RankPill = page.locator('#gallery-grid .square-level-card[data-level-index="6"] .card-rank-btn');
    await expect(lvl0RankPill).toBeVisible();
    await expect(lvl0RankPill).toContainText('#');
    await expect(lvl6RankPill).toContainText('Ranks');
    // Locked Level 8 (index 7) must NOT show a rank pill
    await expect(page.locator('#gallery-grid .square-level-card[data-level-index="7"] .card-rank-btn')).toHaveCount(0);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'leaderboard-level-select.png') });

    // Record scrollTop before tapping rank pill to prove closing leaderboard preserves exact scroll position!
    await page.evaluate(() => {
      const sheet = document.getElementById('overlay-gallery')!;
      sheet.scrollTop = 320;
    });
    const scrollBeforeLb = await page.evaluate(() => document.getElementById('overlay-gallery')!.scrollTop);
    await lvl0RankPill.click();
    await expect(page.locator('#overlay-leaderboard')).toBeVisible();
    await expect(page.locator('#btn-gallery-top')).toBeHidden();
    await expect(page.locator('#overlay-leaderboard')).toHaveAttribute('data-view-theme', '0');
    await expect(page.locator('#lb-podium .lb-pedestal')).toHaveCount(3);
    await expect(page.locator('#lb-list .lb-row').first()).toBeVisible();

    // Edit Player Name inline inside Leaderboard Sheet and confirm live update & persistence!
    await page.locator('#btn-lb-edit-name').click();
    await expect(page.locator('#lb-name-form')).toBeVisible();
    await page.locator('#input-lb-player-name').fill('Patrick');
    await page.locator('#btn-lb-name-save').click();
    await expect(page.locator('#lb-name-form')).toBeHidden();
    await expect(page.locator('#lb-player-name-label')).toHaveText('Patrick');
    await expect(page.locator('#lb-you-banner')).toContainText('Patrick');
    // v4.0.0 Star Targets bar: Level 1 thresholds are 6,900 / 10,400 and the seeded 14,650 run has reached both
    await expect(page.locator('#lb-star-targets')).toBeVisible();
    await expect(page.locator('#lb-star-targets .lb-star-target')).toHaveCount(2);
    await expect(page.locator('#lb-star-targets .lb-star-target.is-reached')).toHaveCount(2);
    await expect(page.locator('#lb-star-targets')).toContainText('6,900');
    await expect(page.locator('#lb-star-targets')).toContainText('10,400');
    await expect(page.locator('#lb-you-banner .lb-you-star-gap')).toHaveCount(0);
    const namedState = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(namedState.playerName).toBe('Patrick');
    await page.screenshot({ path: path.join(RESULTS_DIR, 'leaderboard-sheet-jewel.png') });

    // Close leaderboard -> Level Select remains visible at exact preserved scrollTop!
    await page.locator('#btn-close-leaderboard').click();
    await expect(page.locator('#overlay-leaderboard')).toBeHidden();
    await expect(page.locator('#overlay-gallery')).toBeVisible();
    const scrollAfterLb = await page.evaluate(() => document.getElementById('overlay-gallery')!.scrollTop);
    expect(Math.abs(scrollAfterLb - scrollBeforeLb)).toBeLessThanOrEqual(2);

    // Switch to Pop Art campaign (chapter 2) and inspect theme-synced Pop Art Leaderboard Sheet (unranked Play CTA)
    await page.locator('#chapter-tabs .chapter-tab[data-chapter-id="2"]').click();
    const popRankPill = page.locator('#gallery-grid .square-level-card[data-level-index="110"] .card-rank-btn');
    await expect(popRankPill).toBeVisible();
    await popRankPill.click();
    await expect(page.locator('#overlay-leaderboard')).toBeVisible();
    await expect(page.locator('#overlay-leaderboard')).toHaveAttribute('data-view-theme', '2');
    await expect(page.locator('#lb-you-banner')).toContainText('Not Ranked Yet');
    await expect(page.locator('#lb-star-targets')).toBeVisible();
    await expect(page.locator('#lb-star-targets .lb-star-target.is-reached')).toHaveCount(0);
    await expect(page.locator('#lb-star-targets')).toContainText('Score targets for this board');
    await page.screenshot({ path: path.join(RESULTS_DIR, 'leaderboard-sheet-pop.png') });
    await page.locator('#btn-close-leaderboard').click();

    // Complete Level 2 (index 1, Jewel Atelier) and verify Compact Rank Spotlight + Neighbor Rivals on #overlay-complete!
    await page.evaluate(async () => {
      window.__GAME_TEST__!.enterGame();
      window.__GAME_TEST__!.loadLevel(1);
      await window.__GAME_TEST__!.stepTicks(3, true);
      for (let i = 0; i < 40; i++) {
        const cur = window.__GAME_TEST__!.getState();
        if (cur.phase === 'complete') break;
        const mv = window.__GAME_TEST__!.hint();
        if (mv < 0) break;
        window.__GAME_TEST__!.tapTile(mv);
        // Deliberate mid-board fumbles (Undo + re-tap resets the streak) keep this run below the ★★★ score target
        if (i >= 3 && i <= 12) {
          window.__GAME_TEST__!.undo();
          window.__GAME_TEST__!.tapTile(mv);
        }
        await window.__GAME_TEST__!.stepTicks(18, true);
      }
      await window.__GAME_TEST__!.stepTicks(28, false);
    });
    await expect(page.locator('#overlay-complete')).toBeVisible();
    await expect(page.locator('#complete-name-card')).toBeHidden();
    await expect(page.locator('#complete-star-gap')).toBeVisible();
    // Hint-guided run lands below 3★: the pill names the exact points missing to the next star
    await expect(page.locator('#complete-star-gap')).toContainText(/\+[\d,]+ pts to ★★★?/);
    const gapState = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(gapState.stars).toBeLessThan(3);
    await expect(page.locator('#complete-rank-card')).toBeVisible();
    await expect(page.locator('#complete-rank-ladder .complete-ladder-row.is-you')).toHaveCount(1);
    await expect(page.locator('#complete-rank-ladder .complete-ladder-row.is-you')).toContainText('Patrick');
    await page.screenshot({ path: path.join(RESULTS_DIR, 'leaderboard-complete.png') });

    // Tapping "View Full Top 50 ->" opens leaderboard cleanly over completion modal, and Escape key closes it!
    await page.locator('#btn-complete-leaderboard').click();
    await expect(page.locator('#overlay-leaderboard')).toBeVisible();
    await expect(page.locator('#lb-you-banner')).toContainText('Patrick');
    // Sticky golden missing-points tag + highlighted next-star target while under 3★
    await expect(page.locator('#lb-you-banner .lb-you-star-gap')).toBeVisible();
    await expect(page.locator('#lb-you-banner .lb-you-star-gap')).toContainText(/\+[\d,]+ pts to ★★★?/);
    await expect(page.locator('#lb-star-targets .lb-star-target.is-next')).toHaveCount(1);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'leaderboard-star-targets.png') });
    await page.keyboard.press('Escape');
    await expect(page.locator('#overlay-leaderboard')).toBeHidden();
    await expect(page.locator('#overlay-complete')).toBeVisible();

    // 16. Verify Cross-Platform Settings Player & Sync Card + Tablet/Desktop Centered Sheet Framing!
    await page.evaluate(() => window.__GAME_TEST__!.openSheet('settings'));
    await expect(page.locator('#overlay-settings')).toBeVisible();
    await expect(page.locator('#settings-sync-card')).toBeVisible();
    await expect(page.locator('#input-settings-player-name')).toHaveValue('Patrick');
    await page.locator('#settings-sync-card').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(RESULTS_DIR, 'settings-sync.png') });
    await page.keyboard.press('Escape');
    await expect(page.locator('#overlay-settings')).toBeHidden();

    // Verify Tablet/Desktop width (900x852) keeps sheets crisply centered at <= 460px instead of stretching full-bleed!
    await page.setViewportSize({ width: 900, height: 852 });
    await page.evaluate(() => window.__GAME_TEST__!.openLeaderboard(0));
    await expect(page.locator('#overlay-leaderboard')).toBeVisible();
    const desktopSheetBox = await page.locator('#overlay-leaderboard').boundingBox();
    expect(desktopSheetBox).toBeTruthy();
    expect(desktopSheetBox!.width).toBeLessThanOrEqual(465);
    expect(desktopSheetBox!.x).toBeGreaterThan(180);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'desktop-tablet-leaderboard.png') });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 393, height: 852 });

    // 17. Verify v3.6 Directional Row / Column Clear Glow Trail & Color-Matched Floating Pill!
    const lineClearMeta = await page.evaluate(async () => {
      window.__GAME_TEST__!.enterGame();
      window.__GAME_TEST__!.loadLevel(0);
      await window.__GAME_TEST__!.stepTicks(4, true);

      const initial = window.__GAME_TEST__!.getState();
      // Find a row (>= 2 pearls) containing a Left/Right exit pearl, or a column (>= 2 pearls) with Up/Down exit pearl
      const byRow = new Map<number, typeof initial.tiles>();
      const byCol = new Map<number, typeof initial.tiles>();
      for (const t of initial.tiles) {
        if (!t.alive) continue;
        byRow.set(t.row, [...(byRow.get(t.row) ?? []), t]);
        byCol.set(t.col, [...(byCol.get(t.col) ?? []), t]);
      }

      let group: typeof initial.tiles = [];
      let finisherIdx = -1;
      for (const [, tiles] of byRow) {
        if (tiles.length < 2) continue;
        const fin = tiles.find((t) => t.dir === 1 || t.dir === 3);
        if (fin) {
          group = tiles;
          finisherIdx = fin.index;
          break;
        }
      }
      if (finisherIdx < 0) {
        for (const [, tiles] of byCol) {
          if (tiles.length < 2) continue;
          const fin = tiles.find((t) => t.dir === 0 || t.dir === 2);
          if (fin) {
            group = tiles;
            finisherIdx = fin.index;
            break;
          }
        }
      }

      // Clear every OTHER pearl in that row/column first, let earlier flights settle to 0-FPS idle, then clear the final axis-matched pearl!
      for (const t of group) {
        if (t.index !== finisherIdx) {
          window.__GAME_TEST__!.tapTile(t.index);
          await window.__GAME_TEST__!.stepTicks(16, true);
        }
      }
      await window.__GAME_TEST__!.stepTicks(90, true);
      await window.__GAME_TEST__!.stepTicks(1, false);

      const beforeEvents = window.__GAME_TEST__!.getState().events.lineClearEvents;
      const tapped = window.__GAME_TEST__!.tapTile(finisherIdx);
      const livePill = document.querySelector('.fx-callout-lineclear') as HTMLElement | null;
      const pillText = livePill?.textContent ?? '';
      const pillAccent = livePill?.style.getPropertyValue('--fx-accent') ?? '';
      // Advance 5 ticks (~83ms) and render 1 clean WebGPU frame mid-sweep across the emptied lane!
      await window.__GAME_TEST__!.stepTicks(5, false);
      const after = window.__GAME_TEST__!.getState();
      return {
        tapped,
        beforeEvents,
        afterEvents: after.events.lineClearEvents,
        kind: after.events.lastLineClearKind,
        dir: after.events.lastLineClearDir,
        color: after.events.lastLineClearColor,
        pillText,
        pillAccent,
      };
    });
    expect(lineClearMeta.tapped).toBe(true);
    expect(lineClearMeta.afterEvents).toBeGreaterThan(lineClearMeta.beforeEvents);
    expect([1, 2]).toContain(lineClearMeta.kind);
    expect(lineClearMeta.pillText).toMatch(/(ROW|COLUMN) CLEAR!/);
    expect(lineClearMeta.pillAccent).toMatch(/^#[0-9a-f]{6}$/i);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'line-clear-trail.png') });

    // 18. Verify v3.9 Replay Score Delta Pill & German Language Switcher!
    await page.evaluate(async () => {
      for (let i = 0; i < 40; i++) {
        const cur = window.__GAME_TEST__!.getState();
        if (cur.phase === 'complete') break;
        const mv = window.__GAME_TEST__!.hint();
        if (mv < 0) break;
        window.__GAME_TEST__!.tapTile(mv);
        await window.__GAME_TEST__!.stepTicks(18, true);
      }
      await window.__GAME_TEST__!.stepTicks(28, false);
    });
    await expect(page.locator('#overlay-complete')).toBeVisible();
    await expect(page.locator('#complete-delta-pill')).toBeVisible();
    // Score-based stars: the missing-points pill shows only while the replay is still below ★★★
    const replayState = await page.evaluate(() => window.__GAME_TEST__!.getState());
    if (replayState.stars < 3) {
      await expect(page.locator('#complete-star-gap')).toBeVisible();
    } else {
      await expect(page.locator('#complete-star-gap')).toBeHidden();
    }
    await page.locator('#btn-complete-menu').click();
    await expect(page.locator('#overlay-start-menu')).toBeVisible();

    await page.evaluate(() => window.__GAME_TEST__!.openSheet('settings'));
    await expect(page.locator('#overlay-settings')).toBeVisible();
    await page.locator('#settings-language-card button[data-lang-pref="de"]').click();
    await expect(page.locator('#overlay-settings h2')).toHaveText('Einstellungen');
    await page.screenshot({ path: path.join(RESULTS_DIR, 'settings-german.png') });
    await page.locator('#settings-language-card button[data-lang-pref="en"]').click();
    await expect(page.locator('#overlay-settings h2')).toHaveText('Settings');
    await page.keyboard.press('Escape');
    await expect(page.locator('#overlay-settings')).toBeHidden();

    expect(consoleErrors, `Console errors: ${consoleErrors.join('\n')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join('\n')}`).toEqual([]);
    expect(failedResponses, `Failed HTTP responses: ${failedResponses.join('\n')}`).toEqual([]);
  });

  test('verifies v3.7 Seasonal Events & Winter Advent (December 1-24 gating, Christmas WebGPU world, festive music, leaderboard & Off-Season Advanced archive)', async ({
    page,
    context,
    request,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    const configJson = await (await request.get('/config.json')).json();
    await context.route('**/config.json', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...configJson,
          leaderboard: {
            ...configJson.leaderboard,
            mode: 'mock',
            apiBaseUrl: '',
          },
        }),
      });
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__GAME_TEST__), undefined, { timeout: 25_000 });
    await page.evaluate(async () => {
      await window.__GAME_TEST__!.ready();
      window.__GAME_TEST__!.skipIntro();
      window.__GAME_TEST__!.setCalendarDateOverride('2026-12-01');
      window.__GAME_TEST__!.openStartMenu();
    });

    // 1. December 1: Start Menu shows Winter Advent banner; Day 1 open, Day 2 locked ("Unlocks Dec 2")
    await expect(page.locator('#btn-mode-seasonal')).toBeVisible();
    await page.screenshot({ path: path.join(RESULTS_DIR, 'christmas-start-menu.png') });
    await page.locator('#btn-mode-seasonal').click();
    await expect(page.locator('#overlay-events')).toBeVisible();
    await expect(page.locator('#overlay-events')).toHaveAttribute('data-view-theme', '4');
    await expect(page.locator('#events-grid .square-level-card[data-event-day="1"]')).toHaveAttribute('data-locked', 'false');
    await expect(page.locator('#events-grid .square-level-card[data-event-day="2"]')).toHaveAttribute('data-locked', 'true');
    await expect(page.locator('#events-grid .square-level-card[data-event-day="2"] .square-lock-overlay')).toContainText('Unlocks Dec 2');
    await page.screenshot({ path: path.join(RESULTS_DIR, 'christmas-advent-sheet.png') });

    // 2. December 2: BOTH Day 1 and Day 2 unlock automatically without beating Day 1; Day 3 remains locked!
    await page.evaluate(() => {
      window.__GAME_TEST__!.setCalendarDateOverride('2026-12-02');
    });
    await expect(page.locator('#events-grid .square-level-card[data-event-day="1"]')).toHaveAttribute('data-locked', 'false');
    await expect(page.locator('#events-grid .square-level-card[data-event-day="2"]')).toHaveAttribute('data-locked', 'false');
    await expect(page.locator('#events-grid .square-level-card[data-event-day="3"]')).toHaveAttribute('data-locked', 'true');

    // 3. Launch Day 1 -> verify Theme 4 (Winter Advent) WebGPU rendering + Christmas celesta music!
    await page.locator('#events-grid .square-level-card[data-event-day="1"]').click();
    await page.evaluate(async () => {
      await window.__GAME_TEST__!.stepTicks(6, false);
    });
    const xmasPlayState = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(xmasPlayState.mode).toBe('event');
    expect(xmasPlayState.themeIndex).toBe(4);
    expect(xmasPlayState.audio.seasonalMode).toBe('christmas');
    expect(xmasPlayState.seasonal.activeEventId).toBe('christmas');
    expect(xmasPlayState.seasonal.activeEventDay).toBe(1);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'christmas-gameplay.png') });

    // 4. Complete Day 1 -> verify Winter Advent Complete modal, Rank Spotlight & Christmas-themed Leaderboard Sheet!
    await page.evaluate(async () => {
      for (let i = 0; i < 40; i++) {
        const cur = window.__GAME_TEST__!.getState();
        if (cur.phase === 'complete') break;
        const mv = window.__GAME_TEST__!.hint();
        if (mv < 0) break;
        window.__GAME_TEST__!.tapTile(mv);
        await window.__GAME_TEST__!.stepTicks(18, true);
      }
      await window.__GAME_TEST__!.stepTicks(28, false);
    });
    await expect(page.locator('#overlay-complete')).toBeVisible();
    await expect(page.locator('#complete-eyebrow')).toContainText('WINTER ADVENT · DAY 1 COMPLETE');
    await expect(page.locator('#complete-rank-card')).toBeVisible();
    await page.locator('#btn-complete-leaderboard').click();
    await expect(page.locator('#overlay-leaderboard')).toBeVisible();
    await expect(page.locator('#overlay-leaderboard')).toHaveAttribute('data-view-theme', '4');
    await page.screenshot({ path: path.join(RESULTS_DIR, 'christmas-leaderboard.png') });
    await page.keyboard.press('Escape');

    // 5. Off-Season (July 15): hidden from Start Menu, accessible inside Settings -> Advanced -> Seasonal Events with ALL 24 doors open!
    await page.evaluate(() => {
      window.__GAME_TEST__!.setCalendarDateOverride('2026-07-15');
      window.__GAME_TEST__!.openStartMenu();
    });
    await expect(page.locator('#btn-mode-seasonal')).toBeHidden();
    await page.locator('#btn-menu-settings').click();
    await expect(page.locator('#overlay-settings')).toBeVisible();
    await page.locator('#btn-settings-events').scrollIntoViewIfNeeded();
    await page.locator('#btn-settings-events').click();
    await expect(page.locator('#overlay-events')).toBeVisible();
    await expect(page.locator('#events-grid .square-level-card[data-locked="false"]')).toHaveCount(24);
    await expect(page.locator('#events-grid .square-level-card[data-locked="true"]')).toHaveCount(0);
    await page.evaluate(() => {
      window.__GAME_TEST__!.setCalendarDateOverride(null);
    });

    expect(consoleErrors, `Console errors: ${consoleErrors.join('\n')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join('\n')}`).toEqual([]);
    expect(failedResponses, `Failed HTTP responses: ${failedResponses.join('\n')}`).toEqual([]);
  });

  test('verifies Issue #11 Pearl Boutique: Start Menu Profile Pill, +3★ level award, Try-On preview, Star purchase, and custom Leaderboard avatar', async ({
    page,
    context,
    request,
  }) => {
    fs.mkdirSync(RESULTS_DIR, { recursive: true });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    const configRes = await request.get('/config.json');
    const configJson = await configRes.json();
    await context.route('**/config.json', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...configJson,
          leaderboard: { ...configJson.leaderboard, mode: 'mock' },
        }),
      });
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__GAME_TEST__), undefined, { timeout: 25_000 });
    await page.evaluate(async () => {
      await window.__GAME_TEST__!.ready();
      window.__GAME_TEST__!.skipIntro();
      window.__GAME_TEST__!.openStartMenu();
    });

    // 1. Start Menu Profile Pill fits cleanly on iPhone 16 (393x852) with ★ 0
    await expect(page.locator('#btn-menu-profile')).toBeVisible();
    await expect(page.locator('#menu-profile-stars')).toHaveText('★ 0');
    const pillBox = await page.locator('#btn-menu-profile').boundingBox();
    expect(pillBox).toBeTruthy();
    expect(pillBox!.x).toBeGreaterThanOrEqual(0);
    expect(pillBox!.x + pillBox!.width).toBeLessThanOrEqual(340);

    // 2. Complete Level 1 cleanly (0 hints, 0 tray) -> verify +3★ badge & Boutique shortcut on Complete modal
    await page.locator('#btn-mode-journey').click();
    await page.evaluate(async () => {
      for (let i = 0; i < 40; i++) {
        const cur = window.__GAME_TEST__!.getState();
        if (cur.phase === 'complete') break;
        const t =
          cur.tiles.find((x) => x.alive && x.unblocked && cur.activeColors.includes(x.color)) ??
          cur.tiles.find((x) => x.alive && x.unblocked);
        if (!t) break;
        window.__GAME_TEST__!.tapTile(t.index);
        await window.__GAME_TEST__!.stepTicks(24, true);
      }
      await window.__GAME_TEST__!.stepTicks(28, false);
    });
    await expect(page.locator('#overlay-complete')).toBeVisible();
    await expect(page.locator('#complete-stars-earned')).toBeVisible();
    await expect(page.locator('#complete-stars-earned')).toContainText('+3 ★');

    const postWinState = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(postWinState.starWallet.available).toBe(3);

    // 3. Open Pearl Boutique from Start Menu Profile Pill
    await page.locator('#btn-complete-menu').click();
    await expect(page.locator('#menu-profile-stars')).toHaveText('★ 3');
    await page.locator('#btn-menu-profile').click();
    await expect(page.locator('#overlay-boutique')).toBeVisible();
    await expect(page.locator('#boutique-wallet-pill')).toHaveText('★ 3');
    await page.screenshot({ path: path.join(RESULTS_DIR, 'boutique-sheet.png') });

    // 4. Switch to Emblems tab, Try-On locked Heart emblem (3★) without spending stars, then Buy
    await page.locator('[data-boutique-tab="emblem"]').click();
    await page.locator('.boutique-card[data-cosmetic-id="emblem-heart"]').click();
    await expect(page.locator('#boutique-wallet-pill')).toHaveText('★ 3');
    await expect(page.locator('#boutique-stage-avatar .emblem-emblem-heart')).toBeVisible();
    await expect(page.locator('#btn-boutique-buy')).toBeEnabled();
    await page.locator('#btn-boutique-buy').click();

    await expect(page.locator('#boutique-wallet-pill')).toHaveText('★ 0');
    const afterBuyState = await page.evaluate(() => window.__GAME_TEST__!.getState());
    expect(afterBuyState.starWallet.earned).toBe(3);
    expect(afterBuyState.starWallet.spent).toBe(3);
    expect(afterBuyState.starWallet.available).toBe(0);
    expect(afterBuyState.avatar.emblem).toBe('emblem-heart');

    // 5. Close Boutique -> Start Menu pill & Leaderboard both show custom Heart emblem!
    await page.locator('#btn-close-boutique').click();
    await expect(page.locator('#overlay-boutique')).toBeHidden();
    await expect(page.locator('#menu-profile-stars')).toHaveText('★ 0');
    await expect(page.locator('#menu-profile-avatar .emblem-emblem-heart')).toBeVisible();

    await page.evaluate(() => window.__GAME_TEST__!.openLeaderboard(0));
    await expect(page.locator('#overlay-leaderboard')).toBeVisible();
    await expect(page.locator('#lb-identity-avatar .emblem-emblem-heart')).toBeVisible();
    await expect(page.locator('#btn-lb-open-boutique')).toBeVisible();
    await page.screenshot({ path: path.join(RESULTS_DIR, 'leaderboard-custom-avatar.png') });

    expect(consoleErrors, `Console errors: ${consoleErrors.join('\n')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join('\n')}`).toEqual([]);
    expect(failedResponses, `Failed HTTP responses: ${failedResponses.join('\n')}`).toEqual([]);
  });
});
