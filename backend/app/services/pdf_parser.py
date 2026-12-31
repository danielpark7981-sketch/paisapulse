from __future__ import annotations

import csv
import io
import logging
import os
import re
import tempfile
import traceback
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Sequence

from app.services.pii_scrubber import scrub_text

logger = logging.getLogger("paisapulse.parser")
if not logger.handlers:
    _h = logging.StreamHandler()
    _h.setFormatter(logging.Formatter("%(levelname)s [parser] %(message)s"))
    logger.addHandler(_h)
logger.setLevel(logging.INFO)


# Supported Indian bank statement date formats
DATE_FORMATS = (
    "%d/%m/%Y",
    "%d-%m-%Y",
    "%d/%m/%y",
    "%d-%m-%y",
    "%d-%b-%Y",
    "%d %b %Y",
    "%d/%b/%Y",
    "%d-%b-%y",
    "%d %b %y",
    "%Y-%m-%d",
    "%Y/%m/%d",
)

# Fallback line regex when a PDF has no extractable grid/whitespace tables
PDF_LINE_RE = re.compile(
    r"(?P<date>\d{2}[/-](?:\d{2}|[A-Za-z]{3})[/-]\d{2,4}|\d{4}[/-]\d{2}[/-]\d{2})\s+"
    r"(?P<desc>.+?)\s+"
    r"(?:(?:INR|Rs\.?|₹)\s*)?(?P<amount>[\d,]+\.\d{1,2})\s*"
    r"(?P<type>DR|CR|DEBIT|CREDIT)?(?:\s+(?:(?:INR|Rs\.?|₹)\s*)?[\d,]+\.\d{1,2}(?:\s*(?:DR|CR))?)?$",
    re.IGNORECASE,
)

SUMMARY_SKIP_KEYWORDS = (
    "opening balance",
    "closing balance",
    "statement summary",
    "transaction total",
    "total debits",
    "total credits",
    "brought forward",
    "carried forward",
    "generated on",
    "end of statement",
    "synthetic test statement",
    "page ",
)

# Inter / Chromium tabular-numeral (tnum) Private Use Area glyph map found in modern PDF bank exports
PUA_NUMERAL_TABLE = str.maketrans(
    {
        "\ue071": "0",
        "\ue072": "1",
        "\ue073": "2",
        "\ue074": "3",
        "\ue075": "4",
        "\ue076": "5",
        "\ue077": "6",
        "\ue078": "7",
        "\ue079": "8",
        "\ue07a": "9",
        "\ue093": ",",
        "\ue094": ".",
    }
)

DATE_LINE_START_RE = re.compile(
    r"^(?P<date>\d{2}[/-](?:\d{2}|[A-Za-z]{3})[/-]\d{2,4}|\d{4}[/-]\d{2}[/-]\d{2})\b\s*(?P<rest>.*)$"
)
MONEY_TOKEN_RE = re.compile(r"(?:(?:INR|Rs\.?|₹)\s*)?(?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2}", re.IGNORECASE)
OPENING_BAL_RE = re.compile(
    r"opening\s+balance[^\d\r\n]{0,40}(?:(?:INR|Rs\.?|₹)\s*)?(?P<amt>[\d,]+\.\d{2})",
    re.IGNORECASE,
)


def normalize_pdf_glyphs(text: str) -> str:
    """Translates PUA tabular-numeral glyphs (e.g. Inter tnum U+E071..U+E07A, U+E094) to ASCII digits/dot."""
    return text.translate(PUA_NUMERAL_TABLE) if text else ""

WORD_DR_RE = re.compile(r"(?:^|[\s(/._-])dr(?:$|[\s)/._-])", re.IGNORECASE)
WORD_CR_RE = re.compile(r"(?:^|[\s(/._-])cr(?:$|[\s)/._-])", re.IGNORECASE)
CURRENCY_STRIP_RE = re.compile(r"(?:INR|Rs\.?|₹|,|\s)", re.IGNORECASE)
TRAILING_CR_DR_RE = re.compile(r"\(?\b(CR|DR|CREDIT|DEBIT)\b\)?", re.IGNORECASE)


def _collapse_cell(val: Any) -> str:
    if val is None:
        return ""
    return re.sub(r"\s+", " ", normalize_pdf_glyphs(str(val))).strip()


