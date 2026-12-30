#!/bin/sh
# Runs ON THE SERVER once: writes /opt/partyworker/.env with fresh random secrets.
# Provider keys are left empty for you to fill in. Never overwrites an existing file.
set -eu
DOMAIN=$1
FILE=/opt/partyworker/.env
if [ -e "$FILE" ]; then echo "$FILE already exists, left as it is"; exit 0; fi
secret() { openssl rand -hex 32; }
umask 077
cat > "$FILE" <<END
NODE_ENV=production
HOST_PORT=3601
API_BASE_URL=https://api.$DOMAIN
WEB_APP_URL=https://app.$DOMAIN
ADMIN_URL=https://admin.$DOMAIN
PUBLIC_LINK_BASE=https://api.$DOMAIN
STORAGE_PROVIDER=local
STORAGE_PUBLIC_BASE=https://api.$DOMAIN/media
SOCIAL_CONNECT_RETURN_URL=https://app.$DOMAIN/profile
META_OAUTH_REDIRECT=https://api.$DOMAIN/social/instagram/callback

POSTGRES_PASSWORD=$(secret)
JWT_ACCESS_SECRET=$(secret)
JWT_REFRESH_SECRET=$(secret)
SOCIAL_TOKEN_ENC_KEY=$(secret)
CF_WEBHOOK_SECRET=$(secret)

# Shown on the public privacy and account deletion pages. Google needs a working address here.
SUPPORT_EMAIL=

# Fill this in. The API refuses to start without a real sign-in provider.
ALLOW_TEST_LOGINS=false
OTP_PROVIDER=authkey
AUTHKEY_API_KEY=
# Sign-in for the Google Play reviewer. Add this number as a worker in the dashboard,
# without voter access, and give Google the number and the code. Empty both to switch off.
STORE_REVIEW_PHONE=+919000099001
STORE_REVIEW_CODE=$(shuf -i 100000-999999 -n 1 --random-source=/dev/urandom)

# Optional
PUSH_PROVIDER=expo
MCMC_MODE=on
PAYMENT_PROVIDER=mock
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
# Real posting on Instagram and YouTube: INSTAGRAM_PROVIDER=postiz and the Postiz key.
INSTAGRAM_PROVIDER=mock
POSTIZ_API_KEY=
SARVAM_API_KEY=
END
echo "Wrote $FILE"
