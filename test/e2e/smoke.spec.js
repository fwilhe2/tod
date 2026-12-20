// End-to-end smoke test against the production build: the game must boot
// without errors, render the street (not a black screen), and let a player
// start a run and type down a ghoul.
//
// CI browsers render WebGL in software at roughly one frame per second, so
// the test stops the game's own animation loop and drives the simulation and
// the render pipeline by hand.
import { test, expect } from '@playwright/test';

test('boots, renders and plays', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

  await page.goto('/?debug');
  await page.waitForFunction(() => window.game && window.renderer);
  await page.evaluate(() => window.renderer.setAnimationLoop(null));

  // advance game logic (and the world's animation) by `seconds` of game time
  const step = (seconds) => page.evaluate((s) => {
    const { game, world } = window;
    for (let t = 0; t < s; t += 1 / 30) world.update(game.advance(1 / 30), game.camera.position);
  }, seconds);

  // draw frames through the full pipeline: shadows, puddle reflection, bloom, grade
  const render = (frames = 3) => page.evaluate((n) => {
    const { game, world, post } = window;
    for (let i = 0; i < n; i++) {
      if (i > 0) world.renderReflection(game.camera);
      post.render(1 / 30, game.time);
    }
  }, frames);

  // skip the BIOS boot sequence to the menu, then insert a coin
  await page.keyboard.press('Enter');
  await step(3);
  expect(await page.evaluate(() => window.game.attract.phase)).toBe('pages');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.game.state !== 'title', null, { timeout: 5_000 });
  expect(await page.evaluate(() => window.game.state)).toBe('intro');

  // the 3D street must actually render (catches shader/NaN black screens)
  await step(1);
  await render();
  const png = await page.locator('canvas').first().screenshot();
  const stats = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let sum = 0, sq = 0, n = 0;
    for (let i = 0; i < d.length; i += 16) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += v; sq += v * v; n++; }
    const mean = sum / n;
    return { mean, std: Math.sqrt(sq / n - mean * mean) };
  }, png.toString('base64'));
  expect(stats.mean, 'scene is black').toBeGreaterThan(8);
  expect(stats.std, 'scene is a flat color').toBeGreaterThan(5);

  // wait for a ghoul to rise far enough to be targetable, then type its word
  let word;
  for (let i = 0; i < 40 && !word; i++) {
    await step(0.5);
    word = await page.evaluate(() => window.game.zombies.find((c) =>
      !c.isFloater && c.group.visible && c.state !== 'dying' && !(c.state === 'rise' && c.stateT < 0.6))?.word);
  }
  expect(word, 'no ghoul spawned').toBeTruthy();
  expect(await page.evaluate(() => window.game.state)).toBe('playing');
  await page.keyboard.type(word);
  await step(0.1);
  expect(await page.evaluate(() => window.game.kills)).toBe(1);
  expect(await page.evaluate(() => window.game.score)).toBeGreaterThan(0);

  // a frame with a ghoul, labels and muzzle flash on screen must render too
  await render(2);

  expect(errors).toEqual([]);
});