def try_parse_indian_date(raw: Any) -> str | None:
    """
    Parses multi-format Indian bank dates into ISO YYYY-MM-DD.
    Returns None for headers, blank cells, separator lines, or summary rows.
    """
    cleaned = _collapse_cell(raw)
    if not cleaned:
        return None

    # Try full string first (handles "15 Dec 2026"), then date-prefix token (handles "15/12/2026 14:22:10")
    candidates = [cleaned]
    first_token = cleaned.split(" ")[0].strip(",;")
    if first_token and first_token != cleaned:
        candidates.append(first_token)

    for candidate in candidates:
        for fmt in DATE_FORMATS:
            try:
                return datetime.strptime(candidate, fmt).date().isoformat()
            except ValueError:
                continue
    return None


def clean_indian_amount(raw: Any) -> float:
    """
    Strips commas, INR, ₹, Rs., Cr/Dr suffixes, and whitespace before float conversion.
    Treats empty strings, '-', '--', 'NA', 'NIL' as 0.0.
    """
    if raw is None:
        return 0.0
    if isinstance(raw, (int, float)):
        return round(abs(float(raw)), 2)

    text = _collapse_cell(raw)
    if not text or text.upper() in {"-", "--", "---", "NA", "N/A", "NIL", "NULL", "."}:
        return 0.0

    # Remove trailing/inline Cr/Dr markers and currency symbols/commas
    without_markers = TRAILING_CR_DR_RE.sub("", text)
    cleaned = CURRENCY_STRIP_RE.sub("", without_markers)
    # Handle accounting parentheses e.g. "(1,250.00)"
    if cleaned.startswith("(") and cleaned.endswith(")"):
        cleaned = cleaned[1:-1].strip()
    if not cleaned or cleaned in {"-", ".", "+"}:
        return 0.0

    try:
        return round(abs(float(cleaned)), 2)
    except ValueError:
        # Final fallback if stray characters surround a single decimal number
        m = re.search(r"\d+(?:\.\d+)?", cleaned)
        return round(float(m.group(0)), 2) if m else 0.0


def map_statement_columns(headers: Sequence[Any]) -> dict[str, int] | None:
    """
    Case-insensitive flexible substring column mapper for Indian bank statements
    (HDFC, SBI, ICICI, Axis, Kotak, Yes Bank, IDFC):
      - Date: 'date', 'txn date', 'value dt', 'transaction date'
      - Narration: 'narration', 'description', 'particulars', 'remarks', 'details'
      - Debit: 'withdrawal', 'debit', 'dr'
      - Credit: 'deposit', 'credit', 'cr'
      - Balance: 'closing balance', 'balance'
      - Reference: 'ref', 'chq', 'utr'
    """
    norm_headers = [_collapse_cell(h).lower() for h in headers]
    if not any(norm_headers):
        return None

    col_map: dict[str, int] = {}

    # 1. Balance first so "Closing Balance" is never confused with amount/credit
    for idx, h in enumerate(norm_headers):
        if "closing balance" in h or "balance" in h:
            col_map.setdefault("balance", idx)

    # 2. Primary Date & fallback Value Date
    for idx, h in enumerate(norm_headers):
        if any(k in h for k in ("txn date", "transaction date", "tran date", "posting date")) or h == "date":
            col_map.setdefault("date", idx)
        elif "value dt" in h or "value date" in h:
            col_map.setdefault("value_date", idx)
        elif "date" in h:
            col_map.setdefault("date", idx)
    if "date" not in col_map and "value_date" in col_map:
        col_map["date"] = col_map["value_date"]

    # 3. Narration / Description
    for idx, h in enumerate(norm_headers):
        if idx == col_map.get("date") or idx == col_map.get("value_date"):
            continue
        if any(k in h for k in ("narration", "description", "particulars", "remarks", "details")):
            col_map.setdefault("narration", idx)
            break

    # 4. Reference / Chq / UTR
    for idx, h in enumerate(norm_headers):
        if idx in col_map.values():
            continue
        if any(k in h for k in ("utr", "chq", "ref")):
            col_map.setdefault("reference", idx)
            break

    # 5. Debit & Credit (avoiding 'dr' in 'address' or 'cr' in 'description')
    # Also detect combined "Dr / Cr" type indicator columns (e.g. "Dr/Cr", "Cr/Dr", "Txn Type")
    for idx, h in enumerate(norm_headers):
        if idx in (col_map.get("date"), col_map.get("value_date"), col_map.get("narration"), col_map.get("balance"), col_map.get("reference")):
            continue
        is_combined_type = ("dr" in h and "cr" in h) or ("debit" in h and "credit" in h) or h in {"type", "txn_type", "txn type", "d/c"}
        if is_combined_type:
            col_map.setdefault("txn_type", idx)
            continue
        if "withdrawal" in h or "debit" in h or (WORD_DR_RE.search(f" {h} ") and "address" not in h):
            col_map.setdefault("debit", idx)
            continue
        if "deposit" in h or "credit" in h or (WORD_CR_RE.search(f" {h} ") and "description" not in h):
            col_map.setdefault("credit", idx)
            continue
        if "amount" in h or "amt" in h:
            col_map.setdefault("amount", idx)

    has_date = "date" in col_map
    has_narration = "narration" in col_map
    has_money = any(k in col_map for k in ("debit", "credit", "amount"))
    if has_date and has_narration and has_money:
        return col_map
    return None


