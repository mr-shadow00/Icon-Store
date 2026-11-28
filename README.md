<div align="center">

<img src="public/app-icon.png" alt="Icon Store logo" width="96" height="96">

# Icon Store

**A small self-hosted library for your dashboard icons. Upload once, copy a link, use it anywhere.**

![Node.js 20](https://img.shields.io/badge/Node.js-20-339933?logo=nodedotjs&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![ZimaOS / CasaOS](https://img.shields.io/badge/ZimaOS%20%2F%20CasaOS-ready-4c8bf5)

</div>

---

## Overview

Icon Store keeps all the icons you use for your home-server dashboards in one place. You upload an image, give it a name and optional tags, and the app gives you a permanent link that you can paste into any dashboard or application that accepts an icon URL.

The management interface is protected by a password. The icon files themselves are served publicly, so dashboards can load them without logging in.

## Screenshots

| Icon library | Upload dialog |
| :---: | :---: |
| ![Icon library](docs/screenshots/library.png) | ![Upload dialog](docs/screenshots/upload.png) |

| Settings | Login |
| :---: | :---: |
| ![Settings](docs/screenshots/settings.png) | ![Login](docs/screenshots/login.png) |

> The screenshots use sample icons created for this documentation.

## Features

- Upload PNG, SVG, JPG, JPEG, WebP, ICO and GIF files, up to 8 MB each.
- Search the library by name or tag.
- Copy the public link of any icon with one click, and edit or delete icons from the buttons on each card.
- After an upload, the new icon's link is copied to your clipboard automatically.
- Password-protected management interface, with the password set on first visit or fixed through an environment variable.
- Login protection: after repeated failed attempts, further logins from the same address are blocked for 15 minutes.
- Optional admin key so scripts can upload icons through the API.
- Icons are served with a long cache lifetime, so dashboards load them quickly.
- No database. Everything is stored as plain files in one data folder.

## How it works

```mermaid
flowchart LR
    Browser["Your browser<br/>(library interface)"] -->|"log in, upload, edit, delete"| Server
    Scripts["Scripts and curl<br/>(X-Admin-Key header)"] -->|"upload through the API"| Server
    Dashboards["Your dashboards<br/>and other apps"] -->|"GET /icons/file (public)"| Server
    Server["Icon Store<br/>Express server on port 3000"] --> Data[("data folder<br/>icons, metadata.json, settings.json")]
```

## Project structure

This is how the repository is organised:

```text
icon-store/
├── server.js                  Express server and API
├── package.json               Dependencies and start script
├── package-lock.json
├── icon-store compose.yaml    Docker Compose file for ZimaOS / CasaOS
├── public/                    Web interface
│   ├── index.html             Icon library
│   ├── login.html             Login and first-run password page
│   ├── app.js                 Interface logic
│   ├── style.css              Styles
│   ├── fonts.css              Local font definitions
│   ├── app-icon.png           App logo
│   └── fonts/                 Bundled font files
└── docs/
    └── screenshots/           Images used in this README
```

## Installation on ZimaOS or CasaOS

### 1. Copy the files to your server

Create the folder `/DATA/AppData/icon-store` on your server and copy these items into it. The `docs` folder and the compose file do not need to be copied.

```text
/DATA/AppData/icon-store/
├── server.js            <- copy
├── package.json         <- copy
├── package-lock.json    <- copy
├── public/              <- copy the whole folder
├── node_modules/        <- created automatically on first start
└── data/                <- created automatically on first start
    ├── icons/               your uploaded icon files
    ├── metadata.json        names and tags
    └── settings.json        password hash and settings
```

### 2. Add the app

1. Open the **Custom Install** option in your ZimaOS or CasaOS dashboard.
2. Choose **Import** and paste the contents of `icon-store compose.yaml`.
3. Optionally set `APP_PASSWORD` and `ADMIN_KEY` (see [Configuration](#configuration)).
4. Click **Install**.

The first start downloads the dependencies, so it needs an internet connection and can take a minute or two. After that, open `http://<server-ip>:3011`.

### 3. Create your password

If you did not set `APP_PASSWORD`, the app asks you to create a password the first time you open it.

## Configuration

All settings are environment variables in the compose file.

| Variable | Default in compose | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port inside the container. The compose file publishes it on host port `3011`. |
| `DATA_DIR` | `/app/data` | Folder where icons and settings are stored. |
| `APP_PASSWORD` | empty | If set, this password is used for the interface. If empty, you create the password in the browser on first visit. |
| `ADMIN_KEY` | empty | Optional key that lets scripts call the API by sending an `X-Admin-Key` header. |

### Base URL

In the interface, open **Settings** and enter the address at which your server is reachable, for example `192.168.1.50:3011`. The app uses it to build the links it copies for you.

## Usage

1. Click **Upload icon**, then choose an image or drag it into the upload dialog.
2. Enter a name and optional tags, then upload. The link is copied to your clipboard.
3. To copy the link of an existing icon later, use the copy button on its card, then paste the link into your dashboard.
4. Use the edit and delete buttons on a card to change an icon's name and tags or remove it. Deleting asks for confirmation first.

Uploaded files are stored as `<name>_<random>.<extension>` and are available at `/icons/<file name>`.

### Uploading from a script

When `ADMIN_KEY` is set, you can upload without logging in to the interface:

```bash
curl -X POST "http://<server-ip>:3011/api/icons" \
  -H "X-Admin-Key: <your-admin-key>" \
  -F "file=@./my-icon.png" \
  -F "name=my-icon" \
  -F "tags=media, video"
```

## Data and backups

Everything lives in the `data` folder. To back up Icon Store, copy `/DATA/AppData/icon-store/data`. To move it to a new server, copy the same folder to the new location before starting the app.

## Security notes

- The icon files under `/icons/` are public by design. Do not upload anything private.
- The management interface and the API require a login. Use a strong password.
- If you expose the app outside your home network, put it behind HTTPS, for example with a reverse proxy.

## Run without Docker

You need Node.js 20 or newer.

```bash
npm install --omit=dev
PORT=3000 node server.js
```

Open `http://localhost:3000`. Data is stored in a `data` folder next to `server.js`.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| The page does not load right after installing | The first start is downloading dependencies. Wait a minute and refresh. |
| Copied links point to the wrong address | Update the base URL in **Settings**. |
| A dashboard shows a broken icon | Make sure the dashboard can reach the server address in the link. |
| "Too many attempts" at login | Wait 15 minutes and try again. |
| Upload is rejected | Use one of the supported file types and keep the file under 8 MB. |
