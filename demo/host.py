"""Start an installed 201miles on a throwaway database with invented data, so record.mjs can copy its answers.

  python3 demo/host.py <workspace>/ocean.runtime-spec.json [port]

macOS and Linux. HOME and the database live in a temporary folder that is removed at the end; a small stand-in answers
instead of a language model. Prints one line "READY <json>" and runs until standard input closes.
"""
import hashlib
import json
import os
import pty
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

RULE = " Work only with the text of the task. Never claim to have done anything outside this answer."
AGENTS = {  # name: title, kind of role, description, prompt
    "planner": ("Planner", "boss_routing", "Splits a task into small steps.", "You are a planner. You turn a task into steps." + RULE),
    "writer": ("Writer", "task_worker", "Writes and shortens texts.", "You are a writer. You write in plain language." + RULE),
    "translator": ("Translator", "task_worker", "Translates short texts.", "You are a translator. You keep names unchanged." + RULE),
    "reviewer": ("Reviewer", "expert_role", "Finds mistakes and gaps.", "You are a reviewer. You list findings, worst first." + RULE),
}
TASKS = [  # title, description, agent, priority, answer of the stand-in (None: stays open or running)
    ("Plan the summer fair in five steps", "The garden club wants a small fair in July. Make a plan with five steps.", "planner", "high",
     "1. Agree on the date and the meadow.\n2. Ask six members to run a stall.\n3. Order tables, cups and lemonade.\n"
     "4. Put up posters two weeks before.\n5. Make a list for setting up and clearing away."),
    ("Write a short invitation to the fair", "Three sentences for the notice board. Friendly, no exclamation marks.", "writer", "normal",
     "The garden club invites you to its summer fair. There are plants to swap, lemonade and a table for children. "
     "Come by on Saturday between two and six, no ticket needed."),
    ("Translate the opening hours into French", "Open on Saturdays from 2 pm to 6 pm. Closed when it rains.", "translator", "normal",
     "Ouvert le samedi de 14 h à 18 h. Fermé en cas de pluie."),
    ("Check the stall list for mistakes", "Stalls: 1 plants, 2 lemonade, 3 seeds, 3 cakes, 5 raffle.", "reviewer", "normal",
     "Usable after changes.\n1. Number 3 is used twice, for seeds and for cakes.\n2. Number 4 is missing. Cakes should probably be stall 4."),
    ("Write a thank-you note to the helpers", "Four sentences for everybody who runs a stall.", "writer", "low", None),
]
OPEN_TASKS = [
    ("Collect questions for the next meeting", "Everybody can add a question until Friday.", "normal"),
    ("Ask the town for the meadow", "The form needs a signature.", "high"),
]
NOTES = [
    ("Stall ideas", "Plant swap, seed bank, lemonade, raffle with garden tools.", "ideas"),
    ("Weather plan", "If it rains, we move to the school hall. The key is with the caretaker.", "fair"),
]
MEMORY = {"writer": ["The club likes short texts without exclamation marks."], "translator": ["Keep the name of the garden club in English."]}
CHAT = ("How many cups do we need for 80 guests?",
        "Plan for about two cups per guest, so 160. With 20 spare cups you are on the safe side at 180.")
MODEL = "demo-model"


