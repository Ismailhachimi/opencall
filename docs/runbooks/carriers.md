# Connecting a carrier

## Twilio

**Status:** tested against a copy of Twilio's API that we wrote from their documentation. Not yet tried with a real account.

1. In OpenCall: Settings, Numbers, **Connect a carrier**, Twilio (owners only). Paste the Account SID and the Auth Token from the home page of the Twilio console.
2. **Add a number**: buy one, or use one you already have. The price is shown before, and Twilio bills it.
3. For a French number, Twilio first wants a file with the company registration and a proof of address: [their rules](https://www.twilio.com/en-us/guidelines/fr/regulatory). Create it in the Twilio console (Phone Numbers, Regulatory Compliance). OpenCall uses it once it is approved.

Removing a number asks whether to keep it at Twilio, still billed, or to give it back.

OpenCall then creates in your account one SIP trunk, one list of credentials, and the address where Twilio sends calls (`SIP_PUBLIC_HOST`). Adding a number moves its calls to that trunk. A warning is shown if the number was already used elsewhere.

In Twilio, also check:

- **Voice geographic permissions**: only the countries you call.
- **A spending alert.** A stolen password can be expensive.
- Outgoing calls show your number only if it belongs to the account or is verified there.

Your server must be reachable from Twilio, so this does not work on a laptop. Twilio's addresses are listed in `apps/api/src/telephony/twilio.ts`: allow them on port 5060 and update the list if Twilio changes it. The audio comes from `168.86.128.0/18`, on UDP 10000-10200: [their list](https://www.twilio.com/docs/sip-trunking/ip-addresses), read on 2026-12-27.

## Numbers paid by the server

With `MANAGED_TWILIO_ACCOUNT_SID` and `MANAGED_TWILIO_AUTH_TOKEN` set, organizations get a number without having a carrier. **Your Twilio account pays.** Each organization gets its own subaccount.

| Variable                 | Limit                                                | Default |
| ------------------------ | ---------------------------------------------------- | ------- |
| `MANAGED_NUMBERS`        | Numbers per organization                             | 1       |
| `MANAGED_MINUTES`        | Outgoing minutes per organization and month          | 100     |
| `MANAGED_COUNTRIES`      | Where numbers are bought and calls allowed (`FR,BE`) | FR      |
| `MANAGED_MAX_WORKSPACES` | Organizations using it                               | 10      |

To give one organization more, fill `included_numbers` and `included_minutes` in the table `workspaces`. Received minutes are not capped: also set a spending alert at Twilio.

## Any SIP trunk

Settings, Numbers, **Connect a carrier**, Another carrier. The addresses and the writing of numbers are under **Advanced settings**.

| Field              | Value                                                                        |
| ------------------ | ---------------------------------------------------------------------------- |
| Server             | Given by the carrier                                                         |
| Username, password | For outgoing calls                                                           |
| Carrier addresses  | The IPs that send you calls. **Without them, anybody can call your numbers** |
| Writing of numbers | How this carrier wants them: `+33...`, `0033...` or `06...`                  |

At the carrier, send calls to `sip:YOUR_SERVER:5060;transport=tcp` if it offers TCP, otherwise to `sip:YOUR_SERVER:5060`. Prefer TCP: over UDP, a server that freezes for half a second when a call arrives can lose that call (LiveKit SIP 1.30.0: `handler already exists` in the logs of `sip`). Twilio already uses TCP.

The carrier's server must be on the internet: a name or an address on a private network is refused, except with `SIMULATOR=true`.

## A trunk that wants a registration

Flat-rate French trunks (OVHcloud for instance) do not send calls to an address. Your server must **register** with a username and a password, and stay registered. A small extra service, `sipgw`, does it. Why: [decision 0012](../decisions/0012-registration-gateway.md).

**Status:** tested with the simulator only, which refuses unregistered clients, asks for a password and writes national numbers. **Never tried with a real OVHcloud line**, nor behind a real public address. Plan an hour of tests before moving your numbers.

1. In `.env`, add `register` to `COMPOSE_PROFILES`. If `SIPGW_PASSWORD` is missing or empty, fill it with the result of `openssl rand -hex 32`.
2. In the firewall, open 5070 udp to your carrier only, and 10300-10500 udp.
3. `make up`. With Dokploy: change the same two settings and deploy again.
4. In OpenCall: Settings, Numbers, **Connect a carrier**, Another carrier. Choose OVHcloud, or **Another one** and tick **This carrier wants a registration** under **Advanced settings**. Server, username and password as the carrier gave them. OVHcloud starts with numbers written `00 33 6...`: its usernames look like `0033...`, but we have not checked. The presets are in `numbers/sip-fields.tsx`.
5. OpenCall tries at once. A wrong password is refused with the carrier's answer, and nothing is saved.
6. **Add a number**: one you have at this carrier. Then call it, answer, check that both sides hear each other, and call your mobile.

| Symptom                               | Look at                                                                                             |
| ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| "cannot register with a carrier yet"  | The service is not running: step 1                                                                  |
| Refused with 401, 403 or 404          | Username or password. After a refusal we wait 10 minutes: insisting gets addresses banned           |
| Registered, outgoing calls fail       | The writing of numbers, or a username that is not your number: some carriers then hide or refuse it |
| Registered, incoming calls never ring | 5070 udp closed, or the called number is not one you added                                          |
| It rings, no sound                    | 10300-10500 udp closed, or wrong `SIP_PUBLIC_IP`                                                    |
| "unreachable"                         | Server name or port, or a firewall. We try again every 30 seconds                                   |

To read what the carrier says (names and numbers appear, passwords do not):

```bash
docker compose exec sipgw asterisk -rx 'pjsip set logger on' && docker compose logs -f sipgw
```

Limits: UDP only, and one connection per account. A second connection with the same username takes the calls of the first. A saved password cannot be edited yet: if the carrier changes it, remove the numbers and the connection, then add them again. Their settings are lost, the history of calls stays.

If your carrier can send calls to a fixed address instead, prefer that: one piece less.
