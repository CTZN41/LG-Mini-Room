"""Read-only device inventory for the local Mini Room server."""
import asyncio
import hashlib
import json
import os
import sys
import uuid
from pathlib import Path

# The token "demo" reads this saved home instead of an LG account. It has the same shape as the ThinQ API's device
# list, so the demo goes through the same conversion as a real account.
DEMO_TOKEN = "demo"
DEMO_HOME = Path(__file__).resolve().parent / "data" / "thinq-demo-home.json"


CATEGORIES = {
    "DEVICE_REFRIGERATOR": "냉장고", "DEVICE_AIR_PURIFIER": "공기청정기",
    "DEVICE_WASHER": "세탁기", "DEVICE_WASHTOWER": "세탁기",
    "DEVICE_WASHTOWER_WASHER": "세탁기", "DEVICE_DRYER": "건조기",
    "DEVICE_STICK_CLEANER": "무선청소기", "DEVICE_ROBOT_CLEANER": "로봇청소기",
    "DEVICE_HUMIDIFIER": "가습기", "DEVICE_DEHUMIDIFIER": "제습기", "DEVICE_TV": "TV",
    "DEVICE_AIR_CONDITIONER": "에어컨", "DEVICE_AIR_PURIFIER_FAN": "공기청정기",
    "DEVICE_KIMCHI_REFRIGERATOR": "냉장고",
    "DEVICE_LIGHT": "조명",
}


# Some partner devices report a generic deviceType or marketing name.
KNOWN_IOT = {"TMCS2W4W": "조명 스위치", "TMCS3W4W": "조명 스위치",
             "LKW-LB032-W": "조명", "LKW-LB032-R": "조명", "GKW-MD082": "조명"}


async def device_rows(token):
    if token == DEMO_TOKEN:
        return json.loads(DEMO_HOME.read_text("utf-8"))
    # The LG SDK is needed only for a real account.
    from aiohttp import ClientSession
    from thinqconnect.thinq_api import ThinQApi
    async with ClientSession() as session:
        api = ThinQApi(session=session, access_token=token,
                       country_code=os.getenv("THINQ_COUNTRY", "KR").upper(),
                       client_id=uuid.uuid5(uuid.NAMESPACE_DNS, f"miniroom-{uuid.getnode()}").hex)
        return await api.async_get_device_list()


async def inventory():
    rows = await device_rows(os.environ["THINQ_PAT"])
    if not isinstance(rows, list):
        raise ValueError("Invalid device list")
    devices = {}
    for row in rows:
        info = row["deviceInfo"]
        identifier = hashlib.sha256(row["deviceId"].encode()).hexdigest()
        model = info.get("modelName") or info.get("modelCode")
        codes = (value.strip().upper().split(".")[0] for value in
                 (info.get("modelCode"), info.get("modelName")) if isinstance(value, str))
        matched = next((code for code in codes if code in KNOWN_IOT), None)
        devices[identifier] = {"id": "thinq-" + identifier,
                               "category": KNOWN_IOT.get(matched) or CATEGORIES.get(info["deviceType"]),
                               "modelCode": matched or model,
                               "room": info.get("roomName") or row.get("roomName"),
                               "name": info.get("alias") or info["deviceType"]}
    return list(devices.values())


if __name__ == "__main__":
    try:
        print(json.dumps(asyncio.run(inventory()), ensure_ascii=True))
    except Exception:
        sys.exit(1)
