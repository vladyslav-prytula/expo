import { createConnectMiddleware } from '@expo/metro/metro';
import type { ConfigT } from '@expo/metro/metro-config';
import { once } from 'node:events';
import type http from 'node:http';
import net from 'node:net';

import type { MetroBundlerDevServer } from '../MetroBundlerDevServer';
import { runServer } from '../runServer-fork';

jest.mock('@expo/metro/metro', () => ({ createConnectMiddleware: jest.fn() }));

describe('runServer', () => {
  it('keeps running when a client resets a refused WebSocket connection', async () => {
    const server = await startServer();
    try {
      const { port } = server.address() as net.AddressInfo;
      const upgraded = once(server, 'upgrade');
      const client = net.connect(port, '127.0.0.1');
      // The Android emulator connects through this host, which is not a loopback host.
      client.write(
        'GET /message HTTP/1.1\r\n' +
          `Host: 10.0.2.2:${port}\r\n` +
          'Connection: Upgrade\r\n' +
          'Upgrade: websocket\r\n' +
          'Sec-WebSocket-Version: 13\r\n' +
          'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n'
      );
      const [response] = await once(client, 'data');
      expect(response.toString()).toMatch(/^HTTP\/1\.1 403 /);

      const [, serverSocket] = (await upgraded) as [http.IncomingMessage, net.Socket];
      const closed = new Promise<boolean>((resolve) => serverSocket.once('close', resolve));
      client.resetAndDestroy();

      // `true` means that the reset reached the server as a socket error. An unhandled socket error
      // is an uncaught exception, which makes Jest fail this suite.
      expect(await closed).toBe(true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

async function startServer() {
  jest.mocked(createConnectMiddleware).mockResolvedValue({
    middleware: Object.assign(jest.fn(), { use: jest.fn() }),
    metroServer: { getBundler: jest.fn(), getCreateModuleId: jest.fn() },
    end: jest.fn(),
  } as unknown as Awaited<ReturnType<typeof createConnectMiddleware>>);

  const { server } = await runServer(
    {} as MetroBundlerDevServer,
    { projectRoot: '/app', watchFolders: [], server: { port: 0 } } as unknown as ConfigT,
    { host: '127.0.0.1' },
    { mockServer: false }
  );
  return server;
}
