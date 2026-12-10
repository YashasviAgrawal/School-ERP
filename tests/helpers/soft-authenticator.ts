import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";

type Cbor = Parameters<typeof isoCBOR.encode>[0];

/**
 * A phone's fingerprint sensor in software: a P-256 key that answers WebAuthn create and get the
 * way a platform authenticator does (attestation "none", user present and verified), so the
 * server's checks run on real signatures.
 */
export function softAuthenticator(opts: { origin?: string; rpId?: string } = {}) {
  const origin = opts.origin ?? "http://localhost:3000";
  const rpIdHash = createHash("sha256").update(opts.rpId ?? "localhost").digest();
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const rawId = randomBytes(32);
  const id = isoBase64URL.fromBuffer(new Uint8Array(rawId));
  let counter = 0;

  const b64 = (b: Uint8Array) => isoBase64URL.fromBuffer(new Uint8Array(b));
  const u32 = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
  };
  // flags: user present (0x01), user verified (0x04), attested credential data (0x40)
  const flags = (attested: boolean, verified: boolean) => Buffer.from([0x01 | (verified ? 0x04 : 0) | (attested ? 0x40 : 0)]);
  const clientData = (type: string, challenge: string, from: string) => Buffer.from(JSON.stringify({ type, challenge, origin: from, crossOrigin: false }));
  const cose = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2], // kty: EC2
      [3, -7], // alg: ES256
      [-1, 1], // crv: P-256
      [-2, Buffer.from(jwk.x!, "base64url")],
      [-3, Buffer.from(jwk.y!, "base64url")],
    ]),
  );

  return {
    id,
    /** navigator.credentials.create() */
    create(options: { challenge: string }) {
      const authData = Buffer.concat([rpIdHash, flags(true, true), u32(counter), Buffer.alloc(16), Buffer.from([0, rawId.length]), rawId, Buffer.from(cose)]);
      const attestationObject = isoCBOR.encode(
        new Map<string, Cbor>([
          ["fmt", "none"],
          ["attStmt", new Map<string, Cbor>()],
          ["authData", authData],
        ]),
      );
      return {
        id,
        rawId: id,
        type: "public-key" as const,
        response: { clientDataJSON: b64(clientData("webauthn.create", options.challenge, origin)), attestationObject: b64(attestationObject), transports: ["internal"] },
        clientExtensionResults: {},
        authenticatorAttachment: "platform" as const,
      };
    },
    /** navigator.credentials.get(): `from` answers as another site would; `verified: false` skips the finger. */
    get(options: { challenge: string }, o: { from?: string; verified?: boolean } = {}) {
      counter += 1;
      const authData = Buffer.concat([rpIdHash, flags(false, o.verified ?? true), u32(counter)]);
      const cd = clientData("webauthn.get", options.challenge, o.from ?? origin);
      const signature = sign("sha256", Buffer.concat([authData, createHash("sha256").update(cd).digest()]), privateKey);
      return {
        id,
        rawId: id,
        type: "public-key" as const,
        response: { clientDataJSON: b64(cd), authenticatorData: b64(authData), signature: b64(signature) },
        clientExtensionResults: {},
        authenticatorAttachment: "platform" as const,
      };
    },
  };
}
