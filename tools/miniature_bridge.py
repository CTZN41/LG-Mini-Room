"""LG 미니룸 ↔ 아두이노 미니어처 중계 프로그램 (시연용 노트북에서 실행).

미니룸 서버에 쌓인 명령을 가져와 USB 시리얼로 아두이노에 한 줄씩 보내고,
결과를 서버에 돌려준다. 노트북이 서버로 먼저 연결하므로 시연장 와이파이만 있으면 된다.

  pip install pyserial
  set MINIROOM_MINIATURE_KEY=서버와 같은 연결 키
  python tools/miniature_bridge.py --server https://서버주소 --port COM3

  아두이노 없이 확인:  python tools/miniature_bridge.py --server http://127.0.0.1:4173 --fake
"""
import argparse
import json
import os
import queue
import re
import ssl
import sys
import threading
import time
import urllib.error
import urllib.request

# 앱의 명령 → 아두이노에 보낼 한 줄. 회로팀 스케치 miniroom_v3.ino(12/9)의 명령어 그대로다.
# 스케치가 바뀌면 이 표만 고치거나 --commands 파일(같은 모양의 JSON)로 바꾼다.
# 주의: 23시 이후의 TV OFF는 스케치가 취침 루틴 전체(조명·공청기 수면색·에어컨 약풍)를 실행한다.
COMMANDS = {
    "tv": {"on": "TV ON", "off": "TV OFF"},
    "air": {"on": "FAN HIGH", "off": "FAN OFF"},
    "purifier": {"on": "AIR GREEN", "off": "AIR OFF"},
    # 마이룸 벽 조명 → 천장 조명 3개(같이), 마이룸 무드등 → 침대 뒤 간접 조명 2개(같이).
    "ceiling": {"on": "LIGHT CEILING 100", "off": "LIGHT CEILING 0"},
    "mood": {"on": "LIGHT MOOD 100", "off": "LIGHT MOOD 0"},
}
# 중계 프로그램을 켤 때 '모두 꺼짐'으로 맞추는 기기
DEVICES = ("tv", "air", "purifier", "ceiling", "mood")
# 아두이노가 스스로 바뀐 상태를 알리는 줄(버튼·취침 루틴). 첫 단어로 기기를, 둘째 단어로 켜짐을 판단한다.
# 에어컨 LOW·MID, 공청기 SLEEP처럼 OFF가 아닌 값은 모두 켜짐이다.
# 조명: 천장 버튼은 'EVT CEILING 110'(조명1·2·3 켜짐 여부), 무드등 버튼·취침 루틴은 'EVT LIGHT MOOD 50',
# 취침 루틴의 천장은 'EVT LIGHT CEILING 0'. 밝기가 0이 아니면 켜짐이다.
EVENT_PREFIX = "EVT "
EVENT_DEVICES = {"TV": "tv", "FAN": "air", "AIR": "purifier"}
LIGHT_GROUPS = {"CEILING": "ceiling", "MOOD": "mood"}
REPLY = re.compile(r"^(OK|ERR)\b", re.I)  # 'LCD OK (0x27)' 같은 시작 메시지는 답장이 아니다.
REPLY_WAIT = 6  # 초. 취침 루틴은 OK가 오기까지 최대 약 4초 걸린다.
READY_WAIT = 5  # 초. 우노는 포트를 열면 재시작하고 약 2초 뒤 READY를 보낸다.


def log(*parts):
    print(time.strftime("%H:%M:%S"), *parts, flush=True)


class Server:
    def __init__(self, base, key, insecure):
        self.base = base.rstrip("/")
        self.key = key
        self.context = ssl._create_unverified_context() if insecure else None

    def call(self, path, body=None, timeout=10):
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(self.base + "/api/miniature/" + path, data=data, method="GET" if body is None else "POST",
                                         headers={"Authorization": "Bearer " + self.key, "Content-Type": "application/json"})
        with urllib.request.urlopen(request, timeout=timeout, context=self.context) as response:
            return json.loads(response.read().decode())


class Board:
    """USB 시리얼의 아두이노. 받은 줄은 답장과 알림(EVT)으로 나눈다."""

    def __init__(self, port, baud):
        import serial  # pyserial

        self.serial = serial.Serial(port, baud, timeout=0.2)
        self.replies = queue.Queue()
        self.events = queue.Queue()
        self.ready = threading.Event()
        threading.Thread(target=self._read, daemon=True).start()
        if not self.ready.wait(READY_WAIT):
            log("READY를 받지 못했지만 계속합니다. 스케치 업로드와 포트를 확인해 주세요.")

    def _read(self):
        while True:
            line = self.serial.readline().decode(errors="replace").strip()
            if not line:
                continue
            log("아두이노 →", line)
            if line.upper() == "READY":
                self.ready.set()
            elif line.upper().startswith(EVENT_PREFIX):
                self.events.put(line)
            elif REPLY.match(line):
                self.replies.put(line)

    def send(self, line):
        while not self.replies.empty():
            self.replies.get_nowait()
        self.serial.write((line + "\n").encode())
        try:
            return self.replies.get(timeout=REPLY_WAIT)
        except queue.Empty:
            return ""


class FakeBoard:
    def __init__(self):
        self.events = queue.Queue()

    def send(self, line):
        return "OK " + line


