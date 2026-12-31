from __future__ import annotations

from typing import Sequence

from app.services.pdf_parser import (
    clean_indian_amount,
    extract_rows_from_pdf_tables,
    parse_ephemeral_statement,
    try_parse_indian_date,
)


def _build_minimal_grid_pdf(table_rows: Sequence[Sequence[str]]) -> bytes:
    """
    Generates a valid 1-page PDF binary with vector grid borders and cell text
    so pdfplumber's real `page.extract_tables()` extracts the table end-to-end.
    """
    col_x = [30, 105, 290, 365, 435, 505, 575]
    top_y = 750
    row_h = 26
    num_rows = len(table_rows)

    def _esc(s: str) -> str:
        return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    ops: list[str] = ["0.5 w"]
    # Horizontal grid lines
    for r in range(num_rows + 1):
        y = top_y - r * row_h
        ops.append(f"{col_x[0]} {y} m {col_x[-1]} {y} l S")
    # Vertical grid lines
    bottom_y = top_y - num_rows * row_h
    for x in col_x:
        ops.append(f"{x} {top_y} m {x} {bottom_y} l S")

    # Cell text (supports '\n' multiline inside a single cell)
    for r_idx, row in enumerate(table_rows):
        cell_top = top_y - r_idx * row_h
        for c_idx, cell in enumerate(row[: len(col_x) - 1]):
            lines = str(cell).split("\n")
            for l_idx, line in enumerate(lines[:2]):
                tx = col_x[c_idx] + 4
                ty = cell_top - 11 - (l_idx * 10)
                ops.append(f"BT /F1 7 Tf {tx} {ty} Td ({_esc(line)}) Tj ET")

    stream_bytes = "\n".join(ops).encode("latin-1", errors="replace")

    objs: list[bytes] = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(stream_bytes)).encode("ascii") + b" >>\nstream\n" + stream_bytes + b"\nendstream",
    ]

    out = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = []
    for i, obj in enumerate(objs, start=1):
        offsets.append(len(out))
        out.extend(f"{i} 0 obj\n".encode("ascii"))
        out.extend(obj)
        out.extend(b"\nendobj\n")

    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for off in offsets:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(
        f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return bytes(out)


def test_hdfc_csv_headers_dd_mm_yyyy_and_preamble_summary_skip() -> None:
    hdfc_csv = (
        "HDFC BANK LIMITED - ACCOUNT STATEMENT\n"
        "Account Holder : Mr. Rohan Kulkarni, A/C 50100482910482\n"
        "\n"
        "Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n"
        "01/12/2026,NEFT CR-HDFC0000240-ACME TECH SALARY-A/C 50100482910482,UTR900001,01/12/2026,-,INR 65000.00,\"1,12,450.00\"\n"
        "05/12/2026,UPI-SWIGGY BUNDL-swiggy@okaxis-9876543210-Dinner,000043591122,05/12/2026,\"₹ 1,245.50\",,\"1,11,204.50\"\n"
        "08-12-2026,UPI/CR/RAHUL SPLIT/rahul@okhdfcbank/Goa trip,000043591123,08-12-2026, ,\"3,200.00\",\"1,14,404.50\"\n"
        "12-Dec-2026,UPI-AUTOPAY-CULTFIT-cultfit@okhdfcbank,000043591124,12-Dec-2026,\"1,799.00\",-,\"1,12,605.50\"\n"
        "15/12/26,UPI/DR/MYNTRA/myntra@okicici/FAILED DEBITED,000043591125,15/12/26,INR 2450.00,,\"1,10,155.50\"\n"
        "********,********,********,********,********,********,********\n"
        ",STATEMENT SUMMARY,,,\"5,494.50\",\"68,200.00\",\"1,10,155.50\"\n"
    ).encode("utf-8")

    parsed = parse_ephemeral_statement("HDFC_Acct_Statement.csv", hdfc_csv)
    assert parsed["temp_file_deleted"] is True
    assert parsed["rows_parsed"] == 5

    rows = parsed["rows"]
    assert rows[0]["txn_date"] == "2026-12-01"
    assert rows[0]["txn_type"] == "credit"
    assert rows[0]["amount"] == 65000.0
    assert rows[0]["is_salary"] is True
    assert "<ACCOUNT_MASKED>" in rows[0]["scrubbed_narration"]

    assert rows[1]["txn_date"] == "2026-12-05"
    assert rows[1]["txn_type"] == "debit"
    assert rows[1]["amount"] == 1245.50
    assert rows[1]["utr_reference"] == "000043591122"
    assert "<VPA_MASKED>" in rows[1]["scrubbed_narration"]
    assert "<PHONE_MASKED>" in rows[1]["scrubbed_narration"]

    assert rows[2]["txn_date"] == "2026-12-08"
    assert rows[2]["is_friend_transfer"] is True
    assert rows[2]["amount"] == 3200.0

    assert rows[3]["txn_date"] == "2026-12-12"
    assert rows[3]["is_autopay"] is True
    assert rows[3]["amount"] == 1799.0

    assert rows[4]["txn_date"] == "2026-12-15"
    assert rows[4]["status"] == "failed_debited"
    assert rows[4]["amount"] == 2450.0


def test_pdf_table_extraction_debit_credit_inr_multiline_and_repeating_headers() -> None:
    # 1. Verify end-to-end real PDF binary table extraction via pdfplumber page.extract_tables()
    pdf_table = [
        ["Txn Date", "Transaction Particulars", "UTR / Ref", "Debit (INR)", "Credit (INR)", "Closing Balance"],
        ["02/12/2026", "NEFT CR SALARY\nACME INDIA PVT LTD", "UTR778801", "-", "INR 65,000.00", "85,000.00"],
        ["06/12/2026", "UPI/DR/ZEPTO KIRANA\nzepto@ybl/Groceries", "UTR778802", "INR 540.75", "-", "84,459.25"],
        ["09-Dec-2026", "UPI/DR/SWIGGY\nswiggy@okaxis", "UTR778803", "385.00", "", "84,074.25"],
    ]
    pdf_bytes = _build_minimal_grid_pdf(pdf_table)
    parsed_pdf = parse_ephemeral_statement("sbi_statement.pdf", pdf_bytes)

    assert parsed_pdf["temp_file_deleted"] is True
    assert parsed_pdf["rows_parsed"] == 3
    r0, r1, r2 = parsed_pdf["rows"]
    assert r0["txn_date"] == "2026-12-02"
    assert r0["txn_type"] == "credit"
    assert r0["amount"] == 65000.0
    assert r1["txn_date"] == "2026-12-06"
    assert r1["txn_type"] == "debit"
    assert r1["amount"] == 540.75
    assert "<VPA_MASKED>" in r1["scrubbed_narration"]
    assert r2["txn_date"] == "2026-12-09"
    assert r2["amount"] == 385.0

    # 2. Verify multi-page repeating headers + page-2 headerless continuation + multiline cells
    multi_page_tables = [
        [
            ["Transaction Date", "Details", "Chq/Ref", "Debit (INR)", "Credit (INR)", "Balance"],
            ["10/12/2026", "UPI/DR/BLINKIT\nMilk & snacks", "REF001", "₹ 620.00", "-", "50,000.00"],
        ],
        [
            # Page 2 repeats header row mid-stream and also has summary row at bottom
            ["Transaction Date", "Details", "Chq/Ref", "Debit (INR)", "Credit (INR)", "Balance"],
            ["14-12-2026", "UPI/CR/PRIYA SPLIT\npriya@ybl", "REF002", "-", "₹ 1,500.00", "51,500.00"],
            ["", "Closing Balance", "", "", "", "51,500.00"],
        ],
        [
            # Page 3 continues table without repeating header
            ["2026-12-18", "UPI/DR/UBER INDIA\nAirport Ride", "REF003", "INR 480.00", "", "51,020.00"],
        ],
    ]
    extracted = extract_rows_from_pdf_tables(multi_page_tables)
    assert len(extracted) == 3
    assert [r["amount"] for r in extracted] == [620.0, 1500.0, 480.0]
    assert [r["txn_type"] for r in extracted] == ["debit", "credit", "debit"]


def test_date_and_amount_cleaning_helpers() -> None:
    assert try_parse_indian_date(" 31/12/2026 ") == "2026-12-31"
    assert try_parse_indian_date("31-12-2026") == "2026-12-31"
    assert try_parse_indian_date("31/12/26") == "2026-12-31"
    assert try_parse_indian_date("31-Dec-2026") == "2026-12-31"
    assert try_parse_indian_date("2026-12-31") == "2026-12-31"
    assert try_parse_indian_date("Narration") is None
    assert try_parse_indian_date("") is None

    assert clean_indian_amount("₹ 1,25,450.75") == 125450.75
    assert clean_indian_amount("INR 2,450.00") == 2450.0
    assert clean_indian_amount("-") == 0.0
    assert clean_indian_amount("  ") == 0.0


def _build_borderless_pdf(table_rows: Sequence[Sequence[str]]) -> bytes:
    """
    Generates a valid 1-page borderless Indian bank PDF with HORIZONTAL dividers only
    (no vertical grid lines) — matching real HDFC/ICICI/SBI statements.
    """
    col_x = [30, 95, 295, 375, 445, 515]
    top_y = 740
    row_h = 26

    def _esc(s: str) -> str:
        return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    ops: list[str] = ["0.5 w"]
    # Horizontal dividers ONLY — zero vertical lines
    for r in range(len(table_rows) + 1):
        y = top_y - r * row_h
        ops.append(f"30 {y} m 585 {y} l S")

    for r_idx, row in enumerate(table_rows):
        cell_top = top_y - r_idx * row_h
        for c_idx, cell in enumerate(row[: len(col_x)]):
            lines = str(cell).split("\n")
            for l_idx, line in enumerate(lines[:2]):
                tx = col_x[c_idx] + 2
                ty = cell_top - 11 - (l_idx * 10)
                ops.append(f"BT /F1 7 Tf {tx} {ty} Td ({_esc(line)}) Tj ET")

    stream_bytes = "\n".join(ops).encode("latin-1", errors="replace")
    objs: list[bytes] = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(stream_bytes)).encode("ascii") + b" >>\nstream\n" + stream_bytes + b"\nendstream",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = []
    for i, obj in enumerate(objs, start=1):
        offsets.append(len(out))
        out.extend(f"{i} 0 obj\n".encode("ascii"))
        out.extend(obj)
        out.extend(b"\nendobj\n")
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for off in offsets:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(
        f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return bytes(out)


def test_borderless_pdf_horizontal_dividers_only_parses_exact_amounts() -> None:
    borderless_rows = [
        ["Date", "Narration", "Ref. No.", "Debit (INR)", "Credit (INR)", "Balance"],
        ["01/10/2026", "NEFT CR-ACME TECH SOLUTIONS-SALARY OCT", "NEFT261001", "", "65,000.00", "89,500.00"],
        ["02/10/2026", "UPI/DR/LANDLORD RAJESH/FLAT RENT OCT", "427510001122", "15,000.00", "", "74,500.00"],
        ["03/10/2026", "UPI/DR/AIRTEL FIBER/BROADBAND", "427610002233", "999.00", "", "73,501.00"],
        ["05/10/2026", "UPI/CR/ROHIT SHARMA/FLAT RENT\nSPLIT", "427810003344", "", "4,500.00", "78,001.00"],
    ]
    pdf_bytes = _build_borderless_pdf(borderless_rows)
    parsed = parse_ephemeral_statement("borderless_hdfc.pdf", pdf_bytes)

    assert parsed["temp_file_deleted"] is True
    assert parsed["rows_parsed"] == 4
    rows = parsed["rows"]
    assert [(r["txn_date"], r["txn_type"], r["amount"]) for r in rows] == [
        ("2026-10-01", "credit", 65000.0),
        ("2026-10-02", "debit", 15000.0),
        ("2026-10-03", "debit", 999.0),
        ("2026-10-05", "credit", 4500.0),
    ]
    assert rows[0]["is_salary"] is True
    assert rows[3]["is_friend_transfer"] is True


def test_upload_uses_latest_closing_balance_and_flags_circular241_dispute() -> None:
    import io
    from fastapi.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    hdfc_csv = (
        "Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n"
        "01/10/2026,NEFT CR-ACME TECH SOLUTIONS PVT LTD-SALARY OCT,NEFT261001001,01/10/2026,,65000.00,89500.00\n"
        "18/12/2026,UPI/DR/435210099887/MYNTRA/FAILED TXN NOT REVERSED,435210099887,18/12/2026,2450.00,,152009.00\n"
        "29/12/2026,UPI/DR/436210027788/SWIGGY/swiggy@axisbank/DINNER,436210027788,29/12/2026,385.00,,151624.00\n"
    ).encode("utf-8")

    resp = client.post(
        "/api/ledger/upload",
        data={"user_id": "test_qa_closing_bal", "exp_a_variant": "treatment_reveal"},
        files={"file": ("hdfc_qa.csv", io.BytesIO(hdfc_csv), "application/vnd.ms-excel")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["safe_to_spend"]["liquid_cash"] == 151624.0
    assert len(body["failed_upi_debits"]) == 1
    assert body["failed_upi_debits"][0]["merchant_normalized"] == "Myntra"
    assert body["failed_upi_debits"][0]["amount"] == 2450.0


