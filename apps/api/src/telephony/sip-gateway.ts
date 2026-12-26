import { createHmac } from 'node:crypto';
import { connect } from 'node:net';
import { text } from 'node:stream/consumers';
import { setTimeout as wait } from 'node:timers/promises';
import { Inject, Injectable } from '@nestjs/common';
import type { RegistrationView } from '@opencall/contracts';
import { CONFIG, type Config } from '../common/config.js';

export interface GatewayAccount {
  /** Id of the connection. */
  id: string;
  /** host[:port] */
  host: string;
  username: string;
  password: string;
}

const HTTP_PORT = 8088;
const MANAGER_PORT = 5038;
/** After a refusal. Rare on purpose: carriers ban addresses that insist with a wrong password. */
const RETRY_REFUSED_SEC = 600;
/** How long a carrier has to accept that we leave: two lost packets are sent again within it. */
const LEAVE_MS = 4000;

/** Name of the variable where the gateway keeps the last refusal. See infra/sipgw/answers.awk */
export const answerVariable = (clientUri: string) =>
  `ANSWER_${clientUri.replace(/^sips?:/, '').replace(/[^A-Za-z0-9]/g, '_')}`;

/** Reads the answer to PJSIPShowRegistrationsOutbound: one paragraph per account, among others. */
export function parseRegistrations(answer: string) {
  return answer.split(/\r?\n\r?\n/).flatMap((paragraph) => {
    const field = (name: string) => paragraph.match(new RegExp(`^${name}: (.*?)\\r?$`, 'm'))?.[1] ?? '';
    if (field('Event') !== 'OutboundRegistrationDetail') return [];
    return [{ id: field('ObjectName'), clientUri: field('ClientUri'), status: field('Status') }];
  });
}

/**
 * The Asterisk that registers at the carriers (infra/sipgw). It keeps accounts in memory only, so whoever uses this
 * class sends again those it has lost. Adding or removing one does not touch the calls of the others.
 */
@Injectable()
export class SipGateway {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  /** Where LiveKit sends the calls of this connection. The gateway expects the same name and password. */
  trunk(id: string) {
    const password = createHmac('sha256', this.config.APP_SECRET).update(`sipgw:${id}`).digest('hex');
    return { host: `${this.config.SIPGW_HOST}:5060`, username: `lk-${id}`, password };
  }

  async add({ id, host, username, password }: GatewayAccount) {
    await this.remove(id);
    const domain = host.replace(/:\d+$/, '');
    const clientUri = `sip:${username}@${domain}`;
    const livekit = this.trunk(id);
    const audio = { disallow: 'all', allow: 'alaw,ulaw', direct_media: 'no', rtp_symmetric: 'yes' };
    const common = { ...audio, allow_transfer: 'no', force_rport: 'yes', rewrite_contact: 'yes' };
    await this.ari('POST', 'variable', { variable: answerVariable(clientUri), value: '' });
    await this.put('auth', id, { auth_type: 'userpass', username, password });
    // Asking the carrier for a sign of life every 25 s also keeps the way back open in firewalls.
    await this.put('aor', id, { contact: `sip:${host}`, qualify_frequency: '25' });
    await this.put('endpoint', id, {
      ...common,
      transport: 'carrier',
      context: 'from-carrier',
      aors: id,
      outbound_auth: id,
      // Calls are recognised by the registration only. Nobody else may use this endpoint.
      identify_by: 'ip',
      from_user: username,
      from_domain: domain,
      send_pai: 'yes',
    });
    await this.put('auth', livekit.username, {
      auth_type: 'userpass',
      username: livekit.username,
      password: livekit.password,
    });
    await this.put('endpoint', livekit.username, {
      ...common,
      transport: 'internal',
      context: 'from-livekit',
      aors: 'livekit',
      auth: livekit.username,
      outbound_auth: livekit.username,
      identify_by: 'auth_username',
    });
    // Last: an account that has its registration is complete.
    await this.put('registration', id, {
      transport: 'carrier',
      outbound_auth: id,
      server_uri: `sip:${host}`,
      client_uri: clientUri,
      contact_user: username,
      expiration: '300',
      retry_interval: '30',
      forbidden_retry_interval: String(RETRY_REFUSED_SEC),
      fatal_retry_interval: String(RETRY_REFUSED_SEC),
      max_retries: '1000000',
      max_random_initial_delay: '0',
      line: 'yes',
      endpoint: id,
    });
  }

