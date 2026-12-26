# Devices

The Devices let the user see and control the Sessions of his PCs from his other PCs and from his phone, through his private Tailscale network (item 16). This file gives the model, the identity of a Device, the network rules, pairing, signed requests, remote sessions, the shares and the access rules, the path rule, the limits, and the threats with what stops each one. It also holds the file jobs of a phone. The decision is in [ADR 0014](../../adr/0014-devices.md). The remote window and its frame rules are in [Remote window](remote-window.md), the link between two PCs is in [Device link](device-link.md), the UI on a PC is in [Devices UI](devices-ui.md), and the phone app is in [Android app](android-app.md).

- The code: `protocol/src/devices.ts` (the contract: the forms, the messages, and the settings), `protocol/src/remote-access.ts` (the access tables), and `server/src/devices/` (the identity, the trust store, pairing, signed requests, the device listener, remote sessions, the gate, the path rule, and the Tailscale calls).
- All names, addresses, IDs, and keys in this file are made up.

Sources: the request of the user that his PCs and his phone see and control the Sessions of each other over his Tailscale network; the architecture of the device batch; [ADR 0014](../../adr/0014-devices.md); the real path test through `tailscale serve` (the Tailscale client of December 2026); the security review of the device batch.

## Model

- **Device:** a PC that runs the Harness, or a phone that runs the phone app. Each Device has a Device ID, a name, a kind (`pc` or `phone`), an icon, a color, and a key pair.
- **Pairing:** two Devices pair one time with a pairing code. After that, they trust each other.
- **Home Device:** a Session runs on the Device that holds its Project files. It never moves.
- **Remote window:** another Device shows a Session in the UI of its home Device, loaded from the home Device. So the UI and the engine server of one view always come from the same build.
- **Shares:** the home Device decides what each paired Device can do.
- Not in v1: a Session that runs on the phone, a move of a Session to another Device, and a sync of transcripts.

## Device ID and key

- At the first start of the device link, the engine server makes the Device ID with `randomUUID()` and an ECDSA P-256 key pair. It writes both into the file `device-key` of the data folder: `{"v":1,"deviceId":"<ID>","key":"<PKCS#8 DER in base64>"}`.
- The file gets the rights of the `token` file: only the user of the PC can read it. A new file gets the rights while it is still empty, and then the key.
- The public key travels as SPKI DER in base64.
- An unreadable or broken key file stays as it is, and the link shows an error. The user moves the file away by hand. Then the Harness makes a new ID and key, and each Device pairs again.
- The phone app makes its own Device ID and key in the same forms ([Android app](android-app.md)).

**The Device ID is random. It is not made from the key.** The trust store of each paired Device binds the ID to the key:

