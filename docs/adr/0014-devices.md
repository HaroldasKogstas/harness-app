# Another Device shows a Session in a remote window of its home Device, through one device listener on the tailnet

The user wants his PCs and his phone to see and control the Sessions of each other (item 16). A Session runs on its home Device: the Device that holds its Project files. Another Device shows it in a remote window: the UI of the home Device, loaded from the home Device, in a frame of a Tab on a PC or on the full screen of the phone. Each PC has one device listener on 127.0.0.1, and `tailscale serve` gives it to the tailnet with HTTPS. Devices pair one time with a pairing code, and after that each request carries a signature of the key of the Device. One table says what a paired Device can do: the shares ([Devices](../spec/v1/devices.md)).

This replaces the line of [ADR 0003](0003-harness-stack.md) that planned "a second listener on the Tailscale address, with a paired token". Nothing of the Harness listens on the Tailscale address now: tailscaled holds that address and forwards to 127.0.0.1, and a signed request replaces the token.

## Considered Options

- **One UI that talks to the engine servers of many PCs:** one window shows all Sessions. But one PC can follow `master` while the other follows the public release. The main socket has more than 130 message kinds, and they change each week, so a UI of one build breaks on the server of another build. A remote window always comes from the same build as its engine server.
- **A second listener on the Tailscale address (ADR 0003):** no extra program. But the Harness then binds an address that can change and that other programs on the tailnet reach directly, and it needs its own HTTPS certificate. `tailscale serve` gives HTTPS with a real certificate, and the Harness listens only on 127.0.0.1.
- **A token that the Devices share:** simple. But a token that leaks gives full access until the user notices. A key pair per Device signs each request with its time, its nonce, its body, and the receiving Device, so a copied request does not work twice and a key of one Device cannot speak for another.
- **A relay or a cloud service of our own:** works without Tailscale. But it adds a server that the user must trust and run, and it is a new door from the internet. The tailnet already connects the Devices of the user.

## Consequences

- There is one door (the device listener) and one table of shares. A new client message kind or server message kind needs a row in the table before the compiler accepts it.
- A remote window sees only what its shares allow, and a share changes only on the Device that gives it.
- The phone app is a remote window on the full screen. It uses the same mechanism as a PC.
- The device link needs Tailscale with HTTPS on each Device. Without it, the link shows the problem, and no listener runs.
- Tailscale Serve has its own first wait: the first HTTPS request to a new name can take about a minute while the PC gets its certificate. The link waits for it before it offers a pairing.
- Not in this decision: a Session that runs on the phone, a move of a Session to another Device, and a sync of transcripts.
