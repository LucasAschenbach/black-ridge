#!/bin/sh
set -eu
project=black-ridge-517614
region=europe-west1
origin=$(gcloud run services describe black-ridge --region="$region" --project="$project" --format='value(spec.template.spec.containers[0].env[0].value)')
test "$origin" = "https://black-ridge-sector-07.floralteal256.chatgpt.site" || { echo 'Check the live game origin before deploying.' >&2; exit 1; }
gcloud secrets versions describe latest --secret=ridge-drive-app --project="$project" --format='value(state)' | grep -qx ENABLED
gcloud run deploy ridge-replay-uploader \
  --project="$project" --region="$region" \
  --image="$region-docker.pkg.dev/$project/ridge/replay-uploader:drive-v1" \
  --service-account="ridge-replay-writer@$project.iam.gserviceaccount.com" \
  --set-secrets=/secrets/drive.json=ridge-drive-app:latest \
  --set-env-vars="GAME_ORIGIN=$origin,DAILY_MIB=512" \
  --min-instances=0 --max-instances=1 --concurrency=2 --memory=512Mi --cpu=1 \
  --timeout=60 --allow-unauthenticated --quiet
url=$(gcloud run services describe ridge-replay-uploader --project="$project" --region="$region" --format='value(status.url)')
curl --fail --silent --show-error "$url/health"
printf '\nVITE_RECORDING_URL=%s/recordings\n' "$url"
