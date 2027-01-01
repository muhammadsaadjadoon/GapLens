import io
import time

import pytest
from fastapi.testclient import TestClient

from gaplens.api import app

H = {"X-GapLens": "1"}
PASSWORD = "a-long-test-password"


@pytest.fixture()
def client():
    with TestClient(app, headers=H) as c:
        yield c


def account(c, email):
    r = c.post("/api/auth/register", json={"name": "Test", "email": email, "password": PASSWORD})
    assert r.status_code == 201, r.text
    return r.json()["user"]


def study(c, sample="air", target="temperature_f", answers=None):
    d = c.post(f"/api/datasets/sample/{sample}").json()
    a = c.post("/api/studies", json={"dataset_id": d["id"], "name": "First", "target": target, "time": d["suggested"]["time"], "answers": answers or {}}).json()
    return wait(c, a["id"])


def wait(c, i):
    for _ in range(600):
        r = c.get(f"/api/studies/{i}").json()
        if r["status"] != "running":
            return r
        time.sleep(0.1)
    raise AssertionError("study did not finish")


def test_accounts(client):
    u = account(client, "A@Example.com")
    assert u["email"] == "a@example.com" and "password" not in u
    assert client.post("/api/auth/register", json={"name": "B", "email": "a@example.com", "password": PASSWORD}).status_code == 409
    client.post("/api/auth/logout")
    assert client.get("/api/me").json()["user"] is None and client.get("/api/studies").status_code == 401
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": "wrong"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": PASSWORD}).status_code == 200
    assert client.post("/api/me/password", json={"current": "bad", "new": PASSWORD + "2"}).status_code == 422
    assert client.post("/api/me/password", json={"current": PASSWORD, "new": PASSWORD + "2"}).status_code == 204
    assert client.get("/api/me").json()["user"]["name"] == "Test"
    assert client.post("/api/me/delete", json={"password": PASSWORD + "2"}).status_code == 204
    assert client.get("/api/me").json()["user"] is None


def test_login_is_slowed_down(client):
    codes = [client.post("/api/auth/login", json={"email": "x@example.com", "password": "n"}).status_code for _ in range(10)]
    assert codes[:8] == [401] * 8 and codes[-1] == 429


def test_other_websites_cannot_send_changes(client):
    assert client.post("/api/auth/guest", headers={"X-GapLens": ""}).status_code == 403


def test_whole_study(client):
    client.post("/api/auth/guest")
    r = study(client)
    assert r["status"] == "done" and r["summary"]["gap_columns"] == 2 and r["result"]["impact"]["metric"] == "r2"
    i, plan = r["id"], {**r["plan"], "ozone_ppb": "chain"}
    assert client.post(f"/api/studies/{i}/score", json={"plan": plan}).json()["trees"]["score"] > 0.5
    assert client.patch(f"/api/studies/{i}", json={"name": " New name ", "plan": plan}).json() == {"name": "New name", "plan": plan}
    p = client.get(f"/api/studies/{i}/preview", params={"column": "ozone_ppb", "method": "knn"}).json()
    assert sum(b["filled"] for b in p["bars"]) == 37 and sum(b["seen"] for b in p["bars"]) == 116
    rows = client.get(f"/api/studies/{i}/filled.csv").text.strip().split("\n")
    assert len(rows) == 154 and ",," not in "".join(rows)
    assert "'ozone_ppb': 'chain'" in client.get(f"/api/studies/{i}/fill_gaps.py").text
    for bad in ({"nope": "knn"}, {"ozone_ppb": "label"}, {"ozone_ppb": "magic"}):
        assert client.patch(f"/api/studies/{i}", json={"plan": bad}).status_code == 422
    assert client.post(f"/api/studies/{i}/rerun").status_code == 200 and wait(client, i)["status"] == "done"
    # The guest creates an account and keeps the work.
    account(client, "guest@example.com")
    assert [a["name"] for a in client.get("/api/studies").json()] == ["New name"]
    assert client.delete(f"/api/studies/{i}").status_code == 204 and client.get("/api/studies").json() == []


def test_people_cannot_see_each_other(client):
    account(client, "one@example.com")
    i = study(client, target=None)["id"]
    with TestClient(app, headers=H) as other:
        account(other, "two@example.com")
        for call in (other.get(f"/api/studies/{i}"), other.delete(f"/api/studies/{i}"), other.get(f"/api/studies/{i}/filled.csv"), other.get(f"/api/studies/{i}/fill_gaps.py"),
                     other.get(f"/api/studies/{i}/preview", params={"column": "ozone_ppb", "method": "knn"}), other.post(f"/api/studies/{i}/score", json={"plan": {}}),
                     other.patch(f"/api/studies/{i}", json={"name": "x"}), other.post(f"/api/studies/{i}/rerun")):
            assert call.status_code == 404
    assert client.get(f"/api/studies/{i}").status_code == 200


def test_failed_study_explains_itself(client):
    client.post("/api/auth/guest")
    full = "a,b\n" + "\n".join(f"{i},{i % 7}" for i in range(100))
    d = client.post("/api/datasets", files={"file": ("../../t.csv", io.BytesIO(full.encode()))}).json()
    assert d["name"] == "t.csv"
    a = client.post("/api/studies", json={"dataset_id": d["id"], "name": "Full"}).json()
    r = wait(client, a["id"])
    assert r["status"] == "failed" and "no empty cells" in r["step"]
    assert client.get(f"/api/studies/{a['id']}/filled.csv").status_code == 409
    assert client.post("/api/datasets", files={"file": ("a.csv", io.BytesIO(b"a,b\n1,2\n"))}).status_code == 422


def test_avatar(client):
    client.post("/api/auth/guest")
    assert client.patch("/api/me", json={"avatar": "data:image/svg+xml;base64,PHN2Zz4="}).status_code == 422
    assert client.patch("/api/me", json={"avatar": "data:image/png;base64,iVBORw0KGgo="}).status_code == 200


def test_case_study(client):
    c = client.get("/api/case-study").json()
    kinds = {g["name"]: g["verdict"] for g in c["result"]["gaps"]}
    assert c["result"]["rows"] == 150_000 and kinds["sub_issue"] == "rule" and kinds["narrative_words"] == "mar"
    shift = {(b["truth"], b["method"]): abs(b["shift"]) for b in c["bias"]}
    assert shift["mar", "chain"] < shift["mar", "simple"] and shift["mnar", "chain"] > 0.1
    assert client.get("/api/nothing").status_code == 404
