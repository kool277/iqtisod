# Data format specification

This document is the long-term contract for everything Jaybi stores. It is written so that someone with only this file, a copy of a backup, and the password can recover the data in ten years, with or without the app. Code references are for maintainers; the formats themselves do not depend on them.

## Names

**Why files still say moliya.** The product was renamed Jaybi in 1.3.0; the on-disk and cryptographic identifiers keep the historical 'moliya' name forever. That covers the format ids (`moliya-vault`, and `moliya-export` for exports with its schema files in `docs/schemas/`), the IndexedDB database `moliya`, the Web Lock `moliya-vault-session`, local storage keys `moliya.*`, the `.moliya` file extension and the `moliya-backup-YYYY-MM-DD.moliya` and `moliya-archive-YYYY-MM-DD.moliya` file names, every HKDF `info` string and AAD label (`moliya/…`, `moliya.…`), the throttle hash prefix `moliya-throttle|`, the golden fixtures, and the recovery tool `tools/moliya-decrypt.mjs` with its `MOLIYA_PASSWORD` variable, and the npm package name `moliya`. Changing any of them would stop existing vaults and backups from opening, or break scripts that rely on them. Only text shown to people, release zips (`jaybi-X.Y.Z.zip` from 1.3.0), and export file names (`jaybi-…`) use the new name.

## The guarantee

