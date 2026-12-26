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

Your server must be reachable from Twilio, so this does not work on a laptop. Twilio's addresses are listed in `apps/api/src/telephony/twilio.ts`: allow them on port 5060 and update the list if Twilio changes it. The audio comes from other addresses, on UDP 10000-10200.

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

Settings, Numbers, **Connect a carrier**, SIP trunk.

| Field              | Value                                                                        |
| ------------------ | ---------------------------------------------------------------------------- |
| Server             | Given by the carrier                                                         |
| Username, password | For outgoing calls                                                           |
| Carrier addresses  | The IPs that send you calls. **Without them, anybody can call your numbers** |

At the carrier, send calls to `sip:YOUR_SERVER:5060`, with numbers in international format (`+33...`).

Carriers that require your server to **register** with them, instead of sending calls to a fixed address, do not work.
