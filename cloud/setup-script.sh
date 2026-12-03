#!/bin/bash
# Setup script for the "Discord coach" cloud environment (claude.ai/code → environment → Setup script).
# Installs the helpers the coach task uses: `discord-post` (posts in Discord) and `coach-api` (its
# memory, through the Worker), and matplotlib for charts.
# Generated from cloud/discord-post and cloud/coach-api by `npm run setup-script`: edit those, not this.
set -e
cat > /usr/local/bin/discord-post <<'DISCORD_POST_EOF'
#!/usr/bin/env python3
"""Post a message to the Discord channel webhook in $DISCORD_WEBHOOK_URL.

Usage:  discord-post reply.md        (or:  echo "text" | discord-post)
        discord-post --confirm reply.md   (a calendar proposal: adds Confirm / Cancel buttons)
        discord-post --file chart.png reply.md   (attach a file; repeatable, the text is still required)
        discord-post --confirm --ops ops.json reply.md   (a proposal the Worker carries out itself on ✅)

--ops sends the calendar changes to the Worker first (COACH_API_URL, COACH_API_TOKEN). If the
Worker rejects them, nothing is posted and its error is printed: fix ops.json and run it again.

Splits long text into Discord-sized parts (max 2000 chars each), retries on
rate limits, and exits non-zero if posting fails. Buttons need the app-owned
webhook (README); with another webhook the text is posted without them.
Buttons and files go under the last part.
"""
import json
import mimetypes
import os
import sys
import time
import urllib.error
import urllib.request
import uuid

LIMIT = 1900
MAX_FILES = 10
MAX_FILE_BYTES = 10 * 1024 * 1024  # Discord's upload limit on an unboosted server
USERNAME = "Coach"
# Same custom_ids as src/proposal.ts in the Worker; with --ops they end in ":<proposal id>".
def confirm_buttons(proposal_id=None):
    suffix = f":{proposal_id}" if proposal_id else ""
    return [
        {
            "type": 1,
            "components": [
                {"type": 2, "style": 3, "label": "✅ Confirm", "custom_id": f"proposal:confirm{suffix}"},
                {"type": 2, "style": 2, "label": "Cancel", "custom_id": f"proposal:cancel{suffix}"},
            ],
        }
    ]


CONFIRM_BUTTONS = confirm_buttons()


