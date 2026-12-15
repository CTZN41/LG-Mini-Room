# ThinQ 루틴 제품군별 설정 기준

2026-12-09 운영 카탈로그 응답에는 **16개 제품군, 3,185개 모델**이 있다. 카탈로그는 모델명과 제품군을 확인하는 데 사용했다. 모델별 운전 기능은 LG 제품 설명서, 고객지원, ThinQ 앱 가이드와 대조했다. 전체 모델의 실물 연결 또는 ThinQ 앱 메뉴를 확인한 수치는 아니다. [운영 카탈로그](https://54.116.181.56/api/catalog/models) · [LG ThinQ 스마트 루틴 안내](https://www.lge.co.kr/kr/main/thinq/images/main/ThinQ_Guide_kr_Jan_2026.pdf#page=37)

## 미니룸에 넣는 공통 운전 모드

| 제품군 | 선택할 수 있는 공통 운전 모드 |
| --- | --- |
| 에어컨 | 냉방, 제습, 송풍. 내 루틴에서 냉방을 고르면 희망 온도를 입력한다. ‘꺼짐 예약’을 고르면 1~8시간 뒤 미니룸의 에어컨을 끈다. |
| 공기청정기 | 자동 청정. 미니룸 시연에서는 취침(저소음)도 선택할 수 있다. 기본 켜기와 자동 청정은 초록색, 취침은 파란색 LED로 표시한다. |
| 제습기 | 자동 제습 |
| 가습기 | 가습. 방에서 가습 상태를 표시한다. |
| 로봇청소기 | 자동 청소, 충전대로 복귀. 청소할 때 각 기기의 기본 방식을 사용한다. |
| TV·모니터 | 방에서 켜기·끄기. TV는 루틴에서도 선택할 수 있다. |
| 조명·조명 스위치·AI 홈 허브 | 조명 전원·밝기와 연결된 조명 전원. |
| 센서 | 실내 상태를 루틴의 시작 조건으로 사용할 수 있는 제품군이다. |
| 냉장고 | 전원 유지. |
| 세탁기·건조기·스타일러 | 본체에서 준비하는 기기로 표시한다. |
| 무선청소기·유선청소기 | 방에서 캐릭터의 청소 동작을 표시한다. |

내 마이룸·드림룸의 제품 상세와 마이룸 루틴 작성에서 공통 동작을 사용한다. 꺼짐 예약은 마이룸 루틴의 에어컨 동작으로 추가하고, 실행 후 1~8시간 뒤에 끄도록 정한다. 가전 조작 화면에서 진행 중인 예약을 해제할 수 있다. 앱을 다시 열면 예약 시각의 경과 여부에 맞춰 켜짐·꺼짐을 표시한다. 가습기와 로봇청소기는 미니룸에서 기본 동작을 재현한다. 하이드로타워의 청정 중 가습 전환처럼 실제 제품에서 제한하는 동작은 LG 안내를 따른다. 세탁기·건조기의 본체 코스는 자동 동작에 넣지 않는다. [LG 꺼짐 예약 안내](https://www.lge.co.kr/support/solutions-1423729775286) · [LG 가습기 카탈로그](https://www.lge.co.kr/kr/ebook/2026/january/b2b/catImage/628/20260102_b2b_catalogue.pdf#page=117) · [하이드로타워 가습 전환 조건](https://www.lge.co.kr/support/solutions-20153661099244) · [LG 로봇청소기 기본 동작](https://www.lge.co.kr/story/faq/vacuum-cleaners-faq)

## 설정 화면에 쓰는 기준

- **운전 모드**는 냉방·제습·송풍이나 자동 청정처럼 제품이 작동하는 방식이다. **전원**, **희망 온도·습도·밝기**, **풍량**은 각각 별도 설정으로 둔다. 작동 모드에 따라 값을 제어할 수 있을 때만 입력칸을 보여 준다.
- **루틴 시작 조건**에는 요일·시간, 귀가·외출, 날씨, 등록한 센서에서 읽을 수 있는 실내 값을 사용한다. **루틴이 하는 일**에 실제 동작을 넣는다. 허브는 연결을 담당하고, 동작의 대상에는 조명이나 스위치의 회로를 표시한다. [ThinQ ON](https://www.lge.co.kr/product/home-iot-product/hmak4w) · [모션·조도 센서의 루틴 예시](https://www.lge.co.kr/product/home-iot-product/tmsmaa4w)
- LG가 직접 보여 준 **루틴 예시**, 제품 카드에서의 **원격 조작**, 리모컨·본체에서만 확인한 **운전 모드**를 구분한다. 모델과 기능을 확인한 조합만 자동 동작 후보로 사용한다. 카탈로그에 이름이 있다는 이유로 원격 기능을 추가하지 않는다. [LG ThinQ 가이드](https://www.lge.co.kr/kr/main/thinq/images/main/ThinQ_Guide_kr_Jan_2026.pdf#page=37) · [LG ThinQ Connect SDK와 기기 프로필 조회](https://github.com/thinq-connect/thinqconnect-mcp)

## 제품군별 모드와 루틴 적용

| 제품군 · 운영 모델 수 | 공통 설정 후보 | 모델별 예외와 루틴 적용 |
| --- | --- | --- |
| 에어컨 · 260 | 켜기·끄기, 냉방·제습·송풍. 냉방에는 희망 온도, 지원 모드에는 풍량. | 온습도 센서가 기준을 넘으면 에어컨을 켜고 희망 온도를 설정하는 예시가 있다. 취침은 취침 운전이나 예약에 해당하고, 파워는 아이스쿨파워·쾌속냉방처럼 모델별 이름과 동작이 다르다. 난방, AI 운전, 청정, 바람 방향, 취침, 파워는 지원 모델에만 추가한다. 판매 코드와 실내기 코드도 대조한다. [온습도 센서의 에어컨 루틴](https://www.lge.co.kr/product/home-iot-product/tmstaa4w) · [리모컨별 공통 모드와 미지원 버튼](https://www.lge.co.kr/support/solutions-20154594696386) · [타워Ⅱ·벽걸이 구성과 아이스쿨파워](https://www.lge.co.kr/air-conditioners/fq16et4hs2) · [굿슬립 모드 조건](https://www.lge.co.kr/air-conditioners/fq16et4hs2m?dpType=overView) |
| 공기청정기 · 147 | 켜기·끄기, 자동 청정. 풍량이 있는 모델은 자동·약·중·강을 기본 후보로 둔다. | 공식 루틴 자료는 공기질이 나쁠 때 켜기와 알림을 보여 준다. 풍량 수와 이름은 모델마다 다르다. 예를 들어 AS235DWSA는 터보가 있고, 펫·싱글/듀얼·순환·절전·취침은 지원 제품에서만 확인한다. 먼지 측정값은 센서가 있는 제품의 조건이다. [LG 공기 청정 루틴 예시](https://www.lge.co.kr/kr/main/thinq/images/main/ThinQ_Guide_kr_Jan_2026.pdf#page=28) · [AS235DWSA 스펙](https://www.lge.co.kr/product/air-purifier/as235dwsa) |
| 제습기 · 40 | 켜기·끄기, 자동 제습, 자동 제습의 희망 습도. | LG는 ThinQ 지원 제품의 켜기·끄기와 반복 예약을 안내한다. 쾌속·저소음은 확인한 제품에 추가한다. 의류건조·집중건조는 지원 여부와 준비 상태를 별도로 본다. 쾌속에서 풍량이나 습도를 조절하면 스마트 제습으로 바뀌는 모델이 있으므로 함께 설정하지 않는다. 물통 가득 참은 알림으로 다룬다. [켜기·끄기와 예약](https://www.lge.co.kr/support/solutions-1781137) · [자동 제습과 희망 습도](https://www.lge.co.kr/support/solutions-1781105) · [모드별 동작](https://www.lge.co.kr/story/life/thinq-discover-atmosphere-004) |
| 가습기 · 14 | 가습, 지원 시 자동 가습·희망 습도 또는 수동 가습·세기. | 하이드로에센셜의 공개 사양은 30~70%를 5% 단위로 고르는 예다. HY704RWUA 하이드로타워는 공기청정으로 운전 중 ThinQ에서 가습 운전으로 전환할 수 없다. 가습 허용 여부를 확인할 수 없으면 마이룸의 자동 가습 시작·전환은 보류한다. 끄기와 이미 허용된 모드에서의 설정을 각각 검증한다. 가습청정·포근가습·취침·살균 준비는 모델별 기능이다. [하이드로타워 제한](https://www.lge.co.kr/support/solutions-20153661099244) · [자동·수동 가습](https://www.lge.co.kr/support/solutions-20154187206392) · [하이드로에센셜](https://www.lge.co.kr/product/upappliance-list/hy505rwll) · [시그니처 AW141YBW](https://www.lge.co.kr/product/air-purifier/aw141ybw) |
| 로봇청소기 · 36 | 청소 시작, 일시정지, 도크 복귀. 기본 청소는 각 제품에 저장된 청소 설정을 따른다. | R5와 로보킹 올인원의 기능 차이가 크다. 방·구역 지정은 해당 집에서 불러온 지도가 필요하다. 흡입 세기·흡입/물걸레/동시 청소·물량·자동 먼지 비움·걸레 세척/건조는 본체와 도크가 지원할 때만 노출한다. 가전 전원 대신 청소 상태를 표시한다. [LG 앱의 로봇청소기](https://www.lge.co.kr/kr/main/thinq/images/main/ThinQ_Guide_kr_Jan_2026.pdf#page=26) · [R560BL1](https://www.lge.co.kr/product/vacuum-cleaners/r560bl1) · [로보킹 B95AWBH](https://www.lge.co.kr/product/vacuum-cleaners/b95awbh-1) |
| TV · 769 | 지원 스마트 TV에서 켜기·끄기. | ThinQ ON은 지원 webOS TV의 채널과 볼륨도 조절한다. 켜기는 모델에 따라 TV의 모바일 전원 설정과 네트워크 대기가 필요하다. 채널·볼륨·HDMI 입력·화면 모드는 루틴에 실제로 노출되는 모델만 추가한다. 일반 TV와 스마트 TV를 구분한다. [ThinQ ON TV 제어](https://www.lge.co.kr/support/solutions-20154574957289) · [webOS 모바일 전원 설정](https://kr.eguide.lgappstv.com/manual/w25/w25_k19/kor.html) |
| 조명 · 3 | 켜기·끄기, 밝기 조절. | 화이트 전구 LKW-LB032-W는 밝기·색온도, 컬러 전구 LKW-LB032-R는 색상까지, 무드등 GKW-MD082는 해당 제품이 지원하는 색 조합을 사용한다. 일반 스탠드/벽 조명은 연결된 스위치 회로의 전원만 사용한다. 전구의 허브 조건은 제품별 공식 안내를 따른다. [화이트](https://www.lge.co.kr/home-iot-product/lkw-lb032-w) · [컬러](https://www.lge.co.kr/product/home-iot-product/lkw-lb032-r) · [무드등](https://www.lge.co.kr/product/home-iot-product/gkw-md082) |
| 조명 스위치 · 2 | TMCS2W4W는 1~2번, TMCS3W4W는 1~3번 연결 회로 켜기·끄기. | 실제 연결된 회로를 대상으로 지정하고, ‘전체’는 연결된 회로들에 같은 동작을 내리는 선택이다. 전구 자체의 밝기·색을 바꿀 때는 전구를 대상으로 한다. [2구](https://www.lge.co.kr/product/home-iot-product/tmcs2w4w) · [3구](https://www.lge.co.kr/product/home-iot-product/tmcs3w4w) |
| 센서 · 3 | 조건과 측정값. TMSTAA4W는 온도·습도, TMSMAA4W는 움직임·조도, TMSA2A4W는 온도·습도·미세먼지·CO₂. | 측정값을 읽는 것과 루틴 조건에서 임계값을 쓸 수 있는 것은 개별 확인한다. CO₂와 PM2.5·PM10은 구분한다. 비·외기 미세먼지와 실내 센서 값을 섞지 않는다. 연동값이 없으면 조건이 충족됐다고 판단하지 않는다. [온습도](https://www.lge.co.kr/product/home-iot-product/tmstaa4w) · [모션·조도](https://www.lge.co.kr/product/home-iot-product/tmsmaa4w) · [공기질](https://www.lge.co.kr/product/home-iot-product/tmsa2a4w) |
| AI 홈 허브 · 1 | HMAK4W의 연결 상태, 허브가 연결한 센서와 동작 대상. | 허브는 음성 루틴을 설정하고 IoT 제품을 연결한다. 루틴에 ‘허브를 통해 연결 조명 켜기’를 넣을 수 있지만, 결과의 실행 대상은 연결한 전구 또는 스위치 회로다. 허브에 연결되지 않은 가전에 동작을 보내거나 허브 자체를 끄는 동작은 설정할 수 없게 한다. [ThinQ ON AI](https://www.lge.co.kr/product/home-iot-product/hmak4w) |
| 세탁기 · 561 | 본체의 표준 세탁, 지원 모델의 코스 선택·완료 알림. 워시타워 236종·워시콤보 21종은 이 집계에 포함된다. | 전원과 문 닫힘을 확인하고 기기에서 원격제어를 준비한다. 일부 신모델은 본체에서 시작을 눌러 문이 잠긴 뒤 원격제어를 준비한다. 원격 준비 유지·예약·일시정지 후 재개 조건은 모델마다 다르다. 미니룸 자동 동작에서는 시작과 전원을 빼고, 종료 상태를 받을 수 있을 때 다른 가전의 실행 조건으로 활용한다. [세탁기 원격제어 사용법](https://www.lge.co.kr/support/solutions-20152989217093) · [FG19WNR 코스](https://www.lge.co.kr/product/care-solutions/washing_machines/fg19wnr) · [ThinQ 종료 알림 예시](https://www.lge.co.kr/kr/main/thinq/images/main/ThinQ_Guide_kr_Jan_2026.pdf#page=9) |
| 건조기 · 144 | 본체의 표준 건조, 지원 모델의 코스 선택·완료 알림. | 빨래를 넣고 문을 닫은 뒤 본체에서 원격제어를 설정한다. 코스가 끝났을 때 다시 켤 수 있는지, 원격제어가 유지되는지도 모델별로 다르다. 미니룸 자동 동작에서는 시작과 전원을 빼고, 완료 상태가 있으면 조명 등 다른 가전 동작의 조건으로 쓸 수 있다. [LG 건조기 원격제어](https://www.lge.co.kr/support/solutions-20150720394624) |
| 냉장고 · 986 | 상시 냉각. 지원 모델의 냉장·냉동 설정값, 특급냉동, 문 열림 알림. | 냉장 전원을 끄는 동작은 제공하지 않는다. 일반 냉장고·냉동고·와인셀러·김치냉장고의 온도 범위가 다르다. 현재 미니룸 자동 루틴에는 냉장고 동작을 넣지 않는다. [ThinQ 냉장고 기능](https://www.lge.co.kr/kr/main/thinq/images/main/ThinQ_Guide_kr_Jan_2026.pdf#page=16) · [디오스 명시 기능](https://www.lge.co.kr/product/refrigerators/m876gbb472) |
| 모니터 · 102 | 본체 전원·입력·화면 모드. | 일반 PC 모니터의 LG OnScreen Control은 PC에서 모니터를 관리하는 기능이다. 일부 스마트 모니터는 webOS·ThinQ를 지원하지만 일반 모니터와 동일하게 취급할 수 없다. 현재 모니터는 방 안에서 화면 표현을 바꾸는 데 사용하고 마이룸 자동 실행은 제외한다. [LG 화면 설정 도구](https://www.lge.co.kr/support/solutions-20153030707801) · [webOS 스마트 모니터 32SR50F](https://www.lge.co.kr/product/monitors/32sr50f) |
| 무선청소기 · 116 | 본체의 일반·강·터보 등 흡입 설정. | 사람이 직접 청소한다. 지원 모델의 배터리·청소 관련 정보나 도크 먼지 비움은 본체의 원격 이동·청소와 다르다. 자동 동작에는 본체 전원과 청소 시작을 넣지 않는다. [ThinQ ON 지원 기능과 조건](https://www.lge.co.kr/product/home-iot-product/hmak4w) · [코드제로 고객지원](https://www.lge.co.kr/support/solutions-20150792023926) |
| 청소기 · 1 | VP8000S 본체의 흡입. | 공식 사양에서 원격 청소 동작을 확인하지 못했다. 방 안에서 제품을 볼 수 있고, 루틴 실행 가전 목록에서는 제외한다. [VP8000S 공식 제품](https://www.lge.co.kr/product/vacuum-cleaners/vp8000s) |

스타일러는 운영 모델 목록에서 별도 제품군으로 나오지 않는다. 사용설명서상 스타일링·섬세관리·스팀살균·섬세건조 등이 있고, 원격 시작에는 본체 준비와 모델별 지원 여부 확인이 필요하다. 나중에 자동 루틴에 추가하더라도 세탁·건조와 같은 원격 준비 기준을 적용한다. [스타일러 조작부와 코스](https://gscs-b2c.lge.com/open/downloadFile?fileId=wvd0pCyIOxfZDVvz90eSzA#page=25)

## 루틴 설정에 적용할 순서

1. **제품 선택 → 할 일 → 모드 → 값** 순서로 구성한다. 에어컨의 ‘냉방’을 고르면 희망 온도를, 조명의 ‘밝기’를 고르면 %를, 조명 스위치를 고르면 연결된 회로 번호를 받는다. 온도·습도의 범위와 증분은 모델에서 확인한 값을 사용한다.
2. **현재 연결과 모델 지원을 두 번 확인한다.** 후보를 고를 때 지원하는 항목만 보여 주고, 저장·실행 때 선택한 기기와 연결이 여전히 있는지 확인한다. 친구 루틴을 가져오면 내 제품을 다시 선택하고 공통으로 가능한 모드만 제안한다.
3. **안전한 예시부터 검수한다.** `실내 27℃ 초과 → 에어컨 냉방 24℃`, `동작 감지 → 연결된 1번 조명 켜기`, `실내 미세먼지 나쁨 → 공기청정기 켜기`, `외출 → 로봇청소기 청소 시작`을 설정해 본다. 이어 허브 분리, 조명 연결 해제, 원격 준비를 하지 않은 세탁기, 하이드로타워 청정→가습 제한, 친구와 내 모델의 모드 불일치도 확인한다.
4. **방의 표현과 실제 실행 결과를 구분한다.** 드림룸은 제품의 애니메이션과 상태를 미리 본다. 마이룸은 현재 프로젝트의 연결 범위 안에서 동작을 확인한다. 추후 아두이노를 붙일 때에는 제어 가능한 시연 기기만 연결하고 응답을 받은 결과를 표시한다.
