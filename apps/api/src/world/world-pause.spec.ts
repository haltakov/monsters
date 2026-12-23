import {
  createHarness,
  resetDatabaseStandalone,
  sleep,
  waitFor,
  type Harness,
} from '../../test/harness';
import { TestClient } from '../../test/socket-client';
import { GuestService } from '../guest/guest.service';
import { WorldPersistenceService } from './world-persistence.service';

describe('empty world pause', () => {
  let harness: Harness;

  beforeEach(async () => {
    await resetDatabaseStandalone();
    harness = await createHarness({ runner: true, listen: true });
    harness.runner.pauseAfterMs = 100;
  });

  afterEach(async () => {
    await harness.close();
  });

  const paused = () => harness.runner.getStatus().paused;
  const tick = () => harness.runner.getState()!.tick;

  it('stops ticking when nobody is connected but keeps owning the world', async () => {
    await waitFor(paused);
    const at = tick();
    await sleep(500);
    expect(tick()).toBe(at);
    expect(harness.runner.getStatus()).toMatchObject({
      mode: 'running',
      ownsWorld: true,
    });
    const persistence = harness.app.get(WorldPersistenceService);
    await waitFor(
      async () =>
        (await persistence.loadCheckpoint(harness.runner.getWorld()!.id))!
          .tick === at,
    );
  });

  it('resumes without skipping ahead when a player joins, and pauses after they leave', async () => {
    await waitFor(paused);
    const before = harness.runner.getState()!.time;
    await sleep(1500);
    const { token } = await harness.app.get(GuestService).bootstrap();
    const client = new TestClient(harness.url, token);
    try {
      await client.connected();
      await client.join();
      await waitFor(() => harness.runner.getState()!.time > before);
      expect(harness.runner.getState()!.time - before).toBeLessThan(1);
      await client.waitForDeltas(3);
      await sleep(300);
      expect(paused()).toBe(false);
    } finally {
      client.close();
    }
    await waitFor(paused);
  });

  it('still applies queued edits while paused', async () => {
    await waitFor(paused);
    const entity = harness.runner.getState()!.entities[0];
    harness.runner.enqueue({
      type: 'updateDna',
      entityId: entity.id,
      dna: entity.dna,
      name: 'Renamed',
    });
    await waitFor(
      () =>
        harness.runner.getState()!.entities.find((e) => e.id === entity.id)
          ?.name === 'Renamed',
    );
    expect(paused()).toBe(true);
  });

  it('still performs the daily reset while paused', async () => {
    await waitFor(paused);
    const old = harness.runner.getState()!.entities[0].id;
    const due = new Date(Date.now() - 1000);
    await harness.prisma.world.update({
      where: { id: harness.runner.getWorld()!.id },
      data: { nextResetAt: due },
    });
    harness.runner.getWorld()!.nextResetAt = due;
    await waitFor(
      () =>
        harness.runner.isRunning &&
        !harness.runner.getState()!.entities.some((e) => e.id === old),
    );
    const at = tick();
    await sleep(300);
    expect(tick()).toBe(at);
  });
});
