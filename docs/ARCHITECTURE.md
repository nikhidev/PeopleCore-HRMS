# PeopleCore architecture

```mermaid
flowchart LR
  Browser -->|Same-origin session| Next
  Next -->|Versioned REST| Express
  Express -->|Business records and snapshots| PostgreSQL
  Express -->|Authenticated calculation inputs| FastAPI
  PostgreSQL -->|Due notices| Worker
  Worker -->|Container dispatch| Redis
  Worker -->|Recorded delivery| PostgreSQL
```

Express owns employee records, documents, time tracking, approval decisions, pay rules, and payroll snapshots. PostgreSQL is the system of record. FastAPI accepts bounded inputs and returns calculations without persisting employee state. The worker uses the same PostgreSQL outbox in local polling and Compose.

```mermaid
erDiagram
  DEPARTMENT ||--o{ EMPLOYEE : groups
  MEMBER ||--o{ SESSION : authenticates
  MEMBER o|--o| EMPLOYEE : links
  EMPLOYEE o|--o{ EMPLOYEE : manages
  EMPLOYEE ||--o| SHIFT : follows
  EMPLOYEE ||--o{ ATTENDANCE : records
  EMPLOYEE ||--o{ LEAVE_BALANCE : receives
  EMPLOYEE ||--o{ LEAVE : requests
  EMPLOYEE ||--o| SALARY : receives
  EMPLOYEE ||--o{ DOCUMENT : owns
  EMPLOYEE ||--o{ REVIEW : receives
  PAYROLL_RULE ||--o{ PAYROLL_RUN : governs
  PAYROLL_RUN ||--o{ PAYSLIP : produces
  EMPLOYEE ||--o{ PAYSLIP : receives
```

## Authorization

Employees view their own records. Managers view and take operational actions for direct reports. HR and administrators manage personnel, shifts, corrections and leave. Documents are accessible to their owner and HR. Only payroll specialists can change salary and payroll rules, prepare runs, and export results. Employee accounts see their own salaries and payslips. Payroll specialists can view all salary and payslip records. Operational audit rows identify changes without recording pay amounts or document contents.

## Payroll model

The pay period is a calendar month. Period and employed days count weekdays excluding configured holidays. Approved unpaid leave reduces paid days. Monthly base, allowance and fixed deduction are prorated by paid days. Overtime uses completed attendance above the rule's standard minutes per shift day. Gross pay is base plus allowance plus overtime. Deductions include the prorated fixed deduction and a configurable percentage of gross, capped at gross. Amounts are stored in integer cents. The Python Decimal engine rounds each component half up. These rules model a synthetic demonstration.

A period advisory lock serializes run creation. The API reads one SQL snapshot of versioned rules, salary, attendance and approved leave. It sends that snapshot to FastAPI and saves all payslips in one transaction. The unique period constraint and stored inputs prevent duplicate payroll or changes to finalized totals after configuration has changed. Snapshot verification reruns the saved inputs and compares each pay component.

An overnight shift is assigned to the previous local date when a clock-in lands before that shift's end time. The shift time zone is validated against PostgreSQL time zones. Leave requests may span up to 91 days in one calendar year. Pending or approved overlaps are rejected. Paid approval checks the current balance while holding the employee lock.

## Integrations and deployment

Approved leave produces an iCalendar download. Documents use private, authenticated PostgreSQL-backed attachment storage with a 1 MiB limit. Mock payroll exports contain synthetic employee references and net cents only. Notifications are delivered in-app. External mail and object-storage providers remain optional deployment work.

Set up an authorized VM with Docker Compose and DNS, set real secrets and COOKIE_SECURE=true, and use the Caddy edge overlay. Keep PostgreSQL, Redis and FastAPI on the internal network. Store encrypted backups using an approved storage location and test restoration into a separate database. Use health endpoints, structured logs and request IDs to connect hosted monitoring.
