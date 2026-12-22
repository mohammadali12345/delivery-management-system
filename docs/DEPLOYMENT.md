# Deployment Guide

> Status: **prepared, not deployed.** Nothing has been deployed, purchased or configured outside the development machine. Every step below that costs money or exposes the system publicly needs the owner's approval first.

## 1. What you need (external requirements)

| Item | Recommendation | Who provides / pays | Status |
|---|---|---|---|
| Server (VPS) | 2 vCPU, 4 GB RAM, 40 GB SSD, Ubuntu 24.04 LTS. Enough for one company with tens of staff and thousands of orders per day. Size to the answer of OPEN_QUESTIONS #19 | Client (~$5–12 / month, OPEN_QUESTIONS #18) | ❓ not chosen |
| Domain name | e.g. `ops.<company>.com` for staff, drivers and the merchant portal | Client | ❓ not chosen |
| TLS certificate | Free, automatic (Let's Encrypt via Caddy) | — | — |
| Off-site backup storage | Any S3-compatible bucket or a second server (~$1 / month) | Client | ❓ not chosen |
| Email for the first admin | Owner's email | Client | ❓ |
| Barcode scanners | USB or Bluetooth scanners in **keyboard (HID) mode**, Code 128 + QR capable. One per pickup employee and warehouse station | Client | not tested with real hardware |
| Driver phones | Any recent Android / iPhone with a browser and mobile data; WhatsApp installed | Drivers / client | — |
| Printer (optional) | Any printer for dispatch manifests (A4 landscape) | Client | — |
| Paid services | **None required.** WhatsApp is click-to-chat (no API fees). No SMS, no maps API | — | — |

## 2. Software on the server

- **Node.js 22 LTS** (or 24 LTS). The development machine runs Node 20.19, which reached end of life in April 2026; the app builds and runs on it, but production should use 22+. *Installing Node is a system-level step for the server administrator.*
- **PostgreSQL 16 or newer** (the embedded PostgreSQL used in development is not meant for production).
- **Caddy** (or nginx) as the HTTPS reverse proxy.
- A process manager: **systemd** (recommended) or pm2.

## 3. Environment variables (production)

Create `/srv/delivery/.env` (owned by the app user, mode 600). Never commit it.

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | `postgresql://delivery:<strong password>@127.0.0.1:5432/delivery?schema=public` |
| `SESSION_TTL_DAYS` | `7` (staff sessions; sign-out and deactivation revoke them immediately) |
| `FINANCE_POSTING_ENABLED` | `false` until the financial policies are confirmed (see OPEN_QUESTIONS.md #1–#8) |
| `NEXT_PUBLIC_PRODUCT_NAME` | Product name shown in the interface (placeholder `Relay`). Set **before** `npm run build` |

Do **not** set `SEED_DEV_PASSWORD`, `TEST_DATABASE_URL` or `EMBEDDED_PG_*` in production. The seed refuses to run when `NODE_ENV=production`.

## 4. First installation

```bash
# as the app user, in /srv/delivery
git clone https://github.com/mohammadali12345/delivery-management-system.git .
npm ci
npx prisma migrate deploy          # creates all tables, triggers and constraints
npm run build
npm run create-admin -- --email owner@company.com --name "Owner Name"   # prompts for the password
```

If the only Super Admin is ever locked out, run `npm run reset-admin-password -- --email owner@company.com` on the server. Everyone else is reset from Employees.

Then sign in as that Super Admin and:
1. Settings → Company: company name, phone, address.
2. Settings → Delivery fees: the fee rules (global, per area, per merchant).
3. Employees: create the staff, drivers and merchant portal accounts.
4. Merchants: create the merchants (or import them — OPEN_QUESTIONS #17).

### systemd service (`/etc/systemd/system/delivery.service`)

```ini
[Unit]
Description=Delivery Management System
After=network.target postgresql.service

[Service]
User=delivery
WorkingDirectory=/srv/delivery
EnvironmentFile=/srv/delivery/.env
ExecStart=/usr/bin/npm run start -- -p 3000 -H 127.0.0.1
Restart=always

[Install]
WantedBy=multi-user.target
```

### Caddy (`/etc/caddy/Caddyfile`)

```
ops.company.com {
  reverse_proxy 127.0.0.1:3000
}
```

Caddy obtains and renews the TLS certificate. In production the app sets `Secure` session cookies and `Strict-Transport-Security`.

## 5. Updating

```bash
cd /srv/delivery
git pull
npm ci
npx prisma migrate deploy
npm run build
sudo systemctl restart delivery
```

Migrations only add; take a backup (section 6) before every update. To roll back the code, check out the previous tag and rebuild; a database restore is only needed if a migration must be undone.

## 6. Backups and recovery

The ledger, custody history and audit log are append-only, so the database is the system of record. Back it up every night and before every update.

```bash
# nightly, e.g. /etc/cron.d/delivery-backup at 02:30
pg_dump --format=custom --no-owner -d delivery -f /var/backups/delivery/delivery-$(date +%F).dump
find /var/backups/delivery -name '*.dump' -mtime +30 -delete
# then copy the file off the server (S3 bucket or second server)
```

Restore (to a new, empty database):

```bash
createdb delivery_restore
pg_restore --no-owner -d delivery_restore /var/backups/delivery/delivery-YYYY-MM-DD.dump
# check it, then point DATABASE_URL at delivery_restore and restart
```

After any restore, open **Accounting**: the reconciliation checks must all pass (ledger balanced per currency, payments and offsets consistent).

> Not verified on this machine: `pg_dump` / `pg_restore` are not part of the embedded development PostgreSQL. The procedure is standard PostgreSQL; **run one restore drill on the server before going live.** During development a cold copy of the data folder was used as a backup instead (`.data/pg-backup-pre-phase4`).

## 7. Security checklist before go-live

- [ ] Server: SSH keys only, firewall open on 22, 80, 443 only, automatic security updates.
- [ ] PostgreSQL listens on 127.0.0.1 only; strong password; app user is not a superuser.
- [ ] `.env` mode 600; no development variables set.
- [ ] First admin created with `create-admin` (no seed data in production).
- [ ] Backups running and copied off the server; one restore drill done.
- [ ] `npm audit --omit=dev` shows no vulnerabilities (it shows 0 as of 2026-11-17).
- [ ] `FINANCE_POSTING_ENABLED` stays `false` until the policies are signed off.

Already built in: Argon2id password hashing; database sessions stored as hashes, revoked on sign-out and deactivation; login rate limiting; role checks on every server action and page (`npm run smoke` checks 8 roles × all routes); merchant data isolation in queries; security headers (frame-deny, nosniff, referrer policy, permissions policy, HSTS in production); append-only ledger, custody, scan, delivery-attempt and audit tables enforced by database triggers.

Known limitation: the login rate limiter is in memory (fine for one server; use a shared store if the app is ever run on several servers).
