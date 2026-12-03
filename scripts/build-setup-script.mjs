// Generates cloud/setup-script.sh from cloud/discord-post and cloud/coach-api. Paste the result into
// the "Discord coach" cloud environment afterwards (README step 3.1).
// Run: npm run setup-script

import { readFileSync, writeFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`../cloud/${name}`, import.meta.url), "utf8").trimEnd();

const install = (name, marker) => `cat > /usr/local/bin/${name} <<'${marker}'
${read(name)}
${marker}
chmod +x /usr/local/bin/${name}
echo "${name} installed"`;

const script = `#!/bin/bash
# Setup script for the "Discord coach" cloud environment (claude.ai/code → environment → Setup script).
# Installs the helpers the coach task uses: \`discord-post\` (posts in Discord) and \`coach-api\` (its
# memory, through the Worker), and matplotlib for charts.
# Generated from cloud/discord-post and cloud/coach-api by \`npm run setup-script\`: edit those, not this.
set -e
${install("discord-post", "DISCORD_POST_EOF")}
${install("coach-api", "COACH_API_EOF")}
# Charts are optional: a failed install must not stop the coach.
python3 -m pip install --quiet matplotlib || python3 -m pip install --quiet --break-system-packages matplotlib || echo "matplotlib not installed"
`;

writeFileSync(new URL("../cloud/setup-script.sh", import.meta.url), script);
console.log("Wrote cloud/setup-script.sh");
