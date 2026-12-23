// What the check of a signature needs from whoever does the cryptography. Bytes go in and come out as Uint8Array. No operation throws for bytes that make no
// sense: they come from another computer.
//
// sha256(bytes)                            -> the 32 bytes
// keyOf(der)                               -> what the public key in these bytes, a SubjectPublicKeyInfo in DER, is: { kind: 'p256' } or { kind: 'rsa', bits }.
//                                             null for any other key, a point that is not on the curve, and bytes that are not exactly one key in the one
//                                             spelling a browser gives: for P-256 the 91 bytes with the name of the curve and both numbers of the point.
// verifies({ way, key, bytes, signature }) -> whether signature is one of key, in DER as above, over the SHA-256 of bytes. way is
//   'p256-der'   ECDSA, the signature in DER, as a passkey gives it
//   'p256-raw'   ECDSA, the signature as r and s, 32 bytes each, as WebCrypto gives it
//   'rsa'        PKCS #1 v1.5
export const CRYPTO = Object.freeze(['sha256', 'keyOf', 'verifies']);
