from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Image, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

root = Path(__file__).resolve().parents[1]
output = root / "output/pdf/PeopleCore-HRMS-Submission.pdf"
output.parent.mkdir(parents=True, exist_ok=True)
ink = colors.HexColor("#112F30")
accent = colors.HexColor("#08675F")
light = colors.HexColor("#E0F2ED")
muted = colors.HexColor("#516D68")
body = ParagraphStyle("Body", fontName="Helvetica", fontSize=10, leading=14, spaceAfter=8, textColor=ink)
small = ParagraphStyle("Small", parent=body, fontSize=8.6, leading=11.3, spaceAfter=0)
heading = ParagraphStyle("Heading", parent=body, fontName="Helvetica-Bold", fontSize=17, leading=21, spaceBefore=11, spaceAfter=8)
title = ParagraphStyle("Title", parent=heading, fontSize=35, leading=39, spaceBefore=0, spaceAfter=11)
deck = ParagraphStyle("Deck", parent=body, fontSize=12, leading=17, textColor=muted, spaceAfter=16)
story = []

def add(text, style=body):
    story.append(Paragraph(text, style))

def table(data, widths):
    rows = [[Paragraph(("<b>" + escape(col) + "</b>") if index == 0 else escape(col), small)
             for col in row] for index, row in enumerate(data)]
    result = Table(rows, colWidths=widths, hAlign="LEFT", repeatRows=1)
    result.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BACKGROUND", (0, 0), (-1, 0), light),
        ("LINEBELOW", (0, 0), (-1, -1), 0.5, light),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story.extend([result, Spacer(1, 10)])

add("PeopleCore HRMS", title)
add("Employee operations, time off and reproducible payroll preparation", deck)
add("Project overview", heading)
add("PeopleCore supports employee onboarding and offboarding, departments, manager relationships, shifts, attendance, leave approvals, private documents and performance reviews. The payroll specialist prepares versioned monthly runs, verifies their snapshots and exports synthetic results.")
add("Local demonstration", heading)
add("Open <b>http://127.0.0.1:44080/</b>. The setup script generates a unique local demo password in the .env file.")
table([
    ["Role", "Account", "Review workflow"],
    ["Employee", "employee@peoplecore.test", "Clock in, request leave and see a personal payslip."],
    ["Manager", "manager@peoplecore.test", "Review direct reports, approve leave and correct attendance."],
    ["HR officer", "hr@peoplecore.test", "Manage people, documents, shifts and workforce reports."],
    ["Payroll specialist", "payroll@peoplecore.test", "Prepare payroll, verify a snapshot and download a mock CSV."],
    ["Administrator", "admin@peoplecore.test", "Manage departments, audit actions and retry failed notices."],
], [101, 148, 239])
add("Architecture", heading)
table([
    ["Service", "Responsibility"],
    ["Next.js and TanStack Query", "React and TypeScript interface with same-origin access."],
    ["Express and PostgreSQL", "Role checks, business transactions, personnel data and immutable payroll inputs and totals."],
    ["FastAPI and Pydantic", "Bounded workforce calculations and cent-based payroll using Decimal half-up rounding."],
    ["Notification worker", "PostgreSQL outbox with Redis and BullMQ dispatch in Compose."],
], [151, 337])
add("The README includes Windows setup, demo credentials, Docker commands and links to the architecture, ER diagram, OpenAPI and incident review.", small)

story.append(PageBreak())
add("Verification and evidence", heading)
table([
    ["Check", "Observed result"],
    ["Build and browser tests", "TypeScript and the Next.js build passed. Three Playwright tests covered HR, employee self-service on mobile, and payroll preparation."],
    ["PostgreSQL API workflow", "Passed duplicate-run prevention, snapshot recalculation, salary and document boundaries, overlap rejection, and overnight attendance."],
    ["Python tests", "Three tests passed for half-up rounding, invalid inputs, service authorization and analytics."],
    ["Backup restore", "Restored in a separate database and confirmed three seeded employees and the payroll rule version."],
], [145, 343])
add("Workforce dashboard", heading)
image_path = root / "docs/workforce-dashboard.png"
if image_path.exists():
    screenshot = Image(str(image_path), width=488, height=274.5)
    screenshot.hAlign = "LEFT"
    story.extend([screenshot, Spacer(1, 9)])
add("Capstone payroll drill", heading)
add("The February 2024 fixture used 21 working days, one unpaid day and 60 overtime minutes to produce net pay of 212,700 cents. Concurrent submissions returned one run ID. Verification recalculated the stored inputs and matched the original result after a salary change.")

story.append(PageBreak())
add("Assessment coverage", heading)
rows = [["#", "Assessment", "Evidence or remaining verification"]]
for line in (root / "README.md").read_text(encoding="utf-8").splitlines():
    if line.startswith("| ") and line[2:4].isdigit():
        rows.append([field.strip() for field in line.strip("|").split("|")])
table(rows, [28, 126, 334])
add("The project is available for local review. Hosted verification and provider integrations remain. The payroll export uses synthetic employee references and amounts.", small)

def frame(canvas, document):
    canvas.setFillColor(accent)
    canvas.rect(50, 788, 43, 2, fill=1, stroke=0)
    canvas.setFillColor(muted)
    canvas.setFont("Helvetica", 8)
    canvas.drawString(50, 801, "PEOPLECORE  /  PROJECT SUBMISSION")
    canvas.drawString(50, 34, "LOCAL REVIEW EDITION")
    canvas.drawRightString(545, 34, str(document.page))

document = SimpleDocTemplate(str(output), pagesize=A4, leftMargin=50, rightMargin=50,
                             topMargin=60, bottomMargin=54, title="PeopleCore HRMS Project Submission")
document.build(story, onFirstPage=frame, onLaterPages=frame)
