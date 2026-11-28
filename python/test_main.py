from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

@pytest.fixture
def auth(monkeypatch):
    monkeypatch.setenv("SERVICE_KEY", "qa-only")
    return {"X-Service-Key": "qa-only"}

def sample():
    return {"employee_id": str(uuid4()), "base_cents": 101, "allowance_cents": 21, "deduction_cents": 3,
            "overtime_rate_cents": 125, "employed_days": 2, "unpaid_days": 1, "overtime_minutes": 30}

def test_rounding_unpaid_and_overtime(auth):
    batch = {"period_days": 2, "deduction_bps": 500, "employees": [sample()]}
    assert client.post("/payroll", json=batch).status_code == 401
    result = client.post("/payroll", headers=auth, json=batch).json()["results"][0]
    assert (result["base_cents"], result["allowance_cents"], result["overtime_cents"]) == (51, 11, 63)
    assert (result["gross_cents"], result["deduction_cents"], result["net_cents"]) == (125, 8, 117)

def test_reject_duplicate_and_invalid_days(auth):
    person = sample()
    assert client.post("/payroll", headers=auth, json={"period_days": 2, "deduction_bps": 0, "employees": [person, person]}).status_code == 422
    assert client.post("/payroll", headers=auth, json={"period_days": 1, "deduction_bps": 0, "employees": [person]}).status_code == 422

def test_empty_workforce(auth):
    assert client.post("/analytics", headers=auth, json={"months": [], "annual_allowance": 0, "annual_used": 0}).json() == {"months": [], "leave_utilization": 0.0}
