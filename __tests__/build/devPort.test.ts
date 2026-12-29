/**
 * @jest-environment node
 */
import { AddressInfo } from 'net';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

import {
  assertNotRunning,
  listenOnDevPort,
  saveRunning,
} from '../../build/dev-port';

const handler: http.RequestListener = (_, res) => res.end();
const portOf = (server: http.Server) => (server.address() as AddressInfo).port;

const servers: http.Server[] = [];
const listen = async (options: { devPort?: string; firstPort?: number }) => {
  const server: http.Server = await listenOnDevPort(handler, {
    devPort: undefined,
    ...options,
  });
  servers.push(server);
  return portOf(server);
};

// A port the system just handed out, so the tests stay away from 3173, where a
// developer's own dev:hot may be running.
const occupyPort = async () => {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, 'localhost', resolve);
  });
  servers.push(server);
  return portOf(server);
};

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-port-'));
});

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise((resolve) => server.close(resolve)))
  );
  fs.rmSync(dir, { recursive: true });
});

describe('listenOnDevPort', () => {
  it('moves on to a later port when the first one is taken', async () => {
    const taken = await occupyPort();
    const port = await listen({ firstPort: taken });
    expect(port).toBeGreaterThan(taken);
    expect(port).toBeLessThan(taken + 20);
  });

  it('gives servers that start together different ports', async () => {
    const taken = await occupyPort();
    const ports = await Promise.all(
      [1, 2, 3].map(() => listen({ firstPort: taken }))
    );
    expect(new Set([taken, ...ports]).size).toBe(4);
  });

  it('fails rather than leave a port set with DEV_PORT', async () => {
    const taken = await occupyPort();
    await expect(listen({ devPort: String(taken) })).rejects.toThrow(
      `端口 ${taken} 已被占用`
    );
  });

  it.each(['0', '65536', '31.5', 'abc'])(
    'rejects DEV_PORT=%s',
    async (devPort) => {
      await expect(listen({ devPort })).rejects.toThrow('DEV_PORT');
    }
  );
});

describe('assertNotRunning', () => {
  const output = '/checkout-a/dist';
  let record: string;
  beforeEach(() => {
    record = path.join(dir, 'cache', 'dist.json');
  });

  it('allows a start when nothing was recorded', async () => {
    await expect(assertNotRunning(output, record)).resolves.toBeUndefined();
  });

  it('refuses while the recorded server is up', async () => {
    const port = await occupyPort();
    saveRunning(output, port, record);
    await expect(assertNotRunning(output, record)).rejects.toThrow(
      `端口 ${port}，pid ${process.pid}`
    );
  });

  it('ignores a record copied from another checkout', async () => {
    saveRunning('/checkout-b/dist', await occupyPort(), record);
    await expect(assertNotRunning(output, record)).resolves.toBeUndefined();
  });

  it('ignores a record whose port is closed', async () => {
    const port = await occupyPort();
    await new Promise((resolve) => servers.pop()!.close(resolve));
    saveRunning(output, port, record);
    await expect(assertNotRunning(output, record)).resolves.toBeUndefined();
  });

  it('ignores a record whose process is gone', async () => {
    const port = await occupyPort();
    saveRunning(output, port, record);
    const { pid, ...rest } = JSON.parse(fs.readFileSync(record, 'utf8'));
    expect(pid).toBe(process.pid);
    // above the highest pid macOS and Linux hand out
    fs.writeFileSync(record, JSON.stringify({ ...rest, pid: 2 ** 30 }));
    await expect(assertNotRunning(output, record)).resolves.toBeUndefined();
  });
});
