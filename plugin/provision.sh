#!/bin/sh
# Issue a dedicated server identity. Neither private key ever enters an APK or package.
set -eu
umask 077
dir="${REMOTEDSH_TLS_DIR:-${HOME:?}/.config/remotedsh-https}"
ip=${1:?usage: sh provision.sh LAN_IP [DOMAIN]}
[ "$#" -le 2 ] || exit 2
cd "$(dirname "$0")"
domain=$(node --input-type=module - "$ip" "${2:-}" <<'JS'
import { validateLanIp } from './lib/lan-tls.mjs';
import { normalizeDomain } from './lib/domain.mjs';
validateLanIp(process.argv[2]);
process.stdout.write(normalizeDomain(process.argv[3]));
JS
)
mkdir -p "$dir"
cd "$dir"
chmod 700 .
if [ ! -e ca.key ] && [ ! -e ca.pem ]; then
  openssl req -new -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
    -keyout ca.key -out ca.pem -days 3650 -sha256 -subj '/CN=RemoteDSH private LAN CA' \
    -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' \
    -addext 'keyUsage=critical,keyCertSign,cRLSign'
fi
openssl x509 -in ca.pem -checkend 31968000 -noout
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -keyout server.key.new -out server.csr -subj "/CN=$ip"
openssl x509 -req -in server.csr -CA ca.pem -CAkey ca.key -sha256 -days 365 \
  -out server.pem.new -extfile /dev/stdin <<EOF
basicConstraints=critical,CA:FALSE
subjectAltName=IP:$ip${domain:+,DNS:$domain}
extendedKeyUsage=serverAuth
keyUsage=critical,digitalSignature
EOF
openssl verify -verify_ip "$ip" -purpose sslserver -CAfile ca.pem server.pem.new
if [ -n "$domain" ]; then
  openssl verify -verify_hostname "$domain" -purpose sslserver -CAfile ca.pem server.pem.new
fi
openssl x509 -in ca.pem -outform der -out RemoteDSH-LAN-CA.cer
printf '{"ip":"%s"}\n' "$ip" > lan.json.new
# Only publish the three verified staging files under the selected identity directory.
test "$(pwd -P)" = "$dir"
mv server.key.new server.key
mv server.pem.new server.pem
mv lan.json.new lan.json
openssl x509 -in ca.pem -fingerprint -sha256 -noout
printf 'RemoteDSH: https://%s:3081 (fixed port)\n' "$ip"
