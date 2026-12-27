# Behind a VPN

Your team opens OpenCall through the VPN. Customers call your number as usual and notice nothing.

**Status:** the firewall script was tried with an imitated carrier and stranger, and calls with two different addresses in the end-to-end tests. Sound through a real VPN, and a real carrier in this setup, were not.

## What goes where

| Path                                 | Through the VPN | Why                                                                 |
| ------------------------------------ | --------------- | ------------------------------------------------------------------- |
| Pages, API, live updates, `/rtc`     | Yes, all        | No outside service calls OpenCall over HTTP, Twilio included        |
| Sound of browsers (7882 udp, 7881)   | Yes             | It goes straight to `PUBLIC_IP`, never through the web proxy        |
| Calls from the carrier (5060)        | **No**          | The carrier is not in your VPN. Open to its addresses only          |
| Sound from the carrier (10000-10200) | **No**          | Same                                                                |
| Carrier with registration            | **No**          | 5070 and 10300-10500 udp, only with the profile `register`          |
| What the server asks for             | No, it goes out | Models, Twilio, email, S3, webhooks, notifications. Nothing to open |

So two addresses, one for each side:

```ini
PUBLIC_IP=100.101.102.103
SIP_PUBLIC_IP=203.0.113.10
```

`PUBLIC_IP` is the server **in the VPN**, `SIP_PUBLIC_IP` its **public** address. With both the same, either browsers have no sound or the carrier cannot reach you.

## Steps

Close first, start afterwards: Docker opens its ports at once and goes around `ufw`, and **the first person who creates an account owns the server**.

1. **Put the server in the VPN** and note its address there.
2. **Close the ports**, before the first start, with [`scripts/vpn-firewall.sh`](../../scripts/vpn-firewall.sh), as root. It lets only Twilio reach the telephone ports:

   ```bash
   ./scripts/vpn-firewall.sh
   ```

   No carrier yet: `SIGNALLING= SOUND= ./scripts/vpn-firewall.sh`. Another one: put its networks there, separated by spaces. Docker forgets these rules when the server restarts, so run it at each start:

   ```ini
   # /etc/systemd/system/opencall-firewall.service, then: systemctl enable --now opencall-firewall
   [Unit]
   After=docker.service
   Wants=docker.service
   [Service]
   Type=oneshot
   ExecStart=/path/to/opencall/scripts/vpn-firewall.sh
   [Install]
   WantedBy=multi-user.target
   ```

3. **Close the site** to everybody outside the VPN, on the whole domain and without exception. With Dokploy, a file read by Traefik, then `team-only@file` among the middlewares of the domain:

   ```yaml
   # /etc/dokploy/traefik/dynamic/vpn.yml
   http:
     middlewares:
       team-only:
         ipAllowList:
           sourceRange: ["100.64.0.0/10", "fd7a:115c:a1e0::/48"]
   ```

   These are the networks of Tailscale and Headscale: put yours.

4. **Name and certificate.** A microphone needs `https`, also in a VPN. Keep a public DNS record: Let's Encrypt checks it, and outsiders get a 403. In the DNS of the VPN, the same name gives the address of the server **in the VPN**.
5. **Settings**: the two addresses above, and `OPEN_SIGNUP=false`. Then [deploy](dokploy.md), and create your account.
6. **Connect the carrier** last, with `SIP_PUBLIC_IP` already set: Twilio is told where to send calls at that moment. If you connected it before, change the address in the Twilio console: Elastic SIP Trunking, your trunk, Origination.

### Without Dokploy

The included Caddy does not filter addresses, and gets no certificate from inside a VPN. Put your own proxy in front, with the filter and the certificate, and let ours listen on the machine only:

```ini
APP_URL=https://calls.example.com
SITE_ADDRESS=:80
HTTP_PORT=127.0.0.1:8080
HTTPS_PORT=127.0.0.1:8443
TRUSTED_PROXIES=172.16.0.0/12
SIP_PUBLIC_HOST=203.0.113.10:5060
COMPOSE_FILE=compose.yaml:compose.prod.yaml
```

Your proxy must pass WebSockets on.

## Check

| From                | Do                                             | Expect                     |
| ------------------- | ---------------------------------------------- | -------------------------- |
| The internet        | `curl -i https://calls.example.com/api/health` | 403, valid certificate     |
| The internet        | `nc -vz 203.0.113.10 5060`, then `7881`        | No answer                  |
| A device of the VPN | `curl https://calls.example.com/api/health`    | `{"ok":true}`              |
| A device of the VPN | `nc -vz 100.101.102.103 7881`                  | Connected                  |
| A mobile, VPN off   | Call your number and answer in the browser     | Both sides hear each other |
| The browser         | Call the mobile                                | Same                       |

Test from a real device, never from the server itself: it does not pass through the same rules. UDP ports give no answer to such tools, only a call proves them.

## What changes for people

- **Everybody needs the VPN**, on their phone too. An invitation or a new password is a link to the site: join the VPN first.
- **Without the VPN, a person does not ring.** Calls go to the others, then to voicemail. If the VPN drops in the middle of a call, the sound stops.
- **A device that rings while OpenCall is closed** also needs the VPN at that moment. Otherwise it says "Somebody called", without a name: the wake-up carries nothing, and the device asks your server who it is.
- **The page for customers about recording is out of their reach.** Before you record customers, give the address of a page of your own: Settings, Recording and privacy, Telling people.
- **Nobody can be half in.** The sound has one address: a colleague outside the VPN cannot be let in by opening the site alone.

## Integrations

- **Webhooks we send** work with tools on the internet. Tools on a private address, in the same VPN for instance, are refused on purpose, so that an administrator of an organization cannot explore your network.
- **Tools that ask OpenCall** with an API key must be in the VPN. A CRM on the internet cannot.
- **Models on a private address** can only be set in `.env`, not in the settings: [analysis.md](analysis.md).

## If something is wrong

| Symptom                                 | Look at                                                                                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 403 from inside the VPN                 | The DNS of the VPN gives the public address. Or the VPN hides who comes: with Tailscale on the server, `--snat-subnet-routes=false`                       |
| Certificate refused or expired          | Port 80 or 443 closed on the internet, or no public DNS record                                                                                            |
| The page works, no sound in the browser | `PUBLIC_IP` is not the address in the VPN, or the VPN does not let 7882 udp through                                                                       |
| Twilio calls, nothing rings             | `SIP_PUBLIC_IP` missing when Twilio was connected (step 6), or 5060 closed to it                                                                          |
| It rings, the browser hears nothing     | 10000-10200 udp closed to the sound of the carrier. It has other addresses than its calls                                                                 |
| One way only, and only for some calls   | A rule of yours blocks a port without `--ctstate NEW`: it also stops the answers to our own sound. The carrier may use the same numbers of ports as we do |
| It worked until the server restarted    | The firewall service of step 2                                                                                                                            |

The rest: [dokploy.md](dokploy.md), [carriers.md](carriers.md), and the [ports](../architecture/media.md#ports).