  /**
   * Calls in progress go on. The carrier is told first, and asks for the password once more. Without it, it would
   * keep sending us the calls of this number until the registration expires.
   */
  async remove(id: string) {
    await this.leave(id);
    const lk = this.trunk(id).username;
    for (const object of [
      `registration/${id}`,
      `endpoint/${id}`,
      `endpoint/${lk}`,
      `aor/${id}`,
      `auth/${id}`,
      `auth/${lk}`,
    ]) {
      await this.ari('DELETE', `config/dynamic/res_pjsip/${object}`);
    }
  }

  private async leave(id: string) {
    const status = async () => (await this.registrations()).find((r) => r.id === id)?.status ?? '';
    let now = await status();
    if (now === 'Registered') await this.manager(`Action: PJSIPUnregister\r\nRegistration: ${id}`);
    // `Stopping`: somebody else may be removing it at the same time.
    for (const end = Date.now() + LEAVE_MS; /^(Registered|Stopping)$/.test(now) && Date.now() < end; ) {
      await wait(100);
      now = await status();
    }
  }

  /** State of every account the gateway knows, by connection. Throws when the gateway does not answer. */
  async states(): Promise<Map<string, RegistrationView>> {
    const views = (await this.registrations()).map(
      async ({ id, clientUri, status }): Promise<[string, RegistrationView]> => {
        if (status === 'Registered') return [id, { state: 'registered', code: null }];
        const variable = answerVariable(clientUri);
        const answer =
          status === 'Rejected' ? (await this.ari('GET', 'variable', { variable }))?.value : undefined;
        if (!answer) return [id, { state: 'pending', code: null }];
        return [
          id,
          answer === '0' ? { state: 'unreachable', code: null } : { state: 'refused', code: +answer },
        ];
      },
    );
    return new Map(await Promise.all(views));
  }

  private put(type: string, id: string, values: Record<string, string>) {
    const fields = Object.entries(values).map(([attribute, value]) => ({ attribute, value }));
    return this.ari('PUT', `config/dynamic/res_pjsip/${type}/${id}`, {}, { fields });
  }

  private async ari(method: string, path: string, query: Record<string, string> = {}, body?: object) {
    const { SIPGW_HOST: host, SIPGW_PASSWORD: password } = this.config;
    const response = await fetch(
      `http://${host}:${HTTP_PORT}/ari/asterisk/${path}?${new URLSearchParams(query)}`,
      {
        method,
        headers: {
          Authorization: `Basic ${Buffer.from(`opencall:${password}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(3000),
      },
    );
    if (response.status === 404 && method !== 'PUT') return null;
    if (!response.ok) throw new Error(`The SIP gateway answered ${response.status} to ${method} ${path}`);
    return response.status === 204 ? null : ((await response.json()) as { value?: string });
  }

  /** The state of a registration is not in the HTTP interface, only in this older one. */
  private async registrations() {
    return parseRegistrations(await this.manager('Action: PJSIPShowRegistrationsOutbound'));
  }

  private async manager(action: string) {
    const { SIPGW_HOST: host, SIPGW_PASSWORD: password } = this.config;
    if (!password) throw new Error('SIPGW_PASSWORD is not set');
    const socket = connect({ host, port: MANAGER_PORT, signal: AbortSignal.timeout(3000) });
    const login = `Action: Login\r\nUsername: opencall\r\nSecret: ${password}\r\nEvents: off`;
    socket.write([login, action, 'Action: Logoff', ''].join('\r\n\r\n'));
    const answer = await text(socket);
    if (!answer.includes('Goodbye')) throw new Error('The SIP gateway refused SIPGW_PASSWORD');
    return answer;
  }
}
