## About

Icon Store is a self hosted icon app for zimaos and casaos

You uplode your icon in it and caop the link to use in dashboard

## How to install

1. make a folder call icon-store
2. move public, package.json, package-lock.json, server.js to it
3. use the [icon-store compose.yaml] on App Store → "Install a Customized App" → Docker Compose tab
4. w8
5. enjoy

## Login

The web UI is protected by a password. On first open you will be asked to create one.
You can change it later in Settings (gear icon). Icon links (/icons/...) stay public so your dashboards can load them.

Optional: set `APP_PASSWORD` in the compose file to fix the password there instead (then it can't be changed in the UI).
`ADMIN_KEY` is optional too, it lets scripts upload with an `X-Admin-Key` header.

## Copy link address

Settings -> "Copy link address": enter the IP and port (example `192.168.1.50:3011`). Every copied icon link will start with it.
Leave it empty to use the address you are browsing from.

## Offline use

Fonts are bundled locally (public/fonts), so the UI loads with no internet.
Internet is only needed once, on first start, to pull the node image and run npm install.
After that, everything works on your LAN without internet.