class StandIn(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send(self, body):
        raw = json.dumps(body).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        self._send({"object": "list", "data": [{"id": MODEL, "object": "model"}]})

    def do_POST(self):
        text = self.rfile.read(int(self.headers["Content-Length"])).decode()
        said = json.dumps(json.loads(text)["messages"], ensure_ascii=False)
        answer = CHAT[1] if CHAT[0] in said else "Done."
        for title, _, _, _, reply in TASKS:
            if title in said:
                if reply is None:
                    time.sleep(3600)  # This run stays visible as running while the pages are recorded.
                answer = reply
        self._send({"choices": [{"message": {"role": "assistant", "content": answer}}]})


def main():
    spec = json.load(open(sys.argv[1], encoding="utf-8"))
    port = sys.argv[2] if len(sys.argv) > 2 else "8829"
    base, auth = "http://127.0.0.1:" + port, {}
    model = ThreadingHTTPServer(("127.0.0.1", 0), StandIn)
    model.daemon_threads = True
    threading.Thread(target=model.serve_forever, daemon=True).start()
    home = tempfile.mkdtemp(prefix="mile201-demo-")
    db = home + "/mile201.db"
    env = {"HOME": home, "TMPDIR": home, "PATH": os.environ["PATH"], "LANG": "en_US.UTF-8"}
    command = [a for a in spec["command"] if not a.startswith("--gui-chat-")]
    for option, value in (("--db", db), ("--port", port)):
        command[command.index(option) + 1] = value
    program = command[:command.index("serve")]
    workspace = command[command.index("--workspace") + 1]

    def call(method, path, body=None):
        head = {"Origin": base, **({"Content-Type": "application/json"} if body is not None else {}), **auth}
        request = urllib.request.Request(base + path, method=method, headers=head, data=None if body is None else json.dumps(body).encode())
        try:
            with urllib.request.urlopen(request, timeout=30) as reply:
                return json.loads(reply.read() or b"null")
        except urllib.error.HTTPError as error:
            raise SystemExit(f"{method} {path}: {error.code} {error.read()[:300]}") from None

    host = None
    try:
        roles = home + "/roles.json"
        subprocess.run([*program, "export-roles", "--workspace", workspace, "--output", roles], env=env, check=True, stdout=subprocess.DEVNULL)
        command += ["--role-library", roles, "--role-library-sha256", hashlib.sha256(open(roles, "rb").read()).hexdigest(),
                    f"--gui-chat-base-url=http://127.0.0.1:{model.server_port}/v1", "--gui-chat-model=" + MODEL]
        log = open(home + "/host.log", "wb")
        host = subprocess.Popen(command, cwd=home, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=log)
        for _ in range(120):
            try:
                call("GET", "/health")
                break
            except OSError:
                time.sleep(0.5)
            if host.poll() is not None:
                raise SystemExit("host stopped: " + open(home + "/host.log", errors="replace").read()[-800:])
        ours, theirs = pty.openpty()  # The host prints a pairing code only on a terminal.
        pair = subprocess.Popen([*program, "devices", "pair", "--db", db], stdout=theirs, stderr=theirs, env=env)
        os.close(theirs)
        shown = b""
        while True:
            try:
                chunk = os.read(ours, 4096)
            except OSError:
                break
            if not chunk:
                break
            shown += chunk
        pair.wait()
        code = re.search(r"minutes\): (\S+)", shown.decode()).group(1)
        token = call("POST", "/api/device-auth/enroll", {"code": code, "label": "Demo browser"})["token"]
        auth["Authorization"] = "Bearer " + token

        agents = {}
        for name, (title, kind, about, prompt) in AGENTS.items():
            role = call("POST", "/api/agent-studio/blueprints", {
                "kind": "role", "name": name, "title": title, "description": about, "persona_role": kind, "persona_prompt": prompt,
                "expected_version": 0, "contractus": {"execution": {"backend": "ollama", "model": ""}}})
            version = call("GET", "/api/system/core-agents")["configuration_version"]
            call("POST", f"/api/agent-studio/blueprints/{role['id']}/materialize", {
                "expected_version": role["version"], "configuration_version": version,
                "execution": {"backend": "ollama", "model": MODEL, "mode": "safe", "auto_work": True}})
            agents[name] = f"system-blueprint-{role['id']}"
        for name, entries in MEMORY.items():
            for entry in entries:
                call("POST", f"/api/agents/{agents[name]}/memory", {"content": entry})
        for title, text, category in NOTES:
            call("POST", "/api/notes", {"title": title, "content": text, "category": category})
        for title, text, priority in OPEN_TASKS:
            call("POST", "/api/tasks", {"title": title, "description": text, "priority": priority})
        call("POST", "/api/agent-triggers", {
            "id": "weekly-review", "agent_id": agents["reviewer"], "executor": "agent", "authorities": [], "enabled": True, "expected_version": 0,
            "schedule": {"kind": "cron", "expression": "0 8 * * 1"},
            "payload": {"title": "Weekly check", "text": "Check the stall list for mistakes."}})
        call("POST", "/api/chat-control/chat", {"prompt": CHAT[0], "chat_id": "slot:buddha_chat:" + "de" * 16})
        for title, text, agent, priority, answer in TASKS:
            task = call("POST", "/api/tasks", {"title": title, "description": text, "assignee": agents[agent], "priority": priority})["task"]
            wanted = "in_progress" if answer is None else "review"
            for _ in range(180):
                state = call("GET", f"/api/tasks/{task['id']}")["task"]["status"]
                if state == wanted:
                    break
                time.sleep(1)
            else:
                raise SystemExit(f"task '{title}' is {state}, expected {wanted}")
        print("READY " + json.dumps({"base": base, "token": token}), flush=True)
        sys.stdin.read()
    finally:
        if host is not None:
            host.terminate()
            try:
                host.wait(20)
            except subprocess.TimeoutExpired:
                host.kill()
        shutil.rmtree(home, ignore_errors=True)


if __name__ == "__main__":
    main()