def _extract_merchant(narration: str) -> str:
    parts = [p.strip() for p in re.split(r"[/|-]", narration) if p.strip()]
    skip = {"UPI", "DR", "CR", "NEFT", "IMPS", "RTGS", "AUTOPAY", "MANDATE", "UPI-AUTOPAY", "ACH", "POS"}
    for part in parts:
        upper = part.upper()
        if upper in skip or re.fullmatch(r"\d+", part) or "@" in part or "<" in part:
            continue
        if len(part) >= 3:
            return part[:48]
    return narration[:48] or "UNKNOWN MERCHANT"


def _detect_flags(narration: str, txn_type: str) -> tuple[bool, bool, bool, str]:
    upper = narration.upper()
    is_salary = txn_type == "credit" and any(k in upper for k in ("SALARY", "PAYROLL", "NEFT CR", "SAL CR"))
    is_friend = txn_type == "credit" and not is_salary and any(
        k in upper for k in ("SPLIT", "FRIEND", "DINNER", "TRIP", "UPI/CR", "UPI-CR")
    )
    is_autopay = any(k in upper for k in ("AUTOPAY", "MANDATE", "SI-", "STANDING INST", "AUTO RENEWAL", "ACH D"))
    is_failed_dispute = txn_type == "debit" and any(
        k in upper for k in ("FAILED", "NOT REVERSED", "REVERSAL PENDING", "DISPUTE")
    )
    status = "failed_debited" if is_failed_dispute else "success"
    return is_salary, is_friend, is_autopay, status


def _get_cell(row: Sequence[Any], idx: int | None) -> str:
    if idx is None or idx < 0 or idx >= len(row):
        return ""
    return _collapse_cell(row[idx])