- The trust store gets an ID with its key only from a pairing that proved the pairing code, or from `device-added` of a trusted PC, which waits as `pending` for the yes of the user. The proof of a pairing covers the whole card, so it covers the ID and the key together.
- Each check after the pairing reads the key from the trust store by the ID. A signed request names only the ID, and the receiver checks the signature with the stored key, never with a key that the request carries. So an ID alone gives nothing. `/device/hello` gives it to each node of the tailnet.
- The trust store never changes the key of a known ID while that Device is `trusted` or `pending` ([Known ID with another key](#known-id-with-another-key)). `device-added` never changes a known Device, but a removed Device that you pair again on another PC waits for your yes again ([Trust messages](device-link.md#trust-messages)).
- The ID and the key are made together, and they are lost together: a new key file has a new ID. So a hash of the key would add no check that the store does not make already. The random ID keeps one short form (a UUID) in each message, table, and window ID.

## Network

- **Device listener:** a second HTTP listener of the engine server, on `127.0.0.1:<devicePort>` (the hand-edit key `devicePort`, default 47810). It runs only while `devices.enabled` is true (default false).
- **Tailscale Serve:** when the device link turns on, the engine server runs `tailscale serve --bg --yes --https=47811 http://127.0.0.1:<devicePort>`. tailscaled then gives the listener to the tailnet with HTTPS and a real certificate. The call needs no elevation.
- **Public origin:** `https://<own tailnet name>:47811`, such as `https://desk-pc.demo-net.ts.net:47811`. The `Host` header of each request through Serve holds the port.
- The device link owns the tailnet port 47811 of the PC. A start replaces an entry on that port.
- **Start faults:** when Tailscale is not installed, does not run, or is logged out, when the tailnet has no HTTPS, when the device port is taken, or when the serve call fails, the link goes to `error` with the reason in plain words, and no listener runs.
- Nothing of the Harness listens on another address. No firewall rule, no UPnP, no Funnel, and no relay of the Harness. The main listener of the engine server and its checks stay as they are.
- All Tailscale calls go through `server/src/devices/tailscale.ts`: `status --json`, the serve call, `serve status --json`, and `serve --https=47811 off`. Each call has an argument list and a hidden console.
- **Test instances:** with `HARNESS_DATA_DIR` set, the engine server uses a fake Tailscale with the origin `http://127.0.0.1:<devicePort>`, and two test instances pair over `127.0.0.1`. The dev-only switch `HARNESS_DEV_REAL_TAILSCALE=1` gives a test instance the real Tailscale for the phone bench. That test instance then takes the tailnet port 47811 of the PC.

### The serve entry

- **Ours:** an entry is ours only when the serve status holds exactly this: TCP port 47811 with only `HTTPS: true`, one Web entry `<host>:47811`, and in it only the handler `/` with only `Proxy: http://127.0.0.1:<devicePort>`.
- **Stop:** each ordered stop (the switch off, Quit, a restart of the engine server, or a Full restart) reads `serve status --json` first. It runs `serve --https=47811 off` only for an entry that is ours. Another entry stays, and the log gets `device-unserve-failed`. Before the engine server tells the Session host to quit or restart, it waits up to 10 seconds for the stop.
- **Stale entry:** the Session host stops the engine server with a kill, and a kill leaves the entry. So a start of the engine server with the link off removes a stale entry that is ours (`device-stale-serve-removed`). A start with the link on replaces it.

### Warm-up

- After the serve call, the link stays `starting` with the note "Tailscale gets the certificate of this PC. The first time can take a minute."
- The engine server asks its own public origin for `/device/hello` each 3 seconds, with 15 seconds for each try, for up to 120 seconds. The first answer 200 with the own Device ID turns the link `on`. After 120 seconds, the link turns `on` anyway, and the log gets `device-warm-timeout`.
- A pairing offer opens only in `on`. A turn-off during the warm-up works at once.
- Reason: in the real test, the first HTTPS request to the own name took about 54 seconds, most likely for the first certificate of the PC. Each later request took 1 ms.

### Checks of each request

The device listener checks each request in this order. A refusal answers `{error}` with its status.

1. **Host:** exactly `127.0.0.1:<port>`, `localhost:<port>`, or the own public host with its port, compared in lower case. `X-Forwarded-Host` does not count. So DNS rebinding fails.
2. **Owner:** when the request has `Tailscale-User-Login`, the value must be the login of the owner of the PC (`User[Self.UserID].LoginName` of `tailscale status --json`). Else 403. Serve puts the real login into this header, and it replaces a value that the client sends. A request with no such header passes, because a request on the loopback port has none. A local process can send any value to the loopback port, so the header is never a proof, and the owner check is only defense in depth.
3. **Path:** it starts with one `/`.
4. **Origin:** for each request that is not GET or HEAD, no `Origin`, the loopback origin `http://127.0.0.1:<port>`, or the own public origin.
5. **Route and method.**
6. **Rate:** the pairing paths allow 30 calls a minute for the whole listener (429).
7. **Size:** a body of at most 64 KB (413). A route can allow more for one request that it knows ([Limits](#limits)).
8. **Proof:** a signed request, or the cookie of a remote session. A [stream](#streams) proves itself before its body, so check 8 comes before check 7.

An upgrade gets the Host, Origin, and Owner checks first, then its route and its proof. Node limits the headers to 16 KB and the time for the headers to 10 seconds. The listener ends a request whose body is not complete after 30 seconds, except a stream with a good signature. A client error destroys the socket.

### Routes

| Route | Proof | What it does |
|---|---|---|
| `GET /device/hello` | None | `{app: "harness", v: 1, deviceId, name, kind, pairing}`. `pairing` tells whether an offer is open. It never gives the code. |
| `POST /device/pair/start` | None | [Pairing](#pairing) |
| `POST /device/pair/finish` | None | [Pairing](#pairing) |
| `POST /device/ticket` | Signed | [Tickets](#tickets) |
| `GET /device/enter` | A ticket | [Enter](#enter) |
| `GET /phone` and the paths under it | None | The phone page and the app, GET and HEAD only ([Android app](android-app.md)) |
| `/device/link` (upgrade) | Signed | The link between two PCs ([Device link](device-link.md)) |
| `GET /device/alerts` | Signed | The Alerts of a phone, as a long poll ([Alerts for a phone](device-link.md#alerts-for-a-phone)). It also tells the phone that a [file job](#files-of-a-phone) waits. |
| `GET /device/pcs` | Signed, a phone only | The other PCs of this PC ([Other PCs for a phone](#other-pcs-for-a-phone)) |
| `POST /device/files/next` | Signed, a phone only | The file jobs that wait for this phone ([Files of a phone](#files-of-a-phone)) |
| `POST /device/files/result/<job ID>` | Signed, a phone only | The answer to a file job |
| `POST /device/files/upload/<job ID>` | A signed stream, a phone only | The content of a file of the phone |
| `GET /device/files/download/<job ID>` | Signed, a phone only | The content of a file of this PC for the phone |
| `POST /device/search` | Signed | A search in the Sessions of this PC ([Search across Devices](search-and-stats.md#search-across-devices)) |
| `POST /device/places` | Signed | The branch of a Project folder, its worktrees, and their branches, for the New Session form of a PC with an older Harness. This version reads the same facts over the [channel](#channel-between-two-pcs). The route needs the shares `sessions` and `control`. The folder must be a Project of the Session list of this PC, else 404. The git runner reads the list. |
| `GET /device/settings` | Signed | The settings for a copy to another PC ([Copy settings from another PC](settings-and-keys.md#copy-settings-from-another-pc)) |
| The UI, `/ws/<name>`, and the media routes | Remote session | [What a remote session gets](#what-a-remote-session-gets) |

- Another area can add a route. Its route is signed, and its handler checks the shares in effect of the Device (`sharesFor`) at each request.
- Each answer of a `/device/` route has `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store`.
- No log holds the value of `Tailscale-User-Login`, `Tailscale-User-Name`, `Tailscale-User-Profile-Pic`, or `X-Forwarded-For`. A refusal logs only the path, the status, and a fixed reason.

## Pairing

Protocol version 1. Device A shows the code, and Device B joins: the engine server of PC B, or the phone app. Each text is UTF-8. Base64 is the standard alphabet with padding.

1. **Offer:** the user clicks "Code for a PC" or "Code for a phone" on A. A makes a pairing code: 60 random bits as 12 characters of the alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ`, shown as `XXXX-XXXX-XXXX`. One offer at a time. It ends after 10 minutes, at its first success, after 5 wrong proofs, or with Cancel. A phone offer also gives the address of its QR code: `<public origin>/phone#<code with dashes>`.
2. **Code:** B makes the typed code plain: upper case, no spaces, no dashes, `I` and `L` as `1`, and `O` as `0`. The plain code has 12 characters of the alphabet.
3. **Hello:** B calls `GET /device/hello`. B stops when `app` is not `harness`, when `v` is not 1, when the ID is its own, or when `pairing` is false.
4. **Start:** `POST /device/pair/start` with `{"v":1}` gives `{"nonce":"<32 random bytes in base64>"}`. A nonce is good for one finish, for 2 minutes. An offer has at most 20 open nonces (429).
5. **Key:** `key = HKDF-SHA256(ikm = the plain code as ASCII, salt = the 32 bytes of the nonce, info = "harness-pair-v1", length = 32)`.
6. **Card:** the card of B has the keys `deviceId, name, kind, icon, publicKey, origin`.
   - `deviceId`: a UUID in lower case. `name`: 1 to 64 characters, with no white space at the start or the end and no control character (U+0000 to U+001F, U+007F to U+009F, U+2028, U+2029). `kind`: `pc` or `phone`. `icon`: `[a-z0-9][a-z0-9-]{0,39}`. `publicKey`: SPKI DER of a P-256 key in base64, at most 200 characters. `origin`: the public origin of a PC (`https://<name>:<port>`, with no path), or `null` for a phone.
   - `canonical(card)` is the JSON text of an object with exactly these keys in this order, with no white space, as `JSON.stringify` writes it: `"` and `\` get a backslash, and `/` and each other character stay as they are. Example: `{"deviceId":"5d0c8a4e-3c1b-4f7a-9d2e-1a2b3c4d5e6f","name":"travel-laptop","kind":"pc","icon":"laptop","publicKey":"MFkw...","origin":"https://travel-laptop.demo-net.ts.net:47811"}`.
7. **Finish:** `POST /device/pair/finish` with `{"v":1,"nonce":"<nonce>","device":<card of B>,"proof":"<base64 of HMAC-SHA256(key, canonical(card of B))>"}`.
8. **Checks of A, in this order:** the form (400); an open offer (403); a known nonce that is not too old, which A deletes at once (403); a card that is not A itself (400); a P-256 key (400); the kind of the offer (409); an origin for a PC (400); then the proof, in constant time (403, and one wrong proof). No check before the proof uses a try or tells a secret.
9. **Answer of A:** A stores B as `trusted` ([Known ID with another key](#known-id-with-another-key)) and ends the offer. It answers `{"device":<card of A>,"proof":"<base64 of HMAC-SHA256(key, canonical(card of A) + "|" + publicKey of B)>"}`. `publicKey of B` is the exact text that B sent. A sends its proof only after B proved the code, so a fake A or a relay learns nothing.
10. **Checks of B:** the proof of A, in constant time, and a card of A with the Device ID of the hello, the kind `pc`, an origin, and a P-256 key. Then B stores A as `trusted`.

- A PC tells its trusted PCs about a new Device with `device-added`. They store it as `pending`, and the user approves it there with one click. A pending Device has no access ([Device link](device-link.md)).
- **Remove:** the Device goes to `removed` at once. Its remote sessions and its links end, and the trusted PCs get `device-removed`.

### Known ID with another key

- A pairing with a Device ID that the trust store holds as `trusted` or `pending` with another key gets 409: "This Device is paired with another key. Remove it first, then pair again." The row stays as it is. A joining PC shows the same text when the card of the other PC breaks this rule.
- A pairing with a known ID and the same key writes the new card (name, kind, icon, origin) and makes the Device `trusted`. So a code also approves a pending Device.
- A pairing with a `removed` ID and a valid code is a new pairing. The store writes the new key, the card, and the time of the pairing. It resets the shares of the Device to the defaults, and it clears the address, the version, and the last seen time. An older `device-removed` of another PC does not undo it, because the removal is older than the pairing ([Device link](device-link.md)).
- Reason: a legitimate key changes only with a new key file, and then the ID changes too. So another key for a known ID means another party or a fault. The user decides with Remove.

## Signed requests

Version 1. The device link between PCs, the ticket call, and the phone app use them.

- **Headers:**
  - `x-harness-device`: the Device ID of the sender.
  - `x-harness-time`: milliseconds since 1970, 1 to 16 digits.
  - `x-harness-nonce`: 16 random bytes in base64url with no padding (22 characters).
  - `x-harness-signature`: ECDSA P-256 with SHA-256, DER, in base64, at most 200 characters.
- **Signed text:** these 7 lines, joined with `\n`, with no line end at the end:
  1. `harness-device-v1`
  2. the method in upper case
  3. the path with the query, exactly as in the request line
  4. the time
  5. the nonce
  6. the SHA-256 of the body bytes in lower case hex (of an empty body for GET and for an upgrade)
  7. the Device ID of the receiver
- **Checks of the receiver, in this order:** the four headers (401); their forms (401); a `trusted` Device (403); a signature that fits the stored key (403); a time within 120 seconds of its own clock (401); a new nonce for this Device (403).
- **Another clock:** the 401 for the time gives the time of the receiver in `x-harness-time`. Its signature is in `x-harness-answer`, for these lines: `harness-answer-v1`, the Device ID of the sender, the nonce of the request, and `clock:` with the time. The engine server that sent the request checks the signature. Then it sends the request one time more with the time of the receiver, and it uses this time for the next requests to that PC. The device link does the same with its next dial, and the phone app does the same. So two PCs work together while the clock of one PC is wrong. The Devices page says how far the clock of the other PC is off, and what to do. An older Harness gives no such time. Then the two PCs do not connect, and the Devices page says that the clock is off.
- The receiver keeps each used nonce for 5 minutes, at most 100,000, and it refuses each request while the store is full (403). It stores a nonce only after the signature holds, so nobody fills the store with no key.
- A WebSocket upgrade sends the same headers.
- Each request of the engine server to another Device has `redirect: 'error'` and a time limit, and it reads the answer with a size limit ([Limits](#limits)).

### Streams

A file is too large to hash before its first byte. So the content of a file goes as a stream:

- Line 6 of the signed text is the word `stream`, not a hash. TLS protects the body.
- The receiver checks the signature before it reads the body. So a request with no key sends no byte into a file.
- A route is a stream route or a normal route, never both. A stream signature never opens a normal route, because a hash is always 64 hex characters. A normal signature never opens a stream route.
- The path holds the ID of the job, so the signature names the job.

### Signed answers

An answer that tells a phone to do something has a proof of the PC, because the name of the PC in the tailnet alone does not prove its key:

- The header `x-harness-answer` is the signature of the device key of the PC over 4 lines: `harness-answer-v1`, the Device ID of the phone, the nonce of the request, and the SHA-256 of the answer in lower case hex.
- The phone checks it with the public key that it stored at the pairing. With no good signature, it does nothing.
- The nonce belongs to one request of the phone. So an old answer, or an answer for another phone, fails.
- Now: the answers with file jobs and the answer of `/device/pcs`.

## Remote sessions

A remote session is the login of a remote window: a cookie that lets one Device show the UI of this PC. The word session here does not mean a Session.

### Tickets

- `POST /device/ticket` (signed) with `{window, hostOrigin, onBehalfOf?}` gives `{ticket, expires, window}`.
- `window`: a name of 1 to 80 characters of `A-Za-z0-9._-`. The answer gives the window ID `remote:<Device ID>:<name>`, with the Device of the session.
- `hostOrigin`: the origin of the page that frames the remote window, or `null` for a top-level window (the phone app). It must be a loopback origin (`http://127.0.0.1:<port>` or `http://localhost:<port>`: the own window of the viewing PC) or the origin of a trusted PC. Else 403.
- `onBehalfOf`: a trusted PC asks for a Device that this PC trusts too, such as the phone that shows the first PC. Only a PC can ask so. The session belongs to the named Device, and its shares are the shares of both Devices: a share is on only when it is on for both.
- The Device needs the share `sessions` (403).
- A ticket is 32 random bytes in base64url, for one use, for 60 seconds. At most 200 tickets are open (429).

### Enter

- `GET /device/enter?ticket=<ticket>&next=<path>`. The first use ends the ticket. A wrong, used, or old ticket gets 403.
- `next` must be a path of the same origin: it starts with one `/`, does not start with `//`, has no `\` and no white space, and has at most 2000 characters. Else 400. No `next` means `/`.
- A valid cookie for the same Device, the same `via`, and the same host origin stays. The answer is only a 303 to `next`.
- Else the listener makes a new remote session. It sets the cookie `harness_remote` with 32 random bytes in base64url: `HttpOnly; Path=/; Max-Age=2592000`, with `SameSite=None; Secure; Partitioned` on the public host, else `SameSite=Lax`. The answer is a 303 to `next`.
- The table `remote_sessions` keeps only the SHA-256 of the cookie, with the Device, the `via` Device, the host origin, and the times. It writes the time of use at most one time an hour.

### What a remote session gets

- The UI files (`/`, `/index.html`, and `/assets/`), the socket `/ws/<name>`, and the media routes, each under the [access rules](#access-rules).
- The UI files get the CSP of the engine server with `connect-src 'self'`, the `frame-src` list of the trusted PCs, and `frame-ancestors` with exactly the host origin of the session (or `'none'`).
- The socket path holds the window name, because the window ID comes from the session and the path: `remote:<Device of the session>:<name>`. The server ignores `?window=`. `/ws` with no name, or a name with a colon, a slash, or 81 characters, gets 400.
- A message on a remote socket has at most 32 MB.
- **No front:** the engine server ignores `front` of `open-session` and `tab-page` from a remote socket. A remote window never brings a window of this PC to the front.
- **One hop:** a session with a `via` Device cannot ask for a ticket. `device-ticket` gets "Open it from the first window.", and `open-remote` gets `remote-refused`.

### End

- A remote session ends when its Device is removed, when the share `sessions` goes off for it or for its `via` Device, when the device link goes off, and after 30 days with no use. Its sockets close with 4403 "The remote session ended." At a turn-off of the link, the text is "The Device link is off."
- Each socket keeps the shares of its connect. When the shares in effect change, the engine server closes the socket with 4409 "The shares changed.", and the UI connects again with the new shares.
- **The Tab of an ended window** asks for a new ticket at once. When the other PC gives none, the Tab shows the reason, for example "travel-laptop does not share its Sessions with desk-pc. Turn on Sessions for desk-pc on the Devices page of travel-laptop." While you see the Tab, it asks again every 10 seconds, and it asks at once when you go back to it. So it opens by itself when the other PC shares its Sessions again. A window that ends two times in 10 seconds waits for the next 10 seconds.
- A remote session stays over a restart of the engine server and during the warm-up.

## Files of a phone

Each paired PC can open the shared storage of a phone, read and write, while the phone allows it ([Files for my PCs](android-app.md#files-for-my-pcs)). The page is in [Files of a phone](devices-ui.md#files-of-a-phone). The code is in `server/src/devices/files/`, and the contract is `protocol/src/phone-files.ts`.

- **The phone always dials.** It opens no port. The PC puts a file job into a queue, and the phone fetches it.
- **Who can ask:** only a local window of this PC. The messages `phone-files` and `phone-transfer-end` are `never` for a remote window. The other PC talks to the phone itself.
- **No share:** a share is what this PC gives to the phone. The files are what the phone gives to this PC, so only the switch on the phone counts. The phone must be `trusted`.

### Jobs

| Job | What the phone does | Its answer |
|---|---|---|
| `roots` | List its storages | The path, the name, the size, and the free space of each one |
| `list` | List one folder, at most 20,000 entries | The name, the kind, the size, and the time of each entry. `more` says that the list is cut. |
| `mkdir` | Make a folder. With `free`, it takes the next free name. | The name |
| `rename` | Rename a file or a folder in its folder. It never replaces another one. | The name |
| `delete` | Delete up to 200 paths, each with its contents. It follows no link. | The count, and the paths that stay with the reason |
| `read` | Send the content of a file with `upload` | The upload is the answer. |
| `write` | Fetch the content with `download`, write it to a part file, and rename the part file to a free name | The name |

- **ID:** 128 random bits in hex. A job goes only to its phone, one time, and it takes one answer. Another Device gets 403, and the job stays open. A used, old, or unknown ID gets 404. A second content request for the same job gets 409.
- **Order:** the PC adds a job, and it answers the held long poll of the phone at once with `files: true`. The phone calls `next`. The answer to a result or to an upload holds the next jobs, so a copy of many files needs one request for each file.
- **At the same time:** at most 4 small jobs and 2 streams for each phone. So a folder opens while a large file runs.
- **An answer is untrusted:** the PC checks it with a zod schema. A fault has a code (`off`, `permission`, `refused`, `missing`, `exists`, `space`, or `failed`) and a text.
- **A phone that is removed** loses its jobs at once.

### What the phone tells

The long poll holds the state of the files in its query: `files=1` (on), `files=0` (off), or `files=2` (on, but Android does not allow it yet). `alerts=0` asks for the files only, and `hold=0` only tells the state. The PC keeps the last state in memory.

| State | What the page says |
|---|---|
| The phone does not take a job in 25 seconds | The phone does not answer. Open the Harness app on the phone one time. |
| `files=0` | The phone does not share its files with this PC. Turn on Files in the Harness app: menu > Files for my PCs. |
| `files=2` | Android does not let the Harness app open the files yet. In the Harness app: menu > Files for my PCs > Open the Android setting. |
| A long poll with no `files` (an app before this feature) | The Harness app on the phone is too old to share files. Open the app, then menu > Check for an update. |

- A new state ends the held long polls of the phone, so a switch on the phone acts at once.

### Transfers

- A copy or a send is one transfer of one or more files and folders. The PC first counts the files. Then it makes a job for each file, 3 at a time.
- **No half file:** the PC writes a file from the phone to `~harness-<transfer>-<random>.part` in the picked folder. When the size is right, it claims a free name and renames the part file. A stop, a fault, or a cut deletes the part file. The phone does the same with `.harness-<job ID>.part`.
- **Free names:** a file or a folder with a name that exists gets `name (2).ext`. It never replaces another one.
- **Retry:** a file that breaks in the middle, or whose job got lost on its way to the phone, starts again one time.
- **A fault of one file** does not stop the others. The transfer names each file that was not copied. A full drive, a phone that does not answer, or a switch that goes off stops the transfer.
- **Space:** the PC checks the free space of the drive or of the phone before the first file.
- **A stop of the engine server** ends its transfers. The file `phone-transfers.json` of the data folder names the open transfers. The next start deletes their part files and shows each one as not complete.

### File names from the phone

A name from the phone is untrusted. `cleanName` in `server/src/devices/files/names.ts` makes a plain Windows name of it:

- `<`, `>`, `:`, `"`, `/`, `\`, `|`, `?`, `*`, and control characters become `_`. Marks that hide or turn the text go away, such as U+202E, which can hide the ending of a program.
- No space at the start, and no dot or space at the end. A device name, such as `NUL` or `con.txt`, gets `_` in front. An empty name becomes `_`.
- At most 200 characters, and shorter in a long folder. The ending stays.
- A name with a slash or a control character in a folder list is not copied, and the transfer names the folder. The PC joins each name to a folder that it made itself, and it checks that the result is still in that folder.

## Other PCs for a phone

A phone pairs with one PC. The other PCs of the user learn the phone from that PC, and the user approves it there. But the phone does not know them. So the phone app asks its PC:

- `GET /device/pcs` gives `{pcs: [{deviceId, name, kind, publicKey, origin}]}`: each `trusted` PC with an origin. The answer is a [signed answer](#signed-answers).
- Only a trusted phone gets it, and only while the share `sessions` is on for it. Else 403.
- What the app does with it is in [Other PCs](android-app.md#other-pcs).

## Shares

| Share | What it gives the other Device |
|---|---|
| `sessions` | See the Sessions, the Projects, and the chats. A remote window needs it: with `sessions` off, a Device gets nothing. |
| `control` | Send Prompts and answers; start, stop, rename, fork, and delete Sessions; and each Claude run with no Session. This is full access to the PC: an agent that gets a Prompt can read each file and run each command. |
| `terminal` | Terminal Tabs, shell commands, the Start command of a Project, and the custom commands of the Git page. For a PC also [Admin mode](session-view.md#admin-mode): Windows asks on the screen of this PC. |
| `git` | The Git page, with its changes to the Projects, such as checkout, pull, and discard. It also shows the GitHub notices and the GitHub facts of the account of the user, for all his Repos. |
| `files` | File and picture previews, attachments, and the Storage page. |
| `search` | The Search page. |
| `stats` | The usage, the limits, and the Stats page. |
| `settings` | Read and change the settings, except the keys of [the first question](#three-questions) and the programs and folders of the [Extension settings](#extension-settings). |
| `prompts` | The Drafts and the Prompt history, also for Arrow Up on other Devices. |
| `plugins` | The plugins, skills, MCP servers, and commands. |
| `devices` | Approve, remove, and rename Devices. |
| `agents` | Agents on that Device find and read the Sessions here, send Prompts to them, and start Sessions ([Calls of agents](#calls-of-agents)). |

- **Defaults:** each share is on, except `devices` and `agents` for a phone.
- **Store:** the settings key `devices.shares` holds the global switches: what this Device gives to each paired Device. The `shares` column of a Device holds only the switches that differ for it. The switch `agents` has its own column `share_agents`: an older build refuses a `shares` value with a name that it does not know, and then it would give each share.
- **In effect:** the switch of the Device, else the global switch, else on. A global switch never gives a phone `devices` or `agents`: only the own switch of the phone can.
- **Only at the Device itself:** the share switches, the device link switch, and pairing change only on the Device that gives the shares, never from a remote window. So a paired Device cannot give itself more.
- Approve from a remote window needs each share but `agents`.

### What a Device with no `devices` share sees

A phone has no `devices` share by default, but it shows the Sessions of all PCs that trust it. So a remote window with the share `sessions` gets these things:

- **The other PCs:** the lists and the states of each PC that lets this Device see its Sessions ([Device link](device-link.md#sessions)). It gets nothing about another PC, also not that the PC exists.
- **A small view of the Devices** (`small: true`): the name, the icon, the color, the kind, and the online state of this PC and of those PCs. It has no pairing offer, no tailnet list, no address, no key, no version, and no shares. The Devices page then shows only this list.
- **The joined Projects** of only those PCs (`project-joins`).
- **Commands** to those PCs ([Channel between two PCs](#channel-between-two-pcs)).

The share `devices` is still needed to approve, to remove, and to rename a Device, and to see the full view.

The Harness app on the phone loads only the PCs that it knows. When it does not know the PC of a remote Tab, the Tab says so, and it says how to add that PC. The UI asks the app with `HarnessPhone.knows(origin)`. An older app has no such call, so the Tab says it after 3 loads with no answer.

## Channel between two PCs

The [device link](device-link.md) brings the lists of the other PC to this PC. The channel carries commands to the other PC and brings the answers back: a rename, a delete, a pin, a Prompt, an action or a watch of an Extension, and a call of an agent.

**A channel is a remote window with no picture.** This PC gets a ticket, enters, and opens the socket `/ws/channel-<name>`, as a remote window does. So the other PC checks each command with the same shares, the same access table, the same Tab rule, and the same path rule as for a remote window. There is no second way into a PC.

- The code: `server/src/devices/channel.ts` (the engine server), `protocol/src/peer-channel.ts` (the tables), and `ui/src/devices/channel.ts` (the UI).
- **One channel for each window and Device**, so the request IDs of a window stay unique. The calls of agents use the name `agents`.
- **From the window:** `peer-send {device, message}`. The engine server of this PC checks the form of `message` with the schema of the client messages, and its kind with the table `travels`. Then the other PC checks everything again.
- **To the window:** `peer-message {device, message}` for each answer, and `peer-channel {device, state, error}` when the channel opens (`on`) or ends (`failed`).
- **A phone, or another PC, that looks at this PC** gets only what both PCs give it: this PC checks its shares here, and the ticket has `onBehalfOf`. A remote window with a `via` gets no channel (one hop).
- **No sign of a person:** a channel makes no Tab, it does not count as a look at a Session, and it does not make a phone online.
- **The start of a Session:** a New Session form that runs on another PC uses the same way, with a form window (`p-new-session-<ID>`) in place of a channel window ([New Session on another PC](window.md#new-session-on-another-pc)). A Terminal uses its own window. The other PC checks each message there with the rules of a remote window.

### What travels

`travels` has a decision for each client message: `window` (a window can send it), `server` (only the engine server itself: `agent-call`), or `no`. `comes` has a decision for each server message: `answer`, `named` (only for a Session that a command of this channel named, such as a `notice`), or `no`. The compiler and a test demand a row for each new kind.

- **Travel:** the commands of a Session, also its Admin mode, its queue, its Drafts, its Side chat, and its marks; the settings and the Start command of a Project; and `ext-call`, `ext-watch`, and `ext-unwatch`.
- **Do not travel:** what belongs to a window (Tabs, windows, panels, presets), the streams of a chat and of a Terminal, the settings, the builds, the Devices, the log of Admin mode, and what opens a program or a window on the PC.

The home PC sends a channel no snapshot and no broadcast. It sends only the answers and the `named` kinds. So a channel to a PC with 1000 Sessions costs less than 1 KB to open. An older Harness (0.8.0) sends a full window, and this PC drops the rest.

### Open and close

- The channel opens at the first command. It stays open while a watch or a call of an agent is open. Else it closes 60 seconds after the last message, with no sign to the window.
- The cookie of the channel stays in the memory of the engine server. The next channel to the same PC uses it again.
- A failed channel tries again only at the next command. `peer-channel` has `lost: true` when the connection broke, and not when the other PC refused. After a lost channel, the UI sends the commands that only set a value again, after 0.5, 1, 2, 4, and 8 seconds ([At once](devices-ui.md)).
- **Each command ends:** the channel has 12 seconds to open. In that time, it waits for a PC whose Harness still starts. After each command, the other PC has 15 seconds to answer a ping. The UI ends a call after 30 seconds. When a channel fails, each open call ends with its text:

| Cause | Text |
|---|---|
| The other PC is off or asleep, and the channel did not open | travel-laptop does not answer. It is off, asleep, or not connected. |
| The command went out, and no ping came back | travel-laptop did not answer. The command can still run there when it answers again. |
| The share `sessions` is off | travel-laptop does not share its Sessions with this Device. |
| A share changed | travel-laptop changed what it shares. Try again. |
| The other PC removed this PC | travel-laptop does not trust this PC now. Pair the two again. |
| The clocks are too far apart, and the other PC has an older Harness | The clock of travel-laptop is more than two minutes off the clock of this PC. Turn on "Set time automatically" in the Windows settings of both. |
| The other PC does not know the command | travel-laptop runs an older Harness. Update it there. |
| The engine server of the other PC restarted | The connection to travel-laptop ended. Try again. |

- **An older Harness** (0.8.0) does not answer `session-send`, `session-resend`, `move-check`, `move-run`, `fallback-move`, `fallback-back`, `draft-add`, and a `fork` with an `id`. So this PC does not send them there. It answers at once that the other PC runs an older Harness.
- **A folder that is not trusted:** a command that must start an Engine there starts nothing. The answer says to open the Session on the home PC and to trust the folder there. No question opens on the home PC, and the trust never travels. The first Prompt of a Fork then waits in the Draft of the Fork.

### Calls of agents

An agent of this PC uses the Sessions of another PC with `agent-call {id, tool, input, caller}`, and it gets `agent-call-result {id, text, error}`. The tools and their rules are in [Agents on each PC](agents-on-devices.md).

- **Only over a channel:** a remote window that sends `agent-call` is refused.
- **Two shares:** the call needs `agents` and the share of its tool in `agentToolAccess`: `search` for `find_sessions`, `read_session`, and the internal `turn_state`, and `control` for a tool that changes something. `run_as_admin` needs `terminal`, and so do its internal `admin_result` and `admin_stop` ([Administrator commands on another PC](agents-on-devices.md#administrator-commands-on-another-pc)). `screen_prompts` and `press_prompt` are `never`. A tool with no row is refused.
- **Only a PC:** the home PC refuses each call of a phone, also when the phone has the share `agents`.
- **Who asks:** the home PC takes the Device from the remote session, never from the call. The name in `caller` is only a label.
- **The switch on this PC:** "Agents on this PC can use my other PCs" (`devices.agentsReach`, on by default) in Settings > Devices.

## Access rules

`protocol/src/remote-access.ts` holds one table for each kind of request. `Access` is a share, `window` (the state of the own window, allowed with `sessions`), or `never`.

| Table | What it covers |
|---|---|
| `remoteAccess` | Each client message kind. Its type is `Record<ClientMessage['type'], Access>`, so the compiler demands a row for each new kind. |
| `serverAccess` | Each server message kind. A kind with no row is never sent to a remote window. |
| `extensionAccess` | For each Extension: the share of its watches, the share of its calls, and the rows of single actions (`actions`) and of named data (`data`). An unknown Extension needs `control`. |
| `fieldAccess` | An input field of an action that needs another share, such as `globalName` and `globalEmail` of the Git page action `setRepoSettings` (`control`: they change the global git config of the PC). |
| `settingAccess` | The settings keys with another share than `settings`. |
| `extensionSettingAccess` | Each settings key of each built-in Extension ([Extension settings](#extension-settings)). |
| `remoteRoutes` | The routes of a remote session. Each other route is `never`. |

- **Before the handler:** the device listener checks each client message of a remote socket against the table, with the shares in effect at that moment. It checks each route the same way.
- **Out:** each server message passes `serverAccess`. The snapshot of a remote window has empty values for what is off, and `remote: {device, viewer, shares}`, so the UI hides what is off.
- **Refused:** the message gets `remote-refused {kind, share, text}`. The text names the share with its label: "<name of the home Device> does not share Git with this Device." A message that no share allows gets "This needs the Harness window on <name of the home Device>." A call or a watch of an Extension also gets its error, so the UI does not wait. The socket stays.
- **Never from a remote window:** the share switches, the device link switch, and pairing; the actions that open a program or a window on the PC (Explorer, Rider, a merge tool); `attach-path`; windows and presets; builds and updates; Quit and shutdown; the sign-in dialogs; the log of [Admin mode](session-view.md#admin-mode) and its "Turn off for all"; the settings keys that the first question makes `never`; and a program, a path, or a folder in the [Extension settings](#extension-settings).
- **Tabs:** a message that names a Tab must name a Tab of its own window.
- **Admin mode:** an `admin-mode` that turns it on needs `terminal`, and a `send-prompt` that asks for the mode (`admin`) needs `control` and `terminal`. Both come only from a PC that looks with no PC between: a phone and a remote window with a `via` get the refusal of `never`, with each share on. An `admin-mode` that turns it off needs only `control`, because it takes rights away. The kind of a Device comes from the trust store, never from its messages. A Session that is not in the Session list gets a refusal too. The state of the mode goes to a PC that may turn it on, and to a phone, so that its list shows the Sessions.

### Three questions

Each new row answers these questions.

1. **Settings:** "Does the key turn off an ask, or change a text or a command that the Harness later sends or runs by itself?" Then the key needs `control`, or it is `never`.
   - `never`: `devices`, `riderPath`, `defaultPermissionMode`, and `fileLinkPrompt`.
   - `control`: `keepGoingPrompt`, `promptTemplates`, and `harnessCommands`.
   - Also: `defaultShell` needs `terminal`, and `extensions` needs `plugins`.
   - The hand-edit keys (`port`, `pipeName`, `claudeFolder`, and `devicePort`) are not on the Settings page, so no socket changes them.
2. **Claude runs:** "Does it make Claude run and spend plan usage?" Then it needs `control`. Now: the Side chat (`side-ask`), the Git page actions `messageFromClaude`, `explainWithClaude`, and `reviewPrompt`, and the Search actions `agentFind` and `agentStop`. The made names of Sessions have no client trigger.
3. **Named data:** "Does this data show facts of another share than the share of its watch?" Then the data gets that share. Now: `git` of `diff-review` and `git` of `status-line` need `git`, and `mcp` of `session-rail` needs `plugins`. `environment` of `session-rail` stays `sessions`, because the Session list shows the worktree and the branch of each Session too.

### Extension settings

The settings of the Extensions are one settings key (`extensionSettings`), and a change sends the whole value. So a remote window can change a view option of an Extension, such as the file list mode of the Git page, but not a program or a folder:

- The engine server compares the new value with the current value. Each Extension key that the change adds, changes, or removes is a changed key.
- Each changed key takes its row of `extensionSettingAccess`. The change needs the strongest: `never` before `control` before `settings`. An Extension or a key with no row is `never`.
- `settings`: a key that changes a view, or the default of a choice that a dialog shows before the action runs.
- `control`: a key that makes the Harness run something or send a request with no click. Now: `autoFetch`, `pushOnCommit`, and `avatarsFromWeb` of the Git page.
- `never`: a key that holds a program, a command, a path, or a folder. Now: `externalDiffTools`, `externalMergeTools`, and `repoSourceFolders` of the Git page, and `soundFolder` of the Inbox.
- A sound pick of the Inbox (`soundPicks`) can be the name of a built-in sound or the path of a file. So a changed pick must be a name (`a-z`, `0-9`, and `-`), else the change is `never`.
- A walk test (`tools/extension-setting-access.test.ts`) fails when a settings key of a built-in Extension has no row.

## Path rule

A remote window can name a file or a folder in a client message, in an Extension action, or in a route. `server/src/devices/paths.ts` checks each such value before the handler. Tables name each field:

| Table | Fields | Rule |
|---|---|---|
| Read | The files and folders that a handler reads, writes, lists, or probes: `/attachment`, the file parts of a Draft, the places of the Git page actions (such as save, clone, init, worktree, patch, and the commit template), and the sound folders of the Inbox | The full rule, also with `control` |
| Session file | A file that a Session names: `/chat-file`, `/path-preview`, and the file of "Attach as context" | With no `control`, the full rule. With `control`, the rule of a Session file. |
| Place | The folder of a new Session, also when the form reads its facts (git or not, the worktrees, the defaults), of launch options, of an added directory, of a move, of a Terminal, and of a Start command; the Project keys; and the three folder keys of a page state (`folder`, `worktreeFolder`, `extraFolders`) | With no `control`, the full rule. With `control`, the form, a real drive path, and no closed place. |
| Repos | The Repo of each Git page action and watch, and `folder` of `/git-blob` | The Repo rule |
| Inner | A path inside the Repo | The inner form. For the files of a commit, the history of a folder, and the update of the submodules, an empty path means the Repo itself. |
| URLs | A remote URL of the Git page | The URL form |
| Named | The sound pick of the Inbox actions that list the sounds | A full path gets the full rule. A name passes as a name. |

- **Form:** only `X:\...`, and a slash counts as a backslash. No `\\`, `//`, `\\?\`, or `\\.\`. No colon after the drive (an alternate data stream). No device name (`CON`, `NUL`, `COM1`, `CONIN$`, and the others). No 8.3 name (`~1`). No part that ends with a dot or a space. No wildcard and no control character. At most 1000 characters. `..` normalizes first. The form check comes before any file system call, so a UNC path never sends the NTLM hash of the user.
- **Full rule:**
  1. The form.
  2. No denied name in the path: `.ssh`, `.gnupg`, `.aws`, or `.git`, in any case.
  3. Lexically inside a root or an open place.
  4. The real path: no denied name, and inside an open place, or inside a root and not inside a closed place.
- **Roots:** the Project folders, the worktrees, and the added directories of the Session list, cached for 10 seconds. The home folder, its parents, and a drive root never count as a root.
- **Open places:** the attachments folder of the data folder, and `%TEMP%\claude`.
- **Closed places:** the data folder, the Claude folder, and the `AppData` folder of the home folder.
- **Real path:** the rule walks each part from the drive root with `lstat` and `readlink`, with no `realpath`. Each link target must pass the form, so a junction to a network path never reaches a file system call. At most 40 links. A missing part ends the walk: the rest is new.
- **Rule of a Session file** (user feedback, 2026-12-25: a link to a note in the Claude folder did not open on the other PC). A reply often names a file outside the Projects. With `control`, an agent can read that file for the same Device anyway, so the window gets it too. The form, the denied names, and the real path count as in the full rule. A place where keys can be stays closed:
  - the data folder;
  - the Claude folder, except its `projects` folder and each `.md` and `.txt` file;
  - the `AppData` folder, except `%TEMP%`;
  - each file and each folder of the home folder with a name that starts with a dot.

  `/chat-file` also needs a reply that names the file ([Untrusted Session text](architecture.md#untrusted-session-text)).
- **Repo rule:** `git rev-parse --show-toplevel`, with fsmonitor off and a 10 second limit, gives the top of the Repo. The answer is cached for 10 seconds, for at most 500 folders. The top must pass the form. It must not be a drive root, the home folder, or a parent of the home folder, and it must not be inside a closed place. Then the folder passes the full rule, or it is the top of a bigger Repo that holds a Project. A folder that is not in a Repo gets the full rule.
- **Inner form:** a relative path of at most 1000 characters, with no leading slash, no `..`, no denied name, no 8.3 name, no device name, no part that ends with a dot or a space, no `"*<>?|:`, and no control character.
- **URL form:** an `https`, `http`, `ssh`, or `git` URL with a host that does not start with `-`, or the form `user@host:path`. No `::` (the transports `ext::` and `fd::`), no white space, no backslash, and no `-` at the start. So a remote window cannot give a relative submodule URL.
- **Bare Repos:** the Git page refuses a bare Repo, because each git call has `safe.bareRepository=explicit` ([Git page](git.md)). So no `.git` folder that a remote window names runs a hook.
- **Walk test:** `tools/device-path-tables.test.ts` reads the schema of each client message, Extension action, and keyed watch. Each field with a place-like name is in a table, or in the exemption list with its reason.
- A refused message gets `remote-refused` with "<name of the home Device> shares only the files of its Projects." For a Session file with `control`, the text is "<name of the home Device> keeps this file closed for other Devices, because keys can be in its folder." A refused route gets 403, and the page shows the same two texts.

### Network paths

A PC can share a folder in Windows. When `desk-pc` shares `C:\work` as `work`, its file `C:\work\demo\shot.png` is also `\\desk-pc\work\demo\shot.png` for the other PCs. The Prompt box uses this when a Session runs on another PC ([Paths in the Prompt](window.md#paths-in-the-prompt)). A read of a network path has a risk: Windows signs in to the computer that the path names, with the account of the user. So a path from a stranger must never be read. The code: `protocol/src/network-paths.ts`, `server/src/path-moves.ts`, `server/src/devices/shared-folders.ts`, `server/src/devices/networks.ts`, and `server/src/devices/network-files.ts`.

1. **The facts:** each PC reads its own shared folders from the registry with `reg.exe` (`HKLM\SYSTEM\CurrentControlSet\Services\LanmanServer\Shares`), at the start and each 10 minutes. It only reads. A share counts when it is a folder on a drive and its name does not end with `$`. The PC tells its computer name and this list over the [device link](device-link.md#messages), and only to a PC that has the share `files`. Each PC also reads its own network drives with `reg.exe` (`HKCU\Network`), such as `Q:` for `\\desk-pc\D`, at the start, when a window connects, and when a New Session form opens, at most each 2 seconds. It tells them to no other PC.
2. **A change of a text** uses these facts and the answer to one question over the channel (`path-kind`: is there a file or a folder?). It changes only the text. It opens no file.
3. **A read** is a picture preview, Open, or a look at a file of a PC that did not answer the question. The engine server reads a network path only when all of this is true: exactly one paired PC has the computer name of the path, that PC is online, the name is the first part of its tailnet address, and one of its shared folders holds the file. It refuses each other network path before a file system call. A path with `..`, an IP address, `localhost`, `pipe`, `mailslot`, and a share with `$` never pass.
4. **A network path of this PC** is a file of this PC. The engine server finds the local path in its own list and reads the file there, so Windows signs in to nothing.
5. **One read at a time,** for all PCs together, because a PC that is gone blocks a file thread of Node. The limits are in [Limits](#limits). A PC that fails rests for some minutes, because some wrong sign-ins can lock an account of Windows.
   - **Through the drive:** when a network drive of this PC holds the file, each read goes through its letter (`Q:\...`), not through the computer name. Windows has signed in to the drive already. A first sign-in by name took 4.7 seconds on a real PC, and through the drive 0.07 seconds.
   - A drive that Windows did not connect yet, such as after a restart, has no root folder. Then the read uses the address that the drive names. A missing file and a refused sign-in get no second sign-in.
6. **A remote window** can read a network path only with `/path-preview`, only of the PC that shows the window, and only when it does not come through a third PC. In each other field and route, a network path fails the form.
7. **A frame that asks for paths** ([Frame messages](remote-window.md#frame-messages)) gets an answer only while its Tab is active and it has the keyboard, one question at a time. The answer holds only the paths that change. It does not say which other files this PC has.
8. **The home of a folder** (`homeOf`): a path on a network drive, or a network path of a paired PC, is a folder of that PC. The rule needs the proof of point 3: exactly one paired PC has the name, and one of its shared folders holds the path. Here the name can be the computer name, the full tailnet name (`desk-pc.demo-net.ts.net`), or a tailnet address (`100.64.0.1`) of that PC, because Windows can map a drive to each of them. The engine server gets the addresses from `tailscale status`, one time for each paired PC. The rule only compares texts and opens no file. The New Session form ([A folder on a drive of another PC](window.md#new-session-on-another-pc)), the tool `new_session`, and the joined Projects use it.
9. **A file of another PC opens on the PC where you sit.** The window asks its own engine server (`path-action` with the Device and the Session of the file):
   - The engine server looks for the file through the shared folders of that PC, with the proof of point 3. It also tries to open the file, because Windows can show a file and refuse to open it.
   - Then a program opens the same path: with the drive letter of this PC, such as `Q:\work\demo\plan.md`, else the network path. So a program on this PC works on the real file.
   - When the shared folders do not give the file, it gets the file with `/chat-file` from the other PC and opens a copy in `%TEMP%\harness-opened`. The copy is read-only, so you do not change the copy by mistake. A notice says so: "desk-pc does not share this folder with this PC, so this is a read-only copy." So a copy needs a reply that names the file, and the path rule of the other PC.
   - "Show in Explorer" and a folder need a shared folder. A file of an incognito Session never comes as a copy.
   - A program or a script shows in Explorer and does not start, as for a file of this PC.
10. **Nothing in Windows changes:** the Harness makes no shared folder, changes no right, and keeps no password. The rights of Windows decide who can open a file in a shared folder.

## Limits

| What | Limit |
|---|---|
| A request body of the device listener | 64 KB (413). The answer of an open `list` job of this phone: 8 MB. The answer of an open `delete` job: 1 MB. A stream has no limit: its job names it. |
| The headers of a request | 16 KB, in 10 seconds; a request in 30 seconds, except a signed stream |
| Open file jobs of a phone | 100; at the same time 4 small jobs and 2 streams |
| The time of a file job | 25 seconds until the phone takes it; then 45 seconds for a small job, 5 minutes for a delete, and 60 seconds with no byte for a stream |
| A folder list of a phone | 20,000 entries |
| A transfer | 50,000 files and folders, 100 folders deep |
| Pairing calls | 30 a minute for the listener |
| Open nonces of an offer | 20, each for 2 minutes |
| Wrong proofs of an offer | 5 |
| Used nonces of signed requests | 100,000, each kept for 5 minutes (a copy of many small files uses 1 or 2 for each file) |
| Clock difference of a signed request | 120 seconds |
| A read of a network path | One at a time; 3 seconds, 10 seconds for a file that you open, and 20 seconds for the content of a picture; at most 5 seconds in the queue. A PC that fails rests for 1 minute, then 5, then 15. |
| A read-only copy of a file of another PC | 50 MB, in 120 seconds. The next copy removes each copy that is older than 7 days. |
| Paths that one change of a text can change | 40, in a text of at most 200,000 characters |
| Shared folders that a PC tells | 50 |
| Open tickets | 200, each for 60 seconds |
| A message on a remote socket | 32 MB |
| An answer of `/device/hello` (the probe and the warm-up) | 4 KB |
| An answer of `/device/ticket` | 8 KB |
| An answer of a pairing call | 64 KB |
| A remote session | 30 days with no use |
| The hello probe of the tailnet | 4 seconds, cached for 60 seconds; only untagged peers of the same Tailscale user, only while the link is on |
| `tailscale status --json` | Cached for 10 seconds |

The engine server reads each answer as a stream and stops at the limit, so a bad peer cannot fill the memory.

## Stores and settings

- **Migration 80:**
  - `devices`: `device_id`, `name`, `kind`, `icon`, `color`, `public_key`, `origin`, `address`, `state`, `added_at`, `added_by`, `last_seen`, `version`, and `shares`.
  - `remote_sessions`: `token_hash`, `device_id`, `via_device`, `host_origin`, `created_at`, and `used_at`.
  - Migration 81 adds the column `used_at` of `tab_windows` for the remote windows ([Remote window](remote-window.md#tabs-of-a-remote-window)). The device link adds migrations 82 and 83 ([Device link](device-link.md)). Migration 88 adds the column `share_agents` of `devices`.
- **Settings:** the key `devices` with `enabled` (false), `name` (null: the host name), `icon` (`desktop`), `color` (null: a color from the Device ID), `shares` (`{}`), `promptsFromDevices` (true), `alertsFromDevices` (true), `agentsReach` (true), `sync` (`{}`: the groups that differ in [Same on all PCs](settings-and-keys.md#same-on-all-pcs)), and `ownView` (`{}`: the groups of the [own view](remote-window.md#own-view-of-each-device) that are off). The key `deviceLooks` (`{}`): the name, the icon, and the color of each Device ID, [the same on all PCs](devices-ui.md#icons-and-colors). The hand-edit key `devicePort` (47810).
- **Files:** `device-key` of the data folder. No key, token, pairing code, cookie, or ticket goes into the repo or into a log. A remote window never gets the pairing code.

## Threats

| Threat | What stops it |
|---|---|
| A node of the tailnet with no pairing calls the device listener | Each route except hello, pairing, enter, and the phone page needs a signed request or a remote session. Hello gives no secret. |
| A web page in a browser of the user calls the loopback port or the public name (DNS rebinding, a form post) | The exact Host check, the Origin check of each write and each upgrade, and no CORS headers. |
| A page on another `ts.net` name uses the cookie of a remote session | The Origin check of each upgrade, `frame-ancestors` of the session, and a cookie that is bound to its host origin. |
| A guess of the pairing code | 60 bits; 5 wrong proofs end the offer; 10 minutes; one offer at a time; 20 open nonces; 30 calls a minute. |
| A fake PC or a relay in a pairing | A sends its proof only after B proved the code. B checks the proof of A, which covers the key of B. |
| A copy of a signed request | The signature covers the nonce, the time, the method, the path, the body, and the receiver. |
| A Device ID with no key | Each check uses the stored key. A known ID with another key gets 409. |
| A stolen cookie | HttpOnly. The store holds only its hash. It is bound to its Device, its `via` Device, and its host origin. It ends with the share `sessions`, a removal, the link off, or 30 days with no use. |
| Another user of the tailnet | The owner check of `Tailscale-User-Login`. The hello probe goes only to peers of the same user. |
| A local process sends Tailscale headers | The headers are never a proof. |
| A paired Device takes more than its shares | The access tables for each message, route, setting, action, field, and named data. A new message kind has no default. The shares change only at the Device itself. 4409 at each change. One hop, with the shares of both Devices. |
| A paired Device reads files outside the Projects, sends the NTLM hash through a UNC path, or writes a git hook | The path rule: the form before any file system call, the denied names, the closed places, and the real path. With `control`, a file that a Session names can be outside the Projects, but not in a place where keys can be. |
| A page of another PC opens files or starts programs on this PC | This PC opens a file only for the frame that shows and has the keyboard, and only a file of the PC of that frame. A program or a script shows in Explorer and does not start. |
| A text of a stranger, such as a reply or a pasted page, names a network path, so Windows signs in to the computer of the stranger | [Network paths](#network-paths): a read goes only to a paired PC that is online, with its proven name, and only into a folder that this paired PC shares. |
| A paired PC claims the computer name of another computer | The name must be the first part of its tailnet address. Two paired PCs with one name get no read. |
| A paired Device runs a program through git (`ext::` or an option-like value) | The URL form. The Git page puts each client value after `--end-of-options` and refuses a bare Repo ([Git page](git.md)). |
| A paired Device spends the plan usage | Each Claude run needs `control`. |
| A paired Device changes what the Harness later sends or runs by itself, or gives it a program or a folder | Such settings keys and Extension settings keys need `control`, or they are `never`. |
| A bad peer sends a huge answer | Each answer is read with a size limit. |
| A machine or a program takes the name or the port of a PC, and gives a file job to the phone | The phone checks the signature of each answer with jobs with the key from the pairing. |
| A PC asks for a file outside the shared storage of the phone, or a switch is off | The phone decides: the path rule and the switch of the app ([Android app](android-app.md#files-for-my-pcs)). |
| Another Device answers a file job, or sends a file into it | A job has a random ID, works one time, and belongs to one phone. |
| A file name of the phone leaves the picked folder, or hides what it is | `cleanName`, and a check of the joined path. |
| The key file leaks | The rights of the token file. The key never goes into the repo. |
| A serve entry stays after a kill | The next start removes a stale entry that is ours. |
| A stop removes the serve entry of another program | A stop removes only an entry that is ours. |

### What stays open

- **Control is full access.** An agent that gets a Prompt can read each file and run each command of the PC. The path rule limits only the file routes and the messages of a remote window, not the Engine. The text of the share says so.
- **Pairing proves the code, not the key.** A party with the code pairs any key that it sends. The code lives 10 minutes and shows only on the screen of the user.
- **Denial of service:** a node of the tailnet can end an open offer with 5 wrong proofs, or use up the 30 pairing calls of a minute.
- **Hello is public in the tailnet:** it gives the name, the kind, and the Device ID of the PC to each node.
- **Half pairing:** when B refuses the card of A (a known ID with another key), A trusts B already. The user removes B on A.
- **Read marks:** a remote window marks Sessions as read on the home Device.
- **Remote session rows:** each enter with no valid cookie makes a row, with no cap. A row ends after 30 days with no use.
- **First certificate:** a join to a PC whose link turned on less than a minute ago can time out.
- **Network drives:** a Project on a network drive or a UNC path has a real path that is not a drive path, so a remote window cannot read its files.
- **Names of shared folders:** a paired PC with the share `files` learns the names and the paths of the shared folders of this PC.
- **The phone trusts its PCs with its files.** With the switch on, each local program that runs as the user on that PC can use the token of the Harness, and so it can read, change, and delete the files of the phone.
- **Login with non-ASCII characters:** Node gives the `Tailscale-User-Login` header as Latin-1, so the owner check refuses such a login. It fails closed.

## Later seams

| Later item | What this design keeps for it |
|---|---|
| A Session that runs on the phone | The phone is a Device with a Device ID and a key. A Session needs only a home Device. |
| A move of a Session to another Device | The home Device is a fact of the Session, not of the UI. |
| A sync of transcripts | The device link has versioned messages and a share for each stream. |
| A new key for a Device | Remove and pair again. A key change can come later as a request that the old key signs. |
| The usage of the other PCs | A new stream of the device link, with the share `stats`. |
| More than one hop | One hop now. A longer chain needs the shares of each Device in the chain. |

## Check before coding

Each row is a fact that no test confirmed yet, with its fallback.

| Fact | Fallback |
|---|---|
| The first HTTPS request after the first `tailscale serve` of a PC takes up to a minute. One real run took 54 seconds; the cause is most likely the first certificate. | The warm-up waits up to 120 seconds, and then the link turns on anyway. |
| Serve replaces a `Tailscale-User-Login` that a client sends (one real run) | The header is never a proof. |
| Serve keeps the query string of a WebSocket upgrade (one real run) | The window name is in the path of the socket. |
| The serve status JSON keeps the form of the Tailscale client of December 2026 | A stop leaves an entry that it cannot read and logs it. The next start of the link replaces it. |
| `ts.net` is on the public suffix list, so two tailnet names are two sites | The Origin check refuses each other name anyway. |
| The Android WebView keeps a `Partitioned` cookie in a frame and over a restart of the app | The phone app enters again with a new ticket ([Android app](android-app.md)). |
| A VPN program on a PC lets Tailscale through | The Devices page names the VPN in its "does not answer" text. |
