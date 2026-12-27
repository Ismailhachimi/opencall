#!/bin/sh
# The part of CHANGELOG.md about one version, for its page on GitHub. usage: release-notes.sh v0.2.0
set -eu
repo=https://github.com/Ismailhachimi/opencall
notes=$(awk -v v="${1#v}" '/^## /{on = index($0, "## " v ",") == 1; next} on' CHANGELOG.md)
[ -n "$notes" ] || { echo "CHANGELOG.md says nothing about ${1#v}" >&2; exit 1; }
# Links of the repository do not work from the page of a release.
printf '%s\n' "$notes" | sed -E "s#\]\((docs/[^)]*)\)#](${repo}/blob/$1/\1)#g"
cat <<END

### To install or update

\`\`\`bash
git fetch --tags && git checkout $1 && make up
\`\`\`

Back up first: [how](${repo}/blob/$1/docs/runbooks/backup.md). On a server: [deployment](${repo}/blob/$1/docs/runbooks/deployment.md), [Dokploy](${repo}/blob/$1/docs/runbooks/dokploy.md).
END