def _row_to_transaction(
    row: Sequence[Any],
    col_map: dict[str, int],
    prefix: str,
    seq_num: int,
) -> dict[str, Any] | None:
    iso_date = try_parse_indian_date(_get_cell(row, col_map.get("date")))
    if not iso_date and "value_date" in col_map:
        iso_date = try_parse_indian_date(_get_cell(row, col_map.get("value_date")))
    if not iso_date:
        # Automatically skips repeated headers, separator rows, and summary footers
        return None

    narration = _get_cell(row, col_map.get("narration"))
    if not narration:
        return None
    lower_narr = narration.lower()
    if any(skip_kw in lower_narr for skip_kw in SUMMARY_SKIP_KEYWORDS) and len(lower_narr) < 40:
        return None

    debit = clean_indian_amount(_get_cell(row, col_map.get("debit")))
    credit = clean_indian_amount(_get_cell(row, col_map.get("credit")))
    raw_single_amt = _get_cell(row, col_map.get("amount"))
    single_amt = clean_indian_amount(raw_single_amt)

    if debit > 0 and credit == 0:
        amount, txn_type = debit, "debit"
    elif credit > 0 and debit == 0:
        amount, txn_type = credit, "credit"
    elif debit > 0 and credit > 0:
        # Rare malformed row where one side is 0.00 parsed cleanly and the other > 0; pick larger
        if debit >= credit:
            amount, txn_type = debit, "debit"
        else:
            amount, txn_type = credit, "credit"
    elif single_amt > 0:
        type_hint = _get_cell(row, col_map.get("txn_type")).lower()
        inline_match = TRAILING_CR_DR_RE.search(raw_single_amt)
        inline_hint = inline_match.group(1).lower() if inline_match else ""
        combined_hint = type_hint or inline_hint
        txn_type = "credit" if combined_hint in {"cr", "credit", "c"} else "debit"
        amount = single_amt
    else:
        return None

    raw_ref = _get_cell(row, col_map.get("reference"))
    utr_ref = raw_ref if (raw_ref and raw_ref not in {"-", "--", "0"}) else f"UTR{uuid.uuid4().hex[:10].upper()}"

    raw_balance = _get_cell(row, col_map.get("balance"))
    closing_balance: float | None = None
    if raw_balance and raw_balance.upper() not in {"-", "--", "---", "NA", "N/A", "NIL"}:
        if re.search(r"\d", raw_balance):
            closing_balance = clean_indian_amount(raw_balance)

    scrubbed = scrub_text(narration)
    is_salary, is_friend, is_autopay, status = _detect_flags(narration, txn_type)
    merchant_raw = _extract_merchant(scrubbed.scrubbed_text)

    return {
        "txn_id": f"{prefix}_{uuid.uuid4().hex[:8]}_{seq_num}",
        "txn_date": iso_date,
        "scrubbed_narration": scrubbed.scrubbed_text,
        "merchant_raw": merchant_raw,
        "merchant_normalized": merchant_raw,
        "category": "Uncategorized",
        "amount": amount,
        "txn_type": txn_type,
        "channel": "AUTOPAY" if is_autopay else ("UPI" if "UPI" in narration.upper() else "BANK"),
        "status": status,
        "is_friend_transfer": is_friend,
        "is_salary": is_salary,
        "is_autopay": is_autopay,
        "utr_reference": utr_ref,
        "closing_balance": closing_balance,
        "pii_tokens_masked": scrubbed.tokens_masked,
        "injections_blocked": scrubbed.injections_blocked,
    }


def _parse_table_matrix(
    matrix: Sequence[Sequence[Any]],
    prefix: str,
    inherited_col_map: dict[str, int] | None = None,
    inherited_col_count: int | None = None,
) -> tuple[list[dict[str, Any]], dict[str, int] | None, int | None]:
    """
    Scans a 2D row matrix (from CSV or pdfplumber table) for a header row
    (allowing preamble metadata rows above the header and repeating headers mid-table),
    and extracts all valid transaction rows.
    """
    rows: list[dict[str, Any]] = []
    active_map = inherited_col_map
    active_width = inherited_col_count

    for idx, raw_row in enumerate(matrix, start=1):
        if not raw_row or not any(_collapse_cell(c) for c in raw_row):
            continue

        # Check if this row is a header (or repeated header on page 2+)
        candidate_map = map_statement_columns(raw_row)
        if candidate_map is not None:
            active_map = candidate_map
            active_width = len(raw_row)
            continue

        if active_map is None:
            continue

        # If a subsequent PDF table has a completely different column count (e.g. 2-col summary box), skip it
        if active_width is not None and abs(len(raw_row) - active_width) > 2:
            continue

        txn = _row_to_transaction(raw_row, active_map, prefix=prefix, seq_num=idx)
        if txn is not None:
            rows.append(txn)

    return rows, active_map, active_width


def decode_statement_bytes(content: bytes) -> str:
    """Decodes bank CSV bytes: UTF-16 (Excel 'Unicode Text'), UTF-8 with/without BOM, then cp1252."""
    if content.startswith((b"\xff\xfe", b"\xfe\xff")):
        return content.decode("utf-16")
    # UTF-16 without BOM: many NUL bytes
    if content[:200].count(b"\x00") > 20:
        try:
            return content.decode("utf-16-le")
        except UnicodeDecodeError:
            pass
    try:
        return content.decode("utf-8-sig")
    except UnicodeDecodeError:
        return content.decode("cp1252", errors="replace")


