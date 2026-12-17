#!/bin/bash
# Creates the self-signed code-signing identity used to sign dotanote.app, once.
# A stable identity keeps the macOS Microphone and Accessibility grants valid
# across rebuilds: the grants are tied to the signature, not to the file.
set -euo pipefail

IDENTITY="dotanote Local Signing"
# The system LibreSSL writes PKCS#12 files that `security import` accepts; newer
# OpenSSL builds on PATH default to algorithms it rejects.
OPENSSL=/usr/bin/openssl

if security find-certificate -c "$IDENTITY" >/dev/null 2>&1; then
  echo "Signing identity \"$IDENTITY\" already exists."
  exit 0
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cat > "$WORK/openssl.cnf" <<CONF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = $IDENTITY
[ext]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
CONF

PASSWORD="$("$OPENSSL" rand -hex 16)"

"$OPENSSL" req -x509 -newkey rsa:2048 -nodes -days 3650 \
  -config "$WORK/openssl.cnf" \
  -keyout "$WORK/key.pem" -out "$WORK/cert.pem" 2>/dev/null

"$OPENSSL" pkcs12 -export -inkey "$WORK/key.pem" -in "$WORK/cert.pem" \
  -name "$IDENTITY" -out "$WORK/identity.p12" -passout "pass:$PASSWORD"

# Without -k the identity lands in the default keychain, which is the login one.
security import "$WORK/identity.p12" -P "$PASSWORD" -T /usr/bin/codesign

echo "Created signing identity \"$IDENTITY\" in the login keychain."
security find-identity -v -p codesigning
