import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { AvailableNumberView, NumberOffersView, NumberType } from '@opencall/contracts';
import { CONFIG, type Config } from '../common/config.js';
import { randomToken } from '../common/crypto.js';

export interface TwilioAccount {
  accountSid: string;
  authToken: string;
}
export interface TwilioSecret extends TwilioAccount {
  trunkSid: string;
  host: string;
  username: string;
  password: string;
}
interface IncomingNumber {
  sid: string;
  phone_number: string;
  friendly_name: string;
  trunk_sid: string | null;
  voice_url: string | null;
}
interface Offer {
  phone_number: string;
  locality: string | null;
  region: string | null;
  address_requirements: 'none' | 'any' | 'local' | 'foreign';
}
/** What Twilio asks for before it hands out a number in a regulated country. */
interface Papers {
  BundleSid?: string;
  AddressSid?: string;
}
type Bundle = { sid: string; status: string };

const SEARCH_PATH = { local: 'Local', mobile: 'Mobile', toll_free: 'TollFree' } as const;
const PRICE_NAME = { local: 'local', mobile: 'mobile', toll_free: 'toll free' } as const;
/** Twilio lists national numbers (09 in France) among the local ones, but checks them against their own file. */
const BUNDLE_TYPES = { local: ['local', 'national'], mobile: ['mobile'], toll_free: ['toll-free'] } as const;

export class TwilioError extends BadRequestException {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
  }
}
/** No answer: we do not know whether Twilio did what we asked. */
class TwilioSilent extends BadRequestException {}
/** Missing or unsuitable identity file, or address. */
const PAPERS_REFUSED = new Set([21615, 21631, 21649, 21651]);

/** Where Twilio sends calls from. https://www.twilio.com/docs/sip-trunking/ip-addresses. Also in scripts/vpn-firewall.sh */
export const TWILIO_SIGNALING = [
  '54.172.60.0/30',
  '54.244.51.0/30',
  '54.171.127.192/30',
  '35.156.191.128/30',
  '54.65.63.192/30',
  '54.169.127.128/30',
  '54.252.254.64/30',
  '177.71.206.192/30',
];

/** Turns a Twilio account into a SIP trunk, using nothing but its account SID and token. */
@Injectable()
export class Twilio {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  async connect(accountSid: string, authToken: string): Promise<TwilioSecret> {
    const auth = { accountSid, authToken };
    const api = `${this.config.TWILIO_API_URL}/2010-04-01/Accounts/${accountSid}`;
    const trunking = `${this.config.TWILIO_TRUNKING_URL}/v1/Trunks`;
    await this.call(auth, 'GET', `${api}.json`);

    const suffix = randomToken(6)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, 'x');
    const host = `opencall-${suffix}.pstn.twilio.com`;
    const username = `opencall-${suffix}`;
    // Twilio wants 12+ characters with a digit, a lower and an upper case letter.
    const password = `Oc1${randomToken(18)}`;

