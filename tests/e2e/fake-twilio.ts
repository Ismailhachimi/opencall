import { randomBytes, randomInt } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';

export const MASTER = { sid: `AC${'9'.repeat(32)}`, token: 'e2e-only-master-token' };
const sid = (prefix: string) => prefix + randomBytes(16).toString('hex');
const body = async (req: IncomingMessage) => {
  let text = '';
  for await (const chunk of req) text += chunk;
  return Object.fromEntries(new URLSearchParams(text));
};

interface Account {
  sid: string;
  token: string;
  name: string;
  status: string;
  numbers: {
    sid: string;
    phone_number: string;
    friendly_name: string;
    trunk_sid: string | null;
    voice_url: string;
    papers: { BundleSid?: string; AddressSid?: string };
  }[];
  /** Identity files, with the kind of number they are for. */
  bundles: { sid: string; status: string; type: string; document: string; address: string }[];
}

/**
 * Stands for Twilio's REST APIs, as their documentation describes them. It keeps accounts, sells numbers, and like
 * the real one refuses French numbers without an approved identity file. Unknown requests fail loudly.
 */
export class FakeTwilio {
  readonly accounts = new Map<string, Account>();
  readonly requests: string[] = [];
  price = '1.15';
  /** The next purchase is made, but its answer never arrives. */
  loseNextAnswer = false;
  private server!: Server;

