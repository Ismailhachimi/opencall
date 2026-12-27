# Dokploy

**Status:** `compose.dokploy.yaml` was started locally behind a real Traefik, next to another project using the same service names. Pages, sign-up, WebSocket and LiveKit signalling worked. Not yet run on a real Dokploy, and no call was made through this setup.

## You need

- A VPS with 2 cores, 4 GB of memory free, a public IPv4. Building also needs about 10 GB of disk
- A domain name with an `A` record to that IP
- The project in a Git repository that Dokploy can read

## 1. Open the ports

In the firewall of the host (Hostinger: VPS, Security, Firewall). `ufw` is not enough: Docker goes around it.

| Port                  | Open to                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------- |
| 80, 443 tcp           | everyone (Dokploy already uses them)                                                          |
| 7882 udp              | everyone: sound with browsers                                                                 |
| 7881 tcp              | everyone: same, when UDP is blocked                                                           |
| 5060 udp, tcp         | your carrier only. Twilio's addresses are in `apps/api/src/telephony/twilio.ts`               |
| 10000-10200 udp       | everyone: sound with the carrier. With Twilio only: `168.86.128.0/18`                         |
| 5070, 10300-10500 udp | only for a carrier that wants a [registration](carriers.md#a-trunk-that-wants-a-registration) |

## 2. Create the settings

On your computer, in the project. It prints the settings with new secrets and saves nothing:

```bash
./scripts/dokploy-env.sh calls.example.com 203.0.113.10
```

Keep a copy in your password manager. Replacing `APP_SECRET` later means connecting carriers again.

| Variable                     | Leave empty if                                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- |
| `SMTP_URL`, `EMAIL_FROM`     | You send invitation links yourself. There is then no password reset                                   |
| `MANAGED_TWILIO_*`           | Each organization connects its own Twilio. Otherwise **your account pays**                            |
| `SIP_PUBLIC_IP`              | People and the carrier reach the server at the same address. Otherwise: [behind a VPN](#behind-a-vpn) |
| `COMPOSE_PROFILES`           | Your carrier does not want a registration. Otherwise `register`                                       |
| `OPEN_SIGNUP`                | Keep `false`: people come by invitation                                                               |
| `MISTRAL_API_KEY` and others | Each organization connects its own keys. Otherwise see [analysis.md](analysis.md)                     |
| `SPEECH_URL`, `SPEECH_KEY`   | Calls are not turned into text. Otherwise see [speech.md](speech.md)                                  |
| `S3_BUCKET`                  | Recordings stay on the disk. Otherwise: [storage.md](storage.md)                                      |

## 3. Create the application

1. New service, **Compose**, type _Docker Compose_, your repository, Compose path `./compose.dokploy.yaml`.
2. **Environment**: paste the settings.
3. **Domains**: your domain, service `gateway`, port `80`, HTTPS with Let's Encrypt.
4. **Deploy**. The first build takes several minutes.
5. Open the site and create your account **at once**: the first person becomes the owner of the server.

## 4. Check, in this order

1. `https://calls.example.com/api/health` answers `{"ok":true}`.
2. Settings, Numbers: connect Twilio, add a number.
3. Call that number from a mobile, answer in the browser, and check that both sides hear each other.
4. Call the mobile from the browser.

| Symptom                                  | Look at                                            |
| ---------------------------------------- | -------------------------------------------------- |
| The site answers 404 or 502              | Domains: service `gateway`, port `80`              |
| The browser never rings                  | 5060 closed, or wrong `PUBLIC_IP`                  |
| It rings, no sound in the browser        | 7882 udp closed, or wrong `PUBLIC_IP`              |
| Browser is fine, the phone hears nothing | 10000-10200 udp closed                             |
| Deploy fails on a port                   | Another service of the VPS uses 5060, 7881 or 7882 |

## Behind a VPN

The whole site can stay private: no outside service calls it over HTTP. Only the page for customers about recording is then out of their reach: give the address of your own page in Settings, Recording and privacy.

The sound of browsers does not go through Traefik. It goes to `PUBLIC_IP`, the carrier to `SIP_PUBLIC_IP`:

```ini
PUBLIC_IP=100.64.0.1
SIP_PUBLIC_IP=203.0.113.10
```

The first is the address of the server in the VPN: 7881 and 7882 then stay closed on the internet. The second is its public address, needed as soon as a carrier is connected: Twilio is told to send its calls there. Set it **before** connecting Twilio.

## Changing it

`compose.dokploy.yaml` is generated: change `compose.yaml` or `infra/dokploy/override.yaml`, then `make dokploy`. `make check` refuses a file that is out of date.

Deploying again cuts calls if LiveKit or the SIP bridge changed: do it when nobody is on the phone, and leave automatic deployment off.

Backups: [backup.md](backup.md). Dokploy prefixes the volumes with the name of the application.
