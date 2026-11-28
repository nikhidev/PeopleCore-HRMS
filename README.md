# PeopleCore HRMS

PeopleCore is a role-based workspace for employee records, onboarding and offboarding, attendance, shifts, leave approval, reviews, confidential payslips, and payroll preparation. It uses synthetic records and a mock payroll export.

**[Submission PDF](output/pdf/PeopleCore-HRMS-Submission.pdf)** · **[Architecture and ER diagrams](docs/ARCHITECTURE.md)** · **[API reference](docs/openapi.json)** · **[Assessment evidence](#assessment-evidence)**

![PeopleCore workforce dashboard](docs/workforce-dashboard.png)

## Key workflows

- Employee self-service for attendance, leave, private documents, and payslips.
- Manager and HR tools for approvals, shift corrections, onboarding, and workforce trends.
- Payroll preparation with versioned rules, reproducible monthly totals, and synthetic CSV exports.
- Administration for departments, audit history, and notification retries.

The application uses Next.js and TypeScript for the interface, Express and PostgreSQL for HR records, and FastAPI with Decimal rounding for payroll calculations. A repeated payroll submission returns the original saved run.

## Local review

Open [PeopleCore](http://127.0.0.1:44080/). The setup script generates a unique local demo password. Find the DEMO_PASSWORD value in your local .env file.

| Role | Account | What to try |
| --- | --- | --- |
| Employee | employee@peoplecore.test | Clock in or out, request leave, and open personal documents and payslips |
| Manager | manager@peoplecore.test | Review direct reports, correct attendance, approve leave, and record performance feedback |
| HR officer | hr@peoplecore.test | Manage onboarding, shifts, holidays and documents, and review workforce trends |
| Payroll specialist | payroll@peoplecore.test | Version rules, set salary components, prepare runs, verify snapshots and export a mock CSV |
| Administrator | admin@peoplecore.test | Manage departments, review audits, and retry failed notification jobs |

### Demonstrate the payroll safeguard

1. Sign in as the payroll specialist and open **Payroll**. Run payroll for a month covered by the seeded employee records, such as the current month.
2. Submit the same month again. The existing run is returned. Use **Verify snapshot** to independently recalculate the stored inputs and compare the result.
3. Download the mock export from **Payroll history**. It contains synthetic employee references and net amounts in cents.
4. Sign in as the employee and open **Payslips** to view that employee's own totals. A manager with access to operational records cannot read the employee's salary or payslips.

To try approvals, submit leave as the employee and approve it as the manager. The employee can then download the calendar entry and see the in-app notification.

## Run the application

Install Node.js 20.20+, PostgreSQL 16 tools, Python 3.12, and uv. Add their commands to PATH. From the project directory in PowerShell, run the commands below. The default ports are 44080 for Next.js, 44081 for Express, 44082 for FastAPI, and 55441 for the dedicated PostgreSQL instance.

```powershell
git clone https://github.com/nikhidev/PeopleCore-HRMS.git
Set-Location .\PeopleCore-HRMS
.\scripts\setup-local.ps1
.\scripts\start-local.ps1
```

Data and dependency caches are kept in the project directory. Stop the application processes with `.\scripts\stop-local.ps1`. For a manual setup, copy `.env.example` to `.env`, configure secrets and the database, install dependencies, then run `npm run migrate` and `npm run seed`.

The Docker configuration runs Next.js, Express, FastAPI, PostgreSQL, Redis and a BullMQ worker. Fill the Compose values in `.env`, run `docker compose up --build -d`, and seed the demo with `docker compose run --rm api node db/seed.mjs`. The Windows launcher uses the same outbox and a PostgreSQL poller.

## Test and verify

```powershell
npm.cmd run typecheck
.runtime\venv\Scripts\python.exe -m pytest -q python
npm.cmd run test:api
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD/.runtime/playwright"
npm.cmd exec playwright install chromium
node --env-file=.env node_modules/@playwright/test/cli.js test
npm.cmd run build
```

The API scenario needs the development database and FastAPI running. The browser tests also need the local web app and demo data. [Postman collection](docs/PeopleCore.postman_collection.json) · [Incident review](docs/INCIDENT-REVIEW.md)

The local review passed TypeScript, the production build, a PostgreSQL-backed API scenario, three pytest cases and three browser tests. The backup restore recovered all three seeded employees and the payroll rule. Local evidence is in `output/evidence/`.

## Assessment evidence

| # | Assessment | Evidence and remaining work |
| --- | --- | --- |
| 01 | HRMS frontend | Employee, manager, HR, payroll and administrator workspaces with role-scoped screens. |
| 02 | HRMS APIs | Employee lifecycle, departments, shifts, attendance, leave, reviews, files and payroll routes. |
| 03 | HR database | PostgreSQL migrations for reporting lines, leave balances, time records, salary, rules and payslip snapshots. |
| 04 | Data security | JWT sessions, refresh and revocation, employee and manager permissions, salary restrictions, auditable private files. |
| 05 | Payroll engine | FastAPI calculates proration, allowances, overtime, deductions and net pay using Decimal and explicit rounding. |
| 06 | Workforce analytics | Headcount, attendance, leave utilization, hiring and attrition using documented rules. |
| 07 | Attendance and leave | Overnight shifts, time zones, holidays, overlap checks, balance checks and corrections. Direct manager approval and HR fallback are supported. |
| 08 | Integrations | Calendar downloads, authenticated PostgreSQL file storage, in-app notices and synthetic payroll export. External mail and storage provider runs remain. |
| 09 | Docker HRMS stack | Database, API, UI, Python, Redis and worker definitions. Container runtime still needs verification. |
| 10 | Payroll governance | Versioned rules, immutable snapshots, audit history and PR checklist. Hosted reviews, branch protection and release evidence remain. |
| 11 | CI/CD | Workflow covers migration, tests, security audit and image builds. Hosted execution and deployment approvals remain. |
| 12 | Payroll testing | Rounding, leap year, overnight correction, overlapping leave, salary boundaries and replay verified locally. |
| 13 | API documentation | OpenAPI, Postman and generated FastAPI schema. |
| 14 | Secure deployment | HTTPS proxy config, private network and backup/restore scripts. A hosted VM, DNS, encrypted backup policy and monitoring remain. |
| 15 | Incident simulation | Reproduction notes and regression tests for duplicate runs, incorrect totals, overnight corrections and access. A hosted drill remains. |

Demo records are synthetic. The mock payroll export creates no payment instructions.