Every vault and backup written by any released version of the app (named Moliya up to 1.2.0, Jaybi from 1.3.0), starting with 1.0.0, must open with the exact same records and totals in every later version, for at least ten years from the release that wrote it. The rules that enforce this are in [Compatibility rules](#compatibility-rules), and the tests that check it are described in [Golden fixtures](#golden-fixtures).

## Version matrix

Three formats are versioned independently of the app version. A change to one does not force a change to the others.

| App release | Vault record (IndexedDB) | Backup file (`.moliya`) | SQLite schema (`PRAGMA user_version`) | KDF for new passwords |
| --- | --- | --- | --- | --- |
| 1.0.0 | 1 | 1 | 1 (stored as `user_version = 0`) | PBKDF2-SHA-256, 200,000 iterations |
| 1.1.0 | 2 | 2 | 2 | PBKDF2-SHA-256, 600,000 iterations |
| 1.2.0 | 2 | 2 | 3 | PBKDF2-SHA-256, 600,000 iterations |
| 1.3.0 | 2 | 2 | 4 | PBKDF2-SHA-256, 600,000 iterations |
| 1.3.1 | 2 | 2 | 4 | PBKDF2-SHA-256, 600,000 iterations |
| 1.4.0 | 2 | 2 | 4 | PBKDF2-SHA-256, 600,000 iterations |
| 1.4.1 | 2 | 2 | 4 | PBKDF2-SHA-256, 600,000 iterations |
| 1.4.2 | 2 | 2 | 4 | PBKDF2-SHA-256, 600,000 iterations |
| 1.5.0 | 2 | 2 | 4 | PBKDF2-SHA-256, 600,000 iterations |
| 1.6.0 | 2 | 2 | 4 | PBKDF2-SHA-256, 600,000 iterations |
| 1.7.0–1.7.5 | 2 | 2 | 4 | PBKDF2-SHA-256, 600,000 iterations |
| 2.0.0 | 2, or 3 with per-person keys | 2, or 3 | 4, or 5 | PBKDF2-SHA-256, 600,000 iterations, in a vault created before 2.0; Argon2id (64 MiB, 3 passes) with per-person keys |

1.3.0, 1.3.1, and 1.4.0 read every row above them: record and backup versions 1–2 and schema versions 1–4. They write record 2, backup 2, and schema 4. Readers never lose support for a version once it has been released. Private safes (1.2.0) live inside the encrypted database, so they changed only the schema version; the record and backup formats are the same as in 1.1.0. One-time codes and the sign-in check (1.3.0) add two tables (schema 4) and an optional `grants` field to the record and backup; the record and backup version numbers stay at 2 (see [One-time code wraps](#one-time-code-wraps-grants)). Because the backup carries `schemaVersion`, 1.1.0 refuses a 1.2.0 vault or backup, and 1.1.0 and 1.2.0 refuse a 1.3.0 one, with `FORMAT_TOO_NEW` instead of misreading it. The data is left untouched.

1.4.2 adds three optional fields without changing any version number: `aad` on wraps, `expiresAt` on grants, and `audit` on the record and backup. It reads everything earlier releases wrote. Earlier releases ignore the new fields, which is safe for `audit` but not for the other two: they cannot open a wrap that has `aad` (written for every new person, every new or reset password, and every KDF upgrade from 1.4.2) or redeem a grant that has `expiresAt` (every code issued from 1.4.2), and report a wrong password. So after 1.4.2 has saved a vault, going back to 1.4.1 locks out exactly those people and codes until an Admin resets them there; see [Rollback](devops-guide.md#rollback). The 1.4.2 recovery tool reads both kinds of wrap.

1.6.0 changes no version number. People details live in `settings` rows (see [People](#people-user_profile)) that earlier releases ignore, so 1.5.0 and earlier open a 1.6.0 vault unchanged; a suspended or former member has no wrap there either.

2.0.0 adds a second track beside these: record 3, backup 3 and schema 5 for vaults with per-person keys (every vault set up with 2.0.0 unless the build sets `VITE_V2_KEYS=0`, and a 1.x vault once an admin upgrades it), described in [Record version 3](#record-version-3-per-person-keys-20). It still reads and writes record 2 / schema 4 for every other vault, so 1.x opens a vault that 2.0 has not upgraded; 1.7.5 and older refuse record and backup 3 with `FORMAT_TOO_NEW` and leave them untouched.

The constants live in `src/db/versions.ts`. The KDF parameters live in `src/crypto/crypto.service.ts`.

## Layers

```text
.moliya backup file (JSON, UTF-8)          IndexedDB record (structured clone)
  ├─ metadata: format, versions, dates        ├─ same metadata
  ├─ wraps[]: one per user                    ├─ wraps[] with ArrayBuffers
  │    KDF(password, salt) = KEK              │
  │    AES-GCM(KEK).decrypt(wrappedDek) = DEK │
  ├─ grants[] (optional, 1.3.0): one per open ├─ grants[] with ArrayBuffers
  │    invite or reset code                   │
  └─ body: AES-GCM(DEK).decrypt = SQLite file └─ body
              ├─ private safe tables (schema 3): a second layer, encrypted with each owner's own keys
              └─ user_totp (schema 4): sign-in check secrets, encrypted with each owner's own password
```

A backup and an IndexedDB record carry the same information. The backup uses base64 text for binary fields; IndexedDB stores `ArrayBuffer`s. Anyone who can decrypt the body can read the ledger, but not the private safe rows or the sign-in check secrets inside it; those need the owner's password (or, for safes, the recovery code). See [Private safes](#private-safes) and [Sign-in check](#sign-in-check-user_totp).

## Cryptography

All algorithms are from the W3C Web Crypto API and are available natively in every browser and in Node.js.

| Step | Algorithm | Parameters |
| --- | --- | --- |
| Password to key-encryption key (KEK) | PBKDF2 | Password as UTF-8 bytes, no normalisation. Salt from the wrap (16 to 64 bytes; 32 in practice). Hash and iteration count from the wrap. Output: 256 bits. |
| Unwrap the data key (DEK) | AES-256-GCM | Key: KEK. IV: the wrap's 12-byte `iv`. Ciphertext: the wrap's 48-byte `wrappedDek` (32-byte raw key + 16-byte tag). Additional data: `UTF-8("moliya/wrap/v1|" + userId)` when the wrap has `aad: "moliya/wrap/v1"` (wraps written from 1.4.2), none otherwise. The plaintext is the raw 32-byte DEK. |
| Decrypt the database | AES-256-GCM | Key: DEK. IV: `body.iv` (12 bytes). Ciphertext: `body.ciphertext` (database + 16-byte tag). No additional data. The plaintext is a complete SQLite 3 database file. |

Readers accept any KDF parameter set in these bounds, so a file written with stronger settings in the future, or older weaker ones, still opens:

- `name`: `PBKDF2`
- `hash`: `SHA-256`, `SHA-384`, or `SHA-512`
- `iterations`: an integer from 100,000 to 2,000,000 in the app from 1.3.0 (10,000,000 in 1.1.0 and 1.2.0, which never wrote more than 600,000). The recovery tool accepts up to 10,000,000 until 1.4.1 and up to 2,000,000 from 1.4.2.

Anything outside the bounds is rejected as damaged, which also stops a tampered file from forcing a trivially weak or a denial-of-service iteration count. Every released version wrote 200,000 or 600,000, so the lower app ceiling rejects no real file. The same bounds apply to `grants[]`, `user_keys.kdf`, and `user_totp.kdf`.

When a person signs in with a wrap weaker than the current setting, the app wraps the same DEK again with a fresh salt and the current KDF, checks that the new wrap opens, saves it, and writes a `CREDENTIALS_UPGRADED` audit entry. Other people's wraps are upgraded when they next sign in. The DEK and the database ciphertext do not change, so nothing is re-encrypted and older backups keep opening with the passwords that were valid when they were made.

### Password verifier (`users.password_hash`)

Sign-in never compares `users.password_hash`; it succeeds only if the wrap unwraps and the body decrypts. The column is kept as a verifier and nothing derives keys from it.

| Schema | Value |
| --- | --- |
| 1 and 2 (1.0.0, 1.1.0) | Lower-case hex of the raw 256 PBKDF2 bits, which are the KEK itself. Anyone who reads the decrypted database can unwrap that person's `wrappedDek` without the password. |
| 3 and later (1.2.0+) | Empty string after migration 3, until the person's next successful sign-in. Then `hex(HKDF-SHA-256(ikm = raw PBKDF2 bits, salt = empty, info = UTF-8 "moliya/verifier/v1"))`: 256 bits, 64 lower-case hex characters, no prefix. The empty salt is HKDF's default of 32 zero bytes. Written without an audit entry. New, reset, and changed passwords store this form directly. |

Whenever the stored value is not the verifier (a pre-1.2.0 raw value, or the empty string left by migration 3), sign-in also wraps the same DEK again under a fresh salt with the current KDF, exactly like a KDF upgrade but without an audit entry when the KDF parameters do not change. A KEK-equal value read before that sign-in therefore no longer opens the stored wrap. Backups and archives written by 1.0.0 and 1.1.0 still contain the old KEK-equal values together with the old wraps they open. Exports blank the column (see [Exports](#exports)).

## Backup file

A `.moliya` file is a single JSON object encoded as UTF-8. Readers must ignore unknown fields. Binary fields are standard base64 with padding (RFC 4648 section 4).

### Backup version 2 (written by 1.1.0 and later)

```json
{
  "format": "moliya-vault",
  "version": 2,
  "appVersion": "1.1.0",
  "schemaVersion": 2,
  "createdAt": "2026-09-29T08:57:57.997Z",
  "updatedAt": "2026-09-29T08:57:58.202Z",
  "exportedAt": "2026-09-29T08:57:58.202Z",
  "cipher": { "name": "AES-GCM", "length": 256 },
  "wraps": [
    {
      "userId": "a8d8525b-009e-4bef-8014-94805d499726",
      "email": "admin@ledger.test",
      "kdf": { "name": "PBKDF2", "hash": "SHA-256", "iterations": 600000 },
      "salt": "<base64, 32 bytes>",
      "iv": "<base64, 12 bytes>",
      "wrappedDek": "<base64, 48 bytes>"
    }
  ],
  "body": { "iv": "<base64, 12 bytes>", "ciphertext": "<base64>" }
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `format` | string | Always `moliya-vault`. |
| `version` | integer | Backup format version. |
| `appVersion` | string | SemVer of the release that wrote the file. |
| `schemaVersion` | integer | SQLite schema version inside `body` (2 from 1.1.0, 3 from 1.2.0, 4 from 1.3.0). |
| `createdAt` | string or null | ISO 8601 UTC time the vault was first created, when known. |
| `updatedAt` | string | ISO 8601 UTC time of the last save. |
| `exportedAt` | string | ISO 8601 UTC time the file was downloaded. |
| `cipher` | object | Body cipher. Only `AES-GCM` with `length` 256 exists. |
| `wraps[]` | array | One entry per person. `email` is lower case and unencrypted. `kdf` is per wrap. From 1.4.2 a wrap may carry `aad: "moliya/wrap/v1"`, which binds its `userId` into the unwrap (see [Cryptography](#cryptography)); any other `aad` value is refused. Sign-in also requires the wrap's email, the `users.salt`, and the stored password verifier of the person named by `userId` to match, so a wrap relabelled to another person is refused. |
| `grants[]` | array, optional | One entry per open invite or reset code (1.3.0). Present only when there is at least one. See [One-time code wraps](#one-time-code-wraps-grants). |
| `audit` | object, optional | `{ seq, hash }` of the last audit entry when the file was written (1.4.2). Unencrypted. Readers ignore it if it is missing or malformed. See [Audit chain](#audit-chain). |
| `body` | object | Encrypted SQLite database. |

### One-time code wraps (`grants`)

From 1.3.0 an Admin can issue one-time invite and reset codes. Each open code adds one entry to `grants[]`, which wraps the same DEK under a key derived from the code instead of a password:

```json
"grants": [
  {
    "id": "5449265d-8332-4209-a884-1ecfb516de6c",
    "kind": "INVITE",
    "email": "late@access.test",
    "kdf": { "name": "PBKDF2", "hash": "SHA-256", "iterations": 600000 },
    "salt": "<base64, 32 bytes>",
    "iv": "<base64, 12 bytes>",
    "wrappedDek": "<base64, 48 bytes>"
  }
]
```

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | UUID, equal to `access_grants.id` in the database. |
| `kind` | string | `INVITE` (a new person joins) or `RESET` (an existing person sets a new password). |
| `email` | string | Lower case, unencrypted, at most 254 characters. |
| `kdf` | object | PBKDF2 parameters, same bounds as wraps. 1.3.0 writes PBKDF2-SHA-256 with 600,000 iterations. |
| `salt` | base64 | 16 to 64 bytes (32 in practice). |
| `iv` | base64 | 12 bytes. |
| `wrappedDek` | base64 | 48 bytes: the raw DEK wrapped with AES-256-GCM. |
| `expiresAt` | string, optional | From 1.4.2: the code's expiry, a canonical ISO 8601 UTC instant (`Date.toISOString()`), equal to `access_grants.expires_at` and bound into the wrap's additional data. Without a key, the app removes grants past this time from the stored record at every load. |

Grants live in their own array rather than in `wraps[]` on purpose: older recovery tools pick the first wrap whose email matches, so a reset grant for the same email could otherwise hide the person's real wrap. Older readers ignore the unknown `grants` key. The key derivation and the additional data are in [One-time codes](#one-time-codes). The app removes a grant from the array when its code is used, revoked, or replaced, and at the first sign-in after it expires (from 1.4.2, at the first load after `expiresAt`, even before anyone signs in).

### Reader limits

From 1.3.0 to 1.6.0 the app refused a backup file larger than 72 MiB before reading it. From 1.7.0 it refuses a file larger than this device's budget (see [Size limits](#size-limits)) before reading it, and reads larger files in 4 MiB slices: everything except the one long base64 string, `body.ciphertext` (or `payload.ciphertext`), must fit in 1 MiB of JSON, and that string is decoded straight into a buffer of the exact size with the same strict alphabet and padding rules. The app refuses as damaged a backup whose JSON nests deeper than 8 levels or has a key named `__proto__`, `constructor`, or `prototype` anywhere. It refuses a backup or a stored record, as damaged, when:

- `wraps[]` is empty or has more than 256 entries, or `grants[]` has more than 64;
- from 1.4.2, two wraps share a `userId` or an email (case-insensitive), two grants share an `id` or an email, a wrap's `aad` is not `moliya/wrap/v1`, or a grant's `expiresAt` is not a canonical ISO instant (the app also refuses to seal such an envelope);
- a salt is outside 16–64 bytes, an IV is not 12 bytes, a wrapped key is not 48 bytes, or `body.ciphertext` is shorter than 17 bytes or longer than 640 MiB plus the 16-byte tag (64 MiB up to 1.6.0);
- a KDF parameter set is outside the bounds in [Cryptography](#cryptography).

The limits leave room for every vault the app can create: no browser can open a decrypted database larger than 640 MiB (see [Size limits](#size-limits)).

### Backup version 1 (written by 1.0.0)

```json
{
  "format": "moliya-vault",
  "version": 1,
  "kdf": { "name": "PBKDF2", "hash": "SHA-256", "iterations": 200000 },
  "wraps": [{ "userId": "…", "email": "…", "salt": "…", "iv": "…", "wrappedDek": "…" }],
  "payload": { "iv": "…", "ciphertext": "…" }
}
```

Differences from version 2: one `kdf` for all wraps at the top level (if absent, it is PBKDF2-SHA-256 with 200,000 iterations); the body is called `payload`; there are no `appVersion`, `schemaVersion`, dates, or `cipher`. The schema inside is version 1 and the writer is 1.0.0.

## IndexedDB record

| Item | Value |
| --- | --- |
| Database | `moliya`, IndexedDB version 1 |
| Object store | `vault` (out-of-line keys) |
| Current vault | key `primary` |
| Earlier copies | keys `archive:<ISO 8601 time>:<reason>`, at most 3, oldest removed first (a 2.0 record 3 also uses `chunk:` and `archive-chunks:` keys; see [Body](#body)) |
| Sign-in attempt counters | key `guard.throttle.v1` (from 1.4.2): a copy of the `moliya.guard.v1` local storage counters (hashed emails, counts, and times; no passwords or codes). The app merges both and keeps the larger values, so clearing one of them does not reset the attempt limits |

The record under `primary` has the same fields as the backup of the same version, including the optional `grants`, except that binary fields are `ArrayBuffer`s, there is no `format` or `exportedAt`, and it has `id: "primary"`. Version 1 records also carry `updatedAt`. Version 2 records rename `payload` to `body` on purpose: 1.0.0 reads `record.payload.iv`, so if an old cached copy of the app meets a version 2 record it fails with an error screen instead of misreading or overwriting it.

Archive entries have the shape `{ key, reason, archivedAt, archivedBy, sourceVersion, sourceAppVersion, sourceUpdatedAt, raw }`, where `raw` is the record as it was stored before the change. From 1.4.2 `raw` never contains `grants`: a code that was later used, revoked, or expired, together with an old archive, would otherwise open the vault key offline. Archives written by earlier releases lose their `grants` the next time the app loads, and an archive download never includes them. `reason` is `upgrade` (written in the same IndexedDB transaction as the first save after a format upgrade), `import` (written in the same transaction as an imported backup replaces the vault; from 1.3.0 the archived copy is sealed after a `VAULT_REPLACED_BY_IMPORT` audit entry is written into it), or, for a 2.0 record 3, `rotation` (see [Keys](#keys)). The Backup page offers each archive as a download; a version 1 archive downloads as a byte-for-byte version 1 backup.

Writes are compare-and-swap: a save only succeeds if `updatedAt` in IndexedDB is still the value the session loaded. Otherwise the app stops saving and asks the person to lock and unlock. A Web Lock named `moliya-vault-session` allows only one unlocked session per browser profile.

## Record version 3: per-person keys (2.0)

**Status:** released in 2.0.0 and part of [the guarantee](#the-guarantee). Files written by the 2.0 beta and release candidates (never deployed) open too, and golden backups from both are tested; those of the alpha, whose sealed identities had no seed, do not. The reasons behind each choice are in [the 2.0 design](design/v2.0-key-redesign.md).

A 2.0 app writes record 3, backup 3 and schema 5 only for vaults with per-person keys: a vault set up in a build with per-person keys, or a 1.x vault an admin upgraded (the founder upgrade). Every person has their own key pairs, sealed under their own password; the vault key (DEK) is wrapped to each person's public key; the list of people is a hash-chained document signed by an admin; and the record is signed by whoever saved it. 1.x refuses record and backup 3 with `FORMAT_TOO_NEW` and leaves them untouched.

### Fields

The backup file and the IndexedDB `primary` record carry the same fields (the record has `id: "primary"`, no `format` or `exportedAt`, and `ArrayBuffer`s for the body's binary fields; everything else is the same JSON). There is no `wraps` field.

| Field | Meaning |
| --- | --- |
| `format`, `version` | `moliya-vault`, 3. In a file these are the first two fields. |
| `appVersion`, `schemaVersion`, `createdAt`, `updatedAt`, `exportedAt`, `cipher`, `audit` | As in backup version 2; `schemaVersion` is 5. |
| `grants` | Open invite and reset codes, as in version 2 but with Argon2id `kdf` (below) and an `expiresAt` on every entry. |
| `suite` | `J2-X25519-ED25519`: X25519 for agreement, Ed25519 for signatures, HKDF-SHA-256, AES-256-GCM. |
| `vaultId` | Random id of this vault (letters, digits, `-`, `_`; at most 64). |
| `epoch` | Number of the current DEK, from 1. Taking out someone who held the DEK makes a new one with the next number (see [Keys](#keys)). |
| `founder` | `{ memberId, sigPub, fingerprint }`: the founder's member id, Ed25519 public key (base64, 32 bytes), and `hex(SHA-256(sigPub))` cut to 32 characters. |
| `roster` | `{ version, hash }` of the latest signed list of people in the database. |
| `identities` | Each person's sealed key pairs, by member id. |
| `dekWraps` | The DEK wrapped to each person, by member id. |
| `sig` | `{ by, alg: "Ed25519", value }`: the signature of whoever saved the record. |
| `body` | The encrypted database in chunks, always the last field: `{ chunkSize, length, chunks, seal, ciphertext }` in a file; in IndexedDB `chunks` holds `{ iv, key }` and there is no `ciphertext`. |

An identity is `{ v: 2, suite, memberId, email, kdf, salt (16 bytes), iv (12), sealed, encPub, sigPub }`; a DEK wrap is `{ v: 2, suite, epoch, memberId, epk (32), salt (32), iv (12), ct (48) }`. Binary values are base64. Every person is identified by their member id, which is their `users.id`; `email` on an identity is only the sign-in lookup.

### Keys

| Step | Algorithm |
| --- | --- |
| Password to identity key | Argon2id (version 0x13) of the password as UTF-8, with the identity's `salt` and `kdf` = `{ name: "Argon2id", m, t, p, len: 32, v: 19 }` (`m` in KiB), giving 32 bytes; then HKDF-SHA-256 with an empty salt and info `moliya/v2/identity-wrap\|kek` gives the AES-256-GCM key. |
| Open an identity | AES-256-GCM of `sealed` with the identity's `iv` and additional data `moliya/v2/identity-wrap\|<vaultId>\|<memberId>\|J2-X25519-ED25519\|<encPub>\|<sigPub>`. The plaintext is three parts, each with a 2-byte big-endian length in front: the PKCS #8 X25519 private key, the PKCS #8 Ed25519 private key, and a random 32-byte seed. A failed decryption is the wrong-password answer; there is no separate check value. |
| Safe key and sign-in check | From the seed, HKDF-SHA-256 with an empty salt: info `moliya/v2/safe-kek` gives the AES-256-GCM key that wraps the person's safe key (`user_keys.wrapped_key`, with the 1.x additional data of that wrap), and info `moliya/v2/totp` the one that seals their sign-in check secret (`user_totp`, with the 1.x additional data). Such rows have `kdf` = `{"name":"identity"}` and an empty `kdf_salt`; `enc_version` stays 1, because everything encrypted under the safe key is unchanged. A new password seals the identity again with the same seed, so neither is re-wrapped. Rows with a PBKDF2 `kdf` (from before the founder upgrade) stay readable with the password, as in [Private safes](#private-safes), and move onto the identity the first time they open. |
| Unwrap the DEK | `shared = X25519(person's private key, epk)`; key = HKDF-SHA-256(ikm = shared, salt = the wrap's `salt`, info = `moliya/v2/dek-wrap\|J2-X25519-ED25519\|<epk>\|<encPub>`); AES-256-GCM of `ct` with `iv` and additional data `moliya/v2/dek-wrap-aad\|<vaultId>\|<epoch>\|<memberId>\|<hex SHA-256 of the raw encPub>\|J2-X25519-ED25519` gives the raw 32-byte DEK. The wrap's `epoch` must equal the record's. |
| Open an invite | Argon2id of the code (28 characters, no dashes) with the grant's `salt` and `kdf` gives 32 bytes. HKDF-SHA-256 (empty salt) with info `moliya/v2/invite\|kek` gives the key that unwraps `wrappedDek` (AES-256-GCM, additional data `moliya/v2/invite\|<vaultId>\|<grant id>\|<kind>\|<email>\|<expiresAt>\|J2-X25519-ED25519`); with info `moliya/v2/invite\|sig` it gives the 32-byte seed of an Ed25519 key, whose public half is the grant's `code_verifier` in the database and its `inviteSigPub` in the roster. |

Readers accept Argon2id only within `m` 19,456–262,144, `t` 2–10, `p` 1–4, `len` 32, `v` 19, and refuse anything else before allocating memory. The app writes `m` 65,536, `t` 3, `p` 1.

**A new epoch.** Suspending or removing someone who held the current DEK (active in a roster version of this epoch, holding a key binding, or holding a DEK wrap of it) makes a new DEK with the next `epoch`. Every open code is revoked at once, because each wraps the old DEK (audit `INVITE_REVOKED` or `RESET_REVOKED` with `reason: "ROTATION"`, then `EPOCH_ROTATED` with `{ from, to, codesRevoked }`). The next save wraps the new DEK to everyone who stays, from their keys in the signed roster or their key binding, signs a roster version with the new `epoch`, and encrypts every chunk again. In IndexedDB it also keeps the record it replaces as an archive with `reason` `rotation`, without the `identities` and `dekWraps` of anyone not in the new epoch, and deletes every older archive in the same transaction, since each still opens with the old DEK for those who left. That archive keeps the old epoch's chunks, so it costs one more copy of the vault's size until a later archive replaces it. A code minted while a new epoch begins is not issued, and someone whose public key cannot take a wrap gets none, which takes them out of the next roster version. A backup made from then on records its epoch in the `settings` row `last_backup_epoch`.

### Body

The SQLite image of `length` bytes is cut into `n = ceil(length / chunkSize)` chunks; chunk `i` is bytes `i·chunkSize` up to `min(length, (i+1)·chunkSize)`. `chunkSize` is a power of two from 4 KiB to 64 MiB (the app writes 1 MiB), and `n` is at most 4,096.

- Chunk `i` is AES-256-GCM under the DEK with the IV `chunks[i]` and additional data `moliya/v2/chunk|<vaultId>|<epoch>|<i>|<chunkSize>`; its ciphertext is its plaintext plus a 16-byte tag.
- `seal` is `{ iv, tag }`: AES-256-GCM under the DEK of an empty plaintext with `iv` and additional data `moliya/v2/body|<vaultId>|<epoch>|` followed by the JCS form of `{ chunkSize, length, chunks }` (the IVs in base64). Readers check the seal before any chunk, so a body is accepted only as one save wrote it.
- In a file, `ciphertext` is base64 of all chunk ciphertexts in order; its decoded length must be exactly `length + 16·n`.
- In IndexedDB each chunk ciphertext is its own value under `chunk:<key>`, where `key` is 32 hex characters picked when the chunk is written. A save writes only the chunks that changed. An archived version 3 record lists its chunk keys under `archive-chunks:<archivedAt>:<reason>`, and every write removes chunk values that neither `primary` nor an archive lists.

### Signatures

Signed bytes are the label as UTF-8, one zero byte, and the payload in the JCS form of RFC 8785 (sorted keys, no whitespace, integers only). Signatures are Ed25519, base64.

| Document | Label | Payload |
| --- | --- | --- |
| Record | `moliya/v2/header` | `version`, `appVersion`, `schemaVersion`, `createdAt`, `updatedAt`, `cipher`, `audit` (when present), `suite`, `vaultId`, `epoch`, `founder`, `roster`, and `body` without `ciphertext` (with `seal`; chunks as IVs). Not `sig`, `identities`, `dekWraps`, `grants`, `format` or `exportedAt`. `sig.by` names the signer, who must be active in the roster. |
| Roster version | `moliya/v2/roster` | `{ type: "roster", suite, vaultId, version, prev, epoch, issuedAt, issuedBy, members }`, plus `audit` from 2.0.0-rc.2 ([the anchor](#signed-audit-entries)). `prev` is null in version 1 and the hash of the version before otherwise; a version's hash is `hex(SHA-256(JCS(version with its sig)))`. |
| Key binding | `moliya/v2/binding` | `{ type: "binding", suite, vaultId, memberId, rosterVersion, inviteSigPub, encPub, sigPub, at }`, signed twice: `inviteSig` by the invite key, `memberSig` by the new `sigPub`. |
| Audit entry (from 2.0.0-rc.1) | `moliya/v2/audit` | `{ type: "audit", suite, vaultId, seq, prev, hash, rosterVersion, epoch, at, actor, action }`, plus `bridge: true` on the first signed entry of the vault; see [Signed audit entries](#signed-audit-entries). |

A roster member is `{ id, email, role, group, status }` with `status` `active` (plus `encPub`, `sigPub`, and in the version that admits them a `proof`: the `rosterVersion`, `at`, `inviteSig` and `memberSig` of their binding), `invited` (plus `inviteSigPub`, `inviteExpiresAt`) or `removed` (with the keys they had, if any). Roles are `Admin`, `Manager`, `Viewer`; `group` is a `groups.id` or null.

### Schema version 5

Migration 5 adds `roster_versions (version, hash, doc)` (append-only, enforced by triggers), `key_bindings (member_id, doc)` and `audit_sigs (seq, actor, roster_version, epoch, sig)` (empty in a vault saved only by a 2.0 build before 2.0.0-rc.1; see [Signed audit entries](#signed-audit-entries)). Every document is stored as its JCS text. `users.password_hash` and `users.salt` are empty for everyone. A person's private safes and sign-in check are keyed from their identity (see [Keys](#keys)); `settings` gains `last_backup_epoch`.

### Opening a version 3 record

A reader that wants the same guarantees as the app checks, in this order, before it trusts anything in the database:

1. The founder matches the one this device saw before (the app pins it in local storage on the first sign-in, after the person compares its fingerprint).
2. Every roster version links to the one before; version 1 lists the founder alone as an active Admin and is signed by them; every later version is signed by an Admin active in the version before (or by an invited Admin whose proof is in it); every key that becomes active comes with a valid proof; once a version carries `audit`, every later one does, with the same `from` and a `through` no lower; `roster` names the latest version and its hash; `founder` matches version 1.
3. Every stored key binding redeems an invite of the latest version with both signatures valid.
4. The record's signature verifies under the key of `sig.by`, active in the latest version or through a binding.
5. Everyone active has a `users` row with the same email, role and group, not suspended or former.
6. The person opening is active with the keys their identity holds, and `epoch` is the same in the record, the latest roster version and their DEK wrap.
7. The roster version is not older than the newest this device saw.
8. The audit log's signatures check out ([Signed audit entries](#signed-audit-entries)). This step warns and never refuses the vault.

The body is opened (seal, then chunks) before steps 2–6, because the roster lives inside it; the seal and the chunk tags authenticate it first.

**Per browser.** Local storage holds, per vault id, the pinned founder key (`moliya.v2.founder.<vaultId>`, base64 `sigPub`), the newest roster version seen (`moliya.v2.rosterSeen.<vaultId>`, decimal), the newest signed roster versions seen (`moliya.v2.rosterTail.<vaultId>`, a JSON array of up to 20 roster versions as their JCS text, oldest first), and how far the audit log's signatures were checked (`moliya.v2.auditSeen.<vaultId>`, see [Signed audit entries](#signed-audit-entries)). A copy is *behind* what this browser saw when its roster is older than `rosterSeen`, or when any kept version has another hash than the copy's version with the same number (a fork, however high the copy's own numbers go). Step 7 refuses a copy that is behind; an admin may open it anyway, which resets both marks to it.

The app restores a backup with per-person keys over the vault only after the checks above pass with the restoring admin's password. A backup that is behind goes in only when that admin chooses so. The kept versions after the newest one the backup shares with them must reach `rosterSeen` and verify as a continuation of the backup's own chain; they then name everyone whose access in the backup has ended since: anyone holding keys there who is no longer active with the same keys (removed, or given new keys), and any open invite there that is neither still open nor redeemed. In the restored copy the first are suspended again (making a new DEK) and the invites revoked; when the kept versions cannot tell, the admin is told those people may open the copy. The restored copy is then sealed again and becomes the version this browser expects. A 1.x backup over a vault with per-person keys also asks first, since every password it holds works again.

### Signed audit entries

From 2.0.0-rc.1 every audit entry in a vault with per-person keys is signed by the person who made it. The entry is the `audit_logs` row with its chain hash, exactly as in [Audit chain](#audit-chain); its signature is a row of `audit_sigs`:

| Column | Meaning |
| --- | --- |
| `seq` | The entry it signs. |
| `actor` | The signer's member id: the entry's `actor_id`, or for the one action written without an actor (`INVITE_EXPIRED`) whoever's session wrote it. |
| `roster_version`, `epoch` | The roster version of the save that signed the entry (the version that save signed, or else the latest one), and that version's epoch. |
| `sig` | Ed25519, base64, over `moliya/v2/audit`, a zero byte, and the JCS form of `{ type: "audit", suite, vaultId, seq, prev, hash, rosterVersion, epoch, at, actor, action }`, where `prev`, `hash`, `at` and `action` are the row's `prev_hash`, `hash`, `created_at` and `action`, and the rest the signature row's values. The bridge, the first entry of the signed part of the log, also has `bridge: true` in what is signed. |

The app writes entries inside its database transactions and signs them when it saves: each save signs every entry its session wrote since the save before, just before it encrypts the database, so no unsigned entry is ever stored. A signature row already at one of those seqs (left behind by entries cut off the log) is replaced. Entries before the bridge were written before entries were signed (by 1.x, before the founder upgrade, or by a 2.0 build before 2.0.0-rc.1) and are checked by their chain only; the bridge's signature covers their last hash. When someone redeems an invite or reset code, their `INVITE_ACCEPTED` or `RESET_COMPLETED` entry carries the key binding it made as `details.binding`, so their signatures stay attributable after an admin replaces or removes that invite before any admin save folds the binding into the roster.

**The anchor (from 2.0.0-rc.2).** A roster version may carry `audit: { from, through, hash }`: `from` is the bridge, and `through` and `hash` are the last entry of the log the save that signed the version stored, with its chain hash. Roster version 1 of a vault set up or upgraded from 2.0.0-rc.2 carries it, with `from` its first entry, or the first entry of the upgrade, whose `prev` is the hash of the last 1.x entry. In a vault from before, the first version an admin's save signs once the log has signed entries carries it, with `from` the first signed entry. From the first version that carries it, every later version must carry it with the same `from` and a `through` no lower, or the roster chain is broken ([Opening a version 3 record](#opening-a-version-3-record), step 2). Since only admins sign roster versions, a member who edits the database can neither move the start of the signed log (by deleting signatures) nor cut entries up to an admin's save without it showing. Without an anchor the bridge is the lowest `seq` in `audit_sigs`.

**Checking.** For every entry from the bridge on, in order:

1. The chain links, as for every entry.
2. It has a signature, and its `actor` is the entry's `actor_id`; an entry may lack an `actor_id` only for `INVITE_EXPIRED`.
3. `roster_version` is a stored version, never lower than an earlier entry's, and `epoch` is that version's epoch.
4. The signer's key: theirs in that roster version if they are active there; if they are invited there, the key of the binding that redeems that invite (stored in `key_bindings`, or carried by their redeeming entry) or of the later version that made them active through it.
5. The signature verifies under that key.
6. Their role in that version allows the action: an Admin may write every action, including ones a later release adds; anyone may write `INVITE_ACCEPTED`, `RESET_COMPLETED`, `INVITE_EXPIRED` and `SCHEMA_MIGRATED`; anyone may write `PASSWORD_CHANGED`, `CREDENTIALS_UPGRADED`, `SIGNIN_FAILURES_SEEN`, `TOTP_ENABLED`, `TOTP_DISABLED`, `TOTP_RECOVERY_USED` and `TOTP_CLEARED` about themselves (entity `user`, their own id); a Manager may write `TRANSACTION_CREATED`, `TRANSACTION_UPDATED` and `TRANSACTION_DELETED`; every other action needs an Admin. The person who signed a roster version is judged by their role in the version before it for the entries up to that version's `through` (for a version without `audit`, every entry naming it), because an admin who lowers their own role signs that save's entries with the version that does it.

Also a problem: a signature row whose entry is missing, and an anchored version whose `through` entry is missing or has another hash (the log was cut or rewritten up to an admin's save). Problems warn and refuse nothing: the vault opens, the Audit page marks each entry, and an admin can accept the log as it is (`AUDIT_MARK_RESET` with the warning as details), which stops the sign-in warning in that browser; the problems stay in the log. The open session's own entries are unsigned until its next save, which is not a problem.

**Per browser.** `moliya.v2.auditSeen.<vaultId>` is `{ seq, hash, signedFrom, rosterVersion }`: the last entry checked with nothing wrong, signed in this browser, or accepted by an admin, its chain hash, the first signed entry this browser saw, and the highest stored roster version named up to there. A sign-in checks only the entries after `seq` while the log still has that entry with that hash, since the chain then fixes everything up to it, and every entry otherwise. Without an anchor, every entry from `signedFrom` on must be signed. The 1.4.2 marks of [Audit chain](#audit-chain) still report a log that got shorter or changed against what this browser saw. Releases before 2.0.0-rc.2 also wrote `sigs`, a digest of the signatures up to `seq`, which is ignored.

## SQLite database

The body decrypts to a standard SQLite 3 database file. Open it with any SQLite 3 tool.

### Schema version detection

- `PRAGMA user_version` greater than 0: that is the schema version.
- `user_version = 0` and a `transactions` table exists: schema version 1 (1.0.0 never set `user_version`).
- `user_version = 0` and no tables: an empty database, which is built by running every migration from the start.

The connection runs with `PRAGMA foreign_keys = ON` and, from 1.2.0, `PRAGMA secure_delete = ON`, so deleted rows are overwritten with zeros in the database file instead of lingering in free pages.

From 1.3.0 every database the app opens, new or decrypted, is also hardened: `SQLITE_DBCONFIG_DEFENSIVE` on, `trusted_schema` off, `cell_size_check` on, strings and blobs limited to 16 MiB (8 MiB before 2.1.0), and `ATTACH` disabled (one attach slot is opened only while `VACUUM` runs; from 1.4.2 the scratch database that builds a SQLite export gets the same settings, with one slot for its source). Before migrating, the app compares `sqlite_master` with the exact set of tables, indexes, triggers, and views that its own migrations create for the stored schema version, and compares the SQL of every one of them, whitespace aside (only triggers and views before 1.4.2). An unknown, missing, or changed object stops the unlock with `SCHEMA_UNKNOWN`, shown as a damaged vault. The same check runs again after a migration, and `PRAGMA quick_check` runs on every open, even when no migration is needed. Other SQLite tools can still read the file normally.

### Size limits

From 1.3.0:

| Item | Limit |
| --- | --- |
| Decrypted database | From 1.7.1, nine tenths of the device budget below (1.7.0: all of it), and never less than 48 MiB. A new receipt that would push the data past it is refused (`VAULT_FULL`); pages freed by removed receipts count as room, and once they reach 4 MiB or a quarter of the file, saving compacts the database (`VACUUM`). The app warns from 75% of it (36 MiB when the budget is 48 MiB). Up to 1.6.0 the limit was 48 MiB on every device. |
| Receipt | From 2.1.0, 10 MB (10,485,760 bytes) decoded, of any file type: `data:<type>/<subtype>[;name=<percent-encoded file name>];base64,<data>`. The `receipt_policy` setting can lower the size and limit the file extensions for new receipts. Only PNG, JPEG, WebP and GIF whose first bytes match are shown in the page; anything else is only downloaded, as `application/octet-stream`. Up to 2.0.3: 1.5 MB (1,572,864 bytes), only those four image types, without a name. Receipts already stored are kept as they are. |
| Backup file | From 1.7.0, the device budget below, as a file: `ceil(vault / 3) × 4` bytes of base64 plus 512 KiB for the envelope. Every device accepts at least 72 MiB, the fixed limit of 1.3.0–1.6.0 |
| Email | 254 characters |
| Password | 12 to 256 characters for new passwords (see below) |
| Vault name, group name, setup display name | 80 characters |
| Record notes | 2,000 characters |
| Open invite codes | 20 per vault, and at most 64 code wraps in the envelope |
| People | 256 wraps. From 1.4.2 a person whose open reset code stopped their old password still holds a place, so adding people or inviting cannot use it up while the code is open (`MEMBER_LIMIT`) |

New passwords must also not be on a list of common passwords (the SecLists 10k list, entries of 6 or more characters, plus the NCSC 100k list, entries of 12 or more characters, compared in lower case), not be built mainly from the email or the vault name, and not be a repetition or keyboard run. Existing passwords that do not meet this keep working.

### Device budget

From 1.7.0 the largest vault a device can restore, back up, and grow by adding receipts is the smallest of these limits, each in whole MiB (`src/lib/capacity.ts`; the browser limit from 1.7.1):

| Limit | Formula |
| --- | --- |
| Storage | `(quota − usage) / 3 × 0.8`, from `navigator.storage.estimate()`. A restore writes the vault, may archive it, and rewrites it at the first save. Skipped when the browser does not answer |
| Memory | `(device memory × tab share − JavaScript heap in use) / 5 × 0.8`, and never less than the vault a 72 MiB file holds (about 53.6 MiB). Device memory is `navigator.deviceMemory` (Chromium), counted as at most 8 GiB although Chrome now reports 16 and 32, or, where the browser does not report it, 8 GiB on a computer and 3 GiB on a phone or tablet. The tab share is 0.25 on a computer and 0.2 on a phone or tablet. 5 is the most copies of the vault the app holds at once (see the developer guide) |
| Engine | `(2 GiB − 128 MiB) / 3` = 640 MiB: the bundled SQLite WebAssembly heap can grow to 2 GiB, SQLite needs room of its own, and an in-memory database briefly holds its old and new buffer while it grows. With device memory counted up to 8 GiB, the memory limit stays below it |
| Browser | Chrome, Edge and the other Chromium browsers only: 126 MiB. The vault is stored as one IndexedDB value, and Chromium refuses a value over 133,169,152 bytes (127 MiB); 1 MiB stays free for the rest of the record. Firefox and Safari store values of several hundred MiB. Chromium is recognised by `navigator.userAgentData`, or a `Chrome/` user agent that is not an iOS one |

New receipts stop at nine tenths of the budget, so a vault that keeps growing through ordinary records, or a budget measured a little lower another day, can still be saved and restored on the same device. The backup and record formats do not change. A restore accepts a backup file up to this budget and never less than 72 MiB, even when free storage alone allows less (from 1.7.1; 1.7.0 refused such files): the health check warns about low storage instead, and a restore that runs out of room fails in one IndexedDB transaction without changing the stored vault. A vault that grew on a device with a large budget can be too large to restore on a smaller one; that device names the limit. The recovery tool reads the whole file as one string, which Node.js caps at about 512 Mi characters, so it decrypts vaults up to about 380 MiB. The app asks for persistent storage before a restore and after each sign-in, because the browser may grant more quota and will not evict a persistent vault.

### Schema version 4 (1.3.0)

Everything in version 3, plus two tables and one settings key. Nothing existing changes.

```sql
CREATE TABLE access_grants (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('INVITE', 'RESET')),
  email TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER REFERENCES roles(id),
  group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
  code_verifier TEXT NOT NULL,
  stop_old_password INTEGER NOT NULL DEFAULT 0 CHECK (stop_old_password IN (0, 1)),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ended_at TEXT,
  ended_reason TEXT CHECK (ended_reason IN ('USED', 'REVOKED', 'EXPIRED', 'REPLACED')),
  ended_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  CHECK (expires_at > created_at),
  CHECK ((kind = 'INVITE' AND role_id IS NOT NULL) OR (kind = 'RESET' AND user_id IS NOT NULL)),
  CHECK ((ended_at IS NULL) = (ended_reason IS NULL))
);
CREATE UNIQUE INDEX idx_grants_open_email ON access_grants(email) WHERE ended_at IS NULL;
CREATE INDEX idx_grants_expiry ON access_grants(expires_at);

CREATE TABLE user_totp (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  enc_version INTEGER NOT NULL CHECK (enc_version = 1),
  kdf TEXT NOT NULL,
  kdf_salt TEXT NOT NULL,
  secret_iv TEXT NOT NULL,
  secret_ciphertext TEXT NOT NULL CHECK (length(secret_ciphertext) <= 1024),
  last_step INTEGER NOT NULL DEFAULT 0 CHECK (typeof(last_step) = 'integer' AND last_step >= 0),
  recovery_salt TEXT NOT NULL,
  recovery_hashes TEXT NOT NULL CHECK (length(recovery_hashes) <= 2048),
  created_at TEXT NOT NULL,
  rewrapped_at TEXT NOT NULL
);
```

`access_grants` holds one row per invite or reset code ever issued. An open code has `ended_at` null; the partial unique index allows one open code per email. `INVITE` rows carry the role and group the new person gets; `RESET` rows carry the person's `user_id`. `code_verifier` is 64 lower-case hex characters (see [One-time codes](#one-time-codes)); the code itself is never stored. `stop_old_password` is 1 when the Admin removed the person's own wrap at the time of issue. `ended_reason` is `USED`, `REVOKED`, `EXPIRED` (ended by the sweep at sign-in), or `REPLACED` (a newer code or a temporary password for the same person, or a temporary-password account for the same email, took its place). Rows are kept after they end, as history; removing a person deletes their `RESET` rows through the foreign key.

`user_totp` holds one row per person who turned on the sign-in check. The secret is encrypted with a key derived from that person's password only; see [Sign-in check](#sign-in-check-user_totp). `last_step` is the last accepted 30-second time step, and `recovery_hashes` is a JSON array of hex strings, one per unused recovery code.

New settings key: `clock_high_water`, the latest ISO 8601 UTC time at which this vault was saved (every seal stores `max(previous, now)`; from 1.4.2 each save raises it by at most two days). Creating or using a code is refused with `CLOCK_BEHIND` when the device clock is more than 5 minutes earlier than it, so turning the clock back does not revive an expired code. From 1.4.2 each browser also keeps the latest time it has seen in local storage (`moliya.clock.v1`, milliseconds since 1970 as decimal text), raised on every load, focus, save, and code attempt, again by at most two days at a time. Code expiry and the clock check use the larger of the two marks. An Admin can reset both to now from the People page with their password; this writes `CLOCK_FLOOR_RESET`.

### Schema version 3 (1.2.0)

Everything in version 2, plus two columns on `users` and four tables for [private safes](#private-safes). The `transactions`, `audit_logs`, and other ledger tables are unchanged.

Changes to `users`:

| Column | Definition | Meaning |
| --- | --- | --- |
| `password_hash` | unchanged type | The HKDF verifier, or an empty string until the person's next sign-in (see [Password verifier](#password-verifier-userspassword_hash)). |
| `must_change_password` | `INTEGER NOT NULL DEFAULT 0`, `CHECK IN (0, 1)` | 1 when the current password was chosen by an Admin (new account or reset). The app sends the person to Account until they choose their own. Private safes refuse to set up or open while it is 1. |
| `password_changed_at` | `TEXT`, nullable | ISO 8601 UTC time the password was last set by an Admin or changed by its owner. Null means not changed since the vault was created or upgraded to 1.2.0. |

New tables. Every IV and ciphertext column holds standard base64 text with padding (the SQLite wrapper turns blobs into `null`, so no blobs are used). All timestamps are ISO 8601 UTC text.

| Table | Columns |
| --- | --- |
| `user_keys` | One row per person who set up safes. `user_id` (primary key, references `users`, cascade delete), `enc_version` (`CHECK = 1`), `kdf` (JSON `{ name, hash, iterations }`, same bounds as wraps), `kdf_salt` (32 bytes), `wrap_iv` and `wrapped_key` (the personal key wrapped under the password), `recovery_salt`, `recovery_iv`, and `recovery_wrapped_key` (all three null, or all three set: `CHECK`), `meta_iv` and `meta_ciphertext` (encrypted `UserSafeMeta`, at most 65,536 characters), `created_at`, `rewrapped_at` (when `wrapped_key` was last written). |
| `safes` | `id` (UUID, primary key), `owner_user_id` (references `users`, cascade delete), `enc_version` (`CHECK = 1`), `key_version` (integer ≥ 1), `key_iv` and `wrapped_key` (the safe key wrapped under the personal key), `meta_iv` and `meta_ciphertext` (encrypted `SafeMeta`, at most 8,192 characters), `deleted_at` (null, or when it was moved to the trash). `UNIQUE (id, owner_user_id)`. Index on `owner_user_id`. |
| `secure_items` | `id` (UUID, primary key), `safe_id`, `owner_user_id`, `enc_version` (`CHECK = 1`), `key_version` (integer ≥ 1, equal to the safe's), `rev` (integer ≥ 1, default 1, incremented on every rewrite for optimistic concurrency), `iv`, `ciphertext` (encrypted item, at most 65,536 characters), `deleted_at`. `FOREIGN KEY (safe_id, owner_user_id) REFERENCES safes(id, owner_user_id) ON DELETE CASCADE`, so an item's owner always matches its safe's owner. Indexes on `safe_id` and `owner_user_id`. |
| `safe_events` | The owner's activity list. `seq` (integer primary key, insertion order), `id` (UUID, unique), `owner_user_id` (references `users`, cascade delete), `iv`, `ciphertext` (encrypted `SafeEvent`, at most 4,096 characters). Index on `(owner_user_id, seq)`. The app keeps the newest 500 per owner. |

Only what the app needs without keys is stored in plaintext: owner, safe id, versions, `rev`, `deleted_at`, and the `user_keys` timestamps. Safe names, descriptions, icons, colours, the archived and password-each-time flags, order, default safe, preferences, item kinds, titles, every field, favourites, and item timestamps are encrypted.

### Schema version 2 (1.1.0)

Tables unchanged from version 1: `roles`, `groups`, `users`, `categories`, `settings`.

| Table | Purpose and notable columns |
| --- | --- |
| `transactions` | `id` (UUID text), `type` (`INCOME` or `EXPENSE`), `amount_minor` (integer > 0, the amount in the currency's minor unit), `currency` (ISO 4217 code, references `currencies`), `category_id`, `user_id`, `group_id`, `transaction_date` (`YYYY-MM-DD`, no time zone), `notes`, `receipt_data` (data URL or null), `created_at` and `updated_at` (ISO 8601 UTC). |
| `currencies` | `code`, `minor_unit` (ISO 4217 exponent). A frozen local copy, so the meaning of `amount_minor` never depends on an outside table. Currently USD, UZS, EUR, RUB, all with exponent 2. |
| `audit_logs` | Append-only, hash-chained log: `seq` (1, 2, 3, …), `id`, `actor_id`, `action`, `entity_type`, `entity_id`, `details` (JSON text), `created_at` (ISO 8601 UTC), `prev_hash`, `hash`. Triggers reject `UPDATE` and `DELETE`. |
| `schema_migrations` | `version`, `name`, `applied_at`, `app_version` for each migration applied to this database. Version 1 is recorded with null time when the database came from 1.0.0. |
| `settings` | Key-value text: `vault_name`, `currency` (vault currency), `vault_created_at`, `last_backup_at`, and from 2.1.0 `receipt_policy` (JSON `{"maxMb": 1–10, "types": null or [file extensions]}`; missing or unreadable means 10 MB and every type). |

Money: the decimal amount is `amount_minor / 10^minor_unit` in `currency`. Amounts are never stored as floating point. Totals are computed as integer sums per currency. Records in different currencies are never added together; the dashboard totals only the vault currency and lists other currencies separately.

The schema uses `CHECK` constraints instead of SQLite `STRICT` tables so that older SQLite tools (before 3.37) can still read the file.

#### Audit chain

For each row, `hash = hex(SHA-256(UTF-8(JSON.stringify([seq, id, actor_id, action, entity_type, entity_id, details, created_at, prev_hash]))))`, where nulls are JSON `null` and the rest are strings except `seq`. The first row's `prev_hash` is 64 zeros, and each later row's `prev_hash` is the previous row's `hash`. If a row in the middle is changed, removed, or reordered and the rest is left alone, recomputing the chain fails at that row; the Audit page shows the result. The chain is not a signature: there is no secret in it, so anyone who can decrypt the database can cut rows off the end, or rewrite rows and recompute every hash after them, and the chain still verifies.

From 1.4.2 two marks make those two cases visible on a browser that saw the log before:

- The record and backup carry `audit: { seq, hash }`, the head of the chain at the time of sealing.
- Each browser keeps the furthest head it saw in `localStorage` under `moliya.auditMark.v1` (same shape). It only moves forward after a save and is replaced only when this browser creates a vault, imports a backup, or replaces the vault with one.

At sign-in the app checks the opened database against both heads: if the head's `seq` no longer exists, the log is `SHORTER`; if the row at that `seq` has a different `hash`, the log was `CHANGED`. Admins with the audit log see a warning, and can accept the log as it is now, which writes an `AUDIT_MARK_RESET` entry with the warning as details. Neither mark is secret or signed, so a person who holds the vault key and also edits the record and this browser's storage is not detected. In a vault with per-person keys every entry is also signed by its author (from 2.0.0-rc.1, see [Signed audit entries](#signed-audit-entries)).

Audit `details` for records: `TRANSACTION_CREATED` stores a snapshot of the record, `TRANSACTION_UPDATED` stores `{ before, after }`, and `TRANSACTION_DELETED` stores the full snapshot of what was deleted. Snapshots use `type`, `amountMinor`, `currency`, `date`, `categoryId`, `groupId`, and `notes`; receipts are not copied into the log.

### Schema version 1 (1.0.0)

Same tables as version 2 without `currencies` and `schema_migrations`, with these differences:

- `transactions.amount` is `REAL` (a binary floating-point number of major units, rounded to 2 decimals with `Math.round(x * 100) / 100` before saving), and `currency` defaults to `USD`.
- `audit_logs` has no `seq`, `prev_hash`, or `hash`, and `created_at` defaults to SQLite `CURRENT_TIMESTAMP` (`YYYY-MM-DD HH:MM:SS`, UTC).

### Migration 1 → 2

Runs inside one SQLite transaction. If any step fails, the database is left exactly as it was and the app shows an error without saving.

1. Create `currencies`.
2. Rebuild `transactions` with `amount_minor`. Each 1.0.0 amount is converted by taking its value to 15 significant digits (the precision a double reliably holds) and rounding half to even to the currency exponent. Every value 1.0.0 could have written with up to 13 digits before the decimal point converts exactly; for example `19.99` becomes `1999` and `2.68` becomes `268`. A record with an unknown currency or a non-positive amount stops the migration.
3. Rebuild `audit_logs` with the hash chain, filling `seq` in the original insertion order.
4. Create `schema_migrations`, then check foreign keys, set `user_version = 2`, and run `PRAGMA quick_check`.

### Migration 2 → 3

Migration 3 (`private-safes-and-verifier`, file `src/db/migrations/0003-private-safes.sql`) runs inside one SQLite transaction like every other step:

1. `ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1))`, so every existing person gets 0.
2. `ALTER TABLE users ADD COLUMN password_changed_at TEXT`, so every existing person gets null (their safes can never be stale on account of an earlier change).
3. `UPDATE users SET password_hash = ''`, removing the KEK-equal values from the database. Each person's next successful sign-in writes the HKDF verifier.
4. Create `user_keys`, `safes`, `secure_items`, and `safe_events` with their indexes, all empty.
5. Check foreign keys, set `user_version = 3`, record the step in `schema_migrations`, and run `PRAGMA quick_check`.

The record and backup envelopes are not touched. The first save after the upgrade keeps the untouched earlier record (1.0.0 or 1.1.0) as an `upgrade` archive, which still contains the old `password_hash` values.

### Migration 3 → 4

Migration 4 (`access-grants-and-sign-in-check`, file `src/db/migrations/0004-access-grants.sql`) creates `access_grants` with its two indexes and `user_totp`, all empty, then checks foreign keys, sets `user_version = 4`, records the step in `schema_migrations`, and runs `PRAGMA quick_check`. No existing row changes. The first save afterwards adds `clock_high_water` and keeps the untouched schema 3 record as an `upgrade` archive. Envelopes gain `grants[]` only when an Admin issues a code.

## Private safes

Private safes add a second layer of encryption inside the database. The DEK layer protects the whole file from outsiders; the safe layer protects one person's safes from everyone else who can decrypt the file, Admins included. The keys can only be derived with the owner's password or recovery code; nothing stored in the database is enough on its own. This section is enough to decrypt a safe with the owner's secrets and any Web Crypto implementation; the app has no command-line tool for it yet.

### Key hierarchy

```text
password ──PBKDF2(user_keys.kdf, salt = kdf_salt, 32 bytes)──► 256 bits
         ──HKDF-SHA-256(salt = empty, info = "moliya/personal-kek/v1")──► personal KEK
recovery code (15 bytes) ──HKDF-SHA-256(salt = recovery_salt, 16 bytes, info = "moliya/recovery-kek/v1")──► recovery KEK

personal KEK  ─┐
recovery KEK  ─┴─ AES-GCM unwrap ─► personal key (random AES-256, one per person)
                                      ├─ decrypts user_keys.meta_ciphertext   (UserSafeMeta)
                                      ├─ decrypts safe_events.ciphertext      (SafeEvent)
                                      └─ AES-GCM unwrap ─► safe key, version k (random AES-256, one per safe)
                                                            ├─ decrypts safes.meta_ciphertext   (SafeMeta)
                                                            └─ decrypts secure_items.ciphertext (item)
```

- The password is UTF-8 without normalisation, exactly as for the vault KEK. The PBKDF2 run is separate from the vault's: it uses its own salt (`user_keys.kdf_salt`) and parameters (`user_keys.kdf`, PBKDF2-SHA-256 with 600,000 iterations when written by 1.2.0, accepted within the same bounds as wraps). So the vault KEK, the stored verifier, and old `password_hash` values do not help to open safes.
- HKDF output is used directly as a 256-bit AES-GCM key. An empty HKDF salt is HKDF's default of 32 zero bytes.
- The recovery code is 15 random bytes (120 bits), used as HKDF input keying material.

### Encryption and AAD

Every encryption and every key wrap is AES-256-GCM with a fresh random 12-byte IV and a 16-byte tag, and with additional authenticated data (AAD). Wrapping is Web Crypto `wrapKey('raw', …)`: the plaintext is the 32-byte raw key and the stored ciphertext is 48 bytes.

The AAD is the UTF-8 encoding of a compact JSON array, `JSON.stringify([label, 1, ...parts])`, where `1` is `enc_version`. Strings are JSON strings and the key version is a JSON number. For example, item AAD looks like `["moliya.item",1,"<userId>","<safeId>","<itemId>",2]`.

| What | Key | Stored in | AAD |
| --- | --- | --- | --- |
| Personal key, password wrap | personal KEK | `user_keys.wrap_iv`, `wrapped_key` | `["moliya.pk",1,userId]` |
| Personal key, recovery wrap | recovery KEK | `user_keys.recovery_iv`, `recovery_wrapped_key` | `["moliya.pk-recovery",1,userId]` |
| User meta | personal key | `user_keys.meta_iv`, `meta_ciphertext` | `["moliya.user-meta",1,userId]` |
| Activity event | personal key | `safe_events.iv`, `ciphertext` | `["moliya.event",1,userId,eventId]` (`eventId` is `safe_events.id`) |
| Safe key | personal key | `safes.key_iv`, `wrapped_key` | `["moliya.safe-key",1,userId,safeId,keyVersion]` |
| Safe meta | safe key | `safes.meta_iv`, `meta_ciphertext` | `["moliya.safe-meta",1,userId,safeId,keyVersion]` |
| Item | safe key | `secure_items.iv`, `ciphertext` | `["moliya.item",1,userId,safeId,itemId,keyVersion]` |

`userId` is the owner's `users.id`. Because the AAD names the owner, the safe, the item, and the key version, a row copied to another person, safe, or item id fails to decrypt instead of being accepted.

JSON payloads (user meta, events, safe meta, items) are padded before encryption: `uint32 big-endian length ‖ UTF-8 JSON ‖ zero bytes`. Since 1.4.2, items are padded to a size class: 1 KiB, then the next power of two (2, 4, 8, 16 or 32 KiB). Everything else (user meta, events, safe meta, the TOTP secret) is padded to the next multiple of 256 bytes, because those columns have SQL length limits sized for it. The padded plaintext may not exceed 32 KiB (32,768 bytes, including the 4-byte length). Readers accept any multiple of 256 bytes, so items written before 1.4.2 (256-byte padding) still open and are moved to a size class the next time they are saved. Readers check that the length fits and every padding byte is zero. The size classes hide whether an item is a card, a subscription, a login or a short note: every item whose JSON is under about 1 KiB produces a ciphertext of the same size, and longer items reveal only their size class, not their kind. Before 1.4.2 the 256-byte padding still let a long card or subscription be told apart from a short note.

### Recovery code

The 15 bytes are read as one 120-bit big-endian integer and written as 24 Crockford base32 digits (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`), most significant first, followed by one check symbol: the integer modulo 37, taken from `0123456789ABCDEFGHJKMNPQRSTVWXYZ*~$=U`. The 25 characters are shown in groups of five joined by `-`, for example `XXXXX-XXXXX-XXXXX-XXXXX-XXXXX`. Input is upper-cased, spaces and dashes are removed, `O` becomes `0`, and `I` and `L` become `1`; a wrong length, an unknown character, or a wrong check symbol is rejected before any key is derived. The code itself is never stored. Creating a new code replaces the three `recovery_*` columns, so the old code stops working.

### Stale wraps and rewrapping

The safes are **stale** when `users.password_changed_at` is not null and `user_keys.rewrapped_at < users.password_changed_at` (comparison of the ISO 8601 strings). This happens after an Admin resets the password: the password wrap is still under the password the owner chose before the reset.

- The personal key is only ever unwrapped with a secret the owner chose: their own password, their previous own password, or the recovery code. The app never tries a password while `must_change_password = 1`.
- A stale wrap is opened with the previous password or the recovery code, and the current password must also be correct. The personal key is then wrapped again under the current password with a new `kdf_salt`, and `rewrapped_at` is set to now.
- When the owner changes their own password, was not in the must-change state, and the current password opens the wrap, the wrap is replaced in the same transaction and `rewrapped_at` equals the new `password_changed_at`, so it is not stale.
- When the wrap uses weaker KDF parameters than the current setting, it is rewrapped with the current ones on the next unlock.
- If the owner has neither the previous password nor the recovery code, the safes cannot be decrypted by anyone. "Reset private safes" deletes all their `safe_events`, `secure_items`, `safes`, and `user_keys` rows and creates a new personal key and one empty safe.

### Changing a safe key, moving, and copying

Changing a safe's encryption key creates a new random safe key at `key_version + 1`, decrypts the safe meta and every item in the safe (trashed ones included), encrypts them again under the new key with the new version in the AAD, and writes all rows in one transaction. Moving an item decrypts it with the source safe key and encrypts it under the target safe key and AAD, keeping the item id. Copying does the same with a new item id and new timestamps.

### Payloads

Every payload is a JSON object with `v: 1`. Readers must ignore unknown fields.

`UserSafeMeta` (in `user_keys`):

```json
{
  "v": 1,
  "order": ["<safeId>", "<safeId>"],
  "defaultSafeId": "<safeId>",
  "autoLockMinutes": 5,
  "clipboardSeconds": 30,
  "revealSeconds": 15
}
```

`autoLockMinutes` is 1, 5, 15, or 30; `clipboardSeconds` is 10, 30, or 60; `revealSeconds` is 15, 30, or 60. Unknown values fall back to the defaults shown. Since 1.3.1 `autoLockMinutes` is ignored (safes lock with the vault) but still validated and written back unchanged, so older versions keep reading it.

`SafeMeta` (in `safes`):

```json
{
  "v": 1,
  "name": "Personal",
  "description": "",
  "icon": "vault",
  "color": "pine",
  "archived": false,
  "requirePassword": false,
  "createdAt": "2026-09-29T09:00:00.000Z",
  "updatedAt": "2026-09-29T09:00:00.000Z"
}
```

`icon` is one of `vault`, `credit-card`, `wallet`, `briefcase`, `home`, `plane`, `heart`, `shield`. `color` is one of `pine`, `brass`, `clay`, `slate`.

Items (in `secure_items`) share `v`, `title`, `favorite`, `createdAt`, and `updatedAt`, and have a `kind`:

```json
{ "v": 1, "kind": "CARD", "title": "Family Visa", "favorite": true,
  "cardholder": "Aziza Karimova", "number": "4111111111111111", "brand": "VISA",
  "expMonth": 8, "expYear": 2029, "cvv": null, "bank": "Kapitalbank", "notes": "",
  "createdAt": "…", "updatedAt": "…" }

{ "v": 1, "kind": "SUBSCRIPTION", "title": "Netflix", "favorite": false,
  "url": "https://www.netflix.com/", "amountMinor": 999, "currency": "USD",
  "cycle": "MONTHLY", "customDays": null, "anchorDate": "2026-01-31", "status": "ACTIVE",
  "trialEndsOn": null, "remindDaysBefore": 3, "cardItemId": "<itemId or null>",
  "account": "", "notes": "", "createdAt": "…", "updatedAt": "…" }

{ "v": 1, "kind": "NOTE", "title": "Deposit box", "favorite": false,
  "body": "Box 42", "createdAt": "…", "updatedAt": "…" }
```

- Cards: `number` is digits only (12 to 19). `brand` is `VISA`, `MASTERCARD`, `AMEX`, `UNIONPAY`, `UZCARD`, `HUMO`, `MIR`, or `OTHER`. `expMonth` is 1 to 12 and `expYear` is 2000 to 2099; a card is valid through the last day of that month. `cvv` is null or 3 to 4 digits. There is no PIN field.
- Subscriptions: `amountMinor` is an integer in the currency's minor unit, as in `transactions`. `cycle` is `WEEKLY`, `MONTHLY`, `QUARTERLY`, `YEARLY`, or `CUSTOM`; `customDays` is 1 to 3,650 for `CUSTOM` and null otherwise. `anchorDate` and `trialEndsOn` are `YYYY-MM-DD`. `status` is `ACTIVE`, `PAUSED`, or `CANCELLED`. `remindDaysBefore` is 0 to 30. `cardItemId` is a bare item id of a card and may point to a deleted card or one in another safe.
- Notes: `body` is plain text, at most 10,000 characters.

`SafeEvent` (in `safe_events`):

```json
{ "v": 1, "type": "ITEM_MOVED", "at": "2026-09-29T09:00:00.000Z", "safeId": "<id or null>", "itemId": "<id or null>", "count": 2 }
```

`type` is one of `SAFES_INITIALIZED`, `SAFES_UNLOCKED`, `SAFE_CREATED`, `SAFE_UPDATED`, `SAFE_TRASHED`, `SAFE_RESTORED`, `SAFE_PURGED`, `SAFE_KEY_ROTATED`, `ITEM_CREATED`, `ITEM_UPDATED`, `ITEM_MOVED`, `ITEM_COPIED`, `ITEM_TRASHED`, `ITEM_RESTORED`, `ITEM_PURGED`, `RECOVERY_CREATED`, or `PASSWORD_REWRAPPED`. `count` is present only for actions on several items. Events contain ids, never names or field values. Safe activity is never written to the shared `audit_logs`.

### Trash and deletion

Moving a safe or an item to the trash sets `deleted_at`. Rows whose `deleted_at` is more than 30 days old are deleted when their owner next opens their safes; a trashed safe is deleted together with all its items. Permanent deletes, "Reset private safes", and removing a person delete the rows at once. With `secure_delete` on, the bytes are zeroed in the database, but copies remain in older backups and in the earlier copies the browser keeps (up to three). Crypto-shredding is complete only when those are gone too.

### Limits

50 safes and 5,000 items per person, and 1,000 items per safe, trashed ones included. Safe names up to 60 characters, descriptions 500, item titles 100, cardholder and bank 80, URLs 2,048, account and notes 2,000, note bodies 10,000. Each padded plaintext is at most 32 KiB.

### What the safe layer does not protect

- **A compromised device or browser**, or modified JavaScript served to it. Someone who controls the code the owner runs can capture the password.
- **An Admin who resets a password and also tampers with the database.** They can plant a personal key wrapped under the temporary password and trick the owner into storing new secrets under it. Secrets stored before the reset stay protected, because the app never unwraps with an Admin-set password. Owners must never enter the temporary password as their "previous password".
- **Metadata.** Anyone who can decrypt the database sees how many safes and items each person has, the size of each ciphertext in 256-byte steps, `deleted_at`, `key_version`, `rev`, the `user_keys` timestamps, and when rows change.
- **Rollback and deletion.** An Admin can delete rows or restore an older backup. Each row that is present is authenticated, but missing or older rows are not detected.

## One-time codes

Invite and reset codes (1.3.0) are the only secrets besides passwords that unwrap the DEK. They are random, not chosen by people, so they are long enough to resist offline guessing even though PBKDF2 is the only slow step.

### Code format

17 random bytes with the top bit of the first byte cleared give a 135-bit big-endian integer. It is written as 27 Crockford base32 digits (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`), most significant first, followed by one check symbol: the integer modulo 37, taken from `0123456789ABCDEFGHJKMNPQRSTVWXYZ*~$=U`. The 28 characters are shown in seven groups of four joined by `-`. Input longer than 128 characters is rejected; otherwise it is upper-cased, spaces and dashes are removed, `O` becomes `0`, and `I` and `L` become `1`. A wrong length, an unknown character, or a wrong check symbol is rejected before any key is derived. The canonical form (28 characters, no dashes) is what the key derivation uses.

### Keys

```text
code (canonical, UTF-8) ──PBKDF2(grant.kdf, salt = grant.salt)──► 256 bits
   ├─HKDF-SHA-256(salt = empty, info = "moliya/grant-kek/v1")──► grant KEK (AES-256-GCM)
   └─HKDF-SHA-256(salt = empty, info = "moliya/grant-verifier/v1")──► 256 bits ──hex──► access_grants.code_verifier
```

The grant KEK wraps the raw 32-byte DEK with AES-256-GCM, a fresh 12-byte IV (`grant.iv`), and additional data `UTF-8("moliya/grant/v1|" + id + "|" + kind + "|" + email)`, so a grant whose id, kind, or email was altered fails to unwrap. Grants issued from 1.4.2 carry `expiresAt` and use `UTF-8("moliya/grant/v2|" + id + "|" + kind + "|" + email + "|" + expiresAt)` instead, so the expiry cannot be changed or removed either; grants without `expiresAt` keep the v1 data and still open. An empty HKDF salt is HKDF's default of 32 zero bytes.

### Using a code

1. Find the `grants[]` entry with the chosen kind and the normalised email. If there is none, the app still runs one PBKDF2 derivation, so an unknown address takes as long as a wrong code.
2. Derive the grant KEK and verifier, unwrap the DEK, and decrypt the body.
3. In the database, the `access_grants` row with the same `id` must be open, have the same kind and email, the same expiry as the grant's `expiresAt` when it has one, and a `code_verifier` equal to the derived one (compared in constant time). The device clock must not be more than 5 minutes behind the clock marks (see [Schema version 4](#schema-version-4-130)), and `expires_at` must be later than the latest of now and the marks. From 1.4.2 a grant whose `expiresAt` has passed is refused before any key derivation.
4. For `INVITE`, a new `users` row is created with the row's role and group, the chosen password, and `must_change_password = 0`. For `RESET`, the person's `password_hash`, `salt`, and `password_changed_at` are replaced, `must_change_password` is set to 0, and their `user_totp` row is deleted. The row is ended as `USED`, and `INVITE_ACCEPTED` or `RESET_COMPLETED` is written, all in one transaction.
5. A normal password wrap replaces the grant in the envelope, and the vault is saved at once.

Expiry, one-time use, and revocation are enforced by the app, not by cryptography. The grant wrap stays inside any backup or earlier copy made while the code was open. Anyone with such a copy and the code can unwrap the DEK with other tools, whatever `expires_at` says. The 135-bit code is the real protection.

## Sign-in check (`user_totp`)

The optional sign-in check (1.3.0) asks for a time-based one-time password after the person's password has already opened the vault. It is an extra step in the app's sign-in flow, not an extra layer of encryption: the DEK and the database never depend on it, and anyone with a copy of the vault and the password can decrypt it without the check.

- **Codes**: RFC 6238 TOTP with HMAC-SHA-1, 6 digits, 30-second steps counted from the Unix epoch, accepting the current step and one step either side. A step is accepted only if it is greater than `last_step`, which is then updated, so a code cannot be used twice.
- **Secret**: 20 random bytes, given to the authenticator app as RFC 4648 base32 without padding inside `otpauth://totp/<label>?secret=…&issuer=Jaybi&algorithm=SHA1&digits=6&period=30`, where the label is `Jaybi:<email>`, URL-encoded. Up to 1.2.0 the issuer and label prefix were `Moliya`. The issuer is only a label in the authenticator app; it is not stored in the vault and does not affect the codes, so entries made with either name keep working. The QR code is drawn in the browser; nothing is sent anywhere.
- **Encryption of the secret**: `kdf` (JSON, same bounds as wraps) and `kdf_salt` (32 bytes, base64) feed a separate PBKDF2 run over the person's password; HKDF-SHA-256 with `info = "moliya/totp-kek/v1"` and an empty salt turns the output into an AES-256-GCM key. `secret_iv` and `secret_ciphertext` hold `{"secret":"<base32>"}`, padded and encrypted exactly like safe payloads (see [Encryption and AAD](#encryption-and-aad)), with AAD `["moliya.totp",1,userId]`. Nobody else's password, and no Admin, can read it.
- **Recovery codes**: 10 codes of 10 random bytes (80 bits) each, written as 16 Crockford base32 characters and shown as `XXXX-XXXX-XXXX-XXXX`, without a check symbol. Input is normalised like a one-time code. Each is stored as `hex(HMAC-SHA-256(key = recovery_salt, UTF-8("moliya/totp-recovery/v1|" + code)))`, where `recovery_salt` is 32 random bytes. Using a code removes its hash from `recovery_hashes` and writes `TOTP_RECOVERY_USED` with the number left.
- **Lifecycle**: changing one's own password re-encrypts the secret under the new password with a new salt in the same transaction and sets `rewrapped_at`. The row is deleted when its owner turns the check off (with their password), when an Admin turns it off for them (`TOTP_CLEARED`), and when an Admin sets a temporary password or the person uses a reset code.

## People (`user_profile`)

1.6.0 keeps the schema at version 4. Per-person details are one `settings` row each, key `user_profile:<userId>`, value a JSON object of at most 1,024 characters with these optional members (absent means not set):

| Member | Meaning |
| --- | --- |
| `displayName` | Name shown next to the email, trimmed, at most the name length limit. |
| `updatedAt` | ISO 8601 UTC time an Admin last changed the person. |
| `lastSignInAt` | ISO 8601 UTC time of the last completed sign-in, recorded at most every 10 minutes. |
| `status` | `SUSPENDED` or `FORMER`; absent means active. |
| `statusAt` | ISO 8601 UTC time the status last changed. |

Readers ignore unknown members and treat a malformed value as empty. The row is removed when nothing is left in it and when the person is removed. It is not included in SQLite exports (see [SQLite export](#sqlite-export)).

- **Suspended**: the person's wrap leaves the envelope and their open codes end as `REVOKED`; unlocking and redeeming codes refuse them. Their data stays. The DEK does not change, so a copy of the vault saved before the suspension still opens with their old password. Reactivating issues a reset code that stops the old password (`stop_old_password = 1`) and clears the status.
- **Former**: what is left when a person with records is removed and their records are kept. The `users` row stays so transactions and audit entries still name them; the wrap, codes, sign-in check, and private safes are gone, and they cannot be edited, reactivated, or chosen as a target.

Audit actions added in 1.6.0 (entity `user`, entity ID the person's ID):

| Action | Details |
| --- | --- |
| `USER_SUSPENDED` | `email`, `hadPassword` (whether a wrap was removed), `codesRevoked` (count). Each revoked code also writes `INVITE_REVOKED` or `RESET_REVOKED` with `reason: "SUSPENDED"`. |
| `USER_REACTIVATED` | `email`, `expiresAt` of the reset code issued with it. |
| `USER_MUST_CHANGE_PASSWORD` | `email`. Sets `users.must_change_password = 1`. |
| `TRANSACTIONS_REASSIGNED` | `email` of the removed person, `to` and `toEmail` of the new owner, `count`. Written just before `USER_DELETED`. |

`USER_DELETED` details now also carry `records` (`KEPT` or `REASSIGNED`) and `count` when the person had records, plus `to` when they were moved; with `KEPT`, revoked codes write `reason: "DELETED"`. `USER_UPDATED` details carry `role` and `groupId`, plus `email` and `previousEmail` when the email changed, `displayName` when the name changed, and `bulk: true` when the change was part of a bulk change.

## Compatibility rules

1. **Readers are forever.** Code that reads a released record, backup, or schema version is never removed. A new version adds a branch; it does not replace one.
2. **Migrations are forward-only and ordered.** Each has a number, runs in its own transaction, and is recorded in `schema_migrations`. A released migration is never edited.
3. **Refuse newer data.** If a record, backup, or schema is newer than the running build supports, the app refuses to open or overwrite it and says so (`FORMAT_TOO_NEW`). The data is left untouched.
4. **Keep the previous state.** The first save after an upgrade, and every import, keeps the replaced record as an archive in the same IndexedDB transaction.
5. **Optional fields are omitted when empty.** `grants` is written only when it has entries, so a vault with no open codes produces the same envelope layout as 1.2.0 apart from `schemaVersion`.
6. **Fixtures are immutable.** Every released format has a golden backup produced by that release. Fixtures are never edited or deleted.
7. **Old passwords keep working.** KDF parameters are stored per wrap and accepted within the bounds above. Strengthening happens by re-wrapping on sign-in, never by rejecting old parameters. The same holds for the password rules: a password that no longer meets them still opens the vault.
8. **Open formats only.** The payload is a plain SQLite file (a Library of Congress preferred format for datasets), wrapped in documented Web Crypto primitives, inside JSON.
9. **Safe rows carry their own version.** Every private safe row has `enc_version` (1 today: AES-256-GCM, 12-byte random IV, the AAD layout above, the padding above; the 1.4.2 item size classes need no new version because readers already accept them). A new scheme gets a new number and a new reader branch; rows are upgraded when they are rewritten, never in bulk by a migration, because only the owner holds the keys.

## Golden fixtures

`tests/fixtures/backups/` holds real backups written by each release, with their passwords and expected contents. `MANIFEST.json` lists them; `SHA256SUMS` in each folder pins their bytes. `tests/unit/fixtures.test.ts` imports each one with the current code, runs all migrations, signs in as every person, and compares every record and the dashboard totals. For fixtures with private safes, it also opens each person's safes (through the previous password and the recovery code for a stale owner), compares every safe and item and the subscription totals, and checks that nobody else can unwrap them. For fixtures with one-time codes and the sign-in check, it checks that opening ends expired codes, that used, revoked, and expired codes are refused, and that the stored authenticator secret and recovery codes still pass the check. It fails if a fixture file changes or disappears, or if any record, backup, or schema version from 1 to the current one has no fixture. `tests/e2e/upgrade.spec.ts` loads the exact IndexedDB record 1.0.0 stored into a real browser and signs in with the new build.

| Fixture | Written by | Covers |
| --- | --- | --- |
| `v1/household-usd` | 1.0.0 | Record/backup/schema 1, three roles, two groups, custom category, USD/UZS/EUR, float edge cases (`0.1`, `1.005`, `2.675`, `999999.99`), receipt, edited and deleted records |
| `v1/business-uzs` | 1.0.0 | Single admin with a non-ASCII password, vault currency switched from USD to UZS |
| `v2/ledger-v2` | 1.1.0 | Record/backup/schema 2, 600,000-iteration wraps, comma decimals, grouped digits, the largest accepted amount, hash-chained audit log |
| `v3/safes-household` | 1.2.0 | Record/backup 2 with schema 3, HKDF verifiers, `PASSWORD_CHANGED` and `USER_PASSWORD_RESET` audit entries. Private safes for three people: cards (Visa with CVV, Humo without, Mastercard), subscriptions in USD, UZS, and EUR (monthly, yearly, cancelled, every 30 days with a trial), notes with non-ASCII text, an archived safe, a trashed item, a password-each-time safe, recovery codes, and a Viewer whose safes are stale after an admin reset |
| `v4/access-household` | 1.3.0 | Record/backup 2 with schema 4 and a `grants[]` entry. A UZS vault with a receipt; a Manager who joined with an invite code (non-ASCII password) and turned on the sign-in check with recovery codes; a Viewer created with a temporary password whose first reset code was revoked and whose second (stopping the old password) was used; one invite still open in the file but expired, so opening the fixture ends it with `INVITE_EXPIRED`. The expected file lists every code, the TOTP secret, and the recovery codes, so the tests check that used, revoked, and expired codes are refused and that the sign-in check still works |
| `v5/roster-household` | 2.0.0-beta.1 | Record/backup 3 with schema 5 (per-person keys). A USD vault with a receipt; a founder, a Manager who joined by invite (non-ASCII password) and turned on the sign-in check, and a Viewer who joined after a new household key; a Viewer suspended, which made epoch 2 and revoked an open invite; one invite still open but expired; a private safe; roster version 5; Argon2id at the default parameters; a body in 25 chunks of 16 KiB. The expected file lists the roster, the founder fingerprint and the removed member, so the tests check that the removed member is refused. Its 17 audit entries are from before signatures, so a save by a later release starts signing at the first entry it adds |
| `v5/signed-household` | 2.0.0-rc.1 | Record/backup 3 with schema 5 and [signed audit entries](#signed-audit-entries). A 1.x vault with a custom category and an open 1.x invite, upgraded to per-person keys: four 1.x entries, the bridge at the upgrade's revocation of that invite, and 23 signed entries. A Manager (non-ASCII password, sign-in check) and two Viewers who signed entries before an admin folded their invites in; one of them given a new code at once, so the binding they first signed with survives only in their `INVITE_ACCEPTED` entry; a Manager made Admin who suspended a Viewer (epoch 2, an open invite revoked) and stepped down to Manager in the same save; one invite still open but expired; a private safe; roster version 7; a body in 27 chunks of 16 KiB. The expected file pins the first signed entry, how many are signed, and the head of the log |
| `v5/anchored-household` | 2.0.0-rc.2 | The household of `v5/signed-household` produced by 2.0.0-rc.2, so every roster version carries the [audit anchor](#signed-audit-entries): the signed log starts at the upgrade's first entry, and each version records where the save that signed it left the log |
| `v5/founded-household` | 2.0.0 | Record/backup 3 with schema 5, set up with per-person keys by 2.0.0 itself, so the [signed audit log](#signed-audit-entries) starts at its first entry and every roster version anchors it. A custom category; a Manager (non-ASCII password, sign-in check) and two Viewers who joined by invite, one given a new code before any admin save folded in their first redeem and the other suspended (epoch 2, an open invite revoked); a third Viewer who joined after the new household key; one invite still open but expired; a private safe with a recovery code; roster version 5; a body in 27 chunks of 16 KiB. All 22 entries are signed |

## Exports

Exports are one-way copies for other apps. They cannot be imported; the `.moliya` backup stays the only format that restores a vault. All export formats share **export format version 1** (`EXPORT_FORMAT_VERSION` in `src/db/versions.ts`, first written by 1.3.0). Vault, backup, and schema versions are not affected by exports.

Only Admins can export (`EXPORT_VAULT`). Each export writes one `DATA_EXPORTED` audit entry **before** the files are generated, with details `{ formats, protection, scope: { from, to, groupId }, includesAudit, includesReceipts, counts }`. It never contains record content or the export password. Rows written by 1.1.0's unencrypted export keep their `PLAINTEXT_EXPORTED` action. Exports do not reset the backup reminder.

### Scope

- **Period**: all data, or an inclusive `from`–`to` range on `transaction_date`. The audit log is filtered on the UTC date of `created_at`.
- **Group**: all groups or one group. With one group, people outside it appear only if they recorded a transaction in it, and their `group_id` is blank.
- **Audit log**: optional; requires `READ_AUDIT` and all groups, because audit details snapshot records of every group. `auditFirstSeq`/`auditLastSeq` in the metadata let a reader verify the hash chain starting from the first exported row's `prevHash`.
- **Receipts**: off by default. From 2.1.0 a receipt can be a data URL of any type, not only `data:image/…`. When off, `receipt` is `null` and SQLite `receipt_data` is `NULL`; `hasReceipt` still says whether one exists.
- **Never exported**: private safes (tables, metadata, and encrypted contents), password hashes and salts, key wraps, sign-in check secrets, access codes, and any table not on the allowlist below.

### Files

A single file downloads as-is; several files (or any encrypted choice) download as one ZIP with a `README.txt`. The downloaded name is `jaybi-<vault>-<yyyy-mm-dd>.<ext>`, `…-encrypted.zip`, or `…-encrypted.sqlite`. `<vault>` is the vault name normalised to NFC, with `\/:*?"<>|`, control characters, and whitespace replaced by `-`, at most 48 characters, falling back to `vault`. The vault name is therefore visible in the file name even for encrypted exports.

| Inner file | Format |
| --- | --- |
| `transactions.csv` | RFC 4180, UTF-8 with byte order mark, CRLF, comma separator, dot decimals. Columns (only ever appended): `id, date, type, category, amount, currency, amount_minor, minor_unit, group, recorded_by, notes, has_receipt, created_at, updated_at, category_id, group_id, user_id`. |
| `audit-log.csv` | Same CSV rules. Columns: `seq, id, actor_id, actor_email, action, entity_type, entity_id, details, created_at, prev_hash, hash`. |
| `*.json` | One JSON document, `"format": "moliya-export"`, `"formatVersion": 1`. Schema: [moliya-export-1.schema.json](schemas/moliya-export-1.schema.json) (JSON Schema 2020-12). |
| `*.jsonl` | UTF-8 JSON Lines, no byte order mark, `\n` separators. First line `{"type":"header",…}` with the same metadata as JSON, then `currency`, `group`, `user`, `category`, `transaction`, and `audit` records as `{"type":…,"data":…}`, then `{"type":"footer","counts":{…}}` so truncation is detectable. Schema: [moliya-export-1.record.schema.json](schemas/moliya-export-1.record.schema.json). |
| `*.xlsx` | Sheets Summary, Records, Categories, Groups, People, Audit log (optional), About. Transaction dates are real date cells (`yyyy-mm-dd`, written as UTC midnight so they do not shift by time zone); `amount` is a number with `#,##0.00`; `amount_minor` is the exact integer. Text that looks like a formula is stored as text. |
| `report.pdf` | A4 report: header, totals per currency (vault currency first), expenses by category, monthly table, and up to 10,000 records. Embedded Noto Sans subset. No PDF password (jsPDF only offers RC4). |
| `*.sqlite` | Plain SQLite 3, see below. |

**Money** is always exact: an integer `amountMinor`/`amount_minor` in the currency's minor unit plus a decimal string `amount`, never a float. Totals are summed with `BigInt`. Audit `details` is the original JSON text, so the hash chain can be recomputed from the export.

**CSV formula protection** (OWASP): every text cell is quoted, so a spreadsheet that splits on `;` or tab (Excel with a Russian or Uzbek list separator) still keeps it in one cell. A text cell whose first non-space character is `=`, `+`, `-`, `@`, tab, CR, LF, or a full-width `＝＋－＠` gets a leading `'`, and so does each of those characters when it follows a `;`, tab, CR, or LF (after optional spaces) inside the cell, from 1.4.2. Numeric and boolean columns are never quoted or prefixed. Excel may drop the `'` after a save and reopen; use JSON, JSON Lines, or SQLite when exact data matters.

### SQLite export

The file is built fresh, not copied: a new database attaches the vault as `src` and copies only an allowlist with `INSERT … SELECT`, applying the scope filters.

- Tables: `roles, groups, users, categories, currencies, transactions, schema_migrations`, `settings` (keys `vault_name`, `currency`, `vault_created_at` only), and `audit_logs` when the audit log is included. Table definitions, indexes, and triggers come from `src.sqlite_schema`. Columns that the exporter does not know are written as `NULL`.
- `users.password_hash` and `users.salt` are `''`.
- An `export_info (key, value)` table holds the export metadata. `PRAGMA application_id = 0x4D4C5941` ("MLYA"); `user_version` is the vault's schema version.
- Page size 4096 bytes; 80 reserved bytes per page when the file is going to be encrypted.

### Encrypted outputs

**AES-256 ZIP** (default): WinZip AE-2 entries (extra field `0x9901`, strength 3) written by zip.js. The ZIP key derivation is PBKDF2-HMAC-SHA1 with 1,000 iterations (fixed by the WinZip spec), and entry names and sizes are visible without the password. Opens in 7-Zip, WinZip, WinRAR, and Keka, but not in the built-in Windows or macOS archive tools.

**SQLCipher 4** (`…-encrypted.sqlite`): only the SQLite export, encrypted in the browser with Web Crypto to SQLCipher 4 defaults:

1. The plain file must have 4096-byte pages, 80 reserved bytes, and the legacy journal format (header bytes 18 and 19 are 1).
2. A random 16-byte salt is written to bytes 0–15.
3. Key = PBKDF2-HMAC-SHA512(password, salt, 256,000 iterations, 32 bytes). HMAC key = PBKDF2-HMAC-SHA512(key, salt XOR `0x3a` on every byte, 2 iterations, 32 bytes).
4. Each page *n* (1-based): AES-256-CBC with a random 16-byte IV over bytes [16 on page 1, else 0, 4016); the IV is stored at 4016, then HMAC-SHA512(ciphertext ‖ IV ‖ *n* as 4-byte little-endian) at 4032.

It opens in DB Browser for SQLite ("SQLCipher 4 defaults"), `sqlcipher` (`PRAGMA key = '…'`), and SQLite3 Multiple Ciphers (`cipher=sqlcipher; legacy=4`).

**Export passwords** (both encrypted outputs; enforced by the service): at least 14 printable ASCII characters; a strength estimate of at least "fair" for SQLCipher and "strong" for the AES ZIP, because the ZIP key derivation above costs an attacker almost nothing per guess; not on the sign-in common-password list (after undoing look-alike characters, separators and repeated words) and not built from the vault name or any member's email (`EXPORT_PASSWORD_COMMON`, `EXPORT_PASSWORD_CONTEXT`, `EXPORT_PASSWORD_ZIP_WEAK`); and not the current user's sign-in password (checked by trying to unwrap the vault key with it). The export form pre-fills a generated password when ZIP is chosen. The built-in generator makes 6 groups of 4 characters from a 32-character alphabet (120 bits). Passwords are never stored or audited.

### Table view exports

The **Export** button above a table (`src/services/export/view.ts`) writes the rows and columns the table shows. It is write-only, like export format 1, and changes no vault, backup, schema, or export format version. Allowed tables and the permission each needs besides `EXPORT_VAULT` are in `VIEW_TABLES` (`src/services/view-access.ts`): `transactions` (`READ_TRANSACTIONS`), `users` and `grants` (`MANAGE_USERS`), `groups` (`MANAGE_GROUPS`), `audit` (`READ_AUDIT`), `categories` (`MANAGE_SETTINGS`), and `archives` (`EXPORT_VAULT`). Private safe tables cannot be exported. The service checks the permission, that the plain-file box was ticked, and every cell against its column kind (`text`, `number`, `money`, `date`, `when`, `boolean`; at most 100,000 rows) before it writes the `DATA_EXPORTED` audit entry with details `{ formats: [format], protection: "none", scope: { view, columns, filtered, from, to, groupId }, includesAudit, includesReceipts: false, counts: { rows, total } }`. The rows are never in the audit entry.

Files are named `<app>-<vault>-<yyyy-mm-dd>-<table>.<ext>` and are never encrypted:

- **CSV**: the same rules and formula protection as `transactions.csv`. The header is the visible column headings in the reader's language; a money column becomes two columns, the decimal amount and `<heading> · Currency`.
- **JSON**: `{ "format": "jaybi-view", "version": 1, table, title, vault, exportedAt, exportedBy, filtered, totalRows, columns: [{ id, header, kind }], rows: [{ <column id>: value }] }`. Money is `{ amount, amountMinor, currency }`. `version` counts this document shape only.
- **Excel**: one sheet with the same columns; dates are date cells, money is a number cell with its currency in the next column, and formula-like text is stored as text.
- **PDF**: A4 (landscape above 5 columns) with the title, vault, who exported it, and when; at most 10,000 rows.

The Groups table exports its **Income**, **Expenses**, and **Net** columns as text, one `<decimal> <currency>` pair per currency separated by `; ` (for example `1250.5 USD; -40 EUR`), because one cell can hold several currencies. **Transactions** is a number and **Last activity** a date; `scope.from` and `scope.to` are the period the summaries cover.

## Recovering data without the app

`tools/moliya-decrypt.mjs` needs only Node.js 22 or newer (22.13+ to blank password material automatically). A backup with per-person keys (format 3) needs Node.js 24.7 or newer for Argon2id; with it the tool also takes `--verify`, which runs the checks of [Opening a version 3 record](#opening-a-version-3-record) on the decrypted database (the founder and record signatures, the roster chain with its proofs and audit anchor, the roster against the `users` table, and that the person who opened the file is active with the keys that opened it) and exits with status 3 if one fails. It checks the shape of each document less strictly than the app, so a file the app refuses for a malformed field can still pass; the app's checks are the reference. It then checks the [audit signatures](#signed-audit-entries): it reports how many entries are signed and how many come from before signatures, or the entries that do not check out, in which case it still writes the database and exits with status 4.

```bash
node tools/moliya-decrypt.mjs backup.moliya --list
MOLIYA_PASSWORD='…' node tools/moliya-decrypt.mjs backup.moliya --email admin@example.com --out ledger.sqlite
sqlite3 ledger.sqlite "SELECT transaction_date, type, amount_minor / 100.0, currency, notes FROM transactions ORDER BY 1"
```

The password comes from `MOLIYA_PASSWORD`, or the tool prompts for it. A wrong password and a damaged wrap or body give the same message, `wrong email or password, or the backup is damaged` (from 1.4.2). Without `--out` the output is the backup's name with `.sqlite`; an existing file is only replaced with `--force`. The output is always created new with mode 0600 and never through a symbolic link (from 1.4.2). `--help` prints the usage. Exit code 2 means bad arguments.

The tool reads the whole file into memory as one string, so it opens backups up to about 500 MB (Node.js caps a string at 2^29 characters), a vault of about 380 MB. A larger backup restores in the app, which reads it in slices; the release zip of that version serves the app offline.

For schema version 1 files the amount column is `amount` instead of `amount_minor`. The tool is dependency-free JavaScript and doubles as a reference implementation of this document. Any language with PBKDF2 and AES-GCM can open a 1.x backup the same way in three steps: derive the KEK, decrypt `wrappedDek` to get the DEK, decrypt `body.ciphertext`.

With Node.js 22.13 or newer, the tool blanks `users.password_hash` and `users.salt`, deletes every row of `safe_events`, `secure_items`, `safes`, `user_keys`, and `user_totp`, and blanks `access_grants.code_verifier` before vacuuming (with `secure_delete` on). From 1.4.2 it does this on a copy in a fresh `0700` temporary directory, which it overwrites and removes afterwards, so the output path only ever receives the scrubbed database; until 1.4.1 it wrote the full plaintext to the output first and scrubbed it in place. `--keep-keys` skips this step, which keeps the verifiers, salts, the private safe rows, and the sign-in check rows, still encrypted with each owner's keys. On older Node.js versions without `node:sqlite` nothing is removed and the tool prints a warning.

The tool only opens a backup with a person's password. It never tries invite or reset codes. `--list` prints the people and their KDF parameters and, as `pendingCodes`, the kind and email of every entry in `grants[]` (never the code, which the file does not contain).

Use the tool from the release you are recovering with, or newer. The tool shipped with 1.2.0 and earlier opens a 1.3.0 backup, because it ignores the unknown `grants` key and does not check the schema version, but it does not know about `user_totp` and `access_grants`: its output keeps each person's encrypted sign-in check secret and recovery code hashes, and the code verifiers. Treat such a file as sensitive, or run the current tool instead.

The tool does not decrypt private safes. An owner can still recover them from a copy made with `--keep-keys`, with their password or recovery code and any Web Crypto implementation, by following [Private safes](#private-safes):

1. Read the owner's `user_keys` row. Derive the personal KEK from the password (`kdf`, `kdf_salt`, then HKDF with `moliya/personal-kek/v1`), or the recovery KEK from the parsed recovery code (`recovery_salt`, HKDF with `moliya/recovery-kek/v1`).
2. Unwrap `wrapped_key` (or `recovery_wrapped_key`) with AAD `["moliya.pk",1,userId]` (or `["moliya.pk-recovery",1,userId]`) to get the personal key.
3. For each `safes` row, unwrap `wrapped_key` with AAD `["moliya.safe-key",1,userId,safeId,keyVersion]` to get the safe key.
4. Decrypt each `secure_items` row of that safe with AAD `["moliya.item",1,userId,safeId,itemId,keyVersion]`, read the 4-byte big-endian length, and parse that many bytes as UTF-8 JSON.

If the wrap is stale, the current password does not open it; use the previous password or the recovery code.

## Published exchange-rate snapshot

The dashboard's exchange rates are public data, not part of the vault. They are never written to SQLite, backups, or IndexedDB, and the ten-year guarantee above does not cover them. The format is still versioned so that old and new builds fail safely.

`rates/latest.json` on the site (and `rates/history/YYYY-MM-DD.json` for each UTC day a run changed it) holds one JSON object, schema 1. The browser keeps the last verified copy, as the exact text it received, in `localStorage` under `moliya.fx.snapshot.v1`. From 1.4.2 a snapshot whose `generatedAt` is more than one hour ahead of the device clock is refused, both from the network and from this cache, so a forged future date cannot hide later updates.

| Field | Meaning |
| --- | --- |
| `schema` | `1`. A reader refuses any other value. |
| `generatedAt` | ISO 8601 UTC time the publisher built the snapshot. A reader keeps the newer of its cached and fetched copies. |
| `quotes[]` | Exactly three, in the order UZS, KRW, ILS. Each is units of `quote` per 1 `base` (`USD`). |
| `quotes[].rate` | Decimal string, digits and at most one dot, no exponent. Official rates exactly as the source published them; cross rates to 12 significant digits, half-even. |
| `quotes[].date` | `YYYY-MM-DD` the source says the rate is valid for. |
| `quotes[].source`, `method` | `CBU`, `ECB`, `BOI`, or `CBR` (the Bank of Russia, from 2.0.1; earlier readers refuse a snapshot that names it here or in `fetches[]`); `official` or `cross`. |
| `quotes[].legs` | For `cross`: the two official rates `[numerator, denominator]` it was computed from, such as EUR/KRW and EUR/USD. `null` for `official`. The reader recomputes the cross rate and rejects a mismatch. |
| `quotes[].previous` | The previous official rate and its earlier date, or `null`. Used for the change figure. |
| `fetches[]` | Each upstream request: `source`, `url` (https), `fetchedAt`, and `sha256` of the exact response bytes. The bytes are kept on the `fx-data` branch under `archive/YYYY-MM-DD/`. |
| `checks[]` | Cross-checks that were run: `subject`, `reference`, `deviationPercent`, `tolerancePercent`, `passed`. A published snapshot only contains passed checks. |
| `digest` | Lowercase hex SHA-256 of `JSON.stringify` of the same object without `digest`, keys in file order. A checksum against truncation and corruption, not a signature: the protection against forgery is that only the repository's workflow can write the site. |

Readers also reject rates outside plausible bounds (UZS 1,000–100,000, KRW 100–10,000, ILS 1–20 per USD) and dates more than four days after `generatedAt`. `tests/fixtures/fx/snapshot.json` is a complete example.

## Changing a format

1. Bump the relevant constant in `src/db/versions.ts`. Add a migration file for schema changes (`src/db/migrations/000N-name.ts`, or `.sql` imported with `?raw`) and append it to `MIGRATIONS`.
2. Add a reader branch for the new record or backup version; keep every existing branch. A version 3 record is checked strictly, down to its signed documents (header, identities, wraps, roster versions, key bindings, audit signatures): any change to one of them, such as a new suite, a new `v`, a new KDF or an extra field, needs a new `KEYS_RECORD_VERSION`, so that 2.0 refuses it as made by a newer version (`FORMAT_TOO_NEW`) instead of reporting it as damage. 2.0 already reports a header that names an unknown suite, identity or wrap version, or KDF as newer.
3. Release, then generate a fixture with the released code (`tools/fixtures/<version>/generate.gen.ts`, run with `npm run fixtures:generate -- tools/fixtures/<version>`), add it to `MANIFEST.json`, and commit it with its `SHA256SUMS`.
4. Update the version matrix and the relevant sections above, and the CHANGELOG.
