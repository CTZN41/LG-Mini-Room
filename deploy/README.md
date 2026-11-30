# 심사위원 휴대폰용 HTTPS 시연 서버

첫 시연은 Linux 서버 한 대에서 기존 미니룸을 실행한다. 같은 주소에서 화면과 API를 제공하므로 휴대폰은 ThinQ 홈에서 시작해 카메라를 다녀와도 같은 사이트로 돌아온다. Supabase 이전은 이 경로를 실폰으로 검수한 뒤 진행한다.

## 현재 시연 주소 (2026-11-30)

- [미니룸 시연 시작](https://54.116.181.56/experience/start) · [발표용 QR](https://54.116.181.56/experience/qr?audience=judges) · [로그인](https://54.116.181.56/login)
- 서울 Lightsail 고정 IPv4에 Let's Encrypt IP 인증서를 발급했다. Lightsail IPv4 방화벽의 TCP 80은 인증서 검증과 HTTPS 리디렉션에, TCP 443은 시연에 사용한다.
- Caddy가 HTTPS를 받아 로컬 포트 4173으로 전달한다. 아래 서브도메인용 설정은 대안이다. 현재 서버의 Caddyfile은 IP 접속을 위해 `default_sni 54.116.181.56`과 인증서 경로를 명시한다.
- `snap.certbot.renew.timer`가 갱신을 예약한다. 갱신 후 `/etc/letsencrypt/renewal-hooks/deploy/miniroom-caddy`가 인증서를 반영한다. `sudo /snap/bin/certbot renew --cert-name miniroom-ip --dry-run --run-deploy-hooks --no-random-sleep-on-renew`로 모의 갱신과 반영을 확인했다.
- 외부 PC의 Chrome 터치 에뮬레이션(390×844)에서 인증서 검증, QR 생성과 목적지, 체험 시작 링크를 확인했다. 로그인 화면, TV 제품 API, 외부 카메라 웹앱도 열렸다. 실제 휴대폰에서의 촬영·등록 및 Wi-Fi·셀룰러 전환은 확인할 항목이다.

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
