#!/usr/bin/env python3
"""
Import Zoho CRM customer data into BantuCRM.
Usage: python3 import_zoho_customers.py <csv_file>
"""

import csv
import json
import re
import sys
import urllib.request
import urllib.error

API_URL = "https://os.bantuqifu.com/api/handler.php"
BATCH_SIZE = 50  # Import in batches

# Mapping: Zoho 等级 → BantuCRM level
LEVEL_MAP = {
    "A 重点客户": "L2",
    "B 普通客户": "L4",
    "C 意向客户": "L5",
}

# Mapping: Zoho 行业 → BantuCRM industry
INDUSTRY_MAP = {
    "电商": "跨境电商",
    "贸易": "外贸/进出口",
    "互联网": "IT/科技",
    "机械设备": "生产制造",
    "建筑": "房地产",
    "其他": "其他",
}

# Mapping: Zoho 客户需求 → readable text
NEED_MAP = {
    "VisaService": "签证服务",
    "CompanyService": "企业服务",
    "CV": "企业服务",
    "TaxService": "财税服务",
}


def login(username, password):
    """Login to get JWT token."""
    data = json.dumps({"username": username, "password": password}).encode()
    req = urllib.request.Request(
        f"{API_URL}?action=login",
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    resp = urllib.request.urlopen(req)
    result = json.loads(resp.read())
    if result.get("success"):
        return result["token"]
    else:
        print(f"Login failed: {result.get('errorMessage', 'Unknown error')}")
        sys.exit(1)


def import_batch(token, customers):
    """Import a batch of customers via API."""
    data = json.dumps({"customers": customers}).encode()
    req = urllib.request.Request(
        f"{API_URL}?action=importCustomers",
        data=data,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {token}",
        },
        method="POST",
    )
    resp = urllib.request.urlopen(req)
    return json.loads(resp.read())


def parse_customer_name(name):
    """Extract group_id and short_name from Zoho customer name.
    e.g. '10210V李总团队' → group_id='10210', short_name='V李总团队'
    """
    m = re.match(r"^(\d+)\s*(.*)", name)
    if m:
        return m.group(1), m.group(2)

    # Handle special patterns like 'T0198C小白', '(10670) 陈总'
    m = re.match(r"^T?(\d+)\s*(.*)", name)
    if m:
        return m.group(1), m.group(2)

    m = re.match(r"^\((\d+)\)\s*(.*)", name)
    if m:
        return m.group(1), m.group(2)

    return "", name


def convert_row(row):
    """Convert a Zoho CSV row to BantuCRM customer format."""
    name = row.get("客户名称", "").strip()
    if not name:
        return None

    group_id, short_name = parse_customer_name(name)

    # Build notes from multiple Zoho fields
    notes_parts = []
    if row.get("描述", "").strip():
        notes_parts.append(row["描述"].strip())
    if row.get("客户需求", "").strip():
        need = NEED_MAP.get(row["客户需求"], row["客户需求"])
        notes_parts.append(f"需求: {need}")
    if row.get("客户来源", "").strip():
        notes_parts.append(f"来源: {row['客户来源']}")
    if row.get("渠道名称", "").strip():
        notes_parts.append(f"渠道: {row['渠道名称']}")
    if row.get("客户所有者", "").strip():
        notes_parts.append(f"原负责人: {row['客户所有者']}")

    level = LEVEL_MAP.get(row.get("等级", ""), "L5")
    industry = INDUSTRY_MAP.get(row.get("行业", ""), row.get("行业", "其他"))
    if industry not in [
        "跨境电商", "国内电商", "物流/货代", "外贸/进出口", "生产制造",
        "零售批发", "IT/科技", "金融投资", "房地产", "咨询服务",
        "教育培训", "医疗健康", "餐饮食品", "旅游酒店", "媒体/广告", "其他",
    ]:
        industry = "其他"

    return {
        "name": name,
        "short_name": short_name,
        "contact_person": "",
        "email": "",
        "phone": "",
        "wechat": "",
        "type": "corporate",
        "industry": industry,
        "country": "",
        "address": "",
        "level": level,
        "group_id": group_id,
        "notes": "\n".join(notes_parts),
        "created_at": row.get("创建时间", ""),
    }


def main():
    if len(sys.argv) < 2:
        print("Usage: python3 import_zoho_customers.py <csv_file>")
        sys.exit(1)

    csv_file = sys.argv[1]

    # Login
    username = input("Username: ")
    password = input("Password: ")
    token = login(username, password)
    print(f"Logged in successfully.")

    # Read CSV
    with open(csv_file, "r", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    print(f"Read {len(rows)} rows from CSV.")

    # Convert all rows
    customers = []
    skipped = 0
    for row in rows:
        c = convert_row(row)
        if c:
            customers.append(c)
        else:
            skipped += 1

    print(f"Converted {len(customers)} customers, skipped {skipped} empty rows.")

    # Import in batches
    total_imported = 0
    total_skipped = 0
    for i in range(0, len(customers), BATCH_SIZE):
        batch = customers[i : i + BATCH_SIZE]
        try:
            result = import_batch(token, batch)
            total_imported += result.get("imported", 0)
            total_skipped += result.get("skipped", 0)
            print(f"  Batch {i // BATCH_SIZE + 1}: imported {result.get('imported', 0)}, skipped {result.get('skipped', 0)}")
        except urllib.error.HTTPError as e:
            body = e.read().decode()
            print(f"  Batch {i // BATCH_SIZE + 1} failed: {e.code} - {body}")

    print(f"\nDone! Imported: {total_imported}, Skipped: {total_skipped}")


if __name__ == "__main__":
    main()