    const trunk = await this.call<{ sid: string }>(auth, 'POST', trunking, {
      FriendlyName: 'OpenCall',
      DomainName: host,
    });
    try {
      // Calls from us to the phone network: user and password.
      const list = await this.call<{ sid: string }>(auth, 'POST', `${api}/SIP/CredentialLists.json`, {
        FriendlyName: `OpenCall ${suffix}`,
      });
      await this.call(auth, 'POST', `${api}/SIP/CredentialLists/${list.sid}/Credentials.json`, {
        Username: username,
        Password: password,
      });
      await this.call(auth, 'POST', `${trunking}/${trunk.sid}/CredentialLists`, {
        CredentialListSid: list.sid,
      });
      // Calls from the phone network to us.
      await this.call(auth, 'POST', `${trunking}/${trunk.sid}/OriginationUrls`, {
        FriendlyName: 'OpenCall',
        SipUrl: `sip:${this.config.SIP_PUBLIC_HOST};transport=tcp`,
        Priority: '1',
        Weight: '1',
        Enabled: 'true',
      });
    } catch (error) {
      await this.call(auth, 'DELETE', `${trunking}/${trunk.sid}`).catch(() => undefined);
      throw error;
    }
    return { accountSid, authToken, trunkSid: trunk.sid, host, username, password };
  }

  async numbers(secret: TwilioSecret): Promise<AvailableNumberView[]> {
    return (await this.incoming(secret)).map((n) => ({
      e164: n.phone_number,
      label: n.friendly_name,
      inUse: !!(n.trunk_sid && n.trunk_sid !== secret.trunkSid) || !!n.voice_url,
    }));
  }

  /** Sends the calls of this number to our trunk. */
  async attach(secret: TwilioSecret, e164: string): Promise<void> {
    const number = (await this.incoming(secret)).find((n) => n.phone_number === e164);
    if (!number) throw new BadRequestException('This number is not in the Twilio account');
    if (number.trunk_sid === secret.trunkSid) return;
    await this.call(
      secret,
      'POST',
      `${this.config.TWILIO_TRUNKING_URL}/v1/Trunks/${secret.trunkSid}/PhoneNumbers`,
      { PhoneNumberSid: number.sid },
    );
  }

  async detach(secret: TwilioSecret, e164: string): Promise<void> {
    const number = (await this.incoming(secret)).find((n) => n.phone_number === e164);
    if (number?.trunk_sid !== secret.trunkSid) return;
    await this.call(
      secret,
      'DELETE',
      `${this.config.TWILIO_TRUNKING_URL}/v1/Trunks/${secret.trunkSid}/PhoneNumbers/${number.sid}`,
    );
  }

  // ---------------------------------------------------------------- Buying numbers

  async search(
    account: TwilioAccount,
    { country, type, contains }: { country: string; type: NumberType; contains?: string },
  ): Promise<NumberOffersView['offers']> {
    const query = new URLSearchParams({ VoiceEnabled: 'true', PageSize: '20' });
    if (contains) query.set('Contains', contains);
    const page = await this.call<{ available_phone_numbers: Offer[] }>(
      account,
      'GET',
      `${this.api(account)}/AvailablePhoneNumbers/${country}/${SEARCH_PATH[type]}.json?${query}`,
    ).catch((error) => {
      // Twilio answers 404 when it sells no number of this type in this country.
      if (error instanceof TwilioError && error.code === 20404) return { available_phone_numbers: [] };
      throw error;
    });
    return page.available_phone_numbers.map((n) => ({
      e164: n.phone_number,
      place: n.locality ?? n.region ?? '',
      needsDocuments: n.address_requirements !== 'none',
    }));
  }

  /** What this account pays per month, or null when Twilio has no price for it. */
  async price(
    account: TwilioAccount,
    country: string,
    type: NumberType,
  ): Promise<{ amount: string; currency: string } | null> {
    const list = await this.call<{
      price_unit: string | null;
      phone_number_prices: { number_type: string; current_price: string | number | null }[] | null;
    }>(account, 'GET', `${this.config.TWILIO_PRICING_URL}/v1/PhoneNumbers/Countries/${country}`);
    const found = list.phone_number_prices?.find((p) => p.number_type === PRICE_NAME[type]);
    if (found?.current_price == null) return null;
    return {
      amount: Number(found.current_price).toFixed(2),
      currency: (list.price_unit ?? 'USD').toUpperCase(),
    };
  }

  /** Where the identity file of this account stands for this country. */
  async documents(
    account: TwilioAccount,
    country: string,
    type: NumberType,
  ): Promise<NumberOffersView['documents']> {
    const statuses = (await this.bundles(account, country, type)).map((b) => b.status);
    if (statuses.includes('twilio-approved')) return 'approved';
    return statuses.some((s) => s === 'pending-review' || s === 'in-review') ? 'review' : 'none';
  }

  /** Buys a number and sends its calls to our trunk. It costs money: only call it when somebody agreed. */
  async buy(
    secret: TwilioSecret,
    { e164, country, type }: { e164: string; country: string; type: NumberType },
  ): Promise<void> {
    let refused: TwilioError | undefined;
    // Papers that do not fit are refused before anything is sold, so trying the next ones is safe.
    for (const papers of await this.papers(secret, country, type)) {
      try {
        await this.call(secret, 'POST', `${this.api(secret)}/IncomingPhoneNumbers.json`, {
          PhoneNumber: e164,
          TrunkSid: secret.trunkSid,
          FriendlyName: 'OpenCall',
          ...papers,
        });
        return;
      } catch (error) {
        if (error instanceof TwilioSilent) {
          // Never leave a number paid and forgotten: look whether it was sold.
          const bought = (await this.incoming(secret)).some((n) => n.phone_number === e164);
          if (bought) return this.attach(secret, e164);
        }
        if (!(error instanceof TwilioError) || !PAPERS_REFUSED.has(error.code ?? 0)) throw error;
        refused = error;
      }
    }
    throw new BadRequestException(
      `This country asks for identity documents. Twilio must approve them before the purchase (${refused?.message})`,
    );
  }

  /** Gives a number back for good: Twilio stops billing it, and may sell it to somebody else. */
  async release(secret: TwilioSecret, e164: string): Promise<void> {
    const number = (await this.incoming(secret)).find((n) => n.phone_number === e164);
    if (!number) return;
    await this.call(secret, 'DELETE', `${this.api(secret)}/IncomingPhoneNumbers/${number.sid}.json`);
  }

  /** The identity files and addresses to try, best first. Always at least one, maybe empty. */
  private async papers(account: TwilioAccount, country: string, type: NumberType): Promise<Papers[]> {
    const approved = (await this.bundles(account, country, type)).filter(
      (b) => b.status === 'twilio-approved',
    );
    const { addresses } = await this.call<{ addresses: { sid: string }[] }>(
      account,
      'GET',
      `${this.api(account)}/Addresses.json?IsoCountry=${country}&PageSize=20`,
    );
    const AddressSid = addresses[0]?.sid;
    const files = await Promise.all(
      approved.slice(0, 4).map(async ({ sid }) => {
        const own = (await this.bundleAddress(account, sid)) ?? AddressSid;
        return own ? { BundleSid: sid, AddressSid: own } : { BundleSid: sid };
      }),
    );
    if (files.length) return files;
    return [AddressSid ? { AddressSid } : {}];
  }

  private async bundles(account: TwilioAccount, country: string, type: NumberType): Promise<Bundle[]> {
    const lists = await Promise.all(
      BUNDLE_TYPES[type].map((NumberType) =>
        this.call<{ results: Bundle[] }>(
          account,
          'GET',
          `${this.regulatory}/Bundles?${new URLSearchParams({ IsoCountry: country, NumberType, PageSize: '50' })}`,
        ),
      ),
    );
    return lists.flatMap((l) => l.results);
  }

  /** The address written in the documents of a bundle, when there is one. */
  private async bundleAddress(account: TwilioAccount, bundleSid: string): Promise<string | undefined> {
    const { results } = await this.call<{ results: { object_sid: string }[] }>(
      account,
      'GET',
      `${this.regulatory}/Bundles/${bundleSid}/ItemAssignments?PageSize=20`,
    );
    for (const { object_sid } of results) {
      if (!object_sid.startsWith('RD')) continue;
      const document = await this.call<{ attributes?: { address_sids?: string[] } }>(
        account,
        'GET',
        `${this.regulatory}/SupportingDocuments/${object_sid}`,
      );
      const address = document.attributes?.address_sids?.[0];
      if (address) return address;
    }
    return undefined;
  }

  // ---------------------------------------------------------------- Subaccounts

  async openSubaccount(master: TwilioAccount, name: string): Promise<TwilioAccount> {
    const { sid, auth_token } = await this.call<{ sid: string; auth_token: string }>(
      master,
      'POST',
      `${this.config.TWILIO_API_URL}/2010-04-01/Accounts.json`,
      { FriendlyName: name },
    );
    return { accountSid: sid, authToken: auth_token };
  }

  /** Cannot be undone. Twilio releases whatever is left in it. */
  async closeSubaccount(master: TwilioAccount, sid: string): Promise<void> {
    await this.call(master, 'POST', `${this.config.TWILIO_API_URL}/2010-04-01/Accounts/${sid}.json`, {
      Status: 'closed',
    });
  }

  private api(account: TwilioAccount) {
    return `${this.config.TWILIO_API_URL}/2010-04-01/Accounts/${account.accountSid}`;
  }
  private get regulatory() {
    return `${this.config.TWILIO_NUMBERS_URL}/v2/RegulatoryCompliance`;
  }

  async disconnect(secret: TwilioSecret): Promise<void> {
    await this.call(secret, 'DELETE', `${this.config.TWILIO_TRUNKING_URL}/v1/Trunks/${secret.trunkSid}`);
  }

  private async incoming(secret: TwilioSecret): Promise<IncomingNumber[]> {
    const found: IncomingNumber[] = [];
    let next: string | null =
      `/2010-04-01/Accounts/${secret.accountSid}/IncomingPhoneNumbers.json?PageSize=1000`;
    while (next) {
      const page: { incoming_phone_numbers: IncomingNumber[]; next_page_uri: string | null } =
        await this.call(secret, 'GET', this.config.TWILIO_API_URL + next);
      found.push(...page.incoming_phone_numbers);
      next = page.next_page_uri;
    }
    return found;
  }

  private async call<T>(
    auth: TwilioAccount,
    method: string,
    url: string,
    form?: Record<string, string>,
  ): Promise<T> {
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${auth.accountSid}:${auth.authToken}`).toString('base64')}`,
      },
      body: form && new URLSearchParams(form),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => {
      throw new TwilioSilent('Twilio cannot be reached');
    });
    if (response.status === 401) throw new BadRequestException('Twilio refused this account SID and token');
    const body = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (!response.ok) {
      const { message, code } = body as { message?: string; code?: number };
      throw new TwilioError(`Twilio: ${message ?? response.status}`, code);
    }
    return body as T;
  }
}