def command_line(command, split_mood):
    if "levels" in command:
        levels = command["levels"]
        if (not split_mood or command["device"] != "mood" or not isinstance(levels, list)
                or len(levels) != 2 or any(type(n) is not int or not 0 <= n <= 100 for n in levels)
                or command["power"] != ("on" if any(levels) else "off")):
            return None
        return f"LIGHT MOOD2 {levels[0]} {levels[1]}"
    return COMMANDS.get(command["device"], {}).get(command["power"])


def parse_event(line):
    """기기, 전원 및 선택적 천장 패턴 또는 무드등 밝기 두 개를 반환한다."""
    words = line[len(EVENT_PREFIX):].upper().split()
    if len(words) < 2:
        return None
    if words[:2] == ["LIGHT", "MOOD2"]:
        if len(words) != 4 or not all(re.fullmatch(r"[0-9]{1,3}", n) and int(n) <= 100 for n in words[2:]):
            return None
        levels = list(map(int, words[2:]))
        return "mood", "on" if any(levels) else "off", levels
    if words[0] == "CEILING" and re.fullmatch(r"[01]{3}", words[1]):
        return "ceiling", "on" if "1" in words[1] else "off", words[1]
    if words[0] == "LIGHT" and len(words) == 3 and words[1] in LIGHT_GROUPS:
        level = words[2]
        if level in ("ON", "OFF"):
            return LIGHT_GROUPS[words[1]], level.lower()
        if re.fullmatch(r"[0-9]{1,3}", level) and int(level) <= 100:
            return LIGHT_GROUPS[words[1]], "on" if int(level) > 0 else "off"
        return None
    if words[0] not in EVENT_DEVICES:
        return None
    return EVENT_DEVICES[words[0]], "off" if words[1] == "OFF" else "on"


def forward_events(server, board):
    while True:
        line = board.events.get()
        found = parse_event(line)
        if not found:
            log("알 수 없는 알림이라 건너뜀:", line)
            continue
        body = {"device": found[0], "power": found[1]}
        if len(found) > 2:
            body["levels" if found[0] == "mood" else "pattern"] = found[2]
        elif found[0] == "mood" and re.fullmatch(r"EVT LIGHT MOOD [0-9]{1,3}", line.upper()):
            value = int(line.split()[-1])
            body["levels"] = [value, value]
        try:
            server.call("event", body)
            log("앱에 알림:", *found)
        except Exception as error:  # 서버가 잠시 안 되면 그 알림만 놓친다.
            log("앱에 알리지 못함:", error)


def main():
    parser = argparse.ArgumentParser(description="LG 미니룸 미니어처 중계")
    parser.add_argument("--server", required=True, help="미니룸 주소. 예: https://54.116.181.56")
    parser.add_argument("--port", help="아두이노 포트. 예: COM3")
    parser.add_argument("--baud", type=int, default=9600)
    parser.add_argument("--fake", action="store_true", help="아두이노 없이 명령만 확인")
    parser.add_argument("--insecure", action="store_true", help="서버 인증서를 확인하지 않음(자체 서명 인증서)")
    parser.add_argument("--commands", help="명령어 표 JSON 파일")
    parser.add_argument("--split-mood", action="store_true", help="LIGHT MOOD2 지원 보드에서 무드등 두 개를 개별 제어")
    args = parser.parse_args()
    poll = "next?wait=20000" + ("&mood=split" if args.split_mood else "")
    key = os.environ.get("MINIROOM_MINIATURE_KEY", "")
    if not key:
        sys.exit("MINIROOM_MINIATURE_KEY 환경 변수에 서버와 같은 연결 키를 넣어 주세요.")
    if args.commands:
        with open(args.commands, encoding="utf-8") as file:
            COMMANDS.update(json.load(file))
    if not args.fake and not args.port:
        sys.exit("--port COM3 처럼 아두이노 포트를 적거나, 확인만 하려면 --fake 를 붙여 주세요.")

    server = Server(args.server, key, args.insecure)
    board = FakeBoard() if args.fake else Board(args.port, args.baud)
    log("연결 시작:", args.server, "(가짜 미니어처)" if args.fake else args.port)

    synced = False
    while True:
        try:
            if not synced:
                if args.fake or board.ready.is_set():
                    for device in DEVICES:
                        server.call("event", {"device": device, "power": "off"})
                    log("마이룸을 미니어처 상태(모두 꺼짐)로 맞춤")
                # 초기 상태를 맞춘 뒤 시리얼 큐에 들어온 최신 상태를 순서대로 보낸다.
                threading.Thread(target=forward_events, args=(server, board), daemon=True).start()
                synced = True
            for command in server.call(poll, timeout=30)["commands"]:
                line = command_line(command, args.split_mood)
                if not line:
                    server.call("result", {"id": command["id"], "ok": False, "reply": "명령어 표에 없음"})
                    continue
                log("앱 →", line)
                reply = board.send(line)
                ok = reply.upper().startswith("OK")
                if "levels" in command:
                    ok = reply.upper().strip() == "OK " + line
                server.call("result", {"id": command["id"], "ok": ok, "reply": reply or "응답 없음"})
        except urllib.error.HTTPError as error:
            if error.code in (401, 404):
                sys.exit("서버가 연결 키를 받지 않았어요. 키와 MINIROOM_MINIATURE_UIDS 설정을 확인해 주세요.")
            log("서버 오류:", error.code)
            time.sleep(2)
        except Exception as error:
            log("서버에 연결하지 못함, 다시 시도:", error)
            time.sleep(2)


if __name__ == "__main__":
    main()
