import { expect, test, type Page } from '@playwright/test';
import type { SimSnapshot } from '../src/simulation/types';

const URL = '/?e2e';

interface TestApi {
  startRun(seed?: number): void;
  pause(): void;
  getState(): SimSnapshot | null;
  save(): void;
  clickUnitAt(x: number, y: number, additive?: boolean): void;
}

async function call<R>(page: Page, method: keyof TestApi, ...args: unknown[]): Promise<R> {
  return page.evaluate(({ method: m, args: a }) => {
    const hook = (window as unknown as { __lastlineTest: TestApi }).__lastlineTest;
    return (hook[m] as (...xs: unknown[]) => R)(...a);
  }, { method, args });
}

const getState = (page: Page) => call<SimSnapshot | null>(page, 'getState');

test.describe('Jeep Transport', () => {
  test('loads four nearby infantry, unloads them, and preserves passengers through Continue', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('lastline/prefs/v1', JSON.stringify({ graphics: 'low', shadows: false, particles: false, muted: true, renderScale: .6 })));
    await page.goto(URL);
    await page.waitForFunction(() => (window as unknown as { __lastlineTest?: unknown }).__lastlineTest !== undefined);
    await call<void>(page, 'startRun', 7);
    const staged = (await getState(page))!;
    staged.scheduler.prepTicksLeft = 100_000;
    staged.weather = 'clear'; staged.weatherChangeTick = 100_000;
    const friendlies = staged.units.filter((unit) => unit.team === 'friendly');
    const jeep = friendlies[0]!;
    const template = friendlies.find((unit) => unit.role === 'rifleman') ?? friendlies[0]!;
    const nextId = staged.nextEntityId;
    const soldiers = Array.from({ length: 4 }, (_, i) => {
      const soldier = structuredClone(template);
      Object.assign(soldier, { id: nextId + i, role: 'rifleman', health: 100, pos: { x: 460 + i * 12, y: 580 }, prevPos: { x: 460 + i * 12, y: 580 }, path: [], moveGoal: null, pinned: false });
      delete soldier.aboardJeepId;
      delete soldier.jeepPassengers;
      return soldier;
    });
    Object.assign(jeep, { role: 'jeep_transport', health: 135, jeepPassengers: [], pos: { x: 480, y: 600 }, prevPos: { x: 480, y: 600 }, path: [], moveGoal: null, pinned: false });
    delete jeep.aboardJeepId;
    staged.units = staged.units.filter((unit) => unit.team !== 'friendly' || unit === jeep);
    staged.units.push(...soldiers);
    staged.nextEntityId = nextId + 4;
    await call<void>(page, 'pause');
    await page.evaluate((snapshot) => localStorage.setItem('lastline/save/v1', JSON.stringify(snapshot)), staged);
    await page.reload();
    await page.locator('#btn-continue').click();
    await page.locator('#btn-resume').click();

    await call<void>(page, 'clickUnitAt', 480, 600);
    await expect(page.locator('#btn-board-transport')).toBeVisible();
    await expect(page.locator('#btn-board-transport')).toHaveText('Load nearby infantry');
    await expect(page.locator('#btn-unload-transport')).toBeDisabled();
    await page.locator('#btn-board-transport').click();
    await expect.poll(async () => (await getState(page))!.units.find((unit) => unit.role === 'jeep_transport')?.jeepPassengers?.length).toBe(4);
    await expect(page.locator('#btn-unload-transport')).toBeEnabled();
    await expect(page.locator('#btn-unload-transport')).toHaveText('Unload passengers (4/4)');
    await expect(page.locator('#sel-action')).toContainText('4/4 passengers');
    await page.screenshot({ path: testInfo.outputPath('jeep-loaded.png') });

    // Passengers survive saving and Continue while still seated.
    await call<void>(page, 'save');
    await page.reload();
    await page.locator('#btn-continue').click();
    await page.locator('#btn-resume').click();
    const restored = (await getState(page))!;
    const restoredJeep = restored.units.find((unit) => unit.role === 'jeep_transport')!;
    expect(restoredJeep.jeepPassengers).toHaveLength(4);
    expect(restored.units.filter((unit) => unit.aboardJeepId === restoredJeep.id)).toHaveLength(4);

    await call<void>(page, 'clickUnitAt', 480, 600);
    await expect(page.locator('#btn-unload-transport')).toBeEnabled();
    await page.locator('#btn-unload-transport').click();
    await expect.poll(async () => (await getState(page))!.units.find((unit) => unit.role === 'jeep_transport')?.jeepPassengers?.length).toBe(0);
    const unloaded = (await getState(page))!;
    expect(unloaded.units.filter((unit) => unit.aboardJeepId !== undefined)).toHaveLength(0);
    expect(errors).toEqual([]);
  });
});
