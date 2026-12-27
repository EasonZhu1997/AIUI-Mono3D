"""Offline paired Ink Web opens and cache restarts. Only loopback hosts are allowed."""
import argparse
import base64
import hashlib
import http.server
import json
import mimetypes
import os
from pathlib import Path
import shutil
from statistics import median
import subprocess
import tempfile
import threading

from playwright.sync_api import sync_playwright
from ink_network import ActionNetwork

HERE = Path(__file__).resolve().parent
SDK = Path(os.environ["INK_WEB"]).resolve()
READER = Path(shutil.which(os.environ.get("AIX_CLI", "aix"))).resolve().parent / "pkg/reader"
FILES = {"/lib/asset-io.js", "/tools/aix-layers/browser.js",
         "/tools/aix-layers/ink-cache.js", "/tools/aix-layers/ink-probe.js"}
CASES = ["Misa-360-zh", "Misa-eye-v3-R2-zh", "Misa-TaiChi-zh", "Misa-Gym-zh"]


class Local(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path == "/":
            data = b'<canvas width="480" height="352"></canvas>'
            mime = "text/html"
        else:
            if self.path in FILES:
                source = HERE.parents[1] / self.path[1:]
            elif self.path in ("/reader/bindings.js", "/reader/aix_web_bg.wasm"):
                source = READER / Path(self.path).name
            else:
                source = (SDK / self.path.lstrip("/")).resolve()
                if not source.is_relative_to(SDK) or not source.is_file():
                    return self.send_error(404)
            data = source.read_bytes()
            mime = mimetypes.guess_type(source.name)[0]
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)


def readback(root, name):
    """Use the exact files extracted by verifyAix, bound to the actual archive."""
    item = next(r for r in json.loads((root / "AIX.json").read_text()) if r["name"] == name + ".aix")
    archive = (root / "aix" / item["name"]).read_bytes()
    assert hashlib.sha256(archive).hexdigest() == item["sha256"]
    dest = root / "aix" / name
    files = {str(p.relative_to(dest)): p.read_bytes() for p in dest.rglob("*") if p.is_file()}
    envelope = json.loads(files["META-INF/aix/manifest.json"])
    assert envelope["package_id"] == item["package_id"] and sorted(files) == sorted(item["readback"]["files"])
    for entry in envelope["entries"]:
        body = files[entry["path"]]
        assert len(body) == entry["size"] and hashlib.sha256(body).hexdigest() == entry["sha256"]
    return dict(hashes={k: hashlib.sha256(v).hexdigest() for k, v in files.items()},
                archive=base64.b64encode(archive).decode(),
                appId=item["agent"], packageId=item["package_id"])


def prepare(context, bundle, origin, base, offline, network=None):
    page = context.new_page()
    actions, events, errors = [], [], []
    if network:
        network.bind(page)

    def route(req):
        url = req.request.url
        if url.startswith(base + "/"):
            listed = not network or network.observe(req.request, "route")
            actions.append(url if listed else "unlisted action")
        elif not url.startswith(origin + "/"):
            errors.append("non-fixture request")
            return req.abort()
        req.continue_()

    def console(message):
        marker = "M3ACTION "
        if marker in message.text:
            events.append(json.JSONDecoder().raw_decode(message.text.split(marker, 1)[1])[0])
            if network:
                network.app(events[-1])

    page.route("**/*", route)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", console)
    page.goto(origin)
    page.evaluate("""async b=>{
      const {prepare}=await import('/tools/aix-layers/ink-probe.js')
      window.probe=await prepare(b)
    }""", bundle)
    # SDK and local measurement code are ready. The actual app has not yet opened.
    context.set_offline(offline)
    info = page.evaluate("probe.open()")
    assert not errors and not actions, (errors, actions)
    return page, info, actions, events, errors


def screenshot(page, target):
    target.write_bytes(base64.b64decode(page.evaluate("probe.png()")))


