# Encrypted messages (`docs/z/`)

Password-protected pages, not linked from the blog. Hidden list: https://dasatomic.com/z/

Each page holds only AES-256-GCM ciphertext (key from the password via PBKDF2-SHA256,
600k iterations). Title, date, text and images are all inside the ciphertext; the
page source and the screen show gibberish until the right password is entered.
Each message can have its own password; the list opens only the entries that match.

## New message

Write the text **outside the repo** (so the plaintext is never committed):

    # plain text: first line = title, rest = body
    node tools/encrypt.mjs add ~/poruka.txt

    # rich: HTML with formatting, <style>, <script>; relative images/audio/video
    # are embedded into the encrypted data
    node tools/encrypt.mjs add ~/poruka/index.html --title "Naslov"

The password is asked at a hidden prompt (or `ENC_PASSWORD=... node ...`).
The command prints the link to send. Send the password separately.
Then commit `docs/z/`.

To remove a message: delete `docs/z/<id>.html`, then `node tools/encrypt.mjs index`.

Notes: anyone with the link can try passwords offline, so use a long passphrase
(several words) for anything that matters. Encrypted messages stay in git history.
