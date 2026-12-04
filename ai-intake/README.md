# 미등록 가전 검색·도트 생성·사후 검수

## 사용 흐름

드림룸 카메라로 라벨을 읽는다. 기존 제품과 등록된 별칭은 바로 기존 수집 화면으로 간다. 미등록 모델이면 사용자가 모델명·제품명·제품군을 확인하고 사진 첨부 없이 **제품 신청**을 누른다. 검색에는 이 세 필드만 전달한다. 사용자가 제품 전체 사진을 직접 첨부하면 기존 수동 검수 경로를 사용한다.

1. Luna 웹 검색으로 LG 공식 페이지를 먼저 찾는다. 사용할 사진이 없거나 사진 선택에서 탈락하면 다나와 상품 페이지를 다시 검색한다. 상품별 모델 정보 또는 상품명과 페이지 제목이 일치하는지 확인하고, 해당 상품 레코드에 속한 사진을 최대 세 장 사용한다. 다나와 상품번호는 제조사 모델명과 구분한다. 공개 HTTPS 주소에만 접속하며 리디렉션마다 목적지를 검사한다. 두 경로 모두 사진을 확인하지 못하면 검수 대기로 넘어간다. 같은 신청에 제품 전체 사진을 추가하거나 사진 없이 검수를 요청할 수 있다.
2. Luna가 제품 전체와 주요 특징이 보이는 한 장을 고른다. 부속품·세트·다른 모델 사진만 있으면 검수 대기로 보낸다. 검수 화면에서 신청 모델, 공식·외부 출처, 선택 사진과 원본 페이지를 확인할 수 있다. 검색 경로는 OpenAI 웹 검색이다. Google 직접 검색은 연결되지 않았다.
3. **YOLO는 연결 자리만 마련했다.** 현재 표기는 ‘YOLO 미검증’이다. 이후 운영자가 학습·평가한 모듈을 `MINIROOM_YOLO_ADAPTER`에 지정하면 그 모듈의 `verify(PIL_image, category)`를 호출한다. 연결한 모듈이 거절하거나 실패하면 자동으로 공개하지 않는다. 결과 형식은 `{"accepted": true, "score": 0.92}`이며 숫자는 형식 예시다.
4. OpenAI 이미지 편집으로 투명한 정면 사선 도트를 생성한다. 여백을 자르고 96×128 안에 비율을 유지해 최대 48색으로 줄인다. 실제 배치 크기와 뒷면은 기존 제품군의 기준을 따른다.
5. 제품 DB에 제품·사진 참조·도트·검수 이벤트가 한 번에 기록되면 바로 수집·놓기 화면이 열린다. 이미 있는 모델이면 다음 사용자도 같은 제품을 사용한다. 모델당 작업은 하나다. 작업 중 창을 닫은 사용자는 같은 모델을 다시 스캔하면 된다. 쿠폰이나 코인·경험치는 기존 수집 흐름에서 처리한다.
6. 관리자는 제품 사진 또는 도트만 교체하거나 둘 다 교체할 수 있다. 검수 의견을 쓰고 **AI로 다시 그려보기**를 누르면 현재 제품 사진(또는 첨부한 교체 사진)으로 새 도트를 미리 본다. **수정본 적용**을 눌러야 사용자에게 반영된다. 제품 ID를 유지하므로 기존 배치의 위치·방향도 이어진다. 방을 다시 열거나 열린 방에 포커스가 돌아올 때, 또는 열린 방에서 다음 1분 조회 때 새 도트를 읽는다. 반려하면 새 수집은 중단하고 기존 사용자 배치 데이터는 보존한다.

## 로컬 서비스와 키

앱은 기존 미니룸 서버, 검수와 생성 작업은 기존 로컬 검수 서비스의 확장 모듈로 실행한다. 두 서비스의 `MINIROOM_CATALOG_DB`는 같은 파일이어야 한다. 제품 사진을 S3에 연결한 DB라면 검수 서비스에 지정 버킷의 사진 쓰기·검증 권한도 필요하다. S3 검증에 실패하면 제품을 먼저 등록하지 않는다.

