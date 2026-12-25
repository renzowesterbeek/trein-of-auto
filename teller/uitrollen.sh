#!/bin/bash
# Maakt of werkt de AWS-onderdelen bij: accounts, database en teller. Eerst eenmalig aws-mail.yaml uitrollen.
# Gebruik: AWS_PROFILE=... bash teller/uitrollen.sh
set -euo pipefail; export AWS_PAGER="" AWS_REGION="${AWS_REGION:-eu-central-1}"; cd "$(dirname "$0")"; umask 077
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
aws cloudformation deploy --stack-name trein-of-auto --template-file aws.yaml --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset
uit() { aws cloudformation describe-stacks --stack-name trein-of-auto --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
# Geheimen: één keer maken, versleuteld bewaren en nooit tonen. Ze gaan via een tijdelijk bestand, dus staan ook niet in de proceslijst.
if ! aws ssm get-parameter --name /trein-of-auto/geheim --query Parameter.Type --output text >/dev/null 2>&1; then
  aws cognito-idp describe-user-pool-client --user-pool-id "$(uit Accounts)" --client-id "$(uit App)" --query UserPoolClient.ClientSecret --output json > "$T/c"
  python3 -c "
import json,secrets,sys
c=json.load(open(sys.argv[1]+'/c')); assert c
json.dump({'Name':'/trein-of-auto/geheim','Type':'SecureString','Value':json.dumps({'GEHEIM':secrets.token_urlsafe(48),'CLIENT_SECRET':c})},open(sys.argv[1]+'/p','w'))" "$T"
  aws ssm put-parameter --cli-input-json "file://$T/p" --query Version --output text >/dev/null && echo "geheimen bewaard"
fi
zip -q -X "$T/teller.zip" index.mjs teller.mjs
aws lambda update-function-code --function-name trein-of-auto-teller --zip-file "fileb://$T/teller.zip" --query LastUpdateStatus --output text
aws lambda wait function-updated-v2 --function-name trein-of-auto-teller
echo "teller: $(uit Adres)"
