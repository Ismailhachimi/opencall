import { createServer, type Server } from 'node:net';

/** A mail server that accepts everything and keeps it. Just enough SMTP for our own mailer. */
export class FakeMail {
  private readonly mails: { to: string; raw: string }[] = [];
  private server!: Server;

  start = () =>
    new Promise<void>((resolve) => {
      this.server = createServer((socket) => {
        let [buffer, to, inData] = ['', '', false];
        socket.on('error', () => undefined);
        socket.write('220 test\r\n');
        socket.on('data', (chunk) => {
          buffer += chunk.toString();
          while (true) {
            const end = buffer.indexOf(inData ? '\r\n.\r\n' : '\r\n');
            if (end < 0) return;
            const text = buffer.slice(0, end);
            buffer = buffer.slice(end + (inData ? 5 : 2));
            if (inData) {
              this.mails.push({ to, raw: text });
              inData = false;
              socket.write('250 kept\r\n');
              continue;
            }
            to = text.match(/^RCPT TO:<(.+?)>/i)?.[1] ?? to;
            inData = /^DATA/i.test(text);
            socket.write(inData ? '354 go\r\n' : /^QUIT/i.test(text) ? '221 bye\r\n' : '250 ok\r\n');
          }
        });
      }).listen(8191, resolve);
    });
  stop = () => this.server.close();

  /** The text of the emails for this address, decoded, newest last. */
  to = (address: string) =>
    this.mails
      .filter((m) => m.to === address)
      .map((m) =>
        Buffer.from(
          m.raw
            .replace(/=\r\n/g, '')
            .replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16))),
          'latin1',
        ).toString('utf8'),
      );
}