- [드림룸](http://127.0.0.1:4173/editor?space=dream) · [AI 제품 검수](http://127.0.0.1:5682/ai/admin) · [n8n 발송 흐름](http://127.0.0.1:5681/workflow/miniroomAiDigestV1)
- 로컬 Python 환경은 `%LOCALAPPDATA%/miniroom-ai-intake/Scripts/python.exe`를 사용한다. 다른 설치 위치는 `MINIROOM_AI_PYTHON`으로 지정한다. Python 의존성은 `pip install -r ai-intake/requirements.txt`로 설치한다.
- Windows에서 `setup-key.ps1`을 실행해 개인 OpenAI API 키를 입력한다. 실행 정책이 스크립트를 막으면 아래 코드를 PowerShell에 붙여넣어 같은 파일을 만든다. 키 입력은 마스킹된다. 키 파일은 현재 Windows 사용자용 DPAPI 암호문이며 저장소에 포함되지 않는다. 운영에서는 검수 서버의 비밀 설정 `MINIROOM_OPENAI_IMAGE_KEY`를 사용한다.

```powershell
& {
  $dir = Join-Path $env:LOCALAPPDATA 'miniroom-ai-intake'
  [void][IO.Directory]::CreateDirectory($dir)
  $secret = Read-Host 'OpenAI API key (hidden)' -AsSecureString
  try {
    if ($secret.Length -lt 16) { throw 'Key too short' }
    [IO.File]::WriteAllText((Join-Path $dir 'openai.dpapi'), (ConvertFrom-SecureString $secret))
  } finally { $secret.Dispose() }
}
```

- 검색·사진 선택·도트 모델은 각각 `MINIROOM_SEARCH_MODEL`, `MINIROOM_PHOTO_MODEL`, `MINIROOM_IMAGE_MODEL`로 바꿀 수 있다. 검색·선택 기본값은 `gpt-6-luna`, 도트 생성 기본값은 `gpt-image-2.5-flare`다. 운영 공개 전에는 허용 출처 사진의 이용 범위도 팀이 확인한다.
- 같은 접수의 중복 생성 방지와 별도로, 새 모델 신청에는 계정당 24시간 10건, 서버 전체 100건의 제한을 두었다. 비용 절감용 초기 설정이다.

## 관리자 Gmail

Google Cloud에서 기존 미니룸 프로젝트의 Gmail API를 켠다. 개인 Gmail로 테스트하면 Google 인증 플랫폼의 대상 메뉴에 발송 계정을 테스트 사용자로 추가한다. 웹 애플리케이션 유형의 OAuth 클라이언트에 n8n 자격 증명 창이 보여 주는 리디렉션 URI를 등록한다. 현재 로컬 주소는 `http://127.0.0.1:5681/rest/oauth2-credential/callback`이다.

n8n의 발송 노드는 HTTP Request다. Authentication에서 Predefined Credential Type을 선택하고, Credential Type의 드롭다운에서 **Gmail OAuth2 API**를 고른다. n8n 2.50.6에서 이 타입의 내부 이름은 `gmailOAuth2`이다. 그 아래 계정 선택 칸에서 Create new credential을 누른다. Client ID와 Client Secret을 입력하고 Custom Scopes를 켠 뒤 Enabled Scopes에 `https://www.googleapis.com/auth/gmail.send`만 입력한다. Sign in with Google을 마치고 자격 증명과 워크플로를 저장한다. 발송 노드에 기존 계정 연결이 있으면 워크플로를 다시 가져오기 전에 연결을 확인한다.

n8n에서 `gmail-digest.json`을 가져오고 **Gmail 제품 사진과 도트 발송** 노드에 Gmail OAuth 계정을 연결한다. 로컬의 `%LOCALAPPDATA%/miniroom-ai-intake/review-mail.json`에 `recipient`를 지정하거나 검수 서비스의 `MINIROOM_REVIEW_EMAIL`을 팀 수신 주소로 설정하고 워크플로를 게시한다. 아침 9시·낮 12시·저녁 6시(한국 시간)에 아직 알리지 않은 신규 생성·보류 건을 묶는다. 보낼 건이 없으면 보내지 않는다. 사진과 도트는 메일 내부 이미지로 첨부한다. 검수 링크를 여는 것만으로 제품 상태가 바뀌지 않는다.

로컬 검수 링크는 서비스가 실행 중인 PC에서 열린다. 운영 관리자가 다른 PC에서 검수하려면 인증이 걸린 관리자 접근 경로를 마련하고 `MINIROOM_ADMIN_URL`을 지정한다. 5682는 루프백 전용이다. 알림 완료는 Gmail이 메시지 ID를 반환한 뒤 기록한다. Gmail 성공 직후 완료 기록이 유실되면 추후 같은 메일을 한 번 더 받을 수 있다. 제품을 다시 생성하거나 수정하는 동작은 발생하지 않는다.

## 검증과 작업 시간

`npm.cmd run test:team`과 `node tests/ai-catalog-intake.mjs`를 저장소 루트에서 실행한다. 후자는 별도 제품 DB·회원 DB와 모바일 Chrome을 사용한다. 외부 OCR·검색·생성 결과를 대체한 흐름 검사이며 AI 인식 정확도 평가는 별개다.

수작업과 AI의 시간 비교는 같은 미등록 모델 묶음에서 한다. 모델별로 수작업의 사진 찾기·단품 확인·도트 제작·DB 등록 시간과 AI의 신청→배치 가능 시간·관리자 실제 검수 시간·재작업 횟수를 각각 기록한다. AI 작업의 생성·시작·완료 시각은 `ai_intake.created`, `ai_intake.started`, `ai_review_events.created`에 밀리초로 저장한다. 표본 수, 보류 건수, 중앙값, 가장 오래 걸린 사례를 함께 보고한다. 아직 수작업 시간과 절감률은 측정하지 않았다.

후속 YOLO 정답셋은 모델 코드·공식 출처·이미지 해시·품목·단품 여부·경계 상자·사람의 판정을 함께 기록한다. 비슷한 외관의 다른 모델, 세트·박스·액세서리·여러 제품·뒷면을 포함한다. 같은 원본 사진과 같은 모델이 학습과 시험 양쪽에 들어가지 않게 분리한다. 실제 오등록률과 보류율을 측정한 후 자동 공개 범위를 결정한다.


## 운영 생성 서비스

앱과 생성 서비스에 같은 운영 카탈로그 경로를 지정한다. `ai-intake/server.mjs`는 루프백에서만 요청을 받고 공개 앱이 로그인한 회원의 요청을 전달한다. 배포할 때 시스템 서비스의 작업 디렉터리와 Node 실행 파일을 앱과 같은 릴리스로 설정한다. Python 가상 환경에 requirements.txt를 설치하고 OpenAI 키와 S3 키는 서버의 보호된 환경 파일에 둔다. 생성 서비스에만 사진 업로드·검증 권한을 부여한다. 관리자 화면은 SSH 포트 포워딩으로 접속한다.

다나와 상품 상세에는 자체 상품번호와 제조사 모델명이 따로 있다. `RD21GSG` 페이지에서 두 상품명이 일치하고 같은 레코드의 사진 네 장이 확인됐다. 일반 요청에서 상품 페이지가 403이면 다른 판매처를 조회한다. 다나와 MCP는 미니룸 백엔드에서 반복 호출하는 용도로 지원되지 않는다. LG·다나와 탐색 순서와 출처 검사는 `python ai-intake/test_product_pages.py`로 실행한다.