def store_ops(path):
    """Send the proposal's calendar changes to the Worker; returns the proposal id."""
    try:
        with open(path, encoding="utf-8") as fh:
            ops = json.load(fh)
    except (OSError, ValueError) as err:
        raise SystemExit(f"discord-post: cannot read {path} as JSON: {err}")
    base = os.environ.get("COACH_API_URL", "").strip().rstrip("/")
    token = os.environ.get("COACH_API_TOKEN", "").strip()
    if not base or not token:
        raise SystemExit("discord-post: --ops needs COACH_API_URL and COACH_API_TOKEN in the cloud environment")
    req = urllib.request.Request(
        f"{base}/coach-api/proposals",
        data=json.dumps(ops).encode(),
        method="POST",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "User-Agent": "discord-coach/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return json.loads(res.read())["id"]
    except urllib.error.HTTPError as err:
        detail = err.read().decode(errors="replace")
        try:
            detail = json.loads(detail).get("error", detail)
        except ValueError:
            pass
        raise SystemExit(f"discord-post: the Worker rejected the ops (HTTP {err.code}): {detail}")
    except urllib.error.URLError as err:
        raise SystemExit(f"discord-post: cannot reach the Worker ({err.reason})")


def split_message(text, limit=LIMIT):
    """Split on paragraph, then line, then hard boundaries."""
    text = text.strip()
    parts = []
    while len(text) > limit:
        cut = text.rfind("\n\n", 0, limit)
        if cut < limit // 2:
            cut = text.rfind("\n", 0, limit)
        if cut < limit // 2:
            cut = text.rfind(" ", 0, limit)
        if cut <= 0:
            cut = limit
        parts.append(text[:cut].rstrip())
        text = text[cut:].lstrip()
    if text:
        parts.append(text)
    return parts


def read_files(paths):
    """[(name, content type, bytes)]. Exits before anything is posted if a file can't be used."""
    if len(paths) > MAX_FILES:
        raise SystemExit(f"discord-post: at most {MAX_FILES} files per message")
    files = []
    for path in paths:
        try:
            with open(path, "rb") as fh:
                data = fh.read()
        except OSError as err:
            raise SystemExit(f"discord-post: cannot read {path}: {err}")
        if not data:
            raise SystemExit(f"discord-post: {path} is empty")
        if len(data) > MAX_FILE_BYTES:
            raise SystemExit(f"discord-post: {path} is over 10 MB")
        name = os.path.basename(path).replace('"', "")
        files.append((name, mimetypes.guess_type(name)[0] or "application/octet-stream", data))
    return files


def multipart(payload, files):
    """(body, content type) of a webhook message with attachments."""
    boundary = uuid.uuid4().hex
    chunks = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="payload_json"\r\n'
        "Content-Type: application/json\r\n\r\n".encode(),
        json.dumps(payload).encode(),
        b"\r\n",
    ]
    for i, (name, content_type, data) in enumerate(files):
        chunks += [
            f'--{boundary}\r\nContent-Disposition: form-data; name="files[{i}]"; filename="{name}"\r\n'
            f"Content-Type: {content_type}\r\n\r\n".encode(),
            data,
            b"\r\n",
        ]
    chunks.append(f"--{boundary}--\r\n".encode())
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def post(url, content, components=None, files=None, attempts=4):
    payload = {"content": content, "username": USERNAME, "allowed_mentions": {"parse": []}}
    if components:
        payload["components"] = components
    if files:
        body, content_type = multipart(payload, files)
    else:
        body, content_type = json.dumps(payload).encode(), "application/json"
    sep = "&" if "?" in url else "?"
    for attempt in range(attempts):
        req = urllib.request.Request(
            f"{url}{sep}wait=true&with_components=true",
            data=body,
            headers={"Content-Type": content_type, "User-Agent": "discord-coach/1.0"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as res:
                return res.status
        except urllib.error.HTTPError as err:
            if err.code == 429 and attempt < attempts - 1:
                try:
                    wait = float(json.loads(err.read() or b"{}").get("retry_after", 1))
                except ValueError:
                    wait = 1.0
                time.sleep(min(max(wait, 0.5), 30))
                continue
            detail = err.read().decode(errors="replace")[:300]
            if err.code == 400 and components:
                # Not the app-owned webhook: buttons aren't allowed. Post the text alone.
                print(f"discord-post: buttons rejected ({detail}); posting without them", file=sys.stderr)
                return post(url, content, None, files, attempts)
            raise SystemExit(f"discord-post: HTTP {err.code} from Discord: {detail}")
        except urllib.error.URLError as err:
            if attempt < attempts - 1:
                time.sleep(2)
                continue
            raise SystemExit(
                f"discord-post: cannot reach Discord ({err.reason}). "
                "Is discord.com in the cloud environment's allowed domains?"
            )
    raise SystemExit("discord-post: gave up after retries")


def main():
    url = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()
    if not url:
        raise SystemExit(
            "discord-post: DISCORD_WEBHOOK_URL is not set in this cloud environment."
        )
    args = sys.argv[1:]
    confirm = "--confirm" in args
    args = [a for a in args if a != "--confirm"]
    ops_path = None
    if "--ops" in args:
        i = args.index("--ops")
        if i + 1 >= len(args):
            raise SystemExit("discord-post: --ops needs a path")
        ops_path = args[i + 1]
        del args[i : i + 2]
        if not confirm:
            raise SystemExit("discord-post: --ops only goes with --confirm")
    paths = []
    while "--file" in args:
        i = args.index("--file")
        if i + 1 >= len(args):
            raise SystemExit("discord-post: --file needs a path")
        paths.append(args[i + 1])
        del args[i : i + 2]
    files = read_files(paths)
    if args and args[0] != "-":
        with open(args[0], encoding="utf-8") as fh:
            text = fh.read()
    else:
        text = sys.stdin.read()
    parts = split_message(text)
    if not parts:
        raise SystemExit("discord-post: nothing to send")
    buttons = confirm_buttons(store_ops(ops_path) if ops_path else None) if confirm else None
    for i, part in enumerate(parts):
        last = i == len(parts) - 1
        post(url, part, buttons if last else None, files if last else None)
        if not last:
            time.sleep(0.6)
    extras = (" with Confirm / Cancel buttons" if confirm else "") + (f" with {len(files)} file(s)" if files else "")
    print(f"discord-post: sent {len(parts)} message(s){extras}")


if __name__ == "__main__":
    main()
DISCORD_POST_EOF
chmod +x /usr/local/bin/discord-post
echo "discord-post installed"
cat > /usr/local/bin/coach-api <<'COACH_API_EOF'
#!/usr/bin/env python3
"""The coach's memory, through the Worker's /coach-api (src/coach-api.ts).

Usage:  coach-api fact add <section> "<text>"
        coach-api fact replace <id> "<text>"
        coach-api fact remove <id>
        coach-api decision "<what was decided>" --why "<why>" [--check "<what to look at next>"]
        coach-api decision "<what happened>" --why "<evidence>" --outcome-of d12 --verdict supported
        coach-api flag "<one line>"
        coach-api memory                 (the whole memory as markdown, e.g. > /tmp/memory.md)

Sections: athlete, availability, ahead, health, goals, equipment, preferences, baseline, open.
Needs COACH_API_URL (the Worker's URL) and COACH_API_TOKEN in the cloud environment.
Prints what was saved, or the Worker's error, and exits non-zero on an error.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request


def request(method, path, body=None, attempts=3):
    base = os.environ.get("COACH_API_URL", "").strip().rstrip("/")
    token = os.environ.get("COACH_API_TOKEN", "").strip()
    if not base or not token:
        raise SystemExit("coach-api: COACH_API_URL and COACH_API_TOKEN must be set in the cloud environment")
    data = json.dumps(body).encode() if body is not None else None
    for attempt in range(attempts):
        req = urllib.request.Request(
            f"{base}/coach-api/{path}",
            data=data,
            method=method,
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
                "User-Agent": "discord-coach/1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as res:
                return res.read().decode()
        except urllib.error.HTTPError as err:
            detail = err.read().decode(errors="replace")
            try:
                detail = json.loads(detail).get("error", detail)
            except ValueError:
                pass
            if err.code >= 500 and attempt < attempts - 1:
                time.sleep(2)
                continue
            raise SystemExit(f"coach-api: HTTP {err.code}: {detail}")
        except urllib.error.URLError as err:
            if attempt < attempts - 1:
                time.sleep(2)
                continue
            raise SystemExit(
                f"coach-api: cannot reach the Worker ({err.reason}). "
                "Is its domain in the cloud environment's allowed domains?"
            )
    raise SystemExit("coach-api: gave up after retries")


def take(args, flag):
    """Remove `--flag value` from args and return the value (or None)."""
    if flag not in args:
        return None
    i = args.index(flag)
    if i + 1 >= len(args):
        raise SystemExit(f"coach-api: {flag} needs a value")
    value = args[i + 1]
    del args[i : i + 2]
    return value


def usage():
    raise SystemExit(__doc__.strip())


def main(argv):
    if not argv:
        usage()
    command, args = argv[0], list(argv[1:])
    if command == "memory":
        print(request("GET", "memory"), end="")
        return
    if command == "fact":
        if len(args) < 2:
            usage()
        action = args[0]
        if action == "add" and len(args) == 3:
            body = {"action": "add", "section": args[1], "text": args[2]}
        elif action == "replace" and len(args) == 3:
            body = {"action": "replace", "id": args[1].strip("[]"), "text": args[2]}
        elif action == "remove" and len(args) == 2:
            body = {"action": "remove", "id": args[1].strip("[]")}
        else:
            usage()
        print(json.loads(request("POST", "facts", body))["message"])
        return
    if command == "decision":
        why = take(args, "--why")
        check = take(args, "--check")
        outcome_of = take(args, "--outcome-of")
        verdict = take(args, "--verdict")
        if len(args) != 1 or not why:
            usage()
        body = {"decision": args[0], "why": why}
        if check:
            body["check"] = check
        if outcome_of:
            body["outcome_of"] = outcome_of.strip("[]")
            body["verdict"] = verdict
        print(json.loads(request("POST", "decisions", body))["message"])
        return
    if command == "flag":
        if len(args) != 1:
            usage()
        print(json.loads(request("POST", "flags", {"text": args[0]}))["message"])
        return
    usage()


if __name__ == "__main__":
    main(sys.argv[1:])
COACH_API_EOF
chmod +x /usr/local/bin/coach-api
echo "coach-api installed"
# Charts are optional: a failed install must not stop the coach.
python3 -m pip install --quiet matplotlib || python3 -m pip install --quiet --break-system-packages matplotlib || echo "matplotlib not installed"
