import { expect, test, type Page } from '@playwright/test';
import type { SimSnapshot } from '../src/simulation/types';

const URL = '/?e2e';

interface TestApi {
  startRun(seed?: number): void;
  pause(): void;
  getState(): SimSnapshot | null;
  save(): void;
  clickUnitAt(x: number, y: number, additive?: boolean): void;
  mode(): string;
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

  test('sets numbered drop-off zones, selects a soldier drop-off, and clears the route after Continue', async ({ page }, testInfo) => {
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
    const soldier = friendlies[1]!;
    Object.assign(jeep, { role: 'jeep_transport', health: 135, jeepPassengers: [], pos: { x: 480, y: 600 }, prevPos: { x: 480, y: 600 }, path: [], moveGoal: null, pinned: false });
    delete jeep.aboardJeepId;
    Object.assign(soldier, { role: 'rifleman', health: 100, pos: { x: 200, y: 300 }, prevPos: { x: 200, y: 300 }, path: [], moveGoal: null, pinned: false });
    delete soldier.aboardJeepId;
    delete soldier.jeepDropoff;
    staged.units = staged.units.filter((unit) => unit.team !== 'friendly' || unit === jeep || unit === soldier);
    await call<void>(page, 'pause');
    await page.evaluate((snapshot) => localStorage.setItem('lastline/save/v1', JSON.stringify(snapshot)), staged);
    await page.reload();
    await page.locator('#btn-continue').click();
    await page.locator('#btn-resume').click();

    await call<void>(page, 'clickUnitAt', 480, 600);
    await expect(page.locator('#btn-jeep-route')).toBeVisible();
    await expect(page.locator('#btn-jeep-route')).toHaveText('Set Jeep route');
    await page.locator('#btn-jeep-route').click();
    expect(await call<string>(page, 'mode')).toBe('jeepRoute');
    await expect(page.locator('#btn-jeep-route')).toHaveText('Finish route setup');
    await expect(page.locator('#mode-hint')).toContainText('drop-off zone D1');

    await call<void>(page, 'clickUnitAt', 400, 600);
    await expect.poll(async () => (await getState(page))!.units.find((unit) => unit.role === 'jeep_transport')?.jeepRoute?.dropoffs.length).toBe(1);
    await expect(page.locator('#mode-hint')).toContainText('drop-off zone D2');
    await call<void>(page, 'clickUnitAt', 620, 600);
    await call<void>(page, 'clickUnitAt', 620, 460);
    await expect(page.locator('#btn-jeep-route')).toHaveText('Finish route setup');
    await page.locator('#btn-jeep-route').click();
    expect(await call<string>(page, 'mode')).toBe('none');
    const routed = (await getState(page))!;
    const routedJeep = routed.units.find((unit) => unit.role === 'jeep_transport')!;
    expect(routedJeep.jeepRoute?.dropoffs).toHaveLength(3);
    await expect(page.locator('#btn-clear-jeep-route')).toBeVisible();
    await expect(page.locator('.jeep-route-marker.pickup')).toHaveCount(0);
    await expect(page.locator('.jeep-route-marker.dropoff-1')).toHaveText('D1');
    await expect(page.locator('.jeep-route-marker.dropoff-2')).toHaveText('D2');
    await expect(page.locator('.jeep-route-marker.dropoff-3')).toHaveText('D3');

    const currentSoldier = (await getState(page))!.units.find((unit) => unit.role === 'rifleman')!;
    await call<void>(page, 'clickUnitAt', currentSoldier.pos.x, currentSoldier.pos.y);
    await expect(page.locator('#jeep-dropoff-controls')).toBeVisible();
    await expect(page.locator('#btn-jeep-dropoff')).toHaveCount(0);
    const dropoffValues = await page.locator('#jeep-dropoff-select option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
    expect(dropoffValues).toEqual(['0', '1', '2', '3']);
    await page.locator('#jeep-dropoff-select').selectOption('2');
    await expect.poll(async () => (await getState(page))!.units.find((unit) => unit.role === 'rifleman')?.jeepDropoff).toBe(2);
    await expect(page.locator('#sel-action')).toContainText('Drop-off 2');
    await page.screenshot({ path: testInfo.outputPath('jeep-route.png') });

    await call<void>(page, 'save');
    await page.reload();
    await page.locator('#btn-continue').click();
    await page.locator('#btn-resume').click();
    const restored = (await getState(page))!;
    expect(restored.units.find((unit) => unit.role === 'jeep_transport')?.jeepRoute?.dropoffs).toHaveLength(3);
    expect(restored.units.find((unit) => unit.role === 'rifleman')?.jeepDropoff).toBe(2);
    await expect(page.locator('.jeep-route-marker.pickup')).toHaveCount(0);
    await expect(page.locator('.jeep-route-marker.dropoff-1')).toHaveText('D1');
    await expect(page.locator('.jeep-route-marker.dropoff-3')).toHaveText('D3');
    const movingJeep = restored.units.find((unit) => unit.role === 'jeep_transport')!;
    await call<void>(page, 'clickUnitAt', movingJeep.pos.x, movingJeep.pos.y);
    await expect(page.locator('#btn-clear-jeep-route')).toBeVisible();
    await page.locator('#btn-clear-jeep-route').click();
    await expect.poll(async () => (await getState(page))!.units.find((unit) => unit.role === 'jeep_transport')?.jeepRoute).toBeUndefined();
    await expect(page.locator('#btn-jeep-route')).toHaveText('Set Jeep route');
    expect(errors).toEqual([]);
  });
});
