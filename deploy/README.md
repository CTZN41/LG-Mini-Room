# 심사위원 휴대폰용 HTTPS 시연 서버

첫 시연은 Linux 서버 한 대에서 기존 미니룸을 실행한다. 같은 주소에서 화면과 API를 제공하므로 휴대폰은 ThinQ 홈에서 시작해 카메라를 다녀와도 같은 사이트로 돌아온다. Supabase 이전은 이 경로를 실폰으로 검수한 뒤 진행한다.

## 현재 시연 주소 (2026-11-30)

- [미니룸 시연 시작](https://54.116.181.56/experience/start) · [발표용 QR](https://54.116.181.56/experience/qr?audience=judges) · [로그인](https://54.116.181.56/login)
- 서울 Lightsail 고정 IPv4에 Let's Encrypt IP 인증서를 발급했다. Lightsail IPv4 방화벽의 TCP 80은 인증서 검증과 HTTPS 리디렉션에, TCP 443은 시연에 사용한다.
- Caddy가 HTTPS를 받아 로컬 포트 4173으로 전달한다. 아래 서브도메인용 설정은 대안이다. 현재 서버의 Caddyfile은 IP 접속을 위해 `default_sni 54.116.181.56`과 인증서 경로를 명시한다.
- `snap.certbot.renew.timer`가 갱신을 예약한다. 갱신 후 `/etc/letsencrypt/renewal-hooks/deploy/miniroom-caddy`가 인증서를 반영한다. `sudo /snap/bin/certbot renew --cert-name miniroom-ip --dry-run --run-deploy-hooks --no-random-sleep-on-renew`로 모의 갱신과 반영을 확인했다.
- 외부 PC의 Chrome 터치 에뮬레이션(390×844)에서 인증서 검증, QR 생성과 목적지, 체험 시작 링크를 확인했다. 로그인 화면, TV 제품 API, 외부 카메라 웹앱도 열렸다. 실제 휴대폰에서의 촬영·등록 및 Wi-Fi·셀룰러 전환은 확인할 항목이다.

### 운영 드림룸 카메라 (2026-12-11)

운영 미니룸의 `MINIROOM_CAMERA_ORIGIN`은 `https://54.116.181.56:8443`이다. 카메라 프런트엔드를 재현하려면 LG Camera Lab `964fd7efdfac70e5dec7615f0d4c7eba661b7824`에서 시작한다. 이 디렉터리의 `camera-direct-intake.patch`를 `git apply`로 적용한 뒤 미니룸의 `public/fonts/jua.woff`와 `public/fonts/jua-OFL.txt`를 카메라의 같은 경로로 복사한다. `VITE_EMBED_ORIGINS`와 `VITE_MINIROOM_API`를 모두 `https://54.116.181.56`으로 설정한다. 영역 지정 후 AI 재판독을 위해 `VITE_LABEL_VISION=1`을 설정하고 `npm ci`, `npm run build:static`을 실행한다. 라벨 재판독 서비스와 기존 OCR 파일은 별도로 유지한다.

드림룸은 사진과 함께 지원 제품군 목록을 보낸다. 카메라에서 모델명을 확인하고 AI 검색과 도트 제작·공개에 동의하면 로그인한 세션으로 신청한다. 미니룸 목록에 없는 모델은 LG 고객지원에 등록돼 있어도 미등록 신청으로 보낸다. 서버는 공식 후보 사진과 제품명으로 제품군을 분류한다. 카메라와 앱, 검수 서버, n8n을 함께 갱신한다. 제품군 목록을 보내지 않는 이전 버전과 연결하면 기존 모델명 확인 화면을 쓴다.

### 카메라 연동 배포 기록 (2026-11-30)

- 운영 코드는 GitHub `main`의 `ddcd57e`다. 카메라 변경이 들어간 `92f220d`를 포함한다. 외부 HTTPS로 받은 `/dot-editor.js`가 해당 커밋의 파일과 바이트 단위로 일치했고 `scanInFrame`을 확인했다.
- 기존 `/opt/lg-miniroom`은 파일 복사본이었다. 새 코드는 `/opt/lg-miniroom-releases/<커밋 전체 해시>`에 받고 별도 포트에서 검증한 뒤 systemd의 `20-release.conf`로 실행 경로를 전환했다. 현재 경로는 `systemctl show miniroom -p WorkingDirectory --value`로 확인한다. 운영 제품 DB는 `/opt/lg-miniroom/data/lg_appliances.db`, 회원 DB는 기존 상태 디렉터리를 사용한다. 후속 배포도 새 릴리스 디렉터리에서 먼저 검증한다.
- 모니터 전달본의 SHA-256은 `557cde7d649d5e30087b8280d098211cb5a61007bb869e0fcbe02a152e7abda6`이다. 운영 제품 DB 백업을 `/var/backups/lg-miniroom/`에 보관했다. 사본에 2회 가져와 두 번째에는 추가 행이 0임을 확인한 뒤 운영 DB에 반영했다. 팀 PC용 개발 DB `2026-11-30.1`은 이 반영 전 버전이다.
- 카메라 연동 주소는 `https://54.116.181.56`이다. 공개 `/api/catalog/camera-products` 응답은 3,148개이며 모니터 101개, 에어컨 259개, 조명 스위치 2개를 포함한다. Chrome에서 카메라 사이트를 열고 해당 출처에서 목록·스캔 API를 조회해 `27U411A`, `FQ16ET4HSN`, `TMCS2W4W`의 사진이 표시되는지 확인했다. 별도의 모의 카메라 검사로 파일 선택, iframe 전달, 취소와 복귀도 확인했다. 실물 라벨 판독과 미니룸 화면의 모니터 배치는 별도 검수 대상이다.
- Lightsail API에서 `LG-Mini-Room-ip`가 인스턴스에 연결됐음을 확인했다. 현재 외부 인증서 만료는 12월 7일 01:43:17 한국 시간(12월 6일 16:43:17 UTC)이다. Certbot 갱신 타이머는 활성 상태이며, 배포 훅을 포함한 모의 갱신이 성공했다.

## 배포할 때 필요한 것

- Node.js 24, npm, systemd, Caddy 2가 설치된 Linux 서버와 DNS를 설정할 수 있는 서브도메인 하나. DNS는 서버로 직접 연결하고 외부에서는 TCP 80과 443을 열어 둔다. Caddy가 인증서를 발급하고 갱신한다.
- 심사위원은 Wi-Fi·LTE·5G에서 같은 QR로 입장한다. 공개 시연 주소를 아는 사람은 앱 설치나 팀 비밀번호 없이 체험할 수 있다. 개인 방 저장과 가전 등록에는 미니룸 계정을 사용한다.
- 현재 소스와 잠금 파일을 `/opt/lg-miniroom`에 설치한다. `data/lg_appliances.db`는 Git에서 제외돼 있으므로 검수에 쓴 파일을 SSH 파일 전송으로 같은 위치에 별도로 복사한다. 복사 후 로컬 `Get-FileHash`와 서버 `sha256sum` 결과가 같은지 대조한다. 서비스 계정에는 이 파일의 읽기 권한이 필요하다. 개발 PC의 회원 DB는 복사 대상에서 제외한다.

## 서버 구동

아래 명령은 프로젝트와 제품 DB를 지정한 위치에 둔 Linux 서버에서 실행한다.

```sh
cd /opt/lg-miniroom
npm ci --omit=dev
sudo install -m 644 deploy/miniroom.service /etc/systemd/system/miniroom.service
sudo systemctl daemon-reload
sudo systemctl enable --now miniroom
curl -fsS 'http://127.0.0.1:4173/api/catalog?category=TV'
```

회원 DB는 첫 구동 때 `/var/lib/lg-miniroom-staging`에 새로 만들어지며 코드를 교체해도 보존된다. Node는 서버 내부 주소에서만 접속을 받는다. 팀 휴대폰에서 쓰는 외부 주소는 Caddy가 제공한다.

1. 심사위원 시연 서버에서는 `deploy/Caddyfile.demo`를 `/etc/caddy/miniroom.caddy`에 복사하고 기존 Caddyfile에 `import /etc/caddy/miniroom.caddy`를 한 번 추가한다. 별도의 팀 내부 서버에서 IP 제한이 필요하면 기존 `deploy/Caddyfile`을 사용할 수 있다.
2. 복사본의 `{$MINIROOM_DOMAIN}`을 실제 시연 서브도메인으로 바꾼다.
3. `sudo caddy validate --config /etc/caddy/Caddyfile`이 성공하면 `sudo systemctl reload caddy`를 실행한다.
4. 카메라 담당자와 카메라 빌드의 `VITE_MINIROOM_API`와 복귀 주소 허용 설정을 확인한다. 미니룸에서 보낸 `returnTo`가 발급된 HTTPS 주소인지, 촬영 후 같은 브라우저 탭과 계정으로 돌아오는지 확인한다.
5. 발표 화면에서 시연 도메인의 `/experience/qr?audience=judges`를 연다. QR 아래 링크도 같은 `/experience/start`로 연결된다.

## 실폰 통과 기준

1. Wi-Fi, LTE, 5G 각각에서 실제 연결된 망을 기록한다. 같은 HTTPS 주소에서 가입·로그인 → ThinQ 홈 → 카메라 인식 및 복귀 → 드림룸 배치 → 마이룸 루틴 저장·가상 실행을 확인한다. 휴대폰에서 시험하지 못한 망은 미검증으로 남긴다.
2. 같은 브라우저 탭에서 Wi-Fi로 로그인하고 카메라를 연 뒤 Wi-Fi를 끈다. LTE 또는 5G로 전환된 뒤 촬영 결과를 미니룸으로 가져온다. 같은 UID로 복귀하는지, 제품이 한 번만 추가되는지 확인한다. 반대 방향 전환 후 방과 루틴도 다시 연다.
3. 아이폰 Safari와 안드로이드 Chrome에서 기본 카메라로 QR을 읽고 첫 방문 상태에서 체험한다. 두 대가 동시에 들어가도 각자의 계정과 방이 구분되는지, 서버 재시작·재배포 후에도 복원되는지 확인한다.

## BGM 음원

미니룸 BGM은 CC0 음원 133곡(96kbps MP3, 약 200MB)이다. 곡 목록 `data/bgm-tracks.json`은 Git에 있지만 음원 파일은 용량 때문에 Git에 올리지 않는다. 서버와 팀원 PC에는 음원 폴더를 DB처럼 따로 복사한다. 음원이 없으면 곡 목록은 보이지만 재생되지 않고 `음원을 불러오지 못했어요`가 표시된다.

- 만들기: ffmpeg을 설치하고(`winget install Gyan.FFmpeg`) 내려받은 음원 폴더(`playlist.ko.json`이 있는 폴더)를 지정해 `node scripts/build-bgm.mjs "<폴더>"`를 실행한다. 이미 만든 파일은 건너뛰고 `--force`를 주면 다시 만든다. 결과는 `data/bgm/<id>.mp3`와 `data/bgm-tracks.json`이다.
- 서버 반영: `data/bgm/` 폴더를 서버의 릴리스 밖(예: `/opt/lg-miniroom/data/bgm/`)에 복사하고 서비스에 `MINIROOM_BGM_DIR=/opt/lg-miniroom/data/bgm`을 지정한다. 릴리스 폴더를 바꿔도 음원을 다시 복사하지 않는다. Caddy는 따로 설정할 필요가 없고, Node가 `Range` 요청에 응답해 휴대폰에서 이어 듣기와 건너뛰기가 된다.
- 확인: `curl -I https://<서버>/api/bgm/tracks`가 200이고, 목록의 `file` 하나를 `/bgm/<file>`로 요청해 `206` 또는 `200`과 `Content-Type: audio/mpeg`가 오는지 본다.

## 이전 배포본 보관

웹과 AI 서비스가 정상 실행 중일 때만 `/opt/lg-miniroom-releases`를 정리한다. 생성 시각 기준으로 최신 5개와 24시간 이내 배포본을 남긴다. 실행 중인 프로세스, AI의 current 링크, 서비스 설정이 참조하는 경로도 보존한다. 별도 보관이 필요한 배포본은 그 안에 `.keep` 파일을 둔다. Git 작업본, 환경 파일이나 별도 DB가 있는 폴더, 형식을 알 수 없는 폴더는 건너뛴다. 저장소에 포함된 가구 목록 `data/furniture.sqlite`는 배포 파일이다.

서버에서 다음 명령으로 대상을 먼저 확인한다. 스크립트는 `--apply`를 지정한 경우에만 삭제한다.

```sh
sudo install -m 755 deploy/prune-releases.py /usr/local/sbin/lg-miniroom-prune
sudo /usr/local/sbin/lg-miniroom-prune
sudo install -m 644 deploy/lg-miniroom-prune.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now lg-miniroom-prune.timer
systemctl list-timers lg-miniroom-prune.timer
```

매일 한국 시각 오전 4시 30분에 실행한다. 롤백이나 배포 작업 중에는 타이머를 중지하고 실행 중인 정리 작업이 끝났는지 확인한다. 정리를 중지하려면 `sudo systemctl disable --now lg-miniroom-prune.timer`를 실행한다. 정리 내역은 `journalctl -u lg-miniroom-prune.service`에서 확인한다. 격리된 Linux 임시 폴더에서 `python3 tests/test_prune_releases.py`로 보관 규칙과 실행 경로 전환을 검증한다.
