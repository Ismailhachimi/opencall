import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { isPrivateAddress } from '../integrations/webhook-dispatcher.js';
import { readWebPage } from './web-page.js';

let server: Server | undefined;
afterEach(() => server?.close());
const serve = async (listener: RequestListener) => {
  server = createServer(listener);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
};
const anywhere = () => false;

describe('our own network stays closed', () => {
  it('knows private addresses, however they are written', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.20.0.5',
      '192.168.1.1',
      '169.254.169.254',
      '0.0.0.0',
      '100.64.0.1',
      '::1',
      '::',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:a00:1',
      '64:ff9b::7f00:1',
      '2002:7f00:1::',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ['93.184.216.34', '172.32.0.1', '2606:4700::1', '::ffff:5db8:d822']) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });

  it('refuses them in an address, also behind a name', async () => {
    let asked = 0;
    const port = await serve((_, res) => {
      asked++;
      res.end();
    });
    for (const host of ['127.0.0.1', 'localhost', '2130706433', '0x7f.1', '[::ffff:127.0.0.1]', '[::1]']) {
      await expect(readWebPage(`http://${host}:${port}/`), host).rejects.toThrow('private network');
    }
    await expect(readWebPage('file:///etc/passwd')).rejects.toThrow('Only http');
    await expect(readWebPage('http://user:pass@example.com/')).rejects.toThrow('password');
    expect(asked).toBe(0);
  });

  it('checks again at each redirection', async () => {
    const port = await serve((_, res) => res.writeHead(302, { Location: `http://[::1]:${port}/` }).end());
    const page = readWebPage(`http://127.0.0.1:${port}/`, (ip) => ip === '::1');
    await expect(page).rejects.toThrow('private network');
  });
});

describe('reading a page', () => {
  it('follows redirections and understands old alphabets', async () => {
    const port = await serve((req, res) => {
      if (req.url === '/old') return res.writeHead(301, { Location: '/new' }).end();
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(Buffer.from('<meta charset="iso-8859-1"><p>Café à 2 €', 'latin1'));
    });
    const page = await readWebPage(`http://127.0.0.1:${port}/old`, anywhere);
    expect(page).toMatchObject({ url: `http://127.0.0.1:${port}/new`, html: true });
    expect(page.text).toContain('Café à');
  });

  it('stops at loops, errors, files and endless pages', async () => {
    const port = await serve((req, res) => {
      if (req.url === '/loop') return res.writeHead(302, { Location: '/loop' }).end();
      if (req.url === '/gone') return res.writeHead(404).end();
      if (req.url === '/file') return res.writeHead(200, { 'Content-Type': 'image/png' }).end();
      if (req.url === '/zipped') {
        return res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' }).end();
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      const more = () => {
        while (!res.destroyed && res.write('x'.repeat(65536)));
      };
      res.on('drain', more);
      more();
    });
    const read = (path: string) => readWebPage(`http://127.0.0.1:${port}${path}`, anywhere);
    await expect(read('/loop')).rejects.toThrow('too many times');
    await expect(read('/gone')).rejects.toThrow('404');
    await expect(read('/file')).rejects.toThrow('not a page of text');
    await expect(read('/zipped')).rejects.toThrow('compressed');
    await expect(read('/endless')).rejects.toThrow('too large');
  });
});
