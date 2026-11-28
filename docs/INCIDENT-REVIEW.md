# PeopleCore incident review

- **Incorrect pay total** — compare the saved rule version, employed days, unpaid leave and overtime in the payslip snapshot. The leap-year fixture calculates 212,700 cents of net pay and verifies each attendance and payroll input. Corrections after finalization require a separately designed corrective run.
- **Duplicate payroll** — concurrent requests for February 2024 produce one run ID and one payslip per employee. Repeating the request after a salary change returns the original totals.
- **Attendance discrepancy** — inspect the employee's IANA time zone and shift before correcting punches. The test confirms a local midnight clock-in belongs to the preceding overnight work day.
- **Unauthorized salary or payslip access** — compare the actor's current role and employee record. The integration suite verifies denial for unrelated employees, HR and managers, and permits only authorized access.
- **Document exposure** — downloads require a current session and employee-level authorization. The test confirms employee and HR access and manager rejection.

- **Processing outage** — the regression points Express to an unavailable processing endpoint, verifies a 503 response and confirms no payroll run was written. A retry after recovery can create the run.
- **Failed scheduled job** — the regression marks a notification as exhausted, checks that the employee cannot retry it and verifies that HR can requeue it.