  open(sidValue = sid('AC'), token = sid('')): Account {
    const account = { sid: sidValue, token, name: '', status: 'active', numbers: [], bundles: [] };
    this.accounts.set(sidValue, account);
    return account;
  }
  approve(account: Account, type = 'local') {
    const [document, address] = [sid('RD'), sid('AD')];
    account.bundles.push({ sid: sid('BU'), status: 'twilio-approved', type, document, address });
    return { document, address };
  }
  async start() {
    this.open(MASTER.sid, MASTER.token);
    this.server = createServer((req, res) => {
      const reply = (status: number, data: object = {}) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(status === 204 ? undefined : JSON.stringify(data));
      };
      this.handle(req, reply, () => req.socket.destroy()).catch((e) => reply(500, { message: String(e) }));
    });
    await new Promise<void>((resolve) => this.server.listen(8190, resolve));
  }
  stop() {
    this.server.closeAllConnections();
    this.server.close();
  }

  private async handle(
    req: IncomingMessage,
    reply: (status: number, data?: object) => void,
    vanish: () => void,
  ) {
    const url = new URL(req.url!, 'http://twilio');
    const { pathname: path, searchParams: query } = url;
    const form = await body(req);
    this.requests.push(`${req.method} ${path} ${Object.keys(form).join(',')}`);
    const [user, password] = Buffer.from(req.headers.authorization?.slice(6) ?? '', 'base64')
      .toString()
      .split(':');
    const me = this.accounts.get(user!);
    if (!me || me.token !== password || me.status !== 'active') return reply(401);
    const route = `${req.method} ${path.replace(`/2010-04-01/Accounts/${me.sid}`, '/me')}`;
    const refuse = (code: number, message: string) => reply(400, { code, message });

    if (route === 'POST /2010-04-01/Accounts.json') {
      const account = this.open();
      account.name = form.FriendlyName!;
      return reply(201, { sid: account.sid, auth_token: account.token, status: 'active' });
    }
    const other = route.match(/^POST \/2010-04-01\/Accounts\/(AC\w+)\.json$/)?.[1];
    if (other && me.sid === MASTER.sid) {
      this.accounts.get(other)!.status = form.Status!;
      return reply(200, { sid: other, status: form.Status });
    }
    if (route === 'GET /me.json') return reply(200, { sid: me.sid });

    // Trunk
    if (route === 'POST /v1/Trunks') return reply(201, { sid: `TK${me.sid.slice(2)}` });
    if (route.startsWith('DELETE /v1/Trunks/')) return reply(204);
    if (/^POST \/me\/SIP\/CredentialLists/.test(route)) return reply(201, { sid: 'CL1' });
    if (/^POST \/v1\/Trunks\/\w+\/CredentialLists$/.test(route)) return reply(201, { sid: 'CL1' });
    if (/^POST \/v1\/Trunks\/\w+\/OriginationUrls$/.test(route)) {
      const right = form.SipUrl === 'sip:sip.opencall.test:5060;transport=tcp';
      return right ? reply(201, { sid: 'OU1' }) : refuse(1, `Wrong SipUrl ${form.SipUrl}`);
    }
    if (/^POST \/v1\/Trunks\/\w+\/PhoneNumbers$/.test(route)) {
      me.numbers.find((n) => n.sid === form.PhoneNumberSid)!.trunk_sid = path.split('/')[3]!;
      return reply(201, {});
    }

    // Numbers for sale
    const country = path.match(/\/AvailablePhoneNumbers\/(\w\w)\//)?.[1];
    if (country) {
      if (!path.endsWith('/Local.json')) return reply(404, { code: 20404, message: 'Not found' });
      const offers = Array.from({ length: 3 }, () => {
        const middle = query.get('Contains') ?? '';
        const digits = String(randomInt(1e9)).padStart(9, '0');
        const local = `${digits.slice(0, 7 - middle.length)}${middle}`;
        return country === 'FR'
          ? { phone_number: `+3318${local}`, locality: 'Paris', region: null, address_requirements: 'any' }
          : {
              phone_number: `+1212${2 + randomInt(8)}${local.slice(-6)}`,
              locality: null,
              region: 'NY',
              address_requirements: 'none',
            };
      });
      return reply(200, { available_phone_numbers: offers });
    }
    if (/^GET \/v1\/PhoneNumbers\/Countries\/\w\w$/.test(route)) {
      return reply(200, {
        price_unit: 'USD',
        phone_number_prices: [{ number_type: 'local', base_price: '1.15', current_price: this.price }],
      });
    }

    // Identity files
    if (route === 'GET /me/Addresses.json')
      return reply(200, { addresses: [{ sid: `AD${'0'.repeat(32)}` }] });
    if (route === 'GET /v2/RegulatoryCompliance/Bundles') {
      const results = query.get('IsoCountry') === 'FR' ? me.bundles : [];
      return reply(200, { results: results.filter((b) => b.type === query.get('NumberType')) });
    }
    const bundle = me.bundles.find((b) => path.includes(b.sid));
    if (bundle && path.endsWith('/ItemAssignments')) {
      return reply(200, { results: [{ object_sid: sid('IT') }, { object_sid: bundle.document }] });
    }
    const owner = me.bundles.find((b) => path.endsWith(`/SupportingDocuments/${b.document}`));
    if (owner) return reply(200, { attributes: { address_sids: [owner.address] } });

    // Numbers bought
    if (route === 'GET /me/IncomingPhoneNumbers.json') {
      return reply(200, { incoming_phone_numbers: me.numbers, next_page_uri: null });
    }
    if (route === 'POST /me/IncomingPhoneNumbers.json') {
      const { PhoneNumber, TrunkSid, BundleSid, AddressSid } = form;
      if (PhoneNumber!.startsWith('+33')) {
        const file = me.bundles.find((b) => b.sid === BundleSid && b.status === 'twilio-approved');
        if (!file) return refuse(21649, 'Phone Number Requires a Bundle');
        if (file.address !== AddressSid) return refuse(21651, 'Address not in this bundle');
      }
      me.numbers.push({
        sid: sid('PN'),
        phone_number: PhoneNumber!,
        friendly_name: '',
        trunk_sid: TrunkSid!,
        voice_url: '',
        papers: { BundleSid, AddressSid },
      });
      if (this.loseNextAnswer) {
        this.loseNextAnswer = false;
        return vanish();
      }
      return reply(201, {});
    }
    const released = route.match(/^DELETE \/me\/IncomingPhoneNumbers\/(PN\w+)\.json$/)?.[1];
    if (released) {
      me.numbers = me.numbers.filter((n) => n.sid !== released);
      return reply(204);
    }
    reply(500, { message: `The imitation does not know ${route}` });
  }
}
