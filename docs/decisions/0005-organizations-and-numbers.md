# 0005. Organizations, roles, and who pays for numbers

**Status:** accepted, 2026-12-26

## What the others do

Prices read on 2026-12-26, per person and per month, billed yearly.

| Product                                        | From | Numbers included | Extra number | Outgoing calls                                          |
| ---------------------------------------------- | ---- | ---------------- | ------------ | ------------------------------------------------------- |
| [Aircall](https://aircall.io/pricing/)         | $30  | 1 per company    | $6           | By country, see below. Minimum 3 people                 |
| [Quo](https://www.quo.com/pricing) (OpenPhone) | $15  | 1 per person     | $5           | US and Canada, fair use                                 |
| [CloudTalk](https://www.cloudtalk.io/pricing/) | €25  | 1 per company    | €6           | 500 minutes per person on the first plan, then fair use |
| [JustCall](https://justcall.io/pricing/)       | $29  | 2 per company    | not checked  | not checked. Minimum 2 people                           |

Aircall's [French page](https://aircall.io/fr/prix/) (read on 2026-12-26) includes calls inside one's own country, France among them: 1,000 minutes per person and month with Essentials (€30), unlimited landlines and mobiles with Professional (€50). An earlier version of this record said the US and Canada only: that was wrong for France.

Ringover: its price page could not be read.

What it costs us, with [Twilio in France](https://www.twilio.com/en-us/sip-trunking/pricing/fr): about $1.35 a month for a local number, $0.006 a minute received, from $0.0147 a minute to a landline, $0.0364 to a mobile. So 3,000 minutes to mobiles cost whoever pays the carrier about $109: included minutes need a limit.

## Decision

1. **A workspace is an organization.** One person can belong to several and switches between them.
2. **Four fixed roles**, each including the next: owner, admin, supervisor, agent. Close to [Aircall's](https://support.aircall.io/en-gb/articles/26013509732509), without its custom roles.
3. **Numbers in two ways, side by side.**
   - _Own carrier_: the organization connects its Twilio account and buys numbers from our screens. Twilio bills it. No limit on our side.
   - _Included in the plan_: the server has a Twilio account, and each organization gets a subaccount of it. One number and a fixed quantity of outgoing minutes. Received calls are free.

## Consequences

- There is no payment yet. Until there is, the most the server can spend is set by `MANAGED_MAX_WORKSPACES` × (`MANAGED_NUMBERS` + `MANAGED_MINUTES`), plus received minutes, which are not capped.
- `workspaces.included_numbers` and `included_minutes` can give one organization more, and are where a payment system would write what was bought.
- One subaccount per organization: its costs can be read apart, and it can be closed without touching the others.
- France asks for company documents before giving a number. Today they are filed in the Twilio console, not in OpenCall.