def cold(playwright, args, origin, base):
    browser = playwright.chromium.launch()
    samples, summary = [], {}
    for name in CASES:
        builds = {"baseline": readback(args.baseline, name), "layered": readback(args.layered, name)}
        paired = []
        for i in range(args.pairs):
            pair = {}
            order = list(builds) if i % 2 == 0 else list(reversed(builds))
            for variant in order:
                context = browser.new_context()
                try:
                    pg, result, actions, _, errors = prepare(context, builds[variant], origin, base, True)
                    result["loadAverage"] = os.getloadavg()
                    pair[variant] = result
                    if i == 0:
                        screenshot(pg, args.output / (name + "-" + variant + ".png"))
                    pg.evaluate("probe.destroy()")
                    assert not errors and not actions, (errors, actions)
                finally:
                    context.close()
            paired.append(pair)
            samples.append(dict(name=name, pair=i, order=order, data=pair))
        summary[name] = {}
        for key in ("appMs", "totalMs", "manifestMs", "readerMs", "openMs"):
            diffs = [sample["layered"][key] - sample["baseline"][key] for sample in paired]
            summary[name][key] = dict(
                baseline=median(p["baseline"][key] for p in paired),
                layered=median(p["layered"][key] for p in paired),
                pairedMedian=median(diffs), pairedRange=[min(diffs), max(diffs)],
                faster=sum(d < 0 for d in diffs))
        print(name, summary[name]["appMs"], flush=True)
        (args.output / "cold.json").write_text(json.dumps(dict(
            chromium=browser.version, pairs=args.pairs, summary=summary, samples=samples), indent=2))
    browser.close()


def select(page, key, events, failed=False):
    page.evaluate("key=>probe.select(key)", key)
    for _ in range(100):
        page.evaluate("probe.tick(4)")
        if len(events) >= 2 or (events and events[0]["event"] == "failed"):
            break
    if failed:
        assert [e["event"] for e in events] == ["failed"] and events[0]["current"] == 0, events
        assert page.evaluate("probe.frame()")["green"] >= 3000
        return events[0]
    assert [e["event"] for e in events] == ["ready", "usage"], events
    state, usage = events
    assert state["current"] == 1 and usage["bytes"] > 0, events
    assert not any(state[key] for key in ("active", "loads", "queued", "jobs", "bytes", "waiting", "storageErrors"))
    assert not state.get("slot", {}).get("loading")
    page.evaluate("probe.frame()")
    return dict(state=state, usage=usage["bytes"])


def destroy(pg, network):
    network.mark("destroy-start")
    pg.evaluate("probe.destroy()")
    network.mark("destroy-return")


def faults(pg, key, actions, events, server, asset, network, reverse):
    """Inject in the fresh test origin only, with the app closed."""
    results = []
    for truncate in (not reverse, reverse):
        kind = "truncate" if truncate else "flip"
        network.step(kind + "-offline", asset["chunks"][0]["sha256"])
        pg.context.set_offline(True)
        pg.evaluate("flag=>probe.damage(flag)", truncate)
        pg.evaluate("probe.open()")
        pg.evaluate("probe.bind()")
        events.clear()
        actions.clear()
        network.mark("select-start")
        failure = select(pg, key, events, failed=True)
        network.mark("select-return")
        assert failure["invalid"] == (0 if truncate else 1), failure
        attempted = list(actions)
        network.step(kind + "-repair")
        pg.context.set_offline(False)
        events.clear()
        actions.clear()
        network.mark("select-start")
        recovery = select(pg, key, events)
        network.mark("select-return")
        assert recovery["usage"] == asset["bytes"] and len(actions) == 1, recovery
        leg = json.loads(server.stdout.readline())
        assert Path(leg["url"]).stem == asset["chunks"][0]["sha256"]
        results.append(dict(truncated=truncate, failure=failure, offlineAttempts=attempted,
                            recovery=recovery, repairGet=leg))
        destroy(pg, network)
    return results