def parse_csv_bytes(content: bytes) -> list[dict[str, Any]]:
    text = decode_statement_bytes(content).replace("\x00", "")
    lines = text.splitlines()
    # Excel sometimes prepends a 'sep=,' hint line
    if lines and lines[0].strip().lower().startswith("sep="):
        lines = lines[1:]
    text = "\n".join(lines)

    # Support comma, tab, or semicolon delimited bank exports
    sample = "\n".join(lines[:25])
    delimiter = ","
    if sample.count("\t") > sample.count(","):
        delimiter = "\t"
    elif sample.count(";") > sample.count(","):
        delimiter = ";"

    matrix = list(csv.reader(io.StringIO(text), delimiter=delimiter))
    header_row = next((r for r in matrix if map_statement_columns(r) is not None), None)
    if header_row is None:
        logger.warning(
            "CSV: no recognizable header row (delimiter=%r). First rows: %s",
            delimiter,
            [r for r in matrix[:5]],
        )
    else:
        logger.info(
            "CSV: detected headers=%s -> column map=%s",
            [_collapse_cell(h) for h in header_row],
            map_statement_columns(header_row),
        )

    rows, _, _ = _parse_table_matrix(matrix, prefix="UP")
    logger.info("CSV: parsed %d transaction rows from %d raw rows", len(rows), len(matrix))
    return rows


def extract_rows_from_pdf_tables(tables_across_pages: Sequence[Sequence[Sequence[Any]]]) -> list[dict[str, Any]]:
    """
    Processes tables extracted across all pages of a PDF statement,
    preserving column mapping across page breaks and handling repeating headers & multiline cells.
    """
    all_rows: list[dict[str, Any]] = []
    carried_map: dict[str, int] | None = None
    carried_width: int | None = None

    for table in tables_across_pages:
        if not table:
            continue
        parsed_rows, carried_map, carried_width = _parse_table_matrix(
            table,
            prefix="PDF",
            inherited_col_map=carried_map,
            inherited_col_count=carried_width,
        )
        all_rows.extend(parsed_rows)
    return all_rows


def _is_footer_or_header_line(line: str) -> bool:
    lower = line.strip().lower()
    if not lower:
        return True
    if re.match(r"^page\s+\d+\s+of\s+\d+", lower):
        return True
    if any(
        k in lower
        for k in (
            "opening balance",
            "total debits",
            "total credits",
            "closing balance",
            "statement summary",
            "synthetic test statement",
            "end of statement",
            "statement period",
            "account holder",
            "savings account statement",
            "phone / email",
            "pan / ifsc",
        )
    ):
        return True
    # Repeated column header line
    if "narration" in lower and ("debit" in lower or "withdrawal" in lower or "balance" in lower):
        return True
    return False


