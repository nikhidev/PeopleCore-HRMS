import hmac
import os
from typing import Annotated
from decimal import Decimal, ROUND_HALF_UP
from uuid import UUID

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field, model_validator

app = FastAPI(title="PeopleCore Payroll and Workforce Analytics")

def authorized(x_service_key: Annotated[str, Header()] = ""):
    secret = os.environ.get("SERVICE_KEY", "")
    if not secret or not hmac.compare_digest(secret.encode(), x_service_key.encode()):
        raise HTTPException(401, "Service authentication required")

class EmployeeInput(BaseModel):
    employee_id: UUID
    base_cents: int = Field(ge=0, le=100_000_000)
    allowance_cents: int = Field(ge=0, le=100_000_000)
    deduction_cents: int = Field(ge=0, le=100_000_000)
    overtime_rate_cents: int = Field(ge=0, le=100_000_000)
    employed_days: int = Field(ge=0, le=31)
    unpaid_days: int = Field(ge=0, le=31)
    overtime_minutes: int = Field(ge=0, le=44640)

class PayrollInput(BaseModel):
    period_days: int = Field(ge=1, le=31)
    deduction_bps: int = Field(ge=0, le=10000)
    employees: list[EmployeeInput] = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def check_days(self):
        ids = set()
        for employee in self.employees:
            if employee.employee_id in ids or not employee.unpaid_days <= employee.employed_days <= self.period_days:
                raise ValueError("Duplicate employee or invalid day counts")
            ids.add(employee.employee_id)
        return self

class Month(BaseModel):
    month: str = Field(pattern=r"^[0-9]{4}-[0-9]{2}$")
    headcount: int = Field(ge=0)
    hires: int = Field(ge=0)
    exits: int = Field(ge=0)
    attendance: int = Field(ge=0)
    leave_days: int = Field(ge=0)

class AnalyticsInput(BaseModel):
    months: list[Month] = Field(max_length=24)
    annual_allowance: int = Field(ge=0)
    annual_used: int = Field(ge=0)

def half_up(numerator: int, denominator: int) -> int:
    return int((Decimal(numerator) / Decimal(denominator)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))

@app.get("/health")
def health():
    return {"status": "ok"}

@app.post("/payroll", dependencies=[Depends(authorized)])
def payroll(batch: PayrollInput):
    results = []
    for person in batch.employees:
        paid_days = person.employed_days - person.unpaid_days
        base = half_up(person.base_cents * paid_days, batch.period_days)
        allowance = half_up(person.allowance_cents * paid_days, batch.period_days)
        overtime = half_up(person.overtime_minutes * person.overtime_rate_cents, 60)
        gross = base + allowance + overtime
        deductions = min(gross, half_up(person.deduction_cents * paid_days, batch.period_days)
                         + half_up(gross * batch.deduction_bps, 10_000))
        results.append({
            "employee_id": person.employee_id, "base_cents": base, "allowance_cents": allowance,
            "overtime_cents": overtime, "gross_cents": gross, "deduction_cents": deductions,
            "net_cents": gross - deductions, "paid_days": paid_days, "unpaid_days": person.unpaid_days,
        })
    return {"results": results}

@app.post("/analytics", dependencies=[Depends(authorized)])
def analytics(batch: AnalyticsInput):
    previous = None
    result = []
    for item in batch.months:
        base = (previous + item.headcount) / 2 if previous is not None else item.headcount
        result.append(item.model_dump() | {"attrition_rate": item.exits / base if base else None})
        previous = item.headcount
    return {"months": result, "leave_utilization": batch.annual_used / batch.annual_allowance if batch.annual_allowance else 0}
