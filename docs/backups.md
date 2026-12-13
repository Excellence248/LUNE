# Encrypted backups

Lune's data (members, posts, messages, pictures and voice notes kept in the database) can be copied to your own computer,
locked with a passphrase only you know. Nothing readable is ever written to disk.

## Take a backup
```
node --env-file=.env.local scripts/backup-database.mjs
```
It asks for a passphrase (hidden; type it twice, at least 12 characters). Result: `backups/<date>/` with one `.enc` file per
table. **Save the passphrase in a password manager and on paper. Lose it and the backup can never be opened.**

## Check it opens (do this every time)
```
node scripts/decrypt-backup.mjs backups/<date>
```
Opens every file and compares row counts and checksums. Saves nothing readable. Add `--out <folder>` to write readable
copies (they go in `backups-decrypted/` by default, which git ignores; delete them when done).

## Keep a second copy in a PRIVATE GitHub repository
1. On GitHub create a new repository, set to **Private** (for example `lune-backups`). Never use the Lune code repository.
2. `git clone https://github.com/<you>/lune-backups.git ../lune-backups`
3. `node scripts/publish-backup.mjs ../lune-backups`

The script refuses if GitHub says that repository is public, if it is not a GitHub repository, or if any file to be copied
is not locked.

## Rules
- Never commit `backups/` or `backups-decrypted/` to the Lune repository (both are in `.gitignore`).
- Never put the passphrase in a file, a commit, a chat, or `.env`.
- Take a backup before every migration or move.