def _parse_pdf_text_lines(text_lines: Sequence[str]) -> list[dict[str, Any]]:
    """
    Strategy C (Line-by-line text fallback for borderless Indian bank PDFs):
    1. Scans every line starting with a date (^DD/MM/YYYY etc.).
    2. Joins wrapped continuation lines until the next date or footer line.
    3. Extracts trailing numeric columns (Debit, Credit, Balance) and compares
       consecutive Balance values to deterministically classify debit vs credit.
    """
    normalized_lines = [_collapse_cell(line) for line in text_lines]
    full_text = "\n".join(normalized_lines)

    # Detect Opening Balance if printed anywhere in the statement (helps classify row 1)
    prev_balance: float | None = None
    ob_match = OPENING_BAL_RE.search(full_text)
    if ob_match:
        prev_balance = clean_indian_amount(ob_match.group("amt"))
    else:
        # Handle 2-line summary block: "Opening Balance Total Debits ..." / "INR 24,500.00 ..."
        for i, ln in enumerate(normalized_lines[:-1]):
            if "opening balance" in ln.lower() and "closing balance" in ln.lower():
                nums = MONEY_TOKEN_RE.findall(normalized_lines[i + 1])
                if nums:
                    prev_balance = clean_indian_amount(nums[0])
                break

    # Step 1: Group date-led lines with any wrapped continuation lines
    grouped: list[tuple[str, str]] = []
    cur_date: str | None = None
    cur_body: list[str] = []

    for line in normalized_lines:
        if not line:
            continue
        m_date = DATE_LINE_START_RE.match(line)
        if m_date:
            parsed_iso = try_parse_indian_date(m_date.group("date"))
            rest = m_date.group("rest").strip()
            # Skip date-range banner lines like "01/10/2026 to 30/12/2026"
            if parsed_iso and not rest.lower().startswith("to "):
                if cur_date is not None:
                    grouped.append((cur_date, " ".join(cur_body).strip()))
                cur_date = parsed_iso
                cur_body = [rest] if rest else []
                continue

        if _is_footer_or_header_line(line):
            if cur_date is not None:
                grouped.append((cur_date, " ".join(cur_body).strip()))
                cur_date = None
                cur_body = []
            continue

        if cur_date is not None:
            cur_body.append(line)

    if cur_date is not None:
        grouped.append((cur_date, " ".join(cur_body).strip()))

    # Step 2: Parse trailing numeric columns + balance-delta debit/credit detection
    rows: list[dict[str, Any]] = []
    for idx, (iso_date, body) in enumerate(grouped, start=1):
        matches = list(MONEY_TOKEN_RE.finditer(body))
        if not matches:
            continue

        # Take up to the last 3 money tokens (Debit, Credit, Balance) or 2 (Amount, Balance) or 1 (Amount)
        tail_matches = matches[-3:] if len(matches) >= 3 else matches
        first_money_start = tail_matches[0].start()
        prefix_text = body[:first_money_start].strip()
        suffix_text = body[tail_matches[-1].end() :].strip()
        # Any wrapped continuation text appended after the money columns belongs to narration
        if suffix_text and not re.fullmatch(r"(?:DR|CR|DEBIT|CREDIT)", suffix_text, re.IGNORECASE):
            prefix_text = f"{prefix_text} {suffix_text}".strip()

        vals = [clean_indian_amount(m.group(0)) for m in tail_matches]
        txn_type: str | None = None
        amount = 0.0
        curr_balance: float | None = None

        if len(vals) >= 3:
            # Explicit Debit, Credit, Balance columns
            debit_v, credit_v, curr_balance = vals[-3], vals[-2], vals[-1]
            if debit_v > 0 and credit_v == 0:
                amount, txn_type = debit_v, "debit"
            elif credit_v > 0 and debit_v == 0:
                amount, txn_type = credit_v, "credit"
            elif prev_balance is not None:
                if abs((prev_balance + credit_v) - curr_balance) < 1.0:
                    amount, txn_type = credit_v, "credit"
                else:
                    amount, txn_type = debit_v, "debit"
            else:
                amount, txn_type = max(debit_v, credit_v), ("credit" if credit_v > debit_v else "debit")
        elif len(vals) == 2:
            amount, curr_balance = vals[0], vals[1]
            if prev_balance is not None:
                if abs((prev_balance + amount) - curr_balance) < 1.0:
                    txn_type = "credit"
                elif abs((prev_balance - amount) - curr_balance) < 1.0:
                    txn_type = "debit"
                else:
                    txn_type = "credit" if curr_balance > prev_balance else "debit"
        else:
            amount = vals[0]

        if amount <= 0:
            if curr_balance is not None:
                prev_balance = curr_balance
            continue

        # Fallback debit/credit inference when no prior balance was available
        if txn_type is None:
            upper_body = f"{prefix_text} {suffix_text}".upper()
            if any(k in upper_body for k in ("NEFT CR", "IMPS CR", "UPI/CR", "UPI-CR", "SALARY", " CR ", "CREDIT")):
                txn_type = "credit"
            else:
                txn_type = "debit"

        if curr_balance is not None:
            prev_balance = curr_balance

        # Extract trailing Ref/UTR token from prefix_text if present (e.g. NEFT261001001, 427510001122, AP261010001)
        utr_ref = f"UTR{uuid.uuid4().hex[:10].upper()}"
        narration = prefix_text
        ref_match = re.search(r"\b([A-Z]{0,6}\d{7,18})\b\s*$", narration)
        if ref_match:
            utr_ref = ref_match.group(1)
            narration = narration[: ref_match.start()].strip()

        if not narration:
            continue

        scrubbed = scrub_text(narration)
        is_salary, is_friend, is_autopay, status = _detect_flags(narration, txn_type)
        merchant_raw = _extract_merchant(scrubbed.scrubbed_text)
        rows.append(
            {
                "txn_id": f"PDF_{uuid.uuid4().hex[:8]}_{idx}",
                "txn_date": iso_date,
                "scrubbed_narration": scrubbed.scrubbed_text,
                "merchant_raw": merchant_raw,
                "merchant_normalized": merchant_raw,
                "category": "Uncategorized",
                "amount": amount,
                "txn_type": txn_type,
                "channel": "AUTOPAY" if is_autopay else ("UPI" if "UPI" in narration.upper() else "BANK"),
                "status": status,
                "is_friend_transfer": is_friend,
                "is_salary": is_salary,
                "is_autopay": is_autopay,
                "utr_reference": utr_ref,
                "closing_balance": curr_balance,
                "pii_tokens_masked": scrubbed.tokens_masked,
                "injections_blocked": scrubbed.injections_blocked,
            }
        )
    return rows


