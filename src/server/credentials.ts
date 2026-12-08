import { constants, createPublicKey, generateKeyPairSync, privateDecrypt, publicEncrypt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Platform } from "@/shared/types";
import type { Db } from "./db/database";

export interface Credentials {
  login: string;
  password: string;
}

const padding = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" };
/** The most RSA-4096 with OAEP and SHA-256 can encrypt. */
const MAX_BYTES = 446;

export class CredentialsTooLongError extends Error {
  override name = "CredentialsTooLongError";
}

/**
 * Saved logins, encrypted with a public key. The web server can save and delete them but
 * cannot read them back; only the worker loads the private key.
 */
export class CredentialRepository {
  constructor(private readonly db: Db) {}

  /** False until the worker has run once and published its key. */
  canSave(): boolean {
    return this.publicKey() !== undefined;
  }

  save(platform: Platform, accountName: string, credentials: Credentials): void {
    const publicKey = this.publicKey();
    if (!publicKey) throw new Error("The worker has not created its key yet");
    const plain = Buffer.from(JSON.stringify([credentials.login, credentials.password]));
    if (plain.length > MAX_BYTES) throw new CredentialsTooLongError("The login or password is too long");
    this.db
      .prepare(
        `INSERT INTO credentials (platform, account_name, sealed) VALUES (?, ?, ?)
         ON CONFLICT (platform) DO UPDATE SET
           account_name = excluded.account_name, sealed = excluded.sealed, paused_reason = NULL`,
      )
      .run(platform, accountName, publicEncrypt({ key: publicKey, ...padding }, plain));
  }

  delete(platform: Platform): void {
    this.db.prepare("DELETE FROM credentials WHERE platform = ?").run(platform);
  }

  info(platform: Platform): { accountName: string; pausedReason: string | null } | undefined {
    return this.db
      .prepare(
        `SELECT account_name AS accountName, paused_reason AS pausedReason
         FROM credentials WHERE platform = ?`,
      )
      .get(platform) as { accountName: string; pausedReason: string | null } | undefined;
  }

  setPaused(platform: Platform, reason: string | null): void {
    this.db.prepare("UPDATE credentials SET paused_reason = ? WHERE platform = ?").run(reason, platform);
  }

  sealed(platform: Platform): Buffer | undefined {
    return this.db.prepare("SELECT sealed FROM credentials WHERE platform = ?").pluck().get(platform) as
      | Buffer
      | undefined;
  }

  setPublicKey(publicKey: string): void {
    this.db
      .prepare(
        `INSERT INTO credential_key (id, public_key) VALUES (1, ?)
         ON CONFLICT (id) DO UPDATE SET public_key = excluded.public_key`,
      )
      .run(publicKey);
  }

  private publicKey(): string | undefined {
    return this.db.prepare("SELECT public_key FROM credential_key").pluck().get() as string | undefined;
  }
}

/** The worker's side: owns the private key. Do not use this in the web server. */
export class CredentialReader {
  private readonly privateKey: string;

  constructor(
    private readonly repository: CredentialRepository,
    keyFile: string,
  ) {
    if (!fs.existsSync(keyFile)) {
      const { privateKey } = generateKeyPairSync("rsa", {
        modulusLength: 4096,
        publicKeyEncoding: { type: "spki", format: "pem" },
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
      });
      fs.mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
      fs.writeFileSync(keyFile, privateKey, { mode: 0o600, flag: "wx" });
    }
    this.privateKey = fs.readFileSync(keyFile, "utf8");
    repository.setPublicKey(
      createPublicKey(this.privateKey).export({ type: "spki", format: "pem" }).toString(),
    );
  }

  /** Null when nothing is saved, or when it was saved for a key that no longer exists. */
  read(platform: Platform): Credentials | null {
    const sealed = this.repository.sealed(platform);
    if (!sealed) return null;
    try {
      const plain = privateDecrypt({ key: this.privateKey, ...padding }, sealed);
      const [login, password] = JSON.parse(plain.toString()) as [string, string];
      return { login, password };
    } catch {
      this.repository.setPaused(platform, "The saved login can no longer be read. Please enter it again.");
      return null;
    }
  }
}
