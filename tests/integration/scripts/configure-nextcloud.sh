#!/bin/bash
# Configure a fresh Nextcloud for calendar integration tests:
#   - Point SMTP at the mailpit container so invitation emails are captured
#   - Give the admin user an email (required as the iMIP ORGANIZER)
#   - Ensure external attendees are allowed
#   - Seed a default calendar so the home URL can be derived
# Usage: bash tests/integration/scripts/configure-nextcloud.sh

set -e

COMPOSE_FILE="tests/integration/docker-compose.yml"
OCC="docker compose -f $COMPOSE_FILE exec -T nextcloud php occ"

echo "==> Configuring SMTP to mailpit..."
$OCC config:system:set mail_smtpmode --value smtp
$OCC config:system:set mail_sendmailmode --value smtp
$OCC config:system:set mail_smtphost --value mailpit
$OCC config:system:set mail_smtpport --value 1025
$OCC config:system:set mail_from_address --value nextcloud
$OCC config:system:set mail_domain --value example.com

echo "==> Allowing external attendees for scheduling..."
$OCC config:app:set dav caldav_external_attendees_disabled --value no || true

echo "==> Setting admin email (used as the invitation ORGANIZER)..."
$OCC user:setting admin settings email admin@example.com

echo "==> Seeding a default calendar for admin..."
$OCC dav:create-calendar admin personal 2>&1 || echo "  (calendar may already exist — continuing)"

echo "==> Nextcloud configuration complete."
