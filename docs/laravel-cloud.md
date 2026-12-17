# Putting Worship Tracks on Laravel Cloud

Try Cloud at a full rehearsal before you use it in a service, and keep the Mac setup (`npm run live`) as the backup. Prices and menu names are from Cloud's docs on 16 December 2026.

## Know this first

**Some features only work on the Mac.** They use macOS's `afconvert`, Rubber Band or Demucs, which Cloud doesn't have.

- **Phones get full-size WAV stems.** On the Mac, phones in Live download small copies instead. Nine of the 20 songs have WAV stems: about 600 MB a song, and 1.7 GB for the largest, for every phone. Songs with M4A stems, about 46 MB each, are fine.
- **These show an error on Cloud:** starting a new song or recording in the Studio, downloading a mixdown, preparing a key or tempo, and splitting a song. Do them on the Mac, then repeat step 6. Keys and tempos you already prepared on the Mac do play on Cloud.

**Anyone on the internet can open it.** The sign-in page shows the name of everyone in the band. Anyone can also sign up and start their own team, which adds their name to that list, though they can't see your songs. The Growth plan can put a password in front of the whole site: **Settings > General > Security > HTTP basic authentication**.

**What it costs** a month in Singapore, before tax, with the app always on:

| | Starter | Growth |
| --- | --- | --- |
| Plan (Starter's first month is free) | $5 | $20 |
| App, 1 GB | $14 | $14 |
| Database, 512 MB, less when it sleeps | up to $7.70 | up to $7.70 |
| Database storage, 5 GB | $0.60 | $0.60 |
| Song audio, 7.5 GB | $0.15 | $0.15 |
| Included credit | −$5 | −$5 |
| **Total** | **$15–23** | **$30–38** |

This includes 100 GB of data transfer; more is $0.10 per GB. Audio counts twice: from the bucket to the app, then from the app to the phone. Five songs on 14 devices use about 6 GB with M4A stems, but about 85 GB with WAV stems.

## 1. Push the code

- [ ] Commit everything and push it to GitHub. Cloud builds what is on GitHub, not what is on this Mac.

## 2. Create the app

- [ ] Create the application from the GitHub repository in **Asia Pacific (Singapore)**, `ap-southeast-1`. You can't change the region later.
- [ ] In **Settings > General**, choose Node 24.
- [ ] Add a database: **Laravel MySQL**, Flex 512 MB, in the same region.
- [ ] Add a bucket: **Laravel Object Storage**, private, jurisdiction Automatic, location hint Asia-Pacific. Name its disk exactly `songs`; without it the app can't load or save any audio.
- [ ] Don't add a cache or a queue. The app needs neither, and the deploy would fail.
- [ ] In **Organization > Settings > Billing > Spending limit**, set a limit so you get an email alert. Leave **Stop all compute** off, or it could stop the app during a service.

## 3. Run exactly one copy

On the **App cluster** card:

- [ ] Size: Flex 1 GB.
- [ ] Autoscaling: **None**, with one replica.
- [ ] Scale to zero: **off**. It is on by default.

Changes in Live reach phones at once only inside one running copy of the app. Phones connected to a second copy would wait for it to reread the database: every 3 seconds for Live, every second for talkback. Starts are scheduled only half a second ahead, so those phones would come in late. An app that has scaled to zero also has to wake up first.

Cloud's managed Reverb could replace the 3-second reread later. Nothing is built for that yet.

- [ ] In **Settings > Deployments**, turn **push to deploy** off. Every deploy restarts the app and drops the phones' connections, so deploy by hand, never during a rehearsal or service.

## 4. Add the environment variables

- [ ] Add only these:

```ini
APP_NAME="Worship Tracks"
SESSION_DRIVER=database
CACHE_STORE=database
LOG_LEVEL=info,laravel::request=debug
```

The last one is for the connection test in step 7. Cloud sets everything else. Don't paste in your local `.env`: its values would replace Cloud's, and with the wrong `APP_URL` every page answers "400 Bad Request".

## 5. Deploy

- [ ] Build commands (Cloud fills these in):

```sh
npm ci
npm run build
cargo build --release
```

- [ ] Deploy command. Cloud switches it on when you attach the database, so check there is no `#` in front:

```sh
/var/www/bin/worshiptracks migrate --force
```

- [ ] Deploy, then open the app's address. You should see the sign-in page. Cloud stops a build that takes longer than 15 minutes.
- [ ] Never run `db:seed` there. It adds a demo account with a known password.

## 6. Copy your accounts, setlists and songs

This replaces everything in Cloud's database. Repeat it whenever you want to bring over newer work from the Mac; setlists and mixes changed on Cloud since the last copy are lost.

- [ ] End Live on the Mac, and don't edit anything there until you have finished.
- [ ] Export the database:

```sh
mysqldump --host=127.0.0.1 --user=root --single-transaction --set-gtid-purged=OFF --no-tablespaces worshiptracks > ~/Desktop/worshiptracks.sql
```

- [ ] In **Organization > Resources > Databases > … > Edit settings**, turn on **Enable public endpoint**. Then open **… > View credentials**.
- [ ] Import it, using the values from those credentials:

```sh
mysql --host=HOST --port=PORT --user=USERNAME --password --ssl-mode=VERIFY_IDENTITY --ssl-ca=/etc/ssl/cert.pem DATABASE < ~/Desktop/worshiptracks.sql
```

- [ ] Turn the public endpoint off again and delete `worshiptracks.sql`. It holds everyone's names, emails and hashed passcodes.
- [ ] Copy the audio with [Cyberduck](https://cyberduck.io):
  1. In Cloud, open **Organization > Resources > Object storage**, then your bucket, then **Access keys > … > View credentials**.
  2. In Cyberduck, add a bookmark of the type **Cloudflare R2 Storage (S3)**. The endpoint goes in **Server**, and the bucket's name in **Path** under **More Options**.
  3. Upload this project's `storage/app/private/songs` folder to the top level, so the bucket holds `songs/1/…`. At 20 Mbps, 7.5 GB takes about 50 minutes.
- [ ] Sign in. Everyone has to sign in again, with the same passcode as before.

## 7. Test it at a full rehearsal

- [ ] Play a song, upload a stem, deploy again, and play that stem. This proves audio is kept in the bucket and not in the app's own folder, which every deploy empties.
- [ ] Have everyone sign in before you start. The whole church shares one internet address, and the app allows 10 sign-in tries a minute from one address.
- [ ] Start Live, and have phones open the address shown in the Live panel. It now starts with `https://`.
- [ ] **Keep a phone on `/live` for at least 10 minutes without touching it.** Then look in **Monitoring > Logs** for `/live/events` and `/live/signals`. A line appears only when a connection ends, and its `duration_ms` says how long it lasted. Status 499 only means the other end closed it. If lines keep coming at the same length, such as 60,000 or 100,000, Cloud is cutting the connection: phones reconnect by themselves but can miss a change for a moment. Cloud's docs give no limit, and the app itself kept one open for 11 minutes in a local test.
- [ ] Start, stop and jump between songs while you listen to several phones. Expect the music to line up a little less tightly than on the Mac. Talkback should sound the same on the church's Wi-Fi.
- [ ] Time how long each song takes to load, on the leader's computer too. All of it now comes over the church's internet.
- [ ] When you have finished, remove `LOG_LEVEL` and deploy again.

On the Growth plan, leave **rate limiting** and **Under Attack Mode** off in **Edge network > Firewall**. Everyone at church shares one address, so either could lock out the band.

## If Cloud fails during a service

Run `npm run live` on the Mac and have phones open `http://<Mac IP>:8000/live`, as before. This is why the songs on the Mac should stay up to date.

## Later

- **Small phone copies on Cloud.** Either convert the WAV stems to M4A on the Mac before copying, or have the app use the FFmpeg add-on, which needs the Growth plan. Neither is built yet.
- **Phone microphones.** Browsers only allow a microphone on `https://` pages, so Cloud's address makes that possible.
