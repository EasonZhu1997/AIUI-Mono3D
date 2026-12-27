"""Offline event replay only. No SDK, browser, or sockets."""
import json
from types import SimpleNamespace
import unittest
from ink_network import ActionNetwork

BASE = "http://127.0.0.1:38923/actions"
PIN = "a" * 64


class Request:
    method = "GET"
    timing = {"responseStart": 2, "responseEnd": 12}
    failure = "net::ERR_ABORTED"

    def __init__(self, name=PIN + ".bin"):
        self.url = BASE + "/" + name


class Replay(unittest.TestCase):
    def setUp(self):
        self.log = ActionNetwork(BASE, "timed", True, {PIN})
        self.emit = {}
        self.log.bind(SimpleNamespace(on=self.emit.__setitem__))

    def begin(self, name=PIN + ".bin"):
        req = Request(name)
        self.emit["request"](req)
        self.log.observe(req, "route")
        return req

    def response(self, req):
        self.emit["response"](SimpleNamespace(request=req, status=200, headers={
            "content-encoding": "br", "content-length": "44051", "set-cookie": "private"}))

    def test_same_url_different_requests_and_late_completion(self):
        self.log.step("flip-offline", PIN)
        old = self.begin()
        self.log.step("flip-repair")
        new = self.begin()
        old.failure = "net::ERR_INTERNET_DISCONNECTED"
        self.emit["requestfailed"](old)
        self.response(new)
        self.log.app(dict(event="ready", writes=1, receivedBytes=65536, session="private"))
        self.emit["requestfailed"](new)
        self.emit["close"]()
        result = self.log.report()
        self.assertEqual(result["unexpected"], [2])
        self.assertEqual([r["outcome"] for r in result["requests"]], ["expected-disconnect", "failed"])
        self.assertEqual([t["event"] for t in result["timeline"][-3:]], ["app-ready", "requestfailed", "page-close"])
        self.assertNotIn("private", json.dumps(result))

    def test_expected_failure_is_scoped_to_the_damaged_object(self):
        self.assertFalse(self.log.report()["unexpected"])
        self.emit["requestfailed"](self.begin())  # no requests allowed on healthy restart
        self.log.step("truncate-offline", PIN)
        self.emit["requestfailed"](self.begin())  # ERR_ABORTED is not a simulated disconnection
        self.emit["requestfailed"](self.begin("identity/" + PIN + ".bin?token=private"))
        result = self.log.report()
        self.assertEqual(result["unexpected"], [1, 2, 3])
        self.assertNotIn("private", json.dumps(result))

    def test_terminal_event_must_be_unique_and_follow_a_response(self):
        self.log.step("truncate-repair")
        ok, missing, duplicate = self.begin(), self.begin(), self.begin()
        for req in (ok, missing, duplicate):
            self.response(req)
        self.emit["requestfinished"](ok)
        self.emit["requestfinished"](duplicate)
        self.emit["requestfailed"](duplicate)
        self.emit["requestfinished"](self.begin())
        self.assertEqual(self.log.report()["unexpected"], [2, 3, 4])


if __name__ == "__main__":
    unittest.main()
