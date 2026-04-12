#!/usr/bin/env python3
"""
Import products/services from 斑兔标准定价 xlsx into BantuCRM.
Usage: python3 import_products.py <xlsx_file>
"""
import json
import sys
import urllib.request
import urllib.error
from openpyxl import load_workbook

API_URL = "https://os.bantuqifu.com/api/handler.php"


def login(username, password):
    data = json.dumps({"username": username, "password": password}).encode()
    req = urllib.request.Request(
        f"{API_URL}?action=login", data=data,
        headers={"Content-Type": "application/json"}, method="POST",
    )
    resp = urllib.request.urlopen(req)
    result = json.loads(resp.read())
    if result.get("success"):
        return result["token"]
    print(f"Login failed: {result.get('errorMessage')}")
    sys.exit(1)


def parse_xlsx(filepath):
    wb = load_workbook(filepath, data_only=True)
    sheet = wb["斑兔标准定价"]

    services = []
    last_cat = ""
    last_subcat = ""

    for row in sheet.iter_rows(min_row=3, max_row=sheet.max_row, values_only=False):
        pid = row[0].value        # A: 产品编号
        cat = row[1].value        # B: 服务分类
        subcat = row[2].value     # C: 服务子类
        name = row[3].value       # D: 服务项目
        name_id = row[4].value    # E: 印尼语
        status = row[5].value     # F: 状态
        cost = row[7].value       # H: 成本价格
        ch_idr = row[8].value     # I: 渠道合作价(IDR)
        ch_cny = row[9].value     # J: 渠道合作价(CNY)
        price_idr = row[10].value # K: 价格(IDR) - 直客价
        price_cny = row[11].value # L: 价格(RMB) - 直客价
        materials = row[18].value # S: 所需资料
        duration = row[19].value  # T: 办理时长
        notes = row[20].value     # U: 备注

        if cat and cat != "服务分类":
            last_cat = cat
        if subcat and subcat != "服务子类":
            last_subcat = subcat

        if pid and name and pid != "产品编号":
            desc_parts = []
            if materials:
                desc_parts.append(f"所需资料: {materials}")
            if duration:
                desc_parts.append(f"办理时长: {duration}")
            if notes:
                desc_parts.append(f"备注: {notes}")

            services.append({
                "code": str(pid),
                "name_zh": str(name),
                "name_en": "",
                "name_id": str(name_id or ""),
                "type": last_subcat,
                "category": last_cat,
                "cost_price": float(cost or 0),
                "channel_price_idr": float(ch_idr or 0),
                "channel_price_cny": float(ch_cny or 0),
                "price_idr": float(price_idr or 0),
                "price_cny": float(price_cny or 0),
                "status": "active" if status == "在线" else "inactive",
                "description": "\n".join(desc_parts),
            })

    return services


def main():
    if len(sys.argv) < 2:
        print("Usage: python3 import_products.py <xlsx_file>")
        sys.exit(1)

    services = parse_xlsx(sys.argv[1])
    print(f"Parsed {len(services)} services from xlsx.")

    username = input("Username: ")
    password = input("Password: ")
    token = login(username, password)
    print("Logged in.")

    data = json.dumps({"clear": True, "products": services}).encode()
    req = urllib.request.Request(
        f"{API_URL}?action=importProducts", data=data,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {token}",
        },
        method="POST",
    )
    try:
        resp = urllib.request.urlopen(req)
        result = json.loads(resp.read())
        print(f"Done! Imported: {result.get('imported', 0)}")
    except urllib.error.HTTPError as e:
        print(f"Error: {e.code} - {e.read().decode()}")


if __name__ == "__main__":
    main()
