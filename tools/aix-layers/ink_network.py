"""Observe local action transfers without reading, cloning or cancelling response bodies."""
import re
from time import monotonic_ns


class ActionNetwork:
    def __init__(self, base, profile, offline, parts):
        self.base = base + "/"
        self.profile = profile
        self.phase = self.initial = "restart" if offline else "online"
        self.parts = parts
        self.damaged = None
        self.start = monotonic_ns()
        self.rows = {}
        self.timeline = []

    def mark(self, event, **data):
        self.timeline.append(dict(us=(monotonic_ns() - self.start) // 1000, phase=self.phase,
                                  event=event, **data))

    def step(self, phase, damaged=None):
        self.phase, self.damaged = phase, damaged
        self.mark("phase")

    def app(self, state):
        # Only numerical counters. No messages, app identifiers or host data.
        counts = ("requests", "receivedBytes", "invalid", "writes", "hits", "current", "bytes",
                  "active", "loads", "jobs", "waiting", "negotiated", "identity", "storageErrors")
        event = state.get("event")
        if event in ("failed", "ready", "usage", "pressure", "dispose"):
            self.mark("app-" + event, **{k: state[k] for k in counts if type(state.get(k)) is int})

    def bind(self, page):
        for event in ("request", "requestfinished", "requestfailed"):
            page.on(event, lambda req, e=event: self.observe(req, e))
        page.on("response", lambda res: self.observe(res.request, "response", res))
        page.on("close", lambda *_: self.mark("page-close"))

    def observe(self, req, event, response=None):
        if not req.url.startswith(self.base):
            return
        # Key by Playwright Request, never URL. A failed attempt and its
        # subsequent repair often use the exact same hash and URL.
        if req not in self.rows:
            match = re.fullmatch(r"(identity/)?([0-9a-f]{64})\.bin", req.url[len(self.base):])
            digest = match[2] if match and match[2] in self.parts else None
            self.rows[req] = dict(id=len(self.rows) + 1, phase=self.phase, sha256=digest,
                                  identity=bool(match and match[1]), get=req.method == "GET",
                                  expectedDisconnect=bool(digest and digest == self.damaged), events=[])
        row = self.rows[req]
        row["events"].append(event)
        fields = {}
        if response is not None:
            fields["status"] = row["status"] = response.status
            headers = response.headers
            codec = headers.get("content-encoding", "identity")
            fields["encoding"] = codec if codec in ("br", "gzip", "identity") else "other"
            size = headers.get("content-length", "")
            if re.fullmatch(r"[0-9]{1,12}", size):
                fields["wireLengthHeader"] = int(size)
        if event == "requestfailed":
            reason = req.failure or ""
            fields["failure"] = row["failure"] = reason if re.fullmatch(r"net::ERR_[A-Z0-9_]+", reason) else "unknown"
        if event in ("requestfailed", "requestfinished"):
            timing = req.timing
            fields.update({k: timing[k] for k in ("responseStart", "responseEnd") if k in timing})
        self.mark(event, id=row["id"], **fields)
        return bool(row["sha256"])

    @staticmethod
    def outcome(row):
        events = [e for e in row["events"] if e != "route"]
        if not row["sha256"] or not row["get"] or row["events"].count("route") != 1:
            return "unmatched"
        if row["phase"] == "restart":
            return "unexpected-restart-request"
        if row["phase"].endswith("-offline"):
            if (row["expectedDisconnect"] and events == ["request", "requestfailed"] and
                    row.get("failure") == "net::ERR_INTERNET_DISCONNECTED"):
                return "expected-disconnect"
            return "unexpected-offline-result"
        if "requestfailed" in events:
            return "failed"
        if events == ["request", "response", "requestfinished"] and row["status"] == 200:
            return "finished"
        return "incomplete-or-invalid"

    def report(self):
        rows = [dict(r, outcome=self.outcome(r)) for r in self.rows.values()]
        bad = [r["id"] for r in rows if r["outcome"] not in ("finished", "expected-disconnect")]
        return dict(profile=self.profile, session=self.initial, requests=rows,
                    unexpected=bad, timeline=self.timeline)