def parse_pdf_bytes(content: bytes, filename: str = "statement.pdf") -> list[dict[str, Any]]:
    """
    Strictly in-memory 3-Strategy Indian Bank PDF Parser (zero disk writes):
      - Strategy A: pdfplumber page.extract_tables()
      - Strategy B: pdfplumber page.extract_tables({"vertical_strategy": "text", "horizontal_strategy": "lines"})
      - Strategy C: pdfplumber page.extract_text(layout=False) line-by-line + pypdf fallback
    """
    strat_a_tables: list[list[list[str | None]]] = []
    strat_b_tables: list[list[list[str | None]]] = []
    text_lines: list[str] = []

    try:
        import pdfplumber

        with pdfplumber.open(io.BytesIO(content)) as pdf:
            for page in pdf.pages:
                a_tables = page.extract_tables() or []
                strat_a_tables.extend(a_tables)

                b_tables = (
                    page.extract_tables(
                        {"vertical_strategy": "text", "horizontal_strategy": "lines"}
                    )
                    or []
                )
                strat_b_tables.extend(b_tables)

                extracted_text = page.extract_text(layout=False) or ""
                if extracted_text:
                    text_lines.extend(extracted_text.splitlines())
    except Exception:
        logger.warning("pdfplumber failed for %s; falling back to pypdf:\n%s", filename, traceback.format_exc())

    rows_a = extract_rows_from_pdf_tables(strat_a_tables) if strat_a_tables else []
    rows_b = extract_rows_from_pdf_tables(strat_b_tables) if strat_b_tables else []

    if not text_lines:
        try:
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(content))
            for page in reader.pages:
                page_txt = page.extract_text() or ""
                if page_txt:
                    text_lines.extend(page_txt.splitlines())
        except Exception:
            logger.error("pypdf fallback also failed:\n%s", traceback.format_exc())

    rows_c = _parse_pdf_text_lines(text_lines) if text_lines else []

    candidates = [
        ("Strategy A (bordered tables)", rows_a),
        ("Strategy B (text+lines tables)", rows_b),
        ("Strategy C (line-by-line text fallback)", rows_c),
    ]
    best_name, best_rows = max(candidates, key=lambda pair: len(pair[1]))
    logger.info(
        "PDF parse selected %s: %d rows (A=%d, B=%d, C=%d)",
        best_name,
        len(best_rows),
        len(rows_a),
        len(rows_b),
        len(rows_c),
    )
    return best_rows


def parse_ephemeral_statement(filename: str, content: bytes) -> dict[str, Any]:
    """
    DPDP Strictly In-Memory Ingestion:
    Parses uploaded CSV/PDF bytes strictly via io.BytesIO (NEVER written to disk)
    and scrubs all PII before returning.
    """
    name = (filename or "statement.csv").lower().strip()
    is_pdf = name.endswith(".pdf") or content[:5] == b"%PDF-"
    rows: list[dict[str, Any]] = []

    logger.info("Upload (in-memory BytesIO): filename=%r bytes=%d detected=%s", filename, len(content), "pdf" if is_pdf else "csv")
    try:
        rows = parse_pdf_bytes(content, filename=filename) if is_pdf else parse_csv_bytes(content)
    except Exception:
        logger.error("Parser exception for %r:\n%s", filename, traceback.format_exc())
        rows = []

    return {
        "rows": rows,
        "stored_on_disk": False,
        "temp_file_deleted": True,
        "ttl_policy_hours": 24,
        "rows_parsed": len(rows),
    }