def cache(playwright, args, origin, base):
    root = args.diagnostic
    results, sessions = [], []
    records = [r for r in json.loads((root / "AIX.json").read_text()) if r["lang"] == "zh"]
    if args.cache_profiles:
        chosen = args.cache_profiles.split(",")
        known = {r["profile"]: r for r in records}
        if len(set(chosen)) != len(chosen) or not set(chosen) <= known.keys():
            raise ValueError("Expected unique local profile names")
        records = [known[p] for p in chosen]
    server = subprocess.Popen(["node", HERE / "server.mjs", root / "actions", str(args.port)],
                              stdout=subprocess.PIPE, text=True)
    try:
        assert json.loads(server.stdout.readline())["ready"]
        for record in records:
            name = record["name"][:-4]
            bundle = readback(root, name)
            manifest = json.loads((root / "aix" / name / "assets/manifest.json").read_text())
            asset = manifest["assets"][0]
            parts = {p["sha256"]: p for p in asset["chunks"]}
            key = "Enter" if name == "Misa-Gym-zh" else "ArrowDown"
            with tempfile.TemporaryDirectory(dir=args.output) as profile:
                for offline in (False, True):
                    # Real Chromium process restart, same fresh per-project profile.
                    network = ActionNetwork(base, record["profile"], offline, parts)
                    context = playwright.chromium.launch_persistent_context(profile)
                    try:
                        pg, _, actions, events, errors = prepare(context, bundle, origin, base, offline, network)
                        pg.evaluate("probe.bind()")
                        network.mark("select-start")
                        result = select(pg, key, events)
                        network.mark("select-return")
                        state = result["state"]
                        assert state["mode"] == "browser-opfs" and result["usage"] == asset["bytes"]
                        assert state["requests"] == len(actions) == (0 if offline else len(parts))
                        assert state["hits"] == (len(parts) if offline else 0)
                        assert state["writes"] == (0 if offline else len(parts))
                        assert state["receivedBytes"] == (0 if offline else asset["bytes"])
                        legs = [json.loads(server.stdout.readline()) for _ in actions]
                        assert sorted(base.removesuffix("/actions") + r["url"] for r in legs) == sorted(actions)
                        for leg in legs:
                            digest = Path(leg["url"]).stem
                            assert parts[digest]["wire"][leg["encoding"]]["bytes"] == leg["wireBytes"]
                        screenshot(pg, args.output / (name + ("-restart" if offline else "-online") + ".png"))
                        destroy(pg, network)
                        if args.faults and offline and (args.cache_profiles or name in CASES):
                            result["faults"] = faults(pg, key, actions, events, server, asset,
                                                      network, args.reverse_faults)
                        assert not errors, errors
                        results.append(dict(name=name, offline=offline, traffic=legs, **result))
                    finally:
                        network.mark("context-close-start")
                        try:
                            context.close()
                            network.mark("context-close-return")
                        finally:
                            sessions.append(network.report())
                            (args.output / "network.json").write_text(json.dumps(sessions, indent=2))
            (args.output / "cache.json").write_text(json.dumps(results, indent=2))
            print(name, "decoded", asset["bytes"], "wire",
                  sum(r["wireBytes"] for r in results[-2]["traffic"]), "offline GETs", len(legs), flush=True)
    finally:
        server.terminate()
        server.wait(timeout=10)
    # Preserve the complete functional and browser ledgers before reporting
    # a transport failure. A valid application digest cannot override an abort.
    unexpected = [(s["profile"], s["session"], s["unexpected"]) for s in sessions if s["unexpected"]]
    assert not unexpected, ("unexpected action transfers in network.json", unexpected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("baseline", "layered", "diagnostic", "output"):
        parser.add_argument(field, type=Path)
    parser.add_argument("--pairs", type=int, default=6, choices=range(2, 21))
    parser.add_argument("--port", type=int, default=38923)
    parser.add_argument("--only", choices=["cold", "cache"])
    parser.add_argument("--faults", action="store_true")
    parser.add_argument("--cache-profiles", help="Ordered comma-separated subset for --only cache")
    parser.add_argument("--reverse-faults", action="store_true", help="Test byte flip before truncation")
    args = parser.parse_args()
    if args.cache_profiles is not None and (args.only != "cache" or not args.cache_profiles):
        parser.error("--cache-profiles requires --only cache and a non-empty list")
    if args.reverse_faults and (not args.faults or args.only == "cold"):
        parser.error("--reverse-faults requires a cache run with --faults")
    if not __debug__:
        raise RuntimeError("Assertions are required")
    args.output.mkdir()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Local)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = "http://127.0.0.1:" + str(server.server_port)
    base = "http://127.0.0.1:" + str(args.port) + "/actions"
    try:
        with sync_playwright() as playwright:
            if args.only != "cache":
                cold(playwright, args, origin, base)
            if args.only != "cold":
                cache(playwright, args, origin, base)
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
