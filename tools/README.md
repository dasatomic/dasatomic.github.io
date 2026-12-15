# Encrypted messages (`docs/z/`)

Password-protected pages, not linked from the blog. List: https://dasatomic.com/z/

The list is plain: it shows each message's title and date as links. Each message
page holds only AES-256-GCM ciphertext (key from the password via PBKDF2-SHA256,
600k iterations): its text and images show as runes until the right password is
entered. Every message has its own password.

## New message

Write the text **outside the repo** (so the plaintext is never committed):

    # plain text: first line = title, rest = body
    node tools/encrypt.mjs add ~/poruka.txt

    # rich: HTML with formatting, <style>, <script>; relative images/audio/video
    # are embedded into the encrypted data
    node tools/encrypt.mjs add ~/poruka/index.html --title "Naslov"

The title (`--title`, or the first line of a .txt) and date are public: they are
shown on the list. Add `--unlisted` to keep a message off the list, reachable only
by its link. To change a title, date or listing later, edit the `<script id="meta">`
JSON at the top of `docs/z/<id>.html` and run `node tools/encrypt.mjs index`.

The password is asked at a hidden prompt (or `ENC_PASSWORD=... node ...`).
The command prints the link to send. Send the password separately.
Then commit `docs/z/`.

To remove a message: delete `docs/z/<id>.html`, then `node tools/encrypt.mjs index`.

Notes: anyone with the link can try passwords offline, so use a long passphrase
(several words) for anything that matters. Encrypted messages stay in git history.
